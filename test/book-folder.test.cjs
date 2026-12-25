'use strict';
// The book folder: closed copies, one file per computer, and an encrypted book.rtbook. Every book, folder, device and password here is
// made up, in temporary folders. No test waits: the quiet time is a timer the test fires itself, and a crash is a file system that fails.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { strFromU8, unzipSync } = require('fflate');
const { BookFolder, MAX_COPY_BYTES, QUIET_MS } = require('../src/main/book-folder');
const { open: openSealed } = require('../src/main/core/book-file/book-file');
const { makeMarker, readMarker } = require('../src/main/core/book-folder/marker');
const { OUTSIDE_WARNING } = require('../src/main/core/book-folder/first-start');
const { readPackageHeader } = require('../src/main/storage/package');
const { Security } = require('../src/main/security');
const { Library } = require('../src/main/storage/library');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { Workspace } = require('../src/main/workspace');
const { WORDS } = require('../src/shared/book-folder-words');
const { HELP_TOPICS } = require('../src/main/help');
const { plainText } = require('../src/shared/text');

const PASSWORD = 'quillon-ferrule-7413-mauve';
const TITLE = 'The Marmalade Lighthouse';
const LINES = ['Zephyrine counted the lamps twice before dawn.', 'Dear Brindle, the tide table is wrong.'];
const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-bookfolder-'));
  tempDirs.push(dir);
  return dir;
}

const text = (value) => ({ type: 'text', text: value });
const para = (...content) => ({ type: 'paragraph', content });
const doc = (...content) => JSON.stringify({ type: 'doc', content });
const nobody = new TrustedComputer(tempDir(), { available: () => false, seal: () => Buffer.alloc(0), open: () => '' });

// A timer the test fires itself, so nothing waits.
function clock() {
  const timers = [];
  return {
    timers,
    set(fn, ms) { const timer = { fn, ms, live: true }; timers.push(timer); return timer; },
    clear(timer) { if (timer) timer.live = false; },
    live() { return timers.filter((timer) => timer.live); },
    fire() { const [timer] = this.live().slice(-1); assert.ok(timer, 'a timer was waiting'); timer.live = false; timer.fn(); },
  };
}

// The file system as the piece sees it, with every path it is given noted and any step able to fail.
function recorder({ fail = () => false, rewrite = {} } = {}) {
  const seen = [];
  const io = new Proxy(fs.promises, {
    get(target, name) {
      const real = target[name];
      if (typeof real !== 'function') return real;
      return async (...args) => {
        seen.push({ name, args: args.filter((arg) => typeof arg === 'string') });
        if (fail(name, args)) throw Object.assign(new Error('the disk failed'), { code: 'EIO' });
        const result = await real.apply(target, args);
        return rewrite[name] ? rewrite[name](result, args) : result;
      };
    },
  });
  return { io, seen };
}

// A made-up book with two chapters, locked with a password, and a book folder service wired as the app wires it.
async function world({ io, syncOptions = { waitMs: 0, sleep: async () => {} }, password = true, maxChapters = 2 } = {}) {
  const root = tempDir();
  const space = new Workspace(new Library(path.join(root, 'library')));
  workspaces.push(space);
  const { outline } = space.createProject(TITLE);
  const bookId = outline.children[0].id;
  const first = outline.children[0].children[0].id;
  space.saveChapter({ id: first, title: 'The Wick Room', body: doc(para(text(LINES[0]))) });
  if (maxChapters > 1) {
    const second = space.addItem({ kind: 'chapter', parentId: bookId, title: 'The Tide Table' }).item.id;
    space.saveChapter({ id: second, title: 'The Tide Table', body: doc(para(text(LINES[1]))) });
  }
  const timers = clock();
  const holder = {};
  const security = new Security({
    workspace: space,
    trusted: nobody,
    onPassword: (id, secret) => holder.bf.remember(id, secret),
    onPasswordChanged: () => holder.bf.forget(),
  });
  const bf = new BookFolder({ workspace: space, verifyPassword: (secret) => security.verifyPassword(secret), timers, quietMs: 5000, io, syncOptions }).attach();
  holder.bf = bf;
  if (password) {
    security.makeRecovery();
    await security.setPassword({ password: PASSWORD });
  }
  return { root, space, bf, security, timers, bookId, first, projectId: space.project.id, parent: tempDir() };
}

