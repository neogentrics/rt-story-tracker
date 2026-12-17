'use strict';
// The Book catalog. Every book here is made up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { listCatalog, saveCatalogEntry } = require('../src/main/catalog');
const { Security } = require('../src/main/security');
const { migrate } = require('../src/main/storage/database');
const { Library } = require('../src/main/storage/library');
const { STEPS } = require('../src/main/storage/schema');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { Workspace } = require('../src/main/workspace');
const { cleanCatalog, groupBooks, parseCatalog, statusLabel, storedCatalog } = require('../src/shared/catalog');

const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-catalog-'));
  tempDirs.push(dir);
  const space = new Workspace(new Library(path.join(dir, 'library')));
  workspaces.push(space);
  return space;
}

function start(space, title) {
  const { id, outline } = space.createProject(title);
  return { id, bookId: outline.children[0].id };
}

const paperback = { format: 'Paperback', name: 'First edition', date: '2026-03-04', links: ['https://example.com/tin-lighthouse'] };
const listed = (space, id) => listCatalog(space).find((project) => project.id === id);

test('only the known statuses are kept, finished among them', () => {
  for (const status of ['planning', 'drafting', 'revising', 'finished', 'on-hold']) assert.equal(cleanCatalog({ status }).status, status);
  for (const status of ['done', '', null, 4, {}]) assert.equal(cleanCatalog({ status }).status, '');
  assert.equal(statusLabel('finished'), 'Finished');
  assert.equal(statusLabel(''), 'No status');
});

test('an edition keeps what was typed, trimmed, and one with nothing in it is dropped', () => {
  const clean = cleanCatalog({
    editions: [
      { format: '  Paperback ', name: ' First edition ', date: '2026-03-04', links: [' https://example.com/a ', '', 7] },
      { format: '  ', name: '', date: '', links: [] },
      { format: 'Serial on a blog', date: '2026-02-30', extra: 'no' },
      null,
    ],
  });
  assert.deepEqual(clean.editions, [
    { format: 'Paperback', name: 'First edition', date: '2026-03-04', links: ['https://example.com/a'] },
    { format: 'Serial on a blog', name: '', date: '', links: [] },
  ]);
});

test('nothing in the catalog is stored as nothing, and what can’t be read is empty', () => {
  assert.equal(storedCatalog({ status: '', editions: [{}] }), '');
  assert.deepEqual(parseCatalog(''), { status: '', editions: [] });
  assert.deepEqual(parseCatalog('{broken'), { status: '', editions: [] });
  assert.deepEqual(parseCatalog(undefined), { status: '', editions: [] });
});

test('books are grouped by series in number order, with books in no series last', () => {
  const book = (title, more) => ({ id: title, title, status: '', seriesName: '', seriesNumber: '', shelf: '', ...more });
  const groups = groupBooks([
    { id: 'p1', title: 'One', books: [book('Tenth', { seriesName: 'The Coast Books', seriesNumber: '10' }), book('Alone', {}), book('Unnumbered', { seriesName: 'the coast books' })] },
    { id: 'p2', title: 'Two', books: [book('Second', { seriesName: 'The Coast Books', seriesNumber: '2', status: 'finished' }), book('Shelved', { shelf: 'Lantern Tales' })] },
    { id: 'p3', title: 'Locked', state: 'locked' },
  ]);
  assert.deepEqual(groups.map((group) => [group.name, group.books.map((one) => one.title)]), [
    ['Lantern Tales', ['Shelved']],
    ['The Coast Books', ['Second', 'Tenth', 'Unnumbered']],
    ['', ['Alone']],
  ]);
  assert.equal(groups[1].books[0].projectId, 'p2');
  assert.equal(groups[1].books[0].project, 'Two');
});

test('the status filter leaves only books with that status', () => {
  const projects = [{ id: 'p', title: 'P', books: [{ title: 'A', status: 'finished' }, { title: 'B', status: '' }] }];
  assert.deepEqual(groupBooks(projects, 'finished').flatMap((group) => group.books.map((one) => one.title)), ['A']);
  assert.deepEqual(groupBooks(projects, '').flatMap((group) => group.books.map((one) => one.title)), ['B']);
  assert.deepEqual(groupBooks(projects, 'revising'), []);
});

test('the catalog lists the books of the open project and of closed ones', () => {
  const space = workspace();
  const first = start(space, 'The Tin Lighthouse');
  const second = start(space, 'The Salt Door');
  assert.equal(space.project.id, second.id);
  assert.deepEqual(listed(space, first.id).books.map((book) => book.title), ['The Tin Lighthouse']);
  assert.deepEqual(listed(space, second.id).books.map((book) => book.title), ['The Salt Door']);
  space.closeProject();
  assert.equal(listCatalog(space).flatMap((project) => project.books).length, 2);
  assert.equal(space.project, null);
});

test('the sample and the practice book are not in it', () => {
  const space = workspace();
  space.createSample();
  space.createPractice();
  assert.deepEqual(listCatalog(space), []);
});

test('a book in a series folder carries its name, and one in the Trash is left out', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  const series = space.addItem({ kind: 'series', parentId: id, title: 'Lantern Tales' }).item.id;
  const inside = space.addItem({ kind: 'book', parentId: series, title: 'The Bell Buoy' }).item.id;
  assert.equal(listed(space, id).books.find((book) => book.id === inside).shelf, 'Lantern Tales');
  space.trashItem(bookId);
  assert.deepEqual(listed(space, id).books.map((book) => book.title), ['The Bell Buoy']);
});

