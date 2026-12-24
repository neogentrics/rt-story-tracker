// The Help Center in the real app: the numbered guides, the search over them, and a link that opens a setting.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-help-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.fill('#new-title', 'Help test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await app.evaluate(({ Menu }) => {
    const find = (items) => items.reduce((found, item) => found ?? (item.label === 'Help Center' ? item : item.submenu ? find(item.submenu.items) : null), null);
    find(Menu.getApplicationMenu().items).click();
  });

  await window.locator('#help-start h3', { hasText: '1. Getting started' }).waitFor();
  const all = await window.locator('.help-topic').count();
  assert.ok(all >= 20, String(all));
  await window.fill('#help-search', 'reading mode');
  await window.getByText(/guides? found\./).waitFor();
  assert.ok((await window.locator('.help-topic').count()) < all);
  await window.fill('#help-search', 'qqqqzzzz');
  await window.getByText('No guide has all of those words.').waitFor();
  await window.fill('#help-search', '');
  await window.locator('.help-contents button', { hasText: 'Connect Claude' }).click();
  await window.locator('#help-claude [data-do="preferences:ai"]').click();
  await window.locator('#preferences[open] #prefs-pane-ai').waitFor();
  assert.equal(await window.locator('#help-dialog').count(), 0);

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('help e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