const treeOf = (dir, prefix = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (
  entry.isDirectory() ? treeOf(path.join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]
)).sort();
const snapshot = (dir) => Object.fromEntries(treeOf(dir).map((name) => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex')]));
const has = (buffer, word) => ['utf8', 'utf16le', 'latin1'].some((encoding) => buffer.includes(Buffer.from(word, encoding)));
const chapterText = (space, id) => plainText(JSON.parse(space.loadChapter(id).body));

// A made-up book folder that another app or computer made: a marker, and files of other apps.
function otherAppFiles(folder) {
  fs.mkdirSync(path.join(folder, 'press'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'desk'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'audio'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'press', 'layout.json'), '{"made":"up"}');
  fs.writeFileSync(path.join(folder, 'press', 'proof.pdf'), Buffer.from([1, 2, 3, 4, 5]));
  fs.writeFileSync(path.join(folder, 'desk', 'notes.txt'), 'made-up notes');
  fs.writeFileSync(path.join(folder, 'audio', 'chapter-1.wav'), Buffer.from('RIFFmadeup'));
}
const markerFor = (projectId, extra = {}) => makeMarker({ bookId: projectId, title: TITLE, createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z', ...extra }).text;

test('turning on without a project password is refused in plain words, and nothing is made', async () => {
  const w = await world({ password: false });
  assert.equal(w.space.locked, false);
  const before = fs.readdirSync(w.parent);
  await assert.rejects(w.bf.makeNew({ parent: w.parent, password: PASSWORD }), (error) => error.message === WORDS.needPasswordShort);
  await assert.rejects(w.bf.useExisting({ folder: w.parent, password: PASSWORD }), (error) => error.message === WORDS.needPasswordShort);
  assert.deepEqual(fs.readdirSync(w.parent), before);
  assert.equal(w.bf.describe().on, false);
  assert.equal(w.bf.describe().hasPassword, false);
  assert.match(WORDS.needPassword, /casual protection/);
  assert.match(WORDS.needPassword, /encrypted with a key that is the same in every copy of this app/);
  assert.match(WORDS.needPassword, /Set one first/);
  assert.equal(fs.existsSync(w.bf.file) && Object.keys(JSON.parse(fs.readFileSync(w.bf.file, 'utf8')).projects).length, 0);
});

test('with a password it makes the folder: named for the title, marker last, and only story/', async () => {
  const log = recorder();
  const w = await world({ io: log.io });
  await assert.rejects(w.bf.makeNew({ parent: w.parent, password: 'not the password' }), /That password isn’t right/);
  assert.deepEqual(fs.readdirSync(w.parent), [], 'a wrong password makes nothing');
  await assert.rejects(w.bf.makeNew({ parent: w.parent, password: '' }), /That password isn’t right/);

  const status = await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  assert.equal(status.on, true);
  const folder = path.join(w.parent, TITLE);
  assert.equal(status.folder, folder);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['recon-book.json', 'story']);
  assert.deepEqual(treeOf(folder), ['recon-book.json', `story/book-${w.bf.deviceId}.rtstory`, 'story/book.rtbook']);
  const marker = readMarker(fs.readFileSync(path.join(folder, 'recon-book.json')));
  assert.equal(marker.ok, true);
  assert.deepEqual([marker.marker.bookId, marker.marker.title, marker.marker.createdBy, marker.marker.folders.story], [w.projectId, TITLE, 'RT Story Tracker', 'story']);
  assert.deepEqual(Object.keys(marker.marker).sort(), ['bookId', 'createdAt', 'createdBy', 'folders', 'format', 'title']);
  // The marker is written after the folder it names has been made, and nothing is written to the folder after it but this app's own files.
  const made = log.seen.filter((item) => item.name === 'mkdir').map((item) => item.args[0]);
  assert.ok(made.includes(folder) && made.includes(path.join(folder, 'story')));
  assert.equal(made.some((dir) => dir.startsWith(folder) && !['', 'story'].includes(path.relative(folder, dir))), false, 'only story/ is made');
  const markerAt = log.seen.findIndex((item) => item.name === 'rename' && item.args[1] === path.join(folder, 'recon-book.json'));
  const storyAt = log.seen.findIndex((item) => item.name === 'mkdir' && item.args[0] === path.join(folder, 'story'));
  assert.ok(storyAt > -1 && markerAt > storyAt, 'the marker comes after story/');
  // A second book with the same name gets the next free name, and the first is left alone.
  const same = await world();
  const again = await same.bf.makeNew({ parent: w.parent, password: PASSWORD });
  assert.equal(path.basename(again.folder), `${TITLE} 2`);
  assert.deepEqual(treeOf(folder).length, 3);
});

test('picking a book folder that is there: it reads the marker, says what it found, and works', async () => {
  const w = await world();
  const folder = path.join(w.parent, 'My Lighthouse');
  fs.mkdirSync(folder);
  otherAppFiles(folder);
  fs.writeFileSync(path.join(folder, 'recon-book.json'), markerFor(w.projectId));
  const before = snapshot(folder);

  const looked = await w.bf.inspect({ folder });
  assert.equal(looked.kind, 'book');
  assert.match(looked.words, /Found the book “The Marmalade Lighthouse”/);
  assert.match(looked.words, /RT Press/);
  assert.deepEqual(snapshot(folder), before, 'looking changes nothing');

  const status = await w.bf.useExisting({ folder, password: PASSWORD });
  assert.equal(status.on, true);
  assert.equal(status.folder, folder);
  const after = snapshot(folder);
  assert.deepEqual(Object.keys(after).filter((name) => !(name in before)).sort(), [`story/book-${w.bf.deviceId}.rtstory`, 'story/book.rtbook']);
  for (const name of Object.keys(before)) assert.equal(after[name], before[name], `${name} is as it was`);

  // Another book's folder is refused, with its name.
  const other = path.join(w.parent, 'Someone Else');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'recon-book.json'), markerFor('another-books-id', { title: 'The Brass Orchard' }));
  assert.equal((await w.bf.inspect({ folder: other })).words, WORDS.otherBook('The Brass Orchard'));
  await assert.rejects(w.bf.useExisting({ folder: other, password: PASSWORD }), /another book \(“The Brass Orchard”\)/);
  assert.deepEqual(treeOf(other), ['recon-book.json']);
});

test('a marker from a newer app is refused with the exact words, and nothing is written', async () => {
  const w = await world();
  const folder = path.join(w.parent, 'Newer');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'recon-book.json'), JSON.stringify({ format: 2, bookId: w.projectId, title: TITLE, createdBy: 'A newer app', createdAt: '2026-12-12T10:00:00.000Z', folders: {} }));
  const before = snapshot(folder);
  const looked = await w.bf.inspect({ folder });
  assert.deepEqual([looked.kind, looked.words], ['refused', 'Update this app to open this book folder']);
  await assert.rejects(w.bf.useExisting({ folder, password: PASSWORD }), (error) => error.message === 'Update this app to open this book folder');
  assert.deepEqual(snapshot(folder), before);
  assert.equal(w.bf.describe().on, false);
});

