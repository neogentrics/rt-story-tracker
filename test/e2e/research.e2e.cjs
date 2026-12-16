'use strict';
// 3.15.2 in the real app: moving a filed clip into Research, a source's page with its picture and PDF, and the new screens read in
// every theme and look. Everything is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { AppLink } = require('../../src/main/app-link');
const { THEMES } = require('../../src/shared/themes');
const until = require('./until.cjs');
const { frames, measure } = require('./measure.cjs');

process.env.RTST_LOOKS_MARGIN ??= '0.2';

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-research-'));
const files = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-research-files-'));
const shots = process.env.RTST_SHOTS;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);

const PAGE = {
  'copy address': '.copy-address',
  'files heading': '.source-files h3',
  'files note': '.source-files .quiet-note:not(.source-file-status)',
  'file names': '.source-file-list .attachment-name span',
  'file sizes': '.source-file-list .attachment-name small',
  'file buttons': '.source-file-list button:not(.source-remove)',
  'add files': '.source-add',
  'filed button': '#filed-clips-button',
};
const FILED = {
  'filed heading': '#filed-clips h2',
  'filed words': '#filed-clips .quiet-note',
  'filed choices': '.filed-clip .filed-title, .filed-clip small, #filed-clips label.check',
  'filed actions': '#filed-clips .dialog-actions button:not(:disabled)',
};
const PDF = { 'pdf note': '#pdf-words .quiet-note', 'pdf words': '.pdf-words p', 'pdf buttons': '#pdf-words .dialog-actions button' };
const INBOX = { 'inbox words': '#inbox .quiet-note, #inbox-source, #inbox .field > span', 'inbox box': '#inbox-about', 'inbox buttons': '#inbox .dialog-actions button' };

