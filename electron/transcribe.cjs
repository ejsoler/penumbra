// Transcripts of audio and video, made on this computer. The work is done by a worker program
// (transcribe-worker.cjs) with sherpa-onnx (github.com/k2-fsa/sherpa-onnx): speech to text, telling speakers
// apart, and lifting the voice out of music. This file gets what the worker needs the first time it's needed,
// fetches the sound of a video link with yt-dlp, runs one job at a time, and keeps the finished transcripts.
//   <userData>/transcribe    the engine, tools, and models, shared by all profiles
//   <profile>/transcripts    each transcript (.json) and a small copy of its sound (.m4a)
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const zlib = require('zlib');
const { fetchFile, get, hfInfo, hfUrl, imagesStore } = require('./images.cjs');
const { addModel, allModels, base, forgetModel, hf, inspect, isInstalled, modelDir, modelFile, modelOf, MODELS, sizeOf } = require('./speech-models.cjs');
const recorder = require('./recorder.cjs');
const { isLocalName, resolvesToPrivate } = require('./netsafe.cjs');

const isWin = process.platform === 'win32';

// ---- what gets downloaded ---------------------------------------------------------------------------
// Programs come at fixed versions, checked against hashes kept here. yt-dlp is the exception: video sites
// change, so only its newest release works, and it's checked against the hash GitHub publishes.

const ENGINE = '2.0.4';
const NODE = 'v24.24.0';
const PLATFORM = `${isWin ? 'win' : process.platform}-${process.arch}`;
const ENGINE_FILES = {
  'sherpa-onnx-node': ['0e843137db4beaf61519041dbb3e319055e1c5e6f89f89f47fe69f8f3a806c8a', 15399],
  'darwin-arm64': ['a282cf279c5e437dc66646508952131da7f98c791bdd7c73f7031dcc406c1be0', 10822267],
  'darwin-x64': ['59357df99ecbb1ce6a665fd6e848ef8c73336e7c934e8b0078b64dbe2f5df05f', 12045255],
  'linux-arm64': ['ac29f524c3746ad7f3ec97c5a6ee90fdae5b4bcf74c08aae558f8f89f3d26a19', 14753238],
  'linux-x64': ['12ea991d3532b9f0780071e52d706ff744b3badacd54600652ea667e9a98c7ab', 11957555],
  'win-arm64': ['726746f2ffb97df9586a8be2ef2f188d387ab33476486e5585fb612e6077bd19', 8901508],
  'win-x64': ['c06fd841b2b3c62b2c4f31b47a5262c4924d30872c2f4b6ba415f8cc40e44cee', 9321134],
};
const NODE_FILES = {
  'darwin-arm64': ['a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14', 53188409],
  'darwin-x64': ['584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272', 55e6],
  'linux-arm64': ['b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8', 58e6],
  'linux-x64': ['dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937', 58e6],
  'win-arm64': ['d195496fd982b3eb399836039a4e94a110c887aa500d33ac3e4c0a4f347de096', 80e6],
  'win-x64': ['48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e', 90e6],
};
const FFMPEG_FILES = {
  'darwin-arm64': ['ffmpeg-darwin-arm64.gz', '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa', 19246198],
  'darwin-x64': ['ffmpeg-darwin-x64.gz', '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106', 25296431],
  'linux-arm64': ['ffmpeg-linux-arm64.gz', '754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0', 25568691],
  'linux-x64': ['ffmpeg-linux-x64.gz', 'bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa', 29354986],
  // Windows on Arm runs the x64 build.
  'win-arm64': ['ffmpeg-win32-x64.gz', '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77', 29581307],
  'win-x64': ['ffmpeg-win32-x64.gz', '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77', 29581307],
};
const YTDLP_FILE = { 'darwin-arm64': 'yt-dlp_macos', 'darwin-x64': 'yt-dlp_macos', 'linux-arm64': 'yt-dlp_linux_aarch64', 'linux-x64': 'yt-dlp_linux', 'win-arm64': 'yt-dlp_arm64.exe', 'win-x64': 'yt-dlp.exe' }[PLATFORM];

