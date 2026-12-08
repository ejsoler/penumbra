// The Code tab's file tools: numbered reads, search (grep, glob), exact-text edits, and checkpoints.
// Every write first saves the file's previous content under the session and turn, so a turn's changes
// can be shown as a diff and undone. Like the chat tools, nothing here can leave the chosen folder.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { checkRoot, inside, relTo, handle, SKIP_DIRS } = require('./tools.cjs');

const MAX_FILE = 1024 * 1024; // files bigger than this aren't searched or shown whole
const MAX_WRITE = 2 * 1024 * 1024;
const MAX_LINE = 2000;
const MAX_MATCHES = 200;
const MAX_TREE = 1500;

const isBinary = (buf) => buf.subarray(0, 8000).includes(0);

/** Every file under a folder, skipping dependency, build, and VCS folders. */
function* walk(root, dir = root, depth = 0) {
  if (depth > 12) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.isSymbolicLink()) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      yield* walk(root, p, depth + 1);
    } else if (e.isFile()) yield p;
  }
}

/** A glob (**, *, ?, {a,b}) as a regular expression over forward-slash paths. */
function globToRegex(glob) {
  let g = String(glob).trim().replace(/^\.\//, '');
  const anywhere = !g.includes('/');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = g.indexOf('}', i);
      if (end < 0) re += '\\{';
      else { re += '(?:' + g.slice(i + 1, end).split(',').map((x) => x.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('|') + ')'; i = end; }
    } else re += c.replace(/[.+^$()|[\]\\}]/g, '\\$&');
  }
  return new RegExp(anywhere ? `(?:^|/)${re}$` : `^${re}$`, 'i');
}

function globFiles(root, pattern, rel = '.') {
  const base = inside(root, rel);
  const re = globToRegex(pattern || '**/*');
  const out = [];
  for (const f of walk(base)) {
    const r = relTo(root, f);
    if (re.test(path.relative(base, f).split(path.sep).join('/'))) out.push(r);
    if (out.length >= 500) break;
  }
  return out;
}

function grep(root, pattern, opts = {}) {
  let re;
  try {
    re = new RegExp(String(pattern), opts.ignoreCase ? 'i' : '');
  } catch (e) {
    throw new Error(`Invalid regular expression: ${e.message}`);
  }
  const base = inside(root, opts.path || '.');
  const fileRe = opts.glob ? globToRegex(opts.glob) : null;
  const ctx = Math.max(0, Math.min(5, Number(opts.context) || 0));
  const files = fs.statSync(base).isFile() ? [base] : walk(base);
  const out = [];
  let count = 0;
  let filesWith = 0;
  for (const f of files) {
    if (fileRe && !fileRe.test(path.relative(fs.statSync(base).isFile() ? path.dirname(base) : base, f).split(path.sep).join('/'))) continue;
    let st;
    try { st = fs.statSync(f); } catch { continue; }
    if (st.size > MAX_FILE) continue;
    const buf = fs.readFileSync(f);
    if (isBinary(buf)) continue;
    const lines = buf.toString('utf8').split('\n');
    const rel = relTo(root, f);
    let hit = false;
    for (let i = 0; i < lines.length; i++) {
      if (!re.test(lines[i])) continue;
      if (!hit) { hit = true; filesWith++; }
      count++;
      if (count > MAX_MATCHES) break;
      if (ctx) {
        for (let j = Math.max(0, i - ctx); j <= Math.min(lines.length - 1, i + ctx); j++) out.push(`${rel}${j === i ? ':' : '-'}${j + 1}${j === i ? ':' : '-'} ${lines[j].slice(0, 300)}`);
        out.push('--');
      } else out.push(`${rel}:${i + 1}: ${lines[i].slice(0, 300)}`);
    }
    if (count > MAX_MATCHES) break;
  }
  if (!count) return 'No matches.';
  return out.join('\n') + (count > MAX_MATCHES ? `\n… more than ${MAX_MATCHES} matches; narrow the search with a glob or a path.` : `\n(${count} match${count === 1 ? '' : 'es'} in ${filesWith} file${filesWith === 1 ? '' : 's'})`);
}

