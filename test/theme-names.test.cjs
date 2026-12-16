'use strict';
// Saved theme names, from before this app took the shared themes in (3.13) to now.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Settings } = require('../src/main/settings');
const { DEFAULT_SETTINGS, THEMES, cleanSettings, resolveTheme, surfaceFor } = require('../src/shared/themes');

// The themes 3.12 offered, by the names it saved.
const BEFORE = ['system', 'light', 'dark', 'sepia', 'mist', 'slate', 'forest', 'dusk', 'blue', 'red', 'yellow', 'blueOrange', 'plum', 'evergreen', 'aero', 'contrast'];

test('every theme 3.12 saved becomes the one that looks as it did', () => {
  const moved = { blueOrange: 'blue-orange', evergreen: 'evergreen-soft' };
  for (const theme of BEFORE) {
    for (const surface of ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']) {
      const now = cleanSettings({ theme, surface });
      assert.equal(now.theme, moved[theme] ?? theme, theme);
      assert.ok(now.theme === 'system' || THEMES[now.theme], theme);
      // Aero used to be see-through by itself, so whoever chose it gets the Glass look. Nobody else's look changes.
      assert.equal(now.surface, theme === 'aero' ? 'glass' : surface, `${theme} ${surface}`);
    }
  }
  assert.equal(THEMES['evergreen-soft'].label, 'Evergreen Soft');
});

test('names already moved are left alone: Evergreen is now the other green, and Aero takes any look', () => {
  const once = cleanSettings({ theme: 'aero' });
  assert.equal(once.surface, 'glass');
  const changed = cleanSettings({ ...once, surface: 'solid' });
  assert.deepEqual([changed.theme, changed.surface, surfaceFor(changed.theme, changed.surface)], ['aero', 'solid', 'solid']);
  assert.equal(cleanSettings({ ...once, theme: 'evergreen' }).theme, 'evergreen');
  assert.equal(cleanSettings({ ...once, theme: 'aero', surface: 'metallic' }).surface, 'metallic');
});

test('a name from the shared list’s aliases is its theme, and one nobody knows follows the computer', () => {
  for (const [saved, now] of [['blueOrange', 'blue-orange'], ['colorblind-blue-orange', 'colour-blind-blue-orange'], ['colorblind-cyan-magenta', 'colour-blind-cyan-magenta'], ['system', 'system'], ['night', 'system'], ['constructor', 'system'], [undefined, 'system'], [7, 'system']]) {
    assert.equal(resolveTheme(saved), now, String(saved));
  }
  assert.equal(cleanSettings({}).theme, DEFAULT_SETTINGS.theme);
});

test('an older settings file is moved over when the app starts, and kept so', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-names-'));
  const file = path.join(root, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ theme: 'aero', surface: 'metallic', textSize: 20 }));
  const first = new Settings(root);
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual([first.values.theme, first.values.surface, kept.theme, kept.surface, kept.textSize], ['aero', 'glass', 'aero', 'glass', 20]);
  first.save({ surface: 'solid' });
  assert.equal(new Settings(root).values.surface, 'solid', 'moved once, not at every start');
  // A computer with no settings yet is not given a file for the asking.
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-names-'));
  new Settings(empty);
  assert.equal(fs.existsSync(path.join(empty, 'settings.json')), false);
  for (const folder of [root, empty]) fs.rmSync(folder, { recursive: true, force: true });
});
