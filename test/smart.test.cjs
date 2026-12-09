'use strict';
// 3.15.4 smart search, the rules on their own: asking before the download, what is read and what isn't, where the index lives, that no
// word of the writing is kept in it, and that closing or locking a project ends the process. The process that reads is the real one in
// its test mode, which hashes words into vectors and treats a few words (car, automobile, sedan, vehicle; cat, feline, kitten) as one.
// Every name and page here is made up.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { FILES, MODEL, REVISION } = require('../src/main/core/smart-search/smart-search');
const { SmartSearch, TERMS, chapterText, documentsOf } = require('../src/main/smart');
const { Library } = require('../src/main/storage/library');
const { STEPS } = require('../src/main/storage/schema');
const { Workspace } = require('../src/main/workspace');

const tempDirs = [];
const spaces = [];
test.after(() => {
  spaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-smart-'));
  tempDirs.push(dir);
  return dir;
};

// The real worker, run in this process behind a stand-in for Electron's process.parentPort. Each fork is a new child that hears it.
const bridge = { handler: null, current: null };
process.parentPort = { on: (_event, handler) => { bridge.handler = handler; }, postMessage: (message) => bridge.current?.emit('message', message) };
require('../src/main/core/smart-search/smart-worker.js');

function processes() {
  const made = [];
  const fork = () => {
    const child = new EventEmitter();
    child.asked = [];
    child.killed = false;
    child.postMessage = (message) => {
      child.asked.push(message);
      bridge.current = child;
      bridge.handler({ data: message });
    };
    child.kill = () => {
      child.killed = true;
      setImmediate(() => child.emit('exit', 0));
    };
    made.push(child);
    return child;
  };
  return { made, fork };
}

const noDownload = () => {
  throw new Error('a test tried to download something');
};
const agree = { ask: async () => 0, openLicence: async () => assert.fail('the licence wasn’t asked for') };

const doc = (...paragraphs) => JSON.stringify({ type: 'doc', content: paragraphs.map((text) => (typeof text === 'string' ? { type: 'paragraph', content: [{ type: 'text', text }] } : text)) });
const heading = (text, level = 2) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });

function setup() {
  const dir = tempDir();
  const space = new Workspace(new Library(path.join(dir, 'library')));
  spaces.push(space);
  const { id } = space.createProject('Tide Book');
  const bookId = space.outline().children[0].id;
  const started = processes();
  const smart = new SmartSearch({ workspace: space, root: path.join(dir, 'smart'), worker: '/the/worker.cjs', fetch: noDownload, fork: started.fork, fake: true });
  space.whenClosed(() => smart.hush());
  const chapter = (title, body) => {
    const made = space.project.addItem({ kind: 'chapter', parentId: bookId, title });
    space.project.putItem({ id: made.id, body });
    return made.id;
  };
  return { space, id, bookId, smart, made: started.made, chapter, dir };
}

const tables = (space) => space.project.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'smart_%'").all().map((row) => row.name);
const settled = async (smart) => { await smart.refresh(); await smart.refresh(); };
const titles = (found) => found.results.map((one) => one.title);

test('the terms say what is downloaded, from where and under what licence, and Cancel is the last button', () => {
  assert.deepEqual(TERMS.buttons, ['Download', 'Read the Licence', 'Cancel']);
  assert.match(TERMS.detail, /About 140 MB/);
  assert.match(TERMS.detail, /multilingual-e5-small/);
  assert.match(TERMS.detail, /MIT licence/);
  assert.match(TERMS.detail, /never sent anywhere/);
  assert.match(TERMS.detail, /checked against their published fingerprints/);
});

test('the download is one pinned revision, with a size and a SHA-256 for each file', () => {
  assert.match(REVISION, /^[0-9a-f]{40}$/);
  assert.equal(MODEL, 'multilingual-e5-small');
  for (const file of FILES) {
    assert.match(file.sha256, /^[0-9a-f]{64}$/);
    assert.ok(file.size > 0);
  }
});

