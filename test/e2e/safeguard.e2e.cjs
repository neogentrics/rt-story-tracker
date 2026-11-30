// A chapter or record notes holding something this version can't show, as a later version might leave them. In the real app: the
// words are shown, and nothing done on the page changes a letter of what's saved. A chapter it does know is edited as ever. That
// 3.11 won't open a project this version has opened is in test/storage.test.cjs.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-safeguard-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };
// Longer than the longest the app waits before saving by itself.
const SAVE_WAIT = 6500;

const doc = (...content) => JSON.stringify({ type: 'doc', content });
const run = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
// "sparkle" stands for formatting a later version adds.
const FROM_LATER = doc(para(run('The lamp was lit '), run('all winter', 'sparkle'), run('.')), para(run('Nobody came.', 'bold')));
const WORDS = 'The lamp was lit all winter.Nobody came.';
const KNOWN = doc(para(run('An ordinary chapter.')));

const body = (window, id) => window.evaluate(async (one) => (await window.storyTracker.loadChapter(one)).body, id);
const chapterRows = (window) => window.$$eval('#chapter-list .row', (rows) => rows.map((row) => row.dataset.id));
const openRow = async (window, title) => {
  await window.locator('#chapter-list .row-main', { hasText: title }).first().click();
  await window.waitForFunction((wanted) => document.querySelector('#chapter-title').value === wanted, title);
};

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize({ width: 1200, height: 800 });
  await window.fill('#new-title', 'Safeguard');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('#add-chapter');
  await window.waitForFunction(() => document.querySelectorAll('#chapter-list .row').length === 2);
  await window.waitForFunction(() => document.querySelector('#chapter-title').value === 'Chapter 2');
  const [known, later] = await chapterRows(window);
  await window.evaluate(async ({ ids, bodies }) => {
    await window.storyTracker.saveChapter({ id: ids[0], title: 'Chapter 1', body: bodies[0] });
    await window.storyTracker.saveChapter({ id: ids[1], title: 'From later', body: bodies[1] });
  }, { ids: [known, later], bodies: [KNOWN, FROM_LATER] });
  // The page is empty and untouched, so leaving it saves nothing over what was just written.
  await openRow(window, 'Chapter 1');
  await window.reload();
  await window.waitForSelector('.ProseMirror');
  await openRow(window, 'From later');
  const versions = () => window.evaluate(async (id) => (await window.storyTracker.listVersions(id)).length, later);
  const keptBefore = await versions();

  // Its words are there, with a note saying why they can't be edited, and no formatting tools.
  assert.equal(await window.textContent('.ProseMirror'), WORDS);
  assert.ok(await window.isVisible('.unread-note'));
  assert.match(await window.textContent('.unread-note'), /can’t be edited here\. Nothing in it has been changed\./);
  assert.equal(await window.getAttribute('.ProseMirror', 'contenteditable'), 'false');
  assert.equal(await window.getAttribute('#chapter-title', 'readonly'), '');
  assert.equal(await window.isVisible('.format-bar'), false);
  assert.equal(await window.textContent('.page-footer .save-state'), 'Not edited');

  // Typing, on the page and in the title.
  await window.click('.ProseMirror');
  await window.keyboard.type('typed');
  await window.keyboard.press('ControlOrMeta+b');
  await window.keyboard.press('Backspace');
  await window.click('#chapter-title');
  await window.keyboard.type('renamed');
  assert.equal(await window.textContent('.ProseMirror'), WORDS);
  assert.equal(await window.inputValue('#chapter-title'), 'From later');

  // The menu's comment command, and replacing in this chapter.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'context-comment'));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'replace'));
  await window.waitForSelector('.page-find:not([hidden])');
  assert.equal(await window.isVisible('.comment-form'), false);
  await window.fill('.page-find .find-query', 'lamp');
  await window.fill('.page-find .find-replacement', 'candle');
  await window.click('.page-find .find-replace-all');
  assert.match(await window.textContent('.page-find .find-done'), /can’t be edited/);
  await window.click('.page-find .find-replace');
  assert.equal(await window.textContent('.ProseMirror'), WORDS);
  await window.click('.page-find .find-close');

  // Commands work even on a page that can't be typed in, as a button or a shortcut missed above might. Nothing is saved all the same.
  await window.evaluate(() => document.querySelector('.ProseMirror').editor.chain().selectAll().deleteSelection().insertContent('Overwritten').run());
  await window.waitForTimeout(SAVE_WAIT);
  assert.equal(await body(window, later), FROM_LATER, 'after waiting longer than the app takes to save');
  await openRow(window, 'Chapter 1');
  assert.equal(await body(window, later), FROM_LATER, 'after leaving the chapter');
  assert.equal(await versions(), keptBefore, 'and no earlier version was needed');

  // A chapter this version knows is edited and saved as ever.
  assert.equal(await window.isVisible('.unread-note'), false);
  assert.ok(await window.isVisible('.format-bar .tool-group'));
  assert.equal(await window.getAttribute('.ProseMirror', 'contenteditable'), 'true');
  assert.equal(await window.getAttribute('#chapter-title', 'readonly'), null);
  await window.click('.ProseMirror');
  await window.keyboard.press('ControlOrMeta+End');
  await window.keyboard.type(' More.');
  await until(window, async (id) => (await window.storyTracker.loadChapter(id)).body.includes('More.'), known);

  // Beside another page, it keeps only the button that closes it. The other page keeps all its tools.
  await window.locator('#chapter-list .row', { hasText: 'From later' }).hover();
  await window.click('[aria-label="Open From later beside"]');
  await window.waitForFunction(() => document.querySelectorAll('.ProseMirror').length === 2);
  const bars = await window.$$eval('.format-bar', (list) => list.map((bar) => ({
    groups: [...bar.querySelectorAll('.tool-group')].filter((group) => group.getClientRects().length).length,
    close: Boolean(bar.querySelector('.close-pane')?.getClientRects().length),
  })));
  assert.ok(bars[0].groups > 3 && !bars[0].close, JSON.stringify(bars));
  assert.deepEqual(bars[1], { groups: 0, close: true });
  await window.locator('.format-bar .close-pane').click();
  await window.waitForFunction(() => document.querySelectorAll('.ProseMirror').length === 1);
  assert.equal(await body(window, later), FROM_LATER, 'after closing the side it was on');

  // Record notes, with a canon lock put on and taken off, which also changes whether the page can be typed in.
  const noted = await window.evaluate(async (notes) => {
    const api = window.storyTracker;
    const type = await api.createRecordType({ title: 'Thing', fields: [], versioning: true });
    const made = await api.createRecord({ typeId: type.id, title: 'Lantern' });
    await api.saveRecord({ id: made.id ?? made.record.id, notes, printNotes: notes });
    return made.id ?? made.record.id;
  }, FROM_LATER);
  const notesNow = () => window.evaluate(async (id) => {
    const { record, notes, printNotes } = await window.storyTracker.getRecord(id);
    return { title: record.title, notes, printNotes };
  }, noted);
  await window.click('#mode-records');
  await window.waitForSelector('.record-browser');
  await window.locator('#type-list .row-main', { hasText: 'Thing' }).click();
  await window.locator('.record-row', { hasText: 'Lantern' }).click();
  await window.waitForSelector('.record-notes-text');
  assert.equal(await window.locator('.record-notes-host .unread-note').count(), 2);
  assert.deepEqual(await window.locator('.record-notes-text').allTextContents(), [WORDS, WORDS]);
  const typable = () => window.$$eval('.record-notes-text', (list) => list.map((node) => node.getAttribute('contenteditable')));
  assert.deepEqual(await typable(), ['false', 'false']);
  await window.evaluate(() => document.querySelectorAll('.record-notes-text').forEach((node) => node.editor.chain().selectAll().deleteSelection().insertContent('Overwritten').run()));
  // The rest of the record is still the author's to change, and saving it leaves the notes alone.
  await window.fill('.record-title', 'Brass lantern');
  await window.waitForSelector('.record-page .save-state[data-state="saved"]', { timeout: 15000 });
  await window.waitForTimeout(SAVE_WAIT);
  assert.deepEqual(await notesNow(), { title: 'Brass lantern', notes: FROM_LATER, printNotes: FROM_LATER });
  await window.check('.canon-lock input');
  await window.waitForSelector('#edit-anyway');
  assert.deepEqual(await typable(), ['false', 'false']);
  await window.click('#edit-anyway');
  await window.waitForSelector('#edit-anyway', { state: 'detached' });
  assert.deepEqual(await typable(), ['false', 'false'], 'unlocking doesn’t make them typable');
  await window.waitForTimeout(SAVE_WAIT);
  const after = await notesNow();
  assert.deepEqual([after.notes, after.printNotes], [FROM_LATER, FROM_LATER]);

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('safeguard e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