test('a folder with no marker is made into a book folder only with a clear yes, and what is in it is left alone', async () => {
  const w = await world();
  const folder = path.join(w.parent, 'Loose Things');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'old draft.docx'), 'made-up bytes');
  fs.writeFileSync(path.join(folder, 'cover.png'), 'made-up picture');
  const before = snapshot(folder);
  const looked = await w.bf.inspect({ folder });
  assert.deepEqual([looked.kind, looked.words], ['no_marker', WORDS.noMarker]);
  assert.match(WORDS.noMarker, /Nothing in it is moved, changed or deleted/);
  await assert.rejects(w.bf.useExisting({ folder, password: PASSWORD }), (error) => error.message === WORDS.noMarker);
  await assert.rejects(w.bf.useExisting({ folder, makeHere: 'yes', password: PASSWORD }), (error) => error.message === WORDS.noMarker, 'only a true yes counts');
  assert.deepEqual(snapshot(folder), before);

  const status = await w.bf.useExisting({ folder, makeHere: true, password: PASSWORD });
  assert.equal(status.on, true);
  const after = snapshot(folder);
  assert.equal(after['old draft.docx'], before['old draft.docx']);
  assert.equal(after['cover.png'], before['cover.png']);
  assert.deepEqual(Object.keys(after).filter((name) => !(name in before)).sort(), ['recon-book.json', `story/book-${w.bf.deviceId}.rtstory`, 'story/book.rtbook']);
  assert.equal(readMarker(fs.readFileSync(path.join(folder, 'recon-book.json'))).marker.bookId, w.projectId);
});

test('the book itself never goes into the book folder: the app’s own storage is refused, above and below', async () => {
  const w = await world();
  await assert.rejects(w.bf.makeNew({ parent: w.space.library.root, password: PASSWORD }), (error) => error.message === WORDS.insideStorage);
  await assert.rejects(w.bf.makeNew({ parent: path.join(w.space.library.root, 'projects'), password: PASSWORD }), (error) => error.message === WORDS.insideStorage);
  assert.equal((await w.bf.inspect({ folder: w.root })).words, WORDS.holdsStorage, 'a folder that holds the app’s storage');
  assert.equal((await w.bf.inspect({ folder: w.space.library.root })).words, WORDS.insideStorage);
  await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const everything = treeOf(w.parent);
  assert.equal(everything.some((name) => /project\.db|keys\.json|device\.json|\.db$/.test(name)), false, 'no database, key file or device file in the folder');
  assert.equal(everything.some((name) => name.endsWith('.rtstory') && name.includes('/story/')), true);
});

test('a copy is saved after the writing has been quiet, once however much was typed, and named for this computer', async () => {
  const w = await world();
  assert.equal(QUIET_MS, 120000);
  assert.equal(w.bf.quietMs, 5000, 'the quiet time is a parameter');
  await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const copy = path.join(w.parent, TITLE, 'story', `book-${w.bf.deviceId}.rtstory`);
  assert.match(w.bf.deviceId, /^[A-Za-z0-9-]+$/);
  const first = fs.readFileSync(copy);
  assert.equal(w.timers.live().length, 0, 'nothing is waiting until something changes');

  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('A changed first line.'))) });
  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('A changed first line, and more.'))) });
  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('A changed first line, and more and more.'))) });
  assert.equal(w.timers.live().length, 1, 'typing keeps pushing the one copy back');
  assert.equal(w.timers.live()[0].ms, 5000);
  assert.ok(w.timers.timers.length >= 3);
  assert.equal(Buffer.compare(fs.readFileSync(copy), first), 0, 'nothing is written while the writing is changing');

  w.timers.fire();
  await w.bf.settle();
  const second = fs.readFileSync(copy);
  assert.notEqual(Buffer.compare(second, first), 0);
  assert.equal(readPackageHeader(copy).projectId, w.projectId, 'a whole project file');
  assert.deepEqual(fs.readdirSync(path.join(w.parent, TITLE, 'story')).sort(), [`book-${w.bf.deviceId}.rtstory`, 'book.rtbook']);
  assert.deepEqual(fs.readdirSync(w.space.library.root).filter((name) => name.startsWith('.book-folder-')), [], 'the copy staged in the app’s storage is gone');
  // Nothing changed since, so a quiet time with nothing new writes nothing.
  w.bf.noteChange();
  w.timers.fire();
  await w.bf.settle();
  assert.equal(Buffer.compare(fs.readFileSync(copy), second), 0);
});

