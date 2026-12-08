import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { host } from '../host';
import type { OllamaState } from '../store';
import { ModelPicker } from '../components/ModelPicker';
import { Markdown, splitThinking } from '../components/Markdown';
import { Steps } from '../components/Steps';
import { ArrowUp, ChevronRight, CircleCheck, FileText, Folder, FolderOpen, Loader2, Plus, RotateCcw, ShieldAlert, Square, Terminal, Trash2, X } from '../components/icons';
import {
  deleteCodeSession, newCodeSession, selectCode, updateCodeSession, useCodeSessions, useCurrentCode,
  type CodeMessage, type CodeMode, type CodeSession,
} from '../code/session';
import { answerCodeApproval, sendCode, stopCode, useCodeRun } from '../code/runner';
import { diffLines } from '../code/diff';
import { INSTRUCTION_FILES, loadInstructions } from '../code/prompt';
import type { ApprovalRequest } from '../agents/tools';

const MODES: { id: CodeMode; label: string; hint: string }[] = [
  { id: 'ask', label: 'Ask for every edit and command', hint: 'Each file change and each command waits for you.' },
  { id: 'safe', label: 'Edit freely, ask for risky commands', hint: 'File changes happen (and can be undone); risky commands and secret files still ask.' },
  { id: 'full', label: 'Full access (never ask)', hint: 'Edits and commands run without asking, with your account’s permissions.' },
];
const CONTEXTS = [16384, 32768, 65536, 131072];

export function CodeView({ ollama }: { ollama: OllamaState }) {
  const sessions = useCodeSessions();
  const currentId = useCurrentCode();
  const session = sessions.find((s) => s.id === currentId) ?? null;
  const [panel, setPanel] = useState<'changes' | 'files' | 'todo'>('changes');
  const [panelOpen, setPanelOpen] = useState(true);

  const start = async () => {
    const root = await host()?.tools.pickFolder();
    if (!root) return;
    // A local model by default: cloud models would send the code off this computer.
    const local = ollama.models.filter((m) => !/[-:]cloud\b/.test(m.name));
    const model = session?.model || local.find((m) => (ollama.capabilities[m.name] ?? []).includes('tools'))?.name || local[0]?.name || '';
    newCodeSession(root, model, 'safe');
  };

  if (!host()) return <div className="code-empty"><p>The Code tab needs the desktop app.</p></div>;

  return (
    <div className="code-view">
      <aside className="code-sessions">
        <div className="code-sessions-head">
          <b>Code</b>
          <button className="icon-btn sm" onClick={start} title="New session: choose a project folder"><Plus size={15} /></button>
        </div>
        <div className="code-session-list">
          {sessions.map((s) => (
            <div key={s.id} className={`code-session ${s.id === currentId ? 'active' : ''}`} onClick={() => selectCode(s.id)}>
              <div className="code-session-title">{s.title}</div>
              <div className="code-session-sub muted small" title={s.root}>{s.root.split(/[\\/]/).slice(-2).join('/')}</div>
              <button
                className="icon-btn sm code-session-del"
                title="Delete this session (the files in the folder stay as they are)"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!window.confirm(`Delete the session “${s.title}”? Its undo history goes too. Files in the folder are not touched.`)) return;
                  stopCode(s.id);
                  host()?.code.forget(s.id);
                  deleteCodeSession(s.id);
                }}
              ><Trash2 size={13} /></button>
            </div>
          ))}
          {!sessions.length && <p className="muted small code-none">No sessions yet.</p>}
        </div>
      </aside>
      {session ? (
        <SessionView key={session.id} session={session} ollama={ollama} panel={panel} setPanel={setPanel} panelOpen={panelOpen} setPanelOpen={setPanelOpen} />
      ) : (
        <div className="code-empty">
          <Terminal size={34} />
          <h2>Code with a local model</h2>
          <p className="muted">Pick a project folder and ask for changes. The agent reads and searches your code, edits files, runs tests and commands, and you see every change as a diff you can undo.</p>
          <button className="btn primary" onClick={start}><FolderOpen size={15} /> Choose a project folder</button>
          <p className="muted small">Tip: a model with the tools badge works best. Put project rules in <code>PENUMBRA.md</code>, <code>AGENTS.md</code>, or <code>CLAUDE.md</code> in the folder and the agent reads them.</p>
        </div>
      )}
    </div>
  );
}

