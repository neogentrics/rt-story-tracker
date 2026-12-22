'use strict';
// Adding a font in the real app (recon-theme v0.7.0): the file goes into the app's data folder, reads on the page, is still there after a
// restart, and goes away when removed. The font used is one that ships with the theme, copied under a made-up name.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-fonts-e2e-'));
const profile = path.join(work, 'profile');
const sample = path.join(root, 'src/renderer/shared/theme/fonts/lexend/lexend-latin-wght-normal.woff2');
const mine = path.join(work, 'Made Up.woff2');
fs.copyFileSync(sample, mine);

const launch = async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(work, 'shared'), RTST_WINDOW_SIZE: '1280x820' },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('body[data-state="ready"]');
  return { app, window, errors };
};
const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
const openAppearance = async (app, window) => {
  await menu(app, 'preferences');
  await window.waitForSelector('#preferences[open]');
  await window.click('#prefs-tab-appearance');
};

(async () => {
  let { app, window, errors } = await launch();
  await openAppearance(app, window);
  await window.setInputFiles('#pref-picker .rt-file', mine);
  const option = '#pref-picker [data-sec="fonts"] .rt-opt[data-value="user:Made Up.woff2"]';
  await window.waitForSelector(option);
  await window.waitForFunction(() => document.documentElement.dataset.font === 'user');
  assert.equal(await window.getAttribute(option, 'aria-checked'), 'true');
  assert.ok(fs.existsSync(path.join(profile, 'fonts', 'Made Up.woff2')), 'the file is kept in the data folder');
  assert.match(await window.evaluate(() => document.documentElement.style.getPropertyValue('--font-reading')), /Made Up/);
  assert.ok(await window.evaluate(() => document.fonts.check('16px "Made Up"')), 'the page can draw with it');
  assert.equal(await window.evaluate(() => window.storyTracker.settings().then((saved) => saved.font)), 'user:Made Up.woff2');
  // A file that is not a font is turned away and not kept.
  fs.writeFileSync(path.join(work, 'Not A Font.woff2'), 'only some words');
  await window.setInputFiles('#pref-picker .rt-file', path.join(work, 'Not A Font.woff2'));
  await window.waitForSelector('#pref-picker .rt-error:not([hidden])');
  assert.deepEqual(fs.readdirSync(path.join(profile, 'fonts')), ['Made Up.woff2']);
  await app.close();

  // After a restart it is still chosen, and the very first screen is already set in it.
  ({ app, window, errors } = await launch());
  await window.waitForFunction(() => document.documentElement.dataset.font === 'user');
  assert.match(await window.evaluate(() => document.documentElement.style.getPropertyValue('--font-reading')), /Made Up/);
  await openAppearance(app, window);
  await window.click('#pref-picker [data-sec="fonts"] .rt-remove');
  await window.waitForFunction(() => document.documentElement.dataset.font !== 'user');
  assert.deepEqual(fs.readdirSync(path.join(profile, 'fonts')), [], 'removing takes the file away');
  assert.deepEqual(errors, []);
  await app.close();
  console.log('fonts e2e passed');
})().catch((error) => { console.error(error); process.exit(1); }).finally(() => fs.rmSync(work, { recursive: true, force: true }));
