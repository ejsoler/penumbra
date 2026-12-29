// Captures a meeting: the microphone and the computer's sound, as two channels kept in step. The main process
// (electron/recorder.cjs) saves them and writes the words down. It lives outside the page, so it goes on when
// you switch tabs.
import { useSyncExternalStore } from 'react';
import { host, type TranscribeOptions, type TranscriptSegment } from './host';

interface Recording {
  phase: 'off' | 'starting' | 'on' | 'paused' | 'stopping';
  microphone: boolean;
  computer: boolean;
  seconds: number;
  /** How loud each one is right now, 0 to 1. */
  levels: [number, number];
  /** Nothing at all has come from this channel yet. */
  silent: [boolean, boolean];
  segments: TranscriptSegment[];
  /** What each side is saying right now. */
  partial: [string, string];
  warning?: string;
}
const OFF: Recording = { phase: 'off', microphone: false, computer: false, seconds: 0, levels: [0, 0], silent: [true, true], segments: [], partial: ['', ''] };
let state = OFF;
const listeners = new Set<() => void>();
const set = (patch: Partial<Recording>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useRecording = () => useSyncExternalStore(subscribe, () => state);
export const useIsRecording = () => useSyncExternalStore(subscribe, () => state.phase !== 'off');

const RATE = 16000;
// Joins both inputs into 16-bit pairs (microphone, computer), a quarter of a second at a time.
const PROCESSOR = `registerProcessor('meeting', class extends AudioWorkletProcessor {
  constructor() { super(); this.size = ${RATE / 4}; this.next(); }
  next() { this.out = new Int16Array(this.size * 2); this.at = 0; this.peak = [0, 0]; }
  process(inputs) {
    const ch = [inputs[0]?.[0], inputs[1]?.[0]];
    const right = [inputs[0]?.[1], inputs[1]?.[1]];
    for (let i = 0; i < 128; i++) {
      for (let k = 0; k < 2; k++) {
        const v = ch[k] ? (right[k] ? (ch[k][i] + right[k][i]) / 2 : ch[k][i]) : 0;
        const a = Math.abs(v);
        if (a > this.peak[k]) this.peak[k] = a;
        this.out[this.at * 2 + k] = Math.max(-1, Math.min(1, v)) * 32767;
      }
      if (++this.at === this.size) {
        this.port.postMessage({ sound: this.out.buffer, peak: this.peak }, [this.out.buffer]);
        this.next();
      }
    }
    return true;
  }
});`;

let streams: MediaStream[] = [];
let ctx: AudioContext | null = null;
let offEvents: (() => void) | null = null;

const release = () => {
  streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  streams = [];
  ctx?.close().catch(() => {});
  ctx = null;
  offEvents?.();
  offEvents = null;
};

/** The microphone as it is: cleaning up the noise makes speech models hear worse. Only the echo is removed. */
async function openMicrophone(deviceId: string, withComputer: boolean) {
  const plain = { channelCount: 1, noiseSuppression: false, autoGainControl: false, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) };
  const open = (echoCancellation: unknown) => navigator.mediaDevices.getUserMedia({ audio: { ...plain, echoCancellation } as MediaTrackConstraints });
  if (!withComputer) return open(false);
  // "all" also removes what other apps play through the speakers; not every system has it.
  return open({ exact: 'all' }).catch(() => open(true));
}

async function openComputer() {
  await host()!.transcribe.recordArm();
  const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  // Capturing sound comes with a picture (of this very page). It isn't wanted.
  s.getVideoTracks().forEach((t) => { t.stop(); s.removeTrack(t); });
  if (!s.getAudioTracks().length) throw new Error('The computer’s sound can’t be recorded here.');
  return s;
}

const whyNot = (e: unknown, what: 'microphone' | 'computer') => {
  const name = e instanceof DOMException ? e.name : '';
  if (what === 'microphone' && name === 'NotFoundError') return new Error('No microphone was found.');
  if (what === 'microphone' && name === 'OverconstrainedError') return new Error('That microphone isn’t connected anymore. Pick another one.');
  if (/^Not(Allowed|Readable)Error$|^AbortError$/.test(name)) return new Error(what === 'microphone' ? 'Penumbra isn’t allowed to use the microphone. Allow it in the system’s privacy settings, then try again.' : 'Penumbra isn’t allowed to record the computer’s sound. Allow it in the system’s privacy settings, then try again.');
  return e instanceof Error ? e : new Error(String(e));
};

