'use strict';
// The Help Center's guides: every file is read, numbered in order, and every link in them goes somewhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseGuide } = require('../src/shared/help-guides');
const { HELP_TOPICS } = require('../src/main/help');

const SECTIONS = ['general', 'appearance', 'editing', 'reading', 'backups', 'lock', 'ai', 'apps', 'shortcuts'];

test('a guide has a number, a title, headings, lists and links', () => {
  const guide = parseGuide('07-made-up.md', '# Made up\n\n## A part\n\nSee **this** and [the settings](#do=preferences:ai).\n\n- one\n- [two](#guide=start)\n');
  assert.equal(guide.number, 7);
  assert.equal(guide.id, 'made-up');
  assert.deepEqual(guide.blocks.map((block) => block.type), ['heading', 'text', 'list']);
  assert.deepEqual(guide.body, ['A part', 'See this and the settings.', 'one', 'two']);
  assert.equal(guide.blocks[1].parts.find((part) => part.action).action, 'preferences:ai');
  assert.equal(parseGuide('notes.txt', 'x'), null);
  assert.throws(() => parseGuide('08-none.md', 'No title here.'), /has no title/);
});

test('every guide file is shown, numbered from 1 with none missing', () => {
  const files = fs.readdirSync(path.join(__dirname, '..', 'help'));
  assert.equal(HELP_TOPICS.length, files.length);
  assert.deepEqual(HELP_TOPICS.map((guide) => guide.number), HELP_TOPICS.map((_, index) => index + 1));
});

test('every link in a guide goes to a settings section, the Tutorial or another guide', () => {
  const parts = HELP_TOPICS.flatMap((guide) => guide.blocks.flatMap((block) => (block.type === 'list' ? block.items.flat() : block.parts)));
  assert.ok(parts.some((part) => part.action));
  for (const { action, guide, text } of parts) {
    if (action && action !== 'tutorial' && action !== 'customize-toolbar') assert.ok(SECTIONS.includes(action.replace('preferences:', '')), action);
    if (guide) assert.ok(HELP_TOPICS.some((other) => other.id === guide), guide);
    assert.equal(/\]\(#/.test(text), false, text);
  }
});

test('searching finds the guides that have every word typed', async () => {
  const { searchGuides } = await import('../src/shared/help-search.js');
  assert.equal(searchGuides(HELP_TOPICS, '').length, HELP_TOPICS.length);
  assert.ok(searchGuides(HELP_TOPICS, 'backup password').length >= 1);
  assert.equal(searchGuides(HELP_TOPICS, 'qqqqzzzz').length, 0);
});
