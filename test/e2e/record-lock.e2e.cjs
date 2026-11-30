// Opening records, with and without canon lock, in the real app: opening one saves nothing, so a locked one isn't asked to save
// over and over, and alignment in its notes stays through typing. And the lock screen fills the window. (Issue 70.)
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-record-lock-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };
// Longer than the longest the app waits before saving by itself.
const SAVE_WAIT = 6500;

const aligned = (text, textAlign) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign }, content: [{ type: 'text', text }] }] });
const NOTES = aligned('Kept in the middle.', 'center');
const PRINT = aligned('Kept to the right.', 'right');

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  const errors = [];
  const asked = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => {
    asked.push(dialog.message());
    dialog.accept();
  });
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize({ width: 1200, height: 800 });
  await window.fill('#new-title', 'Record Lock');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  const ids = await window.evaluate(async ({ notes, printNotes }) => {
    const api = window.storyTracker;
    const type = await api.createRecordType({ title: 'Thing', fields: [], versioning: true });
    const made = {};
    for (const title of ['Lantern', 'Rope']) {
      const one = await api.createRecord({ typeId: type.id, title });
      made[title] = one.id ?? one.record.id;
    }
    await api.saveRecord({ id: made.Lantern, notes, printNotes });
    return made;
  }, { notes: NOTES, printNotes: PRINT });

  // Counts every save the app is asked for, including the ones it refuses.
  await app.evaluate(({ ipcMain }) => {
    const real = ipcMain._invokeHandlers.get('records:save');
    if (!real) throw new Error('the save handler was not found');
    globalThis.saves = 0;
    ipcMain._invokeHandlers.set('records:save', (...args) => {
      globalThis.saves += 1;
      return real(...args);
    });
  });
  const saves = () => app.evaluate(() => globalThis.saves);
  const stored = (title) => window.evaluate(async (id) => {
    const { record, notes, printNotes } = await window.storyTracker.getRecord(id);
    return { title: record.title, locked: record.locked, updatedAt: record.updatedAt, notes, printNotes };
  }, ids[title]);
  const label = () => window.textContent('.record-page .save-state');
  const settled = () => window.waitForSelector('.record-page .save-state[data-state="saved"]', { timeout: 15000 });
  const message = () => window.evaluate(() => {
    const shown = document.querySelector('#room-message');
    return shown && shown.getClientRects().length ? shown.textContent : '';
  });
  const open = async (title) => {
    await window.locator('.record-row', { hasText: title }).click();
    await window.waitForFunction((wanted) => document.querySelector('.record-title')?.value === wanted, title);
    await window.waitForSelector('.record-notes-text');
  };
  const back = async () => {
    await window.click('#records-back');
    await window.waitForSelector('.record-browser', { timeout: 10000 });
  };
  const alignments = (body) => JSON.parse(body).content.map((node) => node.attrs?.textAlign);
  // Pressed and let go as a person would, so a button that's being replaced under the pointer is never reached.
  const press = async (selector) => {
    const box = await window.locator(selector).boundingBox();
    await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await window.mouse.down();
    await window.waitForTimeout(90);
    await window.mouse.up();
  };

  await window.click('#mode-records');
  await window.waitForSelector('.record-browser');
  await window.locator('#type-list .row-main', { hasText: 'Thing' }).click();

  // Just opened, nothing is saved, and the alignment is on the page.
  const before = await stored('Lantern');
  await open('Lantern');
  await window.waitForTimeout(SAVE_WAIT);
  assert.equal(await saves(), 0, 'opening a record saves nothing');
  assert.equal(await label(), 'Saved');
  assert.deepEqual(await stored('Lantern'), before);
  const shown = () => window.$$eval('.record-notes-text p', (lines) => lines.map((line) => getComputedStyle(line).textAlign));
  assert.deepEqual((await shown()).sort(), ['center', 'right']);

  // Typing in either box keeps its alignment.
  await window.locator('.author-notes .ProseMirror').click();
  await window.keyboard.press('End');
  await window.keyboard.type(' Still.');
  await window.locator('.print-notes-host .ProseMirror').click();
  await window.keyboard.press('End');
  await window.keyboard.type(' Also.');
  await until(window, async (id) => {
    const { notes, printNotes } = await window.storyTracker.getRecord(id);
    return notes.includes('Still.') && printNotes.includes('Also.');
  }, ids.Lantern);
  await settled();
  const typed = await stored('Lantern');
  assert.deepEqual([alignments(typed.notes), alignments(typed.printNotes)], [['center'], ['right']]);

  // Locking it saves that once, and nothing more follows.
  let count = await saves();
  await window.check('#canon-lock');
  await window.waitForSelector('#edit-anyway');
  await window.waitForTimeout(SAVE_WAIT);
  assert.equal(await saves(), count + 1, 'the lock itself, once');
  assert.equal(await label(), 'Saved');
  assert.equal(await message(), '');
  await back();

  // Opened while locked: nothing is asked of the app, and nothing is said.
  count = await saves();
  const locked = await stored('Lantern');
  await open('Lantern');
  await window.waitForTimeout(SAVE_WAIT);
  assert.equal(await saves(), count, 'a locked record isn’t saved by opening it');
  assert.equal(await label(), 'Saved');
  assert.equal(await message(), '');
  assert.deepEqual(await stored('Lantern'), locked);

  // “Edit anyway” can be clicked. It saves nothing by itself, and what's typed after it is saved.
  asked.length = 0;
  await press('#edit-anyway');
  await window.waitForSelector('#edit-anyway', { state: 'detached', timeout: 5000 });
  assert.equal(asked.length, 1);
  assert.match(asked[0], /under canon lock\. Change it anyway\?/);
  await window.waitForTimeout(SAVE_WAIT);
  assert.equal(await saves(), count);
  await window.fill('.record-title', 'Brass lantern');
  await settled();
  assert.deepEqual([(await stored('Lantern')).title, (await stored('Lantern')).locked], ['Brass lantern', true]);
  await back();

  // Locked from somewhere else while the page is open: one refusal, and the page locks and says the change isn't saved.
  await open('Rope');
  await window.evaluate((id) => window.storyTracker.saveRecord({ id, locked: true }), ids.Rope);
  count = await saves();
  await window.fill('.record-title', 'Long rope');
  await window.waitForSelector('#edit-anyway', { timeout: 15000 });
  await window.waitForTimeout(SAVE_WAIT);
  assert.equal(await saves(), count + 1, 'refused once, and not asked again');
  assert.equal(await label(), 'Not saved');
  assert.match(await message(), /Canon lock: “Rope” is locked/);
  assert.equal(await window.isChecked('#canon-lock'), true);
  assert.equal((await stored('Rope')).title, 'Rope');
  await press('#edit-anyway');
  await settled();
  assert.equal(await label(), 'Saved');
  assert.equal((await stored('Rope')).title, 'Long rope', 'what was refused is saved once the author says yes');
  await back();

  // The same, with the lock taken off in place of “Edit anyway”.
  await window.evaluate((id) => window.storyTracker.saveRecord({ id, locked: false, confirmLocked: true }), ids.Rope);
  await open('Long rope');
  await window.evaluate((id) => window.storyTracker.saveRecord({ id, locked: true }), ids.Rope);
  await window.fill('.record-title', 'Short rope');
  await window.waitForSelector('#edit-anyway', { timeout: 15000 });
  await window.uncheck('#canon-lock');
  await until(window, async (id) => (await window.storyTracker.getRecord(id)).record.title === 'Short rope', ids.Rope);
  await settled();
  assert.deepEqual([(await stored('Rope')).locked, await label()], [false, 'Saved']);
  await back();

  // The lock screen has no bar above it, and still fills the window, tall or short.
  await window.evaluate(async () => {
    await window.storyTracker.makeRecovery();
    await window.storyTracker.setPassword({ password: 'a long enough password' });
    await window.storyTracker.closeProject();
    localStorage.clear();
  });
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');
  await window.locator('.project-open').first().click();
  await window.waitForSelector('#lock-password');
  for (const size of [{ width: 1200, height: 800 }, { width: 1024, height: 1000 }, { width: 640, height: 480 }]) {
    await window.setViewportSize(size);
    await window.waitForFunction((wanted) => window.innerHeight === wanted, size.height);
    for (const view of ['password', 'forgot']) {
      if (view === 'forgot') await window.click('#lock-forgot');
      const place = await window.evaluate(() => {
        const screen = document.querySelector('.home');
        screen.scrollTop = 0;
        const box = screen.getBoundingClientRect();
        const card = document.querySelector('.home-card').getBoundingClientRect();
        const top = card.top;
        screen.scrollTop = screen.scrollHeight;
        return { top: box.top, bottom: box.bottom, height: window.innerHeight, cardTop: top, cardEnd: document.querySelector('.home-card').getBoundingClientRect().bottom, page: document.documentElement.scrollHeight };
      });
      const where = `${view}, ${size.width}x${size.height}: ${JSON.stringify(place)}`;
      assert.ok(Math.abs(place.top) < 1 && Math.abs(place.bottom - place.height) < 1, `fills the window, ${where}`);
      // Where the card is taller than the window, all of it can still be scrolled to.
      assert.ok(place.cardTop >= 0 && place.cardEnd <= place.height + 1 && place.page <= place.height + 1, `the whole card can be reached, ${where}`);
      if (view === 'forgot') await window.click('#lock-back-password');
    }
  }

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('record lock e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
