// The Tutorial in the real app (docs/design/tutorial.md): when it's offered, every step done for real, leaving it and picking it up,
// the writer's own project left as it was, the lock, the keys, small windows and every theme.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { THEMES } = require('../../src/shared/themes');
const { measure } = require('./measure.cjs');
const tool = require('./tool.cjs');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-tour-'));
const profile = path.join(work, 'profile');
const kept = path.join(profile, 'tutorial.json');
const env = { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(work, 'shared'), RTST_TOUR: '1' };
const SIZE = /^(\d+)x(\d+)$/.exec(process.env.RTST_WINDOW_SIZE ?? '');
const USUAL = SIZE ? { width: Number(SIZE[1]), height: Number(SIZE[2]) } : { width: 1200, height: 800 };
const SMALL = { width: 640, height: 400 };
const PRACTICE = 'Practice: The Salt Road';
const PASSWORD = 'nine quiet lanterns';

const breathe = (milliseconds = 400) => new Promise((done) => { setTimeout(done, milliseconds); });
const saved = () => JSON.parse(fs.readFileSync(kept, 'utf8'));

async function launch() {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize(USUAL);
  return { app, window, errors };
}

(async () => {
  let { app, window, errors } = await launch();
  const menu = (command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().endsWith('index.html')).webContents.send('menu:command', name), command);
  const card = () => window.locator('#tour-card');
  const step = async (number, title) => {
    await window.waitForFunction((wanted) => !document.querySelector('#tour-card').hidden && document.querySelector('#tour-count').textContent === wanted, `Step ${number} of 9`, { polling: 100 });
    if (title) assert.equal(await window.innerText('#tour-title'), title);
  };
  const ringRound = (selector) => until(window, (wanted) => {
    const ring = document.querySelector('#tour-ring');
    if (ring.hidden) return false;
    const around = ring.getBoundingClientRect();
    return [...document.querySelectorAll(wanted)].some((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && Math.abs(box.left - around.left - 4) < 2 && Math.abs(box.top - around.top - 4) < 2;
    });
  }, selector);
  const focused = () => window.evaluate(() => document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName);
  const projects = () => window.evaluate(() => window.storyTracker.listProjects());

  // A new install is offered the tour. Not now leaves it for after the next update.
  await window.waitForSelector('#tour-welcome[open]');
  assert.match(await window.innerText('#tour-welcome'), /Would you like a hands-on tour\?[\s\S]*your own writing isn’t touched/);
  assert.equal(await focused(), 'tour-start');
  await window.click('#tour-not-now');
  assert.equal(await window.locator('#tour-welcome').count(), 0);
  assert.equal(saved().state, 'new');

  // A project of the writer's own, which the tour mustn't touch.
  await window.fill('#new-title', 'My own book');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.locator('.page-column .ProseMirror').first().click();
  await window.keyboard.type('These words are mine.');
  await until(window, () => document.querySelector('.save-state').dataset.state === 'saved');
  await window.click('#open-library');
  await window.waitForSelector('.project-list');
  assert.equal(await window.locator('#tour-welcome').count(), 0, 'once in a run');
  const [mine] = await projects();
  await window.click('.project-open');
  await window.waitForSelector('.ProseMirror');
  await app.close();

  // The same version doesn't ask again. After an update it does, once.
  ({ app, window, errors } = await launch());
  await window.waitForSelector('.ProseMirror');
  await breathe();
  assert.equal(await window.locator('#tour-welcome').count(), 0);
  await app.close();
  fs.writeFileSync(kept, JSON.stringify({ ...saved(), offered: '0.0.1' }));
  ({ app, window, errors } = await launch());
  await window.waitForSelector('#tour-welcome[open]');
  const ownWords = () => window.evaluate(async (id) => {
    const api = window.storyTracker;
    const opened = await api.openProject(id);
    const chapter = opened.outline.children[0].children[0];
    const found = await api.loadChapter(chapter.id);
    return JSON.stringify([opened.title, opened.outline, found.title, found.body]);
  }, mine.id);

  // Start: a practice book, the chapter that's for trying things in, and the first card with the ring round the book's name.
  await window.click('#tour-start');
  await step(1, 'Your practice book');
  assert.equal(await window.innerText('#project-title'), PRACTICE);
  assert.equal(await window.inputValue('#chapter-title'), 'Your Turn');
  await ringRound('#project-title');
  assert.equal(await focused(), 'tour-next');
  assert.equal(await card().getAttribute('role'), 'region');
  assert.equal(await card().getAttribute('aria-label'), 'Tutorial');
  assert.match(await window.textContent('#tour-said'), /Step 1 of 9\. Your practice book\./, 'each step is read out');
  assert.equal(await window.locator('#tour-back').isVisible(), false);
  assert.equal(await window.evaluate(() => localStorage.getItem('lastProject')), mine.id, 'the app still opens the writer’s own project next time');

  // F6 goes to the page and back. The editor takes the keyboard a frame later, so wait for it to arrive.
  await window.keyboard.press('F6');
  await until(window, () => document.activeElement?.classList.contains('ProseMirror'));
  await window.keyboard.press('F6');
  assert.equal(await focused(), 'tour-next');
  await window.keyboard.press('Enter');

  // 2: typing, and the step moves on once it says Saved.
  await step(2, 'Writing saves itself');
  await ringRound('.page-column .page-footer');
  await breathe(1200);
  assert.equal(await window.innerText('#tour-count'), 'Step 2 of 9', 'nothing typed, so it waits');
  await window.locator('.page-column .ProseMirror').first().click();
  await window.keyboard.press('Control+End');
  await window.keyboard.press('Enter');
  await window.keyboard.type('Trying this out.');
  await step(3, 'Chapters and books');
  assert.match(String(await focused()), /ProseMirror|page-text/, 'moving on by itself leaves the keyboard where it was');
  assert.equal(saved().step, 2);

  // Looking elsewhere: the card waits, and Show me brings the part back.
  await window.click('#mode-records');
  await window.waitForSelector('#tour-show:visible');
  await window.click('#tour-show');
  await window.waitForSelector('#add-chapter:visible');
  await window.waitForSelector('#tour-show', { state: 'hidden' });
  await ringRound('#add-chapter');

  // 3 and 4.
  await window.click('#add-chapter');
  await step(4, 'Headings and letters');
  await window.waitForFunction(() => document.querySelector('#chapter-title').value.startsWith('Chapter'), null, { polling: 100 });
  await window.locator('.page-column .ProseMirror').first().click();
  await window.keyboard.type('# A heading of my own');

  // 5: Records, and a record opened.
  await step(5, 'Records');
  await ringRound('#mode-records');
  await window.click('#mode-records');
  await window.locator('.record-row', { hasText: 'Marit' }).click();

  // 6: back to Write, and a name linked.
  await step(6, 'Linking a name');
  await ringRound('#mode-write');
  await window.click('#mode-write');
  await ringRound('#chapter-title');
  await window.locator('.page-column .ProseMirror').first().click();
  await window.keyboard.press('Control+End');
  await window.keyboard.press('Enter');
  await window.keyboard.type('Then @Mar');
  await window.waitForSelector('.mention-pop li');
  await breathe();
  assert.equal(await window.innerText('#tour-count'), 'Step 6 of 9', 'not while the list is open');
  await window.keyboard.press('Enter');

  // Back to a step already done: it waits, rather than bouncing forward again.
  await step(7, 'Reading and listening');
  await window.click('#tour-back');
  await step(6);
  await breathe(1500);
  assert.equal(await window.innerText('#tour-count'), 'Step 6 of 9');
  await window.click('#tour-next');

  // 7: Reading mode, seen and left. The card is over it.
  await step(7);
  await tool(window, '.reading-button');
  await window.waitForSelector('.reading-room:not([hidden])');
  await ringRound('.reading-leave');
  assert.equal(await card().isVisible(), true);
  await window.click('.reading-leave');

  // 8: earlier versions, opened and closed.
  await step(8, 'Nothing is lost');
  await tool(window, '.history-button');
  await window.waitForSelector('#history[open]');
  // Long enough to be looked at: the tour looks four times a second.
  await breathe(700);
  await window.keyboard.press('Escape');
  await window.waitForSelector('#history[open]', { state: 'detached' }).catch(() => window.waitForSelector('#history:not([open])', { state: 'attached' }));

  // 9, then the last card.
  await step(9, 'Getting it out, and keeping it safe');
  assert.match(await window.innerText('#tour-text'), /Preferences → Backups[\s\S]*File → This Project → Password and Lock/);
  await window.click('#tour-next');
  await window.waitForSelector('#tour-keep:visible');
  assert.equal(await window.innerText('#tour-title'), 'That’s the tour');
  assert.equal(saved().state, 'done');
  await window.click('#tour-keep');
  assert.equal(await card().isVisible(), false);
  assert.equal(await window.locator('#tour-ring').isVisible(), false);

  // Help, Tutorial takes it again in the same practice book. Finish later, and Esc, put it away to be picked up.
  await menu('tutorial');
  await step(1);
  assert.equal((await projects()).filter((project) => project.practice).length, 1);
  await window.click('#tour-next');
  await window.click('#tour-next');
  await step(3);
  await window.click('#tour-later');
  assert.equal(await card().isVisible(), false);
  assert.match(await window.innerText('#room-message'), /Help → Tutorial picks it up/);
  assert.deepEqual([saved().state, saved().step], ['todo', 2]);
  await menu('tutorial');
  await step(3);

  // Esc closes a window that's open first, and only then the tour.
  await menu('about');
  await window.waitForSelector('#about-dialog[open]');
  await window.keyboard.press('Escape');
  await breathe();
  assert.equal(await card().isVisible(), true);
  await window.focus('#tour-next');
  await window.keyboard.press('Escape');
  assert.equal(await card().isVisible(), false);

  // Going to the library puts it away.
  await menu('tutorial');
  await step(3);
  await window.click('#open-library');
  await window.waitForSelector('.project-list');
  await card().waitFor({ state: 'hidden' });

  // The writer's own project is as it was.
  await menu('tutorial');
  await step(3);
  await window.click('#open-library');
  await window.waitForSelector('.project-list');
  const after = await ownWords();
  assert.match(after, /These words are mine\./);
  assert.doesNotMatch(after, /Trying this out|A heading of my own/);
  await window.evaluate(() => window.storyTracker.closeProject());

  // Small windows: whatever each step points at stays uncovered, and the card stays inside the window.
  await menu('tutorial');
  await step(3);
  for (let back = 0; back < 2; back += 1) await window.click('#tour-back');

  // On a 1024 by 768 screen the card never lies over the bar along the top, whose buttons stay in reach.
  await window.setViewportSize({ width: 1024, height: 768 });
  for (let number = 1; number <= 9; number += 1) {
    await step(number);
    if (await window.locator('#tour-show').isVisible()) await window.click('#tour-show');
    await breathe(600);
    const clear = await window.evaluate(() => document.querySelector('#tour-card').getBoundingClientRect().top >= document.querySelector('.room .room-header').getBoundingClientRect().bottom);
    assert.ok(clear, `step ${number} at 1024 by 768: the card is over the top bar`);
    if (number < 9) await window.locator('#tour-next').click();
  }
  for (let number = 8; number >= 1; number -= 1) {
    await window.locator('#tour-back').click();
    await step(number);
  }
  await window.setViewportSize(SMALL);
  for (let number = 1; number <= 9; number += 1) {
    await step(number);
    if (await window.locator('#tour-show').isVisible()) await window.click('#tour-show');
    await breathe(600);
    const found = await window.evaluate(() => {
      const box = (id) => document.querySelector(id).getBoundingClientRect();
      const one = box('#tour-card');
      const ring = document.querySelector('#tour-ring').hidden ? null : box('#tour-ring');
      const inside = one.left >= 0 && one.top >= 0 && one.right <= innerWidth + 0.5 && one.bottom <= innerHeight + 0.5;
      // The ring is 4 pixels wider than what it goes round.
      const covered = ring && one.left < ring.right - 4 && one.right > ring.left + 4 && one.top < ring.bottom - 4 && one.bottom > ring.top + 4;
      return { inside, covered: Boolean(covered), ringed: Boolean(ring), tall: Math.round(one.height) };
    });
    assert.deepEqual([found.inside, found.covered, found.ringed], [true, false, true], `step ${number} at 640 by 400: ${JSON.stringify(found)}`);
    assert.ok(found.tall >= 120, `step ${number}: the card is ${found.tall} high`);
    await window.locator('#tour-next').click();
  }
  await window.waitForSelector('#tour-keep:visible');
  await window.click('#tour-keep');
  await window.setViewportSize(USUAL);

  // Every theme: the card's words and buttons can be read.
  await menu('tutorial');
  await step(1);
  await window.click('#tour-next');
  await step(2);
  for (const theme of Object.keys(THEMES)) {
    await window.evaluate((name) => window.storyTracker.saveSettings({ theme: name }), theme);
    await menu('settings-changed');
    await until(window, (name) => document.documentElement.dataset.theme === name, theme);
    await window.mouse.move(0, 0);
    await window.evaluate(() => document.activeElement?.blur());
    await breathe(300);
    const { failures, counts } = await measure(window, { card: '#tour-count, #tour-title, #tour-text p', buttons: '#tour-card button' });
    assert.deepEqual(failures, [], theme);
    assert.ok(counts.card >= 4 && counts.buttons >= 3, `${theme}: ${JSON.stringify(counts)}`);
  }
  await window.evaluate(() => window.storyTracker.saveSettings({ theme: 'light' }));
  await menu('settings-changed');

  // Locking puts the tour away, and nothing of it is left over the lock screen. A password given to the practice book makes that
  // book the writer's: the next tour leaves it alone and makes another.
  await tool(window, '.security-button');
  await window.fill('#new-password', PASSWORD);
  await window.fill('#new-password-again', PASSWORD);
  await window.fill('#locked-label', 'Kept practice');
  await window.click('#security-next');
  await window.waitForSelector('#recovery-key');
  await window.check('#recovery-saved');
  await window.click('#recovery-continue');
  await window.click('#security-done');
  await step(2);
  await menu('lock');
  await window.waitForSelector('#lock-screen');
  await card().waitFor({ state: 'hidden' });
  assert.equal(await window.locator('#tour-ring').isVisible(), false);
  assert.equal(await window.textContent('#tour-said'), '');
  await window.fill('#lock-password', PASSWORD);
  await window.click('#lock-open');
  await window.waitForSelector('.ProseMirror');
  assert.equal(await card().isVisible(), false, 'unlocking doesn’t bring it back by itself');
  await menu('tutorial');
  await step(1);
  assert.equal((await projects()).filter((project) => project.practice).length, 2);
  await window.click('#open-library');
  await window.waitForSelector('.project-list');

  // A practice book can be removed from the library.
  assert.equal(await window.locator('.remove-practice').count(), 1, 'the one with a password goes to the Trash like any project');
  await window.click('.remove-practice');
  await until(window, async () => (await window.storyTracker.listProjects()).filter((project) => project.practice).length === 1);

  // Or from the last card.
  await menu('tutorial');
  await step(1);
  for (let number = 1; number <= 9; number += 1) await window.click('#tour-next');
  await window.click('#tour-remove');
  await window.waitForSelector('.project-list');
  assert.equal((await projects()).filter((project) => project.practice && project.state === 'ready').length, 0);
  assert.equal((await projects()).some((project) => project.id === mine.id), true);

  // Don't ask again is for good.
  fs.writeFileSync(kept, JSON.stringify({ state: 'new', offered: '0.0.1' }));
  await app.close();
  ({ app, window, errors } = await launch());
  await window.waitForSelector('#tour-welcome[open]');
  await window.click('#tour-never');
  await until(window, async () => (await window.storyTracker.tutorialStatus()).state === 'never');
  await app.close();
  fs.writeFileSync(kept, JSON.stringify({ ...saved(), offered: '0.0.1' }));
  ({ app, window, errors } = await launch());
  await window.waitForSelector('body[data-state="ready"]');
  await breathe(800);
  assert.equal(await window.locator('#tour-welcome').count(), 0);

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('tutorial e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
