// What Claude can do in the app besides reading and writing text (claude/actions.js, issue 152), on a made-up project.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { ClaudeAccess } = require('../src/main/claude/access');
const { Changes } = require('../src/main/claude/changes');
const { createTools } = require('../src/main/claude/tools');
const { Backups } = require('../src/main/backups');
const { Security } = require('../src/main/security');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { cleanSettings } = require('../src/shared/themes');

function setting(t, { level = 'write', press = { installed: true, linked: true }, send } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-actions-'));
  const space = new Workspace(new Library(path.join(dir, 'library')));
  space.createProject('Made Up');
  const access = new ClaudeAccess(path.join(dir, 'claude.json'));
  access.setOn(true);
  access.setLevel(space, level);
  const changes = new Changes(() => space);
  const asked = [];
  const sent = [];
  const call = createTools({
    space: () => space,
    access,
    changes,
    hold: async () => () => {},
    tell: () => {},
    waitMs: 20,
    app: {
      pressApp: async () => press,
      sendToPress: send ?? (async (input) => {
        sent.push(input.id);
        return { sent: true, how: 'link', opened: true };
      }),
      openInReader: async () => {},
      backupNow: () => {},
      exportFolder: () => path.join(dir, 'exports'),
      window: (request) => Boolean(asked.push(request)),
    },
  });
  t.after(() => {
    space.closeProject();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 });
  });
  const bookId = space.outline().children.find((node) => node.kind === 'book').id;
  const titles = (node) => [node.title, ...node.children.flatMap(titles)];
  return { dir, space, access, changes, call, asked, sent, bookId, titles: () => titles(space.outline()) };
}

const chapterIn = async (at, text = 'The keeper lit the lamp.') => (await at.call('add_chapter', { book_id: at.bookId, title: 'Arrival', text })).id;

test('a book is sent to RT Press only after the writer has said it’s finished', async (t) => {
  const at = setting(t);
  await chapterIn(at);
  const asked = await at.call('send_to_press', { book_id: at.bookId });
  assert.equal(asked.ask, 'Have you finished the book, and is it ready to be sent?');
  assert.equal(asked.chapters, 2, "its first chapter and this one");
  assert.equal(at.sent.length, 0);
  for (const confirmed of ['yes', 1, false]) await at.call('send_to_press', { book_id: at.bookId, confirmed });
  assert.equal(at.sent.length, 0, 'only true counts');
  await at.call('send_to_press', { book_id: at.bookId, confirmed: true });
  assert.deepEqual(at.sent, [at.bookId]);
});

test('sending returns at once while RT Press is still asking, and says later how it went', async (t) => {
  let answer;
  const at = setting(t, { send: () => new Promise((resolve) => { answer = resolve; }) });
  await chapterIn(at);
  const out = await at.call('send_to_press', { book_id: at.bookId, confirmed: true });
  assert.match(out.outcome, /asking/);
  assert.equal((await at.call('press_status', {})).last_send.state, 'waiting');
  await assert.rejects(at.call('send_to_press', { book_id: at.bookId, confirmed: true }), /still waiting/);
  answer({ sent: false, reason: 'declined', message: 'RT Press didn’t open the book. Nothing was sent.' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await at.call('press_status', {})).last_send.state, 'not sent');
});

test('rename and move are made, listed and put back', async (t) => {
  const at = setting(t);
  const series = (await at.call('add_series', { title: 'A Series' })).id;
  await at.call('rename', { id: at.bookId, title: 'The Lantern Book' });
  await at.call('move', { id: at.bookId, into_id: series });
  assert.equal(at.space.open().getItem(at.bookId).parentId, series);
  const { changes } = await at.call('list_changes', {});
  for (const what of ['moved', 'renamed']) await at.call('undo_change', { change_id: changes.find((change) => change.what === what).id });
  assert.equal(at.space.open().getItem(at.bookId).parentId, at.space.open().id);
  assert.ok(at.titles().includes('Made Up'));
  await assert.rejects(at.call('undo_change', { change_id: changes.find((change) => change.what === 'added-item').id }), /Trash/);
  await assert.rejects(at.call('move', { id: series, into_id: at.bookId }), /can’t go into/);
});

