'use strict';
// What's left in the real app: a made-up book's chapter is ticked as done, to-dos are added, ticked and removed on the book and on the
// project, and all of it is still there when the window is opened again, from the View menu and from the Library.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-left-'));
const shots = process.env.RTST_SHOTS;

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile') },
  });
  try {
    const window = await app.firstWindow();
    const errors = [];
    window.on('pageerror', (error) => errors.push(error.message));
    const send = (command) => app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().endsWith('index.html')).webContents.send('menu:command', value), command);
    const shot = async (name) => { if (shots) await window.screenshot({ path: path.join(shots, `${name}.png`) }); };
    await window.waitForSelector('body[data-state="ready"]');
    // The first start's questions aren't what this is about.
    const clear = () => window.evaluate(() => document.querySelectorAll('dialog').forEach((dialog) => dialog.remove()));
    await clear();
    await window.fill('#new-title', 'The Tin Lighthouse');
    await window.click('#start-project');
    await window.waitForSelector('.ProseMirror');
    await clear();

    // From the View menu, with the book open: the book, how far it has come, and nothing ticked yet.
    await send('whats-left');
    await window.waitForSelector('#whats-left[open]');
    assert.equal(await window.textContent('#whats-left .whats-left-book .catalog-title'), 'The Tin Lighthouse');
    assert.match(await window.textContent('#whats-left .whats-left-state'), /^0 of 1 chapter done$/);
    assert.match(await window.textContent('#whats-left-summary'), /1 book, 1 chapter left to finish, 0 to-dos open/);
    assert.equal(await window.locator('#whats-left .whats-left-chapters').count(), 1);

    // Open the book and tick its chapter. The window redraws, and the row stays open.
    await window.click('#whats-left .whats-left-book > summary');
    await window.check('#whats-left .whats-left-chapters input[type="checkbox"]');
    await window.waitForSelector('#whats-left .whats-left-book.complete');
    assert.match(await window.textContent('#whats-left .whats-left-state'), /^1 of 1 chapter done$/);
    assert.equal(await window.getAttribute('#whats-left .whats-left-book progress', 'value'), '1');
    assert.equal(await window.getAttribute('#whats-left .whats-left-book', 'open'), '');
    assert.match(await window.textContent('#whats-left-summary'), /0 chapters left to finish/);
    // Focus stays where the author was.
    assert.equal(await window.evaluate(() => document.activeElement?.type), 'checkbox');
    await shot('whats-left');

    // A to-do on the book: typed, added with Enter, ticked, then removed.
    await window.fill('#whats-left .whats-left-book .todo-add', 'Check the tide times');
    await window.press('#whats-left .whats-left-book .todo-add', 'Enter');
    await window.waitForSelector('#whats-left .whats-left-book .todo');
    assert.equal(await window.textContent('#whats-left .whats-left-book .todo label span'), 'Check the tide times');
    assert.match(await window.textContent('#whats-left-summary'), /1 to-do open/);
    assert.equal(await window.inputValue('#whats-left .whats-left-book .todo-add'), '', 'the box is empty again');
    await window.check('#whats-left .whats-left-book .todo input[type="checkbox"]');
    await window.waitForSelector('#whats-left .whats-left-book .todo.done');
    assert.match(await window.textContent('#whats-left-summary'), /0 to-dos open/);

    // One for the whole project, with nothing in it but spaces refused.
    await window.click('#whats-left .whats-left-project > summary');
    await window.fill('#whats-left .whats-left-project .todo-add', '   ');
    await window.press('#whats-left .whats-left-project .todo-add', 'Enter');
    assert.equal(await window.locator('#whats-left .whats-left-project .todo').count(), 0);
    await window.fill('#whats-left .whats-left-project .todo-add', 'Find a cover artist');
    await window.click('#whats-left .whats-left-project .todo-add-button');
    await window.waitForSelector('#whats-left .whats-left-project .todo');
    assert.match(await window.textContent('#whats-left-summary'), /1 to-do open/);
    await window.click('#whats-left-close');
    await window.waitForSelector('#whats-left', { state: 'detached' });

    // From the Library, with no project open, it is all still there.
    await send('library');
    await window.waitForSelector('#open-whats-left');
    await clear();
    await window.click('#open-whats-left');
    await window.waitForSelector('#whats-left[open]');
    assert.match(await window.textContent('#whats-left .whats-left-state'), /^1 of 1 chapter done$/);
    assert.match(await window.textContent('#whats-left-summary'), /1 to-do open/);
    await window.click('#whats-left .whats-left-book > summary');
    assert.equal(await window.locator('#whats-left .whats-left-book .todo.done').count(), 1);

    // And changed from there, in a project that isn't open: untick the chapter, remove the book's to-do.
    await window.uncheck('#whats-left .whats-left-chapters input[type="checkbox"]');
    await window.waitForSelector('#whats-left .whats-left-book:not(.complete)');
    assert.match(await window.textContent('#whats-left .whats-left-state'), /^0 of 1 chapter done$/);
    await window.click('#whats-left .whats-left-book .todo-remove');
    await window.waitForSelector('#whats-left .whats-left-book .todo', { state: 'detached' });
    assert.equal(await window.evaluate(() => document.activeElement?.className), 'todo-add', 'focus goes to the box');
    assert.deepEqual(errors, []);
    console.log('What’s left: ok');
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
