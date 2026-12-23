'use strict';
// The Book catalog in the real app: a made-up book is given a status, a series and an edition, and all of it is still there from the
// Library and in Book Details.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-catalog-'));
const shots = process.env.RTST_SHOTS;

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile') },
  });
  try {
    const window = await app.firstWindow();
    const send = (command) => app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().endsWith('index.html')).webContents.send('menu:command', value), command);
    const shot = async (name) => { if (shots) await window.screenshot({ path: path.join(shots, `${name}.png`) }); };
    await window.waitForSelector('body[data-state="ready"]');
    // The first start's questions aren't what this is about.
    const clear = () => window.evaluate(() => document.querySelectorAll('dialog').forEach((dialog) => dialog.remove()));
    await clear();
    await window.fill('#new-title', 'The Tin Lighthouse');
    await window.click('#start-project');
    await window.waitForSelector('.ProseMirror');
    await clear();

    // From the View menu, with the book open.
    await send('catalog');
    await window.waitForSelector('#catalog[open]');
    assert.equal(await window.textContent('.catalog-book .catalog-title'), 'The Tin Lighthouse');
    assert.equal(await window.textContent('.catalog-book .catalog-status'), 'No status');
    assert.equal(await window.textContent('.catalog-group h3'), 'Not in a series');

    await window.click('.catalog-edit');
    await window.selectOption('#catalog-status', 'finished');
    await window.fill('#catalog-series', 'The Coast Books');
    await window.fill('#catalog-series-number', '2');
    await window.click('#catalog-add-edition');
    await window.fill('.edition-format', 'Paperback');
    await window.fill('.edition-name', 'First edition');
    await window.fill('.edition-date', '2026-03-04');
    await window.fill('.edition-links', 'https://example.com/tin-lighthouse\nask at the harbour shop');
    await shot('catalog-edit');
    await window.click('#catalog-save');

    await window.waitForSelector('.catalog-editions');
    assert.equal(await window.textContent('.catalog-group h3'), 'The Coast Books');
    assert.equal(await window.textContent('.catalog-book .catalog-status'), 'Finished');
    assert.equal(await window.getAttribute('.catalog-editions a', 'href'), 'https://example.com/tin-lighthouse');
    assert.equal(await window.textContent('.catalog-editions .catalog-plain-link'), 'ask at the harbour shop');
    await shot('catalog-list');

    // The filter.
    await window.selectOption('#catalog-filter', 'revising');
    await window.waitForSelector('#catalog-empty');
    await window.selectOption('#catalog-filter', 'finished');
    await window.waitForSelector('.catalog-book');

    // Cancel changes nothing.
    await window.click('.catalog-edit');
    await window.selectOption('#catalog-status', 'on-hold');
    await window.click('#catalog-cancel');
    await window.click('#discard-typed-yes'); // Something was changed, so it asks first.
    assert.equal(await window.textContent('.catalog-book .catalog-status'), 'Finished');
    await window.click('#catalog-close');
    await window.waitForSelector('#catalog', { state: 'detached' });

    // The series is the one in Book Details.
    await send('details');
    await window.waitForSelector('#details[open]');
    assert.equal(await window.inputValue('#detail-seriesName'), 'The Coast Books');
    assert.equal(await window.inputValue('#detail-seriesNumber'), '2');
    await window.click('#details-save');
    await window.waitForSelector('#details', { state: 'detached' });

    // From the Library, with no project open. Saving Book Details above left the catalog alone.
    await send('library');
    await window.waitForSelector('#open-catalog');
    await clear();
    await window.click('#open-catalog');
    await window.waitForSelector('#catalog[open]');
    assert.equal(await window.textContent('.catalog-book .catalog-status'), 'Finished');
    assert.equal(await window.locator('.catalog-editions li').count(), 1);

    // And saved from there, into a project that isn't open.
    await window.click('.catalog-edit');
    await window.click('.edition-remove');
    await window.selectOption('#catalog-status', 'revising');
    await window.click('#catalog-save');
    await window.waitForSelector('#catalog-filter');
    assert.equal(await window.textContent('.catalog-book .catalog-status'), 'Revising');
    assert.equal(await window.locator('.catalog-editions').count(), 0);
    console.log('Book catalog: ok');
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