const EXTRAS = {
  vad: hf('vad', 'silero_vad_v5.onnx', 2313101),
  segmentation: hf('sherpa-onnx-pyannote-segmentation-3-0', 'model.onnx', 5992913, 'speaker-segmentation.onnx'),
  embedding: hf('speaker-embedding-models', 'wespeaker_en_voxceleb_resnet34_LM.onnx', 26530589),
  vocals: { url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/UVR-MDX-NET-Voc_FT.onnx', sha256: 'e411182ce2c53541fefdcc99a8f46f2fe03978eb22038b9497c1d9d95a00fad4', size: 66762795, as: 'UVR-MDX-NET-Voc_FT.onnx' },
};

const supported = () => !!(ENGINE_FILES[PLATFORM] && NODE_FILES[PLATFORM] && FFMPEG_FILES[PLATFORM]);
const engineDir = () => path.join(base(), 'engine', ENGINE);
const engineEntry = () => path.join(engineDir(), 'node_modules', 'sherpa-onnx-node', 'sherpa-onnx.js');
const engineNative = () => path.join(engineDir(), 'node_modules', `sherpa-onnx-${PLATFORM}`, 'sherpa-onnx.node');
const nodeExe = () => path.join(base(), 'tools', `node-${NODE}`, isWin ? 'node.exe' : 'node');
const ffmpegExe = () => path.join(base(), 'tools', 'ffmpeg-6.1.1', isWin ? 'ffmpeg.exe' : 'ffmpeg');
const ytdlpExe = () => path.join(base(), 'tools', isWin ? 'yt-dlp.exe' : 'yt-dlp');
const ytdlpMeta = () => path.join(base(), 'tools', 'yt-dlp.json');
const extraFile = (f) => path.join(base(), 'models', 'shared', f.as);

/** The regular files in a .tar.gz, as [path, contents]. */
function* untar(gz) {
  const b = zlib.gunzipSync(gz);
  const str = (o, n) => b.toString('utf8', o, o + n).replace(/\0[\s\S]*$/, '');
  for (let o = 0; o + 512 <= b.length && b[o];) {
    const size = parseInt(str(o + 124, 12).trim() || '0', 8);
    const prefix = str(o + 345, 155);
    const type = String.fromCharCode(b[o + 156] || 48);
    if (type === '0') yield [(prefix ? `${prefix}/` : '') + str(o, 100), b.subarray(o + 512, o + 512 + size)];
    o += 512 + Math.ceil(size / 512) * 512;
  }
}

/** Puts a program in place in one go, so a half-written one is never run. */
function placeProgram(dest, data) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(`${dest}.tmp`, data, { mode: 0o755 });
  fs.renameSync(`${dest}.tmp`, dest);
}

const readJson = (p, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
};

/** Everything a job needs that isn't here yet: { label, size, install(onBytes, signal) }. */
function missingFor({ model, speakers, lyrics, link }, m = modelOf(model)) {
  const dl = (name) => path.join(base(), 'downloads', name);
  const list = [];
  const program = (label, exe, url, sha256, size, place) => {
    if (fs.existsSync(exe)) return;
    list.push({ label, size, install: async (onBytes, signal) => {
      const file = dl(path.basename(new URL(url).pathname));
      // The size only guides the progress bar here; the hash decides.
      await fetchFile({ url, dest: file, sha256, signal, onBytes });
      place(file);
      fs.rmSync(file, { force: true });
    } });
  };
  const npm = (name, key) => {
    const [sha256, size] = ENGINE_FILES[key];
    program('Speech engine', name === 'sherpa-onnx-node' ? engineEntry() : engineNative(), `https://registry.npmjs.org/${name}/-/${name}-${ENGINE}.tgz`, sha256, size, (file) => {
      const dir = path.join(engineDir(), 'node_modules', name);
      fs.rmSync(dir, { recursive: true, force: true });
      const files = [...untar(fs.readFileSync(file))].filter(([p]) => /^package\/[\w.-]+$/.test(p));
      fs.mkdirSync(dir, { recursive: true });
      // The file that marks the engine as installed goes last.
      const last = /sherpa-onnx\.(js|node)$/;
      for (const [p, data] of files.sort((a, b) => last.test(a[0]) - last.test(b[0]))) fs.writeFileSync(path.join(dir, path.basename(p)), data, { mode: 0o755 });
    });
  };
  npm('sherpa-onnx-node', 'sherpa-onnx-node');
  npm(`sherpa-onnx-${PLATFORM}`, PLATFORM);
  const [nodeSha, nodeSize] = NODE_FILES[PLATFORM];
  program('Runtime', nodeExe(), isWin ? `https://nodejs.org/dist/${NODE}/${PLATFORM}/node.exe` : `https://nodejs.org/dist/${NODE}/node-${NODE}-${PLATFORM}.tar.gz`, nodeSha, nodeSize, (file) => {
    const data = isWin ? fs.readFileSync(file) : [...untar(fs.readFileSync(file))].find(([p]) => /^[^/]+\/bin\/node$/.test(p))?.[1];
    if (!data) throw new Error('The runtime download is missing its program');
    placeProgram(nodeExe(), data);
  });
  const [ffName, ffSha, ffSize] = FFMPEG_FILES[PLATFORM];
  program('Audio reader (ffmpeg)', ffmpegExe(), `https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/${ffName}`, ffSha, ffSize, (file) => placeProgram(ffmpegExe(), zlib.gunzipSync(fs.readFileSync(file))));
  if (link && !fs.existsSync(ytdlpExe())) list.push({ label: 'Video link reader (yt-dlp)', size: 40e6, install: (onBytes, signal) => installYtdlp(onBytes, signal) });

  const file = (label, dest, f, helper) => {
    if (fs.existsSync(dest)) return;
    list.push({ label, helper, size: f.size, install: async (onBytes, signal) => {
      const info = f.url ? { size: f.size, sha256: f.sha256 } : await hfInfo(f.repo, f.file);
      await fetchFile({ url: f.url ?? hfUrl(f.repo, f.file), dest, ...info, signal, onBytes });
    } });
  };
  for (const f of Object.values(m?.files ?? {})) file(m.label, modelFile(model, f), f);
  if (speakers === null && !lyrics) file('Speech detector', extraFile(EXTRAS.vad), EXTRAS.vad);
  if (speakers !== null) {
    file('Speaker models', extraFile(EXTRAS.segmentation), EXTRAS.segmentation, true);
    file('Speaker models', extraFile(EXTRAS.embedding), EXTRAS.embedding, true);
  }
  if (lyrics) file('Vocal isolation', extraFile(EXTRAS.vocals), EXTRAS.vocals, true);
  return list;
}

