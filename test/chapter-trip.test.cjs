'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { apply, plan, toText } = require('../src/main/chapter-trip');

const p = (text, marks, attrs) => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });
const doc = (...content) => ({ type: 'doc', content });
const COMMENT = [{ type: 'comment', attrs: { id: 'c1' } }];
const trip = (current, returned, base = toText(current)) => plan({ base, current, returned });
const all = (made, value) => Object.fromEntries(made.changes.map((change) => [change.id, value]));
const words = (document) => document.content.map((block) => (block.content ?? []).map((node) => node.text ?? '').join(''));

const chapter = doc(
  { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Arrival' }] },
  p('The gate was shut.', COMMENT),
  { type: 'paragraph' },
  p('Nobody came * at all.'),
  { type: 'horizontalRule' },
  { type: 'bulletList', content: [{ type: 'listItem', content: [p('one')] }, { type: 'listItem', content: [p('two')] }] },
  { type: 'blockquote', content: [p('She said so.', [{ type: 'underline' }])] },
);

test('what was sent, returned unchanged, has no changes and leaves the chapter exactly as it was', () => {
  const made = trip(chapter, toText(chapter));
  assert.deepEqual(made.changes, []);
  assert.deepEqual(apply(made, {}), chapter);
});

test('a paragraph edited in the Reader is one change; the rest keeps its comment and its space', () => {
  const made = trip(chapter, toText(chapter).replace('Nobody came', 'Somebody came'));
  assert.equal(made.changes.length, 1);
  assert.equal(made.changes[0].both, false);
  assert.equal(made.changes[0].loses, false);
  const taken = apply(made, all(made, true));
  assert.ok(words(taken).includes('Somebody came * at all.'));
  assert.deepEqual(taken.content[1], chapter.content[1], 'the comment is still there');
  assert.equal(taken.content.length, chapter.content.length);
  assert.deepEqual(apply(made, all(made, false)), chapter);
});

test('a heading keeps its level', () => {
  const made = trip(chapter, toText(chapter).replace('Arrival', 'Departure'));
  assert.equal(apply(made, all(made, true)).content[0].attrs.level, 1);
});

test('replacing a commented or centred paragraph says what would be lost', () => {
  assert.equal(trip(chapter, toText(chapter).replace('was shut', 'stood open')).changes[0].loses, true);
  const centred = doc(p('Middle.', undefined, { textAlign: 'center' }));
  assert.equal(trip(centred, 'Middling.').changes[0].loses, true);
});

test('a change made only here is left alone, and both sides changing one paragraph is marked', () => {
  const base = toText(doc(p('One.'), p('Two.'), p('Three.')));
  const mineOnly = trip(doc(p('One.'), p('Two, here.'), p('Three.')), base, base);
  assert.deepEqual(mineOnly.changes, []);

  const apart = trip(doc(p('One, here.'), p('Two.'), p('Three.')), 'One.\n\nTwo.\n\nThree, there.', base);
  assert.equal(apart.changes.length, 1);
  assert.equal(apart.changes[0].both, false);
  assert.deepEqual(words(apply(apart, all(apart, true))), ['One, here.', 'Two.', 'Three, there.']);

  const clash = trip(doc(p('One.'), p('Two, here.'), p('Three.')), 'One.\n\nTwo, there.\n\nThree.', base);
  assert.equal(clash.changes.length, 1);
  assert.equal(clash.changes[0].both, true);
  assert.throws(() => apply(clash, {}), /Choose keep or reject/);
  assert.deepEqual(words(apply(clash, all(clash, false))), ['One.', 'Two, here.', 'Three.']);
  assert.deepEqual(words(apply(clash, all(clash, true))), ['One.', 'Two, there.', 'Three.']);
});

test('paragraphs added and removed in the Reader', () => {
  const base = 'One.\n\nTwo.';
  const current = doc(p('One.'), p('Two.'));
  const added = trip(current, 'Zero.\n\nOne.\n\nTwo.\n\nAfter.', base);
  assert.equal(added.changes.length, 2);
  assert.deepEqual(words(apply(added, all(added, true))), ['Zero.', 'One.', 'Two.', 'After.']);
  const emptied = trip(current, '', base);
  assert.deepEqual(apply(emptied, all(emptied, true)), doc({ type: 'paragraph' }));
});
