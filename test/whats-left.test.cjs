'use strict';
// What's left: a chapter's done mark and the to-dos of a book or a project. Every book here is made up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { listCatalog, saveCatalogEntry, saveTodos, setChapterDone } = require('../src/main/catalog');
const { migrate } = require('../src/main/storage/database');
const { Library } = require('../src/main/storage/library');
const { STEPS } = require('../src/main/storage/schema');
const { Workspace } = require('../src/main/workspace');
const { MAX_TODOS, cleanTodos, parseDone, parseTodos, storedEntry, todoNote, whatsLeft } = require('../src/shared/catalog');

const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-left-'));
  tempDirs.push(dir);
  const space = new Workspace(new Library(path.join(dir, 'library')));
  workspaces.push(space);
  return space;
}

function start(space, title) {
  const { id, outline } = space.createProject(title);
  const book = outline.children[0];
  return { id, bookId: book.id, chapterId: book.children[0].id };
}

const listed = (space, id) => listCatalog(space).find((project) => project.id === id);
const todo = (id, text, more = {}) => ({ id, text, done: false, day: '2026-12-22', ...more });

test('a to-do keeps its words trimmed and on one line, and one with no words or no id is dropped', () => {
  const clean = cleanTodos([
    todo('a1', '  Fix   the\nlighthouse   keeper  '),
    todo('a2', '   '),
    { text: 'No id' },
    { id: 'has space', text: 'Bad id' },
    todo('a3', 'Done one', { done: true }),
    todo('a4', 'Odd day', { day: '2026-02-30' }),
    todo('a1', 'The same id twice'),
    null,
    'text',
  ]);
  assert.deepEqual(clean, [
    { id: 'a1', text: 'Fix the lighthouse keeper', done: false, day: '2026-12-22' },
    { id: 'a3', text: 'Done one', done: true, day: '2026-12-22' },
    { id: 'a4', text: 'Odd day', done: false, day: '' },
  ]);
  assert.deepEqual(cleanTodos('nothing'), []);
  assert.equal(cleanTodos([todo('long', 'x'.repeat(900))])[0].text.length, 500);
});

test('a list holds no more than the limit', () => {
  const many = Array.from({ length: MAX_TODOS + 20 }, (_, index) => todo(`t${index}`, `Task ${index}`));
  assert.equal(cleanTodos(many).length, MAX_TODOS);
});

test('what is kept is only what is there, and spoiled text gives nothing', () => {
  assert.equal(storedEntry({}), '');
  assert.equal(storedEntry({ status: 'nonsense', editions: [], todos: [], done: false }), '');
  assert.deepEqual(JSON.parse(storedEntry({ status: 'drafting', todos: [todo('a', 'One')], done: true })), { status: 'drafting', todos: [todo('a', 'One')], done: true });
  assert.deepEqual(parseTodos('{broken'), []);
  assert.deepEqual(parseTodos(''), []);
  assert.equal(parseDone('{broken'), false);
  assert.equal(parseDone(JSON.stringify({ done: 'yes' })), false);
  assert.equal(parseDone(JSON.stringify({ done: true })), true);
});

test('what is left of a book is worked out from its chapters and to-dos', () => {
  const chapters = [
    { id: 'c1', title: 'The Keeper', words: 1200, done: true },
    { id: 'c2', title: 'The Storm', words: 900, done: false },
    { id: 'c3', title: 'The Light', words: 0, done: false },
  ];
  assert.deepEqual(whatsLeft({ words: 2100, chapters, todos: [todo('a', 'One'), todo('b', 'Two', { done: true })] }), {
    chapters: 3, done: 1, left: 2, words: 2100, next: 'The Storm', openTodos: 1, todos: 2, noted: 0, complete: false,
  });
  const all = chapters.map((chapter) => ({ ...chapter, done: true }));
  assert.equal(whatsLeft({ words: 2100, chapters: all, todos: [] }).complete, true);
  assert.equal(whatsLeft({ words: 0, chapters: [], todos: [] }).complete, false);
  assert.equal(whatsLeft({}).next, '');
});