(async () => {
  const document = await PDFDocument.create();
  document.addPage().drawText('The grey heron nests in the tallest alder.', { x: 50, y: 700, size: 12, font: await document.embedFont(StandardFonts.Helvetica) });
  const pdf = path.join(files, 'birds.pdf');
  fs.writeFileSync(pdf, await document.save());
  const picture = path.join(files, 'heron.png');
  fs.writeFileSync(picture, PNG);

  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(profile, 'shared') },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize({ width: 1200, height: 1100 });
  await window.evaluate(() => {
    const still = new CSSStyleSheet();
    still.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; }');
    document.adoptedStyleSheets = [still];
  });
  await window.fill('#new-title', 'Research Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');

  const set = async (theme, surface) => {
    await window.evaluate((wanted) => window.storyTracker.saveSettings(wanted), { theme, surface });
    await menu(app, 'settings-changed');
    await until(window, async () => {
      const saved = await window.storyTracker.settings();
      return saved.theme === 'system' || window.document.documentElement.dataset.theme === saved.theme;
    });
    await frames(window);
  };
  const only = process.env.RTST_LOOKS?.split(',');
  const combos = Object.entries(THEMES)
    .flatMap(([id, theme]) => (theme.flat ? [[id, 'solid']] : theme.glass ? [[id, 'glass']] : [[id, 'solid'], [id, 'metallic'], [id, 'glass'], [id, 'crystal'], [id, 'neon'], [id, 'matte'], [id, 'retro'], [id, 'holographic'], [id, 'carbon']]))
    .filter(([id, look]) => !only || only.includes(`${id}:${look}`) || only.includes(look) || only.includes(id));
  const bad = [];
  const everywhere = async (where, groups) => {
    for (const [theme, look] of combos) {
      await set(theme, look);
      let { failures, counts } = await measure(window, groups);
      // As in look.e2e: what falls short is looked at again.
      if (failures.length) {
        await new Promise((resolve) => { setTimeout(resolve, 1000); });
        ({ failures, counts } = await measure(window, groups));
      }
      for (const [name, count] of Object.entries(counts)) assert.ok(count > 0, `nothing to measure for “${name}” in ${where}`);
      bad.push(...failures.map((one) => ({ where: `${where}, ${theme} ${look}`, ...one })));
      if (shots && ['light:solid', 'dark:glass', 'light:crystal'].includes(`${theme}:${look}`)) await window.screenshot({ path: path.join(shots, `${where}-${theme}-${look}.png`) });
    }
    await set('system', 'solid');
    console.log(`  ${where}: measured in ${combos.length}`);
  };

  // A web clip arrives from Recon Browser, played by this test, and is offered as a Research record.
  await menu(app, 'preferences');
  await window.waitForSelector('#preferences[open]');
  await window.click('#prefs-tab-apps');
  await window.check('#pref-link');
  await window.click('#pref-close');
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  let links = {};
  const browser = new AppLink({
    folder: path.join(profile, 'shared'), dataDir: files, version: '1.3.0', id: 'recon-browser', name: 'Recon Browser',
    load: () => ({ ...links }), save: (kept) => { links = kept; }, ask: async () => true, open: async () => {},
  });
  await browser.start();
  await until(window, async () => (await window.storyTracker.linkStatus()).on !== false);
  await browser.pairWith('rt-story-tracker');
  await browser.send('rt-story-tracker', { name: 'Weirs', text: '---\nsource_url: https://example.com/weirs\n---\nA weir holds water.', kind: 'research' });
  await window.waitForSelector('#inbox[open]');
  await everywhere('inbox', INBOX);
  await window.click('#inbox-drop');
  await window.waitForSelector('#inbox', { state: 'detached' });
  await browser.stop();

  // A clip as 3.15.1 filed it: a chapter in a book called Research, with its source at the top.
  await window.click('#add-book');
  await window.fill('.rename', 'Research');
  await window.keyboard.press('Enter');
  await window.waitForSelector('.rename', { state: 'detached' });
  await window.click('.ProseMirror');
  for (const line of ['source_url: https://example.com/herons', 'source_title: On herons', 'source_author: A. Reeve']) {
    await window.keyboard.type(line);
    await window.keyboard.press('Enter');
  }
  await window.keyboard.type('Herons wait in the shallows.');
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });

  // Records offers to move it. Nothing is ticked, and nothing moves without a tick.
  await window.click('#mode-records');
  await window.click('#filed-clips-button');
  await window.waitForSelector('#filed-clips[open]');
  assert.equal(await window.locator('#filed-move').isDisabled(), true);
  assert.equal(await window.locator('.filed-clip input:checked').count(), 0);
  await window.locator('.filed-clip', { hasText: 'On herons' }).locator('input').check();
  await everywhere('filed-clips', FILED);
  await window.click('#filed-move');
  await window.waitForSelector('#filed-clips', { state: 'detached' });
  await window.locator('.record-table-wrap', { hasText: 'A. Reeve' }).waitFor();
  assert.equal(await window.locator('#filed-clips-button').isHidden(), true, 'nothing left to offer');

  // The source's page: its address, a picture and a PDF.
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: chosen });
  }, [pdf, picture]);
  await window.locator('.record-row').first().click();
  await window.waitForSelector('.record-page .source-files');
  await window.click('.copy-address');
  await window.waitForFunction(() => document.querySelector('.source-actions .quiet-note')?.textContent !== '');
  assert.equal(await window.textContent('.source-actions .quiet-note'), 'Copied.');
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'https://example.com/herons');
  await window.click('.source-add');
  await window.waitForFunction(() => document.querySelectorAll('.source-file-list li').length === 2);
  await window.waitForFunction(() => document.querySelector('.source-file-list img')?.naturalWidth === 1);

  // The button for filed clips is shown by hand, to be measured with the rest of the page.
  await window.evaluate(() => { document.querySelector('#filed-clips-button').hidden = false; });
  if (shots) await window.screenshot({ path: path.join(shots, 'before-page.png') });
  // The source's page has the citation fields now, so it's taller than the window was. It's shown from its top, in a window tall enough for the rest.
  await window.setViewportSize({ width: 1200, height: 1500 });
  await window.locator('.copy-address').scrollIntoViewIfNeeded();
  await everywhere('source-page', PAGE);

  // The PDF shows its words, with Save a copy for the pages.
  const saved = path.join(files, 'copy.pdf');
  await app.evaluate(({ dialog }, to) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: to });
  }, saved);
  await window.click('.source-words');
  await window.locator('.pdf-words', { hasText: 'grey heron' }).waitFor();
  await everywhere('pdf-words', PDF);
  await window.click('#pdf-save');
  for (let tries = 0; !fs.existsSync(saved) && tries < 100; tries += 1) await new Promise((resolve) => { setTimeout(resolve, 100); });
  assert.deepEqual(fs.readFileSync(saved), fs.readFileSync(pdf));
  await window.click('#pdf-close');

  await window.click('.source-look');
  await window.waitForSelector('#source-look img.file-picture');
  await window.click('#source-look-close');

  // Under canon lock nothing is added or taken away.
  await window.check('#canon-lock');
  await window.waitForSelector('.record-page.canon-locked');
  assert.equal(await window.locator('.source-add').isDisabled(), true);
  assert.equal(await window.locator('.source-remove').first().isDisabled(), true);
  assert.equal(await window.locator('.source-save').first().isDisabled(), false);

  assert.deepEqual(errors, []);
  assert.deepEqual(bad.map((one) => `${one.where}: ${one.name} ${one.who} ${one.worst} on ${one.behind}`), []);
  await app.close();
  console.log('research e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