/** The newest yt-dlp. Resolves to false if the one here already is. */
async function installYtdlp(onBytes, signal) {
  const res = await get('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest', { signal, headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`Couldn't reach GitHub for yt-dlp (${res.status})`);
  const release = await res.json();
  const asset = (release.assets ?? []).find((a) => a.name === YTDLP_FILE);
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? '')?.[1];
  if (!sha256) throw new Error("There's no yt-dlp build for this computer.");
  if (fs.existsSync(ytdlpExe()) && readJson(ytdlpMeta(), {}).version === release.tag_name) return false;
  const tmp = path.join(base(), 'downloads', `${release.tag_name}-${asset.name}`.replace(/[^\w.-]/g, '_'));
  await fetchFile({ url: asset.browser_download_url, dest: tmp, size: asset.size, sha256, signal, onBytes });
  placeProgram(ytdlpExe(), fs.readFileSync(tmp));
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(ytdlpMeta(), JSON.stringify({ version: release.tag_name, installedAt: Date.now() }));
  return true;
}

// ---- downloading and removing models --------------------------------------------------------------------
// Downloads happen one at a time, whether My models or a transcription asked for them, so two never write the
// same file.

let line = Promise.resolve();
async function oneAtATime(signal, fn) {
  const before = line;
  let release;
  line = new Promise((r) => { release = r; });
  try {
    await new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Error('Stopped'));
      signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true });
      before.then(resolve);
    });
  } catch (e) {
    before.then(release);
    throw e;
  }
  try {
    return await fn();
  } finally {
    release();
  }
}

/** Gets everything in a `missingFor` list, reporting one total for all of it. */
async function installAll(missing, onProgress, signal) {
  const total = missing.reduce((n, f) => n + f.size, 0);
  let before = 0;
  for (const f of missing) {
    await f.install((got) => onProgress({ file: f.label, got: Math.min(total, before + Math.min(got, f.size)), total }), signal);
    if (signal.aborted) throw new Error('Stopped');
    before += f.size;
  }
}

/** Optional parts, as My models lists them. */
const HELPERS = {
  vocals: { label: 'Vocal isolation', note: 'Takes the music and noise out, for song lyrics and noisy recordings.', options: { speakers: null, lyrics: true }, files: ['vocals'] },
  speakers: { label: 'Speaker separation', note: 'Tells who speaks when.', options: { speakers: 0, lyrics: false }, files: ['segmentation', 'embedding'] },
  link: { label: 'Video link reader (yt-dlp)', note: 'Gets the sound of YouTube and other links. If links stop working, update it.' },
};
const helperInstalled = (id) => (id === 'link' ? fs.existsSync(ytdlpExe()) : HELPERS[id].files.every((f) => fs.existsSync(extraFile(EXTRAS[f]))));
const helperSize = (id) => (id === 'link' ? (fs.existsSync(ytdlpExe()) ? fs.statSync(ytdlpExe()).size : 40e6) : HELPERS[id].files.reduce((n, f) => n + EXTRAS[f].size, 0));

const downloads = new Map(); // id → { ac, state }
const tellAll = (channel, data) => BrowserWindow.getAllWindows().forEach((w) => !w.isDestroyed() && w.webContents.send(channel, data));

