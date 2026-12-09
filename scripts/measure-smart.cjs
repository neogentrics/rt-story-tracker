'use strict';
// Measures smart search on a made-up project of 100,000 words, with the real model, in the real app. Run by hand: it needs the model's
// two files, which the app downloads for its author after they agree, so this takes them from a folder you give it and checks them
// against the pinned fingerprints before using them.
//
//   RT_E5_DIR=/folder/with/onnx-and-tokenizer xvfb-run -a node scripts/measure-smart.cjs [words]
//
// Nothing here is a test the build runs. It says what it measured, and on what.
const { _electron: electron } = require('playwright-core');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FILES, MODEL, REVISION } = require('../src/main/core/smart-search/smart-search');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');

const root = path.join(__dirname, '..');
const source = process.env.RT_E5_DIR;
const WORDS = Number(process.argv[2]) || 100000;
const PER_CHAPTER = 2000;
if (!source) throw new Error('Set RT_E5_DIR to a folder holding onnx/model_quantized.onnx and tokenizer.json');

// Made-up words and places, put together by a plain pseudo-random sequence, so every run reads the same text.
const NOUNS = ['harbour', 'lamp', 'sluice', 'ferry', 'ledger', 'tide', 'weir', 'mule', 'gate', 'quay', 'net', 'barge', 'bell', 'cellar', 'orchard', 'mill', 'bridge', 'lantern', 'rope', 'market'];
const VERBS = ['waited by', 'was mended near', 'rang over', 'carried salt to', 'crossed', 'was counted at', 'drifted past', 'was sold beside', 'darkened above', 'was left at'];
const ADJ = ['old', 'grey', 'narrow', 'salted', 'quiet', 'broken', 'northern', 'patient', 'wet', 'borrowed'];
const NAMES = ['Ines Marsh', 'Tobias Okoye', 'Alder Rook', 'Wren Calloway', 'Odalys Fenn', 'Perrin Vale'];
function seeded(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const pick = (random, list) => list[Math.floor(random() * list.length)];
function sentence(random) {
  return `The ${pick(random, ADJ)} ${pick(random, NOUNS)} ${pick(random, VERBS)} the ${pick(random, ADJ)} ${pick(random, NOUNS)}, and ${pick(random, NAMES)} said nothing of it.`;
}
function paragraph(random, words) {
  let text = '';
  while (text.split(/\s+/).length < words) text += `${sentence(random)} `;
  return text.trim();
}
const doc = (paragraphs) => JSON.stringify({ type: 'doc', content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });

(async () => {
  for (const file of FILES) {
    const bytes = fs.readFileSync(path.join(source, file.path));
    if (bytes.length !== file.size || crypto.createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new Error(`${file.path} doesn’t match its pinned fingerprint`);
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-measure-smart-'));
  const profile = path.join(work, 'profile');
  const modelDir = path.join(profile, 'smart-search', MODEL);
  for (const file of FILES) {
    fs.mkdirSync(path.dirname(path.join(modelDir, file.path)), { recursive: true });
    fs.copyFileSync(path.join(source, file.path), path.join(modelDir, file.path));
  }
  fs.writeFileSync(path.join(modelDir, 'installed.json'), JSON.stringify({ model: MODEL, revision: REVISION, installed: Date.now() }));

  // The project, made before the app opens it.
  const space = new Workspace(new Library(path.join(profile, 'library')));
  const { id } = space.createProject('Measure Book');
  const bookId = space.outline().children[0].id;
  const random = seeded(7);
  const chapters = Math.ceil(WORDS / PER_CHAPTER);
  let made = 0;
  for (let at = 0; at < chapters; at += 1) {
    const paragraphs = Array.from({ length: PER_CHAPTER / 100 }, () => paragraph(random, 100));
    if (at === 36) paragraphs[7] = 'Captain Wren Calloway never once took the ferry out when the sky went green, because he was terrified of storms at sea.';
    const item = space.project.addItem({ kind: 'chapter', parentId: bookId, title: `Chapter ${at + 1}` });
    space.project.putItem({ id: item.id, body: doc(paragraphs) });
    made += paragraphs.join(' ').split(/\s+/).length;
  }
  space.closeProject();

  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env: { ...process.env, RTST_USER_DATA: profile } });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  await window.evaluate((project) => window.storyTracker.openProject(project), id);
  const status = () => window.evaluate(() => window.storyTracker.smartStatus());
  const before = await status();
  console.log(`made-up project: ${made} words in ${chapters} chapters; the model is ${before.installed ? 'on this computer' : 'NOT found'}`);

  const started = Date.now();
  await window.evaluate(() => window.storyTracker.smartEnable());
  let last = null;
  for (;;) {
    const now = await status();
    if (now.indexing) last = now.indexing;
    if (!now.indexing && now.enabled && now.passages > 0) break;
    if (Date.now() - started > 30 * 60 * 1000) throw new Error('reading took longer than 30 minutes');
    await new Promise((resolve) => { setTimeout(resolve, 500); });
  }
  const seconds = (Date.now() - started) / 1000;
  const after = await status();
  console.log(`read ${after.passages} passages in ${seconds.toFixed(1)} s (${(made / seconds).toFixed(0)} words a second); last progress seen: ${last ? `${last.done} of ${last.total}` : 'none'}`);

  const times = [];
  const asked = ['who was afraid of bad weather at sea', 'the old ledger by the sluice', 'a captain who would not sail', 'broken lantern near the bridge', 'the market in the evening'];
  let first = null;
  for (const question of asked) {
    const at = Date.now();
    const found = await window.evaluate((text) => window.storyTracker.smartSearch(text), question);
    times.push(Date.now() - at);
    if (!first) first = found.results.slice(0, 3).map((one) => `${one.title}: ${one.snippet.slice(0, 70)}`);
  }
  times.sort((a, b) => a - b);
  console.log(`search: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times.at(-1)} ms, over ${times.length} questions; the first question found:`);
  for (const line of first) console.log(`  ${line}`);
  const rss = await app.evaluate(() => process.memoryUsage().rss / 1048576);
  console.log(`main process memory now: ${rss.toFixed(0)} MB; ${os.cpus().length} threads, ${os.cpus()[0].model.trim()}, ${process.platform}`);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
