'use strict';
// What every format reads: the books being exported, in reading order, with their details and front and back matter.
// Comments and anything in the Trash never reach this, so they can't reach a file.
const { countColoured } = require('../../shared/colour');
const { parseDetails } = require('../../shared/details');
const { findNode } = require('../../shared/outline');
const { toDocument } = require('../../shared/text');
const { parsePage } = require('../../shared/picture-book');
const { citeBook, sourcesOf } = require('../citations');
const { withPictures } = require('./pictures');

// Marks that only mean something inside the app: a comment, and the link from a name to its record.
const APP_ONLY_MARKS = new Set(['comment', 'mention']);

function stripComments(node) {
  const copy = { ...node };
  if (copy.marks) {
    copy.marks = copy.marks.filter((mark) => !APP_ONLY_MARKS.has(mark.type));
    if (copy.marks.length === 0) delete copy.marks;
  }
  if (copy.content) copy.content = copy.content.map(stripComments);
  return copy;
}

const chapterDocument = (project, title, body, held) => withPictures(project, title, stripComments(toDocument(body)), held);

// A picture book's page, with its picture. `document` also holds the picture among the words, so that anything written from the
// words alone (Export Everything) keeps both; `words` is what the print layout sets.
function pageOf(project, title, item, held) {
  const page = parsePage(item.details);
  const words = chapterDocument(project, title, item.body, held);
  if (!page.picture) return { page, words, art: null, document: words };
  const picture = withPictures(project, title, { type: 'picture', attrs: { attachment: page.picture, alt: page.alt } }, held);
  const blocks = words.content ?? [];
  const content = page.layout === 'words-above' ? [...blocks, picture] : [picture, ...blocks];
  return { page, words, art: picture.file, document: { ...words, content } };
}

function sectionsOf(project, node, held, pictureBook) {
  return node.children.flatMap((child) => {
    if (child.kind === 'part') return [{ type: 'part', id: child.id, title: child.title }, ...sectionsOf(project, child, held, pictureBook)];
    if (child.kind !== 'chapter') return [];
    const item = project.getItem(child.id);
    const body = pictureBook ? pageOf(project, child.title, item, held) : { document: chapterDocument(project, child.title, item.body, held) };
    return [{ type: 'chapter', id: child.id, title: child.title, ...body }];
  });
}

function bookOf(project, node, projectDetails, held) {
  const item = project.getItem(node.id);
  const details = { ...projectDetails, ...parseDetails(item.details) };
  const chapterOnly = node.kind === 'chapter';
  const sections = chapterOnly
    ? [{ type: 'chapter', id: node.id, title: node.title, document: chapterDocument(project, node.title, item.body, held) }]
    : sectionsOf(project, node, held, details.form === 'picture');
  if (details.form === 'short' && sections.length === 1) sections[0] = { ...sections[0], title: node.title };
  return {
    id: node.id,
    title: node.title,
    details,
    language: details.language || 'en',
    cover: chapterOnly ? null : project.cover(node.id),
    sections,
  };
}

function booksIn(node) {
  return node.kind === 'book' ? [node] : node.children.flatMap(booksIn);
}

// `citeStyle` is the style to write citations in for this export, where the author chose another than the project's.
function buildModel(project, { scope, id, citeStyle }) {
  const outline = project.outline();
  const projectDetails = parseDetails(project.getItem(project.id)?.details);
  const node = scope === 'project' ? outline : findNode(outline, id);
  if (!node) throw new Error("That isn't in this project.");
  const nodes = node.kind === 'chapter' ? [node] : booksIn(node);
  const held = new Map();
  if (nodes.length === 0) throw new Error('There is nothing to export yet.');
  // Citations are worked out from the sources as they are now, and each book gets the list of the sources it cited.
  const cite = sourcesOf(project);
  if (citeStyle) cite.style = citeStyle;
  const books = nodes.map((item) => citeBook(bookOf(project, item, projectDetails), cite));
  const generated = project.now();
  return { title: node.title, books, generated, year: String(generated.getFullYear()) };
}

const authorOf = (book) => book.details.author ?? '';

function copyrightLines(book, year) {
  const { details } = book;
  const holder = details.copyrightHolder || details.author;
  const lines = [];
  if (holder) lines.push(`Copyright © ${details.copyrightYear || year} ${holder}`);
  lines.push('All rights reserved.');
  if (details.notice) lines.push(...details.notice.split('\n'));
  if (details.edition) lines.push(details.edition);
  if (details.publisher) lines.push(`Published by ${details.publisher}`);
  return lines;
}

const lines = (text) => (text ? text.split('\n').map((line) => line.trim()).filter(Boolean) : []);

// Front and back matter as plain data, so every format lays out the same pages. A single chapter gets none.
function matterOf(book) {
  const { details } = book;
  return {
    dedication: lines(details.dedication),
    acknowledgements: lines(details.acknowledgements),
    aboutAuthor: lines(details.aboutAuthor),
    alsoBy: lines(details.alsoBy),
    connect: lines(details.connect),
  };
}

const chapterCount = (book) => book.sections.filter((section) => section.type === 'chapter').length;

const coloursIn = (model) => countColoured(model.books.flatMap((book) => book.sections.filter((section) => section.type === 'chapter').map((section) => section.document)));

// What a store is likely to refuse or complain about. Nothing here stops an export.
function checkBook(book, { ebook = false } = {}) {
  const problems = [];
  if (!book.details.author) problems.push('No author is set.');
  if (chapterCount(book) === 0) problems.push('This book has no chapters.');
  for (const section of book.sections) {
    const empty = section.type === 'chapter' && !section.document.content?.some((block) => block.content?.length);
    if (empty) problems.push(`“${section.title}” is empty.`);
  }
  if (ebook) {
    if (!book.cover) problems.push('No cover image is set. Most stores ask for one.');
    else if (book.cover.width < 1000 || book.cover.height < 1600) {
      problems.push(`The cover is ${book.cover.width} × ${book.cover.height} pixels. Stores ask for at least 1000 × 1600, and KDP suggests 1600 × 2560.`);
    }
    if (!book.details.description) problems.push('No description is set.');
  }
  return problems;
}

module.exports = { authorOf, buildModel, chapterCount, checkBook, coloursIn, copyrightLines, matterOf };
