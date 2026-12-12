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
const fs = require('node:fs');
const { strToU8, zipSync } = require('fflate');
const { findNode } = require('../../shared/outline');
const { LOCKED_WORDS } = require('../locked-words');
const { buildModel } = require('./model');

const FORMAT = 1;
// The details RT Press reads. Anything else the app keeps about a book stays here.
const DETAILS = [
  'subtitle', 'author', 'language', 'publisher', 'edition', 'isbnPrint', 'copyrightYear', 'copyrightHolder',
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

function sectionOf(section) {
  if (section.type === 'part') return { type: 'part', id: section.id, title: section.title };
  return { type: 'chapter', id: section.id, title: section.title, document: section.document };
}

// The book as `book.json` says it, and its cover's bytes if it has one.
function rtbookOf(project, id) {
  if (findNode(project.outline(), id)?.kind !== 'book') throw new Error('Choose a book to send.');
  const [book] = buildModel(project, { scope: 'book', id }).books;
  if (!book.sections.some((section) => section.type === 'chapter')) throw new Error('This book has no chapters yet. Add one first.');
  const cover = book.cover ? { name: `cover.${book.cover.extension}`, data: book.cover.data } : null;
  const json = {
    format: FORMAT,
    id: book.id,
    title: book.title,
    language: book.language,
    details: detailsOf(book.details),
    ...(cover ? { cover: { type: book.cover.type, file: cover.name, width: book.cover.width, height: book.cover.height } } : {}),
    sections: book.sections.map(sectionOf),
  };
  return { json, cover, generated: project.now() };
}

// The file's bytes. A picture is already squeezed, so it's stored as it is.
function toRtbook(project, id) {
  const { json, cover, generated } = rtbookOf(project, id);
  const files = { 'book.json': [strToU8(JSON.stringify(json)), { level: 6 }] };
  if (cover) files[cover.name] = [new Uint8Array(cover.data), { level: 0 }];
  return Buffer.from(zipSync(files, { mtime: generated }));
}

// A project with a password is never sent anywhere: the file holds the book unencrypted. This is asked first, before a file is
// chosen and before anything is built.
function refuseLocked(workspace) {
  if (workspace.locked) throw new Error(LOCKED_WORDS);
}

// The file's bytes and the book's title, for a book that can be sent, or the reason it can't. Nothing is written.
function rtbookFile(workspace, id) {
  refuseLocked(workspace);
  const project = workspace.open();
  return { data: toRtbook(project, id), title: project.getItem(id).title };
}

// Builds the whole file before touching the disk, so a book that can't be sent leaves nothing behind.
function exportRtbook(workspace, { id, file }) {
  const { data } = rtbookFile(workspace, id);
  fs.writeFileSync(file, data);
  return { file, size: data.length };
}

module.exports = { DETAILS, exportRtbook, refuseLocked, rtbookFile, rtbookOf, toRtbook };