test('a copy is saved when the book closes, and again on demand, and each is the whole book', async () => {
  const w = await world();
  await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const copy = path.join(w.parent, TITLE, 'story', `book-${w.bf.deviceId}.rtstory`);
  const key = Buffer.from(w.space.key);

  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('Written just before closing.'))) });
  w.space.closeProject();
  assert.equal(w.bf.pending(), true, 'the last copy is on its way');
  await w.bf.settle();
  assert.equal(w.bf.pending(), false);
  assert.equal(w.timers.live().length, 0, 'closing cancels the wait');
  // The copy opens as a project of its own and has the words in it.
  const there = new Library(path.join(tempDir(), 'library'));
  there.importProject(copy, { projectKey: key });
  const opened = there.openProject(w.projectId, key);
  assert.equal(plainText(JSON.parse(opened.getItem(w.first).body)), 'Written just before closing.');
  opened.close();

  // On demand: it writes even when nothing has changed, and says so.
  w.space.openProject(w.projectId, key);
  const before = fs.statSync(copy).mtimeMs;
  const done = await w.bf.copyNow({ reason: 'asked' });
  assert.deepEqual([done.ok, done.copy], [true, true]);
  assert.ok(fs.statSync(copy).mtimeMs >= before);
  assert.equal(w.bf.describe().lastCopy !== null, true);
  key.fill(0);
});

test('a copy is whole or not at all: a crash leaves the old file, and no temporary file, and it is tried again', async () => {
  let crash = false;
  const log = recorder({ fail: (name) => crash && name === 'rename' });
  const w = await world({ io: log.io });
  await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const story = path.join(w.parent, TITLE, 'story');
  const copy = path.join(story, `book-${w.bf.deviceId}.rtstory`);
  const kept = fs.readFileSync(copy);
  const keptBook = fs.readFileSync(path.join(story, 'book.rtbook'));

  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('Never reaches the folder.'))) });
  crash = true;
  const failed = await w.bf.copyNow({ reason: 'asked' });
  assert.equal(failed.ok, false);
  assert.match(failed.problem, /disk failed|couldn’t|could not|failed/i);
  assert.equal(Buffer.compare(fs.readFileSync(copy), kept), 0, 'the old copy is whole and untouched');
  assert.equal(Buffer.compare(fs.readFileSync(path.join(story, 'book.rtbook')), keptBook), 0);
  assert.deepEqual(fs.readdirSync(story).sort(), [`book-${w.bf.deviceId}.rtstory`, 'book.rtbook'], 'no temporary file is left');
  assert.deepEqual(fs.readdirSync(w.space.library.root).filter((name) => name.startsWith('.book-folder-')), []);
  assert.equal(w.bf.describe().problem, failed.problem, 'the window can say so');

  crash = false;
  const again = await w.bf.copyNow({ reason: 'asked' });
  assert.equal(again.ok, true);
  assert.notEqual(Buffer.compare(fs.readFileSync(copy), kept), 0);
  assert.equal(w.bf.describe().problem, '');
});

test('it only ever writes inside story/, and never touches another app’s folder', async () => {
  const log = recorder();
  const w = await world({ io: log.io });
  const folder = path.join(w.parent, 'Shared Book');
  fs.mkdirSync(folder);
  otherAppFiles(folder);
  fs.writeFileSync(path.join(folder, 'recon-book.json'), markerFor(w.projectId));
  const others = ['press/layout.json', 'press/proof.pdf', 'desk/notes.txt', 'audio/chapter-1.wav'];
  const stamps = Object.fromEntries(others.map((name) => [name, fs.statSync(path.join(folder, name)).mtimeMs]));
  const before = snapshot(folder);

  await w.bf.useExisting({ folder, password: PASSWORD });
  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('More words.'))) });
  w.timers.fire();
  await w.bf.settle();
  w.space.closeProject();
  await w.bf.settle();

  const after = snapshot(folder);
  for (const name of [...others, 'recon-book.json']) {
    assert.equal(after[name], before[name], `${name} is byte for byte the same`);
    if (stamps[name]) assert.equal(fs.statSync(path.join(folder, name)).mtimeMs, stamps[name], `${name} wasn’t touched`);
  }
  assert.deepEqual(Object.keys(after).filter((name) => !(name in before)).sort(), [`story/book-${w.bf.deviceId}.rtstory`, 'story/book.rtbook']);
  // Every path any write, rename, remove or make was given, inside the folder, is under story/.
  const writes = log.seen.filter((item) => ['writeFile', 'open', 'rename', 'mkdir', 'rm', 'unlink', 'rmdir', 'copyFile', 'truncate'].includes(item.name));
  assert.ok(writes.length > 3);
  for (const { name, args } of writes) {
    for (const arg of args.filter((a) => a.startsWith(folder))) {
      const relative = path.relative(folder, arg);
      assert.ok(relative === '' || relative === 'story' || relative.startsWith(`story${path.sep}`), `${name} ${relative}`);
    }
  }
});

