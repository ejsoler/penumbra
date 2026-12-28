// The Transcribe tab: turn audio, video, and video links into text on this computer, then read, fix, export,
// or ask a chat model about it. The work is done in electron/transcribe.cjs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes } from '../api';
import { copyText, downloadFile } from '../components/ContextMenu';
import { AudioLines, Check, Copy, FileDown, FileText, FolderOpen, Link, Loader2, MessageSquare, Music, Plus, Square, Trash2, X } from '../components/icons';
import { host, type TranscribeJob, type TranscribeOptions, type Transcript, type TranscriptSegment } from '../host';
import { cleanError } from '../images';
import { chatController, openChatRequest, streaming } from '../session';
import { usePersistent } from '../store';
import {
  blocks, clock, dismissJob, fileName, FORMATS, formatTranscript, isRunning, languageName, languages, refreshTranscribe, refreshTranscripts, speakerName, useTranscripts, type Format,
} from '../transcripts';

const DEFAULTS: TranscribeOptions = { model: 'whisper', language: '', lyrics: false, speakers: null };
const COLORS = ['#a597ff', '#3ecf8e', '#f0b44c', '#5ab0f6', '#f28cb1', '#e08a5b', '#7fd6d6', '#c3d35a'];
const colorOf = (n: number) => COLORS[n % COLORS.length];

export function TranscribeView() {
  const { info, jobs, list } = useTranscripts();
  const [selected, setSelected] = usePersistent<string | null>('ollama-gui.transcript', null);
  const open = selected && list?.some((t) => t.id === selected) ? selected : null;

  if (!host()) return <main className="page"><p className="muted">Transcribing needs the desktop app.</p></main>;
  return (
    <>
      <aside className="sidebar">
        <div className="sidebar-head">
          <span className="sidebar-title">Transcripts</span>
          <button className="icon-btn" onClick={() => setSelected(null)} title="New transcript"><Plus size={16} /></button>
        </div>
        <div className="conv-list">
          {list?.length === 0 && <p className="muted small pad">Your transcripts will be listed here.</p>}
          {list?.map((t) => (
            <div key={t.id} className={`conv-item ${open === t.id ? 'active' : ''}`} onClick={() => setSelected(t.id)} title={t.preview}>
              {t.lyrics ? <Music size={14} className="muted" /> : t.source.kind === 'link' ? <Link size={14} className="muted" /> : <FileText size={14} className="muted" />}
              <div className="conv-text">
                <span className="conv-title">{t.title}</span>
                <span className="conv-sub">{clock(t.duration)} · {new Date(t.createdAt).toLocaleDateString()}{t.partial ? ' · partial' : ''}</span>
              </div>
            </div>
          ))}
        </div>
      </aside>
      {open
        ? <Reader key={open} id={open} onGone={() => setSelected(null)} />
        : <New jobs={jobs} supported={info?.supported !== false} onOpen={setSelected} />}
    </>
  );
}

// ---- a new transcript -------------------------------------------------------------------------------

