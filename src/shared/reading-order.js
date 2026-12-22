'use strict';
// Reading order: the books of one project in the order they were published, beside the order their stories happen in. Neither is
// stored. Publication order is the first date a book was published (its earliest edition), then its number in the series. Story
// order is where the earliest dated event that names the book sits on the project's calendar. A book with no date on either side
// is listed after the rest, in the order it has in the outline, and says so.
const { compareKeys, formatDate, isDate, sortKey } = require('./calendar');

// The first day a book came out, from its editions, or ''.
function firstPublished(editions) {
  const days = (editions ?? []).map((edition) => edition.date).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day ?? ''));
  return days.sort()[0] ?? '';
}

const numberOf = (book) => {
  const value = Number.parseFloat(book.seriesNumber);
  return Number.isFinite(value) ? value : null;
};

// Where a book's story begins: the earliest dated event that names this book. Series-wide events don't date a single book.
function storyStart(calendar, events, bookId) {
  let first = null;
  for (const event of events ?? []) {
    if (!event.series?.includes(bookId) || !isDate(calendar, event.when)) continue;
    const key = sortKey(calendar, event.when);
    if (!first || compareKeys(key, first.key) < 0) first = { key, when: event.when };
  }
  return first;
}

// `books` are the book entries of one project, in outline order. `timeline` is the project's timeline data ({ calendar, events }).
// Returns both orders, each book's place in each (1-based, or null), and whether the two orders differ.
function readingOrder({ books, timeline }) {
  const calendar = timeline?.calendar ?? null;
  const entries = books.map((book, at) => {
    const published = firstPublished(book.editions);
    const start = storyStart(calendar, timeline?.events, book.id);
    return {
      id: book.id,
      title: book.title,
      seriesName: book.seriesName || book.shelf || '',
      seriesNumber: book.seriesNumber || '',
      published,
      storyKey: start?.key ?? null,
      storyDate: start ? formatDate(calendar, start.when) : '',
      at,
    };
  });
  // Books with a date come first, by that date. The rest keep their outline order, with the number in the series breaking ties.
  const byPublication = [...entries].sort((a, b) => {
    if (!a.published !== !b.published) return a.published ? -1 : 1;
    if (a.published !== b.published) return a.published < b.published ? -1 : 1;
    const x = numberOf(a);
    const y = numberOf(b);
    return (x ?? Infinity) - (y ?? Infinity) || a.at - b.at;
  });
  const byStory = [...entries].sort((a, b) => {
    if (!a.storyKey !== !b.storyKey) return a.storyKey ? -1 : 1;
    return (a.storyKey && b.storyKey ? compareKeys(a.storyKey, b.storyKey) : 0) || a.at - b.at;
  });
  const place = (list) => new Map(list.map((entry, index) => [entry.id, index + 1]));
  const publicationPlace = place(byPublication);
  const storyPlace = place(byStory);
  const shape = (entry) => ({
    id: entry.id,
    title: entry.title,
    seriesName: entry.seriesName,
    seriesNumber: entry.seriesNumber,
    published: entry.published,
    storyDate: entry.storyDate,
    publicationPlace: entry.published ? publicationPlace.get(entry.id) : null,
    storyPlace: entry.storyKey ? storyPlace.get(entry.id) : null,
  });
  const publication = byPublication.map(shape);
  const story = byStory.map(shape);
  // The two orders differ only when the books that have a date on both sides sit in a different order.
  const both = byPublication.filter((entry) => entry.published && entry.storyKey);
  const sameOrder = both.every((entry, index) => entry.id === [...both].sort((a, b) => compareKeys(a.storyKey, b.storyKey) || a.at - b.at)[index].id);
  return { publication, story, differs: !sameOrder, hasCalendar: Boolean(calendar) };
}

module.exports = { firstPublished, readingOrder, storyStart };
