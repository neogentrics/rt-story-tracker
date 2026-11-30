// What choosing from the Styles menu does to the page, run in the real editor with no window.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Editor } from '@tiptap/core';
import TextAlign from '@tiptap/extension-text-align';
import StarterKit from '@tiptap/starter-kit';
import { HEADING_LEVELS, TEXT_STYLES, applyStyle, styleAt } from '../src/renderer/text-styles.js';

const p = (text, align) => ({ type: 'paragraph', ...(align ? { attrs: { textAlign: align } } : {}), content: [{ type: 'text', text }] });
const h = (level, text) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const quote = (...content) => ({ type: 'blockquote', content });
const list = (...lines) => ({ type: 'bulletList', content: lines.map((line) => ({ type: 'listItem', content: [line] })) });

// The page in a few letters: p(aa) h2/center(bb) blockquote[p(cc)]
const show = (node) => {
  if (node.type === 'text') return node.text;
  const short = { paragraph: 'p', heading: `h${node.attrs?.level}`, blockquote: 'quote', bulletList: 'list', listItem: 'line' }[node.type] ?? node.type;
  const align = node.attrs?.textAlign && node.attrs.textAlign !== 'left' ? `/${node.attrs.textAlign}` : '';
  const inside = (node.content ?? []).map(show);
  return `${short}${align}(${inside.join(node.type === 'paragraph' || node.type === 'heading' ? '' : ' ')})`;
};

// Puts `content` on a page and selects from the `first` paragraph or heading to the `last`.
function page(content, first, last = first) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit.configure({ heading: { levels: HEADING_LEVELS } }), TextAlign.configure({ types: ['heading', 'paragraph'] })],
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

test('the menu offers Normal text, Heading 1 to 6 and Block quote, in that order', () => {
  assert.deepEqual(TEXT_STYLES.map((style) => style.name), ['Normal text', 'Heading 1', 'Heading 2', 'Heading 3', 'Heading 4', 'Heading 5', 'Heading 6', 'Block quote']);
});

test('the style where the cursor is, or none when what’s selected has more than one', () => {
  const content = [h(5, 'aa'), p('bb'), quote(p('cc')), list(p('dd'))];
  assert.deepEqual([0, 1, 2, 3].map((at) => page(content, at).style()), ['heading-5', 'normal', 'quote', 'normal']);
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
