// Turns one audio or video file into text. Started by electron/transcribe.cjs with its own Node runtime (not
// Electron's: the neural runtime asks for memory in blocks Electron's allocator refuses). Reads one line of
// JSON settings on stdin and writes one JSON event per line on stdout:
//   {phase, pct?}   what it's doing      {segment}   a piece of text      {info}   facts about the file
//   {done: true}    finished             {error}     why it stopped
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const SR = 16000; // what the speech models want
const SR_MUSIC = 44100; // what the vocal separator wants
const say = (o) => fs.writeSync(1, `${JSON.stringify(o)}\n`);

/** Runs ffmpeg; `onTime` gets the seconds of audio written so far. Resolves to what it printed. */
function ffmpeg(exe, args, onTime) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, ['-nostdin', '-y', '-hide_banner', '-progress', 'pipe:1', ...args], { windowsHide: true });
    let log = '';
    p.stderr.on('data', (d) => { log = (log + d).slice(-20000); });
    p.stdout.on('data', (d) => {
      const m = [...String(d).matchAll(/out_time_us=(\d+)/g)].pop();
      if (m && onTime) onTime(Number(m[1]) / 1e6, log);
    });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(log) : reject(Object.assign(new Error('ffmpeg'), { log }))));
  });
}

const durationIn = (log) => {
  const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
};

/** 16-bit samples as floats, from byte `start` for `count` samples. */
function readSamples(fd, start, count) {
  const buf = Buffer.alloc(count * 2);
  const got = fs.readSync(fd, buf, 0, buf.length, start * 2) >> 1;
  const out = new Float32Array(got);
  for (let i = 0; i < got; i++) out[i] = buf.readInt16LE(i * 2) / 32768;
  return out;
}
function readAll(file) {
  const n = fs.statSync(file).size >> 1;
  const out = new Float32Array(n);
  const fd = fs.openSync(file, 'r');
  const step = SR * 60;
  for (let at = 0; at < n; at += step) out.set(readSamples(fd, at, Math.min(step, n - at)), at);
  fs.closeSync(fd);
  return out;
}

/**
 * Keeps the voices and drops the music and noise. The model looks at windows of just under 6 seconds, so the
 * audio goes through in pieces that fit one window (with a second of overlap on each side): fast, and it
 * needs the same memory for a song or a two-hour concert.
 */
function isolateVocals(so, cfg, stereo, out) {
  const sep = new so.OfflineSourceSeparation({ model: { uvr: { model: cfg.vocals }, numThreads: cfg.threads } });
  const inFd = fs.openSync(stereo, 'r');
  const outFd = fs.openSync(out, 'w');
  const total = fs.statSync(stereo).size / 4; // stereo frames
  const piece = Math.round(3.7 * SR_MUSIC);
  const pad = SR_MUSIC;
  for (let at = 0; at < total; at += piece) {
    const from = Math.max(0, at - pad);
    const to = Math.min(total, at + piece + pad);
    const x = readSamples(inFd, from * 2, (to - from) * 2);
    const n = x.length >> 1;
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    for (let i = 0; i < n; i++) { l[i] = x[2 * i]; r[i] = x[2 * i + 1]; }
    const [L, R] = sep.process({ samples: [l, r], sampleRate: SR_MUSIC, enableExternalBuffer: false }).stems[0];
    const keep = Math.min(piece, total - at);
    const b = Buffer.alloc(keep * 2);
    for (let i = 0; i < keep; i++) {
      const v = ((L[i + at - from] || 0) + ((R || L)[i + at - from] || 0)) / 2;
      b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2);
    }
    fs.writeSync(outFd, b);
    say({ phase: 'vocals', pct: (Math.min(total, at + piece) / total) * 100 });
  }
  fs.closeSync(inFd);
  fs.closeSync(outFd);
}

// ---- where the speech is --------------------------------------------------------------------------

/** Stretches of speech, as [start, end] in samples. */
function speechParts(so, cfg, x, { threshold = 0.5, silence = 0.5, longest = 20 } = {}) {
  const vad = new so.Vad({ sileroVad: { model: cfg.vad, threshold, minSpeechDuration: 0.25, minSilenceDuration: silence, windowSize: 512, maxSpeechDuration: longest }, sampleRate: SR, numThreads: 1, provider: 'cpu', debug: 0 }, longest * 3);
  const parts = [];
  const pull = () => {
    while (!vad.isEmpty()) {
      const s = vad.front(false);
      parts.push([s.start, s.start + s.samples.length]);
      vad.pop();
    }
  };
  for (let i = 0; i + 512 <= x.length; i += 512) {
    vad.acceptWaveform(x.subarray(i, i + 512));
    pull();
  }
  vad.flush();
  pull();
  return parts;
}

