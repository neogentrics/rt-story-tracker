'use strict';
// Reading order in the real app: a made-up book is given a publication date in the Book catalog, and View, Reading Order lists it in
// publication order, and says in plain words that the story order has no dates yet.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-order-'));
const shots = process.env.RTST_SHOTS;

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile') },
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

    // With no dates anywhere, the book is listed with no date, and the story order says why.
    await send('reading-order');
    await window.waitForSelector('#reading-order[open]');
    assert.equal(await window.locator('#reading-order-publication .reading-order-none').count(), 1);
    assert.equal(await window.locator('#reading-order-publication .reading-order-rest li').count(), 1);
    assert.equal(await window.textContent('#reading-order-publication .reading-order-rest li'), 'The Tin Lighthouse');
    assert.match(await window.textContent('#reading-order-story .quiet-note'), /Add dates on the Timeline|By the earliest dated event/);
    await window.click('#reading-order-close');
    await window.waitForSelector('#reading-order', { state: 'detached' });

    // Give the book an edition with a day, in the Book catalog.
    await send('catalog');
    await window.waitForSelector('#catalog[open]');
    await window.click('.catalog-edit');
    await window.click('#catalog-add-edition');
    await window.fill('.edition-format', 'Paperback');
    await window.fill('.edition-date', '2026-03-04');
    await window.click('#catalog-save');
    await window.waitForSelector('.catalog-editions');
    await window.click('#catalog-close');
    await window.waitForSelector('#catalog', { state: 'detached' });

    // Now it has its day in publication order, and the story side has nothing to say about it yet.
    await send('reading-order');
    await window.waitForSelector('#reading-order[open]');
    assert.equal(await window.textContent('#reading-order-publication .reading-order-list .catalog-title'), 'The Tin Lighthouse');
    assert.match(await window.textContent('#reading-order-publication .reading-order-list small'), /^2026-03-04/);
    assert.equal(await window.locator('#reading-order-story .reading-order-list').count(), 0);
    assert.match(await window.textContent('#reading-order-summary'), /same/);
    await shot('reading-order');
    await window.click('#reading-order-close');
    await window.waitForSelector('#reading-order', { state: 'detached' });
    assert.deepEqual(errors, []);
    console.log('Reading order: ok');
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
