// What choosing from the Styles menu does to the page, run in the real editor with no window.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Editor } from '@tiptap/core';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSchema } from '@tiptap/core';
import { chapterContent } from '../src/renderer/page-schema.js';
import { canRead } from '../src/shared/readable.js';
import { HEADING_LEVELS, TEXT_STYLES, applyStyle, styleAt } from '../src/renderer/text-styles.js';

const require = createRequire(import.meta.url);
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { toDocument } = require('../src/shared/text');

const p = (text, align) => ({ type: 'paragraph', ...(align ? { attrs: { textAlign: align } } : {}), content: [{ type: 'text', text }] });
const h = (level, text) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const quote = (...content) => ({ type: 'blockquote', content });
const letter = (...content) => ({ type: 'blockquote', attrs: { kind: 'document' }, content });
const list = (...lines) => ({ type: 'bulletList', content: lines.map((line) => ({ type: 'listItem', content: [line] })) });

// The page in a few letters: p(aa) h2/center(bb) blockquote[p(cc)]
const show = (node) => {
  if (node.type === 'text') return node.text;
  const short = { paragraph: 'p', heading: `h${node.attrs?.level}`, blockquote: node.attrs?.kind === 'document' ? 'letter' : 'quote', bulletList: 'list', listItem: 'line' }[node.type] ?? node.type;
  const align = node.attrs?.textAlign && node.attrs.textAlign !== 'left' ? `/${node.attrs.textAlign}` : '';
  const inside = (node.content ?? []).map(show);
  return `${short}${align}(${inside.join(node.type === 'paragraph' || node.type === 'heading' ? '' : ' ')})`;
};

// Puts `content` on a page and selects from the `first` paragraph or heading to the `last`.
function page(content, first, last = first) {
  const editor = new Editor({
    element: null,
    extensions: chapterContent(),
    content: { type: 'doc', content },
  });
  const spots = [];
  editor.state.doc.descendants((node, position) => {
    if (node.isTextblock) spots.push(position);
  });
  editor.commands.setTextSelection({ from: spots[first] + 1, to: spots[last] + 2 });
  return {
    editor,
    shows: () => (editor.getJSON().content ?? []).map(show).join(' '),
    style: () => styleAt(editor.state),
  };
}

const choose = (content, pick, id) => {
  const now = page(content, ...[pick].flat());
  applyStyle(now.editor, id);
  return now;
};

test('the menu offers Normal text, Heading 1 to 6, Block quote and In-story document, in that order', () => {
  assert.deepEqual(TEXT_STYLES.map((style) => style.name), ['Normal text', 'Heading 1', 'Heading 2', 'Heading 3', 'Heading 4', 'Heading 5', 'Heading 6', 'Block quote', 'In-story document']);
});

test('the style where the cursor is, or none when what’s selected has more than one', () => {
  const content = [h(5, 'aa'), p('bb'), quote(p('cc')), list(p('dd')), letter(p('ee'))];
  assert.deepEqual([0, 1, 2, 3, 4].map((at) => page(content, at).style()), ['heading-5', 'normal', 'quote', 'normal', 'document']);
  assert.equal(page(content, 0, 1).style(), null);
});

test('every heading can be chosen, and keeps the paragraph’s alignment', () => {
  for (const level of HEADING_LEVELS) {
    const now = choose([p('aa', 'center'), p('bb')], 0, `heading-${level}`);
    assert.equal(now.shows(), `h${level}/center(aa) p(bb)`);
    assert.equal(now.style(), `heading-${level}`);
  }
  assert.equal(choose([p('aa', 'center'), p('bb', 'right'), p('cc')], [0, 1], 'heading-2').shows(), 'h2/center(aa) h2/right(bb) p(cc)');
});

test('a paragraph has one style: a heading leaves a quote or a list, and a quote isn’t a heading', () => {
  assert.equal(choose([quote(p('aa'), p('bb'), p('cc'))], 1, 'heading-4').shows(), 'quote(p(aa)) h4(bb) quote(p(cc))');
  assert.equal(choose([list(p('aa'), p('bb'), p('cc'))], 1, 'heading-6').shows(), 'list(line(p(aa))) h6(bb) list(line(p(cc)))');
  assert.equal(choose([{ ...h(3, 'aa'), attrs: { level: 3, textAlign: 'center' } }], 0, 'quote').shows(), 'quote(p/center(aa))');
  assert.equal(choose([list(p('aa'), p('bb'))], 1, 'quote').shows(), 'list(line(p(aa))) quote(p(bb))');
});

test('Normal text takes off a heading, a quote and a list', () => {
  assert.equal(choose([h(1, 'aa'), list(p('bb')), quote(p('cc'))], [0, 2], 'normal').shows(), 'p(aa) p(bb) p(cc)');
  assert.equal(choose([quote(p('aa'), p('bb'))], [0, 1], 'normal').shows(), 'p(aa) p(bb)');
});

test('choosing Block quote again changes nothing, and quoting next to a quote makes one quote', () => {
  assert.equal(choose([quote(p('aa'), p('bb'))], 0, 'quote').shows(), 'quote(p(aa) p(bb))');
  assert.equal(choose([quote(p('aa')), p('bb'), quote(p('cc'))], 1, 'quote').shows(), 'quote(p(aa) p(bb) p(cc))');
  assert.equal(choose([p('aa'), quote(p('bb'), p('cc')), p('dd')], [0, 1], 'quote').shows(), 'quote(p(aa) p(bb) p(cc)) p(dd)');
});

