'use strict';
// Story dates in the real app: a calendar of our own made from a record's page, dates typed into boxes, a series picked from the
// outline, a table in story order, and all of it still there after a restart. Everything is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-dates-'));

const launch = async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('body[data-state="ready"]');
  return { app, window, errors };
};

const saved = (window) => window.waitForSelector('.record-page .save-state[data-state="saved"]', { timeout: 15000 });
const field = (window, name) => window.locator('.record-field', { has: window.locator('.field-label, label', { hasText: name }) });

(async () => {
  let { app, window, errors } = await launch();
  window.on('dialog', (dialog) => dialog.accept());
  await window.fill('#new-title', 'Dates Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');

  // A kind with a story date and the series or books it belongs to.
  await window.click('#mode-records');
  await window.click('#own-type');
  await window.waitForSelector('#type-dialog[open]');
  await window.fill('#type-name', 'Happening');
  await window.fill('#type-dialog .field-item input[type="text"]', 'When');
  await window.selectOption('#type-dialog .field-item select', 'storydate');
  await window.click('#add-field');
  await window.locator('#type-dialog .field-item').nth(1).locator('input[type="text"]').fill('Told in');
  await window.locator('#type-dialog .field-item').nth(1).locator('select').selectOption('series');
  await window.click('#type-save');
  await window.waitForSelector('#type-dialog', { state: 'detached' });

  // There's no calendar yet, so the date offers to set one up.
  await window.click('#new-record');
  await window.waitForSelector('.record-page');
  await window.fill('.record-title', 'The flood');
  await saved(window);
  await window.click('.set-calendar');
  await window.waitForSelector('#calendar-dialog[open]');
  await window.check('#calendar-own');
  await window.locator('.era-line').nth(0).locator('input[aria-label="Name of the era"]').fill('Before the Founding');
  await window.click('#add-era');
  await window.locator('.era-line').nth(0).locator('input[aria-label="Short form"]').fill('BF');
  await window.locator('.era-line').nth(0).locator('select').selectOption('down');
  await window.locator('.era-line').nth(1).locator('input[aria-label="Name of the era"]').fill('After the Founding');
  await window.locator('.era-line').nth(1).locator('input[aria-label="Short form"]').fill('AF');
  await window.click('#add-month');
  await window.locator('.month-line input[aria-label="Name of the month"]').fill('Frostmonth');
  await window.locator('.month-line input[aria-label="Days"]').fill('40');
  assert.match(await window.innerText('.calendar-sample'), /1 Frostmonth 212 AF/);
  // A unit of our own, then the whole calendar out to a file and back in (issue 134). A file brought in is used straight away.
  await window.fill('#calendar-name', 'Founding reckoning');
  await window.click('#add-unit');
  await window.locator('.unit-line input[aria-label="Name of the unit"]').fill('Span');
  const calendarFile = require('node:path').join(require('node:os').tmpdir(), 'rtst-story-calendar.json');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, calendarFile);
  await window.click('#calendar-export');
  await window.waitForFunction(() => document.querySelector('#calendar-said').textContent.includes('saved to the file'));
  assert.equal(JSON.parse(require('node:fs').readFileSync(calendarFile, 'utf8')).units[0].name, 'Span');
  await window.click('#calendar-keep');
  await window.waitForFunction(() => document.querySelector('#calendar-saved')?.options.length === 2);
  await window.click('#calendar-import');
  await window.waitForSelector('#calendar-dialog', { state: 'detached' });
  require('node:fs').rmSync(calendarFile, { force: true });

  // The date, with a day the month has. One it doesn't have says so and isn't saved.
  await window.waitForSelector('.date-year');
  await window.fill('.date-year', '212');
  await window.selectOption('.date-month', { label: 'Frostmonth' });
  await window.fill('.date-day', '41');
  await window.waitForSelector('.date-problem:has-text("has 40 days")');
  await window.fill('.date-day', '39');
  await window.waitForSelector('.date-problem', { state: 'hidden' });
  await field(window, 'Told in').locator('input[type="checkbox"]').first().check();
  await saved(window);

  // A second one, long before, with a negative year.
  await window.click('#records-back');
  await window.click('#new-record');
  await window.waitForSelector('.record-page');
  await window.fill('.record-title', 'The first fire');
  await window.selectOption('.date-era', { label: 'BF' });
  await window.fill('.date-year', '-3');
  await saved(window);
  await window.click('#records-back');
  await window.waitForSelector('.record-row');
  await window.click('.sort-head:has-text("When")');
  await window.waitForSelector('th[aria-sort="ascending"]:has-text("When")');
  assert.deepEqual(await window.locator('.record-row .name-cell').allTextContents(), ['The first fire', 'The flood'], 'story order');
  assert.match(await window.locator('.record-row', { hasText: 'The flood' }).innerText(), /39 Frostmonth 212 AF/);
  assert.match(await window.locator('.record-row', { hasText: 'The first fire' }).innerText(), /-3 BF/);

  // A filter in the calendar's own words.
  await window.click('.filter-toggle');
  await window.click('.add-filter');
  await window.selectOption('.filter-row select[aria-label="Field"]', { label: 'When' });
  await window.selectOption('.filter-row select[aria-label="Test"]', 'after');
  await window.fill('.filter-row input[aria-label="Value"]', '1 AF');
  await window.waitForFunction(() => document.querySelectorAll('.record-row').length === 1);

  // It's all still there after a restart.
  await app.close();
  ({ app, window, errors } = await launch());
  await window.click('#mode-records');
  await window.waitForSelector('.record-row');
  await window.locator('.record-row', { hasText: 'The flood' }).click();
  await window.waitForSelector('.date-year');
  assert.equal(await window.inputValue('.date-year'), '212');
  assert.equal(await window.inputValue('.date-day'), '39');
  assert.equal(await window.locator('.date-month option:checked').innerText(), 'Frostmonth');
  assert.equal(await field(window, 'Told in').locator('input[type="checkbox"]').first().isChecked(), true);
  assert.deepEqual(errors, [], 'the window raised no errors');
  await app.close();
  console.log('story dates e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
