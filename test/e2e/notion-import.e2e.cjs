'use strict';
// A Notion export brought in through the real dialog: a folder with two databases, places first and then a timeline, the calendar
// set up when it's asked for, a missing series made on request, and the report checked. The export is made up, in the shapes
// Notion is understood to use: no real one has been seen.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-notion-'));
const exported = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-notion-export-'));

const id = (n) => n.toString(16).padStart(32, '0');
const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
const write = (file, text) => {
  const full = path.join(exported, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
};
const database = (name, n, headers, rows) => {
  write(`${name} ${id(n)}_all.csv`, `﻿${[headers, ...rows.map((row) => row.cells)].map((cells) => cells.map(quote).join(',')).join('\r\n')}\r\n`);
  for (const row of rows) {
    const properties = headers.slice(1).map((header, at) => `${header}: ${row.cells[at + 1]}`).filter((line) => !line.endsWith(': ')).join('\n');
    write(`${name}/${row.cells[0]} ${id(row.page)}.md`, `# ${row.cells[0]}\n\n${properties}\n\n${row.body ?? ''}\n`);
  }
};
const link = (folder, name, n) => `${name} (${encodeURIComponent(folder)}/${encodeURIComponent(`${name} ${id(n)}`)}.md)`;

database('Locations', 100, ['Name', 'Parent', 'Founded'], [
  { page: 1, cells: ['Grey Shelf', '', '900'] },
  { page: 2, cells: ['Lamp Quay', link('Locations', 'Grey Shelf', 1), '1100'], body: 'Tar and rope.' },
]);
database('Master Timeline', 200, ['Name', 'Date', 'Where', 'Series'], [
  { page: 11, cells: ['The first lamp', '1150', `Lamp Quay (https://www.notion.so/Lamp-Quay-${id(2)})`, 'Quay Books'] },
  { page: 12, cells: ['Before the quay', '1000', link('Locations', 'Lamp Quay', 2), ''] },
  { page: 13, cells: ['Someday', 'when the tide turns', '', ''] },
]);

(async () => {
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
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, exported);
  await window.fill('#new-title', 'Notion Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('#mode-records');

  const open = async (database) => {
    await window.waitForSelector('#records-import[open]');
    await window.click('#import-choose-folder');
    await window.waitForSelector('.import-database');
    await window.click(`.import-database:has-text("${database}")`);
    await window.waitForSelector('#import-summary');
  };

  // Places first. The calendar is asked for, since a column holds when each was founded.
  await window.click('#empty-bring-in');
  await open('Locations');
  assert.match(await window.innerText('#import-summary'), /2 rows, 2 with a page/);
  assert.equal(await window.inputValue('#import-new-name'), 'Locations');
  assert.equal(await window.inputValue('#import-sort'), 'places');
  assert.equal(await window.isDisabled('#import-run'), true);
  await window.click('#import-calendar');
  await window.waitForSelector('#calendar-dialog[open]');
  await window.check('#calendar-normal');
  await window.click('#calendar-save');
  await window.waitForSelector('#calendar-dialog', { state: 'detached' });
  await window.waitForSelector('#import-run:not([disabled])');
  await window.click('#import-run');
  await window.waitForSelector('#import-result');
  assert.equal(await window.innerText('#import-result'), '2 made.');
  await window.click('#import-done');
  // They're places: shown as a tree, one inside the other.
  await window.waitForSelector('.record-tree [role="treeitem"][aria-label="Lamp Quay"][aria-level="2"]');

  // Then the timeline, with a series the project doesn't have yet.
  await window.click('#import-records');
  await open('Master Timeline');
  await window.selectOption('#import-kind', '@newtype');
  await window.fill('#import-new-name', 'Happening');
  await window.waitForSelector('#import-make-series');
  assert.equal(await window.inputValue('#import-sort'), 'events');
  await window.check('#import-make-series');
  await window.click('#import-run');
  await window.waitForSelector('#import-result');
  assert.equal(await window.innerText('#import-result'), '3 made.');
  const report = await window.innerText('#records-import');
  assert.match(report, /when the tide turns/, 'the date that could not be read is listed');
  assert.match(report, /before it was founded/, 'and the clash');
  assert.match(report, /New series: Quay Books/);
  await window.click('#import-copy');
  await window.waitForSelector('#import-copy:has-text("Copied")');
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.match(copied, /Rows in the file: 3\. Made: 3\./);
  await window.click('#import-done');

  // The new series is in the books list, and the events are on the timeline.
  await window.click('#mode-write');
  await window.waitForSelector('text=Quay Books');
  await window.click('#mode-timeline');
  await window.waitForSelector('.timeline-event');
  assert.deepEqual(await window.locator('.line-row.lane .lane-name').allTextContents(), ['Quay Books', 'No series']);
  assert.deepEqual(await window.locator('.timeline-undated .timeline-event').allTextContents(), ['Someday']);
  assert.match(await window.innerText('#clashes-button'), /1 clash/);
  assert.deepEqual(errors, [], 'the window raised no errors');
  await app.close();
  console.log('notion import e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