export async function startRecording({ microphone, computer, deviceId, options, title }: { microphone: boolean; computer: boolean; deviceId: string; options: TranscribeOptions; title: string }) {
  if (state.phase !== 'off') return;
  const h = host()!.transcribe;
  set({ ...OFF, phase: 'starting', microphone, computer });
  try {
    // The computer's sound first: it's only allowed right after a click.
    const theirs = computer ? await openComputer().catch((e) => { throw whyNot(e, 'computer'); }) : null;
    if (theirs) streams.push(theirs);
    if (microphone && !(await h.mic())) throw new Error('Penumbra isn’t allowed to use the microphone. Allow it in the system’s privacy settings, then try again.');
    const mine = microphone ? await openMicrophone(deviceId, computer).catch((e) => { throw whyNot(e, 'microphone'); }) : null;
    if (mine) streams.push(mine);

    ctx = new AudioContext({ sampleRate: RATE });
    const url = URL.createObjectURL(new Blob([PROCESSOR], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    const node = new AudioWorkletNode(ctx, 'meeting', { numberOfInputs: 2, numberOfOutputs: 1 });
    if (mine) ctx.createMediaStreamSource(mine).connect(node, 0, 0);
    if (theirs) ctx.createMediaStreamSource(theirs).connect(node, 0, 1);
    node.connect(ctx.destination); // it plays nothing, but only connected nodes run

    offEvents = h.onLive((e) => {
      if (e.segment) set({ segments: [...state.segments, e.segment].sort((a, b) => a.start - b.start) });
      else if (e.partial) set({ partial: e.partial.speaker ? [state.partial[0], e.partial.text] : [e.partial.text, state.partial[1]] });
      else if (e.warning) set({ warning: e.warning });
    });
    await h.recordStart({ microphone, computer, options, title });
    let frames = 0;
    node.port.onmessage = ({ data }: { data: { sound: ArrayBuffer; peak: [number, number] } }) => {
      if (state.phase !== 'on' && state.phase !== 'stopping') return;
      frames += data.sound.byteLength / 4;
      h.sound(data.sound);
      set({ seconds: frames / RATE, levels: data.peak, silent: [state.silent[0] && !data.peak[0], state.silent[1] && !data.peak[1]] });
    };
    const lost = (what: string) => state.phase !== 'off' && set({ warning: `${what} was disconnected. Stop and start again to record it.` });
    theirs?.getAudioTracks()[0].addEventListener('ended', () => lost('The computer’s sound'));
    // Unplugged headphones, or a microphone that can't do the full echo removal: go on with what there is.
    let tries = 0;
    const keepMicrophone = (s: MediaStream) => s.getAudioTracks()[0].addEventListener('ended', async () => {
      if (state.phase === 'off' || state.phase === 'stopping' || !ctx) return;
      if (tries++ > 4) return lost('The microphone');
      const next = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: false, autoGainControl: false, echoCancellation: computer } }).catch(() => null);
      if (!next) return lost('The microphone');
      if (!ctx) return next.getTracks().forEach((t) => t.stop()); // stopped meanwhile
      streams.push(next);
      ctx.createMediaStreamSource(next).connect(node, 0, 0);
      keepMicrophone(next);
    });
    if (mine) keepMicrophone(mine);
    set({ phase: 'on' });
  } catch (e) {
    release();
    set(OFF);
    throw e;
  }
}

export async function pauseRecording() {
  if (state.phase === 'on') {
    set({ phase: 'paused', levels: [0, 0] });
    await ctx?.suspend();
  } else if (state.phase === 'paused') {
    set({ phase: 'on' });
    await ctx?.resume();
  }
}

/** Ends it. The main process turns it into a transcription job of the same id. */
export async function stopRecording() {
  if (state.phase !== 'on' && state.phase !== 'paused') return;
  if (state.phase === 'on') await new Promise((r) => setTimeout(r, 300)); // the last quarter of a second
  set({ phase: 'stopping' });
  release();
  try {
    await host()!.transcribe.recordStop();
  } finally {
    set(OFF);
  }
}
