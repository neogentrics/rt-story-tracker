// Names and dates found in the writing (issue 133), driven as a writer would. Made-up words only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const LINES = [
  'The rain had not stopped when Marit Vale reached the gate of Tollmere. "Open up," Marit said.',
  'Nobody answered. In Tollmere the lamps were out, and Orrin was asleep.',
  'On 3 May 1804 Marit Vale watched Orrin burn the mill at Tollmere.',
  '"You are late," said Orrin. She had walked from Tollmere once before.',
];

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-found-e2e-'));
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(profile, 'shared') },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(error.message));
  await window.waitForSelector('body[data-state="ready"]');
  await window.fill('#new-title', 'The Mill at Tollmere');
  await window.click('#start-project');
  await window.waitForSelector('.page-column .ProseMirror');
  await window.click('.page-column .ProseMirror');
  for (const line of LINES) {
    await window.keyboard.insertText(line);
    await window.keyboard.press('Enter');
  }
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });

  await window.click('#mode-records');
  await window.waitForSelector('#found-review:not([hidden])');
  assert.match(await window.textContent('.found-message'), /^4 things found in your writing are not confirmed yet\./);
  await window.waitForSelector('.records-room .unconfirmed');

  await window.click('#found-review');
  await window.waitForSelector('#found');
  assert.equal(await window.locator('.found-row').count(), 4);
  assert.deepEqual(await window.locator('.found-name').evaluateAll((inputs) => inputs.map((input) => input.value)), ['Marit Vale', 'Orrin', 'Tollmere', 'On 3 May 1804 Marit Vale watched Orrin burn the mill at Tollmere']);
  assert.match(await window.locator('.found-sentence').first().textContent(), /reached the gate/);
  if (process.env.RTST_SHOT) await window.screenshot({ path: process.env.RTST_SHOT });

  // A name typed and not kept is asked about before the window closes.
  await window.locator('.found-name').nth(1).fill('Old Orrin');
  await window.click('#found-close');
  await window.click('#discard-typed-no');
  await window.locator('.found-row').nth(1).locator('.found-keep').click();
  await window.waitForFunction(() => document.querySelectorAll('.found-row').length === 3);
  // A place that is really a group.
  await window.locator('.found-row').nth(1).locator('.found-sort').selectOption('group');
  await window.locator('.found-row').nth(1).locator('.found-keep').click();
  await window.waitForFunction(() => document.querySelectorAll('.found-row').length === 2);
  await window.locator('.found-row').first().locator('.found-remove').click();
  await window.waitForFunction(() => document.querySelectorAll('.found-row').length === 1);
  await window.click('#found-close');
  await window.waitForSelector('#found', { state: 'detached' });

  // What is left is on the Timeline, marked.
  await window.click('#mode-timeline');
  await window.waitForSelector('.timeline-room .unconfirmed');
  await window.click('#found-keep-all');
  await window.waitForSelector('.timeline-room .unconfirmed', { state: 'detached' });
  assert.equal(await window.isHidden('#found-review'), true);

  // Scanning again brings nothing back.
  await window.click('#scan-book');
  await window.waitForFunction(() => /Nothing new/.test(document.querySelector('.found-message').textContent));

  await window.click('#mode-write');
  assert.equal(await window.isHidden('.found-strip'), true);
  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
  console.log('found e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
