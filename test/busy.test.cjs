'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { busyWhile, whileChoosing } = require('../src/main/busy');

// Just what these use of the workspace: the open project, and how much is going on in it.
const spaceWith = (project = {}) => ({ project, busy: 0 });

// A dialog that stays up until the test answers it.
function dialogUp() {
  let answer;
  let fail;
  const shown = new Promise((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { show: () => shown, answer, fail };
}

test('work counts as busy for as long as it runs, however it ends', async () => {
  const space = spaceWith();
  const seen = [];
  assert.equal(await busyWhile(() => space, async (word) => { seen.push(space.busy); return word; })('done'), 'done');
  await assert.rejects(busyWhile(() => space, async () => { throw new Error('It broke.'); })(), /It broke/);
  assert.deepEqual([seen, space.busy], [[1], 0]);
});

test('while the author is choosing, the work waiting for them does not count as busy', async () => {
  const space = spaceWith();
  const dialog = dialogUp();
  const seen = [];
  const running = busyWhile(() => space, async () => {
    const answer = await whileChoosing(space, dialog.show);
    seen.push(space.busy);
    return answer;
  })();
  await new Promise(setImmediate);
  assert.equal(space.busy, 0);
  dialog.answer({ canceled: false, filePath: '/somewhere/out.txt' });
  assert.deepEqual(await running, { canceled: false, filePath: '/somewhere/out.txt' });
  // It counts again for what's done with the answer.
  assert.deepEqual([seen, space.busy], [[1], 0]);
});

test('other work still counts while a dialog is up', async () => {
  const space = spaceWith();
  const dialog = dialogUp();
  let finish;
  const other = busyWhile(() => space, () => new Promise((resolve) => { finish = resolve; }))();
  const waiting = busyWhile(() => space, () => whileChoosing(space, dialog.show))();
  await new Promise(setImmediate);
  assert.equal(space.busy, 1);
  dialog.answer({ canceled: true });
  finish();
  await Promise.all([other, waiting]);
  assert.equal(space.busy, 0);
});

test('an answer counts as cancelled if the project closed while the dialog was up, even if one has opened since', async () => {
  for (const after of [null, { reopened: true }]) {
    const space = spaceWith();
    const dialog = dialogUp();
    const running = busyWhile(() => space, () => whileChoosing(space, dialog.show))();
    await new Promise(setImmediate);
    space.project = after;
    dialog.answer({ canceled: false, filePath: '/somewhere/out.txt', filePaths: ['/somewhere/in.txt'] });
    assert.deepEqual(await running, { canceled: true, filePaths: [] });
    assert.equal(space.busy, 0);
  }
});

test('a dialog that fails leaves the count right', async () => {
  const space = spaceWith();
  const dialog = dialogUp();
  const running = busyWhile(() => space, () => whileChoosing(space, dialog.show))();
  await new Promise(setImmediate);
  dialog.fail(new Error('No dialog.'));
  await assert.rejects(running, /No dialog/);
  assert.equal(space.busy, 0);
});
