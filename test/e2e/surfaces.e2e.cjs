// Words that sit straight on a panel or on the backdrop, where some looks are dark or woven even in a light theme: a note as it's
// typed in the comment box, and the way back from a record. Measured from the pixels on screen, as look.e2e.cjs does.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');
const { frames, measure } = require('./measure.cjs');

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-surfaces-'));
const THEMES = ['light', 'sepia', 'cyber-light'];
const LOOKS = ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon'];

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(profile, 'shared') },
  });
  try {
    const window = await app.firstWindow();
    const errors = [];
    window.on('pageerror', (error) => errors.push(String(error)));
    window.on('dialog', (dialog) => dialog.accept());
    await window.waitForSelector('body[data-state="ready"]');
    await window.evaluate(() => {
      // Colours at rest, not the middle of a fade.
      const still = new CSSStyleSheet();
      still.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; }');
      document.adoptedStyleSheets = [still];
    });
    await window.setViewportSize({ width: 1200, height: 800 });
    await window.fill('#new-title', 'Surfaces');
    await window.click('#start-project');
    await window.waitForSelector('.page-column .ProseMirror');
    await window.click('.page-column .ProseMirror');
    await window.keyboard.type('A plain line about a lantern.');
    await window.click('#mode-records');
    await window.click('.template-card[data-template="series"] .use-template');
    await window.waitForSelector('.record-browser');
    await window.click('#new-record');
    await window.waitForSelector('.record-page');

    const bad = [];
    const check = async (where, groups) => {
      await window.mouse.move(2, 798);
      await frames(window);
      const { failures, counts } = await measure(window, groups);
      for (const [name, count] of Object.entries(counts)) assert.ok(count > 0, `nothing to measure for “${name}” ${where}`);
      bad.push(...failures.map((one) => `${where}: ${one.name} ${one.worst} on ${one.behind}`));
    };
    for (const theme of THEMES) {
      // Every look on the plain theme, and on the others the three whose panels or backdrop go furthest from the page.
      for (const look of theme === 'light' ? LOOKS : ['neon', 'retro', 'carbon']) {
        await window.evaluate((wanted) => window.storyTracker.saveSettings(wanted), { theme, surface: look, mode: 'light' });
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'settings-changed'));
        await until(window, ([one, other]) => document.documentElement.dataset.theme === one && document.documentElement.dataset.surface === other, [theme, look]);
        await window.click('#mode-records');
        await window.waitForSelector('#records-back');
        await check(`on a record, ${theme} ${look}`, { 'way back': '#records-back' });
        await window.click('#mode-write');
        await window.waitForSelector('.page-column .ProseMirror');
        await window.click('.page-column .ProseMirror');
        await window.keyboard.press('ControlOrMeta+a');
        // The page has to have taken the selection, or the button only warns.
        await until(window, () => window.getSelection().toString().length > 0);
        await window.click('.tool.add-comment');
        await window.waitForSelector('.comment-box', { timeout: 5000 }).catch(async (error) => {
          console.log(`no box, ${theme} ${look}: ${await window.evaluate(() => document.querySelector('.comments')?.outerHTML.slice(0, 300) + ' | ' + document.querySelector('.error, .banner, [role="alert"]')?.textContent)}`);
          throw error;
        });
        await window.fill('.comment-box', 'A typed note about the lantern.');
        await check(`typing a comment, ${theme} ${look}`, { 'comment box': '.comment-box' });
        await window.click('.comment-form button:has-text("Cancel")');
      }
    }
    assert.deepEqual(bad, [], 'every word can be read');
    assert.deepEqual(errors, []);
    console.log('surfaces: ok');
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
