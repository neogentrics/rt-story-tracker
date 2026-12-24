'use strict';
// The Universe Bible, in the real app: a project with a lore page is saved as one file.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-bible-'));
const out = path.join(work, 'bible.md');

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
    await window.evaluate(async () => {
      const api = window.storyTracker;
      const kind = await api.createRecordType({ title: 'Lamps', fields: [{ name: 'Colour', kind: 'text' }] });
      await api.createRecord({ typeId: kind.id, title: 'The harbour lamp', values: {} });
    });
    await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, out);

    await send('bible');
    await window.waitForSelector('#bible[open]');
    if (process.env.RTST_SHOTS) await window.screenshot({ path: path.join(process.env.RTST_SHOTS, 'bible.png') });
    await window.click('#bible-save');
    await window.waitForFunction(() => document.getElementById('bible-status').textContent.startsWith('Saved'));
    const text = fs.readFileSync(out, 'utf8');
    assert.match(text, /^# The Tin Lighthouse: Universe Bible/);
    assert.match(text, /## Lamps/);
    assert.match(text, /### The harbour lamp/);
    await window.click('#bible-close');
    await window.waitForSelector('#bible', { state: 'detached' });
    assert.deepEqual(errors, []);
    console.log('Universe Bible: ok');
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
