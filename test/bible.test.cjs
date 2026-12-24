'use strict';
// The Universe Bible: everything that is canon in one file, and nothing that is the author's alone.
const test = require('node:test');
const assert = require('node:assert/strict');
const { universeBible, bibleChoices } = require('../src/main/export/bible');

const field = (id, name, kind = 'text', audience) => ({ id, name, kind, options: [], ...(audience ? { audience } : {}) });
const item = (id, title, details, body = '') => ({ id, title, details: JSON.stringify(details), body });
const notes = (text) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

// Made-up records only: a kind that keeps versions, one that doesn't, and ideas, which aren't canon.
function project() {
  const types = [
    item('people', 'People', { fields: [field('eyes', 'Eyes', 'text', 'print'), field('secret', 'Secret')], versioning: true }),
    item('things', 'Things', { fields: [field('colour', 'Colour')] }),
    item('ideas', 'Ideas', { fields: [], purpose: 'idea' }),
  ];
  const rows = {
    people: [item('pim', 'Pim', { values: { eyes: 'green now', secret: 'WORKING SECRET' }, printNotes: notes('working print note') }, notes('AUTHOR NOTE')),
      item('wren', 'Wren', { values: { eyes: 'grey', secret: 'OTHER SECRET' }, printNotes: '' }, notes('AUTHOR NOTE TWO'))],
    things: [item('lamp', 'Lamp', { values: { colour: 'brass' } }, notes('A lamp by the door.'))],
    ideas: [item('idea', 'A maybe', { values: {} }, notes('NOT CANON'))],
  };
  const frozen = { pim: [{ details: JSON.stringify({ number: 1, title: 'Pim', values: { eyes: 'blue', secret: 'FROZEN SECRET' }, printNotes: notes('frozen print note'), fields: JSON.parse(types[0].details).fields }), body: notes('FROZEN AUTHOR NOTE') }] };
  return {
    recordTypes: () => types,
    recordRows: (id) => rows[id] ?? [],
    versionRows: (id) => frozen[id] ?? [],
    getItem: () => null,
    calendarItem: () => null,
  };
}
const records = { calendar: () => ({ preset: 'normal', eras: [], months: [], units: [] }), seriesList: () => [{ id: 's', title: 'The Cycle', kind: 'series' }, { id: 'b', title: 'Book One', kind: 'book', seriesId: 's' }] };
const make = (options) => universeBible({ project: project(), records, title: 'Test world', when: '2026-01-02' }, options);

test('the frozen version is canon, drafts are marked, and nothing for the author alone is in the file', () => {
  const { markdown, records: count, skipped } = make();
  assert.match(markdown, /^# Test world: Universe Bible\n/);
  assert.match(markdown, /- The Cycle\n {2}- Book One/);
  assert.match(markdown, /## People/);
  assert.match(markdown, /### Pim/);
  assert.match(markdown, /\*\*Eyes:\*\* blue/);
  assert.match(markdown, /frozen print note/);
  assert.match(markdown, /\*\*Eyes:\*\* grey/);
  assert.match(markdown, /A lamp by the door\./);
  assert.doesNotMatch(markdown, /SECRET|AUTHOR NOTE|NOT CANON|green now|working print note|## Ideas/);
  assert.equal(count, 3);
  assert.equal(skipped, 0);
});

test('records never frozen can be left out, and kinds can be chosen', () => {
  const without = make({ drafts: false });
  assert.doesNotMatch(without.markdown, /Wren/);
  assert.equal(without.skipped, 1);
  const only = make({ kinds: ['things'], books: false });
  assert.doesNotMatch(only.markdown, /Pim|Series and books/);
  assert.equal(only.records, 1);
});

test('the choices say how many records each kind has and how many were never frozen, without ideas', () => {
  assert.deepEqual(bibleChoices(project()), [
    { id: 'people', title: 'People', count: 2, unfrozen: 1 },
    { id: 'things', title: 'Things', count: 1, unfrozen: 0 },
  ]);
});
