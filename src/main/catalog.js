'use strict';
// The Book catalog, across the library. The open project is read and written through its own handle, so a project with a
// password is in it only while the author has it open. Any other is opened for the moment it takes. A locked one that isn't open
// is named as the lock screen names it, and nothing in it is read.
const { parseCatalog, storedCatalog } = require('../shared/catalog');
const { cleanDetails, parseDetails } = require('../shared/details');

function booksOf(project) {
  const books = [];
  const walk = (node, shelf) => {
    if (node.kind === 'book') {
      const item = project.getItem(node.id);
      const { seriesName = '', seriesNumber = '' } = parseDetails(item.details);
      books.push({ id: node.id, title: node.title, words: node.words, shelf, seriesName, seriesNumber, ...parseCatalog(item.catalog) });
      return;
    }
    for (const child of node.children) walk(child, node.kind === 'series' ? node.title : shelf);
  };
  const root = project.outline();
  if (root) walk(root, '');
  return books;
}

function listCatalog(workspace) {
  const { library } = workspace;
  // The sample and the Tutorial's practice book aren't the author's books.
  const projects = workspace.listProjects().filter((project) => !project.practice && !library.isSample(project.id));
  return projects.map(({ id, title, state }) => {
    if (workspace.project?.id === id) {
      const shownAs = workspace.locked ? library.describe(id).title : workspace.project.title();
      return { id, title: shownAs, state: 'ready', books: booksOf(workspace.project) };
    }
    if (state !== 'ready') return { id, title, state, books: [] };
    let project = null;
    try {
      project = library.openProject(id);
      return { id, title, state, books: booksOf(project) };
    } catch {
      return { id, title, state: 'damaged', books: [] };
    } finally {
      project?.close();
    }
  });
}

function writeEntry(project, { bookId, status, editions, seriesName, seriesNumber }) {
  const item = project.getItem(String(bookId));
  if (!item || item.kind !== 'book' || project.isHidden(item.id)) throw new Error('That book isn’t here any more.');
  const change = { id: item.id, catalog: storedCatalog({ status, editions }) };
  // The series is two of the book's details. The others are left exactly as they are, and so is all of it if neither changed.
  const before = parseDetails(item.details);
  const after = cleanDetails({ ...before, seriesName, seriesNumber });
  if (JSON.stringify(after) !== JSON.stringify(cleanDetails(before))) change.details = JSON.stringify(after);
  project.putItem(change);
}

function saveCatalogEntry(workspace, input) {
  const { library } = workspace;
  const id = String(input?.projectId ?? '');
  if (workspace.project?.id === id) return writeEntry(workspace.project, input);
  // Only an ID the library itself listed is opened, so the window can't name a folder.
  const listed = library.listProjects().find((project) => project.id === id);
  if (!listed) throw new Error('That project isn’t in your library any more.');
  if (listed.state === 'locked') throw new Error('That project is locked. Open it first.');
  const project = library.openProject(id);
  try {
    return writeEntry(project, input);
  } finally {
    project.close();
  }
}

module.exports = { listCatalog, saveCatalogEntry };