test('a book lists its chapters in reading order, parts or not, and a new chapter isn’t done', () => {
  const space = workspace();
  const { id, bookId, chapterId } = start(space, 'The Tin Lighthouse');
  const part = space.addItem({ kind: 'part', parentId: bookId, title: 'Part Two' }).item.id;
  const inPart = space.addItem({ kind: 'chapter', parentId: part, title: 'The Storm' }).item.id;
  const last = space.addItem({ kind: 'chapter', parentId: bookId, title: 'The Light' }).item.id;
  const [book] = listed(space, id).books;
  assert.deepEqual(book.chapters.map((chapter) => chapter.id), [chapterId, inPart, last]);
  assert.deepEqual(book.chapters.map((chapter) => chapter.done), [false, false, false]);
  assert.deepEqual(book.todos, []);
});

test('a chapter is marked done and not done, it stays so after closing, and its words never change', () => {
  const space = workspace();
  const { id, bookId, chapterId } = start(space, 'The Tin Lighthouse');
  space.saveChapter({ id: chapterId, title: 'The Keeper', body: '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"The keeper lit the lamp."}]}]}' });
  const before = space.project.getItem(chapterId);
  setChapterDone(space, { projectId: id, chapterId, done: true });
  assert.equal(space.project.getItem(chapterId).words, before.words);
  assert.equal(space.project.getItem(chapterId).body, before.body);
  space.closeProject();
  space.openProject(id);
  assert.equal(listed(space, id).books[0].chapters[0].done, true);
  setChapterDone(space, { projectId: id, chapterId, done: false });
  assert.equal(listed(space, id).books[0].chapters[0].done, false);
  assert.equal(space.project.getItem(chapterId).catalog, '');
  assert.equal(space.project.getItem(bookId).catalog, '');
});

test('marking a chapter changes only the catalog column, which is the one that syncs as a change', () => {
  const space = workspace();
  const { id, chapterId } = start(space, 'The Tin Lighthouse');
  setChapterDone(space, { projectId: id, chapterId, done: true });
  const last = space.project.changesSince(0).at(-1);
  assert.equal(last.itemId ?? last.id, chapterId);
  assert.deepEqual(last.fields, ['catalog']);
});

test('only a chapter that is here can be marked', () => {
  const space = workspace();
  const { id, bookId, chapterId } = start(space, 'The Tin Lighthouse');
  assert.throws(() => setChapterDone(space, { projectId: id, chapterId: bookId, done: true }), /isn’t here any more/);
  assert.throws(() => setChapterDone(space, { projectId: id, chapterId: 'nothing', done: true }), /isn’t here any more/);
  assert.throws(() => setChapterDone(space, { projectId: '../elsewhere', chapterId, done: true }), /isn’t in your library/);
  space.trashItem(chapterId);
  assert.throws(() => setChapterDone(space, { projectId: id, chapterId, done: true }), /isn’t here any more/);
});

test('to-dos are kept on a book and on the project, each its own, and are still there after closing', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  saveTodos(space, { projectId: id, bookId, todos: [todo('b1', 'Check the tide times')] });
  saveTodos(space, { projectId: id, todos: [todo('p1', 'Find a cover artist'), todo('p2', 'Send the proof', { done: true })] });
  space.closeProject();
  space.openProject(id);
  const project = listed(space, id);
  assert.deepEqual(project.books[0].todos.map((one) => one.text), ['Check the tide times']);
  assert.deepEqual(project.todos.map((one) => [one.text, one.done]), [['Find a cover artist', false], ['Send the proof', true]]);
});

