'use strict';
// Link all in the real app. The other apps are played by AppLink in this test: one running, one only installed (the test brings it up
// once the app has opened it), one that says no when it's asked. Link all is asked once at start-up, a no is remembered and never
// nags, the Apps panel has the button, each app is opened and asked in turn, and the done list says what happened. Every name is
// made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppLink } = require('../../src/main/app-link');
const tool = require('./tool.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-linkall-'));
const shared = path.join(work, 'shared');

const NAMES = { 'rt-markdown-reader': 'RT Markdown Reader', 'rt-press': 'RT Press', 'rt-audio-studio': 'RT Audio Studio' };
const shots = process.env.RTST_SHOTS;
const peers = [];
// What the app has kept for this computer. Nothing is written until something is saved.
const kept = (profile) => {
  const file = path.join(profile, 'library', 'settings.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
};

function peer(id, { ask = async () => true, version = '3.9.0' } = {}) {
  const file = path.join(work, `${id}-links.json`);
  const folder = path.join(work, id);
  fs.mkdirSync(folder, { recursive: true });
  const app = new AppLink({
    folder: shared, dataDir: folder, version, id, name: NAMES[id],
    load: () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}),
    save: (saved) => fs.writeFileSync(file, JSON.stringify(saved)),
    ask, open: async () => {},
  });
  peers.push(app);
  return app;
}

const install = (id, version = '3.9.0') => {
  fs.mkdirSync(path.join(shared, 'installed'), { recursive: true });
  fs.writeFileSync(path.join(shared, 'installed', `${id}.json`), JSON.stringify({ protocol: 1, id, name: NAMES[id], version, launch: process.execPath }));
};

async function launch(profile, extra = {}) {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: shared, RTST_INSTALLED_LAUNCH: process.execPath, RTST_LINKALL: '1', ...extra },
  });
  const window = await app.firstWindow();
  window.on('dialog', (dialog) => dialog.accept());
  return { app, window };
}

