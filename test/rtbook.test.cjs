'use strict';
// The .rtbook file for RT Press. Every book here is made up. The file is read back the way RT Press reads it: a zip with book.json
// and, if the book has one, a cover.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { strFromU8, unzipSync } = require('fflate');
const { exportRtbook, rtbookFile } = require('../src/main/export/rtbook');
const { LOCKED_WORDS } = require('../src/main/locked-words');
const { Security } = require('../src/main/security');
const { Library } = require('../src/main/storage/library');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { Workspace } = require('../src/main/workspace');
const { plainText } = require('../src/shared/text');

const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-rtbook-'));
  tempDirs.push(dir);
  return dir;
}

const text = (value, ...marks) => ({ type: 'text', text: value, ...(marks.length ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const doc = (...content) => JSON.stringify({ type: 'doc', content });
// A one-pixel PNG is enough to test the wiring.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// A made-up book: two chapters, one in a part, a comment and a chapter in the Trash that must never reach the file.
function book() {
  const space = new Workspace(new Library(path.join(tempDir(), 'library')));
  workspaces.push(space);
  const { outline } = space.createProject('The Tin Lighthouse');
  const bookId = outline.children[0].id;
  const first = outline.children[0].children[0].id;
  space.saveChapter({ id: first, title: 'The Lamp', body: doc(para(text('The lamp was lit at dusk.')), { type: 'blockquote', attrs: { kind: 'document' }, content: [para(text('Dear Tam,'))] }) });
  const part = space.addItem({ kind: 'part', parentId: bookId, title: 'Part One' }).item.id;
  const second = space.addItem({ kind: 'chapter', parentId: part, title: 'The Keeper' }).item.id;
  space.saveChapter({ id: second, title: 'The Keeper', body: doc(para(text('The keeper '), text('counted', { type: 'bold' }), text(' the steps.'))) });
  space.addComment({ chapterId: second, text: 'SECRET NOTE' });
  const gone = space.addItem({ kind: 'chapter', parentId: bookId, title: 'Lost Chapter' }).item.id;
  space.saveChapter({ id: gone, title: 'Lost Chapter', body: doc(para(text('Words in the Trash'))) });
  space.trashItem(gone);
  space.saveDetails({
    id: bookId,
    details: {
      author: 'Ines Marsh',
      subtitle: 'A Coast Story',
      publisher: 'Gull Press',
      edition: 'First edition',
      isbnPrint: '978-0-00-000000-2',
      copyrightYear: '2026',
      copyrightHolder: 'Ines Marsh',
      notice: 'This is a work of fiction.',
      dedication: 'For the keeper.',
      acknowledgements: 'Thanks to the harbour.',
      aboutAuthor: 'Ines walks the coast.',
      alsoBy: 'The Salt Door',
      connect: 'www.example.com',
      seriesName: 'The Coast Books',
      seriesNumber: '2',
      // Kept by the app, and not for RT Press.
      description: 'A lamp and a tin tower.',
      keywords: 'coast, lamp',
      isbnEbook: '978-0-00-000000-9',
    },
  });
  return { space, bookId, first, second, part, gone };
}

function made(space, bookId) {
  const file = path.join(tempDir(), 'out.rtbook');
  exportRtbook(space, { id: bookId, file });
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  return { file, files, json: JSON.parse(strFromU8(files['book.json'])) };
}

const wordsOf = (section) => plainText(section.document);

test('a book written and read back has the same ids, titles and words', () => {
  const { space, bookId, first, second, part } = book();
  const { files, json } = made(space, bookId);
  assert.deepEqual(Object.keys(files), ['book.json'], 'no cover, so nothing else is in the file');
  assert.equal(json.format, 1);
  assert.equal(json.id, bookId);
  assert.equal(json.title, 'The Tin Lighthouse');
  assert.equal(json.language, 'en');
  assert.deepEqual(json.sections.map(({ type, id, title }) => [type, id, title]), [
    ['chapter', first, 'The Lamp'],
    ['part', part, 'Part One'],
    ['chapter', second, 'The Keeper'],
  ]);
  assert.equal(wordsOf(json.sections[0]), 'The lamp was lit at dusk.\nDear Tam,');
  assert.equal(wordsOf(json.sections[2]), 'The keeper counted the steps.');
  // A part has no document, and a chapter's is the editor's own saved text.
  assert.deepEqual(Object.keys(json.sections[1]).sort(), ['id', 'title', 'type']);
  assert.equal(json.sections[2].document.type, 'doc');
  assert.deepEqual(json.sections[2].document.content[0].content[1].marks, [{ type: 'bold' }]);
  // An in-story document keeps its kind for RT Press to read.
  assert.equal(json.sections[0].document.content[1].attrs.kind, 'document');
});

test('comments and the Trash never reach the file', () => {
  const { space, bookId } = book();
  const { files } = made(space, bookId);
  const everything = Object.values(files).map((data) => strFromU8(data)).join('\n');
  assert.ok(!everything.includes('SECRET NOTE'));
  assert.ok(!everything.includes('Words in the Trash') && !everything.includes('Lost Chapter'));
  assert.ok(!everything.includes('"comment"'));
});

test('the ids are the same each time, even after the words change, and a new chapter takes none from the others', () => {
  const { space, bookId, first, second } = book();
  const before = made(space, bookId).json;
  space.saveChapter({ id: first, title: 'The Lamp, Again', body: doc(para(text('A different first line, and more of it.'))) });
  space.saveChapter({ id: second, title: 'The Keeper', body: doc(para(text('Nothing like the first draft.'))) });
  const after = made(space, bookId).json;
  assert.equal(after.id, before.id);
  assert.deepEqual(after.sections.map((section) => section.id), before.sections.map((section) => section.id));
  assert.equal(after.sections[0].title, 'The Lamp, Again');
  assert.equal(wordsOf(after.sections[0]), 'A different first line, and more of it.');
  const added = space.addItem({ kind: 'chapter', parentId: bookId, title: 'The Gale' }).item.id;
  const more = made(space, bookId).json;
  assert.deepEqual(more.sections.slice(0, 3).map((section) => section.id), before.sections.map((section) => section.id));
  assert.equal(more.sections.at(-1).id, added);
  // And after the project is closed and opened again.
  const { id } = space.project;
  space.closeProject();
  space.openProject(id);
  assert.equal(made(space, bookId).json.id, before.id);
});

test('only the details RT Press reads are written, and only those that are set', () => {
  const { space, bookId } = book();
  const { json } = made(space, bookId);
  assert.deepEqual(json.details, {
    subtitle: 'A Coast Story',
    seriesName: 'The Coast Books',
    seriesNumber: '2',
    author: 'Ines Marsh',
    publisher: 'Gull Press',
    edition: 'First edition',
    isbnPrint: '978-0-00-000000-2',
    copyrightYear: '2026',
    copyrightHolder: 'Ines Marsh',
    notice: 'This is a work of fiction.',
    dedication: 'For the keeper.',
    acknowledgements: 'Thanks to the harbour.',
    aboutAuthor: 'Ines walks the coast.',
    alsoBy: 'The Salt Door',
    connect: 'www.example.com',
  });
  for (const outside of ['description', 'keywords', 'isbnEbook']) assert.equal(Object.hasOwn(json.details, outside), false, outside);
  assert.ok(!JSON.stringify(json).includes('A lamp and a tin tower.'));
  // A book with nothing set has an empty list, and the language it was given is the book's.
  const bare = new Workspace(new Library(path.join(tempDir(), 'library')));
  workspaces.push(bare);
  const { outline } = bare.createProject('Bare');
  bare.saveChapter({ id: outline.children[0].children[0].id, title: 'One', body: doc(para(text('Words.'))) });
  bare.saveDetails({ id: outline.children[0].id, details: { language: 'fr', author: '  ' } });
  const read = made(bare, outline.children[0].id).json;
  assert.deepEqual(read.details, { language: 'fr' });
  assert.equal(read.language, 'fr');
});

test('a book with no cover has no cover entry, and one with a cover has the entry and no data in the JSON', () => {
  const { space, bookId } = book();
  const none = made(space, bookId);
  assert.equal(Object.keys(none.files).some((name) => name.startsWith('cover')), false);
  assert.equal(Object.hasOwn(none.json, 'cover'), false);

  space.setCover(bookId, { type: 'image/png', data: PNG, width: 1600, height: 2560 });
  const png = made(space, bookId);
  assert.deepEqual(Object.keys(png.files).sort(), ['book.json', 'cover.png']);
  assert.deepEqual(png.json.cover, { type: 'image/png', file: 'cover.png', width: 1600, height: 2560 });
  assert.equal(Object.hasOwn(png.json.cover, 'data'), false);
  assert.deepEqual(Buffer.from(png.files['cover.png']), PNG, 'the bytes are the picture, as they were');
  assert.ok(!strFromU8(png.files['book.json']).includes(PNG.toString('base64')));

  space.setCover(bookId, { type: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), width: 1000, height: 1600 });
  const jpeg = made(space, bookId);
  assert.deepEqual(Object.keys(jpeg.files).sort(), ['book.json', 'cover.jpg']);
  assert.deepEqual(jpeg.json.cover, { type: 'image/jpeg', file: 'cover.jpg', width: 1000, height: 1600 });
});

test('a project with a password is refused, with the App Link words, and nothing is written', async () => {
  const { space, bookId } = book();
  const security = new Security({ workspace: space, trusted: new TrustedComputer(space.library.root, { available: () => false, seal: () => Buffer.alloc(0), open: () => '' }) });
  security.makeRecovery();
  await security.setPassword({ password: 'a long enough password' });
  assert.equal(space.locked, true);
  const folder = tempDir();
  const file = path.join(folder, 'out.rtbook');
  assert.throws(() => exportRtbook(space, { id: bookId, file }), (error) => error.message === LOCKED_WORDS);
  assert.throws(() => rtbookFile(space, bookId), /A locked project is never sent to another app/);
  assert.deepEqual(fs.readdirSync(folder), []);
  assert.match(LOCKED_WORDS, /Take the password off first/);
});

test('the lock words are the ones App Link uses', () => {
  const linking = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'linking.js'), 'utf8');
  assert.match(linking, /require\('\.\/locked-words'\)/);
  assert.equal(linking.includes('A locked project is never sent'), false, 'said once, in one place');
});

