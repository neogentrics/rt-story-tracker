'use strict';
// Reading mode, the parts with no screen: a record as a page to read, what happens to the window, and the text size that's kept.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recordDocument } = require('../src/shared/reading-record');
const { readingWindow } = require('../src/main/reading-window');
const { cleanSettings, DEFAULT_SETTINGS, LIMITS } = require('../src/shared/themes');
const { plainText, documentFromText } = require('../src/shared/text');
const { resolveKeys } = require('../src/shared/shortcuts');

const fields = [
  { id: 'a', name: 'Role', kind: 'text' },
  { id: 'b', name: 'Empty one', kind: 'text' },
  { id: 'c', name: 'Alive', kind: 'yesno' },
  { id: 'd', name: 'Friends', kind: 'link' },
  { id: 'e', name: 'History', kind: 'longtext' },
  { id: 'f', name: 'Tags', kind: 'choice', many: true },
  { id: 'g', name: 'Age', kind: 'number' },
];

test('a record reads as its number, each field with something in it, then its notes', () => {
  const page = recordDocument({
    fields,
    values: { a: 'Keeper', c: true, d: ['x', 'y'], e: 'Born at sea.\n\nCame ashore.', f: ['one', 'two'], g: 0 },
    label: 'C-007',
    sections: [{ heading: 'Notes', document: documentFromText('A quiet one.') }],
  }, (id) => ({ x: 'Ada', y: 'Ben' })[id]);
  assert.equal(plainText(page), [
    'Number: C-007', 'Role: Keeper', 'Alive: Yes', 'Friends: Ada, Ben', 'History: Born at sea.', '', 'Came ashore.', 'Tags: one, two', 'Age: 0', 'Notes', 'A quiet one.',
  ].join('\n'));
  assert.deepEqual(page.content[0].content[0], { type: 'text', text: 'Number: ', marks: [{ type: 'bold' }] });
  // No piece of text is empty, which the editor won't take.
  const texts = (node) => (node.type === 'text' ? [node.text] : (node.content ?? []).flatMap(texts));
  assert.ok(texts(page).every((text) => text.length > 0));
});

test('empty notes get no heading, and a record with nothing in it is still a page', () => {
  const blank = recordDocument({ fields, values: {}, label: '', sections: [{ heading: 'Notes for print', document: documentFromText('') }, { heading: 'Author-only notes', document: documentFromText('  ') }] });
  assert.deepEqual(blank, { type: 'doc', content: [{ type: 'paragraph' }] });
  const one = recordDocument({ fields: [], values: {}, label: '', sections: [{ heading: 'Notes for print', document: documentFromText('') }, { heading: 'Author-only notes', document: documentFromText('Mine.') }] });
  assert.equal(plainText(one), 'Author-only notes\nMine.');
});

// As much of a window as Reading mode touches.
function windowLike({ maximised = false, fullScreen = false } = {}) {
  const window = {
    maximised,
    fullScreen,
    menu: true,
    destroyed: false,
    isDestroyed: () => window.destroyed,
    isMaximized: () => window.maximised,
    isFullScreen: () => window.fullScreen,
    maximize: () => { window.maximised = true; },
    unmaximize: () => { window.maximised = false; },
    setMenuBarVisibility: (visible) => { window.menu = visible; },
  };
  return window;
}

test('the window is maximised and loses its menu bar, and gets both back', () => {
  const held = readingWindow();
  const window = windowLike();
  held.set(window, true);
  assert.deepEqual([window.maximised, window.menu], [true, false]);
  // Asked twice, it still remembers how the window was at first.
  held.set(window, true);
  held.set(window, false);
  assert.deepEqual([window.maximised, window.menu], [false, true]);
});

test('a window already maximised or full screen stays so afterwards', () => {
  for (const start of [{ maximised: true }, { fullScreen: true }]) {
    const held = readingWindow();
    const window = windowLike(start);
    held.set(window, true);
    assert.equal(window.maximised, Boolean(start.maximised));
    held.set(window, false);
    assert.deepEqual([window.maximised, window.fullScreen, window.menu], [Boolean(start.maximised), Boolean(start.fullScreen), true]);
  }
});

test('a menu built again is put away again, and leaving when not in Reading mode changes nothing', () => {
  const held = readingWindow();
  const window = windowLike({ maximised: true });
  held.set(window, false);
  assert.deepEqual([window.maximised, window.menu], [true, true]);
  held.keep();
  assert.equal(window.menu, true);
  held.set(window, true);
  window.menu = true;
  held.keep();
  assert.equal(window.menu, false);
  // A new window, as after the old one closed, owes nothing to the old one.
  const next = windowLike({ maximised: true });
  held.set(next, false);
  assert.equal(next.maximised, true);
  window.destroyed = true;
  held.set(window, false);
  held.keep();
});

test('Reading mode’s text size is its own, kept within what it offers', () => {
  assert.equal(DEFAULT_SETTINGS.readingSize, 24);
  assert.deepEqual(LIMITS.readingSize, [18, 40]);
  assert.equal(cleanSettings({ readingSize: 32, textSize: 14 }).readingSize, 32);
  for (const bad of [17, 41, 'big', null, undefined]) assert.equal(cleanSettings({ readingSize: bad }).readingSize, 24, String(bad));
});

test('Reading mode has F9, which the author can change', () => {
  assert.equal(resolveKeys({}, 'win32').readingMode, 'F9');
  assert.equal(resolveKeys({ readingMode: 'CmdOrCtrl+Alt+R' }, 'linux').readingMode, 'CmdOrCtrl+Alt+R');
});
