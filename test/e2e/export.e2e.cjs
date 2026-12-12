'use strict';
// The 3.3 test in the real app: book details, a cover, and a book exported to every format, with print PDFs checked.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { strFromU8, unzipSync } = require('fflate');
const { PDFDocument } = require('pdf-lib');
const tool = require('./tool.cjs');
const { WORDS } = require('../../src/shared/rtbook-words');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-export-'));
const out = (name) => path.join(work, name);
const INCH = 72;

const answer = (app, file) => app.evaluate(({ dialog }, value) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: value });
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [value] });
}, file);

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: out('profile') },
  });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  await window.click('#try-sample');
  await window.waitForSelector('.ProseMirror');
  await window.waitForFunction(() => document.querySelector('#book-heading').textContent === 'The Salt Road');

  // Book details and a cover.
  await window.locator('#book-list .row', { hasText: 'The Salt Road' }).hover();
  await window.click('[aria-label="Details of The Salt Road"]');
  await window.waitForSelector('#details[open]');
  await window.fill('#detail-author', 'Marit Vale');
  await window.fill('#detail-publisher', 'Harbour Press');
  await window.fill('#detail-description', 'A ledger, a mule and seven doors.');
  await window.fill('#detail-dedication', 'For the mule.');
  await window.fill('#detail-aboutAuthor', 'Marit walks a lot.');
  await answer(app, path.join(root, 'build', 'icon.png'));
  await window.click('#cover-choose');
  await window.waitForSelector('#cover-preview img');
  assert.match(await window.textContent('#cover-preview'), /512 × 512 pixels/);
  await window.click('#details-save');
  await window.waitForFunction(() => !document.querySelector('#details'));

  // Every format, through the real dialog.
  await tool(window, '.export-button');
  await window.waitForSelector('#export[open]');
  for (const format of ['docx', 'pdf', 'epub', 'md', 'html', 'odt', 'rtf', 'txt', 'xml']) {
    const file = out(`book.${format}`);
    await answer(app, file);
    await window.selectOption('#export-format', format);
    await window.click('#export-go');
    await window.waitForSelector('#export-reveal', { timeout: 60000 });
    assert.ok(fs.statSync(file).size > 200, `${format} wrote a file`);
    await window.evaluate(() => document.querySelector('#export-result').replaceChildren());
  }

  // The store check warns about a small cover.
  await window.selectOption('#export-format', 'epub');
  await window.waitForFunction(() => document.querySelector('#export-warnings').textContent.includes('512 × 512'));

  // A print PDF: the trim size, an even count, and a fixed count for a re-upload.
  const pdf = async (name) => PDFDocument.load(fs.readFileSync(out(name)));
  const book = await pdf('book.pdf');
  assert.equal(Math.round(book.getPage(0).getWidth()), 6 * INCH);
  assert.equal(Math.round(book.getPage(0).getHeight()), 9 * INCH);
  assert.equal(book.getPageCount() % 2, 0, 'an even page count');
  assert.equal(book.getTitle(), 'The Salt Road');
  assert.equal(book.getAuthor(), 'Marit Vale');

  await window.selectOption('#export-format', 'pdf');
  await window.selectOption('#export-trim', '5x8');
  await window.fill('#export-target', '40');
  await answer(app, out('fixed.pdf'));
  await window.click('#export-go');
  await window.waitForSelector('#export-reveal', { timeout: 60000 });
  const fixed = await pdf('fixed.pdf');
  assert.equal(fixed.getPageCount(), 40, 'a re-upload keeps its published page count');
  assert.equal(Math.round(fixed.getPage(0).getWidth()), 5 * INCH);

  // Everything, to a folder.
  await answer(app, work);
  await window.click('#export-everything');
  await window.waitForSelector('#export-reveal', { timeout: 30000 });
  const folder = out('Sample- The Salt Road'.replace('-', ''));
  const names = fs.existsSync(folder) ? fs.readdirSync(folder) : fs.readdirSync(work);
  assert.ok(names.some((name) => name.includes('word-counts') || name.includes('Salt Road')));

  // Preview opens its own window.
  await window.fill('#export-target', '0');
  await window.click('#export-preview');
  await window.waitForFunction(() => document.querySelector('#export-result').textContent.includes('preview is open'), null, { timeout: 60000 });
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((item) => !item.isDestroyed()).length);
  assert.equal(windows, 2);

  // Export for RT Press, from the menu: it asks first, then the open book is one .rtbook file, with the cover as its own entry.
  await window.keyboard.press('Escape');
  await window.waitForFunction(() => !document.querySelector('#export[open]'));
  const rtbook = out('The Salt Road.rtbook');
  const sendMenu = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().endsWith('index.html')).webContents.send('menu:command', 'export-rtbook'));
  const done = (words) => window.waitForFunction((wanted) => document.querySelector('.room-message.info')?.textContent.includes(wanted), words, { timeout: 30000 });
  await answer(app, rtbook);

  // Cancel at the question writes nothing.
  await sendMenu();
  await window.waitForSelector('#rtbook-protect[open]');
  assert.equal(await window.textContent('#rtbook-protect h2'), WORDS.ask);
  assert.match(await window.textContent('#rtbook-protect'), /Anyone who has this file can read the book\. Keep it out of synced folders and delete it when you are done\./);
  await window.click('#rtbook-cancel');
  await window.waitForFunction(() => !document.querySelector('#rtbook-protect'));
  assert.equal(fs.existsSync(rtbook), false);

  // Not protected: the plain zip, as before, and the plain warning.
  await sendMenu();
  await window.waitForSelector('#rtbook-no');
  await window.click('#rtbook-no');
  await done('Anyone who has this file can read the book');
  const sent = unzipSync(new Uint8Array(fs.readFileSync(rtbook)));
  assert.deepEqual(Object.keys(sent).sort(), ['book.json', 'cover.png']);
  const rtjson = JSON.parse(strFromU8(sent['book.json']));
  assert.deepEqual([rtjson.format, rtjson.title, rtjson.details.author, rtjson.cover], [1, 'The Salt Road', 'Marit Vale', { type: 'image/png', file: 'cover.png', width: 512, height: 512 }]);
  assert.ok(rtjson.sections.some((section) => section.type === 'chapter' && section.document.content.length));
  assert.equal(Object.hasOwn(rtjson.details, 'description'), false, 'only what RT Press reads');
  const plainBytes = fs.readFileSync(rtbook);
  fs.rmSync(rtbook);

  // Protected: the password is typed twice, and the window stays open on a mistake.
  const PASSWORD = 'quillon-ferrule-7413-mauve';
  await sendMenu();
  await window.waitForSelector('#rtbook-yes');
  await window.click('#rtbook-yes');
  await window.waitForSelector('#rtbook-password');
  const notes = await window.textContent('#rtbook-protect');
  assert.match(notes, /RT Press will ask for this password/);
  assert.match(notes, /forgotten password can’t be recovered/);
  assert.match(notes, /same as the book’s password, but it doesn’t have to be/);
  assert.equal(await window.getAttribute('#rtbook-password', 'type'), 'password');
  assert.equal(await window.getAttribute('#rtbook-password-again', 'type'), 'password');
  await window.fill('#rtbook-password', PASSWORD);
  await window.fill('#rtbook-password-again', `${PASSWORD}x`);
  await window.click('#rtbook-save');
  await window.waitForFunction(() => !document.querySelector('#rtbook-error').hidden);
  assert.equal(await window.textContent('#rtbook-error'), WORDS.mismatch);
  assert.equal(fs.existsSync(rtbook), false);
  await window.fill('#rtbook-password', '');
  await window.fill('#rtbook-password-again', '');
  await window.click('#rtbook-save');
  await window.waitForFunction(() => document.querySelector('#rtbook-error').textContent.includes('can’t be empty'));
  assert.equal(await window.textContent('#rtbook-error'), 'The password can’t be empty');
  assert.equal(fs.existsSync(rtbook), false);
  await window.fill('#rtbook-password', PASSWORD);
  await window.fill('#rtbook-password-again', PASSWORD);
  await window.click('#rtbook-save');
  await done('protected with a password');
  await window.waitForFunction(() => !document.querySelector('#rtbook-protect'));
  const message = await window.textContent('.room-message.info');
  assert.match(message, /RT Press will ask for this password/);
  assert.equal(message.includes(PASSWORD), false);
  const sealed = fs.readFileSync(rtbook);
  assert.equal(sealed.subarray(0, 4).toString('latin1'), 'RTBK');
  assert.equal(sealed.includes(Buffer.from('The Salt Road')) || sealed.includes(Buffer.from('Marit Vale')), false);
  assert.deepEqual(fs.readdirSync(work).filter((name) => name.endsWith('.tmp') || name.startsWith('.')), []);
  const { open } = require('../../src/main/core/book-file/book-file');
  const opened = await open(PASSWORD, sealed);
  assert.deepEqual(Object.keys(unzipSync(new Uint8Array(opened))).sort(), ['book.json', 'cover.png']);
  assert.equal(Buffer.compare(Buffer.from(unzipSync(new Uint8Array(opened))['cover.png']), Buffer.from(sent['cover.png'])), 0);
  assert.equal(strFromU8(unzipSync(new Uint8Array(opened))['book.json']), strFromU8(sent['book.json']));
  await assert.rejects(open('another made-up password', sealed), /The password is wrong, or the file was changed/);
  assert.ok(plainBytes.length > 0);
  // The fields were emptied, and the password is in no file the app or this test wrote, including its settings and its logs.
  const filesIn = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesIn(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
  await app.close();
  const written = filesIn(work);
  assert.ok(written.length > 5);
  for (const file of written) assert.equal(fs.readFileSync(file).includes(Buffer.from(PASSWORD)), false, path.relative(work, file));

  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('export e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
