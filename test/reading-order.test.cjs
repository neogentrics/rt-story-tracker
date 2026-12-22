'use strict';
// Reading order: publication order beside story order. Every book and date here is made up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { readingOrderOf, saveCatalogEntry } = require('../src/main/catalog');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { NORMAL } = require('../src/shared/calendar');
const { firstPublished, readingOrder } = require('../src/shared/reading-order');

const on = (year, month, day) => ({ era: 'ad', year, ...(month ? { month: `m${month}` } : {}), ...(day ? { day } : {}) });
const edition = (date) => ({ format: 'Paperback', name: '', date, links: [] });
const book = (id, more = {}) => ({ id, title: id, shelf: '', seriesName: '', seriesNumber: '', editions: [], ...more });
const event = (id, when, series) => ({ id, title: id, when, after: [], where: [], who: [], series, meant: [] });
const ids = (list) => list.map((entry) => entry.id);

test('a book is first published on the earliest day among its editions', () => {
  assert.equal(firstPublished([edition('2027-05-01'), edition('2026-03-04'), edition('')]), '2026-03-04');
  assert.equal(firstPublished([]), '');
  assert.equal(firstPublished(undefined), '');
  assert.equal(firstPublished([edition('2026-03')]), '');
});

test('the two orders are told apart, and a prequel published last comes first in the story', () => {
  const books = [
    book('first', { editions: [edition('2024-01-10')] }),
    book('second', { editions: [edition('2025-06-01')] }),
    book('prequel', { editions: [edition('2026-09-09')] }),
  ];
  const timeline = {
    calendar: NORMAL,
    events: [event('e1', on(1200), ['prequel']), event('e2', on(1300, 4), ['first']), event('e3', on(1400), ['second']), event('e4', on(1250), ['first'])],
  };
  const order = readingOrder({ books, timeline });
  assert.deepEqual(ids(order.publication), ['first', 'second', 'prequel']);
  assert.deepEqual(ids(order.story), ['prequel', 'first', 'second']);
  assert.equal(order.differs, true);
  // The earliest event of a book is the one that dates it.
  assert.equal(order.story.find((entry) => entry.id === 'first').storyDate, '1250');
  assert.deepEqual(order.publication.map((entry) => entry.storyPlace), [2, 3, 1]);
  assert.deepEqual(order.story.map((entry) => entry.publicationPlace), [3, 1, 2]);
});

test('when both orders agree, it says so', () => {
  const books = [book('a', { editions: [edition('2024-01-10')] }), book('b', { editions: [edition('2025-01-10')] })];
  const timeline = { calendar: NORMAL, events: [event('e1', on(10), ['a']), event('e2', on(20), ['b'])] };
  assert.equal(readingOrder({ books, timeline }).differs, false);
});

test('a book with no date is listed after the rest, in outline order, and has no place to claim', () => {
  const books = [
    book('plain'),
    book('dated', { editions: [edition('2026-01-01')] }),
    book('numbered', { seriesNumber: '2' }),
    book('also-plain'),
  ];
  const timeline = { calendar: NORMAL, events: [event('e', on(5), ['also-plain'])] };
  const order = readingOrder({ books, timeline });
  assert.deepEqual(ids(order.publication), ['dated', 'numbered', 'plain', 'also-plain']);
  assert.equal(order.publication.find((entry) => entry.id === 'plain').publicationPlace, null);
  assert.deepEqual(ids(order.story), ['also-plain', 'plain', 'dated', 'numbered']);
  assert.equal(order.story.find((entry) => entry.id === 'dated').storyPlace, null);
});

test('an event with no date on this calendar, or naming a series and not the book, dates nothing', () => {
  const books = [book('a'), book('b')];
  const timeline = { calendar: NORMAL, events: [event('words', 'some time later', ['a']), event('wide', on(3), ['saga'])] };
  const order = readingOrder({ books, timeline });
  assert.deepEqual(order.story.map((entry) => entry.storyPlace), [null, null]);
  assert.equal(order.differs, false);
});

test('no timeline at all still gives a publication order', () => {
  const order = readingOrder({ books: [book('a', { editions: [edition('2026-01-01')] })], timeline: null });
  assert.equal(order.hasCalendar, false);
  assert.deepEqual(ids(order.publication), ['a']);
});

test('the open project’s books come out in both orders, from its real catalog and timeline', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-order-'));
  const space = new Workspace(new Library(path.join(dir, 'library')));
  try {
    assert.throws(() => readingOrderOf(space), /Open a project first/);
    const { id, outline } = space.createProject('The Tin Lighthouse');
    const one = outline.children[0].id;
    const two = space.addItem({ kind: 'book', parentId: id, title: 'The Salt Door' }).item.id;
    saveCatalogEntry(space, { projectId: id, bookId: one, status: 'finished', editions: [edition('2026-03-04')], seriesName: '', seriesNumber: '' });
    saveCatalogEntry(space, { projectId: id, bookId: two, status: 'finished', editions: [edition('2026-10-01')], seriesName: '', seriesNumber: '' });
    space.records.saveCalendar({ preset: 'normal' });
    space.records.setUpTimeline();
    const events = space.records.overview().types.find((type) => type.title === 'Event');
    space.records.create({ typeId: events.id, title: 'The lamp is lit', values: { [events.roles.when]: on(1200), [events.roles.series]: [two] } });
    space.records.create({ typeId: events.id, title: 'The keeper arrives', values: { [events.roles.when]: on(1300), [events.roles.series]: [one] } });
    const order = readingOrderOf(space);
    assert.equal(order.books, 2);
    assert.deepEqual(order.publication.map((entry) => entry.title), ['The Tin Lighthouse', 'The Salt Door']);
    assert.deepEqual(order.story.map((entry) => entry.title), ['The Salt Door', 'The Tin Lighthouse']);
    assert.equal(order.differs, true);
    space.closeProject();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
