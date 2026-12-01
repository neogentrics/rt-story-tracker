// Locking a password project when saving doesn't finish. In the real app, with the app's own answers to saving held back, made to
// fail or slowed down. A lock waits for saving, but never forever. It takes the real time limit, so this suite waits it out.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');
const { LAST_SAVE_MS, LOCK_WAIT_MS, RETRY_MS } = require('../../src/shared/saver');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-lock-wait-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };
const PASSWORD = 'nine quiet lanterns';
const SIZE = /^(\d+)x(\d+)$/.exec(process.env.RTST_WINDOW_SIZE ?? '');

const SAVED_ANYWAY = 'Saving didn’t finish in time, so the project was locked. What was on the page was saved as it locked.';
const MAYBE_UNSAVED = 'Saving didn’t finish in time, so the project was locked anyway. Your latest changes may not be saved. When you open it, check what you were working on.';
const SAVING = 'Saving your latest changes before locking…';

const breathe = (milliseconds) => new Promise((done) => { setTimeout(done, milliseconds); });

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize(SIZE ? { width: Number(SIZE[1]), height: Number(SIZE[2]) } : { width: 1200, height: 800 });

  await window.fill('#new-title', 'Lock wait');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('#add-chapter');
  await window.waitForFunction(() => document.querySelector('#chapter-title').value === 'Chapter 2');
  const [first, second] = await window.$$eval('#chapter-list .row', (rows) => rows.map((row) => row.dataset.id));
  const recordId = await window.evaluate(async (password) => {
    const api = window.storyTracker;
    const type = await api.createRecordType({ title: 'Thing', fields: [] });
    const made = await api.createRecord({ typeId: type.id, title: 'Lantern' });
    await api.makeRecovery();
    await api.setPassword({ password, label: 'Lock wait' });
    return made.id ?? made.record.id;
  }, PASSWORD);
  await window.evaluate(async () => { await window.storyTracker.closeProject(); localStorage.clear(); });
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');

  // The app's own answers to saving, with a way to hold them back. `how` says what happens to each, by what's being saved.
  await app.evaluate(({ ipcMain }) => {
    const saving = (globalThis.saving = { how: {}, count: 0, held: [] });
    for (const channel of ['chapter:save', 'records:save']) {
      const real = ipcMain._invokeHandlers.get(channel);
      if (!real) throw new Error(`the ${channel} handler was not found`);
      ipcMain._invokeHandlers.set(channel, async (event, input) => {
        saving.count += 1;
        let how = saving.how[input.id] ?? 'pass';
        if (how === 'hold-one') {
          saving.how[input.id] = 'pass';
          how = 'hold';
        }
        if (how === 'hold') return new Promise((resolve) => { saving.held.push(resolve); });
        if (how === 'fail') return { ok: false, error: 'The disk is full.' };
        if (how === 'slow') await new Promise((resolve) => { setTimeout(resolve, 3000); });
        // The page changes again before every answer, so it's never done saving.
        if (how === 'restless') await event.sender.executeJavaScript('window.changeAgain()');
        const answer = await real(event, input);
        if (answer.ok) saving.answer = answer;
        return answer;
      });
    }
  });
  const how = (id, what) => app.evaluate((_electron, [one, value]) => { globalThis.saving.how[one] = value; }, [id, what]);
  const saves = () => app.evaluate(() => globalThis.saving.count);
  // The held saves answer at last, long after nobody should care: that they failed, or that all went well.
  const release = ({ well = false } = {}) => app.evaluate((_electron, fine) => {
    const { saving } = globalThis;
    for (const resolve of saving.held.splice(0)) resolve(fine ? saving.answer : { ok: false, error: 'Too late.' });
    saving.how = {};
  }, well);
  const menu = (command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
  // What the system says when the computer is locked, or going to sleep.
  const computer = (event) => app.evaluate(({ powerMonitor }, name) => { powerMonitor.emit(name); }, event);
  const lockNowButton = async () => {
    await window.evaluate(() => document.querySelector('.security-button').click());
    await window.click('#security-lock-now');
  };

  const open = async () => {
    if (!(await window.locator('#lock-password').count())) await window.locator('.project-open').first().click();
    await window.fill('#lock-password', PASSWORD);
    await window.click('#lock-open');
    await window.waitForSelector('#chapter-list .row', { timeout: 30000 });
    await window.waitForSelector('.ProseMirror');
  };
  const openChapter = async (title) => {
    await window.locator('#chapter-list .row-main', { hasText: title }).first().click();
    await window.waitForFunction((wanted) => document.querySelector('#chapter-title').value === wanted, title);
  };
  const typeAtEnd = async (words, page = window.locator('.ProseMirror').first()) => {
    await page.click();
    await window.keyboard.press('ControlOrMeta+End');
    await window.keyboard.type(words);
  };
  const stored = (id) => window.evaluate(async (one) => (await window.storyTracker.loadChapter(one)).body, id);
  const locked = () => window.evaluate(() => Boolean(document.querySelector('#lock-screen')) && !document.querySelector('.ProseMirror, .record-page'));
  const note = () => window.evaluate(() => document.querySelector('#lock-note')?.textContent ?? null);
  // Asks for a lock, and says how long it took. `after` runs once the wait has been going for two seconds.
  const lockTakes = async (ask, after) => {
    const started = Date.now();
    await ask();
    if (after) {
      await breathe(2000);
      await after();
    }
    await window.waitForSelector('#lock-screen', { timeout: LOCK_WAIT_MS + LAST_SAVE_MS + 10000 });
    assert.ok(await locked(), 'nothing of the project is left on screen');
    return Date.now() - started;
  };
  // Nothing more is asked to be saved, over longer than a failed save waits before trying again.
  const quiet = async (when) => {
    const before = await saves();
    await breathe(RETRY_MS + 1500);
    assert.equal(await saves(), before, `no save after ${when}`);
  };

  await open();

  // Saving that works: the lock doesn't wait, and has nothing to say.
  await openChapter('Chapter 1');
  await typeAtEnd('Quick words.');
  const quick = await lockTakes(() => menu('lock'));
  assert.ok(quick < 4000, `locked at once, not after ${quick}ms`);
  assert.equal(await note(), null);
  await open();
  assert.match(await stored(first), /Quick words\./);

  // Slow saving is waited for, and the writer is told what's going on.
  await openChapter('Chapter 1');
  await how(first, 'slow');
  await typeAtEnd(' Slow words.');
  await lockTakes(() => computer('lock-screen'), async () => {
    assert.equal((await window.textContent('.room-message span')).trim(), SAVING);
  });
  assert.equal(await note(), null);
  await release();
  await open();
  assert.match(await stored(first), /Slow words\./);

  // Saving that fails keeps the project open and says why. Once it can be saved, it is, without another word being typed.
  await openChapter('Chapter 1');
  await how(first, 'fail');
  await typeAtEnd(' Words for later.');
  await menu('lock');
  await until(window, () => /^Stayed open, because your latest changes aren’t saved yet: The disk is full\./.test(document.querySelector('.room-message')?.textContent ?? ''));
  assert.equal(await locked(), false);
  assert.equal(await window.textContent('.page-footer .save-state'), 'Couldn’t save. Trying again…');
  await how(first, 'pass');
  await until(window, async (id) => (await window.storyTracker.loadChapter(id)).body.includes('Words for later.'), first);
  await lockTakes(() => menu('lock'));
  assert.equal(await note(), null);
  await open();
  assert.match(await stored(first), /Words for later\./);

  // One save that doesn't answer. The lock waits its limit, tries once more, which works, and locks. Asked by the Lock now button.
  // Meanwhile the writer asks for the library, which waits for the same save.
  await openChapter('Chapter 1');
  await how(first, 'hold-one');
  await typeAtEnd(' Held once.');
  let waited = await lockTakes(lockNowButton, async () => {
    assert.equal(await locked(), false, 'it gives saving its time first');
    assert.equal((await window.textContent('.room-message span')).trim(), SAVING);
    await window.click('#open-library');
  });
  assert.ok(waited >= LOCK_WAIT_MS - 500 && waited < LOCK_WAIT_MS + LAST_SAVE_MS + 4000, `after the limit, not ${waited}ms`);
  assert.equal(await note(), SAVED_ANYWAY);
  assert.equal(await window.getAttribute('#lock-note', 'role'), 'alert');
  assert.ok(await window.isVisible('#lock-password'), 'the way back in is there too');
  await quiet('locking while a save was held');
  await open();
  assert.match(await stored(first), /Held once\./);
  // Only now does the held save answer, and well. What waited for it was dropped with the lock: the project stays open.
  await release({ well: true });
  await breathe(2000);
  assert.ok(await window.isVisible('.ProseMirror'), 'still in the project');
  assert.equal(await window.isVisible('.room-message'), false, 'with nothing said about before the lock');
  await quiet('a held save answered late');

  // The next lock has nothing to say.
  await lockTakes(() => menu('lock'));
  assert.equal(await note(), null);
  await open();

  // Two pages side by side. The first one's saves never answer, and nor does the second one's own save. The first is saved first,
  // so a lock that took the pages in turn would never get to the second. The last try is made for both at once, and saves it.
  await openChapter('Chapter 1');
  await window.locator('#chapter-list .row', { hasText: 'Chapter 2' }).hover();
  await window.click('[aria-label="Open Chapter 2 beside"]');
  await window.waitForFunction(() => document.querySelectorAll('.ProseMirror').length === 2);
  const before = await stored(first);
  await how(first, 'hold');
  await how(second, 'hold-one');
  await typeAtEnd(' Never lands.', window.locator('.ProseMirror').nth(0));
  await typeAtEnd(' Beside it.', window.locator('.ProseMirror').nth(1));
  // Both pages have tried to save by themselves, and neither has had an answer.
  await breathe(3500);
  assert.doesNotMatch(await stored(second), /Beside it\./);
  waited = await lockTakes(() => computer('suspend'));
  assert.ok(waited >= LOCK_WAIT_MS - 500, `${waited}ms`);
  assert.equal(await note(), MAYBE_UNSAVED);
  await release();
  await quiet('locking with a page that couldn’t be saved');
  await open();
  assert.equal(await stored(first), before, 'what couldn’t be saved isn’t');
  assert.match(await stored(second), /Beside it\./);
  await quiet('opening it again');
  assert.equal(await stored(first), before, 'and nothing from before writes over it later');

  // A page that's never done: every save works, but something has always changed by the time it has. The lock is asked for three
  // times over, and locks once.
  await openChapter('Chapter 1');
  await window.evaluate(() => {
    const { editor } = document.querySelector('.ProseMirror');
    let there = false;
    window.changeAgain = () => {
      const end = editor.state.doc.content.size - 1;
      editor.view.dispatch(there ? editor.state.tr.delete(end - 1, end) : editor.state.tr.insertText('~', end));
      there = !there;
    };
  });
  await how(first, 'restless');
  await typeAtEnd(' Restless words.');
  waited = await lockTakes(async () => {
    await menu('lock');
    await computer('lock-screen');
    await computer('suspend');
  });
  assert.ok(waited >= LOCK_WAIT_MS - 500, `${waited}ms`);
  assert.equal(await note(), SAVED_ANYWAY);
  await quiet('locking a page that was never done');
  assert.ok(await locked(), 'still the lock screen');
  assert.equal(await note(), SAVED_ANYWAY);
  await release();
  await open();
  assert.match(await stored(first), /Restless words\./);

  // A record page's saves never answer.
  await window.click('#mode-records');
  await window.waitForSelector('.record-browser');
  await window.locator('#type-list .row-main', { hasText: 'Thing' }).click();
  await window.locator('.record-row', { hasText: 'Lantern' }).click();
  await window.waitForSelector('.record-notes-text');
  await how(recordId, 'hold');
  await window.fill('.record-title', 'Brass lantern');
  await lockTakes(() => menu('lock'));
  assert.equal(await note(), MAYBE_UNSAVED);
  await release();
  await quiet('locking with a record that couldn’t be saved');
  await open();
  assert.equal(await window.evaluate(async (id) => (await window.storyTracker.getRecord(id)).record.title, recordId), 'Lantern');

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('lock wait e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