function SessionView({ session, ollama, panel, setPanel, panelOpen, setPanelOpen }: {
  session: CodeSession; ollama: OllamaState; panel: 'changes' | 'files' | 'todo'; setPanel: (p: 'changes' | 'files' | 'todo') => void; panelOpen: boolean; setPanelOpen: (b: boolean) => void;
}) {
  const { running, approval } = useCodeRun(session.id);
  const [text, setText] = useState('');
  const [tick, setTick] = useState(0);
  const [instructions, setInstructions] = useState<string[]>([]);
  const caps = ollama.capabilities[session.model] ?? [];
  const toolsOk = caps.includes('tools');
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    loadInstructions(session.root).then((r) => setInstructions(r.files)).catch(() => setInstructions([]));
  }, [session.root]);
  // Show new changes as the agent works, and when it stops.
  const stepCount = session.messages.reduce((n, m) => n + (m.steps?.filter((x) => x.status !== 'running').length ?? 0), 0);
  useEffect(() => setTick((t) => t + 1), [stepCount, running]);
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  const send = () => {
    if (!text.trim() || running || !session.model) return;
    sendCode(session.id, text, toolsOk);
    setText('');
    stick.current = true;
  };

  const setMode = (m: CodeMode) => {
    if (m === 'full' && !window.confirm('Full access: the agent will edit files and run every command without asking you.\n\nCommands run with your user account’s permissions and can delete or change files, install software, and use the network. A wrong or manipulated command can cause damage you can’t undo. (File edits can be undone from the Changes panel; commands can’t.)\n\nOnly use this in a project you trust, ideally with git. Turn on full access?')) return;
    updateCodeSession(session.id, { mode: m });
  };

  return (
    <div className="code-main">
      <div className="code-bar">
        <button className="link-btn mono code-root" title={`${session.root} (open the folder)`} onClick={() => host()?.tools.reveal(session.root)}><Folder size={13} /> {session.root.split(/[\\/]/).slice(-2).join('/')}</button>
        <ModelPicker ollama={ollama} value={session.model} onChange={(model) => updateCodeSession(session.id, { model })} keepAlive="30m" numCtx={session.numCtx} />
        <select className="code-select" value={session.mode} onChange={(e) => setMode(e.target.value as CodeMode)} title={MODES.find((m) => m.id === session.mode)?.hint}>
          {MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <label className={`code-toggle ${session.plan ? 'on' : ''}`} title="Plan first: the agent only reads and searches until you approve its plan">
          <input type="checkbox" checked={session.plan} onChange={(e) => updateCodeSession(session.id, { plan: e.target.checked })} /> Plan first
        </label>
        <select className="code-select narrow" value={session.numCtx} onChange={(e) => updateCodeSession(session.id, { numCtx: Number(e.target.value) })} title="Context length for this session. Code needs room: bigger fits more files.">
          {CONTEXTS.map((c) => <option key={c} value={c}>{c / 1024}K context</option>)}
        </select>
        <span className="flex" />
        <button className="btn sm ghost" onClick={() => setPanelOpen(!panelOpen)}>{panelOpen ? 'Hide panel' : 'Show panel'}</button>
      </div>
      {session.mode === 'full' && <div className="net-note warn code-warn">Full access: edits and commands run without asking.</div>}
      {!toolsOk && !!session.model && <div className="net-note warn code-warn">This model can’t use tools, so it can’t read or change files. Pick one with the tools badge.</div>}

      <div className="code-body">
        <div className="code-chat">
          <div className="code-messages" ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
            {!session.messages.length && (
              <div className="code-hello">
                <p><b>{session.title}</b></p>
                <p className="muted small">{instructions.length ? `Using ${instructions.join(', ')} from the folder.` : `Add ${INSTRUCTION_FILES[0]} (or ${INSTRUCTION_FILES.slice(1).join(' or ')}) to the folder to give the agent project rules.`}</p>
                <div className="code-ideas">
                  {['Explain how this project is organized', 'Find and fix a bug in…', 'Add a test for…', 'Run the tests and fix what fails'].map((t) => <button key={t} className="btn sm" onClick={() => setText(t)}>{t}</button>)}
                </div>
              </div>
            )}
            {session.messages.map((m) => <Message key={m.id} m={m} session={session} tick={tick} live={running && m === session.messages[session.messages.length - 1]} onChanged={() => setTick((t) => t + 1)} />)}
          </div>
          {approval && <CodeApproval req={approval.req} onAnswer={(a) => answerCodeApproval(session.id, a)} />}
          <div className="code-composer">
            <textarea
              value={text}
              placeholder={running ? 'The agent is working… you can type the next message' : session.plan ? 'Describe the change. The agent will plan first.' : 'Ask for a change, a fix, an explanation…'}
              rows={2}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            {running ? (
              <button className="send-btn stop" onClick={() => stopCode(session.id)} title="Stop"><Square size={14} /></button>
            ) : (
              <button className="send-btn" onClick={send} disabled={!text.trim() || !session.model} title="Send (Enter)"><ArrowUp size={16} /></button>
            )}
          </div>
        </div>
        {panelOpen && (
          <aside className="code-panel">
            <div className="code-tabs">
              {(['changes', 'files', 'todo'] as const).map((t) => (
                <button key={t} className={panel === t ? 'active' : ''} onClick={() => setPanel(t)}>
                  {t === 'changes' ? 'Changes' : t === 'files' ? 'Files' : `To-do${session.todos.length ? ` ${session.todos.filter((x) => x.status === 'done').length}/${session.todos.length}` : ''}`}
                </button>
              ))}
            </div>
            {panel === 'changes' && <ChangesPanel session={session} tick={tick} onChanged={() => setTick((t) => t + 1)} />}
            {panel === 'files' && <FilesPanel session={session} tick={tick} />}
            {panel === 'todo' && <TodoPanel session={session} />}
          </aside>
        )}
      </div>
    </div>
  );
}

