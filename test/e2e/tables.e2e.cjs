// Tables, in the real app: put one in from the toolbar, fill it with Tab, add a row, close the app and find it there again. A
// pasted table with joined cells arrives as a plain grid.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-tables-'));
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
  await window.fill('#new-title', 'Table test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');

  await window.click('.table-tool');
  await window.getByRole('menuitem', { name: 'Insert a table with 3 columns' }).click();
  await window.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror') && document.querySelector('.ProseMirror th'));
  for (const word of ['Lamp', 'Colour', 'Where', 'Harbour', 'brass', 'north']) {
    await window.keyboard.type(word);
    await window.keyboard.press('Tab');
  }
  await window.click('.table-tool');
  await window.getByRole('menuitem', { name: 'Add a row below' }).click();
  const cells = () => window.evaluate(() => [...document.querySelectorAll('.ProseMirror tr')].map((row) => [...row.children].map((cell) => `${cell.tagName === 'TH' ? '*' : ''}${cell.textContent}`).join('|')));
  const filled = await cells();
  assert.deepEqual(filled.slice(0, 2), ['*Lamp|*Colour|*Where', 'Harbour|brass|north']);
  assert.equal(filled.length, 4);
  assert.equal(await window.getAttribute('.table-tool', 'aria-pressed'), 'true');
  if (process.env.RTST_SHOTS) await window.screenshot({ path: path.join(process.env.RTST_SHOTS, 'table.png') });
  await app.close();

  ({ app, window } = await launch());
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('.ProseMirror table');
  assert.deepEqual(await cells(), filled, 'the table is there after closing the app');

  await window.click('.ProseMirror');
  await window.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await window.keyboard.press('Delete');
  await app.evaluate(({ clipboard, ClipboardItem }) => clipboard.write([new ClipboardItem({ 'text/html': '<table><tr><td colspan="2">Wide</td></tr><tr><td>Left</td><td>Right</td></tr></table>', 'text/plain': 'Wide' })]));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.paste());
  await window.locator('.ProseMirror').getByText('Right', { exact: true }).waitFor();
  assert.deepEqual(await cells(), ['Wide|', 'Left|Right']);

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('tables e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
