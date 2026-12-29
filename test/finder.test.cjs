'use strict';
// Finding names and dates in a chapter's words (issue 133). Made-up words only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { findDates, findNames } = require('../src/shared/finder');
const { NORMAL, cleanCalendar, readCalendar } = require('../src/shared/calendar');

const TEXT = [
  'The rain had not stopped when Marit Vale reached the gate of Tollmere. "Open up," Marit said.',
  'Nobody answered. In Tollmere the lamps were out, and Captain Orrin was asleep.',
  '"You are late," said Orrin. Marit shrugged. She had walked from Tollmere once before.',
  'The Order of the Grey Lantern kept the keys. She did not trust the Order of the Grey Lantern, and Orrin knew it.',
  'Suddenly the bell rang. Then it rang again. Then nothing.',
].join('\n');

const byName = (found) => Object.fromEntries(found.map((one) => [one.name, one.kind]));

test('people, places and groups are found, with the sentence each came from', () => {
  const found = findNames(TEXT);
  assert.deepEqual(byName(found), { 'Marit Vale': 'character', Orrin: 'character', Tollmere: 'place', 'Order of the Grey Lantern': 'group' });
  assert.match(found.find((one) => one.name === 'Tollmere').sentence, /gate of Tollmere/);
});

test('what is already known, or was removed once, is left alone', () => {
  assert.deepEqual(byName(findNames(TEXT, new Set(['marit vale', 'marit', 'orrin', 'order of the grey lantern']))), { Tollmere: 'place' });
});

test('words that only open a sentence, and words also written small, are not names', () => {
  assert.deepEqual(findNames('Then she ran. Then she hid. Then she slept. Rain fell. Rain fell again, and the rain was cold. Rain, rain.'), []);
  assert.deepEqual(findNames('I don’t know. I’m sure I can’t. "Don’t," she said. Yes, Monday will do. On Monday we go, this Monday.'), []);
});

test('the full stop in “Mr.” doesn’t cut a name off from its sentence', () => {
  const found = findNames('Mr. Osei met him outside the Corn Exchange. "You must be Ivo," Mr. Osei said. Everyone laughed, and Osei unlocked the Corn Exchange.');
  assert.deepEqual(byName(found), { Osei: 'character', 'Corn Exchange': 'place' });
  assert.match(found[0].sentence, /Mr\. Osei/);
});

test('dates are read with the project’s own calendar', () => {
  const normal = findDates('He was born on 12 March 1804. In 1822, the fire came. It was 200 yards off, in 300 pieces.', NORMAL);
  assert.deepEqual(normal.map((one) => one.written), ['12 March 1804', '1822']);
  assert.deepEqual(normal[0].date, { era: 'ad', year: 1804, month: 'm3', day: 12 });
  const own = readCalendar(cleanCalendar({ preset: 'own', eras: [{ name: 'After the Fall', short: 'AF' }], months: [{ name: 'Frostmonth', days: 30 }], units: [{ name: 'Span', count: 10, of: 'year' }] }));
  const found = findDates('On 9 Frostmonth 212 AF she left. The war ended in 215 AF. In the 3rd Span nobody sang.', own);
  assert.deepEqual(found.map((one) => one.written), ['9 Frostmonth 212 AF', '215 AF', 'the 3rd Span']);
  assert.equal(found[2].date.year, 21);
  assert.equal(findDates('12 March 1804', null).length, 0);
});
