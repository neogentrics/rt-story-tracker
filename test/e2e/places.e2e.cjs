'use strict';
// Places in the real app: a kind made into places from its own dialog, places put inside places from the keyboard and by dragging,
// the tree folded, a place's page saying where it is, and all of it still there after a restart. Everything is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-places-'));

const launch = async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('body[data-state="ready"]');
  return { app, window, errors };
};

const names = (window) => window.locator('.record-tree .tree-name').allTextContents();
const item = (window, name) => window.locator(`.record-tree [role="treeitem"][aria-label="${name}"]`);
const row = (window, name) => item(window, name).locator('> .tree-row');
const level = (window, name) => item(window, name).getAttribute('aria-level');
const underneath = (window, name, depth) => window.waitForSelector(`.record-tree [role="treeitem"][aria-label="${name}"][aria-level="${depth}"]`);

// Move… and then the row of the picker with this name.
const moveTo = async (window, name, target) => {
  await row(window, name).hover();
  await row(window, name).locator('.tree-move').click();
  await window.waitForSelector('.record-picker .picker-row');
  await window.locator('.record-picker .picker-row', { hasText: target }).first().click();
  await window.waitForSelector('.record-picker', { state: 'detached' });
};

(async () => {
  let { app, window, errors } = await launch();
  window.on('dialog', (dialog) => dialog.accept());
  await window.fill('#new-title', 'Places Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');

  // A kind that is already there, with a link field of its own, made into places.
  await window.click('#mode-records');
  await window.click('#own-type');
  await window.waitForSelector('#type-dialog[open]');
  await window.fill('#type-name', 'Location');
  await window.fill('#type-dialog .field-item input[type="text"]', 'Part of');
  await window.selectOption('#type-dialog .field-item select', 'link');
  await window.selectOption('#type-sort', 'places');
  assert.equal(await window.locator('select[data-role="inside"] option:checked').innerText(), 'Part of', 'the field that fits is picked');
  await window.selectOption('select[data-role="founded"]', '@add');
  await window.click('#type-save');
  await window.waitForSelector('#type-dialog', { state: 'detached' });

  for (const name of ['Amber Reach', 'Brass Harbour', 'Copper Hall']) {
    await window.click('#new-record');
    await window.waitForSelector('.record-page');
    await window.fill('.record-title', name);
    await window.waitForSelector('.record-page .save-state[data-state="saved"]', { timeout: 15000 });
    await window.click('#records-back');
    await window.waitForSelector('.record-tree');
  }
  assert.deepEqual(await names(window), ['Amber Reach', 'Brass Harbour', 'Copper Hall']);

  // From the keyboard: Move… on a row, and the place it goes into.
  await moveTo(window, 'Brass Harbour', 'Amber Reach');
  await underneath(window, 'Brass Harbour', 2);
  // By dragging one onto another.
  await row(window, 'Copper Hall').dragTo(row(window, 'Brass Harbour'));
  await underneath(window, 'Copper Hall', 3);

  // The places inside a place aren't offered as somewhere to move it.
  await row(window, 'Amber Reach').hover();
  await row(window, 'Amber Reach').locator('.tree-move').click();
  await window.waitForSelector('.record-picker .picker-empty, .record-picker .picker-row');
  assert.equal(await window.locator('.record-picker .picker-row', { hasText: 'Copper Hall' }).count(), 0);
  await window.keyboard.press('Escape');

  // Folding with the arrow keys.
  await item(window, 'Amber Reach').focus();
  await window.keyboard.press('ArrowLeft');
  await window.waitForFunction(() => document.querySelectorAll('.record-tree .tree-name').length === 1);
  assert.equal(await item(window, 'Amber Reach').getAttribute('aria-expanded'), 'false');
  await window.keyboard.press('ArrowRight');
  await window.waitForFunction(() => document.querySelectorAll('.record-tree .tree-name').length === 3);
  await window.keyboard.press('ArrowRight');
  await window.keyboard.press('ArrowRight');
  await window.keyboard.press('Enter');

  // Enter opened the innermost one: it says where it is.
  await window.waitForSelector('.place-path');
  assert.deepEqual(await window.locator('.place-path .place-step').allTextContents(), ['Amber Reach', 'Brass Harbour']);
  await window.locator('.place-path .place-step', { hasText: 'Brass Harbour' }).click();
  await window.waitForSelector('.place-inside');
  assert.deepEqual(await window.locator('.place-inside .backlink-title').allTextContents(), ['Copper Hall']);

  // A search keeps the places above what it finds. Back to the top level from the tree.
  await window.locator('#type-list .row-main', { hasText: 'Location' }).click();
  await window.waitForSelector('.record-tree');
  await window.fill('.browser-search', 'Copper');
  await window.waitForSelector('.tree-row.only-above');
  assert.deepEqual(await names(window), ['Amber Reach', 'Brass Harbour', 'Copper Hall']);
  await window.fill('.browser-search', '');
  await moveTo(window, 'Brass Harbour', 'At the top level');
  await underneath(window, 'Brass Harbour', 1);
  assert.equal(await level(window, 'Copper Hall'), '2');

  // The table is still there, and the tree is how it opens again after a restart.
  await window.click('.mode-button:has-text("Table")');
  await window.waitForSelector('.record-row');
  await app.close();
  ({ app, window, errors } = await launch());
  await window.click('#mode-records');
  await window.waitForSelector('.record-tree');
  assert.equal(await level(window, 'Copper Hall'), '2');
  assert.equal(await level(window, 'Brass Harbour'), '1');
  assert.deepEqual(errors, [], 'the window raised no errors');
  await app.close();
  console.log('places e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