const FRAME = SR / 50; // 20 ms
function loudness(x) {
  const e = new Float32Array(Math.floor(x.length / FRAME));
  for (let i = 0; i < e.length; i++) {
    let s = 0;
    for (let k = i * FRAME; k < (i + 1) * FRAME; k++) s += x[k] * x[k];
    e[i] = Math.sqrt(s / FRAME);
  }
  return e;
}

/** Cuts a stretch longer than `longest` seconds at its quietest moments. */
function cut([a, b], e, longest) {
  if (b - a <= longest * SR) return [[a, b]];
  const lo = Math.floor((a + (b - a) * 0.3) / FRAME);
  const hi = Math.min(e.length, Math.floor((a + (b - a) * 0.7) / FRAME));
  let best = lo;
  let bestV = Infinity;
  for (let i = lo; i < hi; i++) {
    const v = (e[i - 2] || 0) + (e[i - 1] || 0) + e[i] + (e[i + 1] || 0) + (e[i + 2] || 0);
    if (v < bestV) { bestV = v; best = i; }
  }
  const m = best * FRAME;
  if (m <= a || m >= b) return [[a, b]];
  return [...cut([a, m], e, longest), ...cut([m, b], e, longest)];
}

/**
 * Sung lines. Speech detectors miss nearly all singing, but with the music gone the voice is what's left, so
 * this goes by loudness: lines are the stretches between breaths, compared with how loud the singer gets.
 */
function sungParts(x) {
  const e = loudness(x);
  const sorted = Float32Array.from(e).sort();
  const loud = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const bar = Math.max(0.003, loud * 0.1);
  const found = [];
  let start = -1;
  let last = -1;
  for (let i = 0; i <= e.length; i++) {
    if (i < e.length && e[i] > bar) {
      if (start < 0) start = i;
      last = i;
    } else if (start >= 0 && (i === e.length || i - last > 20)) { // 0.4 s of quiet ends a line
      found.push([start, last + 1]);
      start = -1;
    }
  }
  // Leftovers of the music are short and faint; a line is neither.
  const lines = found.filter(([a, b]) => b - a >= 15 && e.subarray(a, b).reduce((s, v) => s + v, 0) / (b - a) > bar * 1.5);
  // Fragments too short to make out on their own go with the line before. Whole lines stay apart: joined
  // across a pause, the models tend to drop one, or carry its language over to the other.
  const out = [];
  for (const [a, b] of lines) {
    const prev = out[out.length - 1];
    if (prev && a - prev[1] < 50 && b - prev[0] < 500 && (b - a < 100 || prev[1] - prev[0] < 100)) prev[1] = b;
    else out.push([a, b]);
  }
  return out.flatMap(([a, b]) => cut([a * FRAME, b * FRAME], e, 14));
}

/** Who speaks when: turns of one speaker, without the pauses. */
function turns(so, cfg, x) {
  const d = new so.OfflineSpeakerDiarization({
    segmentation: { pyannote: { model: cfg.segmentation }, numThreads: cfg.threads },
    embedding: { model: cfg.embedding, numThreads: cfg.threads },
    clustering: cfg.speakers > 0 ? { numClusters: cfg.speakers, threshold: 0.7 } : { numClusters: -1, threshold: 0.7 },
    minDurationOn: 0.3,
    minDurationOff: 0.5,
  });
  const e = loudness(x);
  const out = [];
  const order = new Map(); // speakers numbered by who talks first
  for (const s of d.process(x).sort((a, b) => a.start - b.start)) {
    if (!order.has(s.speaker)) order.set(s.speaker, order.size);
    const speaker = order.get(s.speaker);
    // Not joined with the turn before, even for the same speaker: across a pause the language (or, when the
    // detector is wrong, the person) can change, and the models then drop one half.
    out.push({ start: s.start, end: s.end, speaker });
  }
  return out.flatMap((t) => cut([Math.floor(t.start * SR), Math.min(x.length, Math.floor(t.end * SR))], e, 20).map((range) => ({ range, speaker: t.speaker })));
}

// ---- words ----------------------------------------------------------------------------------------

// What Whisper makes up when it hears no words (from the subtitles it learned from).
const PHANTOM = /^\W*((thanks|thank you)( so much)? for watching|(please )?subscribe|¡?suscr[ií]b[ea]\w*.*|gracias por ver.*|subt[ií]tulos? (realizados )?por.*|sous-titres? .*|untertitel.*|amara\.org.*|www\..*|\[?(music|música|musik|musique|applause|aplausos|silence)\]?)\W*$/i;