/** A file's lines with numbers, from a line (1-based) for a number of lines. */
function readLines(root, rel, offset = 1, limit = 2000) {
  const p = inside(root, rel);
  const st = fs.statSync(p);
  if (st.isDirectory()) throw new Error(`${rel} is a folder; use list_files or glob to see what's in it`);
  if (st.size > 20 * MAX_FILE) throw new Error(`${rel} is too large to read (${st.size} bytes)`);
  const buf = fs.readFileSync(p);
  if (isBinary(buf)) return `(${rel} looks like a binary file, ${st.size} bytes; it can't be shown as text)`;
  const lines = buf.toString('utf8').split('\n');
  const start = Math.max(1, Math.floor(Number(offset) || 1));
  const n = Math.max(1, Math.min(5000, Math.floor(Number(limit) || 2000)));
  const shown = lines.slice(start - 1, start - 1 + n);
  if (!shown.length) return `(${rel} has ${lines.length} lines; nothing at line ${start})`;
  const w = String(start + shown.length - 1).length;
  const body = shown.map((l, i) => `${String(start + i).padStart(w)}\t${l.length > MAX_LINE ? l.slice(0, MAX_LINE) + '…' : l}`).join('\n');
  const more = start - 1 + n < lines.length ? `\n\n[…${lines.length - (start - 1 + n)} more lines. Read again with offset ${start + n}]` : '';
  return body + more;
}

// ---- checkpoints -------------------------------------------------------------------------------------

const safe = (s) => String(s).replace(/[^\w-]/g, '_').slice(0, 80) || 'x';
const ckDir = (session, turn) => path.join(app.getPath('userData'), 'code-checkpoints', safe(session), String(Number(turn) || 0));
const ckRoot = (session) => path.join(app.getPath('userData'), 'code-checkpoints', safe(session));

function manifestOf(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  } catch {
    return { files: {} };
  }
}

/** Saves a file's current content (or that it didn't exist) the first time a turn touches it. */
function snapshot(root, p, session, turn) {
  if (!session) return;
  const rel = relTo(root, p);
  const dir = ckDir(session, turn);
  const m = manifestOf(dir);
  if (m.files[rel]) return;
  fs.mkdirSync(path.join(dir, 'files', path.dirname(rel)), { recursive: true });
  const existed = fs.existsSync(p) && fs.statSync(p).isFile();
  if (existed) fs.copyFileSync(p, path.join(dir, 'files', rel));
  m.files[rel] = { existed };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m));
}

const turnsOf = (session) => {
  try {
    return fs.readdirSync(ckRoot(session)).filter((d) => /^\d+$/.test(d)).map(Number).sort((a, b) => a - b);
  } catch {
    return [];
  }
};

function edit(root, rel, oldText, newText, replaceAll, session, turn) {
  const p = inside(root, rel);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new Error(`${rel} doesn't exist. To make a new file, use write_file.`);
  if (typeof oldText !== 'string' || !oldText) throw new Error('old_string is empty. To make a new file, use write_file.');
  if (typeof newText !== 'string') throw new Error('new_string must be text');
  if (oldText === newText) throw new Error('old_string and new_string are the same');
  const buf = fs.readFileSync(p);
  if (isBinary(buf)) throw new Error(`${rel} looks like a binary file`);
  let text = buf.toString('utf8');
  let from = oldText;
  let to = newText;
  // A file with Windows line endings: the model writes \n.
  if (!text.includes(from) && text.includes('\r\n') && text.includes(from.replace(/\n/g, '\r\n'))) {
    from = from.replace(/\n/g, '\r\n');
    to = to.replace(/\n/g, '\r\n');
  }
  const count = text.split(from).length - 1;
  if (!count) {
    const first = oldText.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
    const near = first ? text.split('\n').findIndex((l) => l.includes(first)) : -1;
    throw new Error(`old_string was not found in ${rel}.${near >= 0 ? ` A line like its first line is at line ${near + 1}; read that part and copy the text exactly, including spaces and indentation.` : ' Read the file again and copy the text exactly, including spaces and indentation.'}`);
  }
  if (count > 1 && !replaceAll) throw new Error(`old_string appears ${count} times in ${rel}. Add more surrounding lines to make it unique, or set replace_all to change every one.`);
  snapshot(root, p, session, turn);
  const at = text.indexOf(from);
  text = replaceAll ? text.split(from).join(to) : text.slice(0, at) + to + text.slice(at + from.length);
  if (Buffer.byteLength(text) > MAX_WRITE) throw new Error('The file would be over 2 MB');
  fs.writeFileSync(p, text);
  return { path: relTo(root, p), replacements: replaceAll ? count : 1, line: text.slice(0, at).split('\n').length };
}

