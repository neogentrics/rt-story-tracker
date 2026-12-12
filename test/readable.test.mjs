// A page never edits what it can't hold in full: an editor shows a chapter with unknown formatting as an empty page, and the next
// save would write that over the chapter. This checks the rule against the pages' real definitions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getSchema } from '@tiptap/core';
import { chapterContent, notesContent, printNotesContent } from '../src/renderer/page-schema.js';
import { canRead } from '../src/shared/readable.js';

const require = createRequire(import.meta.url);
const { htmlToBlocks } = require('../src/main/import/html');
const { markdownToBlocks, textToBlocks } = require('../src/main/import/formats');
const { parseRtf } = require('../src/main/import/rtf');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { toDocument } = require('../src/shared/text');

const chapter = getSchema(chapterContent());
const notes = getSchema(notesContent());
const print = getSchema(printNotesContent());
const doc = (...content) => ({ type: 'doc', content });
const text = (value, ...marks) => ({ type: 'text', text: value, ...(marks.length ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const mark = (type, attrs) => (attrs ? { type, attrs } : { type });

const EVERYTHING = doc(
  { type: 'paragraph', attrs: { textAlign: 'center' }, content: [
    text('a', mark('bold'), mark('italic'), mark('underline'), mark('strike')),
    text('b', mark('highlight', { color: '#ffff00' }), mark('textColor', { color: '#c00000' })),
    text('c', mark('superscript')),
    text('d', mark('subscript')),
    text('e', mark('comment', { id: 'one' }), mark('comment', { id: 'two' })),
    text('f', mark('mention', { id: 'record' })),
    { type: 'hardBreak' },
  ] },
  ...[1, 2, 3, 4, 5, 6].map((level) => ({ type: 'heading', attrs: { level, textAlign: null }, content: [text('h')] })),
  { type: 'blockquote', content: [para(text('q'))] },
  { type: 'blockquote', attrs: { kind: 'document' }, content: [para(text('Dear Tam,'))] },
  { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('one'))] }] },
  { type: 'orderedList', attrs: { start: 3, type: null }, content: [{ type: 'listItem', content: [para(text('three'))] }] },
  { type: 'horizontalRule' },
  { type: 'paragraph' },
);

test('a chapter page holds everything this version writes', () => {
  assert.equal(canRead(chapter, EVERYTHING), true);
  assert.equal(canRead(chapter, doc()), true);
  assert.equal(canRead(chapter, toDocument('Plain words,\nnot a saved page.')), true);
  assert.equal(canRead(chapter, toDocument('')), true);
});

test('anything that would be lost is noticed, however deep it is', () => {
  const deep = (inside) => doc({ type: 'blockquote', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [inside] }] }] });
  for (const [what, block] of [
    ['a kind of formatting it doesn’t know', para(text('a '), text('word', mark('sparkle')))],
    ['a kind of block it doesn’t know', { type: 'footnote', content: [text('a')] }],
    ['a setting on a block that it doesn’t know', { type: 'paragraph', attrs: { lineSpacing: 2 }, content: [text('a')] }],
    ['a setting on formatting that it doesn’t know', para(text('a', mark('highlight', { color: '#ffff00', shape: 'wavy' })))],
    ['a piece of text with nothing in it', para({ type: 'text', text: '' })],
    ['a name every object has', para(text('a', mark('constructor')))],
  ]) {
    assert.equal(canRead(chapter, doc(para(text('fine')), block)), false, what);
    assert.equal(canRead(chapter, deep(block)), false, `${what}, deep inside`);
  }
});

// The editor's own strict check would refuse these, but it opens them and keeps every word, so they stay editable.
test('how the pieces are arranged isn’t judged', () => {
  const nested = { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [para(text('inner'))] }] }] }] };
  assert.equal(canRead(chapter, doc(nested)), true);
});

test('record notes are checked against what their own pages hold', () => {
  const aligned = doc({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [text('x', mark('superscript'))] }, { type: 'heading', attrs: { level: 2, textAlign: 'right' }, content: [text('y')] });
  for (const schema of [notes, print]) {
    assert.equal(canRead(schema, aligned), true);
    // What the page would save back still has the alignment.
    assert.deepEqual(schema.nodeFromJSON(aligned).toJSON().content.map((node) => node.attrs.textAlign), ['center', 'right']);
  }
  for (const type of ['highlight', 'textColor', 'comment']) assert.equal(canRead(notes, doc(para(text('a', mark(type))))), false, type);
  assert.equal(canRead(print, doc(para(text('a', mark('mention', { id: 'r' }))))), false);
});

test('nothing the app writes itself is ever treated as unreadable', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-readable-'));
  const space = new Workspace(new Library(path.join(dir, 'library')));
  t.after(() => {
    space.closeProject();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  space.createSample();
  const bodies = space.project.db.prepare("SELECT kind, body FROM items WHERE body != ''").all();
  assert.ok(bodies.some((row) => row.kind === 'chapter') && bodies.some((row) => row.kind === 'record'));
  for (const { kind, body } of bodies) {
    assert.equal(canRead(kind === 'chapter' ? chapter : notes, toDocument(body)), true, `${kind}: ${body.slice(0, 200)}`);
  }

  const html = '<h1 style="text-align:center">One</h1><h6>Six</h6><p align="right"><b><i><u><s>a</s></u></i></b> H<sub>2</sub>O x<sup>2</sup> <span style="vertical-align:super;font-weight:700">y</span><br>z</p>'
    + '<ol start="4"><li><h2>In a list</h2></li><li><ul><li>deeper</li></ul></li></ol><blockquote><h3>Quoted</h3><ul><li>item</li></ul></blockquote><hr><pre>code\nlines</pre><table><tr><td>cell</td></tr></table>';
  const rtf = '{\\rtf1\\ansi\\pard\\qc\\outlinelevel0 Title\\par\\pard \\b bold\\b0  \\ul under\\ulnone  \\super up\\nosupersub  \\sub down\\nosupersub\\line next\\par}';
  for (const [name, blocks] of [
    ['HTML', htmlToBlocks(html).blocks],
    ['Markdown', markdownToBlocks('# One\n\n#### Four\n\n*a* **b** ~~c~~ <u>d</u> x<sup>2</sup>\n\n> # Quoted\n\n- # In a list\n- - deeper\n\n3. three\n\n---\n').blocks],
    ['RTF', parseRtf(rtf).blocks],
    ['plain text', textToBlocks('One\n\nTwo').blocks ?? textToBlocks('One\n\nTwo')],
  ]) {
    assert.ok(blocks.length, name);
    assert.equal(canRead(chapter, doc(...blocks)), true, `${name}: ${JSON.stringify(blocks).slice(0, 400)}`);
  }
});