test('words replaced everywhere can each be put back', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at, 'The keeper lit the lamp. The keeper waited.');
  const out = await at.call('replace_all', { find: 'keeper', replace_with: 'warden' });
  assert.equal(out.places, 2);
  assert.match((await at.call('read_chapter', { chapter_id: chapter })).text, /warden waited/);
  const change = (await at.call('list_changes', {})).changes.find((one) => one.what === 'chapter');
  await at.call('undo_change', { change_id: change.id });
  assert.match((await at.call('read_chapter', { chapter_id: chapter })).text, /keeper waited/);
});

test('the catalog is kept: status, details, to-dos, done, comments and ideas', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at);
  await at.call('set_book_status', { book_id: at.bookId, status: 'Revising' });
  await at.call('set_book_details', { book_id: at.bookId, details: { author: 'A Writer' } });
  const todo = await at.call('add_todo', { text: 'Check the ending', book_id: at.bookId });
  await at.call('tick_todo', { todo_id: todo.id, book_id: at.bookId });
  await at.call('mark_chapter_done', { chapter_id: chapter });
  await at.call('add_comment', { chapter_id: chapter, text: 'Bookmark: the lamp' });
  await at.call('jot_idea', { text: 'A light that answers back' });
  const [book] = (await at.call('get_catalog', {})).books;
  assert.equal(book.status, 'revising');
  assert.equal(book.todos[0].done, true);
  assert.equal((await at.call('get_book_details', { book_id: at.bookId })).details.author, 'A Writer');
  assert.equal((await at.call('list_bookmarks', {})).bookmarks.length, 1);
});

test('exports are written to the exports folder and never over an earlier one', async (t) => {
  const at = setting(t);
  await chapterIn(at);
  const first = await at.call('export_book', { id: at.bookId, format: 'md' });
  const second = await at.call('export_book', { id: at.bookId, format: 'md' });
  assert.notEqual(first.file, second.file);
  await at.call('export_universe_bible', {});
  await at.call('export_everything', {});
  assert.equal(fs.readdirSync(path.join(at.dir, 'exports')).length, 4);
  await assert.rejects(at.call('export_book', { id: at.bookId, format: '../x' }), /format is one of/);
});

test('the window is asked to show a chapter and to read it aloud', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at);
  await at.call('show', { id: chapter });
  await at.call('read_aloud', { chapter_id: chapter });
  await at.call('stop_reading_aloud', {});
  assert.deepEqual(at.asked.map((request) => request.do), ['show', 'read', 'stop']);
});

test('Suggest sends and exports but changes nothing, and Read only does neither', async (t) => {
  const at = setting(t);
  await chapterIn(at);
  at.access.setLevel(at.space, 'suggest');
  await at.call('export_book', { id: at.bookId, format: 'md' });
  await at.call('send_to_press', { book_id: at.bookId, confirmed: true });
  for (const [name, params] of [['rename', { id: at.bookId, title: 'No' }], ['add_book', { title: 'No' }], ['replace_all', { find: 'a', replace_with: 'b' }]]) {
    await assert.rejects(at.call(name, params), /Read and write/, name);
  }
  at.access.setLevel(at.space, 'read');
  await assert.rejects(at.call('export_book', { id: at.bookId, format: 'md' }), /only read/);
  await assert.rejects(at.call('send_to_press', { book_id: at.bookId, confirmed: true }), /only read/);
});

test('a project with a password is out of reach of every action', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at);
  const vault = { available: () => false };
  const security = new Security({ workspace: at.space, trusted: new TrustedComputer(path.join(at.dir, 'library'), vault), backups: new Backups(at.space, { values: cleanSettings({}) }) });
  security.makeRecovery();
  await security.setPassword({ password: 'a long enough password' });
  for (const [name, params] of [['send_to_press', { book_id: at.bookId, confirmed: true }], ['export_everything', {}], ['read_aloud', { chapter_id: chapter }], ['get_catalog', {}]]) {
    await assert.rejects(at.call(name, params), /password/, name);
  }
  assert.equal(at.sent.length, 0);
});

test('only projects the writer let Claude into are named or opened', async (t) => {
  const at = setting(t);
  const first = at.space.project.id;
  at.space.createProject('Not Let In');
  assert.deepEqual((await at.call('list_projects', {})).projects.map((project) => project.id), [first]);
  await assert.rejects(at.call('open_project', { project_id: at.space.project.id }), /hasn’t|isn’t/);
  await at.call('open_project', { project_id: first });
  assert.deepEqual(at.asked.at(-1), { do: 'open', id: first });
});
