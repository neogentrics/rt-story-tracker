'use strict';
// 3.15.1 in the real app: one search that finds a planted fact in a chapter, a record and a PDF and opens each at the match, and
// Check links mending links to a record in the Trash. Everything is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const tool = require('./tool.cjs');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-search-'));
const files = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-search-files-'));

const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
const selected = (window) => window.evaluate(() => String(getSelection()));

(async () => {
  const document = await PDFDocument.create();
  document.addPage().drawText('The grey heron nests in the tallest alder.', { x: 50, y: 700, size: 12, font: await document.embedFont(StandardFonts.Helvetica) });
  const pdf = path.join(files, 'birds.pdf');
  fs.writeFileSync(pdf, await document.save());

  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.fill('#new-title', 'Search Test');
  await window.click('#start-project');
  await window.waitForSelector('.page-text.ProseMirror, .ProseMirror');

  // A record, a record that links to it, an @ to it in the chapter, and a PDF.
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, pdf);
  const made = await window.evaluate(async () => {
    const api = window.storyTracker;
    const kind = await api.createRecordType({ title: 'People', fields: [{ name: 'Keeps', kind: 'text' }, { name: 'Friend', kind: 'link' }] });
    const bram = await api.createRecord({ typeId: kind.id, title: 'Bram' });
    const notes = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Feeds a heron at dusk.' }] }] });
    const ada = await api.createRecord({ typeId: kind.id, title: 'Ada', values: { [kind.fields[1].id]: [bram.id] }, notes });
    return { bram: bram.id, ada: ada.id };
  });
  await window.locator('.ProseMirror').first().click();
  await window.keyboard.type('A heron stood in the ford. Then came @Bra');
  await window.locator('.mention-row', { hasText: 'Bram' }).waitFor();
  await window.keyboard.press('Enter');
  await window.waitForSelector('.ProseMirror .mention-mark');
  await tool(window, '.attachments-button');
  await window.click('#attachment-add');
  await window.locator('#attachments', { hasText: 'birds.pdf' }).waitFor();
  await window.keyboard.press('Escape');
  await window.waitForSelector('dialog[open]', { state: 'detached' });

  // One search, by its key (or the menu's command where the key doesn't reach a test).
  await window.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+A' : 'Control+Shift+A');
  if (!(await window.locator('#search-all').count())) await menu(app, 'search-all');
  await window.fill('#search-query', 'heron');
  await window.waitForFunction(() => document.querySelector('#search-status')?.textContent === 'Found in 3 places.');
  assert.deepEqual(await window.locator('.search-group h3').allTextContents(), ['Chapters (1)', 'People (1)', 'PDFs (1)']);

  // The PDF opens as its words, with the match marked, and goes back to the results.
  await window.click('.find-result[data-kind="pdf"]');
  await window.waitForSelector('#pdf-words .pdf-words mark');
  await window.click('#pdf-close');
  await window.waitForSelector('#pdf-words', { state: 'detached' });

  // The record opens at the match in its notes.
  await window.click('.find-result[data-kind="record"]');
  await window.waitForSelector('.record-page .find-current');
  assert.equal(await window.locator('.record-page .find-current').textContent(), 'heron');

  // The chapter opens at the match. What was searched for is still in the box.
  await tool(window, '.search-all-button');
  assert.equal(await window.inputValue('#search-query'), 'heron');
  await window.click('.find-result[data-kind="chapter"]');
  await window.waitForSelector('.page-text .find-current, .ProseMirror .find-current');
  assert.equal(await selected(window), 'heron');

  // Check links: with Bram in the Trash, the @ and Ada's field point at nothing.
  await window.evaluate((id) => window.storyTracker.trashItem(id), made.bram);
  await menu(app, 'check-links');
  await window.waitForFunction(() => document.querySelector('#links-status')?.textContent === '2 links point at nothing.');
  // Pointing somewhere else offers records, and Escape closes only that box.
  await window.click('.link-row[data-part="field"] .link-point');
  await window.waitForSelector('.record-picker .picker-input:focus');
  await window.press('.record-picker .picker-input', 'Escape');
  await window.waitForSelector('.record-picker', { state: 'detached' });
  assert.equal(await window.locator('#check-links').count(), 1);
  await window.click('.link-row[data-part="text"] .link-drop');
  await window.waitForFunction(() => document.querySelector('#links-status')?.textContent === '1 link points at nothing.');
  await window.click('.link-row[data-part="field"] .link-restore');
  await window.waitForFunction(() => document.querySelector('#links-status')?.textContent === 'Every link points at something.');
  await window.click('#links-close');
  await until(window, async () => !document.querySelector('.ProseMirror .mention-mark'));
  assert.match(await window.locator('.ProseMirror').first().textContent(), /Then came Bram/, 'the words stay');

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
  fs.rmSync(files, { recursive: true, force: true });
  console.log('Search everything and Check links: passed.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
