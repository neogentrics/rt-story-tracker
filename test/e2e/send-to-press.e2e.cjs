'use strict';
// Send to RT Press in the real app, with no RT Press on this computer: the questions are asked one by one with their answers filled in,
// the last one asks to confirm, and when there is nowhere to send the book the window says so and offers the file instead. A book
// that is marked finished has the button in the Book catalog. Nothing is sent, and nothing is written down. Every book is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-press-'));
const shots = process.env.RTST_SHOTS;

(async () => {
  fs.mkdirSync(path.join(work, 'link'));
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    // A folder of its own for the apps that say they are installed, so a real RT Press on this computer is never started.
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'link') },
  });
  try {
    const window = await app.firstWindow();
    const errors = [];
    window.on('pageerror', (error) => errors.push(error.message));
    const send = (command) => app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().endsWith('index.html')).webContents.send('menu:command', value), command);
    const shot = async (name) => { if (shots) await window.screenshot({ path: path.join(shots, `${name}.png`) }); };
    await window.waitForSelector('body[data-state="ready"]');
    const clear = () => window.evaluate(() => document.querySelectorAll('dialog').forEach((dialog) => dialog.remove()));
    await clear();
    await window.fill('#new-title', 'The Tin Lighthouse');
    await window.click('#start-project');
    await window.waitForSelector('.ProseMirror');
    await clear();
    await window.click('.ProseMirror');
    await window.keyboard.type('The keeper lit the lamp at dusk.');
    await window.waitForTimeout(1500);

    // From the File menu: the order of the chapters comes first, with the one chapter ticked.
    await send('send-to-press');
    await window.waitForSelector('#send-press[open]');
    assert.equal(await window.textContent('#send-press-title'), 'Have you finished the book, and is it ready to be sent?');
    await window.click('#send-press-choose-first');
    assert.equal(await window.textContent('#send-press-title'), 'Is this the order of the book?');
    assert.equal(await window.locator('#send-press-sections li').count(), 1);
    assert.equal(await window.isChecked('#send-press-sections li input[type="checkbox"]'), true);
    await shot('send-press-order');

    // Leaving every chapter behind is refused, in plain words, and the window stays.
    await window.uncheck('#send-press-sections li input[type="checkbox"]');
    await window.click('#send-press-next');
    assert.match(await window.textContent('#send-press-error'), /at least one chapter/);
    await window.check('#send-press-sections li input[type="checkbox"]');

    // Mark it as a prologue, then go on. A book with no parts and no written pages isn't asked about them.
    await window.selectOption('#send-press-sections select', 'prologue');
    await window.click('#send-press-next');
    assert.equal(await window.textContent('#send-press-title'), 'What size is the book, on what paper, in which design?');
    assert.equal(await window.isChecked('#send-press-decide'), true);
    assert.equal(await window.locator('#send-press-layout').count(), 0);
    await window.check('#send-press-choose');
    await window.waitForSelector('#send-press-layout');
    await window.selectOption('#send-press-paper', 'black-groundwood');
    await window.fill('#send-press-break', '***');
    await shot('send-press-layout');
    await window.click('#send-press-back');
    assert.equal(await window.textContent('#send-press-title'), 'Is this the order of the book?');
    assert.equal(await window.inputValue('#send-press-sections select'), 'prologue');
    await window.click('#send-press-next');
    assert.equal(await window.inputValue('#send-press-paper'), 'black-groundwood');
    await window.click('#send-press-next');

    // The last question names the book and asks. Cancel here sends nothing.
    assert.equal(await window.textContent('#send-press-title'), 'Is this ready to send to RT Press?');
    assert.match(await window.textContent('#send-press-summary'), /“The Tin Lighthouse”: 1 chapter, \d+ words?, no cover\./);
    await shot('send-press-confirm');
    await window.click('#send-press-cancel');
    await window.waitForSelector('#send-press', { state: 'detached' });

    // Yes, with no RT Press here: it says so, offers it, and nothing is written down.
    await send('send-to-press');
    await window.waitForSelector('#send-press[open]');
    await window.click('#send-press-yes');
    await window.waitForSelector('#send-press-outcome');
    assert.equal(await window.textContent('#send-press-title'), 'RT Press isn’t on this computer');
    assert.match(await window.textContent('#send-press-outcome'), /RT Press isn’t on this computer\./);
    assert.equal(await window.locator('#send-press-get').count(), 1);
    assert.equal(await window.locator('#send-press-save').count(), 1);
    await shot('send-press-missing');
    await window.click('#send-press-close');
    await window.waitForSelector('#send-press', { state: 'detached' });

    // The button in the Book catalog is on a finished book only.
    await send('catalog');
    await window.waitForSelector('#catalog[open]');
    assert.equal(await window.locator('.catalog-send').count(), 0);
    await window.click('.catalog-edit');
    await window.selectOption('#catalog-status', 'finished');
    await window.click('#catalog-save');
    await window.waitForSelector('.catalog-send');
    assert.equal(await window.locator('.catalog-sent').count(), 0, 'nothing was sent, so nothing is said to be');
    await window.click('.catalog-send');
    await window.waitForSelector('#send-press[open]');
    assert.equal(await window.textContent('#send-press-title'), 'Have you finished the book, and is it ready to be sent?');
    await window.click('#send-press-no');
    await window.waitForSelector('#send-press', { state: 'detached' });
    await window.waitForSelector('#catalog[open]');
    await window.click('#catalog-close');
    await window.waitForSelector('#catalog', { state: 'detached' });
    // RT Press asking for a book, of a running app: the questions are the ones always asked.
    await send('press-import');
    await window.waitForSelector('#send-press[open]');
    assert.equal(await window.textContent('#send-press-title'), 'Have you finished the book, and is it ready to be sent?');
    await window.click('#send-press-no');
    await window.waitForSelector('#send-press', { state: 'detached' });
    assert.deepEqual(errors, []);
    console.log('Send to RT Press: ok');
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