function write(root, rel, content, session, turn) {
  if (typeof content !== 'string') throw new Error('content must be text');
  if (Buffer.byteLength(content) > MAX_WRITE) throw new Error('File is too large (over 2 MB)');
  const p = inside(root, rel);
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) throw new Error('That path is a folder');
  snapshot(root, p, session, turn);
  const existed = fs.existsSync(p);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return { path: relTo(root, p), created: !existed, bytes: Buffer.byteLength(content) };
}

/** What a session changed so far: each file with the turn that first touched it. */
function changes(session) {
  const out = {};
  for (const t of turnsOf(session)) {
    for (const [rel, info] of Object.entries(manifestOf(ckDir(session, t)).files)) if (!out[rel]) out[rel] = { path: rel, created: !info.existed, turn: t };
  }
  return Object.values(out);
}

/** A file as it was before the session first changed it (null if the session created it). */
function original(session, rel) {
  for (const t of turnsOf(session)) {
    const info = manifestOf(ckDir(session, t)).files[rel];
    if (!info) continue;
    return info.existed ? fs.readFileSync(path.join(ckDir(session, t), 'files', rel), 'utf8') : null;
  }
  return undefined;
}

/** Puts the files back as they were before a turn (and every turn after it). */
function revert(root, session, fromTurn) {
  const restored = [];
  for (const t of turnsOf(session).filter((x) => x >= fromTurn).reverse()) {
    const dir = ckDir(session, t);
    for (const [rel, info] of Object.entries(manifestOf(dir).files)) {
      const p = inside(root, rel);
      if (info.existed) {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.copyFileSync(path.join(dir, 'files', rel), p);
      } else if (fs.existsSync(p)) fs.rmSync(p, { force: true });
      restored.push(rel);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return [...new Set(restored)];
}

function tree(root) {
  const r = checkRoot(root);
  const out = [];
  const seen = new Set();
  for (const f of walk(r)) {
    const rel = relTo(r, f);
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) {
      const d = parts.slice(0, i).join('/');
      if (!seen.has(d)) { seen.add(d); out.push({ path: d, dir: true }); }
    }
    out.push({ path: rel, dir: false });
    if (out.length >= MAX_TREE) break;
  }
  return { entries: out, cut: out.length >= MAX_TREE };
}

function rawFile(root, rel) {
  const p = inside(root, rel);
  if (!fs.existsSync(p)) return null;
  const buf = fs.readFileSync(p);
  if (buf.length > 512 * 1024 || isBinary(buf)) return { binary: true, text: '' };
  return { binary: false, text: buf.toString('utf8') };
}

function registerCode() {
  handle('code:read', (_e, root, rel, offset, limit) => readLines(root, rel, offset, limit));
  handle('code:grep', (_e, root, pattern, opts) => grep(root, pattern, opts || {}));
  handle('code:glob', (_e, root, pattern, rel) => globFiles(root, pattern, rel));
  handle('code:edit', (_e, root, rel, o, n, all, session, turn) => edit(root, rel, o, n, !!all, session, turn));
  handle('code:write', (_e, root, rel, content, session, turn) => write(root, rel, content, session, turn));
  handle('code:changes', (_e, session) => changes(session));
  handle('code:original', (_e, session, rel) => original(session, String(rel)));
  handle('code:revert', (_e, root, session, from) => revert(root, session, Number(from) || 0));
  handle('code:tree', (_e, root) => tree(root));
  handle('code:file', (_e, root, rel) => rawFile(root, rel));
  handle('code:forget', (_e, session) => fs.rmSync(ckRoot(session), { recursive: true, force: true }));
}

module.exports = { registerCode, globToRegex };