(async () => {
  const errors = [];

  // First run: three apps are here. The question is asked on the library screen, and says it turns App Link on.
  const reader = peer('rt-markdown-reader');
  const audio = peer('rt-audio-studio', { ask: async () => false });
  const press = peer('rt-press');
  install('rt-markdown-reader');
  install('rt-press');
  install('rt-audio-studio');
  await reader.start();
  await audio.start();
  const profile = path.join(work, 'profile');
  let { app, window } = await launch(profile);
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('#link-all-dialog[open]');
  const asked = await window.innerText('#link-all-dialog');
  assert.match(asked, /Link all your Recon apps\?/);
  for (const name of Object.values(NAMES)) assert.match(asked, new RegExp(name));
  assert.match(asked, /turns on App Link/);
  assert.deepEqual(await window.locator('#link-all-dialog button').allTextContents(), ['Not now', 'Link all']);
  assert.notEqual(kept(profile).appLink, true, 'asking turns nothing on');
  assert.deepEqual(fs.readdirSync(shared).filter((name) => name === 'rt-story-tracker.json'), [], 'and this app isn’t listening yet');

  if (shots) await window.screenshot({ path: path.join(shots, 'link-all-question.png') });

  // Yes: each app in turn. RT Press is only installed, so it's opened, and the test brings it up when it sees that.
  await window.click('#link-all-yes');
  await window.waitForFunction(() => /RT Press/.test(document.querySelector('#link-all-step')?.textContent ?? '') && /Opening/.test(document.querySelector('#link-all-step').textContent));
  assert.match(await window.innerText('#link-all-step'), /^2 of 3\. Opening RT Press/);
  assert.match(await window.innerText('.link-all-list li[data-app="rt-markdown-reader"]'), /linked/);
  if (shots) await window.screenshot({ path: path.join(shots, 'link-all-steps.png') });
  await press.start();
  await window.waitForSelector('#link-all-results');
  const lines = await window.locator('#link-all-results li').allTextContents();
  assert.deepEqual(lines, [
    'RT Markdown Reader is linked.',
    'RT Press is linked.',
    'RT Audio Studio wasn’t linked: you chose not to.',
  ]);
  assert.match(await window.innerText('#link-all-summary'), /2 of 3 linked/);
  if (shots) await window.screenshot({ path: path.join(shots, 'link-all-done.png') });
  await window.click('#link-all-done');
  await window.waitForSelector('#link-all-dialog', { state: 'detached' });
  assert.equal(kept(profile).linkAll, 'yes');
  assert.equal(kept(profile).appLink, true);

  // The panel agrees, and Link all is still there for the one that said no.
  await window.fill('#new-title', 'Link All Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await tool(window, '.apps-button');
  const state = (id) => window.locator(`#apps-dialog .app-row[data-app="${id}"]`).getAttribute('data-state');
  await window.waitForSelector('#apps-dialog .app-row[data-app="rt-press"]');
  await window.click('#apps-refresh');
  await window.waitForFunction(() => document.querySelector('#apps-dialog .app-row[data-app="rt-audio-studio"]')?.dataset.state === 'found');
  assert.equal(await state('rt-markdown-reader'), 'linked');
  assert.equal(await state('rt-press'), 'linked');
  assert.equal(await state('rt-audio-studio'), 'found');
  assert.equal(await window.locator('#apps-link-all').isVisible(), true);
  assert.match(await window.getAttribute('#apps-link-all', 'aria-label'), /RT Audio Studio/);
  assert.doesNotMatch(await window.getAttribute('#apps-link-all', 'aria-label'), /RT Press/);

  // From the panel the question has no memory: leaving it changes nothing, and saying yes this time, with the app now saying yes, links it.
  await window.click('#apps-link-all');
  await window.waitForSelector('#link-all-dialog[open]');
  assert.doesNotMatch(await window.innerText('#link-all-dialog'), /turns on App Link/, 'it is on already');
  await window.click('#link-all-no');
  assert.equal(kept(profile).linkAll, 'yes');
  await audio.stop();
  const again = peer('rt-audio-studio', { ask: async () => true });
  await again.start();
  await window.click('#apps-link-all');
  await window.click('#link-all-yes');
  await window.waitForSelector('#link-all-results');
  assert.deepEqual(await window.locator('#link-all-results li').allTextContents(), ['RT Audio Studio is linked.']);
  await window.click('#link-all-done');
  await window.waitForFunction(() => document.querySelector('#apps-dialog .app-row[data-app="rt-audio-studio"]')?.dataset.state === 'linked');
  await window.waitForFunction(() => document.querySelector('#apps-link-all')?.hidden === true);

  // Closing and opening the app again: answered, so never asked, and the links are where they were.
  await window.click('#apps-close');
  await app.close();
  ({ app, window } = await launch(profile));
  await window.waitForSelector('body[data-state="ready"]');
  await window.waitForSelector('#library-list, .ProseMirror, #new-title', { timeout: 30000 });
  await new Promise((resolve) => { setTimeout(resolve, 1500); });
  assert.equal(await window.locator('#link-all-dialog').count(), 0, 'asked once, never again');
  await app.close();

  // Another computer's first run, and the answer is no: remembered, never asked again, and the panel still has the button.
  fs.rmSync(path.join(shared, 'installed', 'rt-press.json'));
  const second = path.join(work, 'profile-two');
  ({ app, window } = await launch(second, { RTST_USER_DATA: second }));
  // Everything is already linked on the other side only, so nothing is offered when there's nothing unlinked... except what this profile has not linked.
  await window.waitForSelector('#link-all-dialog[open]');
  assert.doesNotMatch(await window.innerText('#link-all-dialog'), /RT Press/, 'an app that is no longer there isn’t offered');
  await window.keyboard.press('Escape');
  await window.waitForSelector('#link-all-dialog', { state: 'detached' });
  assert.equal(kept(second).linkAll, 'no', 'Escape is a no');
  await app.close();
  ({ app, window } = await launch(second));
  await window.waitForSelector('body[data-state="ready"]');
  await new Promise((resolve) => { setTimeout(resolve, 1500); });
  assert.equal(await window.locator('#link-all-dialog').count(), 0, 'a no is remembered');
  await window.fill('#new-title', 'Second');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await tool(window, '.apps-button');
  await window.waitForSelector('#apps-link-all:not([hidden])');
  await app.close();

  for (const one of peers) await one.stop();
  assert.deepEqual(errors, []);
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('link all e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
