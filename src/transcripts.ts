// Transcripts: jobs under way, the finished ones, and turning them into text and subtitle files.
// The work happens in the main process (electron/transcribe.cjs); this keeps the app's view of it.
import { useSyncExternalStore } from 'react';
import { host, type SpeechDownload, type TranscribeJob, type TranscribeState, type Transcript, type TranscriptRow, type TranscriptSegment } from './host';

interface State {
  info: TranscribeState | null;
  jobs: TranscribeJob[];
  list: TranscriptRow[] | null;
  downloads: SpeechDownload[];
}
let state: State = { info: null, jobs: [], list: null, downloads: [] };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useTranscripts = () => useSyncExternalStore(subscribe, () => state);

const FINISHED = ['done', 'stopped', 'error'];
export const isRunning = (j: TranscribeJob) => !FINISHED.includes(j.phase);
export const useTranscribing = () => useSyncExternalStore(subscribe, () => state.jobs.some(isRunning));

export const refreshTranscripts = async () => set({ list: (await host()?.transcribe.list().catch(() => null)) ?? [] });
export const refreshTranscribe = async () => {
  const info = await host()?.transcribe.state().catch(() => null);
  if (info) set({ info });
};

let started = false;
/** Starts listening for jobs (once, at app start), and picks up any that were going before a reload. */
export async function startTranscripts() {
  const h = host();
  if (!h || started) return;
  started = true;
  h.transcribe.onEvent(({ segment, segments: _, ...job }: Omit<TranscribeJob, 'segments'> & { segment?: TranscriptSegment; segments?: unknown }) => {
    const old = state.jobs.find((j) => j.id === job.id);
    const next: TranscribeJob = { ...job, segments: segment ? [...(old?.segments ?? []), segment] : old?.segments ?? [] };
    set({ jobs: old ? state.jobs.map((j) => (j.id === job.id ? next : j)) : [...state.jobs, next] });
    if (FINISHED.includes(job.phase)) {
      refreshTranscripts();
      refreshTranscribe();
    }
  });
  h.transcribe.onDownload((d) => {
    set({ downloads: state.downloads.some((x) => x.id === d.id) ? state.downloads.map((x) => (x.id === d.id ? d : x)) : [...state.downloads, d] });
    if (d.phase === 'done' || d.phase === 'cancelled') refreshTranscribe();
  });
  const info = await h.transcribe.state().catch(() => null);
  if (info) set({ info, downloads: info.downloads, jobs: [...info.jobs, ...state.jobs.filter((j) => !info.jobs.some((x) => x.id === j.id))] });
  refreshTranscripts();
}

export const isDownloading = (d?: SpeechDownload) => d?.phase === 'waiting' || d?.phase === 'downloading';
export const dismissSpeechDownload = (id: string) => set({ downloads: state.downloads.filter((d) => d.id !== id) });
export const dismissJob = (id: string) => set({ jobs: state.jobs.filter((j) => j.id !== id) });

// ---- languages --------------------------------------------------------------------------------------

/** What Whisper understands. */
const CODES = 'af am ar as az ba be bg bn bo br bs ca cs cy da de el en es et eu fa fi fo fr gl gu ha haw he hi hr ht hu hy id is it ja ka kk km kn ko la lb ln lo lt lv mg mi mk ml mn mr ms mt my ne nl nn no oc pa pl ps pt ro ru sa sd si sk sl sn so sq sr su sv sw ta te tg th tk tl tr tt uk ur uz vi yi yo yue zh'.split(' ');
const names = new Intl.DisplayNames(['en'], { type: 'language' });
export const languageName = (code: string) => {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
};
export const languages = (only?: string[]) => (only ?? CODES).map((code) => ({ code, name: languageName(code) })).sort((a, b) => a.name.localeCompare(b.name));

// ---- text and files ---------------------------------------------------------------------------------