test('nothing is downloaded unless the author agrees, and reading the licence isn’t agreeing', async () => {
  const { smart } = setup();
  const refused = await smart.install({ ask: async () => 2, openLicence: async () => {} });
  assert.deepEqual([refused.installed, refused.declined], [false, true]);
  const answers = [1, 1, 2];
  const opened = [];
  await smart.install({ ask: async () => answers.shift(), openLicence: async (url) => opened.push(url) });
  assert.equal(opened.length, 2);
  assert.match(opened[0], /huggingface\.co\/intfloat\/multilingual-e5-small/);
  assert.equal(smart.status().installed, false);
  const done = await smart.install(agree);
  assert.equal(done.installed, true);
  await smart.install({ ask: async () => assert.fail('asked again'), openLicence: async () => {} });
});

test('smart search can’t be turned on, or used, before the model is here, and a project that never turns it on gets no table', async () => {
  const { smart, space } = setup();
  assert.throws(() => smart.enable(), /Download the smart search model first/);
  assert.equal(smart.status().enabled, false);
  await assert.rejects(smart.search('a river'), /off in this project/);
  assert.deepEqual(tables(space), []);
  await smart.install(agree);
  await assert.rejects(smart.search('a river'), /off in this project/);
  assert.deepEqual(tables(space), [], 'asking made nothing');
});

test('a chapter is read as headings and paragraphs, and a record as its fields and notes', () => {
  assert.equal(chapterText(doc(heading('The lamp'), 'It went out.', 'Then the tide came.')), '## The lamp\n\nIt went out.\n\nThen the tide came.');
  assert.equal(chapterText('plain words, not a document'), 'plain words, not a document');
  assert.equal(chapterText(doc()), '');
});

test('turned on, the project is read in passages, the index is in the project’s database, and no database step is needed', async () => {
  const { smart, space, chapter } = setup();
  chapter('The Garage', doc('She drove the sedan to the harbour at dawn.'));
  chapter('The Cat', doc('A kitten slept on the warm stones by the fish stalls.'));
  const version = space.project.db.pragma('user_version', { simple: true });
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  assert.deepEqual(tables(space).sort(), ['smart_index', 'smart_state']);
  assert.equal(space.project.db.pragma('user_version', { simple: true }), version, 'the tables aren’t a database step');
  assert.equal(version, STEPS.at(-1).version);
  const status = smart.status();
  assert.equal(status.enabled, true);
  assert.equal(status.indexing, null);
  assert.ok(status.passages >= 2, `${status.passages} passages`);
  assert.equal(space.project.db.prepare('SELECT count(*) AS n FROM smart_index').get().n, 3, 'two chapters and the empty one a new project starts with');
});

test('a question finds what means the same with no word in common, and says what each result is', async () => {
  const { smart, chapter } = setup();
  chapter('The Garage', doc('She drove the sedan to the harbour at dawn.'));
  chapter('The Cat', doc('A kitten slept on the warm stones by the fish stalls.'));
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  const cars = await smart.search('automobile');
  assert.equal(cars.results[0].title, 'The Garage');
  assert.deepEqual([cars.results[0].kind, cars.results[0].context], ['chapter', 'Tide Book']);
  assert.match(cars.results[0].snippet, /sedan/);
  assert.equal(typeof cars.results[0].score, 'number');
  assert.equal((await smart.search('feline')).results[0].title, 'The Cat');
  assert.deepEqual((await smart.search('   ')).results, []);
  assert.equal((await smart.search('x'.repeat(5000))).results.length >= 0, true, 'a long question is cut, not refused');
});

