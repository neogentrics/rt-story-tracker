'use strict';
// The formatting bar as the writer keeps it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { TOOLBAR_GROUPS, cleanToolbar, toolbarCss } = require('../src/shared/toolbar');
const { cleanSettings } = require('../src/shared/themes');

const IDS = TOOLBAR_GROUPS.map((group) => group.id);

test('a bar nobody has changed needs no rules', () => {
  assert.deepEqual(cleanToolbar(undefined), { order: IDS, hidden: [], small: false, names: false });
  assert.equal(toolbarCss(undefined), '');
  assert.equal(cleanSettings === undefined, false);
});

test('a kept order is used, and a group it doesn’t mention keeps its usual place', () => {
  const { order } = cleanToolbar({ order: ['align', 'history', 'nonsense', 'align'] });
  assert.equal(order.length, IDS.length);
  assert.deepEqual(order.slice(0, 3), ['align', 'read', 'comment']);
  assert.match(toolbarCss({ order }), /\[data-group="align"\] \{ order: 1; \}/);
});

test('a button left off is hidden except during the Tutorial, and a label can’t break out of its rule', () => {
  const css = toolbarCss({ hidden: ['Bold', 'Styles', 'x"] {} body { display:none', 'a\\'] });
  assert.match(css, /tour-card.*button\[aria-label="Bold"\] \{ display: none; \}/);
  assert.match(css, /aria-label\^="Styles"/);
  assert.equal(css.split('\n').length, 2);
});

test('smaller buttons and names are remembered', () => {
  assert.match(toolbarCss({ small: true }), /min-width/);
  assert.match(toolbarCss({ names: true }), /content: attr\(aria-label\)/);
});
