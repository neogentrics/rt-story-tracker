// Quick Open and the command palette in the real app: jump to a chapter and to a record by a few letters, and run a command
// by name, all from the keyboard.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-quick-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.fill('#new-title', 'Quick test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.evaluate(async () => {
    const overview = await window.storyTracker.recordsOverview();
    const type = overview.types[0] ?? (await window.storyTracker.createRecordType({ title: 'People' }));
    await window.storyTracker.createRecord({ typeId: type.id, title: 'Lantern keeper' });
  });

  // A command from the menus, sent as the menu sends it.
  const menu = (label) => app.evaluate(({ Menu }, wanted) => {
    const find = (items) => items.reduce((found, item) => found ?? (item.label === wanted ? item : item.submenu ? find(item.submenu.items) : null), null);
    find(Menu.getApplicationMenu().items).click();
  }, label);
  const names = () => window.locator('.quick-row .quick-name').allTextContents();

  await menu('Command Palette…');
  await window.waitForSelector('.quick-dialog[open]');
  await window.keyboard.type('new chap');
  assert.equal((await names())[0], 'New chapter');
  await window.keyboard.press('Enter');
  await window.waitForSelector('.quick-dialog', { state: 'detached' });
  await window.getByText('Chapter 2').first().waitFor();

  await menu('Quick Open…');
  await window.keyboard.type('chapter 1');
  assert.equal((await names())[0], 'Chapter 1');
  await window.keyboard.press('Enter');
  await window.waitForFunction(() => document.querySelector('#chapter-list [aria-current="true"]')?.textContent.includes('Chapter 1'));

  await menu('Quick Open…');
  await window.keyboard.type('lantern');
  await window.locator('.quick-row', { hasText: 'Lantern keeper' }).waitFor();
  await window.keyboard.press('Enter');
  await window.waitForFunction(() => [...document.querySelectorAll('.record-title')].some((node) => node.value === 'Lantern keeper' && node.offsetParent));

  // Escape closes it and nothing else happens. A name nothing has says so.
  await window.keyboard.press(`${MOD}+K`);
  if (!(await window.locator('.quick-dialog[open]').count())) await menu('Command Palette…');
  await window.keyboard.type('qqqq');
  await window.getByText('Nothing by that name.').waitFor();
  await window.keyboard.press('Escape');
  await window.waitForSelector('.quick-dialog', { state: 'detached' });

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('quick open e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
