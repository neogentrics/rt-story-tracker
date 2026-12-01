// Locking a password project while the app is doing something else: waiting for the author to choose a file, or working on the
// project. In the real app. The system's file dialogs are stood in for, so the test can leave one up and answer it when it likes.
// For work that takes a while, the app really attaches a file, and the reading of that file is held until the test lets it finish.
// The window's clock is the test's to move, for the lock after idle time.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-lock-jobs-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };
const PASSWORD = 'nine quiet lanterns';
const SIZE = /^(\d+)x(\d+)$/.exec(process.env.RTST_WINDOW_SIZE ?? '');
const WAITING = 'This project will lock as soon as the app has finished what it’s doing.';

const breathe = (milliseconds) => new Promise((done) => { setTimeout(done, milliseconds); });

(async () => {
  const small = path.join(work, 'small.txt');
  const slow = path.join(work, 'slow.txt');
  fs.writeFileSync(small, 'A small file.');
  fs.writeFileSync(slow, 'A file that takes a while.');

  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize(SIZE ? { width: Number(SIZE[1]), height: Number(SIZE[2]) } : { width: 1200, height: 800 });
  // The clock goes in before the app's own scripts run, so the timer that watches for an idle app runs by it.
  await window.clock.install();
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');

  await app.evaluate(({ dialog }) => {
    const choosing = (globalThis.choosing = { up: [] });
    const ask = () => new Promise((resolve) => { choosing.up.push(resolve); });
    dialog.showSaveDialog = ask;
    dialog.showOpenDialog = ask;
    dialog.showMessageBox = async () => ({ response: 0 });
  });
  await app.evaluate((_electron, file) => {
    const files = process.mainModule.require('node:fs');
    const { PassThrough } = process.mainModule.require('node:stream');
    const real = files.createReadStream;
    const reading = (globalThis.reading = { held: [] });
    files.createReadStream = function createReadStream(from, ...rest) {
      if (from !== file) return real.call(this, from, ...rest);
      const stream = new PassThrough();
      stream.write('The first half. ');
      reading.held.push(() => stream.end('The rest.'));
      return stream;
    };
  }, slow);

  // The app's own answer to saving a chapter, with a way to hold it back for a while.
  await app.evaluate(({ ipcMain }) => {
    const real = ipcMain._invokeHandlers.get('chapter:save');
    if (!real) throw new Error('the chapter:save handler was not found');
    const saving = (globalThis.saving = { hold: false, held: [] });
    ipcMain._invokeHandlers.set('chapter:save', async (event, input) => {
      if (saving.hold) await new Promise((resolve) => { saving.held.push(resolve); });
      return real(event, input);
    });
  });

  const eventually = async (check, what, timeout = 15000) => {
    const end = Date.now() + timeout;
    while (!(await check())) {
      if (Date.now() > end) throw new Error(`Not so after ${timeout}ms: ${what}`);
      await breathe(100);
    }
  };
  const chooserUp = () => eventually(() => app.evaluate(() => globalThis.choosing.up.length === 1), 'a file dialog is up');
  const choose = (answer) => app.evaluate((_electron, value) => { globalThis.choosing.up.shift()(value); }, answer);
  const working = () => eventually(() => app.evaluate(() => globalThis.reading.held.length === 1), 'the file is being attached');
  const finishWork = () => app.evaluate(() => { globalThis.reading.held.shift()(); });
  const menu = (command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
  // What the system says when the computer is locked, or going to sleep.
  const computer = (event) => app.evaluate(({ powerMonitor }, name) => { powerMonitor.emit(name); }, event);
  const ASK = { 'File, Lock Project': () => menu('lock'), 'the computer locking': () => computer('lock-screen'), 'the computer sleeping': () => computer('suspend') };
  const askers = Object.entries(ASK);

  await window.fill('#new-title', 'Lock jobs');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.evaluate(() => { window.made = window.storyTracker.addAttachments(document.querySelector('#chapter-list .row').dataset.id); });
  await chooserUp();
  await choose({ canceled: false, filePaths: [small] });
  const made = await window.evaluate(async (password) => {
    await window.made;
    const api = window.storyTracker;
    const chapterId = document.querySelector('#chapter-list .row').dataset.id;
    const type = await api.createRecordType({ title: 'Thing', fields: [] });
    await api.createRecord({ typeId: type.id, title: 'Lantern' });
    const attachmentId = (await api.listAttachments(chapterId))[0].id;
    await api.saveSettings({ lockAfter: 5 });
    await api.makeRecovery();
    await api.setPassword({ password, label: 'Lock jobs' });
    await api.closeProject();
    localStorage.clear();
    return { chapterId, typeId: type.id, attachmentId };
  }, PASSWORD);
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');

  const open = async () => {
    if (!(await window.locator('#lock-password').count())) await window.locator('.project-open').first().click();
    await window.fill('#lock-password', PASSWORD);
    await window.click('#lock-open');
    await window.waitForSelector('#chapter-list .row', { timeout: 30000 });
    await window.waitForSelector('.ProseMirror');
  };
  const locked = () => window.evaluate(() => Boolean(document.querySelector('#lock-screen')) && !document.querySelector('.ProseMirror, .record-page'));
  const waitLocked = (what) => eventually(locked, `locked: ${what}`, 8000);
  const message = () => window.evaluate(() => {
    const shown = document.querySelector('.room-message');
    return shown && !shown.hidden ? shown.textContent : '';
  });
  const staysOpen = async (what, milliseconds = 2500) => {
    await breathe(milliseconds);
    assert.equal(await locked(), false, `still open: ${what}`);
  };
  // Starts something in the window, and keeps how it ends.
  const begin = (call, args = []) => window.evaluate(([name, values]) => {
    window.job = window.storyTracker[name](...values).then((value) => ['ok', value ?? null], (error) => ['failed', error.message]);
  }, [call, args]);
  const ended = () => window.evaluate(() => window.job);
  const attachments = () => window.evaluate(async (id) => (await window.storyTracker.listAttachments(id)).length, made.chapterId);
  const stored = () => window.evaluate(async (id) => (await window.storyTracker.loadChapter(id)).body, made.chapterId);
  const confirmPassword = () => window.evaluate((password) => window.storyTracker.confirmPassword(password), PASSWORD);
  const typeAtEnd = async (words) => {
    await window.locator('.ProseMirror').first().click();
    await window.keyboard.press('ControlOrMeta+End');
    await window.keyboard.type(words);
  };

  await open();
  assert.equal(await attachments(), 1);

  // Every job that waits for a file or a folder to be chosen. The project locks while the dialog is still up, and what's chosen
  // afterwards isn't done: not while it's locked, and not once it has been opened again.
  const out = (name) => path.join(work, name);
  fs.mkdirSync(out('everything'));
  const chooserJobs = [
    { name: 'Export', pass: true, call: 'runExport', args: [{ scope: 'chapter', id: made.chapterId, format: 'txt' }], answer: { filePath: out('export.txt') }, nothing: null },
    { name: 'Export everything', pass: true, call: 'exportEverything', args: [], answer: { filePaths: [out('everything')] }, nothing: null },
    { name: 'Save a copy of this project', call: 'exportProject', args: [], answer: { filePath: out('copy.rtstory') }, nothing: null },
    { name: 'Add attachments', call: 'addAttachments', args: [made.chapterId], answer: { filePaths: [small] }, nothing: 0 },
    { name: 'Save a copy of an attachment', pass: true, call: 'saveAttachment', args: [made.attachmentId], answer: { filePath: out('saved.txt') }, nothing: null },
    { name: 'Save records as a PDF', pass: true, call: 'printRecords', args: [{ typeId: made.typeId, save: true }], answer: { filePath: out('records.pdf') }, nothing: null },
  ];
  let turn = 0;
  for (const job of chooserJobs) {
    for (const afterReopening of [false, true]) {
      const [asked, ask] = askers[turn % askers.length];
      turn += 1;
      const what = `${job.name}, ${asked}, chosen ${afterReopening ? 'after opening again' : 'while locked'}`;
      if (job.pass) await confirmPassword();
      await begin(job.call, job.args);
      await chooserUp();
      await ask();
      await waitLocked(what);
      if (afterReopening) await open();
      await choose({ canceled: false, ...job.answer });
      assert.deepEqual(await ended(), ['ok', job.nothing], what);
      if (!afterReopening) await open();
      await breathe(300);
      assert.equal(await message(), '', `nothing said: ${what}`);
      assert.equal(await locked(), false, what);
    }
  }
  for (const name of ['export.txt', 'copy.rtstory', 'saved.txt', 'records.pdf']) assert.equal(fs.existsSync(out(name)), false, `${name} wasn’t written`);
  assert.deepEqual(fs.readdirSync(out('everything')), []);
  assert.equal(await attachments(), 1);

  // And with nothing in the way, a choice is carried out as before.
  await begin('addAttachments', [made.chapterId]);
  await chooserUp();
  await choose({ canceled: false, filePaths: [small] });
  assert.deepEqual(await ended(), ['ok', 1]);

  // While the app is working on the project, the lock waits for it, says so, and then happens. What's typed meanwhile is saved.
  let files = await attachments();
  for (const [asked, ask] of askers) {
    await begin('addAttachments', [made.chapterId]);
    await chooserUp();
    await choose({ canceled: false, filePaths: [slow] });
    await working();
    await ask();
    await eventually(async () => (await message()).includes(WAITING), `says it’s waiting: ${asked}`);
    await staysOpen(asked);
    // Typed at the last moment, before the page would save by itself.
    await typeAtEnd(` Typed while ${asked} waited.`);
    await finishWork();
    await waitLocked(`${asked}, once the work is done`);
    assert.deepEqual(await ended(), ['ok', 1], 'the work finished whole');
    assert.equal(await window.evaluate(() => document.querySelector('#lock-note')?.textContent ?? null), null);
    await open();
    files += 1;
    assert.equal(await attachments(), files, asked);
    assert.ok((await stored()).includes(`Typed while ${asked} waited.`), `saved: ${asked}`);
  }

  // Several requests while it waits make one lock.
  await begin('addAttachments', [made.chapterId]);
  await chooserUp();
  await choose({ canceled: false, filePaths: [slow] });
  await working();
  for (const [, ask] of askers) await ask();
  await staysOpen('three requests');
  await finishWork();
  await waitLocked('three requests');
  await open();
  await staysOpen('no second lock after opening again');
  files += 1;

  // A dialog left up doesn't hold the lock back, but work going on at the same time does.
  await begin('addAttachments', [made.chapterId]);
  await chooserUp();
  await choose({ canceled: false, filePaths: [slow] });
  await working();
  await window.evaluate((id) => { window.other = window.storyTracker.addAttachments(id); }, made.chapterId);
  await chooserUp();
  await computer('suspend');
  await staysOpen('work and a dialog');
  await finishWork();
  await waitLocked('the work is done and the dialog is still up');
  await choose({ canceled: false, filePaths: [small] });
  assert.equal(await window.evaluate(() => window.other), 0);
  await open();
  files += 1;
  assert.equal(await attachments(), files);

  // Time passes with nobody touching anything. The app looks at its clock when it does.
  const pass = async (minutes) => {
    await window.clock.fastForward(Math.round(minutes * 60000));
    await breathe(700);
  };
  const waitAttach = async () => {
    await begin('addAttachments', [made.chapterId]);
    await chooserUp();
    await choose({ canceled: false, filePaths: [slow] });
    await working();
  };

  // The lock after idle time: a dialog doesn't hold it back.
  await begin('addAttachments', [made.chapterId]);
  await chooserUp();
  await pass(5.5);
  await waitLocked('idle, with a dialog up');
  await choose({ canceled: true, filePaths: [] });
  await open();

  // Work holds it back, and if the author has come back by the time the work is done, it doesn't lock them out.
  await waitAttach();
  await pass(5.5);
  assert.equal(await locked(), false, 'idle, while working');
  assert.equal(await message(), '', 'the lock after idle time doesn’t announce itself');
  await window.mouse.move(200, 200);
  await window.mouse.move(260, 240);
  await finishWork();
  await ended();
  await pass(0.5);
  await staysOpen('the author came back');
  await pass(5.5);
  await waitLocked('idle again');
  await open();
  files += 1;

  // Nobody came back: it locks at the app's next look.
  await waitAttach();
  await pass(5.5);
  assert.equal(await locked(), false);
  await finishWork();
  await ended();
  await pass(0.5);
  await waitLocked('idle, once the work is done');
  await open();
  files += 1;

  // The computer locking while the idle lock is trying is still kept.
  await waitAttach();
  await pass(5.5);
  await computer('lock-screen');
  await eventually(async () => (await message()).includes(WAITING), 'says it’s waiting');
  await window.mouse.move(300, 300);
  await finishWork();
  await waitLocked('kept, though the author moved');
  await open();
  files += 1;
  assert.equal(await attachments(), files);

  // The same when it arrives while the idle lock is still saving, and so joins it.
  await waitAttach();
  await app.evaluate(() => { globalThis.saving.hold = true; });
  await typeAtEnd(' Held back.');
  // Long enough for the idle lock, with a save that doesn't answer yet.
  await window.clock.fastForward(5.5 * 60000);
  await eventually(() => app.evaluate(() => globalThis.saving.held.length === 1), 'the save is held');
  await eventually(async () => (await message()).includes('Saving your latest changes'), 'the idle lock is saving');
  await computer('suspend');
  await breathe(300);
  await app.evaluate(() => {
    globalThis.saving.hold = false;
    for (const resolve of globalThis.saving.held.splice(0)) resolve();
  });
  await eventually(async () => (await message()).includes(WAITING), 'kept, and says it’s waiting');
  await window.mouse.move(120, 160);
  await finishWork();
  await waitLocked('kept, having joined the idle lock');
  await open();
  files += 1;
  assert.equal(await attachments(), files);
  assert.ok((await stored()).includes('Held back.'));

  // Going to the library while a lock waits closes the project, and nothing locks later.
  await waitAttach();
  await computer('suspend');
  await eventually(async () => (await message()).includes(WAITING), 'says it’s waiting');
  await menu('library');
  await window.waitForSelector('.project-open');
  await finishWork();
  await ended();
  await breathe(2500);
  assert.equal(await window.locator('#lock-screen').count(), 0);
  assert.equal(await window.locator('.project-open').count(), 1);

  await until(window, async () => (await window.storyTracker.listProjects()).length === 1);
  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('lock jobs: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
