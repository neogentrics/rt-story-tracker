// The Tutorial's main side (docs/design/tutorial.md): when it's offered, where it has got to, and the practice book.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { Backups } = require('../src/main/backups');
const { PRACTICE_TITLE } = require('../src/main/sample');
const { cleanSettings } = require('../src/shared/themes');
const { addSlot, listSlots, openWithAppSlot, removeSlot } = require('../src/main/storage/keys');
const { Library } = require('../src/main/storage/library');
const { Tutorial } = require('../src/main/tutorial');
const { Workspace } = require('../src/main/workspace');

const made = [];
const spaces = [];
// Closed before they're removed, because Windows won't delete a database that's still open.
test.after(() => {
  for (const space of spaces) space.closeProject();
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function setUp({ version = '3.13.0', mayOffer } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-tour-'));
  made.push(dir);
  const library = new Library(path.join(dir, 'library'));
  const space = new Workspace(library);
  spaces.push(space);
  const file = path.join(dir, 'tutorial.json');
  const tutorial = (changes = {}) => new Tutorial({ file, version, workspace: () => space, mayOffer, ...changes });
  return { dir, file, library, space, tutorial };
}

const filesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  return entry.isDirectory() ? filesUnder(full) : [full];
});
const everything = (dir) => filesUnder(dir).sort().map((file) => [file, fs.readFileSync(file).toString('base64')]);

test('the tour is offered once on a new install and once after each update', () => {
  const { tutorial } = setUp();
  const first = tutorial();
  assert.deepEqual(first.status(), { state: 'new', step: 0, practice: null, offer: true });
  first.offered();
  assert.equal(first.status().offer, false);
  assert.equal(tutorial().status().offer, false, 'not again the next time this version starts');
  assert.equal(tutorial({ version: '3.14.0' }).status().offer, true, 'once more after an update');
});

test('a tour that has been finished, or turned down for good, isn’t offered again', () => {
  for (const state of ['done', 'never']) {
    const { tutorial } = setUp();
    tutorial().set({ state });
    assert.equal(tutorial({ version: '9.0.0' }).status().offer, false, state);
  }
});

test('where nobody is there to be asked, nothing is offered', () => {
  const { tutorial } = setUp({ mayOffer: false });
  assert.equal(tutorial().status().offer, false);
});

test('a damaged file, or one with nonsense in it, is a new start, and nonsense isn’t saved', () => {
  const { file, tutorial } = setUp();
  fs.writeFileSync(file, '{ not json');
  assert.equal(tutorial().status().state, 'new');
  fs.writeFileSync(file, JSON.stringify({ state: 'sideways', step: -4, practice: '../../etc' }));
  assert.deepEqual(tutorial().status(), { state: 'new', step: 0, practice: null, offer: true });
  const one = tutorial();
  for (const wrong of [{ state: 'sideways' }, { state: 'todo', step: 1.5 }, { state: 'todo', step: 1000 }, {}]) {
    assert.throws(() => one.set(wrong), /isn’t somewhere/);
  }
  assert.equal(fs.readFileSync(file, 'utf8').includes('sideways'), true, 'a refused change writes nothing');
});

test('the practice book is a project of its own, made once and picked up again, and the writer’s own aren’t touched', () => {
  const { library, space, tutorial } = setUp();
  const mine = space.createProject('My own book');
  space.closeProject();
  const before = everything(library.projectDir(mine.id));

  const tour = tutorial();
  const { opened, fresh } = tour.open();
  assert.equal(fresh, true);
  assert.equal(opened.title, PRACTICE_TITLE);
  assert.equal(library.isPractice(opened.id), true);
  assert.equal(library.isSample(opened.id), false);
  tour.set({ state: 'todo', step: 4 });
  space.closeProject();

  const again = tutorial().open();
  assert.equal(again.fresh, false);
  assert.equal(again.opened.id, opened.id);
  assert.deepEqual(tutorial().status(), { state: 'todo', step: 4, practice: opened.id, offer: true });
  assert.deepEqual(everything(library.projectDir(mine.id)), before, 'byte for byte as it was');
});

test('removing the practice book takes only a practice book', () => {
  const { library, space, tutorial } = setUp();
  const mine = space.createProject('My own book');
  const tour = tutorial();
  const { opened } = tour.open();
  tour.remove(mine.id);
  assert.equal(fs.existsSync(library.projectDir(mine.id)), true, 'naming another project removes nothing');
  assert.throws(() => library.removePractice(mine.id), /Only the practice book/);
  assert.equal(tour.status().practice, opened.id);

  tour.remove();
  assert.equal(fs.existsSync(library.projectDir(opened.id)), false);
  assert.deepEqual(tour.status(), { state: 'new', step: 0, practice: null, offer: true });
  tour.remove();
  assert.equal(tour.open().fresh, true, 'the next tour has a new one');
});

test('a practice book that has been given a password is left alone, and the tour makes another', () => {
  const { library, space, tutorial } = setUp();
  const tour = tutorial();
  const { opened } = tour.open();
  space.closeProject();
  const dir = library.projectDir(opened.id);
  addSlot(dir, openWithAppSlot(dir), 'password', Buffer.alloc(32, 7));
  removeSlot(dir, listSlots(dir).find((slot) => slot.type === 'app').id);
  assert.deepEqual(library.listProjects().map((project) => [project.state, project.practice]), [['locked', true]]);

  const next = tour.open();
  assert.equal(next.fresh, true);
  assert.notEqual(next.opened.id, opened.id);
  assert.equal(fs.existsSync(dir), true);
});

test('the practice book is left out of backups', () => {
  const { dir, space, tutorial } = setUp();
  const folder = path.join(dir, 'backups');
  fs.mkdirSync(folder);
  const mine = space.createProject('My own book');
  const { opened } = tutorial().open();
  const backups = new Backups(space, { values: { ...cleanSettings({}), backupFolder: folder } });
  assert.equal(backups.runNow().saved, 1);
  const names = fs.readdirSync(folder);
  assert.equal(names.some((name) => name.endsWith(mine.id.slice(0, 8))), true);
  assert.equal(names.some((name) => name.endsWith(opened.id.slice(0, 8))), false);
});