function Message({ m, session, tick, live, onChanged }: { m: CodeMessage; session: CodeSession; tick: number; live: boolean; onChanged: () => void }) {
  const [changed, setChanged] = useState<number>(0);
  useEffect(() => {
    if (m.role !== 'assistant') return;
    host()?.code.changes(session.id).then((c) => setChanged(c.filter((x) => x.turn >= m.turn).length)).catch(() => setChanged(0));
  }, [session.id, m.turn, m.role, tick]);
  if (m.role === 'user') return <div className="msg user code-msg"><div className="msg-role">You</div><div className="msg-body">{m.content}</div></div>;
  const { thinking, answer } = splitThinking(m.content);
  const reasoning = m.thinking || thinking;
  return (
    <div className="msg code-msg">
      <div className="msg-role">Agent</div>
      {reasoning && <details className="thinking"><summary>Reasoning</summary><div className="thinking-body">{reasoning}</div></details>}
      <Steps steps={m.steps ?? []} />
      {m.plan && (
        <div className={`code-plan ${m.plan.status}`}>
          <div className="code-plan-head">Plan · {m.plan.status === 'approved' ? 'approved' : m.plan.status === 'revise' ? 'needs changes' : 'waiting for you'}</div>
          <Markdown text={m.plan.text} />
        </div>
      )}
      {answer ? <div className="msg-body"><Markdown text={answer} live={live} /></div> : live && !m.steps?.length ? <div className="muted small"><Loader2 size={13} className="spin" /> Thinking…</div> : null}
      {m.error && <div className="msg-error">{m.error}</div>}
      <div className="msg-footer">
        {m.stats && <span className="muted small mono">{m.stats}</span>}
        {changed > 0 && !live && (
          <button
            className="btn sm ghost"
            title="Put the files back as they were before this turn (and any later turn)"
            onClick={async () => {
              if (!window.confirm('Undo the file changes from this turn on? Files go back to how they were before it. Commands that ran are not undone.')) return;
              await host()?.code.revert(session.root, session.id, m.turn);
              onChanged();
            }}
          ><RotateCcw size={12} /> Undo changes from here</button>
        )}
      </div>
    </div>
  );
}

