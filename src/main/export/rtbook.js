'use strict';
// The .rtbook file: one book, in the shape RT Press reads (its docs/design/rtbook.md). A zip with `book.json` and, if the book has
// one, the cover as its own entry. The book is the one every other export builds (./model.js), so comments are left out, the
// Trash is left out, and citations are worked out and their list of sources added, exactly as they are in a Word file.
//
// What matters to RT Press is that ids don't change: the book's and each part's and chapter's are the records' own ids, so a newer
// file of the same book is a refresh and not another book. Nothing here makes up an id, except the list of sources a book that
// cites any gets, which the other exports give the same fixed id.
//
// The zip is made with fflate, as the e-book is: it is one of the app's own dependencies, and so is in the program people install.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { strToU8, zipSync } = require('fflate');
const { applySend, bundleOf, cleanSend, defaultSend, pagesWithWords } = require('../../shared/bundle');
const { TRIM_SIZES } = require('../../shared/details');
const { findNode } = require('../../shared/outline');
const { numberPages } = require('../../shared/picture-book');
const { BookFileError, createSealer } = require('../core/book-file/book-file');
const { LOCKED_WORDS } = require('../locked-words');
const { buildModel } = require('./model');

const FORMAT = 1;
// Picture books and short books. RT Press reads it from 2.20.0, and an older one refuses the file and says to update.
const PAGES_FORMAT = 2;
// The details RT Press reads. Anything else the app keeps about a book stays here.
const DETAILS = [
  'subtitle', 'seriesName', 'seriesNumber', 'author', 'language', 'publisher', 'edition', 'isbnPrint', 'copyrightYear', 'copyrightHolder',
  'notice', 'dedication', 'acknowledgements', 'aboutAuthor', 'alsoBy', 'connect',
];

function detailsOf(details) {
  const kept = {};
  for (const name of DETAILS) {
    const value = details[name];
    if (typeof value === 'string' && value.trim() !== '') kept[name] = value;
  }
  return kept;
}

// A picture goes as its own entry in the zip, and the page names it (RT Press reads this from 2.11.0).
function pressDocument(node, pictures) {
  if (node.type === 'picture') {
    pictures.set(node.file.href, node.file.data);
    return { type: 'picture', attrs: { file: node.file.href, ...(node.attrs.alt ? { alt: node.attrs.alt } : {}) } };
  }
  return node.content ? { ...node, content: node.content.map((child) => pressDocument(child, pictures)) } : node;
}

function sectionOf(section, pictures) {
  if (section.type === 'part') return { type: 'part', id: section.id, title: section.title };
  return { type: 'chapter', id: section.id, title: section.title, ...(section.role ? { role: section.role } : {}), document: pressDocument(section.document, pictures) };
}

// Where words on a picture stand, as RT Press takes it: top left and width, in fractions of the page, or of the two pages of a
// picture across both. Press keeps the words inside its margins.
function boxOf(page) {
  const y = { top: 0, middle: 0.4, bottom: 1 }[page.place];
  const [x, width] = page.layout !== 'spread' ? [0.1, 0.8] : [page.side === 'right' ? 0.55 : 0.05, 0.4];
  return { x, y, width, panel: page.panel };
}

function pageSectionOf(section, pictures) {
  const { page, art, words } = section;
  const placed = art && page.layout !== 'words-only';
  if (placed) pictures.set(art.href, art.data);
  return {
    type: 'page',
    id: section.id,
    title: section.title,
    layout: page.layout,
    document: pressDocument(words, pictures),
    ...(placed ? { image: { file: art.href, ...(page.alt ? { alt: page.alt } : {}) }, fit: page.fit === 'whole' ? 'margins' : 'bleed', focus: { x: page.x / 100, y: page.y / 100 } } : {}),
    ...(page.layout === 'words-on-picture' || page.layout === 'spread' ? { box: boxOf(page) } : {}),
  };
}