test('a change of style is one change to the page, so one Undo takes it back', () => {
  const now = page([list(p('aa', 'center'), p('bb')), quote(p('cc'))], 0, 1);
  let changes = 0;
  now.editor.on('update', () => {
    changes += 1;
  });
  applyStyle(now.editor, 'quote');
  assert.equal(changes, 1);
});

test('In-story document turns on and off, and works from a quote and back to one', () => {
  const on = choose([p('aa'), p('bb')], 0, 'document');
  assert.equal(on.shows(), 'letter(p(aa)) p(bb)');
  assert.equal(on.style(), 'document');
  const off = choose([letter(p('aa')), p('bb')], 0, 'normal');
  assert.equal(off.shows(), 'p(aa) p(bb)');
  assert.equal(off.style(), 'normal');
  const fromQuote = choose([quote(p('aa'), p('bb'))], [0, 1], 'document');
  assert.equal(fromQuote.shows(), 'letter(p(aa) p(bb))');
  assert.equal(fromQuote.style(), 'document');
  const toQuote = choose([letter(p('aa'), p('bb'))], [0, 1], 'quote');
  assert.equal(toQuote.shows(), 'quote(p(aa) p(bb))');
  assert.equal(toQuote.style(), 'quote');
  assert.equal(toQuote.editor.getJSON().content[0].attrs.kind ?? null, null, 'a quote has no kind');
});

test('choosing In-story document again changes nothing, and only the same kind joins', () => {
  assert.equal(choose([letter(p('aa'), p('bb'))], 0, 'document').shows(), 'letter(p(aa) p(bb))');
  assert.equal(choose([letter(p('aa')), p('bb'), letter(p('cc'))], 1, 'document').shows(), 'letter(p(aa) p(bb) p(cc))');
  assert.equal(choose([quote(p('aa')), p('bb'), letter(p('cc'))], 1, 'document').shows(), 'quote(p(aa)) letter(p(bb) p(cc))');
  assert.equal(choose([letter(p('aa')), p('bb'), quote(p('cc'))], 1, 'quote').shows(), 'letter(p(aa)) quote(p(bb) p(cc))');
  // One line of a letter can be taken out, and the rest stay a letter.
  assert.equal(choose([letter(p('aa'), p('bb'), p('cc'))], 1, 'heading-2').shows(), 'letter(p(aa)) h2(bb) letter(p(cc))');
});

test('an in-story document is one change for Undo, and keeps its alignment', () => {
  const now = page([quote(p('aa', 'center'))], 0);
  let changes = 0;
  now.editor.on('update', () => {
    changes += 1;
  });
  applyStyle(now.editor, 'document');
  assert.equal(changes, 1);
  assert.equal(now.shows(), 'letter(p/center(aa))');
});

test('the kind is in the saved text only where it is set, and survives saving and loading', () => {
  const { editor } = choose([p('aa'), quote(p('qq')), p('bb')], [0, 0], 'document');
  const saved = JSON.stringify(editor.getJSON());
  const parsed = JSON.parse(saved);
  assert.deepEqual(parsed.content.filter((node) => node.type === 'blockquote').map((node) => node.attrs.kind), ['document', null]);
  // On the page, only the document says what it is.
  const toDOM = (node) => JSON.stringify(editor.schema.nodes.blockquote.spec.toDOM(node));
  const [first, second] = [...editor.state.doc.children].filter((node) => node.type.name === 'blockquote');
  assert.equal(toDOM(first), '["blockquote",{"data-kind":"document"},0]');
  assert.equal(toDOM(second), '["blockquote",{},0]');

  // Through a project: saved as a chapter, read back, and loaded into a new editor.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-styles-'));
  const space = new Workspace(new Library(path.join(dir, 'library')));
  try {
    const { outline } = space.createProject('Letters');
    const id = outline.children[0].children[0].id;
    space.saveChapter({ id, title: 'The Letter', body: saved });
    const back = toDocument(space.project.getItem(id).body);
    assert.deepEqual(back, parsed);
    assert.equal(canRead(getSchema(chapterContent()), back), true);
    const again = page(back.content, 0);
    assert.equal(again.shows(), 'letter(p(aa)) quote(p(qq)) p(bb)');
    assert.equal(JSON.stringify(again.editor.getJSON()), saved);
    assert.equal(again.style(), 'document');
  } finally {
    space.closeProject();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('a chapter written before this style opens and stays as it was', () => {
  const old = { type: 'doc', content: [p('aa'), { type: 'blockquote', content: [p('qq')] }] };
  assert.equal(canRead(getSchema(chapterContent()), old), true);
  const now = page(old.content, 1);
  assert.equal(now.shows(), 'p(aa) quote(p(qq))');
  assert.equal(now.style(), 'quote');
  // The editor only adds the setting it has for a quote, with nothing in it.
  assert.deepEqual({ ...now.editor.getJSON().content[1].attrs }, { kind: null });
  assert.equal(JSON.stringify(now.editor.getJSON().content[0]), JSON.stringify(p('aa')).replace('{"type":"paragraph"', '{"type":"paragraph","attrs":{"textAlign":null}'));
});
