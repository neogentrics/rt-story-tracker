'use strict';
// Every release says what changed in a few plain words: that list is what the "What's new" window opens with.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { due } = require('../src/main/core/whats-new-notes/notes');

const root = path.join(__dirname, '..');

test('this version has its "In short" list, and the changelog ships with the app', () => {
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const { version, build } = require('../package.json');
  const { notes } = due({ changelog, current: version, seen: '', fresh: false, onStart: false });
  assert.ok(notes.entries[0]?.points.length, `CHANGELOG.md has no "### In short" list for ${version}`);
  assert.ok(build.files.includes('CHANGELOG.md'));
});
