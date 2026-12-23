'use strict';
// Closing never loses work, in the real app: a save that fails keeps the app open, and what is being typed is saved on the way out.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tool = require('./tool.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-close-'));
const profile = path.join(work, 'profile');

const launch = async (profile) => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile },
  });
  const window = await app.firstWindow();
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  return { app, window };
};

const saved = (window) => window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });
const typeOnPage = async (window, text) => {
  await window.click('.ProseMirror');
  await window.keyboard.press('ControlOrMeta+End');
  await window.keyboard.type(text);
};
const closeWindow = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
const quit = (app) => app.evaluate(({ app: running }) => { setImmediate(() => running.quit()); });
const open = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
const told = (app) => app.evaluate(() => globalThis.told.splice(0));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pageText = (window) => window.textContent('.ProseMirror');

(async () => {
  let { app, window } = await launch(profile);
  await window.fill('#new-title', 'Closing Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await typeOnPage(window, 'The first line.');
  await saved(window);

  // Saving stops working, as with a full disk. Neither closing the window nor Quit may lose what was typed.
  await app.evaluate(({ ipcMain, dialog }) => {
    globalThis.told = [];
    dialog.showMessageBox = async (...args) => { globalThis.told.push(args.at(-1)); return { response: 0 }; };
    globalThis.realSave = ipcMain._invokeHandlers.get('chapter:save');
    ipcMain.removeHandler('chapter:save');
    ipcMain.handle('chapter:save', () => { throw new Error('The disk is full.'); });
  });
  await typeOnPage(window, ' Not to be lost.');
  for (const way of [closeWindow, quit]) {
    await way(app);
    await pause(1500);
    assert.equal(await open(app), 1, `${way.name} closed the app though the save failed`);
    const [message] = await told(app);
    assert.match(message.detail, /disk is full/);
    assert.equal(await pageText(window), 'The first line. Not to be lost.');
  }

  // Once it can save again, closing saves and closes.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('chapter:save');
    ipcMain.handle('chapter:save', globalThis.realSave);
  });
  await typeOnPage(window, ' And the end.');
  let gone = app.waitForEvent('close');
  const shut = window.waitForEvent('close');
  await closeWindow(app);
  await shut;
  // On a Mac closing the last window leaves the app running, so it is quit once the window has gone.
  if (process.platform === 'darwin') await quit(app);
  await gone;

  // A comment being changed, with the cursor still in its box, is saved by closing too.
  ({ app, window } = await launch(profile));
  await window.waitForSelector('.ProseMirror');
  assert.equal(await pageText(window), 'The first line. Not to be lost. And the end.');
  await window.click('.ProseMirror');
  await window.keyboard.press('ControlOrMeta+a');
  await window.click('.add-comment');
  await window.fill('.comment-box', 'A first thought');
  await window.click('.comment-save');
  await saved(window);
  await window.fill('.comment-text', 'A second thought');
  gone = app.waitForEvent('close');
  await quit(app);
  await gone;

  ({ app, window } = await launch(profile));
  await window.waitForSelector('.comment-text');
  assert.equal(await window.inputValue('.comment-text'), 'A second thought');
  // Something typed in a dialog is asked about before Esc, Cancel or closing the window throws it away.
  const jot = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'jot-idea'));
  const asked = () => window.waitForSelector('#discard-typed[open]');
  const keep = async () => {
    await window.click('#discard-typed-no');
    await window.waitForSelector('#discard-typed', { state: 'detached' });
    assert.equal(await window.inputValue('#idea-title'), 'A half-typed idea');
  };
  await jot();
  await window.waitForSelector('#jot-idea[open]');
  await window.keyboard.press('Escape');
  await window.waitForSelector('#jot-idea', { state: 'detached' }); // Nothing typed, so nothing to ask.
  await jot();
  await window.fill('#idea-title', 'A half-typed idea');
  await window.keyboard.press('Escape');
  await asked();
  await keep();
  await window.click('#idea-cancel');
  await asked();
  await keep();
  await app.evaluate(({ dialog }) => {
    globalThis.told = [];
    dialog.showMessageBox = async (...args) => { globalThis.told.push(args.at(-1)); return { response: 0 }; };
  });
  await closeWindow(app);
  await asked();
  assert.equal(await open(app), 1);
  await keep();
  assert.deepEqual(await told(app), [], 'asking about a dialog was reported as a failed save');
  // A quit is still a quit once the words are thrown away. A Mac stays running when its last window goes, which would show a
  // window that closed by itself, without the save, so this behaves like one on every system.
  await app.evaluate(({ app: running }) => {
    running.removeAllListeners('window-all-closed');
    running.on('window-all-closed', () => {});
  });
  await quit(app);
  await asked();
  gone = app.waitForEvent('close');
  await window.click('#discard-typed-yes');
  await gone;
  fs.rmSync(work, { recursive: true, force: true });
  console.log('close e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