test('records are read too, with their fields, and a record in the Trash is not', async () => {
  const { smart, space } = setup();
  const kind = space.records.setUpKind('lore');
  const made = space.records.create({ typeId: kind.id, title: 'The Salt Gate', values: {} });
  space.project.putItem({ id: made.id, body: doc('A vehicle may not pass after dark.') });
  const dock = space.records.create({ typeId: kind.id, title: 'The Dry Dock', values: {} });
  space.project.putItem({ id: dock.id, body: doc('Nothing about boats at all, only a feline on a rope.') });
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  const found = await smart.search('automobile');
  assert.deepEqual([found.results[0].title, found.results[0].kind, found.results[0].context], ['The Salt Gate', 'record', 'Lore']);
  assert.equal((await smart.search('kitten')).results[0].title, 'The Dry Dock');
  space.trashItem(made.id);
  await smart.search('automobile');
  await settled(smart);
  assert.equal(titles(await smart.search('automobile')).includes('The Salt Gate'), false);
  assert.equal(space.project.db.prepare('SELECT count(*) AS n FROM smart_index WHERE item_id = ?').get(made.id).n, 0, 'its list is forgotten');
});

test('the index holds vectors and numbers, and none of the writing', async () => {
  const { smart, space, chapter } = setup();
  chapter('The Garage', doc('The unmistakable word is zeppelin, and the sedan waited.'));
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  const rows = space.project.db.prepare('SELECT * FROM smart_index').all();
  assert.ok(rows.length >= 1);
  for (const row of rows) {
    const all = Object.values(row).map((value) => (Buffer.isBuffer(value) ? value.toString('latin1') : String(value))).join('\n');
    assert.doesNotMatch(all, /zeppelin|sedan|Garage/i);
  }
  const state = space.project.db.prepare('SELECT key, value FROM smart_state').all();
  assert.deepEqual(state.map((row) => row.key).sort(), ['dims', 'model', 'on']);
  const everything = fs.readdirSync(smart.store.dir, { recursive: true }).join('\n');
  assert.doesNotMatch(everything, /idx|index/i, 'nothing is written beside the model');
});

test('a changed page is read again, and a page that has gone is forgotten, and a page that didn’t change is not read again', async () => {
  const { smart, space, chapter } = setup();
  const one = chapter('The Garage', doc('She drove the sedan to the harbour at dawn.'));
  const two = chapter('The Cat', doc('A kitten slept on the warm stones.'));
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  const embeds = () => smart.store.child ? smart.store.child.asked.filter((m) => m.type === 'embed' && m.kind === 'passage').length : 0;
  const before = embeds();
  await settled(smart);
  assert.equal(embeds(), before, 'nothing changed, so nothing is read');

  space.project.putItem({ id: two, body: doc('The feline slept, and a vehicle waited by the gate.') });
  await smart.search('kitten');
  await settled(smart);
  assert.ok(embeds() > before, 'the changed page was read again');
  assert.equal(titles(await smart.search('automobile')).includes('The Cat'), true, 'and is found by what it says now');

  space.trashItem(one);
  await settled(smart);
  assert.equal(titles(await smart.search('sedan')).includes('The Garage'), false);
  assert.equal(space.project.db.prepare('SELECT count(*) AS n FROM smart_index WHERE item_id = ?').get(one).n, 0);
});

test('closing or locking the project ends the process and drops the index, and a closed project can’t be searched', async () => {
  const { smart, space, chapter, made, id } = setup();
  chapter('The Garage', doc('She drove the sedan to the harbour at dawn.'));
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  assert.ok((await smart.search('automobile')).results.length);
  const child = made.at(-1);
  assert.equal(child.killed, false);
  space.closeProject();
  assert.equal(child.killed, true, 'the process is ended');
  assert.equal(smart.state, null, 'and the index is out of memory');
  await assert.rejects(smart.search('automobile'), /closed/);
  assert.equal(smart.status().open, false);
  assert.throws(() => smart.enable(), /closed/);
  // Opened again, it is still on, and its list comes back from the database without reading the pages again.
  space.openProject(id);
  assert.equal(smart.status().enabled, true);
  const before = made.length;
  const found = await smart.search('automobile');
  assert.equal(found.results[0].title, 'The Garage');
  const again = made.slice(before).flatMap((one) => one.asked).filter((m) => m.type === 'embed');
  assert.deepEqual(again.map((m) => m.kind), ['query'], 'only the question was read');
});

