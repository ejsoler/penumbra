// The Transcribe tab: turn audio, video, and video links into text on this computer, then read, fix, export,
// or ask a chat model about it. The work is done in electron/transcribe.cjs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes } from '../api';
import { copyText, downloadFile } from '../components/ContextMenu';
import { AudioLines, Check, ChevronDown, ChevronRight, Copy, Download, FileDown, FileText, FolderOpen, Link, Loader2, MessageSquare, Mic, Monitor, Music, Pause, Play, Plus, Search, Square, Trash2, X } from '../components/icons';
import { compact, searchSpeechModels, type HfModel } from '../hf';
import { host, type SpeechDownload, type SpeechRepo, type TranscribeJob, type TranscribeModel, type TranscribeOptions, type Transcript, type TranscriptSegment } from '../host';
import { cleanError } from '../images';
import { pauseRecording, startRecording, stopRecording, useIsRecording, useRecording } from '../recorder';
import { chatController, openChatRequest, streaming } from '../session';
import { usePersistent } from '../store';
import {
  blocks, clock, dismissJob, dismissSpeechDownload, fileName, FORMATS, formatTranscript, isDownloading, isRunning, languageName, languages, refreshTranscribe, refreshTranscripts, speakerName, useTranscripts, type Format,
} from '../transcripts';

const DEFAULTS: TranscribeOptions = { model: 'parakeet-ultra', language: '', lyrics: false, speakers: null };
type Tab = 'new' | 'models' | 'find';

const COLORS = ['#a597ff', '#3ecf8e', '#f0b44c', '#5ab0f6', '#f28cb1', '#e08a5b', '#7fd6d6', '#c3d35a'];
const colorOf = (n: number) => COLORS[n % COLORS.length];