test('the password is in no file, setting, line printed or error', async () => {
  const w = await world();
  const lines = [];
  const out = process.stdout.write;
  const err = process.stderr.write;
  process.stdout.write = function write(chunk, ...rest) { lines.push(String(chunk)); return out.call(this, chunk, ...rest); };
  process.stderr.write = function write(chunk, ...rest) { lines.push(String(chunk)); return err.call(this, chunk, ...rest); };
  const messages = [];
  try {
    await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
    for (const attempt of [
      () => w.bf.makeNew({ parent: w.parent, password: `${PASSWORD}x` }),
      () => w.bf.useExisting({ folder: path.join(w.parent, 'not there'), password: PASSWORD }),
      () => w.bf.copyNow({ reason: 'asked' }),
    ]) {
      try { await attempt(); } catch (error) { messages.push(error.message, String(error.stack || '')); }
    }
    w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('Something new.'))) });
    w.timers.fire();
    await w.bf.settle();
    messages.push(JSON.stringify(w.bf.describe()), w.bf.problem);
    w.bf.turnOff();
    w.space.closeProject();
    await w.bf.settle();
  } finally {
    process.stdout.write = out;
    process.stderr.write = err;
  }
  for (const line of [...lines, ...messages]) assert.equal(line.includes(PASSWORD), false);
  const everyFile = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : everyFile.push(path.join(dir, entry.name))));
  walk(w.root);
  walk(w.parent);
  assert.ok(everyFile.length > 5);
  for (const file of everyFile) {
    assert.equal(has(fs.readFileSync(file), PASSWORD), false, `not in ${path.relative(w.root, file)}`);
    assert.equal(file.includes(PASSWORD), false);
  }
  const state = JSON.parse(fs.readFileSync(w.bf.file, 'utf8'));
  assert.deepEqual(Object.keys(state).sort(), ['deviceId', 'projects']);
  assert.equal(w.bf.secret, null, 'and not in memory after the book closed');
});

test('book.rtbook is sealed: it opens only with the password, shows nothing in the clear, and the plain file is never written', async () => {
  const w = await world();
  await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const folder = path.join(w.parent, TITLE);
  const book = fs.readFileSync(path.join(folder, 'story', 'book.rtbook'));
  assert.equal(book.subarray(0, 4).toString('latin1'), 'RTBK');
  for (const word of [TITLE, 'Marmalade', 'Zephyrine', LINES[1], 'book.json', 'PK\u0003\u0004']) assert.equal(has(book, word), false, word);
  const zip = await openSealed(PASSWORD, book);
  const json = JSON.parse(strFromU8(unzipSync(new Uint8Array(zip))['book.json']));
  assert.equal(json.title, TITLE);
  assert.equal(json.sections.length, 2);
  await assert.rejects(openSealed('another-made-up-password', book), (error) => error.code === 'wrong_password_or_changed');
  await assert.rejects(openSealed('', book), (error) => error.code === 'empty_password');
  // Nothing readable is in the folder: every file is the marker (text), a closed project, or the sealed book.
  for (const name of treeOf(folder)) {
    const bytes = fs.readFileSync(path.join(folder, name));
    if (name === 'recon-book.json') continue;
    assert.equal(bytes.subarray(0, 2).toString('latin1') === 'PK', false, `${name} is not a plain .rtbook zip`);
    assert.equal(has(bytes, LINES[0]), false, `${name} has none of the words in the clear`);
    assert.ok(bytes.subarray(0, 4).toString('latin1') === 'RTBK' || bytes.subarray(0, 7).toString('latin1') === 'RTSTORY', name);
  }
  assert.deepEqual(treeOf(folder).filter((name) => name.endsWith('.rtbook')), ['story/book.rtbook']);
});

