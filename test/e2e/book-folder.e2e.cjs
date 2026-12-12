'use strict';
// The book folder in the real app, with a made-up book: asking for a password first, making the folder, the copies, the warning for a
// copy kept outside it, and turning it off. The password is searched for in every file at the end.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tool = require('./tool.cjs');
const { WORDS } = require('../../src/shared/book-folder-words');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-bookfolder-e2e-'));
const profile = path.join(work, 'profile');
const parent = path.join(work, 'Books');
const PASSWORD = 'seven silver spoons';
const TITLE = 'The Quillon Chronicle';
fs.mkdirSync(parent);

const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
const filesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
const poll = async (check, what) => {
  for (let tries = 0; tries < 100; tries += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${what}`);
};

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile },
  });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  await window.fill('#new-title', TITLE);
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  await window.keyboard.type('Zephyrine counted the lamps twice before dawn.');

  // No password: it says why, in the owner's words, and takes the person to the app's own way of setting one.
  await menu(app, 'book-folder');
  await window.waitForSelector('#book-folder[open]');
  assert.equal(await window.textContent('#book-folder-need-password'), WORDS.needPassword);
  assert.equal(await window.locator('#book-folder-new').count(), 0, 'nothing can be turned on yet');
  await window.click('#book-folder-set-password');
  await window.waitForSelector('#security[open]');
  await window.fill('#new-password', PASSWORD);
  await window.fill('#new-password-again', PASSWORD);
  await window.click('#security-next');
  await window.waitForSelector('#recovery-key');
  const keyFile = path.join(work, 'recovery.txt');
  await app.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, keyFile);
  await window.click('#recovery-file');
  await window.waitForFunction(() => document.querySelector('#recovery-note').textContent.startsWith('Saved'));
  await window.check('#recovery-saved');
  await window.click('#recovery-continue');
  await window.waitForSelector('#security-done');
  await window.click('#security-done');
  await window.waitForFunction(() => !document.querySelector('#security[open]'));

  // With a password: a wrong one makes nothing, the right one makes the folder.
  await menu(app, 'book-folder');
  await window.waitForSelector('#book-folder-password');
  await app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, parent);
  await window.fill('#book-folder-password', 'not the password');
  await window.click('#book-folder-new');
  await window.waitForFunction(() => !document.querySelector('#book-folder-error').hidden);
  assert.match(await window.textContent('#book-folder-error'), /That password isn’t right/);
  assert.deepEqual(fs.readdirSync(parent), []);
  await window.fill('#book-folder-password', PASSWORD);
  await window.click('#book-folder-new');
  await window.waitForSelector('#book-folder-path');
  const folder = path.join(parent, TITLE);
  assert.match(await window.textContent('#book-folder-path'), new RegExp(TITLE));
  assert.deepEqual(fs.readdirSync(folder).sort(), ['recon-book.json', 'story']);
  const story = fs.readdirSync(path.join(folder, 'story')).sort();
  assert.equal(story.length, 2);
  assert.ok(story.includes('book.rtbook') && story.some((name) => /^book-[A-Za-z0-9-]+\.rtstory$/.test(name)));
  assert.equal(fs.readFileSync(path.join(folder, 'story', 'book.rtbook')).subarray(0, 4).toString('latin1'), 'RTBK');
  assert.match(await window.textContent('#book-folder-bookfile'), /book\.rtbook\) was saved .* protected with the password/);
  assert.equal(fs.readFileSync(path.join(folder, 'recon-book.json'), 'utf8').includes(PASSWORD), false);

  // A copy on demand, and then one when the book is closed.
  const copy = path.join(folder, 'story', story.find((name) => name.endsWith('.rtstory')));
  const first = fs.readFileSync(copy);
  await window.click('#book-folder-copy');
  await window.waitForFunction(() => document.querySelector('#book-folder-last')?.textContent.startsWith('Last copy saved'));
  await window.click('#book-folder-close');
  await window.waitForFunction(() => !document.querySelector('#book-folder'));
  await window.click('.ProseMirror');
  await window.keyboard.press('End');
  await window.keyboard.type(' A last line before closing.');
  await tool(window, '#open-library');
  await window.waitForSelector('.project-list, .start-form');
  await poll(() => Buffer.compare(fs.readFileSync(copy), first) !== 0, 'the copy made on closing');
  assert.equal(fs.readdirSync(path.join(folder, 'story')).filter((name) => name.endsWith('.tmp')).length, 0);

  // Back in, with the password (which is then kept in memory for this session only).
  await window.click('.project-open');
  await window.waitForSelector('#lock-password');
  await window.fill('#lock-password', PASSWORD);
  await window.click('#lock-open');
  await window.waitForSelector('.ProseMirror');

  // A copy kept outside the book folder: warned first, in the owner's words, and not saved unless the person says so.
  const outside = path.join(work, 'Elsewhere.rtstory');
  await app.evaluate(({ dialog }, target) => {
    globalThis.asked = [];
    globalThis.answer = 1;
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      globalThis.asked.push(options.message);
      return { response: globalThis.answer };
    };
  }, outside);
  await menu(app, 'export');
  await poll(() => true, 'the dialog');
  await window.waitForTimeout(1500);
  assert.equal(fs.existsSync(outside), false, 'not saved without a yes');
  assert.deepEqual(await app.evaluate(() => globalThis.asked), ["If you keep it outside this folder, these apps won't be able to track it."]);
  await app.evaluate(() => { globalThis.answer = 0; });
  await menu(app, 'export');
  await poll(() => fs.existsSync(outside), 'the copy kept outside');

  // Turning off: nothing in the folder is deleted or changed.
  const before = Object.fromEntries(filesUnder(folder).map((file) => [path.relative(folder, file), fs.readFileSync(file).toString('hex')]));
  await menu(app, 'book-folder');
  await window.waitForSelector('#book-folder-off');
  assert.match(await window.textContent('#book-folder-path'), new RegExp(TITLE));
  await window.click('#book-folder-off');
  await window.waitForSelector('#book-folder-off-done');
  assert.equal(await window.textContent('#book-folder-off-done'), WORDS.off);
  assert.equal(await window.textContent('#book-folder-warning'), "If you keep it outside this folder, these apps won't be able to track it.");
  const after = Object.fromEntries(filesUnder(folder).map((file) => [path.relative(folder, file), fs.readFileSync(file).toString('hex')]));
  assert.deepEqual(after, before);
  await window.click('#book-folder-close');
  await app.close();

  // The password is in no file the app or this test wrote, settings and the state of the book folder included.
  const written = filesUnder(work);
  assert.ok(written.length > 8);
  for (const file of written) assert.equal(fs.readFileSync(file).includes(Buffer.from(PASSWORD)), false, path.relative(work, file));
  assert.ok(written.some((file) => file.endsWith('book-folder.json')));
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('book folder e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
