'use strict';
// 3.15 in the real app: a jotted idea that becomes a book, lore pages brought in and written, a dictionary word the spell checker
// is told to skip without it reaching the computer's spelling list, and the shared update card. Everything is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-lore-'));
const pages = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-lore-pages-'));
fs.writeFileSync(path.join(pages, 'Salt magic.md'), '# Salt magic\n\nSee [what it costs](Salt%20magic/Costs.md).\n');
fs.mkdirSync(path.join(pages, 'Salt magic'));
fs.writeFileSync(path.join(pages, 'Salt magic', 'Costs.md'), 'Paid in years.\n');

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
const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
const update = (app, status) => app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].webContents.send('update:status', value), status);
const spellingList = (app) => app.evaluate(({ session }) => session.defaultSession.listWordsInSpellCheckerDictionary());
const useTemplate = async (window, id) => {
  await window.click('#show-templates');
  await window.click(`dialog[open] .template-card[data-template="${id}"] .use-template`);
  await window.waitForSelector('dialog[open]', { state: 'detached' });
};
const openKind = (window, name) => window.locator('#type-list .row-main', { hasText: name }).click();

(async () => {
  const { app, window, errors } = await launch();
  window.on('dialog', (dialog) => dialog.accept());
  await window.fill('#new-title', 'Lore Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');

  // An idea, jotted while writing, with its key.
  await window.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+K' : 'Control+Shift+K');
  if (!(await window.locator('#jot-idea').count())) await menu(app, 'jot-idea');
  await window.fill('#idea-title', 'The bell under the lake');
  await window.fill('#idea-text', 'It rings in hard frost.');
  await window.click('#idea-save');
  await window.waitForSelector('#jot-idea', { state: 'detached' });
  await window.click('#message-action');
  await window.waitForSelector('.record-page #idea-book');
  await window.fill('.record-page .new-choice', 'winter');
  await window.press('.record-page .new-choice', 'Enter');
  await saved(window);
  await window.click('#idea-book');
  await window.waitForFunction(() => document.querySelector('.room-message')?.textContent.includes('is a book now'));
  await window.click('#mode-write');
  await window.waitForSelector('.row-title:text("The bell under the lake")');

  // Lore: a folder of pages, then the page itself.
  await window.click('#mode-records');
  await useTemplate(window, 'lore');
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, pages);
  await openKind(window, 'Lore');
  await window.click('#import-pages');
  await window.waitForFunction(() => document.querySelector('.room-message')?.textContent.includes('Brought in 2 pages with 1 link'));
  await window.locator('.record-tree [role="treeitem"][aria-label="Costs"][aria-level="2"]').waitFor();
  await window.locator('.record-tree .tree-name', { hasText: 'Salt magic' }).click();
  await window.waitForSelector('.record-page .record-notes-text .mention-mark');
  assert.equal(await window.locator('.lore-details').evaluate((node) => node.open), false, 'the fields are folded away');
  await window.locator('.record-notes-text p').first().click();
  await window.keyboard.press('End');
  await window.keyboard.type(' Ask the ferrywoman.');
  await saved(window);
  await window.click('.page-history');
  await window.waitForSelector('#history .history-row');
  await window.click('#history-close');

  // A dictionary word: marked to be skipped on the page, and never put in the computer's spelling list.
  const before = await spellingList(app);
  await useTemplate(window, 'word');
  await openKind(window, 'Word');
  await window.click('#new-record');
  await window.waitForSelector('.record-page');
  await window.fill('.record-title', 'Quorrim');
  await saved(window);
  await window.click('#mode-write');
  await window.locator('.page-text').click();
  await window.keyboard.type('The quorrim rose. Zzarb did not.');
  await window.waitForSelector('.page-text .own-word[spellcheck="false"]');
  assert.deepEqual(await window.locator('.page-text .own-word').allTextContents(), ['quorrim']);
  assert.deepEqual(await spellingList(app), before, 'nothing was added to the computer’s list');

  // The shared update card: it doesn't take the keyboard, Later leaves a dot, and a newer version brings it back.
  await window.locator('.page-text').click();
  await update(app, { state: 'ready', version: '9.0.0' });
  const card = window.locator('.rt-update-notice');
  await card.waitFor();
  assert.match(await card.innerText(), /Version 9\.0\.0 is ready to install/);
  assert.equal(await window.evaluate(() => document.activeElement.classList.contains('page-text')), true);
  for (const theme of ['light', 'dark']) {
    for (const surface of ['glass', 'metallic', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']) {
      const colour = await card.evaluate((node, [name, look]) => {
        Object.assign(document.documentElement.dataset, { theme: name, surface: look });
        return getComputedStyle(node).backgroundColor;
      }, [theme, surface]);
      assert.doesNotMatch(colour, /rgba\([^)]*,\s*0?\.\d+\)|transparent|\/\s*0?\.\d+\)/, `solid in ${theme} ${surface}`);
    }
  }
  await card.locator('.rt-update-later').click();
  await card.waitFor({ state: 'hidden' });
  await window.waitForSelector('.prefs-button[data-update-dot]');
  await update(app, { state: 'available', version: '9.0.1', url: 'https://example.invalid/' });
  await card.waitFor();
  assert.match(await card.innerText(), /Version 9\.0\.1 is available/);
  assert.match(await card.innerText(), /Open the download page/);
  await card.locator('.rt-update-later').focus();
  await window.keyboard.press('Escape');
  await card.waitFor({ state: 'hidden' });
  await update(app, { state: 'downloading', version: '9.0.2' });
  assert.equal(await card.isVisible(), false);

  // In a narrow window the card still fits, and the dot is on whatever now holds Preferences.
  await update(app, { state: 'ready', version: '9.1.0' });
  await app.evaluate(({ BrowserWindow }) => {
    const [win] = BrowserWindow.getAllWindows();
    win.setMinimumSize(300, 300);
    win.setSize(620, 600);
  });
  await window.waitForFunction(() => innerWidth < 700);
  const box = await card.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= (await window.evaluate(() => innerWidth)), 'the card fits');
  await card.locator('.rt-update-later').click();
  await window.waitForFunction(() => {
    const dot = document.querySelector('[data-update-dot]');
    return dot && dot.offsetParent !== null;
  });

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
  fs.rmSync(pages, { recursive: true, force: true });
  console.log('Lore, ideas, the dictionary and the update card: passed.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
