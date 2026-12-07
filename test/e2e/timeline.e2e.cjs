'use strict';
// The timeline in the real app: set up from nothing, events dated on their own pages, the line with a row for a series, the
// table, a filter, a clash found and said to be meant, the keyboard, and what was chosen still there after a restart.
// Everything is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-timeline-'));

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

const side = '.timeline-side .record-page';
const saved = (window) => window.waitForSelector(`${side} .save-state[data-state="saved"]`, { timeout: 15000 });
const field = (window, name) => window.locator(`${side} .record-field`, { has: window.locator('.field-label, label', { hasText: name }) });
const onLine = (window) => window.locator('.line-row.lane .timeline-event').evaluateAll((nodes) => nodes.map((node) => node.textContent.replace('⚠', '')));

// A new event beside the timeline, with its name and the year it happens.
const newEvent = async (window, title, year) => {
  await window.click('#new-event');
  await window.waitForSelector(`${side} .record-title:focus`);
  await window.fill(`${side} .record-title`, title);
  if (year !== undefined) await field(window, 'When').locator('.date-year').fill(String(year));
  await saved(window);
};

(async () => {
  let { app, window, errors } = await launch();
  window.on('dialog', (dialog) => dialog.accept());
  await window.fill('#new-title', 'Timeline Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');

  // Nothing yet: the calendar, then the two kinds.
  await window.click('#mode-timeline');
  await window.click('#timeline-calendar');
  await window.waitForSelector('#calendar-dialog[open]');
  await window.check('#calendar-normal');
  await window.click('#calendar-save');
  await window.waitForSelector('#calendar-dialog', { state: 'detached' });
  await window.click('#timeline-setup');
  await window.waitForSelector('#new-event');

  await newEvent(window, 'The harbour opens', 100);
  await newEvent(window, 'The long winter', 400);
  await newEvent(window, 'A rumour', undefined);
  await window.click('#timeline-close');
  await window.waitForSelector('.line-row.lane');
  await until(window, () => document.querySelectorAll('.timeline-event').length === 3);
  assert.deepEqual(await onLine(window), ['The harbour opens', 'The long winter'], 'in story order');
  assert.deepEqual(await window.locator('.timeline-undated .timeline-event').allTextContents(), ['A rumour']);
  assert.deepEqual(await window.locator('.date-tick').allTextContents(), ['100', '400']);
  assert.equal(await window.innerText('#clashes-button'), 'No clashes');

  // The first one belongs to the project's book, which gets its own row.
  await window.locator('.timeline-event', { hasText: 'The harbour opens' }).click();
  await window.waitForSelector(`${side} .series-list`);
  await field(window, 'Series or books').locator('input[type="checkbox"]').first().check();
  await saved(window);
  await until(window, () => document.querySelectorAll('.line-row.lane').length === 2);

  // "The long winter" comes after the harbour, and then is dated before it: a clash, on the line and on the page.
  await window.locator('.timeline-event', { hasText: 'The long winter' }).click();
  await until(window, () => document.querySelector('.timeline-side .record-title')?.value === 'The long winter');
  await field(window, 'After').locator('.chip-add').click();
  await window.waitForSelector('.record-picker .picker-row');
  await window.locator('.record-picker .picker-row', { hasText: 'The harbour opens' }).click();
  await field(window, 'When').locator('.date-year').fill('50');
  await saved(window);
  await window.waitForSelector(`${side} .record-clash[data-rule="order"]`);
  await window.waitForSelector('#clashes-button.has-clashes');
  await window.waitForSelector('.timeline-event.clashing');
  await window.click('#clashes-button');
  assert.match(await window.innerText('.timeline-clashes'), /dated before “The harbour opens”/);
  await window.click('.timeline-clashes .clash-meant');
  await window.waitForSelector('#clashes-button:not(.has-clashes)');
  await window.waitForSelector(`${side} .record-clash.meant`);
  // A changed date brings it back.
  await field(window, 'When').locator('.date-year').fill('60');
  await saved(window);
  await window.waitForSelector('#clashes-button.has-clashes');
  await window.click('#clashes-button');
  await window.click('#timeline-close');

  // The keyboard: along a row, and to the row below.
  const winter = window.locator('.timeline-event', { hasText: 'The long winter' });
  await winter.focus();
  await window.keyboard.press('ArrowUp');
  assert.match(await window.evaluate(() => document.activeElement.textContent), /The harbour opens/);
  await window.keyboard.press('ArrowDown');
  assert.match(await window.evaluate(() => document.activeElement.textContent), /The long winter/);
  const before = await window.locator('.line-cell').first().evaluate((node) => node.offsetWidth);
  await window.keyboard.press('-');
  await until(window, (width) => document.querySelector('.line-cell').offsetWidth < width, before);
  assert.match(await window.evaluate(() => document.activeElement.textContent), /The long winter/, 'zooming keeps the keyboard where it was');
  await window.keyboard.press('Enter');
  await window.waitForSelector(side);
  await window.click('#timeline-close');

  // The table, sorted, and filtered to the series.
  await window.click('#timeline-table');
  await window.waitForSelector('.timeline-table');
  const names = () => window.locator('.timeline-table .name-cell').evaluateAll((nodes) => nodes.map((node) => node.textContent.replace('⚠', '')));
  assert.deepEqual(await names(), ['The long winter', 'The harbour opens', 'A rumour']);
  await window.click('[data-sort="date"]');
  assert.deepEqual(await names(), ['The harbour opens', 'The long winter', 'A rumour']);
  await window.selectOption('#timeline-series', { index: 1 });
  assert.deepEqual(await names(), ['The harbour opens']);

  // An event dated from the place it happens: a new place made on the spot, which then lists the event.
  await window.locator('.timeline-table .record-row').first().click();
  await window.waitForSelector(side);
  await field(window, 'Where').locator('.chip-add').click();
  await window.fill('.record-picker .picker-input', 'Salt Quay');
  await window.waitForSelector('.record-picker .picker-row:has-text("New place")');
  await window.keyboard.press('Enter');
  await saved(window);
  await until(window, () => [...document.querySelectorAll('.timeline-table td')].some((cell) => cell.textContent === 'Salt Quay'));
  await window.click('#timeline-open-records');
  await window.waitForSelector('.records-room .record-page');
  await window.locator('.records-room .chip-open', { hasText: 'Salt Quay' }).click();
  await window.waitForSelector('.place-events');
  assert.match(await window.innerText('.place-events'), /The harbour opens/);

  // The way it was being looked at is remembered.
  await app.close();
  ({ app, window, errors } = await launch());
  await window.click('#mode-timeline');
  await window.waitForSelector('.timeline-table');
  assert.equal(await window.locator('.timeline-table .record-row').count(), 1);
  await window.selectOption('#timeline-series', '');
  await window.click('#timeline-line');
  await window.waitForSelector('.line-row.lane');
  assert.deepEqual(errors, [], 'the window raised no errors');
  await app.close();
  console.log('timeline e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
