'use strict';
// A book folder that has moved or been renamed, in the real app with a made-up book: it is found again by its book id, offered and not
// used until the person says yes, and one that isn't found can be chosen by hand, but never another book's.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WORDS } = require('../../src/shared/book-folder-words');
const { makeMarker } = require('../../src/main/core/book-folder/marker');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-bookfolder-moved-e2e-'));
const profile = path.join(work, 'profile');
const home = path.join(work, 'home');
const parent = path.join(work, 'Books');
const PASSWORD = 'seven silver spoons';
const TITLE = 'The Quillon Chronicle';
fs.mkdirSync(parent);
fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });

const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
const savedPath = (id) => JSON.parse(fs.readFileSync(path.join(profile, 'library', 'book-folder.json'), 'utf8')).projects[id]?.folder;
// RTST_SHOTS=<folder> keeps a picture of each window, to look at.
const shot = (window, name) => (process.env.RTST_SHOTS ? window.screenshot({ path: path.join(process.env.RTST_SHOTS, `book-folder-${name}.png`) }) : null);
const choose = (app, folder) => app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, folder);

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    // A made-up home, so the search looks only at made-up folders. Not on a Mac: Electron there does not start properly with another HOME.
    env: { ...process.env, RTST_USER_DATA: profile, USERPROFILE: home, ...(process.platform === 'linux' ? { HOME: home } : {}) },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('body[data-state="ready"]');
  await window.fill('#new-title', TITLE);
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  await window.keyboard.type('Zephyrine counted the lamps twice before dawn.');
  await menu(app, 'security');
  await window.waitForSelector('#security[open]');
  await window.fill('#new-password', PASSWORD);
  await window.fill('#new-password-again', PASSWORD);
  await window.click('#security-next');
  await window.waitForSelector('#recovery-key');
  await app.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, path.join(work, 'recovery.txt'));
  await window.click('#recovery-file');
  await window.waitForFunction(() => document.querySelector('#recovery-note').textContent.startsWith('Saved'));
  await window.check('#recovery-saved');
  await window.click('#recovery-continue');
  await window.waitForSelector('#security-done');
  await window.click('#security-done');
  await window.waitForFunction(() => !document.querySelector('#security[open]'));

  // Turn it on.
  await menu(app, 'book-folder');
  await window.waitForSelector('#book-folder-password');
  await choose(app, parent);
  await window.fill('#book-folder-password', PASSWORD);
  await window.click('#book-folder-new');
  await window.waitForSelector('#book-folder-path');
  const folder = path.join(parent, TITLE);
  const id = fs.readFileSync(path.join(folder, 'recon-book.json'), 'utf8').match(/"bookId":\s*"([^"]+)"/)[1];
  assert.equal(savedPath(id), folder);
  await window.click('#book-folder-close');

  // Renamed: it is found beside where it was, offered, and not used until yes. Not now changes nothing.
  const renamed = path.join(parent, 'A better name');
  fs.renameSync(folder, renamed);
  await menu(app, 'book-folder');
  await window.waitForSelector('#book-folder-found', { timeout: 20000 });
  assert.equal(await window.textContent('#book-folder-found'), WORDS.foundOne(renamed));
  assert.equal(await window.textContent('#book-folder-paused'), WORDS.paused);
  await shot(window, 'found');
  assert.equal(savedPath(id), folder, 'offered and not used');
  await window.click('#book-folder-not-now');
  await window.waitForFunction(() => !document.querySelector('#book-folder'));
  assert.equal(savedPath(id), folder, 'Not now changes nothing');
  assert.equal(fs.existsSync(folder), false, 'and nothing is made at the old place');

  // The room says so quietly when the book is opened, and the window offers it again; this time yes.
  await menu(app, 'book-folder');
  await window.waitForSelector('#book-folder-found-use', { timeout: 20000 });
  const before = fs.readFileSync(path.join(renamed, 'story', fs.readdirSync(path.join(renamed, 'story')).find((name) => name.endsWith('.rtstory'))));
  await window.click('#book-folder-found-use');
  await window.waitForSelector('#book-folder-path');
  assert.match(await window.textContent('#book-folder-path'), /A better name/);
  assert.equal(savedPath(id), renamed);
  assert.match(await window.textContent('#book-folder-resumed'), /Copies have started again/);
  assert.equal(fs.existsSync(path.join(renamed, 'story', 'book.rtbook')), true);
  assert.ok(before.length > 0);
  await window.click('#book-folder-close');

  // Moved somewhere nobody looks: nothing found, so the person chooses it, and another book's folder is refused.
  const faraway = path.join(work, 'a long way', 'away', 'down', 'here', 'Book');
  fs.mkdirSync(path.dirname(faraway), { recursive: true });
  fs.renameSync(renamed, faraway);
  await menu(app, 'book-folder');
  await window.waitForSelector('#book-folder-none', { timeout: 20000 });
  assert.equal(await window.textContent('#book-folder-none'), WORDS.foundNone);
  await shot(window, 'none');
  const stranger = path.join(work, 'Not mine');
  fs.mkdirSync(path.join(stranger, 'story'), { recursive: true });
  fs.writeFileSync(path.join(stranger, 'recon-book.json'), makeMarker({ bookId: 'a-different-book', title: 'The Brindle Tide Table', createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z' }).text);
  await choose(app, stranger);
  await window.click('#book-folder-find-choose');
  await window.waitForFunction(() => !document.querySelector('#book-folder-error').hidden);
  assert.equal(await window.textContent('#book-folder-error'), WORDS.movedOther('The Brindle Tide Table'));
  assert.equal(savedPath(id), renamed, 'another book’s folder is never adopted');
  await choose(app, faraway);
  await window.click('#book-folder-find-choose');
  await window.waitForSelector('#book-folder-chosen');
  await window.click('#book-folder-chosen-use');
  await window.waitForSelector('#book-folder-path');
  assert.equal(savedPath(id), faraway);

  // Turned off from the missing state: nothing is deleted.
  fs.renameSync(faraway, path.join(work, 'gone-again'));
  await menu(app, 'book-folder');
  await window.waitForSelector('#book-folder-none', { timeout: 20000 });
  await window.click('#book-folder-off');
  await window.waitForSelector('#book-folder-off-done');
  assert.equal(savedPath(id), undefined);
  assert.equal(fs.existsSync(path.join(work, 'gone-again', 'recon-book.json')), true);
  assert.deepEqual(errors, []);
  await app.close();
  for (const file of fs.readdirSync(work, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath ?? entry.path, entry.name))) {
    assert.equal(fs.readFileSync(file).includes(Buffer.from(PASSWORD)), false, path.relative(work, file));
  }
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('book folder moved e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
