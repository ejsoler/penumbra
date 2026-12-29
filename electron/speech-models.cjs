// The speech models Penumbra knows (the ones it suggests, and any added from Hugging Face), and how to tell
// whether a Hugging Face repo has one it can run: Whisper, or NVIDIA NeMo transducers like Parakeet, converted
// for sherpa-onnx. transcribe.cjs downloads and runs them.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { get, hfUrl } = require('./images.cjs');

const base = () => path.join(app.getPath('userData'), 'transcribe');
const HF_USER = 'csukuangfj'; // sherpa-onnx's author, who publishes the converted models
const hf = (repo, file, size, as) => ({ repo: `${HF_USER}/${repo}`, file, size, as: as ?? file });
const whisper = (name, encoder, decoder) => ({
  kind: 'whisper',
  repo: `${HF_USER}/sherpa-onnx-whisper-${name}`,
  files: {
    encoder: hf(`sherpa-onnx-whisper-${name}`, `${name}-encoder.int8.onnx`, encoder),
    decoder: hf(`sherpa-onnx-whisper-${name}`, `${name}-decoder.int8.onnx`, decoder),
    tokens: hf(`sherpa-onnx-whisper-${name}`, `${name}-tokens.txt`, 816730),
  },
});
const EUROPEAN = ['bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'es', 'sv', 'uk'];
const parakeet = (repo, [encoder, decoder, joiner, tokens], bpe) => ({
  kind: 'parakeet',
  repo: `${HF_USER}/${repo}`,
  files: {
    encoder: hf(repo, 'encoder.int8.onnx', encoder),
    decoder: hf(repo, 'decoder.int8.onnx', decoder),
    joiner: hf(repo, 'joiner.int8.onnx', joiner),
    tokens: hf(repo, 'tokens.txt', tokens),
    ...(bpe ? { bpe: hf(repo, 'bpe.vocab', bpe) } : {}), // how words split into tokens, for the names to listen for
  },
});

/** `main`: offered in the Transcribe tab before it's downloaded. The others are suggested in Find models. */
const MODELS = {
  'parakeet-ultra': {
    label: 'Parakeet Ultra', main: true,
    note: '25 European languages. The most accurate for meetings, calls, and noise, and about ten times faster than Whisper.',
    languages: EUROPEAN,
    ...parakeet('sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8', [653312951, 11845274, 6355277, 93939], 117408),
  },
  whisper: { label: 'Whisper Turbo', main: true, note: '99 languages. The choice for the ones Parakeet doesn’t know.', ...whisper('turbo', 674716297, 361080764) },
  parakeet: {
    label: 'Parakeet V3',
    note: '25 European languages, as fast as Ultra. NVIDIA’s original, which Ultra improves on.',
    languages: EUROPEAN,
    ...parakeet('sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', [653312901, 11845274, 6355277, 93939]),
  },
  'whisper-large-v3': { label: 'Whisper Large V3', note: '99 languages. The full-size Whisper: slower, and it can do better in less common languages.', ...whisper('large-v3', 766671985, 1008265203) },
  'whisper-small': { label: 'Whisper Small', note: '99 languages. A lighter download for older computers, with more mistakes.', ...whisper('small', 112442483, 262226114) },
  'parakeet-v2': { label: 'Parakeet V2', note: 'English only, and as fast as V3.', languages: ['en'], ...parakeet('sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8', [652282309, 7257753, 1739080, 9384]) },
};

// ---- models added from Hugging Face -------------------------------------------------------------------

const manifestPath = () => path.join(base(), 'models.json');
function added() {
  try {
    return JSON.parse(fs.readFileSync(manifestPath(), 'utf8'));
  } catch {
    return {};
  }
}
function saveAdded(list) {
  fs.mkdirSync(base(), { recursive: true });
  fs.writeFileSync(`${manifestPath()}.tmp`, JSON.stringify(list, null, 1));
  fs.renameSync(`${manifestPath()}.tmp`, manifestPath());
}
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
const modelOf = (id) => own(MODELS, String(id)) ?? own(added(), String(id));
const allModels = () => ({ ...MODELS, ...added() });
const addModel = (id, m) => { if (!own(MODELS, id)) saveAdded({ ...added(), [id]: m }); };
const forgetModel = (id) => {
  const { [id]: gone, ...rest } = added();
  if (gone) saveAdded(rest);
};
const modelDir = (id) => path.join(base(), 'models', id.replace(/[^\w.-]/g, '__'));
const modelFile = (id, f) => path.join(modelDir(id), path.basename(f.as));
const sizeOf = (m) => Object.values(m.files).reduce((n, f) => n + f.size, 0);
const isInstalled = (id, m) => Object.values(m.files).every((f) => fs.existsSync(modelFile(id, f)));

// ---- looking at a repo --------------------------------------------------------------------------------

const LANGS = new Set('af ar az be bg bn bs ca cs cy da de el en es et eu fa fi fr gl he hi hr hu hy id is it ja ka kk ko lt lv mk mn ms mt nl no pl pt ro ru sk sl sq sr sv sw ta th tl tr uk ur uz vi yue zh'.split(' '));

/** A value from the notes at the end of an ONNX file (its metadata: field 1 is the key, field 2 the value). */
function metadata(tail, key) {
  const k = Buffer.concat([Buffer.from([0x0a, key.length]), Buffer.from(key), Buffer.from([0x12])]);
  const at = tail.lastIndexOf(k);
  if (at < 0) return null;
  let o = at + k.length;
  let len = 0;
  for (let shift = 0; o < tail.length; shift += 7) {
    const b = tail[o++];
    len |= (b & 127) << shift;
    if (b < 128) break;
  }
  return tail.toString('utf8', o, o + len);
}

/** What a repo offers: { kind, label, languages, variants: [{ id, name, size, model }], reason }. */
async function inspect(repo) {
  if (!/^\w[\w.-]*\/\w[\w.-]*$/.test(String(repo))) throw new Error('Not a Hugging Face model');
  const res = await get(`https://huggingface.co/api/models/${repo}/tree/main`);
  if (res.status === 401 || res.status === 403) throw new Error(`${repo} is private, or isn’t there anymore.`);
  if (!res.ok) throw new Error(`Couldn't list ${repo} (${res.status})`);
  const sizes = new Map((await res.json()).filter((e) => e.type === 'file').map((e) => [e.path, e.lfs?.size ?? e.size]));
  const no = (reason) => ({ kind: null, reason, languages: null, variants: [] });

  const found = [];
  for (const name of sizes.keys()) {
    const m = /^(?:(.+)-)?encoder(\.int8)?\.onnx$/.exec(name);
    if (!m) continue;
    const [p, q] = [m[1] ? `${m[1]}-` : '', m[2] ?? ''];
    const part = (x) => [`${p}${x}${q}.onnx`, `${p}${x}.onnx`].find((f) => sizes.has(f));
    const files = { encoder: name, decoder: part('decoder'), joiner: part('joiner'), tokens: [`${p}tokens.txt`, 'tokens.txt'].find((f) => sizes.has(f)) };
    // Weights kept in separate files are the uncompressed originals, too big to run like this.
    if (!files.decoder || !files.tokens || sizes.get(name) < 3e6) continue;
    if (Object.values(files).some((f) => f?.endsWith('.onnx') && (sizes.has(f.replace(/\.onnx$/, '.weights')) || sizes.has(`${f}.data`)))) continue;
    if (!files.joiner) delete files.joiner;
    else if (sizes.has('bpe.vocab')) files.bpe = 'bpe.vocab';
    found.push({ prefix: m[1], int8: !!q, files });
  }
  if (!found.length) return no('There are no model files here that Penumbra can run.');

  // The files' own notes say what kind of model it is.
  const head = await get(hfUrl(repo, found[0].files.encoder), { headers: { Range: 'bytes=-65536' } });
  if (head.status !== 206) {
    await head.body?.cancel();
    throw new Error(`Couldn't read ${found[0].files.encoder} (${head.status})`);
  }
  const tail = Buffer.from(await head.arrayBuffer());
  const type = metadata(tail, 'model_type') ?? '';
  const has = (k) => metadata(tail, k) !== null;
  const kind = /^whisper/i.test(type) && has('sot_sequence') ? 'whisper' : /^EncDec\w*RNNT/.test(type) && found[0].files.joiner ? 'parakeet' : null;
  if (kind && has('cache_last_channel_dim1')) return no('This is a live-captioning (streaming) model, which Penumbra can’t run yet.');
  if (!kind) return no(type ? `Penumbra can’t run this kind of model yet (${type.slice(0, 40)}).` : 'Couldn’t tell what kind of model this is.');

  const name = repo.split('/')[1];
  let languages;
  if (kind === 'whisper') languages = metadata(tail, 'is_multilingual') === '0' ? ['en'] : undefined;
  else {
    const info = await get(`https://huggingface.co/api/models/${repo}`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const tags = (info.tags ?? []).filter((t) => LANGS.has(t));
    // An empty list means it isn't known.
    languages = /giga-?am/i.test(name) ? ['ru'] : tags.length ? tags : [...new Set(name.toLowerCase().split(/[-_.]/).filter((t) => LANGS.has(t)))];
  }
  const label = name.replace(/sherpa-onnx-?|nemo-|-?int8$/gi, '').replace(/^-+|-+$/g, '') || name;
  const variants = found.map((v) => {
    const files = Object.fromEntries(Object.entries(v.files).map(([k, f]) => [k, { repo, file: f, size: sizes.get(f), as: f }]));
    const known = Object.entries(MODELS).find(([, m]) => m.repo === repo && m.files.encoder.file === files.encoder.file)?.[0];
    const model = { label: `${found.some((x) => x.prefix !== v.prefix) && v.prefix ? v.prefix : label}${v.int8 ? '' : ' (full precision)'}`, note: `From ${repo} on Hugging Face.`, kind, repo, files, ...(languages ? { languages } : {}) };
    return { id: known ?? `${repo}:${files.encoder.file}`, name: v.files.encoder.replace(/-?encoder/, '').replace(/^\./, '').replace(/\.?onnx$/, '') || 'model', compact: v.int8, size: sizeOf(model), model };
  }).sort((a, b) => a.size - b.size);
  return { kind, reason: null, languages: languages ?? null, variants };
}

module.exports = { base, MODELS, hf, modelOf, allModels, addModel, forgetModel, modelDir, modelFile, sizeOf, isInstalled, inspect };
