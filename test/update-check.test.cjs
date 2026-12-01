'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CHECK_LIMIT_MS, Updater } = require('../src/main/updater');

// An updater that's checking, with the looking itself stood in for.
function checking(look) {
  const updater = new Updater(() => {});
  updater.running = true;
  updater.look = look;
  return updater;
}

test('a check that gets an answer gives it', async () => {
  assert.deepEqual(await checking(async () => ({ state: 'current' })).check(), { state: 'current' });
});

test('a check that gets no answer says so after the time limit, and not before', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer = null;
  const done = checking(() => new Promise(() => {})).check().then((value) => { answer = value; });
  t.mock.timers.tick(CHECK_LIMIT_MS - 1);
  await new Promise(setImmediate);
  assert.equal(answer, null);
  t.mock.timers.tick(1);
  await done;
  assert.equal(answer.state, 'error');
  assert.match(answer.message, /No answer came in time/);
});
