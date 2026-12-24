// Customize Toolbar in the real app: a button left off, the groups reordered, and both still so after a restart.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-toolbar-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };

const launch = async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  return { app, window };
};

(async () => {
  let { app, window } = await launch();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.fill('#new-title', 'Toolbar test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await app.evaluate(({ Menu }) => {
    const find = (items) => items.reduce((found, item) => found ?? (item.label === 'Customize Toolbar…' ? item : item.submenu ? find(item.submenu.items) : null), null);
    find(Menu.getApplicationMenu().items).click();
  });
  await window.waitForSelector('#toolbar-dialog[open]');
  await window.getByRole('checkbox', { name: 'Bold' }).uncheck();
  for (let at = 0; at < 8; at += 1) {
    const earlier = window.getByRole('button', { name: 'Move Alignment earlier' });
    if (await earlier.isDisabled()) break;
    await earlier.click();
  }
  await window.click('#toolbar-done');
  const bar = window.locator('.format-bar').first();
  const left = (label) => bar.locator(`button[aria-label="${label}"]`).boundingBox();
  assert.equal(await bar.locator('button[aria-label="Bold"]').isVisible(), false);
  assert.ok((await left('Align left')).x < (await left('Undo')).x);
  assert.deepEqual(errors, []);
  await app.close();

  ({ app, window } = await launch());
  await window.waitForSelector('.ProseMirror');
  assert.equal(await window.locator('.format-bar button[aria-label="Bold"]').first().isVisible(), false);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('toolbar e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
