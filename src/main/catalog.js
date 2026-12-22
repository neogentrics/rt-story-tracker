'use strict';
// The Book catalog, across the library. The open project is read and written through its own handle, so a project with a
// password is in it only while the author has it open. Any other is opened for the moment it takes. A locked one that isn't open
// is named as the lock screen names it, and nothing in it is read.
const { readingOrder } = require('../shared/reading-order');
const { cleanSent, todoNote, cleanTodos, parseCatalog, parseDone, parseSent, parseTodos, storedEntry } = require('../shared/catalog');
const { cleanDetails, parseDetails } = require('../shared/details');

// The to-dos written into a chapter's notes, oldest first: the notes that begin with "To-do". A note in the Trash isn't one.
function notesOf(project, chapterId) {
  return project
    .listChildren(chapterId)
    .filter((item) => item.kind === 'comment' && !project.isHidden(item.id))
    .map((item) => ({ id: item.id, text: todoNote(item.title) }))
    .filter((note) => note.text);
}

// The chapters of a book in the order they are read, parts or not. Each says whether the author marked it done.
function chaptersOf(project, bookNode) {
  const chapters = [];
  const walk = (node) => {
    for (const child of node.children) {
      if (child.kind === 'chapter') chapters.push({ id: child.id, title: child.title, words: child.words, done: parseDone(project.getItem(child.id).catalog), notes: notesOf(project, child.id) });
      else if (child.kind === 'part') walk(child);
    }
  };
  walk(bookNode);
  return chapters;
}

function booksOf(project) {
  const books = [];
  const walk = (node, shelf) => {
    if (node.kind === 'book') {
      const item = project.getItem(node.id);
      const { seriesName = '', seriesNumber = '' } = parseDetails(item.details);
      books.push({
        id: node.id,
        title: node.title,
        words: node.words,
        shelf,
        seriesName,
        seriesNumber,
        ...parseCatalog(item.catalog),
        todos: parseTodos(item.catalog),
        sent: parseSent(item.catalog),
        chapters: chaptersOf(project, node),
      });
      return;
    }
    for (const child of node.children) walk(child, node.kind === 'series' ? node.title : shelf);
  };
  const root = project.outline();
  if (root) walk(root, '');
  return books;
}

// What a project says about itself: its own to-dos, which belong to no one book.
const projectTodos = (project) => parseTodos(project.getItem(project.id)?.catalog ?? '');

function describe(project) {
  return { books: booksOf(project), todos: projectTodos(project) };
}

function listCatalog(workspace) {
  const { library } = workspace;
  // The sample and the Tutorial's practice book aren't the author's books.
  const projects = workspace.listProjects().filter((project) => !project.practice && !library.isSample(project.id));
  return projects.map(({ id, title, state }) => {
    if (workspace.project?.id === id) {
      const shownAs = workspace.locked ? library.describe(id).title : workspace.project.title();
      return { id, title: shownAs, state: 'ready', ...describe(workspace.project) };
    }
    if (state !== 'ready') return { id, title, state, books: [], todos: [] };
    let project = null;
    try {
      project = library.openProject(id);
      return { id, title, state, ...describe(project) };
    } catch {
      return { id, title, state: 'damaged', books: [], todos: [] };
    } finally {
      project?.close();
    }
  });
}

function liveItem(project, id, kinds) {
  const item = project.getItem(String(id));
  if (!item || !kinds.includes(item.kind) || project.isHidden(item.id)) throw new Error('That isn’t here any more.');
  return item;
}

// What is already kept on an item, so that saving one part never loses another.
const kept = (item) => ({ ...parseCatalog(item.catalog), todos: parseTodos(item.catalog), done: parseDone(item.catalog), sent: parseSent(item.catalog) });

function writeEntry(project, { bookId, status, editions, seriesName, seriesNumber }) {
  const item = project.getItem(String(bookId));
  if (!item || item.kind !== 'book' || project.isHidden(item.id)) throw new Error('That book isn’t here any more.');
  const change = { id: item.id, catalog: storedEntry({ ...kept(item), status, editions }) };
  // The series is two of the book's details. The others are left exactly as they are, and so is all of it if neither changed.
  const before = parseDetails(item.details);
  const after = cleanDetails({ ...before, seriesName, seriesNumber });
  if (JSON.stringify(after) !== JSON.stringify(cleanDetails(before))) change.details = JSON.stringify(after);
  project.putItem(change);
}

// The to-dos of a book, or of the project when no book is named. Only the to-dos change.
function writeTodos(project, { bookId, todos }) {
  const item = bookId ? liveItem(project, bookId, ['book']) : liveItem(project, project.id, ['project']);
  project.putItem({ id: item.id, catalog: storedEntry({ ...kept(item), todos: cleanTodos(todos) }) });
}

// A book was sent somewhere. Only what happened is kept: where, which day, and how it got there.
function writeSent(project, { bookId, to, day, how, opened }) {
  const item = liveItem(project, bookId, ['book']);
  const before = parseSent(item.catalog);
  const next = cleanSent([...before, { to, day, how, opened }]);
  project.putItem({ id: item.id, catalog: storedEntry({ ...kept(item), sent: next }) });
}

// A chapter is done or it isn't. Only that mark changes, and the chapter's words never do.
function writeDone(project, { chapterId, done }) {
  const item = liveItem(project, chapterId, ['chapter']);
  project.putItem({ id: item.id, catalog: storedEntry({ ...kept(item), done: done === true }) });
}

// Runs one write on the project the window named. Only an ID the library itself listed is opened, so the window can't name a folder.
function withProject(workspace, input, write) {
  const { library } = workspace;
  const id = String(input?.projectId ?? '');
  if (workspace.project?.id === id) return write(workspace.project, input);
  const listed = library.listProjects().find((project) => project.id === id);
  if (!listed) throw new Error('That project isn’t in your library any more.');
  if (listed.state === 'locked') throw new Error('That project is locked. Open it first.');
  const project = library.openProject(id);
  try {
    return write(project, input);
  } finally {
    project.close();
  }
}

const saveCatalogEntry = (workspace, input) => withProject(workspace, input, writeEntry);
const saveTodos = (workspace, input) => withProject(workspace, input, writeTodos);
const setChapterDone = (workspace, input) => withProject(workspace, input, writeDone);

// The open project's books in publication order and in story order. The timeline is one project's, so it is the open one.
function readingOrderOf(workspace) {
  const project = workspace.project;
  if (!project) throw new Error('Open a project first. Reading order is worked out from one project’s books and its timeline.');
  const { books } = describe(project);
  let timeline = null;
  try {
    timeline = workspace.records.timeline();
  } catch {
    timeline = null;
  }
  return { projectId: project.id, ...readingOrder({ books, timeline }), books: books.length };
}

// Called by the app itself after a send, never from the window, so what it says is the app's own.
const recordSent = (workspace, input) => withProject(workspace, input, writeSent);

module.exports = { listCatalog, readingOrderOf, recordSent, saveCatalogEntry, saveTodos, setChapterDone };
