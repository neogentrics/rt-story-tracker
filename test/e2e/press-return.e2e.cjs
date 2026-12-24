'use strict';
// A book sent back by RT Press. A small AppLink in this test plays Press: it links, sends the request, and the author's choices
// are made in the window. The words are made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { strToU8, zipSync } = require('fflate');
const { AppLink, call } = require('../../src/main/app-link');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-press-back-'));
const shared = path.join(work, 'shared');

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

(async () => {
  let links = {};
  fs.mkdirSync(path.join(work, 'press'));
  const press = new AppLink({
    folder: shared,
    dataDir: path.join(work, 'press'),
    version: '2.12.0',
    id: 'rt-press',
    name: 'RT Press',
    load: () => ({ ...links }),
    save: (saved) => { links = saved; },
    ask: async () => true,
    open: async () => {},
  });
  await press.start();

  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: shared },
  });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  // Every question the app asks in a system box is answered with its first button: Link, then Look Now.
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await window.fill('#new-title', 'Sent back');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  await window.keyboard.type('The lantren was lit.');

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'preferences'));
  await window.waitForSelector('#preferences[open]');
  await window.click('#prefs-tab-apps');
  await window.check('#pref-link');
  await window.click('#pref-close');

  const story = () => JSON.parse(fs.readFileSync(path.join(shared, 'rt-story-tracker.json'), 'utf8'));
  await window.waitForTimeout(500);
  const { id: projectId } = (await window.evaluate(() => window.storyTracker.listProjects()))[0];
  const opened = await window.evaluate((id) => window.storyTracker.openProject(id), projectId);
  const find = (node, kind) => (node.kind === kind ? node : (node.children ?? []).map((child) => find(child, kind)).find(Boolean));
  const bookNode = find(opened.outline, 'book');
  const chapter = find(bookNode, 'chapter');

  await press.pairWith('rt-story-tracker');
  const file = path.join(work, 'back.rtbook');
  const send = async (bookId) => {
    fs.writeFileSync(file, Buffer.from(zipSync({ 'book.json': strToU8(JSON.stringify({
      format: 1,
      id: bookId,
      title: 'Sent back',
      sections: [{ id: chapter.id, title: chapter.title, document: { type: 'doc', content: [para('The lantern was lit.')] } }],
      return: { holds: ['bold', 'italic'], note: 'A spelling.', base: [{ id: chapter.id, title: chapter.title, document: { type: 'doc', content: [para('The lantren was lit.')] } }] },
    })) })));
    return call(story().endpoint, 'send_back', { app: 'rt-press', key: links['rt-story-tracker'].key, book_id: bookId, title: 'Sent back', note: 'A spelling.', path: file }, 30000);
  };

  await assert.rejects(send('no-such-book'), (error) => error.code === 'not_found');
  assert.deepEqual(await send(bookNode.id), { ok: true });
  fs.rmSync(file);                       // Press deletes it once it has its answer.
  await window.waitForSelector('#press-return-dialog[open]');
  await window.getByText('Your note: A spelling.').waitFor();
  await window.click('#press-apply');
  await window.waitForSelector('#press-return-dialog', { state: 'detached' });
  await window.getByText('The lantern was lit.').waitFor();

  assert.deepEqual(errors, []);
  await app.close();
  await press.stop();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('press return e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