function New({ jobs, supported, onOpen }: { jobs: TranscribeJob[]; supported: boolean; onOpen: (id: string) => void }) {
  const { info } = useTranscripts();
  const [stored, setStored] = usePersistent<TranscribeOptions>('ollama-gui.transcribeOptions', DEFAULTS);
  const o = { ...DEFAULTS, ...stored };
  const set = (patch: Partial<TranscribeOptions>) => setStored({ ...o, ...patch });
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [needs, setNeeds] = useState(0);
  const model = info?.models.find((m) => m.id === o.model);
  const langs = useMemo(() => languages(model?.languages), [model?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasLink = !!link.trim();
  const active = jobs.some(isRunning);

  useEffect(() => {
    host()!.transcribe.needs(o, hasLink).then(setNeeds).catch(() => {});
  }, [o.model, o.lyrics, o.speakers === null, hasLink, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (sources: { file?: string; url?: string }[]) => {
    setError('');
    setBusy(true);
    try {
      for (const s of sources) await host()!.transcribe.add({ ...s, options: o });
      return true;
    } catch (e) {
      setError(cleanError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const addLink = async () => {
    if (hasLink && !busy && (await add([{ url: link.trim() }]))) setLink('');
  };
  const addFiles = (paths: string[]) => paths.length && add(paths.map((file) => ({ file })));

  return (
    <main
      className="page"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (supported) addFiles([...e.dataTransfer.files].map((f) => host()!.transcribe.pathOf(f)).filter(Boolean));
      }}
    >
      <header className="page-head">
        <div>
          <h1><AudioLines size={20} className="accent" /> Transcribe</h1>
          <p className="muted">Turn recordings, videos, and songs into text, on this computer.</p>
        </div>
      </header>
      {!supported && <div className="banner warn">There’s no speech engine for this computer yet.</div>}

      <section className="panel">
        <h4>Options</h4>
        <div className="tr-kinds">
          <button className={!o.lyrics ? 'on' : ''} onClick={() => set({ lyrics: false })} aria-pressed={!o.lyrics}>
            <AudioLines size={17} /><span><b>Speech</b><small>Meetings, talks, interviews, videos</small></span>
          </button>
          <button className={o.lyrics ? 'on' : ''} onClick={() => set({ lyrics: true })} aria-pressed={o.lyrics}>
            <Music size={17} /><span><b>Song lyrics, or a noisy recording</b><small>Takes out the music and noise first, keeping the voices. Slower</small></span>
          </button>
        </div>
        <div className="tr-opts">
          <label className="field slim column">
            <span>Speech model</span>
            <select className="wide-select" value={o.model} onChange={(e) => {
              const next = info?.models.find((m) => m.id === e.target.value);
              set({ model: e.target.value, ...(next?.languages && !next.languages.includes(o.language) ? { language: '' } : {}) });
            }}>
              {(info?.models ?? []).map((m) => <option key={m.id} value={m.id}>{m.label}{m.installed ? '' : ` (${formatBytes(m.size)} download)`}</option>)}
            </select>
          </label>
          <label className="field slim column">
            <span>Language</span>
            <select className="wide-select" value={o.language} onChange={(e) => set({ language: e.target.value })}>
              <option value="">Detect (can be several)</option>
              {langs.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </label>
          <label className="field slim column">
            <span>Speakers</span>
            <select className="wide-select" value={o.speakers ?? 'off'} onChange={(e) => set({ speakers: e.target.value === 'off' ? null : Number(e.target.value) })}>
              <option value="off">Don’t separate</option>
              <option value={0}>Separate, count them for me</option>
              {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>Separate, there are {n}</option>)}
            </select>
          </label>
        </div>
        {model && <p className="muted small tr-note">{model.note}{o.speakers === 0 ? ' If you know how many people speak, say so: counting them is approximate.' : ''}</p>}
      </section>

      <section className={`panel tr-drop ${over ? 'over' : ''}`}>
        <button className="btn primary" disabled={!supported || busy} onClick={async () => addFiles(await host()!.transcribe.pick())}><FolderOpen size={14} /> Choose files…</button>
        <span className="muted small">or drop audio and video files here</span>
        <div className="tr-link">
          <input className="text" value={link} disabled={!supported} placeholder="Or paste a link: YouTube, or most video and podcast sites" onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLink()} />
          <button className="btn" disabled={!hasLink || busy || !supported} onClick={addLink}>{busy ? <Loader2 size={14} className="spin" /> : <Link size={14} />} Transcribe link</button>
        </div>
        {error && <p className="red small" role="alert">{error}</p>}
        <p className="muted small">
          {needs > 0 ? `The first time, this downloads about ${formatBytes(needs)} (once). ` : ''}
          The sound never leaves this computer; for a link, it’s downloaded from that site. Only transcribe what you have the right to use.
        </p>
      </section>

      {[...jobs].reverse().map((j) => <Job key={j.id} job={j} onOpen={() => { dismissJob(j.id); onOpen(j.id); }} />)}

      {info?.models.some((m) => m.installed) && (
        <section className="panel">
          <h4>Models on this computer</h4>
          {info.models.filter((m) => m.installed).map((m) => (
            <div key={m.id} className="img-model">
              <div className="flex"><div className="strong">{m.label}</div><div className="muted small">{formatBytes(m.size)} · {m.languages ? `${m.languages.length} languages` : '99 languages'}</div></div>
              <button className="btn danger sm" onClick={async () => {
                if (!confirm(`Delete ${m.label}? It frees ${formatBytes(m.size)}, and downloads again if you use it.`)) return;
                await host()!.transcribe.removeModel(m.id).catch((e) => setError(cleanError(e)));
                refreshTranscribe();
              }}><Trash2 size={13} /> Delete</button>
            </div>
          ))}
          <p className="muted small tr-note">{formatBytes(info.disk)} in all, with the speech engine and its tools. Powered by sherpa-onnx, yt-dlp, and ffmpeg.</p>
        </section>
      )}
    </main>
  );
}

const PHASES: Record<TranscribeJob['phase'], string> = {
  waiting: 'Waiting for its turn',
  installing: 'Downloading',
  fetching: 'Getting the sound from the link',
  preparing: 'Reading the sound',
  vocals: 'Taking out the music and noise',
  speakers: 'Telling the speakers apart (a few minutes for a long recording)',
  finding: 'Finding where the voices are',
  transcribing: 'Writing it down',
  done: 'Done',
  stopped: 'Stopped',
  error: 'Couldn’t finish',
};

function Job({ job, onOpen }: { job: TranscribeJob; onOpen: () => void }) {
  const running = isRunning(job);
  const pct = job.phase === 'installing' && job.total ? ((job.got ?? 0) / job.total) * 100 : job.pct;
  const live = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (live.current) live.current.scrollTop = live.current.scrollHeight;
  }, [job.segments.length]);
  return (
    <section className={`panel tr-job ${job.phase}`}>
      <div className="row gap">
        <div className="flex tr-job-text">
          <div className="strong tr-job-title">{job.title}</div>
          <div className={`small ${job.phase === 'error' ? 'red' : 'muted'}`} role={job.phase === 'error' ? 'alert' : undefined}>
            {job.phase === 'error' ? job.error : (
              <>
                {PHASES[job.phase]}
                {job.phase === 'installing' && ` ${job.file ?? ''} · ${formatBytes(job.got ?? 0)}${job.total ? ` of ${formatBytes(job.total)}` : ''}`}
                {job.phase !== 'installing' && running && pct !== undefined && ` · ${Math.round(pct)}%`}
              </>
            )}
          </div>
        </div>
        {running && <button className="btn sm" onClick={() => host()!.transcribe.stop(job.id)}><Square size={11} fill="currentColor" /> Stop</button>}
        {!running && job.segments.length > 0 && <button className="btn primary sm" onClick={onOpen}>{job.phase === 'done' ? 'Open' : 'Open what’s there'}</button>}
        {!running && <button className="icon-btn sm" title="Dismiss" onClick={() => dismissJob(job.id)}><X size={13} /></button>}
      </div>
      {running && job.phase !== 'waiting' && <div className={`progress ${pct === undefined ? 'busy' : ''}`}><div style={{ width: `${pct ?? 100}%` }} /></div>}
      {job.phase === 'done' && !job.segments.length && <p className="muted small">No words were found. If it’s a song or a noisy recording, try the lyrics option.</p>}
      {running && job.segments.length > 0 && (
        <div className="tr-live" ref={live}>
          {job.segments.slice(-40).map((s, i) => <p key={`${s.start}-${i}`}><span className="tr-time">{clock(s.start)}</span>{s.text}</p>)}
        </div>
      )}
    </section>
  );
}

// ---- reading and fixing one -------------------------------------------------------------------------

const QUESTIONS = [
  { label: 'Summarize', text: 'Summarize this transcript: the main points first, then anything decided or left to do. Answer in the language of the transcript.' },
  { label: 'Key points', text: 'List the key points of this transcript, each with the time where it comes up. Answer in the language of the transcript.' },
  { label: 'Translate to English', text: 'Translate this transcript into English. Keep the speakers and paragraphs.' },
  { label: 'Translate to Spanish', text: 'Translate this transcript into Spanish. Keep the speakers and paragraphs.' },
];

function Reader({ id, onGone }: { id: string; onGone: () => void }) {
  const [t, setT] = useState<Transcript | null>(null);
  const [time, setTime] = useState(0);
  const [editing, setEditing] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const player = useRef<HTMLAudioElement>(null);
  const busyChat = !!streaming.use();

  useEffect(() => {
    host()!.transcribe.get(id).then((x) => (x ? setT(x) : onGone())).catch(onGone);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const speakers = useMemo(() => [...new Set((t?.segments ?? []).flatMap((s) => (s.speaker === undefined ? [] : [s.speaker])))].sort((a, b) => a - b), [t]);
  const langs = useMemo(() => {
    const secs: Record<string, number> = {};
    for (const s of t?.segments ?? []) if (s.lang) secs[s.lang] = (secs[s.lang] ?? 0) + s.end - s.start;
    return Object.entries(secs).sort((a, b) => b[1] - a[1]).map(([l]) => languageName(l));
  }, [t]);
  if (!t) return <main className="page" />;

  const save = async (patch: { title?: string; names?: Record<string, string>; segments?: TranscriptSegment[] }) => {
    setT({ ...t, ...patch });
    try {
      await host()!.transcribe.update(id, patch);
      if (patch.title) refreshTranscripts();
    } catch (e) {
      setError(cleanError(e));
    }
  };
  const change = (i: number, patch: Partial<TranscriptSegment> | null) =>
    save({ segments: patch ? t.segments.map((s, k) => (k === i ? { ...s, ...patch } : s)) : t.segments.filter((_, k) => k !== i) });
  const jump = (s: number) => {
    const p = player.current;
    if (!p) return;
    p.currentTime = s;
    p.play().catch(() => {});
  };
  const current = !t.audio ? -1 : t.segments.findIndex((s) => time >= s.start && time < s.end);
  const ask = (text: string) => {
    const chat = chatController.current?.startChat(text, undefined, [{ name: fileName(t.title, 'txt'), text: formatTranscript(t, 'times') }]);
    if (chat) openChatRequest.set(chat);
    else setError(busyChat ? 'A chat is still answering. Try again when it’s done.' : 'Pick a model in the Chat tab first.');
  };

  return (
    <main className="page tr-reader">
      <header className="page-head">
        <div className="flex">
          <input className="tr-title" defaultValue={t.title} aria-label="Title" onBlur={(e) => e.target.value.trim() && e.target.value !== t.title && save({ title: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          <p className="muted small">
            {clock(t.duration)} · {new Date(t.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
            {langs.length ? ` · ${langs.slice(0, 3).join(', ')}` : ''}
            {t.source.kind === 'link' && <> · <a href={t.source.url} target="_blank" rel="noreferrer">{t.source.uploader ?? 'Open the link'}</a></>}
            {t.partial && <span className="amber"> · partial: it was stopped before the end</span>}
          </p>
        </div>
      </header>

      <div className="tr-bar">
        {t.audio && <audio ref={player} controls preload="metadata" src={`penumbra-audio://a/${id}`} onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} />}
        <button className="btn sm" onClick={() => { copyText(formatTranscript(t, 'txt')); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}</button>
        <label className="btn sm tr-export" title="Save as a file">
          <FileDown size={13} /> Export
          <select value="" aria-label="Export as" onChange={(e) => {
            const f = FORMATS.find((x) => x.id === (e.target.value as Format));
            if (f) downloadFile(fileName(t.title, f.ext), formatTranscript(t, f.id), 'text/plain');
          }}>
            <option value="" disabled>Export as</option>
            {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </label>
        <button className="btn danger sm" title="Move to the Trash" onClick={async () => {
          if (!confirm(`Move “${t.title}” and its sound to the Trash?${t.source.kind === 'file' ? ' Your original file stays where it is.' : ''}`)) return;
          await host()!.transcribe.remove(id).catch((e) => setError(cleanError(e)));
          await refreshTranscripts();
          onGone();
        }}><Trash2 size={13} /></button>
      </div>
      {error && <p className="red small" role="alert">{error}</p>}

      <section className="panel tr-ask">
        <div className="row gap">
          <input className="text" value={question} placeholder="Ask a model about this…" onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && question.trim() && ask(question.trim())} />
          <button className="btn" disabled={!question.trim() || busyChat} onClick={() => ask(question.trim())}><MessageSquare size={13} /> Ask in a chat</button>
        </div>
        <div className="tr-quick">{QUESTIONS.map((q) => <button key={q.label} className="btn sm" disabled={busyChat} onClick={() => ask(q.text)}>{q.label}</button>)}</div>
      </section>

      {speakers.length > 0 && (
        <div className="tr-speakers">
          {speakers.map((n) => (
            <label key={n} style={{ '--who': colorOf(n) } as React.CSSProperties} title="Name this speaker">
              <span className="tr-dot" />
              <input key={t.names[n] ?? ''} defaultValue={t.names[n] ?? ''} placeholder={`Speaker ${n + 1}`} onBlur={(e) => e.target.value.trim() !== (t.names[n] ?? '') && save({ names: { ...t.names, [n]: e.target.value.trim() } })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
            </label>
          ))}
        </div>
      )}

      <div className="tr-text">
        {blocks(t.segments).map((b) => (
          <div key={b.items[0].i} className="tr-block">
            <button className="tr-time" onClick={() => jump(b.start)} disabled={!t.audio} title="Play from here">{clock(b.start)}</button>
            <div className="tr-lines">
              {b.speaker !== undefined && <div className="tr-who" style={{ color: colorOf(b.speaker) }}>{speakerName(t, b.speaker)}</div>}
              {b.items.map(({ s, i }) => editing === i ? (
                <LineEditor key={i} s={s} speakers={speakers} nameOf={(n) => speakerName(t, n)} onDone={(patch) => { setEditing(null); if (patch !== undefined) change(i, patch); }} />
              ) : (
                <span key={i} className={`tr-line ${t.lyrics ? 'sung' : ''} ${i === current ? 'now' : ''}`} role="button" tabIndex={0} title={`${clock(s.start)} · ${t.audio ? 'click to play, ' : ''}double-click to edit`} onClick={() => jump(s.start)} onDoubleClick={() => { player.current?.pause(); setEditing(i); }} onKeyDown={(e) => e.key === 'Enter' && setEditing(i)}>{s.text} </span>
              ))}
            </div>
          </div>
        ))}
        {!t.segments.length && <p className="muted">No words were found.</p>}
      </div>
      <p className="muted small">{t.audio ? 'Click a line to hear it, double-click' : 'Double-click a line'} to fix its words{speakers.length ? ' or who said it' : ''}. Transcripts can have mistakes, so check names, numbers, and quotes.</p>
    </main>
  );
}

/** `onDone` gets the change, null to delete the line, or nothing to leave it. */
function LineEditor({ s, speakers, nameOf, onDone }: { s: TranscriptSegment; speakers: number[]; nameOf: (n: number) => string; onDone: (patch?: Partial<TranscriptSegment> | null) => void }) {
  const [text, setText] = useState(s.text);
  const [who, setWho] = useState(s.speaker);
  const spare = speakers.length ? Math.max(...speakers) + 1 : 0;
  const ok = () => onDone(text.trim() ? { text: text.trim(), ...(who === undefined ? {} : { speaker: who }) } : null);
  return (
    <div className="tr-edit">
      <textarea autoFocus rows={2} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ok(); } if (e.key === 'Escape') onDone(); }} />
      <div className="row gap">
        {who !== undefined && (
          <select className="wide-select" value={who} aria-label="Who says it" onChange={(e) => setWho(Number(e.target.value))}>
            {speakers.map((n) => <option key={n} value={n}>{nameOf(n)}</option>)}
            <option value={spare}>New speaker</option>
          </select>
        )}
        <button className="btn danger sm" onClick={() => onDone(null)}>Delete line</button>
        <span className="flex" />
        <button className="btn sm" onClick={() => onDone()}>Cancel</button>
        <button className="btn primary sm" onClick={ok}>Save</button>
      </div>
    </div>
  );
}