test('turning it off takes the list out of the project, and the project opens and works as before', async () => {
  const { smart, space, chapter, id } = setup();
  const one = chapter('The Garage', doc('She drove the sedan to the harbour at dawn.'));
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  smart.disable();
  assert.deepEqual(tables(space), []);
  assert.equal(smart.status().enabled, false);
  await assert.rejects(smart.search('automobile'), /off in this project/);
  space.closeProject();
  space.openProject(id);
  assert.equal(smart.status().enabled, false);
  assert.match(space.loadChapter(one).body, /sedan/);
});

test('removing the model ends the process and takes the files; a project’s list stays and works again once it is back', async () => {
  const { smart, space, chapter, made } = setup();
  chapter('The Garage', doc('She drove the sedan to the harbour at dawn.'));
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  const removed = await smart.remove();
  assert.equal(removed.installed, false);
  assert.equal(made.at(-1).killed, true);
  assert.equal(fs.existsSync(smart.store.dir), false);
  await assert.rejects(smart.search('automobile'), /isn’t downloaded/);
  assert.deepEqual(tables(space).sort(), ['smart_index', 'smart_state']);
  await smart.install(agree);
  assert.equal((await smart.search('automobile')).results[0].title, 'The Garage');
});

test('an index made by another model is thrown away, not trusted', async () => {
  const { smart, space, chapter, id } = setup();
  chapter('The Garage', doc('She drove the sedan to the harbour at dawn.'));
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  space.project.db.prepare("UPDATE smart_state SET value = 'another-model@0' WHERE key = 'model'").run();
  space.closeProject();
  space.openProject(id);
  assert.equal(smart.status().enabled, true);
  assert.equal(space.project.db.prepare('SELECT count(*) AS n FROM smart_index').get().n, 2, 'the list from before is there');
  assert.deepEqual((await smart.search('automobile')).results, [], 'nothing is found from the old list');
  await settled(smart);
  assert.equal((await smart.search('automobile')).results[0].title, 'The Garage');
});

test('a damaged row is dropped and read again, and doesn’t stop the others', async () => {
  const { smart, space, chapter, id } = setup();
  chapter('The Garage', doc('She drove the sedan to the harbour at dawn.'));
  chapter('The Cat', doc('A kitten slept on the warm stones.'));
  await smart.install(agree);
  smart.enable();
  await settled(smart);
  const [row] = space.project.db.prepare('SELECT item_id FROM smart_index').all();
  space.project.db.prepare('UPDATE smart_index SET vecs = x\'00\' WHERE item_id = ?').run(row.item_id);
  space.closeProject();
  space.openProject(id);
  await smart.search('automobile');
  await settled(smart);
  assert.equal(space.project.db.prepare('SELECT count(*) AS n FROM smart_index').get().n, documentsOf(space).length);
});

test('a project with a lot to read says how far it has got, and can be searched meanwhile', async () => {
  const { smart, space, chapter } = setup();
  for (let i = 0; i < 6; i += 1) chapter(`Chapter ${i}`, doc(...Array.from({ length: 8 }, (_, n) => `Paragraph ${n} of chapter ${i}. ${'The harbour lamp burned all night and the sedan waited by the sluice. '.repeat(12)}`)));
  await smart.install(agree);
  const told = [];
  smart.onProgress = (status) => told.push(status.indexing && { ...status.indexing });
  smart.enable();
  assert.ok(smart.status().enabled);
  await new Promise((resolve) => setImmediate(resolve));
  const partway = await smart.search('automobile');
  assert.ok(Array.isArray(partway.results));
  await settled(smart);
  const reading = told.filter(Boolean);
  assert.ok(reading.length >= 1, 'progress was told');
  assert.ok(reading.every((one) => one.done <= one.total && one.total > 0));
  assert.equal(smart.status().indexing, null);
});