function CodeApproval({ req, onAnswer }: { req: ApprovalRequest; onAnswer: (a: boolean) => void }) {
  const isPlan = req.tool === 'submit_plan';
  return (
    <div className="approval code-approval" role="alertdialog" aria-label={req.title}>
      <div className="approval-head"><ShieldAlert size={15} /> {req.title}</div>
      {isPlan ? <div className="approval-plan"><Markdown text={req.detail} /></div> : <pre className="approval-detail">{req.detail.split('\n').map((l, i) => <span key={i} className={l.startsWith('+ ') ? 'd-add' : l.startsWith('- ') ? 'd-del' : l.startsWith('@@') ? 'd-hunk' : ''}>{l + '\n'}</span>)}</pre>}
      {req.note && <div className="approval-note muted small">{req.note}</div>}
      <div className="row gap approval-actions">
        <button className="btn sm" onClick={() => onAnswer(false)}>{isPlan ? 'Revise the plan' : "Don't allow"}</button>
        <span className="flex" />
        <button className="btn sm primary" autoFocus onClick={() => onAnswer(true)}>{req.confirm ?? 'Allow'}</button>
      </div>
    </div>
  );
}

function ChangesPanel({ session, tick, onChanged }: { session: CodeSession; tick: number; onChanged: () => void }) {
  const [list, setList] = useState<{ path: string; created: boolean; turn: number }[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    host()?.code.changes(session.id).then(setList).catch(() => setList([]));
  }, [session.id, tick]);
  const undoAll = async () => {
    if (!window.confirm(`Undo all ${list.length} changed file${list.length === 1 ? '' : 's'} of this session? Files go back to how they were before the session touched them.`)) return;
    await host()?.code.revert(session.root, session.id, 0);
    onChanged();
  };
  if (!list.length) return <p className="muted small code-pad">No file changes yet. When the agent edits files they show here with a diff, and you can undo them.</p>;
  return (
    <div className="code-changes">
      <div className="code-changes-head">
        <span className="muted small">{list.length} file{list.length === 1 ? '' : 's'} changed</span>
        <button className="btn sm ghost" onClick={undoAll}><RotateCcw size={12} /> Undo all</button>
      </div>
      {list.map((c) => (
        <div key={c.path} className="code-change">
          <button className="code-change-head" onClick={() => setOpen(open === c.path ? null : c.path)}>
            <ChevronRight size={13} className={open === c.path ? 'chev open' : 'chev'} />
            <span className="mono code-change-path" title={c.path}>{c.path}</span>
            {c.created && <span className="step-tag">new</span>}
          </button>
          {open === c.path && <FileDiff session={session} rel={c.path} tick={tick} />}
        </div>
      ))}
    </div>
  );
}