// What RT Press couldn't set is said here, by the page numbers the list shows, before anything is made.
function refusePages(pages, front) {
  if (!pages.length) throw new Error('This book has no pages yet. Add one first.');
  const numbers = numberPages(pages.map((section) => section.page), front ? 3 : 1);
  const which = (test) => pages.flatMap((section, at) => (test(section) ? [numbers[at].from] : [])).join(', ');
  const around = which((section) => section.page.layout === 'words-around');
  if (around) throw new Error(`RT Press can’t set words around a picture yet (page ${around}). Choose another layout there, or export a PDF for print.`);
  const bare = which((section) => section.page.layout !== 'words-only' && !section.art);
  if (bare) throw new Error(`There’s no picture yet on page ${bare}. Choose one, or make the page words only.`);
}

// A picture book, page by page. It asks none of the questions a book of chapters does.
function pictureBookOf(project, book, cover) {
  const front = book.details.frontPages !== 'none';
  const pages = book.sections.filter((section) => section.type === 'chapter');
  refusePages(pages, front);
  const pictures = new Map();
  const trim = TRIM_SIZES[book.details.trim];
  const json = {
    format: PAGES_FORMAT,
    id: book.id,
    title: book.title,
    language: book.language,
    details: detailsOf(book.details),
    ...(cover ? { cover: { type: book.cover.type, file: cover.name, width: book.cover.width, height: book.cover.height } } : {}),
    sections: pages.map((section) => pageSectionOf(section, pictures)),
    // Of the printers RT Press knows, only Lulu prints a 7.5 inch square, so that size names it.
    bundle: {
      version: 1,
      kind: 'picture',
      // The writer's own title and copyright pages: none are asked for.
      ...(front ? {} : { front: [], back: [] }),
      layout: { edition: 'paperback', trim: { width_in: trim.width, height_in: trim.height }, paper: 'premium-colour', bleed: true, fontSize: Number(book.details.textSize), titlePage: front, ...(book.details.trim === '7.5x7.5' ? { printer: 'lulu' } : {}) },
    },
  };
  return { json, cover, pictures, generated: project.now(), details: book.details, sections: book.sections };
}

// The book as `book.json` says it, and its cover's bytes if it has one. `send`, when it is there, is what the author chose when
// sending to RT Press (see ../../shared/bundle.js): the order and the chapters that go, and the `bundle` that says the rest. Without it
// the file is the one *Export for RT Press* has always written.
function rtbookOf(project, id, { send = null } = {}) {
  if (findNode(project.outline(), id)?.kind !== 'book') throw new Error('Choose a book to send.');
  const [book] = buildModel(project, { scope: 'book', id }).books;
  const cover = book.cover ? { name: `cover.${book.cover.extension}`, data: book.cover.data } : null;
  if (book.details.form === 'picture') return pictureBookOf(project, book, cover);
  const short = book.details.form === 'short';
  const chosen = send ? cleanSend(send) : null;
  const sections = chosen ? applySend(book.sections, chosen) : book.sections;
  if (!sections.some((section) => section.type === 'chapter')) throw new Error('This book has no chapters yet. Add one first.');
  const pictures = new Map();
  // A short book has no headings, so its chapter goes with no title.
  const written = sections.map((section) => sectionOf(short && section.type === 'chapter' ? { ...section, title: '' } : section, pictures));
  const json = {
    format: short ? PAGES_FORMAT : FORMAT,
    id: book.id,
    title: book.title,
    language: book.language,
    details: detailsOf(book.details),
    ...(cover ? { cover: { type: book.cover.type, file: cover.name, width: book.cover.width, height: book.cover.height } } : {}),
    sections: written,
    ...(short ? { bundle: { ...(chosen ? bundleOf(chosen) : { version: 1 }), kind: 'short' } } : chosen ? { bundle: bundleOf(chosen) } : {}),
  };
  return { json, cover, pictures, generated: project.now(), details: book.details, sections: book.sections };
}

// The file's bytes. A picture is already squeezed, so it's stored as it is.
function toRtbook(project, id, options = {}) {
  const { json, cover, pictures, generated } = rtbookOf(project, id, options);
  const files = { 'book.json': [strToU8(JSON.stringify(json)), { level: 6 }] };
  if (cover) files[cover.name] = [new Uint8Array(cover.data), { level: 0 }];
  for (const [name, data] of pictures) files[name] = [new Uint8Array(data), { level: 0 }];
  return Buffer.from(zipSync(files, { mtime: generated }));
}

// A project with a password is never sent anywhere: the file holds the book unencrypted. This is asked first, before a file is
// chosen and before anything is built.
function refuseLocked(workspace) {
  if (workspace.locked) throw new Error(LOCKED_WORDS);
}

