'use strict';
// RT Press starts this app with --send-to=rt-press: with no project open it says what is being asked and what to do, and sends nothing.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-import-'));

(async () => {
  fs.mkdirSync(path.join(work, 'link'));
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--send-to=rt-press'],
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'link') },
  });
  try {
    const window = await app.firstWindow();
    const said = new Promise((resolve) => window.on('dialog', async (dialog) => { const message = dialog.message(); await dialog.dismiss(); resolve(message); }));
    const message = await Promise.race([said, new Promise((resolve) => setTimeout(() => resolve(null), 30000))]);
    assert.match(message ?? '', /RT Press wants to import a book/);
    assert.match(message, /Send to RT Press/);
    assert.equal(await window.locator('#send-press').count(), 0, 'nothing is asked about sending until a book is open');
    console.log('Import from RT Press: ok');
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
