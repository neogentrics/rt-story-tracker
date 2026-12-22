'use strict';
// The Book catalog: where each book stands as writing, and how it has been published. The window builds its form from these
// lists, and the main process cleans what comes back with them. A book's series isn't here: it's in its Book Details.

// In the order a book usually goes through them. 'finished' is the one Send to RT Press will look for, so its id doesn't change.
const STATUSES = [
  { id: 'planning', label: 'Planning' },
  { id: 'drafting', label: 'Drafting' },
  { id: 'revising', label: 'Revising' },
  { id: 'finished', label: 'Finished' },
  { id: 'on-hold', label: 'On hold' },
];
const NO_STATUS = 'No status';
const STATUS_IDS = new Set(STATUSES.map((status) => status.id));

// Offered as the author types. Any other words can be typed instead.
const FORMATS = ['E-book', 'Paperback', 'Hardcover', 'Large print', 'Audiobook'];

const MAX_EDITIONS = 100;
const MAX_LINKS = 50;
const MAX_TEXT = 500;
const MAX_LINK = 2000;

const text = (value) => (typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '');

// A whole date that is on the calendar, as a date box gives it, or nothing.
function cleanDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value) ? value : '';
}

function cleanEdition(input) {
  const source = input && typeof input === 'object' ? input : {};
  const links = (Array.isArray(source.links) ? source.links : [])
    .filter((link) => typeof link === 'string' && link.trim())
    .map((link) => link.trim().slice(0, MAX_LINK))
    .slice(0, MAX_LINKS);
  const edition = { format: text(source.format), name: text(source.name), date: cleanDay(source.date), links };
  return edition.format || edition.name || edition.date || links.length ? edition : null;
}

function cleanCatalog(input) {
  const source = input && typeof input === 'object' ? input : {};
  const editions = (Array.isArray(source.editions) ? source.editions : []).map(cleanEdition).filter(Boolean).slice(0, MAX_EDITIONS);
  return { status: STATUS_IDS.has(source.status) ? source.status : '', editions };
}

function parseCatalog(stored) {
  try {
    return cleanCatalog(JSON.parse(stored));
  } catch {
    return cleanCatalog(null);
  }
}

// What's kept on the book. A book with nothing in the catalog keeps nothing.
function storedCatalog(input) {
  const clean = cleanCatalog(input);
  return clean.status || clean.editions.length ? JSON.stringify(clean) : '';
}

// To-dos, kept in the same column as the catalog: on a book, on the project, and a chapter's done mark. Each has an id the window
// makes, the words, whether it's ticked, and the day it was added.
const MAX_TODOS = 200;
const MAX_TODO_TEXT = 500;
const TODO_ID = /^[A-Za-z0-9_-]{1,64}$/;

function cleanTodo(input) {
  const source = input && typeof input === 'object' ? input : {};
  const words = typeof source.text === 'string' ? source.text.replace(/\s+/g, ' ').trim().slice(0, MAX_TODO_TEXT) : '';
  if (!words || typeof source.id !== 'string' || !TODO_ID.test(source.id)) return null;
  return { id: source.id, text: words, done: source.done === true, day: cleanDay(source.day) };
}

function cleanTodos(list) {
  const seen = new Set();
  const todos = [];
  for (const input of Array.isArray(list) ? list : []) {
    const todo = cleanTodo(input);
    if (!todo || seen.has(todo.id)) continue;
    seen.add(todo.id);
    todos.push(todo);
    if (todos.length >= MAX_TODOS) break;
  }
  return todos;
}