/** Downloads a model (with the engine, the first time) or a helper. Progress goes to every window. */
async function download({ id, repo }) {
  id = String(id ?? '');
  let model;
  const helper = Object.hasOwn(HELPERS, id) ? HELPERS[id] : null;
  if (!supported()) throw new Error("There's no speech engine for this computer yet.");
  if (!helper) {
    // From Hugging Face, only what looking at the repo finds: the app never names files itself.
    model = repo ? (await inspect(repo)).variants.find((v) => v.id === id)?.model : modelOf(id);
    if (Object.hasOwn(MODELS, id)) model = MODELS[id];
    if (!model) throw new Error("That model isn't there anymore.");
  }
  if (downloads.has(id)) return;
  const d = { ac: new AbortController(), cancelled: false, state: { id, label: helper?.label ?? model.label, phase: 'waiting' } };
  downloads.set(id, d);
  const send = (patch) => tellAll('transcribe:download', Object.assign(d.state, patch));
  send({});
  (async () => {
    try {
      await oneAtATime(d.ac.signal, async () => {
        if (id === 'link') await installYtdlp((got) => send({ phase: 'downloading', file: undefined, got }), d.ac.signal);
        else {
          const missing = helper
            ? missingFor({ ...helper.options, link: false }, null).filter((f) => f.helper)
            : missingFor({ model: id, speakers: null, lyrics: false, link: false }, model);
          await installAll(missing, (p) => send({ phase: 'downloading', ...p }), d.ac.signal);
          if (model) addModel(id, model);
        }
      });
      downloads.delete(id);
      send({ phase: 'done' });
    } catch (e) {
      const stopped = d.ac.signal.aborted;
      // A cancelled model leaves nothing behind; after a dropped connection, trying again picks up where it was.
      if (d.cancelled && model && !isInstalled(id, model)) fs.rmSync(modelDir(id), { recursive: true, force: true });
      downloads.delete(id);
      send({ phase: stopped ? 'cancelled' : 'error', error: stopped ? undefined : String(e?.message ?? e) });
    }
  })();
}

/** Deletes a model or a helper, unless something is using it. */
function removeModel(id) {
  id = String(id);
  const helper = Object.hasOwn(HELPERS, id) ? id : null;
  if (!helper && !modelOf(id)) return;
  if (downloads.has(id)) throw new Error('It’s still downloading. Cancel that first.');
  const uses = ({ options: o }) => (helper === 'vocals' ? o.lyrics : helper === 'speakers' ? o.speakers !== null : helper === 'link' ? o.link : o.model === id);
  if (jobs.some((j) => !j.ac.signal.aborted && uses(j)) || (recorder.busy() && recorder.model() === id)) throw new Error('A transcription is using it. Wait for it to finish, or stop it.');
  if (helper === 'link') for (const p of [ytdlpExe(), ytdlpMeta()]) fs.rmSync(p, { force: true });
  else if (helper) for (const f of HELPERS[helper].files) fs.rmSync(extraFile(EXTRAS[f]), { force: true });
  else {
    fs.rmSync(modelDir(id), { recursive: true, force: true });
    forgetModel(id);
  }
}

// ---- transcripts --------------------------------------------------------------------------------------

/** The asking window's profile keeps its transcripts next to its images. */
const dirFor = (sender) => path.join(path.dirname(imagesStore.dirFor(sender)), 'transcripts');
const okId = (id) => /^[\w-]{6,60}$/.test(String(id));
const jsonOf = (dir, id) => path.join(dir, `${id}.json`);
const audioOf = (dir, id) => path.join(dir, `${id}.m4a`);

