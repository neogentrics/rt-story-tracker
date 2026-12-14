'use strict';
// The first-start question in the real app, with made-up folders: asked first on a new computer and before the Tutorial, what No and Yes
// do, sorting loose files only after a yes, never asked twice, the one later offer of a book folder, and Start over.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tool = require('./tool.cjs');
const { makeMarker } = require('../../src/main/core/book-folder/marker');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-firststart-e2e-'));
const PASSWORD = 'seven silver spoons';
const QUESTION = 'Have you used RT Story Tracker before?';

const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
const settingsOf = (profile) => JSON.parse(fs.readFileSync(path.join(profile, 'library', 'settings.json'), 'utf8'));
const filesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

async function launch(profile) {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(work, 'shared'), RTST_TOUR: '1', RTST_FIRSTSTART: '1' },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('body[data-state="ready"]');
  return { app, window, errors };
}

// RTST_SHOTS=<folder> keeps a picture of each window, to look at.
const shot = (window, name) => (process.env.RTST_SHOTS ? window.screenshot({ path: path.join(process.env.RTST_SHOTS, `first-start-${name}.png`) }) : null);
const choose = (app, folder) => app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, folder);

(async () => {
  // A new computer, and the answer is No.
  const profile = path.join(work, 'no-profile');
  let { app, window, errors } = await launch(profile);
  await window.waitForSelector('#first-start[open]');
  assert.equal(await window.textContent('#first-start-title'), QUESTION);
  await shot(window, 'question');
  assert.equal(await window.locator('#tour-welcome').count(), 0, 'the Tutorial waits for the answer');
  assert.equal(await window.locator('#link-all-dialog').count(), 0, 'and so does everything else');
  await window.click('#first-start-no');
  await window.waitForSelector('#tour-welcome', { timeout: 15000 });
  assert.equal(settingsOf(profile).firstStart, 'no');
  assert.equal(settingsOf(profile).bookFolderOffer, 'waiting');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(profile, 'library', 'book-folder.json'), 'utf8')).projects), [], 'no book folder was made');
  await window.click('#tour-welcome button:last-of-type').catch(() => {});
  await app.close();

  // Not asked again.
  ({ app, window, errors } = await launch(profile));
  await window.waitForTimeout(2500);
  assert.equal(await window.locator('#first-start').count(), 0, 'not a second time');
  await window.keyboard.press('Escape').catch(() => {});

  // Later, once the first book has a password, the one offer.
  await window.evaluate(() => document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()));
  await window.fill('#new-title', 'The Quillon Chronicle');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  await window.keyboard.type('Zephyrine counted the lamps twice before dawn.');
  assert.equal(await window.locator('#first-start-keep').count(), 0, 'not before the book has a password');
  await menu(app, 'security');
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
  await window.waitForSelector('#first-start-keep[open]');
  assert.equal(await window.textContent('#first-start-keep-title'), 'Keep this book in a book folder?');
  await window.click('#first-start-keep-yes');
  await window.waitForSelector('#book-folder[open]');
  assert.ok(await window.locator('#book-folder-password').count(), 'the Book folder window, which asks for the password itself');
  await window.click('#book-folder-close');
  await window.waitForFunction(() => !document.querySelector('#book-folder'));
  assert.equal(settingsOf(profile).bookFolderOffer, 'done');

  // Help, Start over: asked again, and a Skip is remembered as a No.
  await menu(app, 'first-start');
  await window.waitForSelector('#first-start[open]');
  assert.equal(await window.textContent('#first-start-title'), QUESTION);
  await window.click('#first-start-skip');
  await window.waitForFunction(() => !document.querySelector('#first-start'));
  assert.equal(settingsOf(profile).firstStart, 'skip');
  assert.deepEqual(errors, []);
  await app.close();

  // A new computer, and the answer is Yes: a book folder with loose files.
  const messy = path.join(work, 'My Book');
  fs.mkdirSync(path.join(messy, 'press'), { recursive: true });
  fs.mkdirSync(path.join(messy, 'story'));
  fs.writeFileSync(path.join(messy, 'recon-book.json'), makeMarker({ bookId: 'made-up-book', title: 'The Brindle Tide Table', createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z' }).text);
  fs.writeFileSync(path.join(messy, 'press', 'layout.json'), '{"made":"up"}');
  fs.writeFileSync(path.join(messy, 'theme-song.wav'), 'RIFFmadeup');
  fs.writeFileSync(path.join(messy, 'proof.pdf'), 'made-up proof');
  fs.writeFileSync(path.join(messy, 'my-cover.png'), 'made-up');
  fs.writeFileSync(path.join(messy, 'story', 'readme.txt'), 'made-up');
  const yesProfile = path.join(work, 'yes-profile');
  ({ app, window, errors } = await launch(yesProfile));
  await window.waitForSelector('#first-start[open]');
  await choose(app, messy);
  await window.click('#first-start-yes');
  assert.equal(await window.textContent('#first-start-title'), 'Where is the book folder you were working in?');
  assert.equal(settingsOf(yesProfile).firstStart, 'yes', 'kept as soon as it is answered');
  await window.click('#first-start-choose');
  await window.waitForSelector('#first-start-sort-ask');
  await shot(window, 'found');
  assert.match(await window.textContent('#first-start-words'), /Found the book “The Brindle Tide Table”\. Saved here so far: RT Story Tracker, RT Press\./);
  assert.match(await window.textContent('#first-start-sort-ask'), /May these apps sort them into the right folders\?/);
  const before = Object.fromEntries(filesUnder(messy).map((file) => [path.relative(messy, file), fs.readFileSync(file).toString('hex')]));

  // No: nothing moves. Asking again is not possible from this window, so go through Yes next.
  await window.click('#first-start-sort-yes');
  await window.waitForSelector('#first-start-plan');
  await window.waitForSelector('#first-start-plan li');
  await shot(window, 'sort');
  const planned = await window.locator('#first-start-plan li').allTextContents();
  assert.deepEqual(planned.sort(), ['proof.pdf goes to press/, for RT Press', 'theme-song.wav goes to audio/, for RT Audio Studio']);
  assert.match(await window.textContent('#first-start-left'), /my-cover\.png/);
  assert.deepEqual(Object.fromEntries(filesUnder(messy).map((file) => [path.relative(messy, file), fs.readFileSync(file).toString('hex')])), before, 'the proposal moved nothing');
  await window.click('#first-start-sort-cancel');
  await window.waitForSelector('#first-start-report');
  assert.equal(await window.textContent('#first-start-report'), 'Nothing was moved.');
  assert.deepEqual(Object.fromEntries(filesUnder(messy).map((file) => [path.relative(messy, file), fs.readFileSync(file).toString('hex')])), before, 'a no moves nothing');
  await window.click('#first-start-done');
  await window.waitForFunction(() => !document.querySelector('#first-start'));
  await window.waitForTimeout(1500);
  assert.equal(await window.locator('#tour-welcome').count(), 0, 'someone who has used it before is not walked through it');
  assert.deepEqual(errors, []);

  // Start over, and this time say yes to sorting.
  await menu(app, 'first-start');
  await window.waitForSelector('#first-start[open]');
  await window.click('#first-start-yes');
  await window.click('#first-start-choose');
  await window.waitForSelector('#first-start-sort-yes');
  await window.click('#first-start-sort-yes');
  await window.waitForSelector('#first-start-sort-go:not([disabled])');
  await window.click('#first-start-sort-go');
  await window.waitForSelector('#first-start-report');
  assert.match(await window.textContent('#first-start-report'), /2 files moved\./);
  assert.ok(fs.existsSync(path.join(messy, 'audio', 'theme-song.wav')) && fs.existsSync(path.join(messy, 'press', 'proof.pdf')));
  assert.ok(fs.existsSync(path.join(messy, 'my-cover.png')), 'a picture stays');
  assert.equal(fs.readFileSync(path.join(messy, 'press', 'layout.json'), 'utf8'), '{"made":"up"}');
  await window.click('#first-start-done');

  // A folder that is no book folder, and one from a newer app, in the exact words.
  const plain = path.join(work, 'Just files');
  fs.mkdirSync(plain);
  await menu(app, 'first-start');
  await window.waitForSelector('#first-start[open]');
  await window.click('#first-start-yes');
  await choose(app, plain);
  await window.click('#first-start-choose');
  await window.waitForSelector('#first-start-words');
  assert.equal(await window.textContent('#first-start-words'), 'That folder is not a book folder yet: it has no recon-book.json.');
  await shot(window, 'not-a-book');
  assert.deepEqual(fs.readdirSync(plain), []);
  const newer = path.join(work, 'Newer');
  fs.mkdirSync(newer);
  fs.writeFileSync(path.join(newer, 'recon-book.json'), JSON.stringify({ format: 99, bookId: 'b', title: 'X', createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z', folders: { story: 'story', press: 'press', desk: 'desk', audio: 'audio' } }));
  await choose(app, newer);
  await window.click('#first-start-choose');
  await window.waitForFunction(() => document.querySelector('#first-start-words').textContent === 'Update this app to open this book folder');
  await window.click('#first-start-later');
  await window.waitForFunction(() => !document.querySelector('#first-start'));
  await tool(window, '#open-library').catch(() => {});
  assert.deepEqual(errors, []);
  await app.close();

  for (const file of filesUnder(work)) assert.equal(fs.readFileSync(file).includes(Buffer.from(PASSWORD)), false, path.relative(work, file));
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('first start e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
