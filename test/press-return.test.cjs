'use strict';
// A book RT Press sends back: the file is read, and only what Press changed is offered, without losing the chapter's other looks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { strToU8, zipSync } = require('fflate');
const { apply } = require('../src/main/chapter-trip');
const { planChapter, readReturn } = require('../src/main/press-return');

const para = (...content) => ({ type: 'paragraph', content: content.map((part) => (typeof part === 'string' ? { type: 'text', text: part } : part)) });
const doc = (...content) => ({ type: 'doc', content });
const underlined = (text) => ({ type: 'text', text, marks: [{ type: 'underline' }] });

const made = (json) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-back-')), 'book.rtbook');
  fs.writeFileSync(file, Buffer.from(zipSync({ 'book.json': strToU8(JSON.stringify(json)) })));
  return file;
};
const book = (sections, base, extra = {}) => ({ format: 1, id: 'book-1', title: 'Made Up', sections, return: { holds: ['bold', 'italic'], note: 'Look at this.', base }, ...extra });

test('the file is read into words, and only sections with what they were before', () => {
  const file = made(book(
    [{ id: 'c1', title: 'One', document: doc(para('New words.')) }, { id: 'c9', title: 'No base', document: doc() }],
    [{ id: 'c1', title: 'One', document: doc(para('Old words.')) }],
  ));
  const back = readReturn(file, 'book-1');
  assert.equal(back.note, 'Look at this.');
  assert.deepEqual(back.sections, [{ id: 'c1', base: { title: 'One', text: 'Old words.' }, theirs: { title: 'One', text: 'New words.' } }]);
});

test('anything that isn’t this book’s return is refused', () => {
  const good = made(book([], []));
  for (const file of [made(book([], [], { id: 'other' })), made({ format: 2 }), 'book.rtbook', good.replace(/rtbook$/, 'zip'), path.join(os.tmpdir(), 'not-there.rtbook'), 5]) {
    assert.throws(() => readReturn(file, 'book-1'), /isn’t a book RT Press sent back/, String(file));
  }
});

test('a change keeps the looks Press doesn’t hold on the words that didn’t change', () => {
  const current = doc(para('The ', underlined('old'), ' lamp was lit.'), para('Untouched ', underlined('line'), '.'));
  const planned = planChapter({ current, base: 'The old lamp was lit.\n\nUntouched line.', returned: 'The old lamp was **not** lit.\n\nUntouched line.' });
  assert.equal(planned.changes.length, 1);
  assert.equal(planned.changes[0].both, false);
  assert.equal(planned.changes[0].loses, false);
  const after = apply(planned, { 1: true });
  assert.deepEqual(after.content[0].content, [
    { type: 'text', text: 'The ' }, underlined('old'), { type: 'text', text: ' lamp was ' }, { type: 'text', text: 'not', marks: [{ type: 'bold' }] }, { type: 'text', text: ' lit.' },
  ]);
  assert.deepEqual(after.content[1], current.content[1]);
});

test('a paragraph changed on both sides says so, and keeping it changes nothing', () => {
  const current = doc(para('I changed this here.'));
  const planned = planChapter({ current, base: 'As it was sent.', returned: 'Press changed it.' });
  assert.equal(planned.changes[0].both, true);
  assert.deepEqual(apply(planned, { 1: false }), current);
  assert.throws(() => apply(planned, {}), /Choose keep or reject/);
});

test('a table or picture is never offered as a change, and one Press took out is only counted', () => {
  const picture = { type: 'picture', attrs: { attachment: 'a1' } };
  const file = made(book(
    [{ id: 'c1', title: 'One', document: doc(para('Changed words.')) }],
    [{ id: 'c1', title: 'One', document: doc(para('Sent words.'), { type: 'picture', attrs: { file: 'picture-1.png' } }) }],
  ));
  const back = readReturn(file, 'book-1');
  assert.equal(back.takenOut, 1);
  const current = doc(para('Sent words.'), picture);
  const planned = planChapter({ current, base: back.sections[0].base.text, returned: back.sections[0].theirs.text });
  assert.equal(planned.changes.length, 1);
  assert.deepEqual(apply(planned, { 1: true }).content.at(-1), picture);
});