function readTranscript(dir, id) {
  if (!okId(id)) throw new Error('Not a transcript');
  const t = readJson(jsonOf(dir, id), null);
  return t && { ...t, id, audio: fs.existsSync(audioOf(dir, id)) };
}
function writeTranscript(dir, t) {
  const { audio: _, ...data } = t;
  fs.mkdirSync(dir, { recursive: true });
  const p = jsonOf(dir, t.id);
  fs.writeFileSync(`${p}.tmp`, JSON.stringify(data));
  fs.renameSync(`${p}.tmp`, p);
}
function listTranscripts(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json') && okId(f.slice(0, -5)))
    .map((f) => readTranscript(dir, f.slice(0, -5)))
    .filter((t) => t && Array.isArray(t.segments))
    .map(({ segments, ...t }) => ({ ...t, count: segments.length, preview: segments.slice(0, 3).map((s) => s.text).join(' ').slice(0, 160) }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Plays a transcript's sound as penumbra-audio://a/<id>, with ranges so the player can jump around. */
const served = new WeakSet();
function serveAudio(sender) {
  const ses = sender.session;
  if (served.has(ses)) return;
  served.add(ses);
  const dir = dirFor(sender);
  ses.protocol.handle('penumbra-audio', (req) => {
    const id = new URL(req.url).pathname.replace(/^\//, '');
    const file = okId(id) ? audioOf(dir, id) : '';
    if (!file || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    const size = fs.statSync(file).size;
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') ?? '');
    const start = m ? Number(m[1]) : 0;
    const end = Math.min(size - 1, m?.[2] ? Number(m[2]) : size - 1);
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
      status: m ? 206 : 200,
      headers: { 'Content-Type': 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) },
    });
  });
}

// ---- jobs ---------------------------------------------------------------------------------------------

const jobs = []; // the first one runs, the rest wait
let running = false;
let quitting = false;

const publicJob = ({ id, title, phase, pct, file, got, total, segments, error, options }) => ({ id, title, phase, pct, file, got, total, segments, error, speakers: options.speakers !== null });
function update(job, patch, segment) {
  Object.assign(job, patch);
  if (segment) job.segments.push(segment);
  if (!job.sender.isDestroyed()) job.sender.send('transcribe:event', { ...publicJob(job), segments: undefined, segment });
}

/** Starts a program that stops with the job (with everything it started). */
function start(job, exe, args, options = {}) {
  const child = spawn(exe, args, { windowsHide: true, detached: !isWin, ...options });
  const kill = () => {
    try {
      if (isWin) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
      else process.kill(-child.pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  };
  if (job.ac.signal.aborted) kill();
  job.ac.signal.addEventListener('abort', kill, { once: true });
  child.once('close', () => job.ac.signal.removeEventListener('abort', kill));
  return child;
}
const lines = (stream, onLine) => {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (d) => {
    buf += d;
    const parts = buf.split(/\r?\n/);
    buf = parts.pop();
    parts.forEach(onLine);
  });
};

async function checkLink(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new Error("That isn't a link. Paste the video's address, starting with https://");
  }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Only http and https links work.');
  if (isLocalName(url.hostname) || (await resolvesToPrivate(url.hostname))) throw new Error('Links to this computer or the local network are blocked.');
  return url.href;
}

/** What yt-dlp's errors mean, in plain words. */
function linkError(log) {
  const line = log.split('\n').filter((l) => /^ERROR/.test(l)).pop() ?? '';
  if (/private video/i.test(line)) return 'This video is private.';
  if (/sign in to confirm your age|age-restricted/i.test(line)) return 'This video is age-restricted, so it needs a signed-in account.';
  if (/not a bot|sign in to confirm/i.test(line)) return 'YouTube is asking for a sign-in to check you’re not a bot. Try again later.';
  if (/members-only|join this channel/i.test(line)) return 'This video is only for channel members.';
  if (/live event will begin|premieres in/i.test(line)) return "This video hasn't started yet.";
  if (/video (is )?unavailable|not available|has been removed|HTTP Error 404/i.test(line)) return "This video isn't available.";
  if (/unsupported url/i.test(line)) return "There's no video or audio Penumbra can read at that link.";
  if (/unable to download webpage|name resolution|timed out|connection/i.test(line)) return "Couldn't reach that site. Check your connection and try again.";
  return line.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '').slice(0, 240) || "Couldn't get the sound from that link.";
}

/** Downloads the sound of a link into `dir`. Resolves to { file, title, uploader, page }. */
async function fetchLink(job, url, dir, retried = false) {
  update(job, { phase: 'fetching', pct: undefined });
  const args = [
    '--ignore-config', '--no-playlist', '--no-warnings', '--newline', '--no-mtime', '--no-cache-dir',
    '--js-runtimes', `node:${nodeExe()}`, '--ffmpeg-location', ffmpegExe(),
    // The sound alone, in a common format; the whole video only when a site has nothing else.
    '-f', 'ba[acodec^=mp4a]/ba/b',
    '--match-filters', '!is_live',
    '--progress-template', 'download:P|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s',
    '--print', 'before_dl:I|%(.{title,uploader,webpage_url})j', '--print', 'after_move:F|%(filepath)s', '--no-simulate', '--progress',
    '-o', path.join(dir, 'source.%(ext)s'), '--', url,
  ];
  const got = {};
  let log = '';
  const child = start(job, ytdlpExe(), args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const onLine = (l) => {
    if (l.startsWith('P|')) {
      const [, a, b] = l.split('|').map(Number);
      if (a) update(job, { phase: 'fetching', got: a, total: b || undefined, pct: b ? (a / b) * 100 : undefined });
    } else if (l.startsWith('I|')) {
      const info = JSON.parse(l.slice(2));
      Object.assign(got, { title: info.title, uploader: info.uploader, page: info.webpage_url });
      if (info.title) update(job, { title: String(info.title).slice(0, 200) });
    } else if (l.startsWith('F|')) got.file = l.slice(2);
    else log = `${log}${l}\n`.slice(-8000);
  };
  lines(child.stdout, onLine);
  lines(child.stderr, onLine);
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  if (job.ac.signal.aborted) throw new Error('Stopped');
  if (code === 0 && got.file && path.dirname(path.resolve(got.file)) === path.resolve(dir) && fs.existsSync(got.file)) return got;
  if (code === 0) throw new Error('This is a live stream. Transcribe it once it has ended.');
  // Sites change often, and a newer yt-dlp is usually the fix.
  if (!retried && (await oneAtATime(job.ac.signal, () => installYtdlp((n) => update(job, { phase: 'installing', file: 'Video link reader (yt-dlp)', got: n, total: undefined }), job.ac.signal)).catch(() => false))) return fetchLink(job, url, dir, true);
  throw new Error(linkError(log));
}

/** The worker, copied out of the app bundle so its own runtime can read it. */
function workerPath() {
  const dest = path.join(base(), 'worker.cjs');
  const src = fs.readFileSync(path.join(__dirname, 'transcribe-worker.cjs'));
  if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(src)) fs.writeFileSync(dest, src);
  return dest;
}

async function run(job) {
  const { options, dir, id } = job;
  const tmp = path.join(base(), 'tmp', id);
  fs.mkdirSync(tmp, { recursive: true });
  const transcript = { id, title: job.title, createdAt: job.createdAt ?? Date.now(), source: job.source, model: options.model, language: options.language, lyrics: options.lyrics, duration: 0, segments: [], names: job.names ?? {} };
  const save = (extra = {}) => writeTranscript(dir, { ...transcript, title: job.title, segments: job.segments, ...extra });
  try {
    // Downloads, with one bar for all of them.
    if (missingFor(options).length) {
      if (downloads.size) update(job, { phase: 'waiting' });
      await oneAtATime(job.ac.signal, () => installAll(missingFor(options), (p) => update(job, { phase: 'installing', ...p }), job.ac.signal));
    }

    let input = job.raw ?? job.source.path;
    if (job.source.url) {
      const got = await fetchLink(job, job.source.url, tmp);
      input = got.file;
      transcript.source = { kind: 'link', url: got.page || job.source.url, uploader: got.uploader || undefined };
    }

    fs.mkdirSync(dir, { recursive: true });
    const child = start(job, nodeExe(), [workerPath()], { cwd: base(), stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdin.on('error', () => {}); // the worker stopped before reading; its exit says why
    child.stdin.end(`${JSON.stringify({ ...workerConfig(options, tmp), input, listen: audioOf(dir, id), ...(job.raw ? { recording: true, microphone: job.source.microphone, computer: job.source.computer } : {}) })}\n`);
    let done = false;
    let error = '';
    let tail = '';
    let savedAt = Date.now();
    lines(child.stdout, (l) => {
      let e;
      try {
        e = JSON.parse(l);
      } catch {
        return;
      }
      if (e.segment) {
        update(job, {}, e.segment);
        if (!job.raw && Date.now() - savedAt > 15000) { // a long job survives a crash
          savedAt = Date.now();
          save({ partial: true });
        }
      } else if (e.info) transcript.duration = e.info.duration;
      else if (e.phase) update(job, { phase: e.phase, pct: e.pct, got: undefined, total: undefined, file: undefined });
      else if (e.done) done = true;
      else if (e.error) error = e.error;
    });
    child.stderr.on('data', (d) => { tail = (tail + d).slice(-2000); });
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (job.ac.signal.aborted) throw new Error('Stopped');
    if (!done) {
      if (!error) console.warn('Transcription stopped:', tail);
      throw new Error(error || 'The speech engine stopped unexpectedly. The computer may have run out of memory; close other apps and try again.');
    }
    if (job.raw) {
      // The title and names may have been changed meanwhile.
      const now = readTranscript(dir, id);
      if (!now) throw new Error('That transcript was deleted.');
      job.title = now.title;
      transcript.names = { ...transcript.names, ...now.names };
      recorder.forget(id);
    }
    save();
    update(job, { phase: 'done', pct: 100 });
  } catch (e) {
    const stopped = job.ac.signal.aborted;
    // What was heard so far is worth keeping. A recording has its live text, and unless it was stopped on
    // purpose its sound, to try again the next time the app starts.
    if (job.raw) {
      if (!quitting && (stopped || fs.existsSync(audioOf(dir, id)))) recorder.forget(id);
    } else if (job.segments.length) save({ partial: true });
    else fs.rmSync(audioOf(dir, id), { force: true });
    update(job, { phase: stopped ? 'stopped' : 'error', error: stopped ? undefined : String(e?.message ?? e), pct: undefined });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function next() {
  if (running) return;
  running = true;
  try {
    while (jobs.length) {
      if (!jobs[0].ac.signal.aborted) await run(jobs[0]);
      jobs.shift();
    }
  } finally {
    running = false;
  }
}

/** The model asked for, if it's here or one Penumbra gets by itself; else the usual one. */
const usable = (id) => (modelOf(id) && (MODELS[id]?.main || isInstalled(id, modelOf(id))) ? id : 'parakeet-ultra');
const cleanOptions = (o = {}, link) => ({
  model: usable(o.model),
  language: /^[a-z]{2,3}$/.test(o.language ?? '') && (modelOf(usable(o.model)).languages ?? [o.language]).includes(o.language) ? o.language : '',
  lyrics: !!o.lyrics,
  speakers: o.speakers === null || o.speakers === undefined ? null : Math.max(0, Math.min(20, Math.round(Number(o.speakers) || 0))),
  link: !!link,
  // Names and words to listen for, one per line; the engine gives : and # a meaning of their own.
  terms: (Array.isArray(o.terms) ? o.terms : []).map((t) => String(t).replace(/[\s:#@]+/g, ' ').trim().slice(0, 60)).filter(Boolean).slice(0, 100),
});

/** What the worker needs to know about the engine, the model, and the options. */
function workerConfig(options, tmp) {
  const m = modelOf(options.model);
  return {
    engine: engineEntry(), ffmpeg: ffmpegExe(), tmp,
    threads: Math.min(8, Math.max(2, Math.floor(require('os').availableParallelism() / 2))),
    language: options.language, lyrics: options.lyrics, speakers: options.speakers, terms: options.terms,
    model: { kind: m.kind, ...Object.fromEntries(Object.entries(m.files).map(([k, f]) => [k, modelFile(options.model, f)])) },
    ...Object.fromEntries(Object.entries(EXTRAS).map(([k, f]) => [k, extraFile(f)])),
  };
}

// ---- meetings -------------------------------------------------------------------------------------------

/** What a recording needs before it can start: the live text has to be ready the moment it does. */
const recordingOptions = (o) => ({ ...cleanOptions(o, false), lyrics: false });
function missingForRecording(o) {
  const all = [...missingFor({ ...o, speakers: null }), ...(o.speakers !== null ? missingFor(o) : [])];
  return all.filter((f, i) => all.findIndex((x) => x.label === f.label && x.size === f.size) === i);
}

/** A stopped recording: saved right away with the live text, then heard again as a job. */
function writeDown(p) {
  if (fs.statSync(p.raw).size < 64000) return recorder.forget(p.id); // under a second
  const both = p.microphone && p.computer;
  const source = { kind: 'recording', microphone: p.microphone, computer: p.computer };
  const names = both ? { 0: 'Me', ...(p.options.speakers === null ? { 1: 'Them' } : {}) } : {};
  writeTranscript(p.dir, { id: p.id, title: p.title, createdAt: p.createdAt, source, model: p.options.model, language: '', lyrics: false, duration: fs.statSync(p.raw).size / 64000, segments: [...p.segments].sort((a, b) => a.start - b.start).map(({ speaker, ...s }) => (both ? { ...s, speaker } : s)), names, partial: true });
  const job = { id: p.id, sender: p.sender, dir: p.dir, source, raw: p.raw, names, createdAt: p.createdAt, title: p.title, options: p.options, ac: new AbortController(), phase: 'waiting', segments: [] };
  jobs.push(job);
  update(job, {});
  next();
}

async function add(sender, { file, url, options }) {
  if (!supported()) throw new Error("There's no speech engine for this computer yet.");
  let source;
  let title;
  if (url) {
    source = { kind: 'link', url: await checkLink(url) };
    title = source.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 80);
  } else {
    const p = path.resolve(String(file ?? ''));
    if (!path.isAbsolute(String(file ?? '')) || !fs.existsSync(p) || !fs.statSync(p).isFile()) throw new Error("That file isn't there anymore.");
    source = { kind: 'file', path: p };
    title = path.basename(p).replace(/\.[^.]+$/, '');
  }
  const job = { id: `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`, sender, dir: dirFor(sender), source, title, options: cleanOptions(options, url), ac: new AbortController(), phase: 'waiting', segments: [] };
  jobs.push(job);
  update(job, {});
  next();
  return job.id;
}

const size = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((n, e) => n + fs.statSync(path.join(e.parentPath, e.name)).size, 0) : 0);

function registerTranscribe() {
  // Leftovers of a job cut short by quitting.
  fs.rmSync(path.join(base(), 'tmp'), { recursive: true, force: true });
  app.on('before-quit', () => {
    quitting = true;
    recorder.leave();
    [...jobs, ...downloads.values()].forEach((j) => j.ac.abort());
  });
  const handle = (channel, fn) =>
    ipcMain.handle(channel, (e, ...args) => {
      if (e.senderFrame !== e.sender.mainFrame) throw new Error('Not allowed');
      return fn(e, ...args);
    });
  handle('transcribe:state', (e) => {
    serveAudio(e.sender);
    const dir = dirFor(e.sender);
    if (supported()) for (const p of recorder.unfinished(dir)) if (!jobs.some((j) => j.id === p.id)) writeDown({ ...p, options: { ...recordingOptions(p.options) }, sender: e.sender });
    return {
      supported: supported(),
      models: Object.entries(allModels()).map(([id, m]) => ({ id, label: m.label, note: m.note, languages: m.languages, repo: m.repo, main: !!m.main, suggested: Object.hasOwn(MODELS, id), terms: !!m.files.bpe, size: sizeOf(m), installed: isInstalled(id, m) })),
      helpers: Object.entries(HELPERS).map(([id, h]) => ({ id, label: h.label, note: h.note, size: helperSize(id), installed: helperInstalled(id), version: id === 'link' ? readJson(ytdlpMeta(), {}).version : undefined })),
      engine: fs.existsSync(engineNative()) ? ENGINE : null,
      downloads: [...downloads.values()].map((d) => d.state),
      jobs: jobs.filter((j) => j.sender === e.sender && !j.ac.signal.aborted).map(publicJob),
      disk: size(base()),
    };
  });
  /** Bytes a job with these options would download first. */
  handle('transcribe:needs', (_e, options, link) => (supported() ? missingFor(cleanOptions(options, link)).reduce((n, f) => n + f.size, 0) : 0));
  recorder.registerRecorder(handle);
  handle('transcribe:recordNeeds', (_e, options) => (supported() ? missingForRecording(recordingOptions(options)).reduce((n, f) => n + f.size, 0) : 0));
  handle('transcribe:recordArm', (e) => recorder.arm(e.sender));
  handle('transcribe:recordStart', (e, req) => {
    const options = recordingOptions(req?.options);
    if (!supported()) throw new Error("There's no speech engine for this computer yet.");
    if (missingForRecording(options).length) throw new Error('The speech model isn’t downloaded yet.');
    const tmp = path.join(base(), 'tmp', 'live');
    fs.mkdirSync(tmp, { recursive: true });
    return recorder.start(e.sender, { dir: dirFor(e.sender), options, workerConfig: workerConfig(options, tmp), node: nodeExe(), worker: workerPath(), onStopped: writeDown }, { computer: !!req.computer, microphone: !!req.microphone, title: String(req.title || 'Meeting').slice(0, 200) });
  });
  handle('transcribe:recordStop', (e) => (recorder.isIn(e.sender) ? recorder.stop() : null));
  handle('transcribe:add', (e, req) => add(e.sender, req ?? {}));
  handle('transcribe:stop', (e, id) => {
    const j = jobs.find((x) => x.id === id && x.sender === e.sender);
    if (!j) return;
    j.ac.abort();
    if (j !== jobs[0]) update(j, { phase: 'stopped' });
  });
  handle('transcribe:pick', async (e) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'Choose audio or video files',
      buttonLabel: 'Choose',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Audio and video', extensions: ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg', 'opus', 'oga', 'wma', 'aif', 'aiff', 'amr', 'caf', 'mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'mts', '3gp'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    return canceled ? [] : filePaths;
  });
  handle('transcribe:list', (e) => listTranscripts(dirFor(e.sender)));
  handle('transcribe:get', (e, id) => readTranscript(dirFor(e.sender), id));
  /** Saves edits: the title, the text and speakers of the lines, and the speakers' names. */
  handle('transcribe:update', (e, id, patch) => {
    const dir = dirFor(e.sender);
    const t = readTranscript(dir, id);
    if (!t) throw new Error('That transcript is gone');
    const next = { ...t };
    if (typeof patch?.title === 'string' && patch.title.trim()) next.title = patch.title.trim().slice(0, 200);
    if (patch?.names && typeof patch.names === 'object') next.names = Object.fromEntries(Object.entries(patch.names).filter(([k, v]) => /^\d{1,2}$/.test(k) && typeof v === 'string').map(([k, v]) => [k, v.slice(0, 60)]));
    if (Array.isArray(patch?.segments)) next.segments = patch.segments.filter((s) => Number.isFinite(s?.start) && Number.isFinite(s?.end) && typeof s.text === 'string').map((s) => ({ start: s.start, end: s.end, text: s.text, ...(Number.isInteger(s.speaker) ? { speaker: s.speaker } : {}), ...(s.lang ? { lang: String(s.lang).slice(0, 5) } : {}) }));
    writeTranscript(dir, next);
    return readTranscript(dir, id);
  });
  handle('transcribe:remove', async (e, id) => {
    const dir = dirFor(e.sender);
    if (!okId(id)) throw new Error('Not a transcript');
    jobs.find((j) => j.id === id)?.ac.abort();
    recorder.forget(id);
    for (const p of [jsonOf(dir, id), audioOf(dir, id)]) if (fs.existsSync(p)) await shell.trashItem(p);
  });
  handle('transcribe:inspect', async (_e, repo) => {
    const { variants, ...r } = await inspect(repo);
    return { ...r, variants: variants.map(({ model: _, ...v }) => v) };
  });
  handle('transcribe:download', (_e, req) => download(req ?? {}));
  handle('transcribe:cancel', (_e, id) => {
    const d = downloads.get(String(id));
    if (d) {
      d.cancelled = true;
      d.ac.abort();
    }
  });
  handle('transcribe:removeModel', (_e, id) => removeModel(id));
  handle('transcribe:openModels', () => {
    const dir = path.join(base(), 'models');
    fs.mkdirSync(dir, { recursive: true });
    return shell.openPath(dir);
  });
}

module.exports = { registerTranscribe, allowComputerSound: recorder.allowComputerSound };
