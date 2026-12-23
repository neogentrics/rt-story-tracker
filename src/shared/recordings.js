'use strict';
// Which chapter or record a recording belongs to, going by its name: "Chapter 1 take 2.mp3" is Chapter 1's, and "Notes for Marit.m4a"
// belongs to the note called Notes. Only a sure answer is given. The writer can always choose another, or none.

const tidy = (text) => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const nameOnly = (name) => tidy(String(name).replace(/\.[a-z0-9]{2,5}$/i, ''));
const NUMBERED = /\b(?:chapter|chap|ch) ?0*(\d+)\b/;
// Titles the app gives by itself say nothing about which recording is meant.
const PLAIN = new Set(['untitled', 'new chapter']);

// One of them, or the one in the file's own book, or nothing when it could be either.
function only(found, bookId) {
  if (found.length === 1) return found[0].id;
  const near = found.filter((target) => target.bookId === bookId);
  return near.length === 1 ? near[0].id : null;
}

// `targets` are { id, title, bookId } and `bookId` is the book the file is kept in, if it's in one. A file in a book is never matched
// to another book's chapter.
function matchRecording(name, targets, bookId = null) {
  const words = ` ${nameOnly(name)} `;
  const here = targets.filter((target) => !bookId || !target.bookId || target.bookId === bookId);
  const titled = here
    .map((target) => ({ ...target, plain: tidy(target.title) }))
    .filter((target) => target.plain.length >= 3 && !PLAIN.has(target.plain) && words.includes(` ${target.plain} `));
  if (titled.length) {
    const longest = Math.max(...titled.map((target) => target.plain.length));
    return only(titled.filter((target) => target.plain.length === longest), bookId);
  }
  // "Ch 01" is Chapter 1.
  const number = NUMBERED.exec(words)?.[1];
  if (number === undefined) return null;
  return only(here.filter((target) => Number(NUMBERED.exec(tidy(target.title))?.[1]) === Number(number)), bookId);
}

module.exports = { matchRecording };
