'use strict';
// Quick Open and the command palette: which names match a few typed letters, and in what order.
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../src/shared/quick-match.js');

test('a name matches by its start, a word in it, its middle, or its letters in order', async () => {
  const { score } = await load();
  assert.equal(score('Harbour Lights', 'harb'), 0);
  assert.equal(score('Harbour Lights', 'lig'), 1);
  assert.equal(score('Harbour Lights', 'bour'), 2);
  assert.equal(score('Harbour Lights', 'hbl'), 3);
  assert.equal(score('Harbour Lights', 'zz'), null);
  assert.equal(score('Zoë’s café', 'zoe'), 0);
  assert.equal(score('Zoë’s café', 'cafe'), 1);
  assert.equal(score('Anything', ''), 0);
});

test('the best match comes first, and equals keep their order', async () => {
  const { rank } = await load();
  const names = ['The old lamp', 'Lamp', 'Clamp', 'Lantern maps'].map((name) => ({ name }));
  assert.deepEqual(rank(names, 'lamp').map((entry) => entry.name), ['Lamp', 'The old lamp', 'Clamp', 'Lantern maps']);
  assert.deepEqual(rank(names, '').map((entry) => entry.name), names.map((entry) => entry.name));
});