test('an entry is saved on a book in the open project, and is still there after closing', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  saveCatalogEntry(space, { projectId: id, bookId, status: 'finished', editions: [paperback], seriesName: 'The Coast Books', seriesNumber: '2' });
  space.closeProject();
  space.openProject(id);
  const [book] = listed(space, id).books;
  assert.equal(book.status, 'finished');
  assert.deepEqual(book.editions, [paperback]);
  assert.deepEqual([book.seriesName, book.seriesNumber], ['The Coast Books', '2']);
});

test('an entry is saved on a book in a project that is closed, without opening it in the window', () => {
  const space = workspace();
  const first = start(space, 'The Tin Lighthouse');
  const second = start(space, 'The Salt Door');
  saveCatalogEntry(space, { projectId: first.id, bookId: first.bookId, status: 'revising', editions: [] });
  assert.equal(space.project.id, second.id);
  assert.equal(listed(space, first.id).books[0].status, 'revising');
});

test('the series is the one in Book Details, and the other details are not touched', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  space.saveDetails({ id: bookId, details: { subtitle: 'A Coast Story', author: 'Ines Marsh', seriesName: 'Old Name', seriesNumber: '1' } });
  saveCatalogEntry(space, { projectId: id, bookId, status: '', editions: [], seriesName: 'The Coast Books', seriesNumber: '' });
  const { details } = space.getDetails(bookId);
  assert.equal(details.seriesName, 'The Coast Books');
  assert.equal(details.seriesNumber, undefined);
  assert.equal(details.subtitle, 'A Coast Story');
  assert.equal(details.author, 'Ines Marsh');
});

test('a status change alone doesn’t rewrite the book’s details', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  saveCatalogEntry(space, { projectId: id, bookId, status: 'drafting', editions: [], seriesName: '', seriesNumber: '' });
  const last = space.project.changesSince(0).at(-1);
  assert.deepEqual(last.fields, ['catalog']);
  assert.equal(space.project.getItem(bookId).details, '');
});

test('saving Book Details leaves the catalog as it was', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  saveCatalogEntry(space, { projectId: id, bookId, status: 'finished', editions: [paperback] });
  space.saveDetails({ id: bookId, details: { subtitle: 'A Coast Story' } });
  assert.equal(listed(space, id).books[0].status, 'finished');
  assert.deepEqual(listed(space, id).books[0].editions, [paperback]);
});

test('a copy of a book doesn’t claim to be finished or published', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  saveCatalogEntry(space, { projectId: id, bookId, status: 'finished', editions: [paperback] });
  space.duplicate(bookId);
  const books = listed(space, id).books;
  assert.equal(books.length, 2);
  assert.deepEqual(books.filter((book) => book.id !== bookId).map((book) => [book.status, book.editions]), [['', []]]);
});

test('only a book that is here can have an entry', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  const chapter = space.outline().children[0].children[0].id;
  const save = (more) => saveCatalogEntry(space, { projectId: id, bookId, status: 'finished', editions: [], ...more });
  assert.throws(() => save({ bookId: chapter }), /isn’t here any more/);
  assert.throws(() => save({ bookId: 'nothing' }), /isn’t here any more/);
  assert.throws(() => save({ projectId: '../elsewhere' }), /isn’t in your library/);
  space.trashItem(bookId);
  assert.throws(() => save({}), /isn’t here any more/);
});

test('a project with a password shows its books only while it is open', async () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  const security = new Security({ workspace: space, trusted: new TrustedComputer(space.library.root, { available: () => false, seal: () => Buffer.alloc(0), open: () => '' }) });
  security.makeRecovery();
  await security.setPassword({ password: 'a long enough password' });
  assert.equal(space.locked, true);
  assert.deepEqual(listed(space, id).books.map((book) => book.title), ['The Tin Lighthouse']);
  saveCatalogEntry(space, { projectId: id, bookId, status: 'finished', editions: [] });
  space.closeProject();
  const shut = listed(space, id);
  assert.equal(shut.state, 'locked');
  assert.deepEqual(shut.books, []);
  assert.doesNotMatch(JSON.stringify(listCatalog(space)), /finished/);
  assert.throws(() => saveCatalogEntry(space, { projectId: id, bookId, status: '', editions: [] }), /locked/);
});

test('step 14 is there, 3.16 won’t open a project once it has run, and a copy from before is kept first', () => {
  const space = workspace();
  const { id } = start(space, 'The Tin Lighthouse');
  assert.ok(STEPS.at(-1).version >= 14);
  const as316 = STEPS.filter((step) => step.version <= 13);
  assert.throws(() => migrate(space.project.db, space.project.file, { steps: as316 }), /saved by a newer version/);
  space.project.db.exec('ALTER TABLE items DROP COLUMN catalog');
  space.project.db.exec('PRAGMA user_version = 13');
  space.closeProject();
  space.openProject(id);
  assert.equal(space.project.db.pragma('user_version', { simple: true }), STEPS.at(-1).version);
  assert.deepEqual(listed(space, id).books[0].editions, []);
  assert.ok(fs.readdirSync(path.join(space.library.projectDir(id), 'backups')).some((name) => name.startsWith('before-step-14-')));
});