test('a book that can’t be sent writes nothing: no chapters, a chapter given for a book, or nothing at all', () => {
  const { space, bookId, first } = book();
  const empty = space.addItem({ kind: 'book', parentId: space.outline().id, title: 'Empty Shelf' }).item.id;
  for (const chapter of space.outline().children.find((one) => one.id === empty).children) space.trashItem(chapter.id);
  const folder = tempDir();
  const file = path.join(folder, 'out.rtbook');
  assert.throws(() => exportRtbook(space, { id: empty, file }), /no chapters yet/);
  assert.throws(() => exportRtbook(space, { id: first, file }), /Choose a book/);
  assert.throws(() => exportRtbook(space, { id: 'not-here', file }), /Choose a book/);
  assert.throws(() => exportRtbook(space, { id: undefined, file }), /Choose a book/);
  assert.deepEqual(fs.readdirSync(folder), []);
  assert.ok(bookId);
});

test('the citations are worked out as in the other exports, and the list of sources has a fixed id', () => {
  const { space, bookId, first } = book();
  space.citations.bringInFile('coast.bib', '@book{vale2021, author = {Vale, Marit}, title = {The Long Frost}, publisher = {Gull Press}, address = {Port Anselm}, year = {2021}}');
  const [source] = space.citations.overview().sources;
  const { runs } = space.citations.text({ id: source.id, chapterId: first, locator: '' });
  const cited = runs.map((run) => text(run.text, { type: 'citation', attrs: { id: source.id, locator: '', narrative: false } }));
  space.saveChapter({ id: first, title: 'The Lamp', body: doc(para(text('It was said '), ...cited, text('.'))) });
  const one = made(space, bookId).json;
  const two = made(space, bookId).json;
  assert.ok(!JSON.stringify(one).includes('"citation"'), 'the mark is gone and the words are written out');
  assert.match(wordsOf(one.sections[0]), /It was said \(Vale, 2021\)\./);
  const list = one.sections.at(-1);
  assert.deepEqual([list.type, list.id, list.title], ['chapter', 'references', 'References']);
  assert.match(wordsOf(list), /Vale, M\. \(2021\)\. The Long Frost\. Gull Press\./);
  assert.equal(Object.hasOwn(list, 'references'), false);
  assert.deepEqual(two.sections.map((section) => section.id), one.sections.map((section) => section.id));
});

test('the menu, the command and the channel are there, and the file says what it is', () => {
  const root = path.join(__dirname, '..', 'src');
  const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
  assert.match(read('main', 'menu.js'), /label: 'Export for RT Press…'[^\n]*send\('export-rtbook'\)/);
  assert.match(read('main', 'ipc.js'), /handle\('export:rtbook', busy\(\(input\) => runRtbook/);
  assert.match(read('main', 'preload.js'), /exportRtbook: \(input\) => call\('export:rtbook', input\)/);
  assert.match(read('renderer', 'app.js'), /command === 'export-rtbook'\) room\?\.showRtbookExport\(\)/);
  assert.match(require('../src/main/help').HELP_TOPICS.flatMap((guide) => guide.body).join(' '), /Export for RT Press/);
  // It's a zip, so the first bytes are the zip's.
  const { space, bookId } = book();
  assert.equal(rtbookFile(space, bookId).data.subarray(0, 2).toString(), 'PK');
});
