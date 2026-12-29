'use strict';
// Turning a recording into text (issue 135) in the real app, with a stand-in listener: nothing is downloaded and no model runs.
// Made-up data only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const { Workspace } = require('../../src/main/workspace');
const { Library } = require('../../src/main/storage/library');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-transcribe-'));

// A minute of a steady tone, as a real WAV file: sound, so it is listened to.
function tone(seconds) {
  const rate = 8000;
  const samples = seconds * rate;
  const data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples * 2, 40);
  for (let at = 0; at < samples; at += 1) data.writeInt16LE(Math.round(Math.sin(at / 4) * 12000), 44 + at * 2);
  return data;
}

async function main() {
  const profile = path.join(work, 'profile');
  const space = new Workspace(new Library(path.join(profile, 'library')));
  space.createProject('Spoken');
  const find = (node, kind, book = null) => (node.kind === kind ? { ...node, bookId: book } : node.children.reduce((found, child) => found ?? find(child, kind, node.kind === 'book' ? node.id : book), null));
  const chapter = find(space.outline(), 'chapter');
  space.project.putItem({ id: chapter.id, title: 'Chapter 1' });
  const sound = path.join(work, 'Chapter 1 take 2.wav');
  fs.writeFileSync(sound, tone(70));
  await space.addAttachments({ parentId: chapter.bookId, files: [sound] });
  space.closeProject();

  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, RTST_FAKE_SPEECH: '1' },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await window.waitForSelector('body[data-state="ready"]');
  await window.locator('.project-row', { hasText: 'Spoken' }).locator('button').first().click();
  await window.waitForSelector('#chapter-list');
  await window.locator('#chapter-list .row', { hasText: 'Chapter 1' }).first().click();

  // From the chapter: nothing can start until a model has been agreed to.
  await window.locator('.recording-text').first().click();
  await window.waitForSelector('#transcribe .speech-download');
  assert.equal(await window.locator('#speech-start').isDisabled(), true);
  assert.match(await window.locator('.speech-model').first().textContent(), /78 MB · Not downloaded/);
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async (_window, box) => { global.asked = box; return { response: box.buttons.length - 1 }; }; });
  await window.locator('.speech-download').first().click();
  await window.waitForFunction(() => document.querySelector('#speech-start').disabled);
  assert.match(await app.evaluate(() => global.asked.detail), /Apache-2\.0/);
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  await window.locator('.speech-download').first().click();
  await window.waitForSelector('.speech-remove');
  await window.click('#speech-start');
  await window.waitForSelector('#heard-text');
  assert.match(await window.locator('#heard-text').inputValue(), /Part 1 was heard\./);
  assert.match(await window.locator('#speech-said').textContent(), /Listened to all 1:10/);

  // Closing with words that haven't been kept is asked about.
  await window.click('#transcribe-close');
  await window.waitForSelector('#discard-typed');
  await window.locator('#discard-typed button', { hasText: /keep|cancel|no/i }).first().click();
  await window.waitForSelector('#discard-typed', { state: 'detached' });

  await window.fill('#heard-text', 'The rain came early.\n\nNobody minded.');
  await window.click('#keep-chapter');
  await window.waitForSelector('#chapter-list .row:has-text("Chapter 1 take 2")');
  assert.match(await window.locator('#speech-said').textContent(), /Kept as the chapter “Chapter 1 take 2”/);
  await window.click('#transcribe-close');
  await window.waitForSelector('#transcribe', { state: 'detached' });
  await window.locator('#chapter-list .row', { hasText: 'Chapter 1 take 2' }).first().click();
  await window.waitForFunction(() => document.querySelector('.ProseMirror')?.textContent.includes('Nobody minded.'));

  // From the Files window too, as a research note.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'attachments'));
  await window.locator('.file-more').first().selectOption('text');
  await window.waitForSelector('#transcribe #speech-start:not([disabled])');
  await window.click('#speech-start');
  await window.waitForSelector('#keep-note');
  await window.click('#keep-note');
  await window.waitForFunction(() => document.querySelector('#speech-said')?.textContent.startsWith('Kept as the research note'));
  await window.click('#transcribe-close');
  await window.waitForSelector('#transcribe', { state: 'detached' });

  assert.deepEqual(errors, []);
  await app.close();
  console.log('transcribe e2e passed');
}

main()
  .then(() => fs.rmSync(work, { recursive: true, force: true }))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