function FileDiff({ session, rel, tick }: { session: CodeSession; rel: string; tick: number }) {
  const [state, setState] = useState<{ before: string; after: string; binary?: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const [orig, now] = await Promise.all([host()!.code.original(session.id, rel), host()!.code.file(session.root, rel)]);
      if (live) setState({ before: orig ?? '', after: now?.text ?? '', binary: now?.binary });
    })().catch(() => live && setState(null));
    return () => { live = false; };
  }, [session.id, session.root, rel, tick]);
  const d = useMemo(() => (state && !state.binary ? diffLines(state.before, state.after) : null), [state]);
  if (!state) return <div className="muted small code-pad">Loading…</div>;
  if (state.binary) return <div className="muted small code-pad">Binary or large file.</div>;
  if (!d || !d.hunks.length) return <div className="muted small code-pad">{state.after === '' && state.before !== '' ? 'The file is now empty or deleted.' : 'No difference.'}</div>;
  return (
    <div className="code-diff">
      <div className="muted small code-pad">+{d.added} −{d.removed}</div>
      {d.hunks.map((h, i) => (
        <div key={i} className="code-hunk">
          {h.lines.map((l, k) => (
            <div key={k} className={`dl ${l.kind}`}><span className="ln">{l.a ?? ''}</span><span className="ln">{l.b ?? ''}</span><span className="sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span><span className="tx">{l.text || ' '}</span></div>
          ))}
        </div>
      ))}
    </div>
  );
}

function FilesPanel({ session, tick }: { session: CodeSession; tick: number }) {
  const [tree, setTree] = useState<{ entries: { path: string; dir: boolean }[]; cut: boolean } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<string | null>(null);
  const load = useCallback(() => {
    host()?.code.tree(session.root).then(setTree).catch(() => setTree(null));
  }, [session.root]);
  useEffect(load, [load, tick]);
  if (viewing) return <FileViewer session={session} rel={viewing} onBack={() => setViewing(null)} />;
  if (!tree) return <p className="muted small code-pad">Loading…</p>;
  const visible = tree.entries.filter((e) => {
    const parts = e.path.split('/');
    for (let i = 1; i < parts.length; i++) if (!expanded.has(parts.slice(0, i).join('/'))) return false;
    return true;
  });
  return (
    <div className="code-files">
      {visible.map((e) => {
        const depth = e.path.split('/').length - 1;
        const name = e.path.split('/').pop();
        return (
          <button
            key={e.path}
            className="code-file"
            style={{ paddingLeft: 8 + depth * 14 }}
            onClick={() => (e.dir ? setExpanded((s) => { const n = new Set(s); if (n.has(e.path)) n.delete(e.path); else n.add(e.path); return n; }) : setViewing(e.path))}
          >
            {e.dir ? <ChevronRight size={12} className={expanded.has(e.path) ? 'chev open' : 'chev'} /> : <FileText size={12} className="muted" />}
            <span className={e.dir ? '' : 'mono'}>{name}</span>
          </button>
        );
      })}
      {tree.cut && <p className="muted small code-pad">Only the first files are listed.</p>}
    </div>
  );
}

function FileViewer({ session, rel, onBack }: { session: CodeSession; rel: string; onBack: () => void }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    host()?.code.read(session.root, rel, 1, 3000).then(setText).catch((e) => setText(String(e?.message ?? e)));
  }, [session.root, rel]);
  return (
    <div className="code-viewer">
      <div className="code-viewer-head"><button className="link-btn" onClick={onBack}>‹ Files</button><span className="mono small">{rel}</span></div>
      <pre className="code-viewer-body">{text ?? 'Loading…'}</pre>
    </div>
  );
}

function TodoPanel({ session }: { session: CodeSession }) {
  if (!session.todos.length) return <p className="muted small code-pad">The agent keeps a to-do list here when a task has several steps.</p>;
  return (
    <div className="code-todos">
      {session.todos.map((t, i) => (
        <div key={i} className={`code-todo ${t.status}`}>
          {t.status === 'done' ? <CircleCheck size={14} /> : t.status === 'doing' ? <Loader2 size={14} className="spin" /> : <span className="code-todo-dot" />}
          <span>{t.text}</span>
        </div>
      ))}
      <button className="btn sm ghost" onClick={() => updateCodeSession(session.id, { todos: [] })}><X size={12} /> Clear</button>
    </div>
  );
}