const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, '0');
/** 1:05 or 1:02:05. */
export const clock = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}:${pad((s % 3600) / 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`);
const stamp = (s: number, dot: string) => {
  const ms = Math.round(s * 1000); // rounded first, so 1.9996 s doesn't become "1,1000"
  return `${pad(ms / 3600000)}:${pad((ms / 60000) % 60)}:${pad((ms / 1000) % 60)}${dot}${pad(ms % 1000, 3)}`;
};

export const speakerName = (t: { names: Record<string, string> }, n: number) => t.names[n]?.trim() || `Speaker ${n + 1}`;

/** Lines in a row by the same speaker, as one block; without speakers, a new block after a long pause. */
export function blocks(segments: TranscriptSegment[]) {
  const out: { speaker?: number; start: number; items: { s: TranscriptSegment; i: number }[] }[] = [];
  segments.forEach((s, i) => {
    const last = out[out.length - 1];
    const prev = last?.items[last.items.length - 1].s;
    if (last && prev && last.speaker === s.speaker && s.start - prev.end < 3 && s.end - last.start < 120) last.items.push({ s, i });
    else out.push({ speaker: s.speaker, start: s.start, items: [{ s, i }] });
  });
  return out;
}

export type Format = 'txt' | 'times' | 'md' | 'srt' | 'vtt' | 'lrc';
export const FORMATS: { id: Format; label: string; ext: string }[] = [
  { id: 'txt', label: 'Text', ext: 'txt' },
  { id: 'times', label: 'Text with times', ext: 'txt' },
  { id: 'md', label: 'Markdown', ext: 'md' },
  { id: 'srt', label: 'Subtitles (.srt)', ext: 'srt' },
  { id: 'vtt', label: 'Web subtitles (.vtt)', ext: 'vtt' },
  { id: 'lrc', label: 'Synced lyrics (.lrc)', ext: 'lrc' },
];

export function formatTranscript(t: Transcript, format: Format): string {
  const who = (s: { speaker?: number }) => (s.speaker === undefined ? '' : `${speakerName(t, s.speaker)}: `);
  // Lyrics read as lines; speech reads as paragraphs.
  const join = t.lyrics ? '\n' : ' ';
  const para = (b: ReturnType<typeof blocks>[number]) => b.items.map((x) => x.s.text).join(join);
  switch (format) {
    case 'txt':
      return `${blocks(t.segments).map((b) => who(b) + para(b)).join('\n\n')}\n`;
    case 'times':
      return `${t.segments.map((s) => `[${clock(s.start)}] ${who(s)}${s.text}`).join('\n')}\n`;
    case 'md': {
      const from = t.source.kind === 'link' ? `${t.source.uploader ? `${t.source.uploader} · ` : ''}<${t.source.url}>\n\n` : '';
      return `# ${t.title}\n\n${from}${blocks(t.segments).map((b) => `**${b.speaker === undefined ? '' : `${speakerName(t, b.speaker)} · `}${clock(b.start)}**\n\n${t.lyrics ? b.items.map((x) => x.s.text).join('  \n') : para(b)}`).join('\n\n')}\n`;
    }
    case 'srt':
      return t.segments.map((s, i) => `${i + 1}\n${stamp(s.start, ',')} --> ${stamp(s.end, ',')}\n${who(s)}${s.text}\n`).join('\n');
    case 'vtt':
      return `WEBVTT\n\n${t.segments.map((s) => `${stamp(s.start, '.')} --> ${stamp(s.end, '.')}\n${s.speaker === undefined ? '' : `<v ${speakerName(t, s.speaker).replace(/[<>&]/g, '')}>`}${s.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`).join('\n')}`;
    case 'lrc':
      return `[ti:${t.title}]\n${t.segments.map((s) => {
        const cs = Math.round(s.start * 100);
        return `[${pad(cs / 6000)}:${pad((cs / 100) % 60)}.${pad(cs % 100)}]${who(s)}${s.text}`;
      }).join('\n')}\n`;
  }
}

export const fileName = (title: string, ext: string) => `${title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'transcript'}.${ext}`;
