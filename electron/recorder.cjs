// Records a meeting for the Transcribe tab. The window captures the microphone and the computer's sound as two
// separate channels (src/recorder.ts) and sends them here. They go to a file, so a crash loses nothing, and to
// the speech worker, which writes the words down as they're said. When the recording stops, the file becomes a
// normal transcription job, which listens again with whole sentences to go by (transcribe.cjs).
//   <userData>/transcribe/live/<id>.raw    16 kHz, 16-bit, 2 channels: microphone, computer's sound
//   <userData>/transcribe/live/<id>.json   what's needed to pick it up after a crash
const { BrowserWindow, ipcMain, powerSaveBlocker, shell, systemPreferences } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { base } = require('./speech-models.cjs');

const BYTES_PER_SECOND = 16000 * 2 * 2;
const liveDir = () => path.join(base(), 'live');
let rec = null; // the recording under way; one at a time, whichever window it's in

const tell = (data) => rec && !rec.sender.isDestroyed() && rec.sender.send('transcribe:live', data);

function saveMeta(r) {
  const { id, title, dir, options, startedAt, segments, computer, microphone } = r;
  const p = path.join(liveDir(), `${id}.json`);
  fs.writeFileSync(`${p}.tmp`, JSON.stringify({ id, title, dir, options, createdAt: startedAt, segments, computer, microphone }));
  fs.renameSync(`${p}.tmp`, p);
}

/** Starts writing down a recording. `workerConfig` is what the speech worker needs, from transcribe.cjs. */
function start(sender, { dir, options, workerConfig, node, worker, onStopped }, { computer, microphone, title }) {
  if (rec) throw new Error('A recording is already under way.');
  if (!computer && !microphone) throw new Error('Pick the microphone, the computer’s sound, or both.');
  fs.mkdirSync(liveDir(), { recursive: true });
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const child = spawn(node, [worker], { cwd: base(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const r = { id, sender, dir, options, title, computer, microphone, onStopped, child, startedAt: Date.now(), savedAt: Date.now(), bytes: 0, segments: [], file: fs.openSync(path.join(liveDir(), `${id}.raw`), 'w'), blocker: powerSaveBlocker.start('prevent-app-suspension') };
  rec = r;
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const l of lines) {
      let e;
      try {
        e = JSON.parse(l);
      } catch {
        continue;
      }
      if (e.segment) {
        r.segments.push(e.segment);
        if (rec === r) tell({ segment: e.segment });
        if (Date.now() - r.savedAt > 10000) {
          r.savedAt = Date.now();
          saveMeta(r);
        }
      } else if (e.partial && rec === r) tell({ partial: e.partial });
      else if (e.error && rec === r) tell({ warning: `The live text stopped (${e.error}). The recording goes on, and is written down when you stop.` });
    }
  });
  child.stderr.resume();
  child.stdin.on('error', () => {});
  child.on('error', () => {});
  child.on('close', () => {
    r.child = null;
    if (rec === r) tell({ warning: 'The live text stopped. The recording goes on, and is written down when you stop.' });
  });
  child.stdin.write(`${JSON.stringify({ ...workerConfig, live: true })}\n`);
  saveMeta(r);
  // Reloading or closing the window ends the recording, keeping what's there.
  r.onGone = () => rec === r && stop();
  sender.once('destroyed', r.onGone);
  sender.once('did-start-navigation', r.onGone);
  return id;
}

/** 16-bit samples from the window: microphone and computer, interleaved. */
function sound(sender, data) {
  if (!rec || rec.sender !== sender || !(data instanceof ArrayBuffer || ArrayBuffer.isView(data))) return;
  const b = Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength);
  if (b.length % 4 || b.length > BYTES_PER_SECOND * 10) return;
  try {
    fs.writeSync(rec.file, b);
  } catch (e) {
    tell({ warning: `The recording can’t be saved: ${e.message}` });
    return;
  }
  rec.bytes += b.length;
  // A slow model can fall behind. Past two minutes the live text isn't live, so it gives up; the recording is complete.
  if (rec.child && rec.child.stdin.writableLength > BYTES_PER_SECOND * 120) rec.child.kill('SIGKILL');
  else if (rec.child) rec.child.stdin.write(b);
}