test('saving the catalog keeps the to-dos, and saving to-dos keeps the status and editions', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  const edition = { format: 'Paperback', name: 'First edition', date: '2026-03-04', links: [] };
  saveTodos(space, { projectId: id, bookId, todos: [todo('b1', 'Check the tide times')] });
  saveCatalogEntry(space, { projectId: id, bookId, status: 'revising', editions: [edition] });
  let [book] = listed(space, id).books;
  assert.equal(book.status, 'revising');
  assert.deepEqual(book.todos.map((one) => one.id), ['b1']);
  saveTodos(space, { projectId: id, bookId, todos: [] });
  [book] = listed(space, id).books;
  assert.equal(book.status, 'revising');
  assert.deepEqual(book.editions, [edition]);
  assert.deepEqual(book.todos, []);
});

test('a book keeps its to-dos when Book Details are saved, and a copy of it starts with none', () => {
  const space = workspace();
  const { id, bookId } = start(space, 'The Tin Lighthouse');
  saveTodos(space, { projectId: id, bookId, todos: [todo('b1', 'Check the tide times')] });
  space.saveDetails({ id: bookId, details: { subtitle: 'A Coast Story' } });
  assert.equal(listed(space, id).books[0].todos.length, 1);
  space.duplicate(bookId);
  const copies = listed(space, id).books.filter((book) => book.id !== bookId);
  assert.equal(copies.length, 1);
  assert.deepEqual(copies[0].todos, []);
});

test('to-dos are saved in a project that is closed, and only on a book or the project itself', () => {
  const space = workspace();
  const first = start(space, 'The Tin Lighthouse');
  const second = start(space, 'The Salt Door');
  saveTodos(space, { projectId: first.id, todos: [todo('p1', 'Plan the series')] });
  assert.equal(space.project.id, second.id);
  assert.deepEqual(listed(space, first.id).todos.map((one) => one.text), ['Plan the series']);
  assert.throws(() => saveTodos(space, { projectId: first.id, bookId: first.chapterId, todos: [] }), /isn’t here any more/);
  assert.throws(() => saveTodos(space, { projectId: first.id, bookId: 'nothing', todos: [] }), /isn’t here any more/);
  assert.throws(() => saveTodos(space, { projectId: 'nowhere', todos: [] }), /isn’t in your library/);
});

test('step 15 is there, and 4.0.0 won’t open a project once it has run', () => {
  const space = workspace();
  start(space, 'The Tin Lighthouse');
  assert.ok(STEPS.at(-1).version >= 15);
  const as400 = STEPS.filter((step) => step.version <= 14);
  assert.throws(() => migrate(space.project.db, space.project.file, { steps: as400 }), /saved by a newer version/);
});

test('a note that begins with To-do is a to-do in the text, and no other note is', () => {
  assert.equal(todoNote('To-do: check the tide times'), 'check the tide times');
  assert.equal(todoNote('  TODO - the keeper’s name    again '), 'the keeper’s name again');
  assert.equal(todoNote('to do the lamp'), 'the lamp');
  assert.equal(todoNote('Todo'), 'To-do');
  for (const other of ['Today I will fix this', 'Todos for later', 'Remember to do this', 'to dolphins', '', undefined, 42]) assert.equal(todoNote(other), '');
});

test('the to-dos in a chapter’s notes are listed with the chapter, count as open, and go when the note does', () => {
  const space = workspace();
  const { id, bookId, chapterId } = start(space, 'The Tin Lighthouse');
  space.addComment({ chapterId, text: 'To-do: check the tide times' });
  space.addComment({ chapterId, text: 'A plain note about the lamp' });
  const gone = space.addComment({ chapterId, text: 'TODO the second ending' });
  let [book] = listed(space, id).books;
  assert.deepEqual(book.chapters[0].notes.map((note) => note.text), ['check the tide times', 'the second ending']);
  assert.deepEqual(whatsLeft(book).noted, 2);
  assert.equal(whatsLeft(book).openTodos, 2);
  saveTodos(space, { projectId: id, bookId, todos: [todo('b1', 'Check the proof')] });
  [book] = listed(space, id).books;
  assert.equal(whatsLeft(book).openTodos, 3);
  space.removeComment(gone.id ?? gone);
  [book] = listed(space, id).books;
  assert.deepEqual(book.chapters[0].notes.map((note) => note.text), ['check the tide times']);
});
