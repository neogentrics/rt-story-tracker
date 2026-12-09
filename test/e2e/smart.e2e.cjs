'use strict';
// 3.15.4 smart search in the real app: asking before the download, turning it on in a project, a result that matches no word but
// means the same (marked smart, beside what One search finds), the process that reads running only while the project is open, and
// locking ending it. The model is stood in for by the app's own test mode, which hashes words into vectors and treats a few words
// (car, automobile, sedan, vehicle; cat, feline, kitten) as one: the real model is measured by scripts/measure-smart.cjs. Every
// name here is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');
const tool = require('./tool.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-smart-'));
const profile = path.join(work, 'profile');
const shots = process.env.RTST_SHOTS;
const PASSWORD = 'nine quiet lanterns';

const breathe = (milliseconds) => new Promise((done) => { setTimeout(done, milliseconds); });
const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
const processes = (app) => app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics().filter((one) => one.type === 'Utility' && /smart search/i.test(one.name ?? one.serviceName ?? '')).length);

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(work, 'shared'), RTST_FAKE_SMART: '1' },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize({ width: 1200, height: 900 });

  // The system's own question about downloading, which the test answers: first Cancel, then Read the Licence, then Download.
  await app.evaluate(({ dialog }) => {
    globalThis.asked = [];
    globalThis.answers = [];
    dialog.showMessageBox = async (_window, box) => {
      globalThis.asked.push(box);
      return { response: globalThis.answers.length ? globalThis.answers.shift() : box.buttons.length - 1 };
    };
  });
  const answer = (...responses) => app.evaluate((_electron, list) => { globalThis.answers.push(...list); }, responses);
  const asked = () => app.evaluate(() => globalThis.asked.map((box) => ({ message: box.message, buttons: box.buttons, defaultId: box.defaultId, cancelId: box.cancelId })));

  await window.fill('#new-title', 'Smart Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  await window.keyboard.type('She drove the sedan to the harbour at dawn.');
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });
  await window.evaluate(async () => {
    const api = window.storyTracker;
    const type = await api.createRecordType({ title: 'Thing', fields: [] });
    await api.createRecord({ typeId: type.id, title: 'Feline Hall' });
  });

  // Search everything, with smart search off. Nothing has been downloaded, and nothing is a smart result.
  await menu(app, 'search-all');
  await window.waitForSelector('#search-all[open]');
  assert.equal(await window.textContent('#smart-summary'), 'Smart search: off');
  await window.click('#smart-summary');
  assert.match(await window.textContent('#smart-note'), /one-time download of about 135 MB/);
  assert.match(await window.textContent('#smart-note'), /nothing you write is sent anywhere/);
  assert.equal(await processes(app), 0, 'no process yet');
  await window.fill('#search-query', 'automobile');
  await window.waitForFunction(() => document.querySelector('#search-status').textContent === 'Nothing matches.');
  assert.equal(await window.locator('.search-group').count(), 0);

  // Cancel is what Enter chooses, and nothing is downloaded.
  await window.click('#smart-download');
  await window.waitForSelector('#smart-download:not([disabled])');
  assert.equal((await window.evaluate(() => window.storyTracker.smartStatus())).installed, false);
  assert.equal(fs.existsSync(path.join(profile, 'smart-search')), false, 'nothing was written');
  const [terms] = await asked();
  assert.deepEqual([terms.message, terms.buttons, terms.defaultId, terms.cancelId], ['Download the smart search model?', ['Download', 'Read the Licence', 'Cancel'], 2, 2]);

  // Agreed to, the model arrives, and the project can be read.
  await answer(0);
  await window.click('#smart-download');
  await window.waitForSelector('#smart-enable');
  assert.equal(await window.textContent('#smart-summary'), 'Smart search: ready to turn on');
  assert.equal(await processes(app), 0, 'downloading starts no process');
  await window.click('#smart-enable');
  await window.waitForFunction(() => document.querySelector('#smart-summary').textContent === 'Smart search: on', null, { timeout: 30000 });
  assert.match(await window.textContent('#smart-note'), /passages? read/);
  assert.equal(await processes(app), 1, 'the process that reads is running');
  assert.ok(await window.locator('#smart-disable').count());

  // A question that no word answers: found by meaning, marked smart, in a group beside the rest.
  await window.waitForFunction(() => document.querySelector('.search-group[data-group="smart"]'), null, { timeout: 15000 });
  assert.equal(await window.locator('.search-group:not([data-group="smart"])').count(), 0, 'nothing matches a word');
  const found = window.locator('.search-group[data-group="smart"] .find-result');
  assert.equal(await found.count(), 1);
  assert.match(await found.first().textContent(), /Chapter 1/);
  assert.equal(await found.first().locator('.smart-tag').textContent(), 'smart');
  assert.match(await found.first().textContent(), /sedan to the harbour/);
  assert.match(await window.textContent('#search-status'), /1 passage by meaning/);
  if (shots) await window.screenshot({ path: path.join(shots, 'smart-search.png') });
  await window.fill('#search-query', 'kitten');
  await window.waitForFunction(() => /Feline Hall/.test(document.querySelector('.search-group[data-group="smart"]')?.textContent ?? ''));
  // A word that is there is found as always, and is not marked smart.
  await window.fill('#search-query', 'harbour');
  await window.waitForSelector('.search-group[data-group="chapters"] .find-result mark');
  assert.equal(await window.locator('.search-group[data-group="chapters"] .smart-tag').count(), 0);

  // Choosing a smart result opens the page.
  await window.fill('#search-query', 'automobile');
  await window.waitForSelector('.search-group[data-group="smart"] .find-result');
  await window.click('.search-group[data-group="smart"] .find-result');
  await window.waitForFunction(() => !document.querySelector('#search-all'));
  await window.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('sedan to the harbour'));

  // The list is in the project: nothing is kept beside the model, and it comes back after the project is closed and opened again.
  assert.deepEqual(fs.readdirSync(path.join(profile, 'smart-search', 'multilingual-e5-small')).sort(), ['installed.json', 'onnx', 'tokenizer.json']);
  const state = await window.evaluate(() => window.storyTracker.smartStatus());
  assert.equal(state.enabled, true);

  // Locking ends it. A locked project has no smart search, and when it's opened again it is still on and reads nothing again.
  await tool(window, '.security-button');
  await window.fill('#new-password', PASSWORD);
  await window.fill('#new-password-again', PASSWORD);
  await window.fill('#locked-label', 'Smart Test');
  await window.click('#security-next');
  await window.check('#recovery-saved');
  await window.click('#recovery-continue');
  await window.waitForSelector('#security-done');
  await window.click('#security-done');
  await menu(app, 'lock');
  await window.waitForSelector('#lock-screen');
  await until(window, async () => !(await window.storyTracker.smartStatus()).open);
  await until(window, async () => (await window.storyTracker.smartStatus()).enabled === false);
  for (let tries = 0; tries < 50 && (await processes(app)) !== 0; tries += 1) await breathe(100);
  assert.equal(await processes(app), 0, 'locking ended the process');
  assert.match(await window.evaluate(() => window.storyTracker.smartSearch('automobile').then(() => 'answered', (error) => error.message)), /closed|locked|open/i);
  await window.fill('#lock-password', PASSWORD);
  await window.click('#lock-open');
  await window.waitForSelector('.ProseMirror', { timeout: 30000 });
  await until(window, async () => (await window.storyTracker.smartStatus()).enabled === true);
  assert.equal(await processes(app), 0, 'opening a project starts nothing until a question is asked');
  const again = await window.evaluate(() => window.storyTracker.smartSearch('automobile'));
  assert.equal(again.results.length, 1, JSON.stringify(again));
  assert.equal(await processes(app), 1);

  // Turning it off takes the list out of the project. Removing the download takes the model.
  await menu(app, 'search-all');
  await window.waitForSelector('#search-all[open]');
  await window.click('#smart-summary');
  await answer(0);
  await window.click('#smart-disable');
  await window.waitForSelector('#smart-enable');
  assert.equal((await window.evaluate(() => window.storyTracker.smartStatus())).enabled, false);
  await answer(0);
  await window.click('#smart-remove');
  await window.waitForSelector('#smart-download');
  assert.equal(fs.existsSync(path.join(profile, 'smart-search', 'multilingual-e5-small')), false);
  for (let tries = 0; tries < 50 && (await processes(app)) !== 0; tries += 1) await breathe(100);
  assert.equal(await processes(app), 0);
  const kinds = (await asked()).map((box) => box.message);
  assert.deepEqual(kinds.slice(-2), ['Turn off smart search in this project?', 'Remove the smart search model?']);

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('smart search e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