/** Ends the recording and hands it over to be written down properly. Resolves to its id. */
async function stop() {
  const r = rec;
  if (!r) return null;
  rec = null;
  fs.closeSync(r.file);
  powerSaveBlocker.stop(r.blocker);
  if (!r.sender.isDestroyed()) {
    r.sender.removeListener('destroyed', r.onGone);
    r.sender.removeListener('did-start-navigation', r.onGone);
  }
  // The last words, if they come soon: the second listening has them anyway.
  if (r.child) {
    const { child } = r;
    child.stdin.end();
    await new Promise((resolve) => {
      const t = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 4000);
      child.once('close', () => { clearTimeout(t); resolve(); });
    });
  }
  saveMeta(r);
  r.onStopped({ ...pending(r.id), sender: r.sender });
  return r.id;
}

/** On quitting: everything is on disk already, so this only lets go of it. The next start picks it up. */
function leave() {
  if (!rec) return;
  const r = rec;
  rec = null;
  saveMeta(r);
  r.child?.kill('SIGKILL');
}

const rawOf = (id) => path.join(liveDir(), `${id}.raw`);
function pending(id) {
  try {
    return { ...JSON.parse(fs.readFileSync(path.join(liveDir(), `${id}.json`), 'utf8')), raw: rawOf(id) };
  } catch {
    return null;
  }
}
/** Recordings of this profile that a crash or quitting left unfinished. */
function unfinished(dir) {
  if (!fs.existsSync(liveDir())) return [];
  return fs.readdirSync(liveDir())
    .filter((f) => /^[\w-]+\.json$/.test(f) && f !== `${rec?.id}.json`)
    .map((f) => pending(f.slice(0, -5)))
    .filter((p) => p && p.dir === dir && fs.existsSync(p.raw));
}
const forget = (id) => [rawOf(id), path.join(liveDir(), `${id}.json`)].forEach((p) => fs.rmSync(p, { force: true }));

const PRIVACY = { microphone: 'Privacy_Microphone', computer: 'Privacy_ScreenCapture' };

/** The parts of recording that need no speech model: the system's permissions and its sound. */
function registerRecorder(handle) {
  handle('transcribe:mic', () => (process.platform === 'darwin' ? systemPreferences.askForMediaAccess('microphone') : true));
  handle('transcribe:privacy', (_e, what) => {
    if (process.platform === 'darwin' && Object.hasOwn(PRIVACY, what)) return shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${PRIVACY[what]}`);
    if (process.platform === 'win32' && what === 'microphone') return shell.openExternal('ms-settings:privacy-microphone');
  });
  ipcMain.on('transcribe:sound', (e, data) => e.senderFrame === e.sender.mainFrame && sound(e.sender, data));
}

/**
 * Lets the app's own page capture the computer's sound, and only right after it asked to record. Capturing has
 * to come with a picture, so it gets the app's own page (which the window throws away), never the screen.
 */
const armed = new WeakMap(); // webContents → until when
const arm = (sender) => { armed.set(sender, Date.now() + 5000); };
function allowComputerSound(ses) {
  ses.setDisplayMediaRequestHandler((req, cb) => {
    const wc = req.frame && BrowserWindow.getAllWindows().map((w) => w.webContents).find((w) => w.mainFrame === req.frame);
    if (!wc || !((armed.get(wc) ?? 0) > Date.now())) return cb(null);
    armed.delete(wc);
    cb({ video: req.frame, audio: 'loopback' });
  });
}

module.exports = { registerRecorder, allowComputerSound, arm, start, stop, leave, unfinished, forget, isIn: (sender) => rec?.sender === sender, busy: () => !!rec, model: () => rec?.options.model };
