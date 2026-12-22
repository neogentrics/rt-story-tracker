// Reading mode in the real app (docs/design/reading-mode.md): getting in and out, the page to read, read aloud inside it, records,
// the keys, small and large windows, and the lock. A stand-in is the voice, saying nothing and finishing when the test says. The
// window's clock is the test's to move, for the lock after idle time.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-reading-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };
const PASSWORD = 'nine quiet lanterns';
const SIZE = /^(\d+)x(\d+)$/.exec(process.env.RTST_WINDOW_SIZE ?? '');
const USUAL = SIZE ? { width: Number(SIZE[1]), height: Number(SIZE[2]) } : { width: 1200, height: 800 };

function standIn() {
  window.heard = 0;
  window.said = '';
  const voices = [{ name: 'Desk Voice', lang: 'en-GB', localService: true, default: true }];
  window.readAloudStandIn = {
    Utterance: class {
      constructor(text) {
        this.text = text;
      }
    },
    synth: {
      getVoices: () => voices,
      speak(utterance) {
        window.heard += 1;
        window.said = utterance.text;
        window.endSaying = () => utterance.onend?.();
      },
      cancel() {},
    },
  };
}

const breathe = (milliseconds = 400) => new Promise((done) => { setTimeout(done, milliseconds); });
const paragraph = (text, marks) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.clock.install();
  await window.addInitScript(standIn);
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize(USUAL);

  // Everything that's asked to be saved, to show that reading saves nothing.
  await app.evaluate(({ ipcMain }) => {
    globalThis.saves = [];
    for (const channel of ['chapter:save', 'records:save']) {
      const real = ipcMain._invokeHandlers.get(channel);
      if (!real) throw new Error(`the ${channel} handler was not found`);
      ipcMain._invokeHandlers.set(channel, (event, input) => {
        globalThis.saves.push(channel);
        return real(event, input);
      });
    }
  });
  const saves = () => app.evaluate(() => globalThis.saves.length);
  // The app's own window: printing opens another, for the preview.
  const menu = (command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().endsWith('index.html')).webContents.send('menu:command', name), command);
  const computer = (event) => app.evaluate(({ powerMonitor }, name) => { powerMonitor.emit(name); }, event);
  const viewMenu = (label) => app.evaluate(({ Menu }, name) => {
    const item = Menu.getApplicationMenu().items.find((top) => top.label === 'View').submenu.items.find((one) => one.label === name);
    item.click();
    return item.accelerator;
  }, label);
  const menuBarShown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().endsWith('index.html')).isMenuBarVisible());

  await window.fill('#new-title', 'Reading');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('#add-chapter');
  await window.waitForFunction(() => document.querySelector('#chapter-title').value === 'Chapter 2', null, { polling: 100 });
  const made = await window.evaluate(async ({ first }) => {
    const api = window.storyTracker;
    const [one, two] = [...document.querySelectorAll('#chapter-list .row')].map((row) => row.dataset.id);
    await api.saveChapter({ id: one, title: 'The Harbour', body: JSON.stringify({ type: 'doc', content: first }) });
    await api.saveChapter({ id: two, title: 'The Boat', body: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The boat was small. It leaked.' }] }] }) });
    const type = await api.createRecordType({ title: 'Character', fields: [{ name: 'Role', kind: 'text' }, { name: 'Nickname', kind: 'text' }, { name: 'History', kind: 'longtext' }] });
    const typeId = type.id ?? type.type.id;
    const created = await api.createRecord({ typeId, title: 'Marit' });
    const recordId = created.id ?? created.record.id;
    const { type: kept } = await api.getRecord(recordId);
    const byName = Object.fromEntries(kept.fields.map((field) => [field.name, field.id]));
    await api.saveRecord({
      id: recordId,
      values: { [byName.Role]: 'Keeper of the lantern', [byName.History]: 'Born at sea.\nCame ashore young.' },
      notes: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'She says little.' }] }] }),
    });
    await api.saveSettings({ lockAfter: 15, textSize: 18, readAloud: { carryOn: true, voice: 'Desk Voice' } });
    await api.makeRecovery();
    await api.setPassword({ password: 'nine quiet lanterns', label: 'Reading' });
    await api.closeProject();
    localStorage.clear();
    return { one, two, recordId };
  }, {
    first: [
      paragraph('The harbour was quiet. Marit came down the steps.'),
      { type: 'paragraph', content: [{ type: 'text', text: 'Three boats waited. ' }, { type: 'text', text: 'One had a name', marks: [{ type: 'highlight', attrs: { color: '#ffff00' } }] }, { type: 'text', text: ', painted over. ' }, { type: 'text', text: 'She did not like it.', marks: [{ type: 'underline' }] }] },
      ...Array.from({ length: 30 }, (_, n) => paragraph(`This is long paragraph number ${n}, which goes on for a little while and then ends.`)),
    ],
  });
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');

  const unlock = async () => {
    if (!(await window.locator('#lock-password').count())) await window.locator('.project-open').first().click();
    await window.fill('#lock-password', PASSWORD);
    await window.click('#lock-open');
    await window.waitForSelector('#chapter-list .row', { timeout: 30000 });
    await window.waitForSelector('.page-column .ProseMirror');
  };
  const openChapter = async (title) => {
    await window.locator('#chapter-list .row-main', { hasText: title }).first().click();
    await window.waitForFunction((wanted) => document.querySelector('#chapter-title').value === wanted, title, { polling: 100 });
  };
  const inReading = () => window.evaluate(() => document.querySelector('.room')?.classList.contains('reading') ?? false);
  const entered = async () => {
    await window.waitForSelector('.reading-room:not([hidden]) .speak-bar', { timeout: 10000 });
  };
  const left = () => window.waitForFunction(() => !document.querySelector('.room').classList.contains('reading'), null, { polling: 100 });
  const readingTitle = () => window.textContent('.reading-title');
  const status = () => window.textContent('.speak-status');
  const heard = () => window.evaluate(() => window.heard);
  const said = () => window.evaluate(() => window.said);
  const saysNext = async (act) => {
    const before = await heard();
    await act();
    await window.waitForFunction((count) => window.heard > count, before, { polling: 100 });
    return said();
  };
  const sentenceEnds = () => saysNext(() => window.evaluate(() => window.endSaying()));
  const marked = () => window.evaluate(() => [...document.querySelectorAll('.reading-room .reading-paragraph')].map((node) => node.textContent));
  const shown = (selector) => window.locator(selector).first().isVisible();

  await unlock();
  await openChapter('The Harbour');
  const stored = (id) => window.evaluate(async (one) => (await window.storyTracker.loadChapter(one)).body, id);
  const original = await stored(made.one);
  const savedBefore = await saves();

  // In by the button: only the page, the reading mode's own bar and the reading bar are left.
  const menuBefore = process.platform === 'darwin' ? true : await menuBarShown();
  await window.evaluate(() => document.querySelector('.reading-button').click());
  await entered();
  for (const gone of ['.room > .room-header', '#book-list', '#chapter-list', '.format-bar', '.page-footer', '.comments', '.focus-exit']) assert.equal(await shown(gone), false, `${gone} is out of sight`);
  for (const there of ['.reading-header', '.reading-leave', '.reading-smaller', '.reading-larger', '.reading-previous', '.reading-next', '.reading-page', '.reading-room .speak-bar']) assert.equal(await shown(there), true, `${there} is there`);
  assert.equal(await readingTitle(), 'The Harbour');
  if (process.platform !== 'darwin') {
    assert.equal(menuBefore, true);
    assert.equal(await menuBarShown(), false, 'the menu bar is put away');
    // Choosing a look builds the menu again, which stays away.
    await viewMenu('Reading Mode');
    await left();
    assert.equal(await menuBarShown(), true, 'and comes back');
    assert.equal(await viewMenu('Reading Mode'), 'F9');
    await entered();
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((top) => top.label === 'View').submenu.items.find((one) => one.label === 'Look').submenu.items[0].click());
    await breathe();
    assert.equal(await menuBarShown(), false);
  }

  // The reading bar is there and waiting. Nothing is read until play.
  assert.equal(await status(), 'Press play to listen');
  assert.equal(await heard(), 0);
  assert.deepEqual(await marked(), []);

  // Nothing can be typed. The author's underline and highlight show.
  const page = window.locator('.reading-page .page-text');
  assert.equal(await page.getAttribute('contenteditable'), 'false');
  const words = await page.textContent();
  await page.click({ position: { x: 20, y: 10 } });
  await window.keyboard.type('zzz');
  assert.equal(await page.textContent(), words);
  assert.equal(await window.locator('.reading-page u').count(), 1);
  assert.notEqual(await window.$eval('.reading-page [data-highlight]', (node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');

  // Play, by the space bar. The paragraph being read is marked, and the sentence in it, and they move on together.
  // The title was clicked last, so it reads from the top, whatever was clicked before.
  await window.locator('.reading-title').click();
  await window.evaluate(() => document.querySelector('.reading-scroll').focus());
  assert.equal(await saysNext(() => window.keyboard.press('Space')), 'The Harbour');
  assert.equal(await window.locator('.reading-title.reading-paragraph.reading-sentence').count(), 1);
  assert.equal(await sentenceEnds(), 'The harbour was quiet.');
  assert.deepEqual(await marked(), ['The harbour was quiet. Marit came down the steps.']);
  assert.equal(await window.locator('.reading-page .page-text .reading-sentence').first().textContent(), 'The harbour was quiet.');
  assert.equal(await sentenceEnds(), 'Marit came down the steps.');
  assert.equal(await sentenceEnds(), 'Three boats waited.');
  assert.deepEqual(await marked(), ['Three boats waited. One had a name, painted over. She did not like it.']);
  // The arrows go back and on by a sentence, and Space pauses and carries on.
  assert.equal(await saysNext(() => window.keyboard.press('ArrowLeft')), 'Marit came down the steps.');
  assert.equal(await saysNext(() => window.keyboard.press('ArrowRight')), 'Three boats waited.');
  await window.keyboard.press('Space');
  assert.match(await status(), /^Paused/);
  assert.equal(await saysNext(() => window.keyboard.press('Space')), 'Three boats waited.');

  // The bar's stop button leaves the bar there, ready.
  await window.click('.reading-room [data-read="stop"]');
  assert.equal(await status(), 'Press play to listen');
  assert.deepEqual(await marked(), []);
  assert.equal(await inReading(), true);

  // It starts from the top of what's in view.
  await window.evaluate(() => {
    const scroller = document.querySelector('.reading-scroll');
    const target = [...scroller.querySelectorAll('p')].find((node) => node.textContent.includes('number 12,'));
    scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 2;
  });
  const fromView = await saysNext(() => window.click('.reading-room [data-read="play"]'));
  assert.match(fromView, /long paragraph number 1[12],/, fromView);
  // Or from where the reader last clicked.
  await window.click('.reading-room [data-read="stop"]');
  await window.locator('.reading-page p', { hasText: 'number 14,' }).click();
  assert.match(await saysNext(() => window.click('.reading-room [data-read="play"]')), /number 14,/);

  // Size: its own, in steps, within its limits, kept, and the writing page keeps its own.
  const size = () => window.$eval('.reading-page .page-text', (node) => Number.parseFloat(getComputedStyle(node).fontSize));
  assert.equal(await size(), 24);
  await window.click('.reading-larger');
  assert.equal(await size(), 26);
  await window.evaluate(() => document.querySelector('.reading-scroll').focus());
  await window.keyboard.press('-');
  await window.keyboard.press('-');
  assert.equal(await size(), 22);
  await window.keyboard.press('+');
  assert.equal(await size(), 24);
  for (let at = 0; at < 12; at += 1) if (await window.locator('.reading-smaller').isEnabled()) await window.click('.reading-smaller');
  assert.equal(await size(), 18);
  assert.equal(await window.locator('.reading-smaller').isDisabled(), true);
  for (let at = 0; at < 14; at += 1) if (await window.locator('.reading-larger').isEnabled()) await window.click('.reading-larger');
  assert.equal(await size(), 40);
  await until(window, async () => (await window.storyTracker.settings()).readingSize === 40);
  assert.equal(await window.evaluate(async () => (await window.storyTracker.settings()).textSize), 18);

  // At the smallest window, an ordinary one and a large one, in the largest letters and the usual ones: nothing is off to the side,
  // the bars cover no words, and every button can be reached.
  const fits = () => window.evaluate(() => {
    const problems = [];
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    const [header, scroller, bar] = [box('.reading-header'), box('.reading-scroll'), box('.reading-room .speak-bar')];
    if (header.bottom > scroller.top + 0.5) problems.push('the top bar is over the page');
    if (scroller.bottom > bar.top + 0.5) problems.push('the reading bar is over the page');
    if (bar.bottom > window.innerHeight + 0.5) problems.push('the reading bar runs off the bottom');
    if (scroller.height < 150) problems.push(`only ${Math.round(scroller.height)}px for the page`);
    if (document.documentElement.scrollWidth > window.innerWidth + 1) problems.push('the window scrolls sideways');
    const page = document.querySelector('.reading-scroll');
    if (page.scrollWidth > page.clientWidth + 1) problems.push('the page scrolls sideways');
    for (const control of document.querySelectorAll('.reading-header button:not([hidden]), .reading-room .speak-bar button, .reading-room .speak-bar select')) {
      if (control.closest('[hidden]')) continue; // the book layout's own controls, when the big page is shown
      const at = control.getBoundingClientRect();
      const name = control.getAttribute('aria-label') || control.textContent;
      if (at.width < 20 || at.left < -0.5 || at.right > window.innerWidth + 0.5 || at.top < -0.5 || at.bottom > window.innerHeight + 0.5) problems.push(`off screen: ${name}`);
      const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
      if (!(control === hit || control.contains(hit))) problems.push(`covered: ${name}`);
      if (!name?.trim()) problems.push('a button with no name');
    }
    return problems;
  });
  for (const [width, height] of [[640, 400], [1024, 768], [1920, 1080]]) {
    await window.setViewportSize({ width, height });
    for (const letters of [40, 24]) {
      while ((await size()) > letters) await window.click('.reading-smaller');
      while ((await size()) < letters) await window.click('.reading-larger');
      await breathe(250);
      assert.deepEqual(await fits(), [], `${width}x${height} at ${letters}`);
    }
  }
  await window.setViewportSize(USUAL);

  // One Escape leaves, and stops the reading. An open window has Escape first.
  await menu('preferences');
  await window.waitForSelector('#preferences[open]');
  await window.keyboard.press('Escape');
  await window.waitForFunction(() => !document.querySelector('#preferences[open]'), null, { polling: 100 });
  assert.equal(await inReading(), true, 'the first Escape was the window’s');
  await window.click('.reading-room [data-read="stop"]');
  await window.locator('.reading-title').click();
  await saysNext(() => window.click('.reading-room [data-read="play"]'));
  const atLeaving = await heard();
  await window.click('.reading-room [data-read="play"]');
  await saysNext(() => window.click('.reading-room [data-read="play"]'));
  await window.keyboard.press('Escape');
  await left();
  assert.equal(await window.locator('.speak-bar').count(), 0);
  assert.equal(await window.locator('.reading-paragraph').count(), 0);
  await window.evaluate(() => window.endSaying());
  await breathe();
  assert.ok((await heard()) <= atLeaving + 1, 'nothing more is said');
  assert.equal(await window.$eval('.room', (node) => node.classList.contains('focus')), false);
  assert.equal(await shown('#chapter-list'), true);

  // From Focus mode, leaving goes back to Focus mode.
  await menu('focus');
  await menu('reading-mode');
  await entered();
  await window.click('.reading-leave');
  await left();
  assert.equal(await window.$eval('.room', (node) => node.classList.contains('focus')), true);
  await window.keyboard.press('Escape');
  await window.waitForFunction(() => !document.querySelector('.room').classList.contains('focus'), null, { polling: 100 });

  // Reading that began on the writing page carries on, at the same sentence. No paragraph is marked on the writing page.
  await window.locator('.page-column .ProseMirror p', { hasText: 'Three boats' }).click();
  await saysNext(() => menu('read-aloud'));
  const onPage = await said();
  assert.equal(await window.locator('.page-column .reading-paragraph').count(), 0);
  assert.equal(await saysNext(() => menu('reading-mode')), onPage);
  await entered();
  assert.equal(await window.locator('.speak-bar').count(), 1);
  assert.equal((await marked()).length, 1);

  // Previous and Next move through the book. While it's reading, it reads on from the top of the chapter moved to.
  assert.equal(await window.locator('.reading-previous').isDisabled(), true);
  assert.equal(await saysNext(() => window.click('.reading-next')), 'The Boat');
  assert.equal(await readingTitle(), 'The Boat');
  assert.equal(await window.locator('.reading-next').isDisabled(), true);
  await window.click('.reading-room [data-read="stop"]');
  const quiet = await heard();
  await window.click('.reading-previous');
  await window.waitForFunction(() => document.querySelector('.reading-title').textContent === 'The Harbour', null, { polling: 100 });
  await breathe();
  assert.equal(await heard(), quiet, 'it wasn’t reading, so it doesn’t start');
  assert.equal(await status(), 'Press play to listen');

  // At the end of a chapter it carries on into the next, in Reading mode.
  await saysNext(() => window.click('.reading-room [data-read="play"]'));
  for (let at = 0; at < 80 && (await readingTitle()) !== 'The Boat'; at += 1) {
    await window.evaluate(() => window.endSaying());
    await breathe(60);
  }
  assert.equal(await readingTitle(), 'The Boat');
  await window.waitForFunction(() => window.said === 'The Boat', null, { polling: 100 });
  assert.equal(await inReading(), true);

  // Leaving then, the writing page has gone on to the chapter that was being read.
  await window.click('.reading-leave');
  await left();
  await window.waitForFunction(() => document.querySelector('#chapter-title').value === 'The Boat', null, { polling: 100 });

  // The app's own answer to one call, held back once, for leaving while something is still on its way.
  const slowOnce = (channel) => app.evaluate(({ ipcMain }, name) => {
    const real = ipcMain._invokeHandlers.get(name);
    if (!real) throw new Error(`the ${name} handler was not found`);
    ipcMain._invokeHandlers.set(name, async (...args) => {
      ipcMain._invokeHandlers.set(name, real);
      await new Promise((resolve) => { setTimeout(resolve, 1500); });
      return real(...args);
    });
  }, channel);
  const message = () => window.evaluate(() => {
    const node = document.querySelector('.room-message');
    return node.hidden ? '' : node.textContent;
  });

  // Left before the reading bar was ready: nothing of Reading mode turns up afterwards, and nothing is said to be wrong.
  await slowOnce('voice:status');
  await menu('reading-mode');
  await window.waitForSelector('.reading-room:not([hidden])');
  await window.keyboard.press('Escape');
  await left();
  await breathe(2200);
  assert.equal(await window.locator('.speak-bar').count(), 0, 'no reading bar turns up after leaving');
  assert.equal(await message(), '');

  // Left while it was carrying on into the next chapter: the same.
  await openChapter('The Harbour');
  await menu('reading-mode');
  await entered();
  await window.locator('.reading-page p', { hasText: 'number 29,' }).click();
  await saysNext(() => window.click('.reading-room [data-read="play"]'));
  await slowOnce('chapter:load');
  await window.evaluate(() => window.endSaying());
  await breathe(300);
  await window.keyboard.press('Escape');
  await left();
  const afterLeaving = await heard();
  await breathe(2200);
  assert.equal(await window.locator('.speak-bar').count(), 0);
  assert.equal(await heard(), afterLeaving);
  assert.equal(await message(), '', 'no complaint about a chapter that was never wanted');

  // Reading it all saved nothing, and changed nothing.
  assert.equal(await saves(), savedBefore);
  assert.equal(await stored(made.one), original);

  // A command that needs the rest of the app leaves first, and then does its job. Print opens over Reading mode.
  await menu('reading-mode');
  await entered();
  await menu('find');
  await left();
  await window.waitForSelector('.page-find:not([hidden])');
  await window.keyboard.press('Escape');
  await menu('reading-mode');
  await entered();
  await window.evaluate((password) => window.storyTracker.confirmPassword(password), PASSWORD);
  await menu('print');
  await window.waitForSelector('dialog[open]');
  assert.equal(await inReading(), true);
  await window.keyboard.press('Escape');
  await window.waitForFunction(() => !document.querySelector('dialog[open]'), null, { polling: 100 });
  assert.equal(await inReading(), true);
  await window.click('.reading-leave');
  await left();

  // A record reads as its fields that have something in them, then its notes, and read aloud reads it in that order.
  await menu('show-records');
  await window.waitForSelector('#type-list .row');
  await menu('reading-mode');
  await window.waitForSelector('.room-message:not([hidden])');
  assert.match(await window.textContent('.room-message'), /Open a record to read it/);
  assert.equal(await inReading(), false);
  await window.locator('#type-list .row-main', { hasText: 'Character' }).first().click();
  await window.locator('.record-browser').getByText('Marit').first().click();
  await window.waitForSelector('.record-page');
  await breathe();
  const savedAtRecord = await saves();
  await window.evaluate(() => document.querySelector('.reading-button').click());
  await entered();
  assert.equal(await readingTitle(), 'Marit');
  assert.deepEqual(await window.$$eval('.reading-page .page-text > *', (nodes) => nodes.map((node) => node.innerText.trim())), [
    'Role: Keeper of the lantern', 'History: Born at sea.\nCame ashore young.', 'Notes', 'She says little.',
  ]);
  assert.equal(await shown('.record-page'), false);
  assert.equal(await shown('.reading-previous'), false);
  assert.equal(await shown('.reading-next'), false);
  assert.equal(await saysNext(() => window.click('.reading-room [data-read="play"]')), 'Marit');
  assert.equal(await sentenceEnds(), 'Role: Keeper of the lantern');
  assert.deepEqual(await marked(), ['Role: Keeper of the lantern']);
  assert.equal(await sentenceEnds(), 'History: Born at sea.');
  for (let at = 0; at < 20 && (await status()) !== 'Finished'; at += 1) {
    await window.evaluate(() => window.endSaying());
    await breathe(60);
  }
  assert.equal(await status(), 'Finished');
  await window.keyboard.press('Escape');
  await left();
  assert.equal(await shown('.record-page'), true);
  assert.equal(await saves(), savedAtRecord, 'reading a record saves nothing');

  // Every way of locking: the reading stops, and nothing of the project is left on screen. Opened again, it's the ordinary view.
  await menu('show-write');
  await openChapter('The Harbour');
  for (const [name, lock] of [['Lock Project', () => menu('lock')], ['the computer locking', () => computer('lock-screen')], ['sleep', () => computer('suspend')]]) {
    await menu('reading-mode');
    await entered();
    await window.locator('.reading-title').click();
    await saysNext(() => window.click('.reading-room [data-read="play"]'));
    await lock();
    await window.waitForSelector('#lock-screen');
    const rest = await window.evaluate(() => document.body.innerText);
    assert.ok(!/harbour was quiet|Three boats/i.test(rest), `no words left after ${name}`);
    assert.equal(await window.locator('.reading-room, .reading-page, .speak-bar').count(), 0, name);
    const silent = await heard();
    await window.evaluate(() => window.endSaying());
    await breathe();
    assert.equal(await heard(), silent, `nothing more is said after ${name}`);
    if (process.platform !== 'darwin') assert.equal(await menuBarShown(), true, `the menu bar is back after ${name}`);
    await unlock();
    assert.equal(await inReading(), false, `the ordinary view after ${name}`);
    await openChapter('The Harbour');
  }

  // The lock after idle time. Reading aloud counts as using the app; the page just being open doesn't.
  const pass = async (minutes) => {
    await window.clock.fastForward(Math.round(minutes * 60000));
    await breathe(700);
  };
  const isLocked = async () => (await window.locator('#lock-screen').count()) > 0;
  await menu('reading-mode');
  await entered();
  await window.locator('.reading-title').click();
  await saysNext(() => window.click('.reading-room [data-read="play"]'));
  for (let at = 0; at < 6; at += 1) {
    await pass(4.5);
    assert.equal(await isLocked(), false, `locked while reading, ${(at + 1) * 4.5} minutes in`);
    await sentenceEnds();
  }
  // Paused, and nothing touched: it counts again, with Reading mode open.
  await window.evaluate(() => document.querySelector('.reading-room [data-read="play"]').click());
  await pass(14.5);
  assert.equal(await isLocked(), false);
  await pass(0.75);
  await window.waitForSelector('#lock-screen');
  assert.equal(await window.locator('.reading-room').count(), 0);
  await unlock();
  await menu('reading-mode');
  await entered();
  await pass(15.5);
  await window.waitForSelector('#lock-screen');
  assert.equal(await window.locator('.reading-room').count(), 0);

  // Going to the library from Reading mode closes it, and puts the window back.
  await unlock();
  await menu('reading-mode');
  await entered();
  await menu('library');
  await window.waitForSelector('.project-open');
  assert.equal(await window.locator('.reading-room, .speak-bar').count(), 0);
  if (process.platform !== 'darwin') assert.equal(await menuBarShown(), true);

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('reading mode e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