/** The text without markers for music, or phrases stuck on repeat. */
function tidy(text) {
  let t = String(text ?? '').replace(/[♪♫🎵🎶]+/gu, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/(?<=\p{L}|\p{N}) (?=[.,](?:\s|$))/gu, ''); // some models put "word ."
  t = t.replace(/(\p{L})\$(?=\d)/gu, '$1 $');
  // "the the the the …": a decoder loop, never real speech past eight times in a row.
  t = t.replace(/(\b[\p{L}'’]+(?:[ ,.]+[\p{L}'’]+){0,5}[ ,.!?]+)\1{8,}/giu, '$1$1$1');
  return PHANTOM.test(t) || !/[\p{L}\p{N}]/u.test(t) ? '' : t;
}

/** Splits a result into sentences with their times, `secs` being the length of the piece. */
function sentences(r, secs) {
  const { tokens = [], timestamps = [], durations = [] } = r;
  if (!tokens.length || tokens.length !== timestamps.length) {
    // Whisper gives no word times here: share the time out by the length of each sentence.
    const text = tidy(r.text);
    const parts = secs > 5 ? text.split(/(?<=[.?!…]["”»)]?)\s+|(?<=[。？！])/).filter(Boolean) : [text];
    let at = 0;
    return parts.map((t) => {
      const from = at;
      at += (t.length / Math.max(1, parts.join('').length)) * secs;
      return { text: t, from, to: at };
    });
  }
  const out = [];
  let text = '';
  let from = 0;
  tokens.forEach((tok, i) => {
    if (!text) from = timestamps[i];
    text += tok;
    const next = tokens[i + 1];
    const end = timestamps[i] + (durations[i] || 0);
    if (next === undefined || (/[.?!…]["”»)]?$/.test(tok) && /^[\s▁]/.test(next) && end - from > 1)) {
      out.push({ text: text.replace(/▁/g, ' '), from, to: end });
      text = '';
    }
  });
  return out;
}

/** How alike two texts are, 0 to 1, by the pairs of letters they share (so it works in any script). */
function alike(a, b) {
  const pairs = (t) => {
    const c = t.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
    const m = new Map();
    for (let i = 0; i < c.length - 1; i++) m.set(c.slice(i, i + 2), (m.get(c.slice(i, i + 2)) ?? 0) + 1);
    return [m, Math.max(0, c.length - 1)];
  };
  const [p, n] = pairs(a);
  const [q, k] = pairs(b);
  if (!n || !k) return 0;
  let same = 0;
  for (const [x, c] of p) same += Math.min(c, q.get(x) ?? 0);
  return (2 * same) / (n + k);
}

/**
 * The hearing the others agree with most. On singing, the model now and then writes a shout, a thank-you, or a
 * loop instead of a whole verse, but rarely the same one twice; the real words are what the hearings share.
 */
function agreed(results) {
  const texts = results.map((r) => tidy(r.text));
  const score = texts.map((t, i) => texts.reduce((n, o, k) => n + (k === i ? 0 : alike(t, o)), 0));
  const best = score.indexOf(Math.max(...score));
  // No agreement at all: the first one, which has the music taken out.
  return score[best] > 0.3 ? results[best] : results[0];
}

function recognizer(so, cfg) {
  const base = (language) => ({
    featConfig: { sampleRate: SR, featureDim: 80 },
    modelConfig: {
      ...(cfg.model.kind === 'whisper'
        ? { whisper: { encoder: cfg.model.encoder, decoder: cfg.model.decoder, language, task: 'transcribe', tailPaddings: -1 } }
        : { transducer: { encoder: cfg.model.encoder, decoder: cfg.model.decoder, joiner: cfg.model.joiner }, modelType: 'nemo_transducer' }),
      tokens: cfg.model.tokens,
      numThreads: cfg.threads,
      provider: 'cpu',
      debug: 0,
    },
  });
  let language = cfg.language || '';
  const rec = new so.OfflineRecognizer(base(language));
  return (samples, lang = cfg.language || '') => {
    if (cfg.model.kind === 'whisper' && lang !== language) {
      rec.setConfig(base(lang));
      language = lang;
    }
    const s = rec.createStream();
    s.acceptWaveform({ samples, sampleRate: SR });
    rec.decode(s);
    return rec.getResult(s);
  };
}

async function main(cfg) {
  const so = require(cfg.engine);
  const wav = path.join(cfg.tmp, 'speech.raw');
  const stereo = path.join(cfg.tmp, 'music.raw');
  const mix = path.join(cfg.tmp, 'mix.raw'); // the original, music and all

  // 1. The sound, whatever the file is: samples for the models, and a small copy to listen along with.
  say({ phase: 'preparing' });
  const target = cfg.lyrics ? ['-ac', '2', '-ar', String(SR_MUSIC), '-f', 's16le', stereo, '-map', '0:a:0', '-vn', '-ac', '1', '-ar', String(SR), '-f', 's16le', mix] : ['-ac', '1', '-ar', String(SR), '-f', 's16le', wav];
  let total = 0;
  let log;
  try {
    log = await ffmpeg(cfg.ffmpeg, ['-protocol_whitelist', 'file,pipe,crypto,data', '-i', cfg.input, '-map', '0:a:0', '-vn', ...target, '-map', '0:a:0', '-vn', '-ac', cfg.lyrics ? '2' : '1', '-c:a', 'aac', '-b:a', cfg.lyrics ? '128k' : '64k', '-movflags', '+faststart', cfg.listen], (t, l) => {
      total = total || durationIn(l);
      if (total) say({ phase: 'preparing', pct: Math.min(100, (t / total) * 100) });
    });
  } catch (e) {
    const l = e.log ?? '';
    if (/matches no streams|does not contain any stream/i.test(l)) throw new Error('This file has no sound to transcribe.');
    if (/Invalid data found|moov atom not found|could not find codec/i.test(l)) throw new Error("This doesn't look like an audio or video file, or it's damaged.");
    throw new Error(l ? `Couldn't read the file: ${l.trim().split('\n').pop().slice(0, 200)}` : e.message);
  }
  void log;

  if (cfg.lyrics) {
    say({ phase: 'vocals', pct: 0 });
    const vocals = path.join(cfg.tmp, 'vocals.raw');
    isolateVocals(so, cfg, stereo, vocals);
    fs.rmSync(stereo, { force: true });
    await ffmpeg(cfg.ffmpeg, ['-f', 's16le', '-ar', String(SR_MUSIC), '-ac', '1', '-i', vocals, '-ar', String(SR), '-ac', '1', '-f', 's16le', wav]);
    fs.rmSync(vocals, { force: true });
  }
  const x = readAll(wav);
  const whole = cfg.lyrics ? readAll(mix) : null;
  const duration = x.length / SR;
  say({ info: { duration } });
  if (duration < 0.3) throw new Error('This file has no sound to transcribe.');

  // 2. The stretches to listen to: each speaker's turns, sung lines, or just speech.
  say({ phase: cfg.speakers !== null ? 'speakers' : 'finding' });
  const parts = cfg.speakers !== null ? turns(so, cfg, x) : (cfg.lyrics ? sungParts(x) : speechParts(so, cfg, x)).map((range) => ({ range }));

  // 3. The words.
  say({ phase: 'transcribing', pct: 0 });
  const hear = recognizer(so, cfg);
  const spoken = {}; // seconds heard per language
  let count = 0;
  for (const { range: [a, b], speaker } of parts) {
    // A little air on both sides, or the first and last words get clipped.
    const from = Math.max(0, a - SR * 0.2);
    const samples = x.slice(from, Math.min(x.length, b + SR * 0.2));
    let r;
    if (whole) {
      // Songs are heard three ways: the voice alone, with some of the original (which hides what taking the
      // music out does to a voice), and the original.
      const full = whole.slice(from, from + samples.length);
      r = agreed([hear(samples), hear(samples.map((v, i) => v * 0.7 + (full[i] ?? 0) * 0.3)), ...(full.length ? [hear(full)] : [])]);
    } else r = hear(samples);
    const secs = (b - a) / SR;
    if (cfg.model.kind === 'whisper' && !cfg.language) {
      // In a very short piece the language is a guess. If it's one this recording hasn't used, go with its main one.
      const heard = Object.values(spoken).reduce((s, v) => s + v, 0);
      const main = Object.entries(spoken).sort((p, q) => q[1] - p[1])[0]?.[0];
      if (secs < 3 && heard > 10 && main && r.lang !== main && (spoken[r.lang] ?? 0) < heard * 0.1) r = { ...hear(samples, main), lang: main };
      else if (r.lang) spoken[r.lang] = (spoken[r.lang] ?? 0) + secs;
    }
    for (const s of sentences(r, samples.length / SR)) {
      const text = tidy(s.text);
      if (!text) continue;
      const start = Math.max(a / SR, from / SR + s.from);
      const end = Math.min(b / SR, from / SR + s.to);
      say({ segment: { start: +start.toFixed(2), end: +Math.max(start + 0.2, end).toFixed(2), text, ...(speaker !== undefined ? { speaker } : {}), ...(r.lang || cfg.language ? { lang: r.lang || cfg.language } : {}) } });
      count++;
    }
    say({ phase: 'transcribing', pct: (b / x.length) * 100 });
  }
  say({ done: true, count });
}

let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  main(JSON.parse(input)).then(() => process.exit(0), (e) => {
    say({ error: String(e?.message ?? e) });
    process.exit(1);
  });
});
