'use strict';
// A chapter edited in RT Markdown Reader and sent back (3.17). A small AppLink in this test plays the Reader. The project
// has a password, which is the case that has to leave nothing readable behind.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppLink, call } = require('../../src/main/app-link');
const tool = require('./tool.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-trip-'));
const shared = path.join(work, 'shared');
const profile = path.join(work, 'profile');
const PASSWORD = 'seven silver spoons';

const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);

/** Every file the test's profile and temporary folder hold with one of these words in it. */
function filesWith(words, dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) filesWith(words, full, found);
    else if (entry.isFile()) {
      let data;
      try { data = fs.readFileSync(full); } catch { continue; }
      if (words.some((word) => data.includes(Buffer.from(word)) || data.includes(Buffer.from(word, 'utf16le')))) found.push(path.relative(work, full));
    }
  }
  return found;
}

(async () => {
  let links = {};
  const received = [];
  fs.mkdirSync(path.join(work, 'reader'));
  const reader = new AppLink({
    folder: shared,
    dataDir: path.join(work, 'reader'),
    version: '3.17.2',
    id: 'rt-markdown-reader',
    name: 'RT Markdown Reader',
    load: () => ({ ...links }),
    save: (saved) => { links = saved; },
    ask: async () => true,
    open: async () => {},
  });
  // As the Reader answers from 3.17.2: it says it can take a trip, and it keeps what it's sent.
  const handle = reader.handle.bind(reader);
  reader.handle = (method, params) => {
    if (method === 'hello') return { ...handle(method, params), features: ['trip'] };
    if (method === 'open_document') { received.push(params); return { opened: true }; }
    return handle(method, params);
  };
  await reader.start();

  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: shared, RTST_INSTALLED_LAUNCH: process.execPath },
  });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  window.on('dialog', (dialog) => dialog.accept());
  await window.fill('#new-title', 'The Long Road');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  await window.keyboard.type('The Quillonberry gate was shut.');
  await window.keyboard.press('Enter');
  await window.keyboard.type('Nobody came.');

  await menu(app, 'preferences');
  await window.waitForSelector('#preferences[open]');
  await window.click('#prefs-tab-apps');
  await window.check('#pref-link');
  await window.click('[aria-label="Link RT Markdown Reader"]');
  await window.waitForSelector('[aria-label="Remove the link to RT Markdown Reader"]');
  await window.click('#pref-close');

  await tool(window, '.security-button');
  await window.fill('#new-password', PASSWORD);
  await window.fill('#new-password-again', PASSWORD);
  await window.click('#security-next');
  await window.check('#recovery-saved');
  await window.click('#recovery-continue');
  await window.waitForSelector('#security-done');
  await window.click('#security-done');
  await window.locator('#chapter-list .row').first().click();
  await window.waitForSelector('.ProseMirror');

  // Over it goes, though the project has a password: only over the link.
  await menu(app, 'reader-edit');
  await window.waitForFunction(() => document.querySelector('#room-message')?.textContent.includes('Choose Send Back'));
  assert.equal(received.length, 1);
  assert.equal(received[0].text, 'The Quillonberry gate was shut.\n\nNobody came.');
  assert.match(received[0].trip, /^[A-Za-z0-9._:-]+:[A-Za-z0-9._:-]+$/);

  const { endpoint } = JSON.parse(fs.readFileSync(path.join(shared, 'rt-story-tracker.json'), 'utf8'));
  const sendBack = (text, trip = received[0].trip) => call(endpoint, 'return_document', { app: 'rt-markdown-reader', key: links['rt-story-tracker'].key, trip, text }, 10000);

  await assert.rejects(sendBack('x', 'nope:nothing'), /Open that book/);

  // It comes back with one line changed. Nothing is changed until it's been looked at.
  await sendBack('The Quillonberry gate was shut.\n\nMarrowgate came.');
  await window.waitForSelector('#trip-dialog[open]');
  assert.equal(await window.locator('.trip-change').count(), 1);
  assert.match(await window.textContent('.ProseMirror'), /Nobody came\./);
  await window.click('#trip-later');
  await window.waitForSelector('#trip-dialog', { state: 'detached' });

  // Asking to edit it again shows what's waiting instead of sending over it.
  await menu(app, 'reader-edit');
  await window.waitForSelector('#trip-dialog[open]');
  assert.equal(received.length, 1);
  await window.click('#trip-apply');
  await window.waitForSelector('#trip-dialog', { state: 'detached' });
  await window.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('Marrowgate came.'));

  // Both sides change the same line: she has to choose.
  await window.locator('.ProseMirror p').last().click();
  await window.keyboard.press('End');
  await window.keyboard.type(' Late.');
  await sendBack('The Quillonberry gate was shut.\n\nMarrowgate left.');
  await window.waitForSelector('#trip-dialog[open]');
  assert.match(await window.textContent('.trip-warning'), /You changed this here too/);
  assert.equal(await window.isDisabled('#trip-apply'), true);
  await window.check('.trip-change input[value="keep"]');
  await window.click('#trip-apply');
  await window.waitForSelector('#trip-dialog', { state: 'detached' });
  assert.match(await window.textContent('.ProseMirror'), /Marrowgate came\. Late\./);

  await app.close();
  await reader.stop();
  assert.deepEqual(filesWith(['Quillonberry', 'Marrowgate'], work), [], 'a password-protected chapter is nowhere in the clear');
  console.log('trip e2e: all passed');
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