function parseStored(stored) {
  try {
    const value = JSON.parse(stored);
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

const parseTodos = (stored) => cleanTodos(parseStored(stored).todos);
const parseDone = (stored) => parseStored(stored).done === true;

// Where a book was sent: to which app, on which day, and how it got there. It is a record of what happened, so the newest are kept
// and the app's own words are all there are. Nothing in it can be a link or a path.
const MAX_SENT = 50;
const SENT_TO = ['RT Press'];
const SENT_HOW = ['link', 'start', 'file'];
function cleanSent(value) {
  if (!Array.isArray(value)) return [];
  const kept = [];
  for (const one of value) {
    const day = cleanDay(one?.day);
    if (!day || !SENT_TO.includes(one?.to) || !SENT_HOW.includes(one?.how)) continue;
    kept.push({ to: one.to, day, how: one.how, opened: one.opened === true ? true : one.opened === false ? false : null });
  }
  return kept.slice(-MAX_SENT);
}
const parseSent = (stored) => cleanSent(parseStored(stored).sent);

// Everything the column keeps. A book with nothing in it keeps nothing, so it costs nothing until it's used.
function storedEntry({ status, editions, todos, done, sent } = {}) {
  const clean = cleanCatalog({ status, editions });
  const entry = {};
  if (clean.status) entry.status = clean.status;
  if (clean.editions.length) entry.editions = clean.editions;
  const list = cleanTodos(todos);
  if (list.length) entry.todos = list;
  if (done === true) entry.done = true;
  const trail = cleanSent(sent);
  if (trail.length) entry.sent = trail;
  return Object.keys(entry).length ? JSON.stringify(entry) : '';
}

// What's left of one book: its chapters as the project lists them, each with whether it's marked done, and its to-dos.
// Words are counted as they are now, so a chapter that is done and then written in again is still done but its words move on.
// A note on a chapter that begins with "To-do", "Todo" or "TODO" (a colon or dash after it is fine) is a to-do in the text. This gives
// what it says without the flag, or '' for any other note, so nothing is stored and no note is changed.
function todoNote(text) {
  const match = /^\s*to[\s-]?do\b[\s:.\-–—]*(.*)$/is.exec(typeof text === 'string' ? text : '');
  return match ? match[1].trim().replace(/\s+/g, ' ').slice(0, MAX_TODO_TEXT) || 'To-do' : '';
}

function whatsLeft(book) {
  const chapters = book.chapters ?? [];
  const finished = chapters.filter((chapter) => chapter.done);
  const open = chapters.filter((chapter) => !chapter.done);
  // To-dos written into the chapters' notes. They stay open until the note is taken away or no longer starts with the word.
  const noted = chapters.reduce((sum, chapter) => sum + (chapter.notes?.length ?? 0), 0);
  return {
    chapters: chapters.length,
    done: finished.length,
    left: open.length,
    words: book.words ?? 0,
    next: open[0]?.title ?? '',
    openTodos: (book.todos ?? []).filter((todo) => !todo.done).length + noted,
    todos: (book.todos ?? []).length + noted,
    noted,
    complete: chapters.length > 0 && open.length === 0,
  };
}

const statusLabel = (id) => STATUSES.find((status) => status.id === id)?.label ?? NO_STATUS;

const byWords = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

// The books of every project that could be read, in groups: each series by name, then the books that aren't in one. A series is
// the name in the book's details, or if that's empty, the series it sits in inside its project. Spelling it with other capitals
// doesn't make it another series.
function groupBooks(projects, status = null) {
  const groups = new Map();
  for (const project of projects) {
    for (const book of project.books ?? []) {
      if (status !== null && book.status !== status) continue;
      const name = book.seriesName || book.shelf || '';
      const key = name.toLocaleLowerCase();
      if (!groups.has(key)) groups.set(key, { name, books: [] });
      groups.get(key).books.push({ ...book, projectId: project.id, project: project.title });
    }
  }
  const number = (book) => {
    const value = Number.parseFloat(book.seriesNumber);
    return Number.isFinite(value) ? value : Infinity;
  };
  for (const group of groups.values()) {
    group.books.sort((a, b) => (group.name ? number(a) - number(b) || 0 : 0) || byWords(a.title, b.title));
  }
  return [...groups.values()].sort((a, b) => !a.name - !b.name || byWords(a.name, b.name));
}

module.exports = {
  FORMATS,
  MAX_TODOS,
  NO_STATUS,
  STATUSES,
  cleanCatalog,
  cleanTodos,
  groupBooks,
  parseCatalog,
  MAX_SENT,
  cleanSent,
  parseDone,
  parseSent,
  parseTodos,
  statusLabel,
  storedCatalog,
  todoNote,
  storedEntry,
  whatsLeft,
};