test('without the password in memory book.rtbook isn’t written, and it says when it will be', async () => {
  const w = await world();
  await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const bookFile = path.join(w.parent, TITLE, 'story', 'book.rtbook');
  const key = Buffer.from(w.space.key);
  const earlier = fs.readFileSync(bookFile);
  w.space.closeProject();
  await w.bf.settle();
  assert.equal(w.bf.secret, null, 'the password went when the book closed');

  // Opened again without the password (the key came from somewhere else): the book is copied, book.rtbook waits.
  w.space.openProject(w.projectId, key);
  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('Changed in a session with no password.'))) });
  const status = w.bf.describe();
  assert.equal(status.bookFile.state, 'waiting');
  assert.equal(status.passwordInMemory, false);
  assert.match(WORDS.bookFileWaiting, /the next time you turn the book folder on, or open this book with its password/);
  const done = await w.bf.copyNow({ reason: 'asked' });
  assert.deepEqual([done.ok, done.copy, done.bookFile], [true, true, false]);
  assert.equal(Buffer.compare(fs.readFileSync(bookFile), earlier), 0, 'the old sealed file is left as it was');

  // Opened with the password (as the lock screen does), it is remembered for this session and book.rtbook is brought up to date.
  w.space.closeProject();
  await w.bf.settle();
  await w.security.unlock({ id: w.projectId, how: 'password', secret: PASSWORD });
  assert.equal(w.bf.describe().passwordInMemory, true);
  const again = await w.bf.copyNow({ reason: 'asked' });
  assert.equal(again.bookFile, true);
  const zip = await openSealed(PASSWORD, fs.readFileSync(bookFile));
  assert.match(strFromU8(unzipSync(new Uint8Array(zip))['book.json']), /Changed in a session with no password/);
  // A changed password makes the remembered one useless, so it is let go.
  w.bf.forget();
  assert.equal(w.bf.describe().passwordInMemory, false);
  key.fill(0);
});

test('only a real password turns it on: a recovery key and a wrong guess are refused', async () => {
  const w = await world();
  const recovery = 'a-made-up-recovery-key-that-is-not-the-password';
  await assert.rejects(w.bf.makeNew({ parent: w.parent, password: recovery }), /That password isn’t right/);
  await assert.rejects(w.bf.makeNew({ parent: w.parent, password: PASSWORD.toUpperCase() }), /That password isn’t right/);
  assert.deepEqual(fs.readdirSync(w.parent), []);
});

test('another computer’s copy that is still changing or still syncing is not read, and is called still syncing', async () => {
  const log = recorder();
  const w = await world({ io: log.io });
  const status = await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const story = path.join(status.folder, 'story');
  const theirs = path.join(story, 'book-other-pc.rtstory');
  fs.copyFileSync(path.join(story, `book-${w.bf.deviceId}.rtstory`), theirs);
  const soon = new Date(Date.now() + 3600 * 1000);
  fs.utimesSync(theirs, soon, soon);
  // A conflict copy, a temp file and a file of another kind are no computer’s file.
  fs.writeFileSync(path.join(story, 'book-other-pc (1).rtstory'), 'x');
  fs.writeFileSync(path.join(story, 'book-third.rtstory.tmp'), 'x');
  fs.writeFileSync(path.join(story, 'book-third (Bob’s conflicted copy).rtstory'), 'x');

  // Ready: it is listed and asked about.
  const [ready, ...rest] = await w.bf.others();
  assert.deepEqual([rest.length, ready.deviceId, ready.state, ready.newer, ready.ask], [0, 'other-pc', 'ready', true, true]);

  // Changing while it is looked at: not read.
  const reads = log.seen.length;
  const slow = new BookFolder({ workspace: w.space, verifyPassword: async () => true, timers: w.timers, io: log.io, syncOptions: { waitMs: 0, sleep: async () => fs.appendFileSync(theirs, 'more bytes arriving') } });
  const [changing] = await slow.others();
  assert.deepEqual([changing.state, changing.ask], ['syncing', false]);
  assert.match(changing.words, /still syncing/);
  assert.equal(log.seen.slice(reads).some((item) => item.name === 'readFile' && item.args.includes(theirs)), false, 'its bytes were never read');
  assert.equal(Object.hasOwn(changing, 'file'), false);

  // An online-only placeholder (a size, and no blocks on disk) is the same. Windows reports 0 blocks for every file, so the block sign is not used there; this case models a Linux or Mac disk.
  const placeholder = recorder({ rewrite: { stat: (stat, [file]) => Object.create(stat, { blocks: { value: file === theirs ? 0 : 8 } }) } });
  const lazy = new BookFolder({ workspace: w.space, verifyPassword: async () => true, timers: w.timers, io: placeholder.io, syncOptions: { waitMs: 0, sleep: async () => {}, platform: 'linux' } });
  const [held] = await lazy.others();
  assert.deepEqual([held.state, held.ask], ['syncing', false]);
  assert.match(held.words, /^book-other-pc\.rtstory is still syncing\. Try again when it has finished\.$/);
  assert.equal(placeholder.seen.some((item) => item.name === 'readFile' && item.args.includes(theirs)), false);
});

// A world with another computer’s newer copy of the book in the folder: the book as it was, saved there, and then changed here.
async function withTheirCopy() {
  const w = await world();
  const status = await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const story = path.join(status.folder, 'story');
  const theirs = path.join(story, 'book-other-pc.rtstory');
  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('Their words, written on the other computer.'))) });
  w.space.packProject(w.projectId, theirs);
  const soon = new Date(Date.now() + 3600 * 1000);
  fs.utimesSync(theirs, soon, soon);
  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('My words, written here.'))) });
  // The change above is later than the copy was made, so theirs is made to look newer by its time in the folder.
  return { ...w, folder: status.folder, story, theirs, soon };
}

