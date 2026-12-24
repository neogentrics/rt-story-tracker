'use strict';
// "What's new", in the real app: nothing on a first run, the notes once after an update, and again from Help whenever asked.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-whats-new-'));
const settingsFile = path.join(work, 'profile', 'library', 'settings.json');
const saved = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8'));

async function open() {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared'), RTST_WHATSNEW: '1' },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('body[data-state="ready"]');
  return { app, window, errors };
}

(async () => {
  // A first run: no window, and the version is remembered.
  let { app, window, errors } = await open();
  const version = await app.evaluate(({ app: electronApp }) => electronApp.getVersion());
  await window.waitForTimeout(1500);
  assert.equal(await window.locator('#whatsNew[open]').count(), 0, 'nothing on a first run');
  assert.equal(saved().seenVersion, version);
  await app.close();

  // After an update: the notes, with the plain points first.
  fs.writeFileSync(settingsFile, JSON.stringify({ ...saved(), seenVersion: '4.0.9' }));
  ({ app, window, errors } = await open());
  const box = window.locator('#whatsNew[open]');
  await box.waitFor();
  assert.match(await box.locator('#whatsNewTitle').textContent(), new RegExp(version.replaceAll('.', '\\.')));
  assert.ok((await box.locator('.wn-points li').count()) > 0, 'the plain points are there');
  if (process.env.RTST_SHOTS) await window.screenshot({ path: path.join(process.env.RTST_SHOTS, 'whats-new.png') });
  await window.keyboard.press('Escape');
  assert.equal(await window.locator('#whatsNew[open]').count(), 0, 'Esc closes it');
  assert.equal(saved().seenVersion, version);
  await app.close();

  // Not again, until it is asked for from Help.
  ({ app, window, errors } = await open());
  await window.waitForTimeout(1500);
  assert.equal(await window.locator('#whatsNew[open]').count(), 0, 'only once');
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu().items.find((item) => item.label === 'Help').submenu.items.find((item) => item.label === 'What’s New').click();
  });
  await window.locator('#whatsNew[open]').waitFor();
  await window.click('#whatsNewClose');
  assert.equal(await window.locator('#whatsNew[open]').count(), 0);

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true });
  console.log('whats-new: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
