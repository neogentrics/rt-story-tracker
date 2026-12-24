'use strict';
// A whole Notion export, in the real app: the folder is chosen, brought in, and the report read.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-notion-app-'));
const out = path.join(work, 'export');
const id = (n) => String(n).padStart(32, 'a');
for (const [file, text] of [
  [`Lamps ${id(1)}.csv`, 'Name,Colour\nHarbour lamp,brass\n'],
  [`Lamps ${id(1)}/Harbour lamp ${id(11)}.md`, '# Harbour lamp\n\nColour: brass\n'],
  [`Tides ${id(2)}.md`, '# Tides\n\nTwice a day.\n'],
]) {
  fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  fs.writeFileSync(path.join(out, file), text);
}

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') },
  });
  try {
    const window = await app.firstWindow();
    const errors = [];
    window.on('pageerror', (error) => errors.push(error.message));
    const send = (command) => app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().endsWith('index.html')).webContents.send('menu:command', value), command);
    await window.waitForSelector('body[data-state="ready"]');
    const clear = () => window.evaluate(() => document.querySelectorAll('dialog').forEach((dialog) => dialog.remove()));
    await clear();
    await window.fill('#new-title', 'The Tin Lighthouse');
    await window.click('#start-project');
    await window.waitForSelector('.ProseMirror');
    await clear();
    await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }); }, out);
    await send('notion-import');
    await window.click('#notion-choose');
    await window.waitForSelector('#notion-run');
    const shot = async (name) => { if (process.env.RTST_SHOTS) await window.screenshot({ path: path.join(process.env.RTST_SHOTS, `${name}.png`) }); };
    await shot('notion-choose');
    await window.click('#notion-run');
    await window.waitForSelector('#notion-report');
    const report = await window.inputValue('#notion-report');
    assert.match(report, /Lamps: 1 row/);
    assert.match(report, /Every page is accounted for\./);
    await shot('notion-report');
    await window.click('#notion-close');
    await window.waitForSelector('#notion-import', { state: 'detached' });
    await window.getByText('Harbour lamp').first().waitFor();
    assert.deepEqual(errors, []);
    console.log('Notion export: ok');
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