// The file's bytes and the book's title, for a book that can be sent, or the reason it can't. Nothing is written.
function rtbookFile(workspace, id, options = {}) {
  refuseLocked(workspace);
  const project = workspace.open();
  return { data: toRtbook(project, id, options), title: project.getItem(id).title };
}

// What the questions before sending to RT Press show: the book's parts and chapters in the order they will go, with their words,
// which pages have words to be made, the answers already filled in, and the things the summary line says. Nothing is written, and a
// project with a password is refused first, as it is everywhere here.
function pressQuestions(workspace, id) {
  refuseLocked(workspace);
  const project = workspace.open();
  const { json, sections, details } = rtbookOf(project, id);
  const outline = project.outline();
  const words = (sectionId) => findNode(outline, sectionId)?.words ?? 0;
  if (details.form === 'picture') {
    const pages = json.sections.length;
    const total = sections.reduce((sum, section) => sum + words(section.id), 0);
    return { id, title: json.title, author: json.details.author ?? '', hasCover: Boolean(json.cover), picture: true, newer: true, pageCount: pages, chapters: pages, words: total, sections: [], pages: [], answers: null };
  }
  const list = sections.map((section) => ({ id: section.id, type: section.type, title: section.title, words: section.type === 'chapter' ? words(section.id) : 0 }));
  return {
    id,
    title: json.title,
    author: json.details.author ?? '',
    hasCover: Boolean(json.cover),
    newer: json.format === PAGES_FORMAT,
    hasParts: list.some((section) => section.type === 'part'),
    sections: list,
    words: list.reduce((sum, section) => sum + section.words, 0),
    chapters: list.filter((section) => section.type === 'chapter').length,
    pages: pagesWithWords(details),
    answers: defaultSend(list, details),
  };
}

// Builds the whole file before touching the disk, so a book that can't be sent leaves nothing behind.
function exportRtbook(workspace, { id, file }) {
  const { data } = rtbookFile(workspace, id);
  fs.writeFileSync(file, data);
  return { file, size: data.length };
}

// Whether this book can be sent at all, asked before the author is asked anything else. Nothing is built into a file.
function checkRtbook(workspace, id) {
  refuseLocked(workspace);
  rtbookOf(workspace.open(), id);
  return true;
}

// The password for a protected file. What it can't be is said in book-file's own words. It's only ever read, never kept, and never
// in an error: the errors here are fixed sentences.
const MAX_PASSWORD = 256;
const TOO_LONG = `A password for the file can be at most ${MAX_PASSWORD} characters.`;
function checkFilePassword(password) {
  if (typeof password !== 'string' || password.normalize('NFKC') === '') throw new BookFileError('empty_password');
  if ([...password].length > MAX_PASSWORD) throw new Error(TOO_LONG);
}

// The zip sealed with the password, in the format RT Press defines (the shared book-file piece). Making the key takes a moment and
// is done off the main thread by the piece, so the window doesn't freeze. The key is zeroed as soon as the file is made.
async function sealRtbook(zip, password) {
  checkFilePassword(password);
  const sealer = await createSealer(password);
  try {
    return sealer.seal(zip);
  } finally {
    sealer.close();
  }
}

// The whole file or nothing: written next to the chosen name, then renamed over it, so a failure half way never leaves a broken
// book there, and one that is already there is replaced only by a complete file. The temporary name has nothing in it but the
// chosen name and random letters.
function writeWhole(file, bytes) {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    const handle = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeSync(handle, bytes, 0, bytes.length);
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    fs.renameSync(temp, file);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

// The file for a person with a password: the same zip the plain file is, sealed. Everything that can be refused is, before the file.
async function exportProtectedRtbook(workspace, { id, file, password }) {
  checkFilePassword(password);
  const { data } = rtbookFile(workspace, id);
  const sealed = await sealRtbook(data, password);
  writeWhole(file, sealed);
  return { file, size: sealed.length, protected: true };
}

module.exports = {
  DETAILS, MAX_PASSWORD, checkFilePassword, checkRtbook, exportProtectedRtbook, exportRtbook, pressQuestions, refuseLocked, rtbookFile, rtbookOf, sealRtbook, toRtbook, writeWhole,
};
