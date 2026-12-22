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

module.exports = { FORMATS, NO_STATUS, STATUSES, cleanCatalog, groupBooks, parseCatalog, statusLabel, storedCatalog };