export function TranscribeView() {
  const { info, jobs, list } = useTranscripts();
  const [selected, setSelected] = usePersistent<string | null>('ollama-gui.transcript', null);
  const [tab, setTab] = usePersistent<Tab>('ollama-gui.transcribeTab', 'new');
  const recording = useIsRecording();
  const open = selected && list?.some((t) => t.id === selected) ? selected : null;

  if (!host()) return <main className="page"><p className="muted">Transcribing needs the desktop app.</p></main>;
  return (
    <>
      <aside className="sidebar">
        <div className="sidebar-head">
          <span className="sidebar-title">Transcripts</span>
          <button className="icon-btn" onClick={() => { setSelected(null); setTab('new'); }} title="New transcript"><Plus size={16} /></button>
        </div>
        <div className="conv-list">
          {recording && (
            <div className={`conv-item ${!open && tab === 'new' ? 'active' : ''}`} onClick={() => { setSelected(null); setTab('new'); }}>
              <span className="tr-rec-dot" />
              <div className="conv-text"><span className="conv-title">Recording…</span></div>
            </div>
          )}
          {list?.length === 0 && <p className="muted small pad">Your transcripts will be listed here.</p>}
          {list?.map((t) => (
            <div key={t.id} className={`conv-item ${open === t.id ? 'active' : ''}`} onClick={() => setSelected(t.id)} title={t.preview}>
              {t.lyrics ? <Music size={14} className="muted" /> : t.source.kind === 'link' ? <Link size={14} className="muted" /> : t.source.kind === 'recording' ? <Mic size={14} className="muted" /> : <FileText size={14} className="muted" />}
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
        : <Main tab={tab} setTab={setTab} jobs={jobs} supported={info?.supported !== false} onOpen={setSelected} />}
    </>
  );
}

// ---- a new transcript -------------------------------------------------------------------------------

function Main({ tab, setTab, jobs, supported, onOpen }: { tab: Tab; setTab: (t: Tab) => void; jobs: TranscribeJob[]; supported: boolean; onOpen: (id: string) => void }) {
  const { info, downloads } = useTranscripts();
  const [stored, setStored] = usePersistent<TranscribeOptions>('ollama-gui.transcribeOptions', DEFAULTS);
  // The model picked last may have been deleted since.
  const offered = info?.models.filter((m) => m.installed || m.main) ?? [];
  const o = { ...DEFAULTS, ...stored };
  if (info && !offered.some((m) => m.id === o.model)) Object.assign(o, { model: DEFAULTS.model });
  const set = (patch: Partial<TranscribeOptions>) => {
    const next = { ...o, ...patch };
    const langs = info?.models.find((m) => m.id === next.model)?.languages;
    if (langs && !langs.includes(next.language)) next.language = '';
    setStored(next);
  };
  const use = (model: string) => {
    set({ model });
    setTab('new');
  };
  const [over, setOver] = useState(false);
  const files = useRef<(paths: string[]) => void>(() => {});
  const mine = info?.models.filter((m) => m.installed).length;
  const dropping = tab === 'new' && supported;

  return (
    <main
      className="page"
      onDragOver={(e) => { e.preventDefault(); setOver(dropping); }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (dropping) files.current([...e.dataTransfer.files].map((f) => host()!.transcribe.pathOf(f)).filter(Boolean));
      }}
    >
      <header className="page-head">
        <div>
          <h1><AudioLines size={20} className="accent" /> Transcribe</h1>
          <p className="muted">Turn recordings, videos, and songs into text, on this computer.</p>
        </div>
        <div className="seg seg-wide">
          <button className={tab === 'new' ? 'on' : ''} onClick={() => setTab('new')}><AudioLines size={13} /> Transcribe</button>
          <button className={tab === 'models' ? 'on' : ''} onClick={() => setTab('models')}>My models{mine ? ` (${mine})` : ''}</button>
          <button className={tab === 'find' ? 'on' : ''} onClick={() => setTab('find')}><Search size={13} /> Find models</button>
        </div>
      </header>
      {!supported && <div className="banner warn">There’s no speech engine for this computer yet.</div>}
      {downloads.length > 0 && (
        <section className="panel">
          <h4>Downloads</h4>
          {downloads.map((d) => <DownloadRow key={d.id} d={d} />)}
        </section>
      )}
      {tab === 'new' && <New o={o} set={set} offered={offered} over={over} files={files} jobs={jobs} supported={supported} onOpen={onOpen} />}
      {tab === 'models' && <Models current={o.model} onUse={use} onFind={() => setTab('find')} />}
      {tab === 'find' && <Find onUse={use} />}
    </main>
  );
}

function New({ o, set, offered, over, files, jobs, supported, onOpen }: { o: TranscribeOptions; set: (patch: Partial<TranscribeOptions>) => void; offered: TranscribeModel[]; over: boolean; files: { current: (paths: string[]) => void }; jobs: TranscribeJob[]; supported: boolean; onOpen: (id: string) => void }) {
  const { info } = useTranscripts();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [needs, setNeeds] = useState(0);
  const model = info?.models.find((m) => m.id === o.model);
  const [terms, setTerms] = usePersistent('ollama-gui.transcribeTerms', '');
  const asked: TranscribeOptions = { ...o, terms: model?.terms ? terms.split(/[,\n]/).map((t) => t.trim()).filter(Boolean) : [] };
  // From measurements on real meetings and calls, and noisy speech. On songs they came out even.
  const ultra = offered.find((m) => m.id === 'parakeet-ultra');
  const suggest = !o.lyrics && o.model !== 'parakeet-ultra' && (!o.language || ultra?.languages?.includes(o.language)) ? ultra : undefined;
  const langs = useMemo(() => languages(model?.languages), [model?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasLink = !!link.trim();
  const active = jobs.some(isRunning);

  useEffect(() => {
    host()!.transcribe.needs(o, hasLink).then(setNeeds).catch(() => {});
  }, [o.model, o.lyrics, o.speakers === null, hasLink, active, info]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (sources: { file?: string; url?: string }[]) => {
    setError('');
    setBusy(true);
    try {
      for (const s of sources) await host()!.transcribe.add({ ...s, options: asked });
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
  const addFiles = (paths: string[]) => { if (paths.length) add(paths.map((file) => ({ file }))); };
  files.current = addFiles;

  return (
    <>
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
            <select className="wide-select" value={o.model} onChange={(e) => set({ model: e.target.value })}>
              {offered.map((m) => <option key={m.id} value={m.id}>{m.label}{m.installed ? '' : ` (${formatBytes(m.size)} download)`}</option>)}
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
        <label className="field slim column tr-terms">
          <span>Names and words to listen for</span>
          <input className="text" value={terms} disabled={!model?.terms} placeholder={model?.terms ? 'People, companies, and jargon, separated by commas' : `${model?.label ?? 'This model'} can’t use these. Parakeet Ultra can.`} onChange={(e) => setTerms(e.target.value)} />
        </label>
        {suggest && <p className="small tr-note">For meetings, calls, and noisy speech, {suggest.label} made fewer mistakes in our tests. <button className="link-btn" onClick={() => set({ model: suggest.id })}>Use it</button></p>}
        {model && <p className="muted small tr-note">{model.note}{o.speakers === 0 ? ' If you know how many people speak, say so: counting them is approximate.' : ''}</p>}
      </section>

      <Meeting options={asked} supported={supported} />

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
    </>
  );
}

// ---- models: downloads, the ones here, and more on Hugging Face --------------------------------------

const languagesText = (l?: string[] | null) => (!l ? '99 languages' : !l.length ? 'see its page for the languages' : l.length > 4 ? `${l.length} languages` : l.map(languageName).join(', '));

function DownloadRow({ d }: { d: SpeechDownload }) {
  const others = useTranscripts().downloads.some((x) => x.id !== d.id && x.phase === 'downloading');
  const pct = d.total ? Math.min(100, ((d.got ?? 0) / d.total) * 100) : undefined;
  return (
    <div className={`download ${d.phase === 'error' ? 'error' : d.phase === 'done' ? 'done' : ''}`}>
      <div className="row gap img-dl-head">
        <span className="strong flex">{d.label}</span>
        <span className={`small ${d.phase === 'error' ? 'red' : 'muted'}`} role={d.phase === 'error' ? 'alert' : undefined}>
          {d.phase === 'waiting' ? (others ? 'Waiting for the other downloads' : 'Starting…')
            : d.phase === 'downloading' ? `${d.file && d.file !== d.label ? `${d.file} · ` : ''}${formatBytes(d.got ?? 0)}${d.total ? ` of ${formatBytes(d.total)} (${Math.floor(pct!)}%)` : ''}`
            : d.phase === 'done' ? 'Ready'
            : d.phase === 'cancelled' ? 'Cancelled'
            : d.error}
        </span>
        {isDownloading(d)
          ? <button className="btn sm" onClick={() => host()!.transcribe.cancelDownload(d.id)}>Cancel</button>
          : <button className="icon-btn sm" title="Dismiss" onClick={() => dismissSpeechDownload(d.id)}><X size={13} /></button>}
      </div>
      {isDownloading(d) && <div className={`progress ${d.phase === 'downloading' && pct === undefined ? 'busy' : ''}`}><div style={{ width: `${d.phase === 'waiting' ? 0 : pct ?? 100}%` }} /></div>}
    </div>
  );
}

/** Download, or what it's doing instead. */
function DownloadButton({ id, repo, onError, label = 'Download' }: { id: string; repo?: string; onError: (e: string) => void; label?: string }) {
  const busy = isDownloading(useTranscripts().downloads.find((d) => d.id === id));
  return (
    <button className={`btn sm ${label === 'Download' ? 'primary' : ''}`} disabled={busy} onClick={() => { onError(''); host()!.transcribe.download({ id, repo }).catch((e) => onError(cleanError(e))); }}>
      {busy ? <Loader2 size={13} className="spin" /> : <Download size={13} />} {busy ? 'Downloading' : label}
    </button>
  );
}

function Models({ current, onUse, onFind }: { current: string; onUse: (id: string) => void; onFind: () => void }) {
  const { info } = useTranscripts();
  const [error, setError] = useState('');
  if (!info) return null;
  const mine = info.models.filter((m) => m.installed);
  const remove = async (id: string, label: string, size: number) => {
    if (!confirm(`Delete ${label}? It frees ${formatBytes(size)}. You can download it again later.`)) return;
    setError('');
    await host()!.transcribe.removeModel(id).catch((e) => setError(cleanError(e)));
    refreshTranscribe();
  };
  return (
    <>
      {error && <p className="red small" role="alert">{error}</p>}
      <section className="panel">
        <h4>Speech models</h4>
        {!mine.length && <p className="muted small">None yet. Your first transcription downloads the one you pick, or get one in <button className="link-btn" onClick={onFind}>Find models</button>.</p>}
        {mine.map((m) => (
          <div key={m.id} className="img-model">
            <div className="flex">
              <div className="strong">{m.label}</div>
              <div className="muted small">{formatBytes(m.size)} · {languagesText(m.languages)} · {m.repo}</div>
            </div>
            {m.id === current ? <span className="muted small tr-using"><Check size={13} /> In use</span> : <button className="btn sm" onClick={() => onUse(m.id)}>Use it</button>}
            <button className="btn danger sm" onClick={() => remove(m.id, m.label, m.size)}><Trash2 size={13} /> Delete</button>
          </div>
        ))}
      </section>
      <section className="panel">
        <h4>Extras</h4>
        <p className="muted small">Each one downloads by itself the first time an option needs it. Get them now to work without internet later.</p>
        {info.helpers.map((h) => (
          <div key={h.id} className="img-model">
            <div className="flex">
              <div className="strong">{h.label}</div>
              <div className="muted small">{h.installed ? '' : 'About '}{formatBytes(h.size)}{h.version && ` · version ${h.version}`} · {h.note}</div>
            </div>
            {!h.installed && <DownloadButton id={h.id} onError={setError} />}
            {h.installed && h.id === 'link' && <DownloadButton id={h.id} onError={setError} label="Update" />}
            {h.installed && <button className="btn danger sm" onClick={() => remove(h.id, h.label, h.size)}><Trash2 size={13} /> Delete</button>}
          </div>
        ))}
        <div className="row gap img-foot">
          <span className="muted small flex">Speech engine: sherpa-onnx {info.engine ?? '(not installed yet)'}. {formatBytes(info.disk)} on disk in all, shared by every profile.</span>
          <button className="btn sm" onClick={() => host()!.transcribe.openModels()}><FolderOpen size={13} /> Open folder</button>
        </div>
      </section>
    </>
  );
}

function Find({ onUse }: { onUse: (id: string) => void }) {
  const { info } = useTranscripts();
  const [query, setQuery] = useState('whisper');
  const [results, setResults] = useState<HfModel[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const latest = useRef(0);

  const search = async () => {
    const mine = ++latest.current;
    setBusy(true);
    setError('');
    try {
      const found = await searchSpeechModels(query, languages());
      if (mine === latest.current) setResults(found);
    } catch (e) {
      if (mine === latest.current) setError(cleanError(e));
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  };
  useEffect(() => {
    search();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <section className="panel">
        <h4>Suggested</h4>
        {info?.models.filter((m) => m.suggested).map((m) => (
          <div key={m.id} className="img-model">
            <div className="flex"><div className="strong">{m.label}</div><div className="muted small">{formatBytes(m.size)} · {m.note}</div></div>
            {m.installed ? <button className="btn sm" onClick={() => onUse(m.id)}>Use it</button> : <DownloadButton id={m.id} onError={setError} />}
          </div>
        ))}
      </section>
      <section className="panel">
        <h4>On Hugging Face</h4>
        <div className="row gap">
          <input className="text" value={query} aria-label="Search speech models" placeholder="Search speech models: whisper, parakeet, german…" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} />
          <button className="btn" onClick={search} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <Search size={14} />} Search</button>
        </div>
        <p className="muted small img-find-opts">Whisper and NeMo (Parakeet, FastConformer) models converted for sherpa-onnx, including versions tuned for one language. Most are made by the community, and quality varies.</p>
        {error && <p className="red small" role="alert">{error}</p>}
        {results && !results.length && !busy && <p className="muted small">Nothing Penumbra can run. Try a language’s name in English, or “whisper”.</p>}
        <div className="img-results">
          {results?.map((r) => <Result key={r.id} model={r} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} onUse={onUse} />)}
        </div>
      </section>
    </>
  );
}

function Result({ model, open, onToggle, onUse }: { model: HfModel; open: boolean; onToggle: () => void; onUse: (id: string) => void }) {
  const { info } = useTranscripts();
  const [repo, setRepo] = useState<SpeechRepo | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open || repo) return;
    setError('');
    host()!.transcribe.inspect(model.id).then(setRepo).catch((e) => setError(cleanError(e)));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`img-result ${open ? 'open' : ''}`}>
      <button className="img-result-head" onClick={onToggle} aria-expanded={open}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span className="strong flex">{model.id}</span>
        {(model.downloads > 0 || model.likes > 0) && <span className="muted small">{model.downloads > 0 && <><Download size={11} /> {compact(model.downloads)} · </>}♥ {compact(model.likes)}</span>}
      </button>
      {open && (
        <div className="img-files">
          {error && <p className="red small" role="alert">{error}</p>}
          {!repo && !error && <p className="muted small"><Loader2 size={12} className="spin" /> Looking at the model…</p>}
          {repo && (repo.kind
            ? <p className="muted small">{repo.kind === 'whisper' ? 'Whisper' : 'NeMo'} model · {languagesText(repo.languages)} · <a href={`https://huggingface.co/${model.id}`} target="_blank" rel="noreferrer">its page</a>{info?.engine ? '' : '. The first model also downloads the speech engine (about 90 MB)'}</p>
            : <p className="amber small">{repo.reason}</p>)}
          {repo?.variants.map((v) => (
            <div key={v.id} className="img-file">
              <span className="small flex"><span className="mono">{v.name}</span> <span className="muted">{v.compact ? 'compact, recommended' : 'full precision: larger and slower'}</span></span>
              <span className="muted small">{formatBytes(v.size)}</span>
              {info?.models.some((m) => m.id === v.id && m.installed)
                ? <button className="btn sm" onClick={() => onUse(v.id)}>Use it</button>
                : <DownloadButton id={v.id} repo={model.id} onError={setError} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- recording a meeting -----------------------------------------------------------------------------

function Meeting({ options, supported }: { options: TranscribeOptions; supported: boolean }) {
  const { info, downloads } = useTranscripts();
  const rec = useRecording();
  const [use, setUse] = usePersistent('ollama-gui.recordFrom', { microphone: true, computer: true, deviceId: '' });
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [needs, setNeeds] = useState<number | null>(null);
  const [error, setError] = useState('');
  const text = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = () => navigator.mediaDevices.enumerateDevices().then((d) => setDevices(d.filter((x) => x.kind === 'audioinput' && x.deviceId && x.deviceId !== 'default' && x.label))).catch(() => {});
    list();
    navigator.mediaDevices.addEventListener('devicechange', list);
    return () => navigator.mediaDevices.removeEventListener('devicechange', list);
  }, [rec.phase]);
  useEffect(() => {
    host()!.transcribe.recordNeeds(options).then(setNeeds).catch(() => {});
  }, [options.model, options.speakers === null, info]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (text.current) text.current.scrollTop = text.current.scrollHeight;
  }, [rec.segments.length, rec.partial]);

  const both = rec.microphone && rec.computer;
  if (rec.phase !== 'off') {
    const who = (n?: number) => both && <span className="tr-live-who" style={{ color: colorOf(n ?? 0) }}>{n ? 'Them' : 'Me'}</span>;
    return (
      <section className="panel tr-rec">
        <div className="row gap tr-rec-head">
          <span className={`tr-rec-dot ${rec.phase === 'on' ? '' : 'still'}`} />
          <span className="strong flex">{rec.phase === 'starting' ? 'Starting…' : rec.phase === 'stopping' ? 'Finishing…' : `${rec.phase === 'paused' ? 'Paused' : 'Recording'} · ${clock(rec.seconds)}`}</span>
          {rec.microphone && <span className="tr-level" title="Microphone"><Mic size={13} /><i><b style={{ width: `${Math.min(100, Math.sqrt(rec.levels[0]) * 100)}%` }} /></i></span>}
          {rec.computer && <span className="tr-level" title="Computer’s sound"><Monitor size={13} /><i><b style={{ width: `${Math.min(100, Math.sqrt(rec.levels[1]) * 100)}%` }} /></i></span>}
          <button className="btn sm" disabled={rec.phase !== 'on' && rec.phase !== 'paused'} onClick={pauseRecording}>{rec.phase === 'paused' ? <><Play size={12} /> Resume</> : <><Pause size={12} /> Pause</>}</button>
          <button className="btn danger sm" disabled={rec.phase !== 'on' && rec.phase !== 'paused'} onClick={() => stopRecording().catch((e) => setError(cleanError(e)))}><Square size={11} fill="currentColor" /> Stop</button>
        </div>
        {rec.warning && <p className="amber small" role="alert">{rec.warning}</p>}
        {rec.phase === 'on' && rec.seconds > 8 && rec.microphone && rec.silent[0] && <p className="amber small">Nothing is coming from the microphone. <button className="link-btn" onClick={() => host()!.transcribe.openPrivacy('microphone')}>Check that it’s allowed</button>, or pick another one.</p>}
        {rec.phase === 'on' && rec.seconds > 8 && rec.computer && rec.silent[1] && <p className="amber small">No sound from the computer so far. If someone is talking, <button className="link-btn" onClick={() => host()!.transcribe.openPrivacy('computer')}>check that Penumbra may record it</button>.</p>}
        <div className="tr-live tr-meeting" ref={text} aria-live="polite">
          {!rec.segments.length && !rec.partial.some(Boolean) && <p className="muted">What’s said shows up here.</p>}
          {rec.segments.slice(-200).map((s, i) => <p key={`${s.start}-${s.speaker}-${i}`}><span className="tr-time">{clock(s.start)}</span>{who(s.speaker)}{s.text}</p>)}
          {[1, 0].map((n) => rec.partial[n] && <p key={`now${n}`} className="muted"><span className="tr-time">…</span>{who(n)}{rec.partial[n]}</p>)}
        </div>
        <p className="muted small">This is a first draft. When you stop, Penumbra listens to all of it again and writes the final transcript.</p>
      </section>
    );
  }

  const model = info?.models.find((m) => m.id === options.model);
  const getting = downloads.some(isDownloading);
  const start = async () => {
    setError('');
    const when = new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    await startRecording({ ...use, options, title: `Meeting, ${when}` }).catch((e) => setError(cleanError(e)));
  };
  const get = async () => {
    setError('');
    const t = host()!.transcribe;
    try {
      await t.download({ id: options.model });
      if (options.speakers !== null) await t.download({ id: 'speakers' });
    } catch (e) {
      setError(cleanError(e));
    }
  };
  return (
    <section className="panel">
      <h4>Record a meeting</h4>
      <div className="tr-from">
        <label className="check-row inline"><input type="checkbox" checked={use.microphone} onChange={(e) => setUse({ ...use, microphone: e.target.checked })} /><Mic size={14} /> <span>Your microphone</span></label>
        {use.microphone && devices.length > 1 && (
          <select className="wide-select" aria-label="Which microphone" value={devices.some((d) => d.deviceId === use.deviceId) ? use.deviceId : ''} onChange={(e) => setUse({ ...use, deviceId: e.target.value })}>
            <option value="">The system’s choice</option>
            {devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
          </select>
        )}
        <label className="check-row inline"><input type="checkbox" checked={use.computer} onChange={(e) => setUse({ ...use, computer: e.target.checked })} /><Monitor size={14} /> <span>The computer’s sound (the others in a call)</span></label>
      </div>
      <div className="row gap tr-rec-go">
        {needs
          ? <button className="btn primary" disabled={!supported || getting} onClick={get}>{getting ? <Loader2 size={14} className="spin" /> : <Download size={14} />} {getting ? 'Downloading…' : `Get what it needs (${formatBytes(needs)})`}</button>
          : <button className="btn primary" disabled={!supported || needs === null || (!use.microphone && !use.computer)} onClick={start}><Mic size={14} /> Start recording</button>}
        <span className="muted small flex">
          {use.microphone && use.computer ? 'Works with any call app, and no bot joins. You’re “Me” and the others are “Them”.' : use.microphone ? 'For a meeting in the room. Choose Speakers above to tell people apart.' : use.computer ? 'For a webinar, or anything else this computer plays.' : 'Pick at least one.'}
          {model?.languages === undefined && model ? ` ${model.label} is slower, so the live text can lag.` : ''}
        </span>
      </div>
      {error && <p className="red small" role="alert">{error}</p>}
      <p className="muted small tr-note">Tell everyone they’re being recorded: in many places the law requires it. The sound stays on this computer.</p>
    </section>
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
            {t.source.kind === 'recording' && ' · Recorded'}
            {t.source.kind === 'link' && <> · <a href={t.source.url} target="_blank" rel="noreferrer">{t.source.uploader ?? 'Open the link'}</a></>}
            {t.partial && <span className="amber"> · {t.source.kind === 'recording' ? 'first draft: the final one is still to come, or was stopped' : 'partial: it was stopped before the end'}</span>}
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