test('nothing merges silently: keep mine and keep both leave everything as it is, and the question stops', async () => {
  const w = await withTheirCopy();
  const before = snapshot(w.folder);
  const [offer] = await w.bf.others();
  assert.equal(offer.ask, true);
  assert.equal(offer.words, 'Another computer (other-pc) saved its own copy of this. Use theirs, keep mine, or keep both?');
  assert.deepEqual(Object.values(w.bf.describe().labels), ['Use theirs', 'Keep mine', 'Keep both']);
  w.bf.dismiss(offer);
  assert.equal((await w.bf.others())[0].ask, false, 'not asked again about the same copy');
  assert.equal(chapterText(w.space, w.first), 'My words, written here.');
  assert.deepEqual(snapshot(w.folder), before, 'theirs and the folder are as they were');
  // A newer copy from that computer is asked about again.
  const later = new Date(Date.now() + 2 * 3600 * 1000);
  fs.utimesSync(w.theirs, later, later);
  assert.equal((await w.bf.others())[0].ask, true);
  assert.equal(JSON.parse(fs.readFileSync(w.bf.file, 'utf8')).projects[w.projectId].dismissed['other-pc'] > 0, true);
});

test('use theirs replaces the open book only after a yes that names it, and the old one goes to the Trash', async () => {
  const w = await withTheirCopy();
  const asked = [];
  // No: nothing is replaced.
  assert.equal(await w.bf.useTheirs({ deviceId: 'other-pc', confirm: async (what) => { asked.push(what); return false; } }), null);
  assert.deepEqual([asked.length, asked[0].title, asked[0].deviceId], [1, TITLE, 'other-pc']);
  assert.equal(chapterText(w.space, w.first), 'My words, written here.');
  assert.equal(w.space.library.trashedProjects().length, 0);
  // Anything but a plain yes is a no.
  assert.equal(await w.bf.useTheirs({ deviceId: 'other-pc', confirm: async () => 'yes' }), null);
  assert.equal(chapterText(w.space, w.first), 'My words, written here.');
  // The words that name what is replaced.
  assert.equal(WORDS.useTheirsTitle(TITLE), `Replace “${TITLE}” on this computer with their copy?`);
  assert.match(WORDS.useTheirsDetail, /goes to the Trash for 30 days/);

  const opened = await w.bf.useTheirs({ deviceId: 'other-pc', confirm: async () => true });
  assert.equal(opened.id, w.projectId);
  assert.equal(chapterText(w.space, w.first), 'Their words, written on the other computer.');
  const trashed = w.space.library.trashedProjects();
  assert.deepEqual(trashed.map((item) => item.title), ['Locked project'], 'what was replaced can be got back (a locked book’s title stays inside it)');
  assert.equal(trashed[0].daysLeft, 30);
  // Still open, still locked, still in the book folder; this computer’s own file was written from before the replacing.
  assert.equal(w.space.locked, true);
  assert.equal(w.bf.describe().on, true);
  await w.bf.settle();
  const mine = path.join(w.story, `book-${w.bf.deviceId}.rtstory`);
  const there = new Library(path.join(tempDir(), 'library'));
  const key = Buffer.from(w.space.key);
  there.importProject(mine, { projectKey: key });
  assert.equal(plainText(JSON.parse(there.openProject(w.projectId, key).getItem(w.first).body)), 'My words, written here.', 'my copy was kept');
  assert.equal(fs.existsSync(w.theirs), true, 'and theirs is still there');
  key.fill(0);
});

test('a copy this computer can’t open leaves the book as it was and says why', async () => {
  const w = await withTheirCopy();
  fs.writeFileSync(w.theirs, Buffer.concat([fs.readFileSync(w.theirs).subarray(0, 200), Buffer.from('cut short')]));
  const soon = new Date(Date.now() + 3600 * 1000);
  fs.utimesSync(w.theirs, soon, soon);
  await assert.rejects(w.bf.useTheirs({ deviceId: 'other-pc', confirm: async () => true }), /damaged|cut short/);
  assert.equal(w.space.project?.id, w.projectId, 'the book is open again');
  assert.equal(chapterText(w.space, w.first), 'My words, written here.');
  assert.equal(w.space.library.trashedProjects().length, 0);
});

test('turning off stops the copies and leaves the folder exactly as it was, and says so', async () => {
  const w = await world();
  const status = await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  otherAppFiles(status.folder);
  const before = snapshot(status.folder);
  const done = w.bf.turnOff();
  assert.equal(done.words, WORDS.off);
  assert.match(done.words, /nothing in the folder was deleted or changed/);
  assert.equal(done.warning, "If you keep it outside this folder, these apps won't be able to track it.");
  assert.equal(done.warning, OUTSIDE_WARNING);
  assert.deepEqual(snapshot(status.folder), before);
  assert.equal(w.bf.describe().on, false);
  assert.equal(w.bf.secret, null);
  const timers = w.timers.timers.length;
  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('After turning off.'))) });
  assert.equal(w.timers.timers.length, timers, 'no copy is waited for');
  w.space.closeProject();
  await w.bf.settle();
  assert.deepEqual(snapshot(status.folder), before, 'closing writes nothing either');
  await assert.rejects(w.bf.copyNow({ reason: 'asked' }), /not on/);
  assert.deepEqual(JSON.parse(fs.readFileSync(w.bf.file, 'utf8')).projects, {});
});

