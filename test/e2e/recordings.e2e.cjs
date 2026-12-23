'use strict';
// Recordings (issue 135): a recording is matched to its chapter by name, the chapter offers to play it, and Files can change or undo
// the match. Made-up data only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const { Workspace } = require('../../src/main/workspace');
const { Library } = require('../../src/main/storage/library');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-recordings-'));

// Half a second of silence, as a real WAV file.
function silence() {
  const samples = 4000;
  const data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples * 2, 40);
  return data;
}

async function main() {
  const profile = path.join(work, 'profile');
  const space = new Workspace(new Library(path.join(profile, 'library')));
  space.createProject('Recorded');
  const find = (node, kind, book = null) => (node.kind === kind ? { ...node, bookId: book } : node.children.reduce((found, child) => found ?? find(child, kind, node.kind === 'book' ? node.id : book), null));
  const chapter = find(space.outline(), 'chapter');
  space.project.putItem({ id: chapter.id, title: 'Chapter 1' });
  const sound = path.join(work, 'Chapter 1 take 2.wav');
  fs.writeFileSync(sound, silence());
  await space.addAttachments({ parentId: chapter.bookId, files: [sound] });
  space.closeProject();

  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await window.waitForSelector('body[data-state="ready"]');
  await window.locator('.project-row', { hasText: 'Recorded' }).locator('button').first().click();
  await window.waitForSelector('#chapter-list');
  await window.locator('#chapter-list .row', { hasText: 'Chapter 1' }).first().click();

  const play = window.locator('.recording-play').first();
  await play.waitFor();
  assert.match(await window.locator('.recording-name').first().textContent(), /Chapter 1 take 2\.wav/);
  await play.click();
  await window.waitForFunction(() => document.querySelector('.recording audio')?.duration > 0.4);

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'attachments'));
  const about = window.locator('.file-about');
  await about.waitFor();
  assert.equal(await about.inputValue(), chapter.id);
  await about.selectOption('');
  await window.waitForSelector('.recordings', { state: 'hidden' });
  await about.selectOption(chapter.id);
  await window.waitForSelector('.recording-play', { state: 'attached' });

  // With the player open in the side panel, More stays on the line with the other choices.
  await window.click('.file-look');
  await window.waitForSelector('.file-side audio');
  const tops = await window.$$eval('.attachment-acts > *', (nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return Math.round(box.top + box.height / 2); }));
  assert.ok(Math.max(...tops) - Math.min(...tops) < 8, `one line: ${tops.join()}`);

  assert.deepEqual(errors, []);
  await app.close();
  console.log('recordings e2e passed');
}

main()
  .then(() => fs.rmSync(work, { recursive: true, force: true }))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
