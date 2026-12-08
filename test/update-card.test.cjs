'use strict';
// The shared update card in every theme (docs/update-notice.md in recon-core): its words at least 4.5:1, its edges at least 3:1.
// The card takes its colours from the names this app gives them (style.css), which are worked out here from each theme.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { contrast } = require('../src/shared/colour');
const { THEMES } = require('../src/shared/themes');

test('the update card can be read, and seen, in every theme', () => {
  const low = [];
  for (const [name, theme] of Object.entries(THEMES)) {
    const check = (what, ratio, floor) => {
      if (ratio < floor) low.push(`${name}: ${what} ${ratio.toFixed(2)} (needs ${floor})`);
    };
    check('words', contrast(theme.ink, theme.sheet), 4.5);
    check('why it can’t restart', contrast(theme.inkSoft, theme.sheet), 4.5);
    check('words on the filled button', contrast(theme.onAccent, theme.accent), 4.5);
    check('filled button edge', contrast(theme.accent, theme.sheet), 3);
    check('Later button edge', contrast(theme.inkSoft, theme.sheet), 3);
    // The card's edge is two lines, so the better of the two counts against whatever is behind it.
    for (const behind of [theme.sheet, theme.desk, theme.panel, ...(theme.deskStops ?? [])]) {
      check(`card edge on ${behind}`, Math.max(contrast(theme.ink, behind), contrast(theme.sheet, behind)), 3);
    }
    // The dot takes its button's own colour, on the top bar.
    for (const bar of [theme.barStart, theme.barEnd]) check(`dot on ${bar}`, contrast(theme.onBar, bar), 3);
  }
  assert.deepEqual(low, []);
});
