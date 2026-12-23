// The book layout in Reading mode, in the real app (docs/design/reading-mode.md, "Book layout"): two pages, turned by the page-edge buttons,
// the keys and a swipe, in a left-to-right book and in a right-to-left one; the direction following the book's language and a choice by
// hand winning; the page turn on, off and off for reduced motion; the pages cut again when the window changes; read aloud turning the
// page at the page's end and going on, in both directions; the paper looks; and that nothing is saved by reading.
// All the words are made up. A stand-in is the voice, saying nothing and finishing when the test says.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const book = require('../../src/shared/book-layout');
const { contrast } = require('../../src/shared/colour');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-book-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };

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

const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const LONG = Array.from({ length: 60 }, (_, n) => paragraph(`This is long paragraph number ${n}. The lamp swung in the wind and the water slapped at the stones below. Nobody came.`));
// Words with a colour of their own: a highlight, letters in a colour, and both together. Made up, like the rest.
const marked = (marks, text) => ({ type: 'text', text, marks: marks.map(([type, color]) => ({ type, attrs: { color } })) });
const COLOURED = { type: 'paragraph', content: [marked([['highlight', '#ffff00']], 'The signal lamp'), { type: 'text', text: ' was ' }, marked([['textColor', '#c00000']], 'red as a coal'), { type: 'text', text: ' and ' }, marked([['highlight', '#00ffff'], ['textColor', '#2e7d32']], 'green on blue'), { type: 'text', text: '.' }] };
const ARABIC = 'كان الميناء هادئا. نزلت ماريت الدرج.';

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.addInitScript(standIn);
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize({ width: 1200, height: 800 });

  // Everything that's asked to be saved, to show that reading saves nothing.
  await app.evaluate(({ ipcMain }) => {
    globalThis.saves = [];
    for (const channel of ['chapter:save', 'records:save']) {
      const real = ipcMain._invokeHandlers.get(channel);
      ipcMain._invokeHandlers.set(channel, (event, input) => {
        globalThis.saves.push(channel);
        return real(event, input);
      });
    }
  });
  const saves = () => app.evaluate(() => globalThis.saves.length);
  const viewMenu = (label) => app.evaluate(({ Menu }, name) => {
    const item = Menu.getApplicationMenu().items.find((top) => top.label === 'View').submenu.items.find((one) => one.label === name);
    item.click();
    return item.accelerator;
  }, label);

  await window.fill('#new-title', 'Harbour');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  const ids = await window.evaluate(async ({ body }) => {
    const api = window.storyTracker;
    const chapter = document.querySelector('#chapter-list .row').dataset.id;
    const bookId = document.querySelector('#book-list .row.kind-book, .row.kind-book').dataset.id;
    await api.saveChapter({ id: chapter, title: 'The Harbour', body: JSON.stringify({ type: 'doc', content: body }) });
    await api.saveSettings({ readAloud: { carryOn: false, voice: 'Desk Voice' }, theme: 'light' });
    return { chapter, bookId };
  }, { body: [...LONG.slice(0, 1), COLOURED, ...LONG.slice(1, 3), paragraph(ARABIC), ...LONG.slice(3)] });
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');
  await window.locator('.project-open').first().click().catch(() => {});
  await window.waitForSelector('#chapter-list .row-main');
  await window.locator('#chapter-list .row-main').first().click();
  await window.waitForFunction(() => document.querySelector('#chapter-title').value === 'The Harbour', null, { polling: 100 });
  const savedBefore = await saves();

  // ---- helpers ----
  const status = () => window.textContent('.book-status');
  const spreadNow = () => window.evaluate(() => Number(document.querySelector('.book-stage').dataset.spread));
  const spreads = () => window.evaluate(() => Number(document.querySelector('.book-stage').dataset.spreads));
  const settled = () => window.waitForFunction(() => !document.querySelector('.book-layer'), null, { timeout: 5000 });
  const turnedTo = async (n) => {
    await window.waitForFunction((want) => Number(document.querySelector('.book-stage').dataset.spread) === want, n, { timeout: 5000 });
    await settled();
  };
  const folios = () => window.evaluate(() => [...document.querySelectorAll('.book-spread > .book-leaf .book-folio')].map((node) => node.textContent));
  const saved = () => window.evaluate(() => window.storyTracker.settings());
  const leave = async () => {
    await window.keyboard.press('Escape');
    await window.waitForFunction(() => !document.querySelector('.room').classList.contains('reading'), null, { polling: 100 });
  };
  const enterByButton = async () => {
    await window.evaluate(() => document.querySelector('.book-layout-button').click());
    await window.waitForSelector('.book-stage', { timeout: 10000 });
    await window.waitForFunction(() => document.querySelector('.book-status')?.textContent.startsWith('Page'), null, { polling: 100 });
  };
  const pageIds = (selector) => window.evaluate((css) => {
    const view = document.querySelector('.book-view').getBoundingClientRect();
    return [...document.querySelectorAll(css)].filter((node) => { const box = node.getBoundingClientRect(); return box.right > view.left && box.left < view.right; }).length;
  }, selector);
  // Which paragraph numbers (of the long ones) are on show: a line of each that is inside the clip window.
  const numbersShown = () => window.evaluate(() => {
    const view = document.querySelector('.book-view').getBoundingClientRect();
    const found = new Set();
    for (const node of document.querySelectorAll('.book-view .page-text p')) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const seen = [...range.getClientRects()].some((box) => box.width > 4 && box.left >= view.left - 1 && box.right <= view.right + 1 && box.top >= view.top - 1 && box.bottom <= view.bottom + 1);
      const match = /number (\d+)/.exec(node.textContent);
      if (seen && match) found.add(Number(match[1]));
    }
    return [...found].sort((a, b) => a - b);
  });
  const swipe = (dx, type = 'touch') => window.evaluate(([move, kind]) => {
    const target = document.querySelector('.book-spread');
    const box = target.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    const fire = (name, px) => target.dispatchEvent(new PointerEvent(name, { pointerType: kind, pointerId: 7, clientX: px, clientY: y, bubbles: true }));
    fire('pointerdown', x);
    fire('pointerup', x + move);
  }, [dx, type]);
  const chooseTheme = async (theme) => {
    // The window takes a theme from the Preferences picker, as a person would choose it.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'preferences'));
    await window.waitForSelector('#preferences[open]');
    await window.click('#prefs-tab-appearance');
    await window.click(`#pref-picker [data-sec="colours"] .rt-opt[data-value="${theme}"]`);
    await window.waitForFunction((id) => document.documentElement.dataset.theme === id, theme);
    await window.click('#pref-close');
    await window.waitForSelector('#preferences', { state: 'detached' });
  };

  // ---- In by the button above the page: two pages, and nothing else changed about Reading mode ----
  await enterByButton();
  assert.equal(await window.getAttribute('.reading-room', 'data-layout'), 'book');
  assert.equal(await window.getAttribute('.book-spread', 'data-pages'), '2', 'two pages in a window this size');
  assert.equal(await window.locator('.reading-room .speak-bar').isVisible(), true, 'the same reading bar');
  assert.equal(await window.locator('.reading-sizes').isVisible(), true);
  assert.equal(await window.locator('.book-tools, .reading-book-tools').isVisible(), true, 'the book’s own controls');
  assert.equal(await window.locator('.reading-page.sheet').count(), 0, 'not the big page');
  assert.match(await status(), /^Pages 1 and 2 of \d+$/);
  assert.ok((await spreads()) >= 3, 'a chapter this long has several spreads');
  assert.deepEqual(await folios(), ['1', '2']);
  assert.equal((await saved()).readingLayout, 'book', 'the layout is remembered');
  assert.equal(await window.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing scrolls sideways');
  assert.equal(await window.getAttribute('.book-edge-left', 'aria-disabled'), 'true', 'nowhere back from the first pages');
  assert.equal(await window.getAttribute('.book-edge-right', 'aria-disabled'), 'false');
  assert.equal(await window.getAttribute('.book-edge-right', 'aria-label'), 'Next page');
  assert.equal(await window.getAttribute('.book-edge-left', 'aria-label'), 'Previous page');
  // The words are cut into pages: the title is first, and no line is cut in half at the foot of a page.
  assert.equal(await window.evaluate(() => { const view = document.querySelector('.book-view').getBoundingClientRect(); const title = document.querySelector('.reading-title').getBoundingClientRect(); return title.top >= view.top && title.left < view.left + view.width / 2; }), true, 'the title is at the top of the first page');
  assert.ok((await numbersShown()).length >= 3);

  // ---- Turning, left to right: the edge buttons, the keys and a swipe ----
  const total = await spreads();
  await window.click('.book-edge-right');
  await turnedTo(1);
  assert.match(await status(), /^Pages 3 and 4 of /);
  assert.deepEqual(await folios(), ['3', '4']);
  await window.click('.book-edge-left');
  await turnedTo(0);
  assert.match(await status(), /^Pages 1 and 2 of /);
  await window.keyboard.press('ArrowRight');
  await turnedTo(1);
  await window.keyboard.press('ArrowRight');
  await turnedTo(2);
  await window.keyboard.press('ArrowLeft');
  await turnedTo(1);
  await window.keyboard.press('PageDown');
  await turnedTo(2);
  await window.keyboard.press('PageUp');
  await turnedTo(1);
  await window.keyboard.press('End');
  await turnedTo(total - 1);
  assert.equal(await window.getAttribute('.book-edge-right', 'aria-disabled'), 'true', 'nowhere on from the last pages');
  await window.keyboard.press('ArrowRight');
  assert.equal(await spreadNow(), total - 1, 'and the key doesn’t go past it');
  await window.keyboard.press('Home');
  await turnedTo(0);
  // A finger dragged to the left turns on; to the right, back. A mouse drag only selects words.
  await swipe(-160);
  await turnedTo(1);
  await swipe(160);
  await turnedTo(0);
  await swipe(-160, 'mouse');
  assert.equal(await spreadNow(), 0, 'a mouse drag does not turn');
  await swipe(-20);
  assert.equal(await spreadNow(), 0, 'a short drag does not turn');
  assert.equal(await saves(), savedBefore, 'turning pages saved nothing');

  // ---- Right to left: the first page is on the right, and every way of turning goes the other way ----
  await window.selectOption('#reading-direction', 'rtl');
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.dir === 'rtl');
  assert.equal((await saved()).bookDirection, 'rtl', 'the choice is remembered');
  assert.deepEqual(await folios(), ['2', '1'], 'page 1 is on the right');
  assert.equal(await window.evaluate(() => { const spread = document.querySelector('.book-spread').getBoundingClientRect(); const title = document.querySelector('.reading-title').getBoundingClientRect(); return title.left + title.width / 2 > spread.left + spread.width / 2; }), true, 'the title is on the right-hand page');
  assert.equal(await window.getAttribute('.book-edge-left', 'aria-label'), 'Next page', 'on the left, on');
  assert.equal(await window.getAttribute('.book-edge-right', 'aria-label'), 'Previous page');
  assert.equal(await window.getAttribute('.book-edge-right', 'aria-disabled'), 'true', 'nothing before the first page');
  await window.keyboard.press('ArrowLeft');
  await turnedTo(1);
  assert.deepEqual(await folios(), ['4', '3'], 'page 3 on the right, page 4 on the left');
  await window.keyboard.press('ArrowRight');
  await turnedTo(0);
  await window.click('.book-edge-left');
  await turnedTo(1);
  await window.click('.book-edge-right');
  await turnedTo(0);
  await window.keyboard.press('PageDown');
  await turnedTo(1);
  await window.keyboard.press('PageUp');
  await turnedTo(0);
  await swipe(160);
  await turnedTo(1);
  await swipe(-160);
  await turnedTo(0);
  // The pile of pages is thicker on the other side.
  const piles = () => window.evaluate(() => ['.book-leaf-left', '.book-leaf-right'].map((css) => (document.querySelector(`.book-spread > ${css}`).style.boxShadow.match(/rgb|var/g) ?? []).length));
  const [pileLeft, pileRight] = await piles();
  assert.ok(pileLeft > pileRight, 'a right-to-left book starts with its thick side on the left');
  // An Arabic paragraph keeps its own direction in either book.
  assert.equal(await window.evaluate(() => getComputedStyle([...document.querySelectorAll('.book-view .page-text p')].find((node) => /ميناء/.test(node.textContent))).unicodeBidi), 'plaintext');

  // ---- Back to left to right, and the book's language ----
  await window.selectOption('#reading-direction', 'ltr');
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.dir === 'ltr');
  assert.deepEqual(await folios(), ['1', '2']);
  await window.selectOption('#reading-direction', 'auto');
  await leave();
  await window.evaluate(async (id) => { const { details } = await window.storyTracker.getDetails(id); await window.storyTracker.saveDetails({ id, details: { ...details, language: 'ar' } }); return window.storyTracker.getDetails(id); }, ids.bookId).then((got) => assert.equal(got.details.language, 'ar', JSON.stringify(got)));
  await enterByButton();
  assert.equal(await window.getAttribute('.book-spread', 'data-dir'), 'rtl', `an Arabic book turns the other way ${JSON.stringify(await saved())} ${await window.inputValue('#reading-direction')}`);
  assert.equal(await window.inputValue('#reading-direction'), 'auto');
  await window.selectOption('#reading-direction', 'ltr');
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.dir === 'ltr');
  assert.equal((await saved()).bookDirection, 'ltr', 'a choice by hand wins over the language');
  await leave();
  await enterByButton();
  assert.equal(await window.getAttribute('.book-spread', 'data-dir'), 'ltr', 'and is still there next time');
  await window.selectOption('#reading-direction', 'auto');
  await leave();
  for (const [language, dir] of [['he-IL', 'rtl'], ['fa', 'rtl'], ['Urdu', 'rtl'], ['English', 'ltr'], ['', 'ltr']]) {
    await window.evaluate(async ([id, wanted]) => { const { details } = await window.storyTracker.getDetails(id); await window.storyTracker.saveDetails({ id, details: { ...details, language: wanted } }); }, [ids.bookId, language]);
    await enterByButton();
    assert.equal(await window.getAttribute('.book-spread', 'data-dir'), dir, `${language || 'no language'}`);
    await leave();
  }

  // ---- By the View menu, F9 coming back to the layout last used, and Leave ----
  await viewMenu('Reading Mode, Book Layout');
  await window.waitForSelector('.book-stage', { timeout: 10000 });
  await window.keyboard.press('Escape');
  await window.waitForFunction(() => !document.querySelector('.room').classList.contains('reading'), null, { polling: 100 });
  await viewMenu('Reading Mode');
  await window.waitForSelector('.book-stage', { timeout: 10000 });
  assert.equal(await window.getAttribute('.reading-room', 'data-layout'), 'book', 'Reading mode opens in the layout last used');

  // ---- The page-turn effect: on, off, and off for reduced motion ----
  const turnsWithLayer = () => window.evaluate(() => {
    document.querySelector('.book-edge-right').click();
    return Boolean(document.querySelector('.book-layer'));
  });
  await window.keyboard.press('Home');
  await settled();
  await window.waitForFunction(() => Number(document.querySelector('.book-stage').dataset.spread) === 0);
  assert.equal(await window.getAttribute('#reading-effect', 'aria-pressed'), 'true', 'on by default');
  assert.equal(await turnsWithLayer(), true, 'a turn is drawn');
  await settled();
  assert.equal(await spreadNow(), 1);
  // Quick turning never queues: three at once end three on, with nothing left over.
  await window.evaluate(() => { for (let n = 0; n < 3; n += 1) document.querySelector('.book-edge-right').click(); });
  await turnedTo(4);
  assert.equal(await window.locator('.book-layer').count(), 0);
  await window.click('#reading-effect');
  assert.equal(await window.getAttribute('#reading-effect', 'aria-pressed'), 'false');
  assert.equal((await saved()).bookFlip, false, 'the switch is remembered');
  await window.keyboard.press('Home');
  await turnedTo(0);
  assert.equal(await turnsWithLayer(), false, 'switched off, the pages just change');
  assert.equal(await spreadNow(), 1);
  await window.click('#reading-effect');
  await window.keyboard.press('Home');
  await turnedTo(0);
  await window.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await turnsWithLayer(), false, 'reduced motion: the pages just change');
  assert.equal(await spreadNow(), 1);
  await window.emulateMedia({ reducedMotion: 'no-preference' });
  await window.keyboard.press('Home');
  await turnedTo(0);

  // ---- The pages are cut again when the window changes, and stay on the words ----
  await window.keyboard.press('PageDown');
  await turnedTo(1);
  await window.keyboard.press('PageDown');
  await turnedTo(2);
  const before = await numbersShown();
  const mark = before[0]; // the first words on show are what a new cutting keeps in sight
  const pagesBefore = Number(/of (\d+)$/.exec(await status())[1]);
  await window.setViewportSize({ width: 1500, height: 900 });
  await window.waitForFunction((was) => Number(/of (\d+)$/.exec(document.querySelector('.book-status').textContent)[1]) !== was, pagesBefore, { timeout: 5000 });
  assert.ok((await numbersShown()).includes(mark), 'the words that were in sight still are after the window grew');
  assert.equal(await window.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const wide = await window.evaluate(() => document.querySelector('.book-spread').getBoundingClientRect().width);
  await window.setViewportSize({ width: 700, height: 600 });
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.pages === '1', null, { timeout: 5000 });
  assert.ok((await window.evaluate(() => document.querySelector('.book-spread').getBoundingClientRect().width)) < wide);
  assert.ok((await numbersShown()).includes(mark), 'and when it is too narrow for two pages, one page shows the same words');
  assert.deepEqual((await folios()).filter(Boolean).length, 1, 'one page, one number');
  assert.equal(await window.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing scrolls sideways in a narrow window');
  // One page turns too: with the keys, and in the other direction.
  const single = await spreadNow();
  await window.keyboard.press('ArrowRight');
  await turnedTo(single + 1);
  await window.keyboard.press('ArrowLeft');
  await turnedTo(single);
  // A page has been turned since the window shrank, so the words to hold now are the ones at the top of this page.
  const top = (await numbersShown())[0];
  await window.setViewportSize({ width: 1200, height: 800 });
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.pages === '2', null, { timeout: 5000 });
  assert.ok((await numbersShown()).includes(top), 'and two pages again have the same words in view');
  // Bigger letters change the pages, and the layout's own size is remembered, apart from the big page's.
  const readingSize = (await saved()).readingSize;
  const pagesAt18 = Number(/of (\d+)$/.exec(await status())[1]);
  await window.click('.reading-larger');
  await window.waitForFunction((was) => Number(/of (\d+)$/.exec(document.querySelector('.book-status').textContent)[1]) > was, pagesAt18, { timeout: 5000 });
  assert.equal((await saved()).bookSize, 20);
  assert.equal((await saved()).readingSize, readingSize, 'the big page keeps its own size');
  await window.click('.reading-smaller');
  await window.waitForFunction((was) => Number(/of (\d+)$/.exec(document.querySelector('.book-status').textContent)[1]) === was, pagesAt18, { timeout: 5000 });
  await window.keyboard.press('Home');
  await turnedTo(0);

  // ---- Read aloud: the same bar, the paragraph marked, the page turned at the page's end, and on ----
  const heard = () => window.evaluate(() => window.heard);
  const nextSentence = async () => {
    const was = await heard();
    await window.evaluate(() => window.endSaying());
    await window.waitForFunction((count) => window.heard > count, was, { polling: 50 });
  };
  const sideOfMark = () => window.evaluate(() => {
    const spread = document.querySelector('.book-spread').getBoundingClientRect();
    const mark = document.querySelector('.book-view .reading-sentence, .book-view .reading-title.reading-sentence');
    if (!mark) return null;
    const box = mark.getBoundingClientRect();
    return box.left + box.width / 2 < spread.left + spread.width / 2 ? 'left' : 'right';
  });
  const markedInView = () => window.evaluate(() => {
    const view = document.querySelector('.book-view').getBoundingClientRect();
    const node = document.querySelector('.book-view .reading-paragraph');
    if (!node) return false;
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].some((box) => box.width > 2 && box.left >= view.left - 1 && box.right <= view.right + 1 && box.top >= view.top - 1 && box.bottom <= view.bottom + 1);
  });
  const readThroughOneSpread = async (first, second) => {
    await window.click('.speak-play');
    await window.waitForFunction(() => window.heard > 0, null, { polling: 50 });
    const start = await spreadNow();
    const sides = [];
    for (let at = 0; at < 80; at += 1) {
      assert.equal(await markedInView(), true, `the paragraph being read is in sight at sentence ${at}`);
      if ((await spreadNow()) !== start) break;
      sides.push(await sideOfMark());
      await nextSentence();
    }
    assert.equal(await spreadNow(), start + 1, 'the page was turned, and reading went on');
    await settled();
    assert.equal(await markedInView(), true);
    // The order on a spread: one page, then the other, and never back.
    const firstEnd = sides.lastIndexOf(first);
    const secondStart = sides.indexOf(second);
    assert.ok(sides.includes(first) && sides.includes(second), `both pages were read (${[...new Set(sides)]})`);
    assert.ok(firstEnd < secondStart || secondStart < 0 || sides.slice(secondStart).every((side) => side === second), `${first} then ${second}: ${sides.join('')}`);
    return sides;
  };
  const sidesLtr = await readThroughOneSpread('left', 'right');
  assert.equal(sidesLtr[0], 'left');
  // The turn was by reading, so the effect had a layer and it was thrown away.
  await settled();
  // A turn by hand while it reads: reading goes on from what is now in front of the reader.
  const read = await spreadNow();
  await window.keyboard.press('ArrowRight');
  await turnedTo(read + 1);
  await window.waitForFunction(() => document.querySelector('.book-view .reading-paragraph') !== null);
  const afterHand = await window.evaluate(() => {
    const view = document.querySelector('.book-view').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('.book-view .reading-paragraph'));
    return [...range.getClientRects()].some((box) => box.left >= view.left - 1 && box.right <= view.right + 1);
  });
  assert.equal(afterHand, true, 'reading is on the spread that was turned to');
  await window.click('.speak-play');
  await window.click('[data-read="stop"]');
  await window.waitForSelector('.speak-status');
  // Right to left: the right-hand page is read first.
  await window.selectOption('#reading-direction', 'rtl');
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.dir === 'rtl');
  await window.keyboard.press('Home');
  await turnedTo(0);
  const sidesRtl = await readThroughOneSpread('right', 'left');
  assert.equal(sidesRtl[0], 'right');
  await window.click('.speak-play');
  await window.click('[data-read="stop"]');
  await window.selectOption('#reading-direction', 'ltr');
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.dir === 'ltr');
  await window.keyboard.press('Home');
  await turnedTo(0);

  // ---- Paper looks: each does what it says, and the words read in every one, in a light, a dark and a coloured theme ----
  // The words are measured from the pixels on screen, with the letters hidden, against the colour of the ink.
  const frames = () => window.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  async function worstRatio() {
    const lines = await window.evaluate(() => {
      const view = document.querySelector('.book-view').getBoundingClientRect();
      const out = [];
      const walker = document.createTreeWalker(document.querySelector('.book-view .page-text'), NodeFilter.SHOW_TEXT);
      while (walker.nextNode() && out.length < 60) {
        const parent = walker.currentNode.parentElement;
        if (parent.closest('[data-highlight], [data-color]')) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        for (const box of range.getClientRects()) {
          if (box.width > 8 && box.height > 6 && box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom) out.push({ x: box.left, y: box.top, w: box.width, h: box.height, colour: getComputedStyle(parent).color, marked: Boolean(parent.closest('.reading-paragraph')) });
        }
      }
      return out;
    });
    assert.ok(lines.length >= 10, 'there are words to measure');
    await window.evaluate(() => {
      const hide = new CSSStyleSheet();
      hide.replaceSync('.book-view * { -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; }');
      window.hideSheet = hide;
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, hide];
    });
    await frames();
    const picture = (await window.screenshot()).toString('base64');
    const worst = await window.evaluate(async ([png, rows]) => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== window.hideSheet);
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const pixels = canvas.getContext('2d', { willReadFrequently: true });
      pixels.drawImage(bitmap, 0, 0);
      const scale = bitmap.width / innerWidth;
      const one = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      const rgb = (css) => { one.clearRect(0, 0, 1, 1); one.fillStyle = css; one.fillRect(0, 0, 1, 1); return [...one.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const light = (c) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
      let least = Infinity;
      let leastMarked = Infinity;
      for (const row of rows) {
        const ink = rgb(row.colour);
        const data = pixels.getImageData(Math.floor(row.x * scale) + 1, Math.floor(row.y * scale) + 1, Math.max(Math.floor(row.w * scale) - 2, 1), Math.max(Math.floor(row.h * scale) - 2, 1)).data;
        for (let at = 0; at < data.length; at += 4 * 3) {
          const here = ratio([data[at], data[at + 1], data[at + 2]], ink);
          least = Math.min(least, here);
          if (row.marked) leastMarked = Math.min(leastMarked, here);
        }
      }
      return { least, leastMarked };
    }, [picture, lines]);
    return worst;
  }
  const computed = (selector, property) => window.evaluate(([css, prop]) => getComputedStyle(document.querySelector(css))[prop], [selector, property]);
  const hex = (colour) => { const parts = /\d+/g[Symbol.match](colour).slice(0, 3).map(Number); return `#${parts.map((value) => value.toString(16).padStart(2, '0')).join('')}`; };
  // Reading is on, so the paragraph being read is in what's measured.
  await window.click('.speak-play');
  await window.waitForFunction(() => window.heard > 0 && document.querySelector('.book-view .reading-paragraph'), null, { polling: 50 });
  const themes = [['light', 'light'], ['dark', 'dark'], ['red', 'coloured']];
  const seen = [];
  for (const [theme, kind] of themes) {
    await chooseTheme(theme);
    for (const id of book.PAPER_ORDER) {
      await window.selectOption('#reading-paper', id);
      await window.waitForFunction((want) => document.querySelector('.book-spread').dataset.paper === want, id);
      const spec = book.PAPERS[id];
      const where = `${id} in ${theme} (${kind})`;
      assert.equal(await window.getAttribute('.book-spread', 'data-mode'), spec.mode, where);
      const { least, leastMarked } = await worstRatio();
      if (spec.mode === 'grey') {
        assert.equal(hex(await computed('.book-leaf-left', 'backgroundColor')), spec.paper, `${where}: the paper`);
        assert.equal(hex(await computed('.book-view .page-text', 'color')), spec.ink, `${where}: the ink`);
        assert.match(await computed('.book-view', 'filter'), /grayscale/, `${where}: grey`);
        assert.ok(least >= 7, `${where}: words ${least.toFixed(1)} to 1 at their worst`);
        assert.ok(leastMarked >= 7, `${where}: the paragraph being read ${leastMarked.toFixed(1)} to 1 at its worst`);
      } else if (spec.mode === 'colour') {
        assert.match(await computed('.book-view', 'filter'), /saturate/, `${where}: colour`);
        assert.ok(least >= 4.5, `${where}: words ${least.toFixed(1)} to 1 at their worst`);
        assert.ok(leastMarked >= 4.5, `${where}: the paragraph being read ${leastMarked.toFixed(1)} to 1`);
      } else {
        assert.equal(await computed('.book-view', 'filter'), 'none', `${where}`);
        assert.ok(least >= 4.5, `${where}: words ${least.toFixed(1)} to 1 at their worst`);
        assert.ok(leastMarked >= 4.5, `${where}: the paragraph being read ${leastMarked.toFixed(1)} to 1`);
      }
      seen.push(where);
    }
  }
  assert.equal(seen.length, themes.length * book.PAPER_ORDER.length);
  // Words with a colour of their own are shaded for the paper, whichever theme is chosen, so they read there as they do in print.
  await chooseTheme('dark');
  await window.selectOption('#reading-paper', 'black-cream');
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.paper === 'black-cream');
  const marks = await window.evaluate(() => {
    const colour = (css) => { const node = document.querySelector(css); const style = getComputedStyle(node); return { fill: style.backgroundColor, ink: style.color }; };
    return { highlight: colour('.book-view .page-text [data-highlight="#ffff00"]'), letters: colour('.book-view .page-text [data-color="#c00000"]'), both: colour('.book-view .page-text [data-highlight="#00ffff"] [data-color="#2e7d32"]'), behind: colour('.book-view .page-text [data-highlight="#00ffff"]') };
  });
  const rgbHex = (colour) => hex(colour);
  assert.ok(contrast(rgbHex(marks.highlight.ink), rgbHex(marks.highlight.fill)) >= 7, `a highlight on paper in the dark theme: ${JSON.stringify(marks.highlight)}`);
  assert.ok(contrast(rgbHex(marks.letters.ink), '#d6caad') >= 4.5, `coloured letters on paper in the dark theme: ${JSON.stringify(marks.letters)}`);
  assert.ok(contrast(rgbHex(marks.both.ink), rgbHex(marks.behind.fill)) >= 4.5, `coloured letters on a highlight on paper: ${JSON.stringify(marks)}`);
  await chooseTheme('light');
  // Cream paper is warmer than white, and groundwood warmer and darker still.
  await chooseTheme('light');
  const bg = async (id) => { await window.selectOption('#reading-paper', id); await window.waitForFunction((want) => document.querySelector('.book-spread').dataset.paper === want, id); return hex(await computed('.book-leaf-left', 'backgroundColor')); };
  const [white, cream, groundwood] = [await bg('black-white'), await bg('black-cream'), await bg('black-groundwood')];
  assert.ok(contrast('#000000', white) > contrast('#000000', cream) && contrast('#000000', cream) > contrast('#000000', groundwood), 'white, then cream, then the darker groundwood');
  // The paper has its grain, its pile of pages and its fold; the theme's page has the pile and the fold only.
  await window.selectOption('#reading-paper', 'black-cream');
  assert.notEqual(await window.evaluate(() => getComputedStyle(document.querySelector('.book-leaf-left'), '::before').backgroundImage), 'none', 'paper has grain');
  assert.notEqual(await window.evaluate(() => document.querySelector('.book-leaf-right').style.boxShadow), 'none', 'and a pile of pages at its edge');
  // A computer that asks for less see-through (some CI machines do) gets a plain line for the fold instead of a soft shadow.
  const flat = await window.evaluate(() => matchMedia('(prefers-reduced-transparency: reduce)').matches);
  if (flat) assert.notEqual(await window.evaluate(() => getComputedStyle(document.querySelector('.book-fold')).borderLeftStyle), 'none', 'and a plain line for a fold when the computer asks for less see-through');
  else assert.notEqual(await window.evaluate(() => getComputedStyle(document.querySelector('.book-fold')).backgroundImage), 'none', 'and a fold');
  await window.selectOption('#reading-paper', 'screen');
  assert.equal(await window.evaluate(() => getComputedStyle(document.querySelector('.book-leaf-left'), '::before').content), 'none', 'the theme’s page has no grain of its own');
  assert.equal((await saved()).bookPaper, 'screen');
  // The paper is a choice, and is remembered by this computer.
  await window.selectOption('#reading-paper', 'premium-colour');
  assert.equal((await saved()).bookPaper, 'premium-colour');
  // High Contrast and the system's own colours draw the theme's flat page, whatever paper was chosen.
  await chooseTheme('contrast');
  assert.equal(await window.getAttribute('.book-spread', 'data-paper'), 'screen', 'High Contrast shows no paper');
  await chooseTheme('light');
  assert.equal(await window.getAttribute('.book-spread', 'data-paper'), 'premium-colour', 'and it comes back with another theme');
  await window.emulateMedia({ forcedColors: 'active' });
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.paper === 'screen');
  await window.emulateMedia({ forcedColors: 'none' });
  await window.waitForFunction(() => document.querySelector('.book-spread').dataset.paper === 'premium-colour');
  await window.click('.speak-play');
  await window.click('[data-read="stop"]');

  // ---- Changing the text size and back again stays where the reader was ----
  {
    await window.keyboard.press('Home');
    await turnedTo(0);
    for (let n = 1; n <= 4; n += 1) {
      await window.keyboard.press('ArrowRight');
      await turnedTo(n);
    }
    const pagesAtStart = await status();
    for (const key of ['+', '+', '+', '-', '-', '-']) {
      await window.keyboard.press(key);
      await window.waitForTimeout(250);
    }
    await settled();
    assert.equal(await status(), pagesAtStart, 'the same pages as before the size was changed');
  }

  // ---- Back to the single page, and out ----
  await window.click('.reading-layout');
  await window.waitForSelector('.reading-page.sheet');
  assert.equal(await window.locator('.book-stage').count(), 0, 'the big page is back');
  assert.equal(await window.locator('.reading-book-tools').isVisible(), false);
  assert.equal((await saved()).readingLayout, 'page');
  assert.equal(await window.textContent('.reading-title'), 'The Harbour');
  await window.click('.reading-layout');
  await window.waitForSelector('.book-stage');
  await leave();
  // Nothing in all of this saved a word.
  assert.equal(await saves(), savedBefore, 'reading saved nothing');
  assert.equal(await until(window, () => true), undefined);
  assert.deepEqual(errors, []);
  await app.close();
  console.log('book layout e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
}).finally(() => fs.rmSync(work, { recursive: true, force: true }));