test('a book that loses its password is taken out of the book folder, and nothing is deleted', async () => {
  const w = await world();
  const status = await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  const before = snapshot(status.folder);
  w.security.givePass();
  await w.security.removeLock();
  assert.equal(w.space.locked, false);
  assert.equal(w.bf.describe().on, false);
  w.space.saveChapter({ id: w.first, title: 'The Wick Room', body: doc(para(text('Without a password.'))) });
  assert.equal(w.timers.live().length, 0);
  assert.deepEqual(snapshot(status.folder), before);
  assert.equal(w.bf.notice, '');
  assert.deepEqual(JSON.parse(fs.readFileSync(w.bf.file, 'utf8')).projects, {});
  assert.match(WORDS.passwordGone, /no longer has a password/);
});

test('saving a copy of the project outside the book folder is warned about, in the owner’s words', async () => {
  const w = await world();
  const status = await w.bf.makeNew({ parent: w.parent, password: PASSWORD });
  assert.equal(w.bf.outside(path.join(tempDir(), 'My Copy.rtstory')), OUTSIDE_WARNING);
  assert.equal(w.bf.outside(path.join(status.folder, 'story', 'My Copy.rtstory')), null);
  assert.equal(w.bf.outside(path.join(status.folder, 'My Copy.rtstory')), null);
  w.bf.turnOff();
  assert.equal(w.bf.outside(path.join(tempDir(), 'My Copy.rtstory')), null, 'with no book folder there is nothing to warn about');
  const ipc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'ipc.js'), 'utf8');
  assert.match(ipc, /bookFolder\?\.outside\(filePath\)/);
  assert.match(ipc, /message: outside/);
});

test('it never builds, exports or uploads because a file changed, and never watches the folder', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'book-folder.js'), 'utf8');
  const ipc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'book-folder-ipc.js'), 'utf8');
  for (const text of [source, ipc].map((code) => code.replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, ''))) {
    assert.equal(/fs\.watch|watchFile|chokidar|net\.fetch|https?\.request|require\('node:https?'\)|exportFile|exportRtbook|rtbookFile|publish|upload|shell\./.test(text), false);
  }
  // The one thing it makes from the book is the sealed book.rtbook, from the writer’s own function, never the plain file.
  assert.match(source, /toRtbook/);
  assert.equal(/writeFileSync\(.*rtbook/i.test(source), false);
});

test('the menu, the window, the channels and the help page say it, in the same words', () => {
  const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', 'src', ...parts), 'utf8');
  assert.match(read('main', 'menu.js'), /label: 'Book Folder…'[^\n]*send\('book-folder'\)/);
  assert.match(read('renderer', 'app.js'), /command === 'book-folder'\) room\?\.showBookFolder\(\)/);
  const dialog = read('renderer', 'book-folder-dialog.js');
  for (const id of ['book-folder', 'book-folder-password', 'book-folder-new', 'book-folder-existing', 'book-folder-use', 'book-folder-copy', 'book-folder-off', 'book-folder-set-password', 'use-theirs', 'keep-mine', 'keep-both']) assert.ok(dialog.includes(id), id);
  for (const key of ['needPassword', 'setPassword', 'makeNew', 'useExisting', 'copyNow', 'turnOff', 'passwordNote', 'makeIt', 'useThis']) assert.ok(dialog.includes(`WORDS.${key}`), key);
  assert.match(dialog, /type: 'password'/);
  assert.equal(/localStorage|sessionStorage|console\./.test(dialog), false);
  assert.match(read('main', 'book-folder-ipc.js'), /bookFolder:makeNew/);
  assert.match(read('main', 'preload.js'), /bookFolderChoose: \(input\) => call\('bookFolder:choose', input\)/);
  assert.match(read('main', 'ipc.js'), /registerBookFolder\(\{ handle, bookFolder, workspace, window, dialog \}\)/);
  const help = HELP_TOPICS.find((topic) => topic.body.some((paragraph) => paragraph.includes('casual protection')));
  const page = help.body.join(' ');
  for (const part of [/File, then This Project, then Book Folder/, /needs a password/, /casual protection/, /story folder/, /Use theirs, Keep mine or Keep both/, /If you keep it outside this folder, these apps won't be able to track it/, /never changes another app's folder/, /Turning it off/]) assert.match(page, part);
  assert.equal(/\b(sync|merge|sha|hash|atomic|rename)\b/i.test(page.replace(/syncing|synced/gi, '')), false, 'no jargon');
});
