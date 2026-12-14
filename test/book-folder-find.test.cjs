'use strict';
// A book folder that has moved or been renamed is found again by the book id in its marker, not by its old path. Every book, folder and
// password here is made up, in temporary folders. No test waits: the search is given a clock and limits of its own, and the still-syncing
// guard a pause that does nothing.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { BookFolder } = require('../src/main/book-folder');
const { findByBookId } = require('../src/main/book-folder-search');
const { makeMarker } = require('../src/main/core/book-folder/marker');
const { Security } = require('../src/main/security');
const { Library } = require('../src/main/storage/library');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { Workspace } = require('../src/main/workspace');
const { WORDS } = require('../src/shared/book-folder-words');
const { HELP_TOPICS } = require('../src/shared/help-pages');

const PASSWORD = 'quillon-ferrule-7413-mauve';
const TITLE = 'The Marmalade Lighthouse';
const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-bookfind-'));
  tempDirs.push(dir);
  return dir;
}

const text = (value) => ({ type: 'text', text: value });
const doc = (...content) => JSON.stringify({ type: 'doc', content });
const para = (...content) => ({ type: 'paragraph', content });
const nobody = new TrustedComputer(tempDir(), { available: () => false, seal: () => Buffer.alloc(0), open: () => '' });
const quiet = { waitMs: 0, sleep: async () => {} };

function clock() {
  const timers = [];
  return {
    timers,
    set(fn, ms) { const timer = { fn, ms, live: true }; timers.push(timer); return timer; },
    clear(timer) { if (timer) timer.live = false; },
    live() { return timers.filter((timer) => timer.live); },
  };
}

// Every call the file system gets, with any step able to be watched.
function recorder() {
  const seen = [];
  const io = new Proxy(fs.promises, {
    get(target, name) {
      const real = target[name];
      if (typeof real !== 'function') return real;
      return async (...args) => {
        seen.push({ name, args: args.filter((arg) => typeof arg === 'string') });
        return real.apply(target, args);
      };
    },
  });
  return { io, seen };
}

// A made-up book with a password and its book folder turned on in `<root>/shelf/Books/<title>`, with a home folder of its own.
async function world({ io, syncOptions = quiet, searchLimits, clockNow, tick = async () => {} } = {}) {
  const root = tempDir();
  const home = path.join(root, 'home');
  for (const name of ['Documents', 'Desktop', 'Downloads']) fs.mkdirSync(path.join(home, name), { recursive: true });
  const space = new Workspace(new Library(path.join(root, 'library')));
  workspaces.push(space);
  const { outline } = space.createProject(TITLE);
  const chapter = outline.children[0].children[0].id;
  space.saveChapter({ id: chapter, title: 'The Wick Room', body: doc(para(text('Zephyrine counted the lamps twice before dawn.'))) });
  const timers = clock();
  const holder = {};
  const security = new Security({ workspace: space, trusted: nobody, onPassword: (id, secret) => holder.bf.remember(id, secret), onPasswordChanged: () => holder.bf.forget() });
  const bf = new BookFolder({ workspace: space, verifyPassword: (secret) => security.verifyPassword(secret), timers, quietMs: 5000, io, syncOptions, home, searchLimits, ...(clockNow ? { clock: clockNow } : {}), tick }).attach();
  holder.bf = bf;
  security.makeRecovery();
  await security.setPassword({ password: PASSWORD });
  const parent = path.join(root, 'shelf', 'Books');
  fs.mkdirSync(parent, { recursive: true });
  const status = await bf.makeNew({ parent, password: PASSWORD });
  return { root, home, space, bf, timers, chapter, projectId: space.project.id, folder: status.folder, parent, library: path.join(root, 'library') };
}

const treeOf = (dir, prefix = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (
  entry.isDirectory() ? treeOf(path.join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]
)).sort();
const snapshot = (dir) => Object.fromEntries(treeOf(dir).map((name) => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex')]));
const saved = (w) => JSON.parse(fs.readFileSync(w.bf.file, 'utf8')).projects[w.projectId].folder;
const move = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  return to;
};
// The search runs in the background, and the test waits for it to end.
async function looked(w) {
  assert.equal((await w.bf.checkFolder()).lost, true, 'the folder is missing');
  w.bf.startSearch();
  await w.bf.lost.get(w.projectId).finding.done;
  return w.bf.describe().lost;
}
// Every file in a folder's story folder, as last written at `when`.
function setTimes(folder, when) {
  for (const name of fs.readdirSync(path.join(folder, 'story'))) fs.utimesSync(path.join(folder, 'story', name), new Date(when), new Date(when));
}
// A folder for the same book, as a copy of this one, at `to`.
function copyOf(w, to, { newest = null } = {}) {
  fs.cpSync(w.folder, to, { recursive: true });
  if (newest) setTimes(to, newest);
  return to;
}

test('a folder that moved is found by its book id, offered and not used, and nothing is changed by looking', async () => {
  const w = await world();
  const home = path.join(w.home, 'Documents', 'Writing');
  const there = move(w.folder, path.join(home, TITLE));
  const before = snapshot(w.root);
  assert.equal((await w.bf.checkFolder()).lost, true);
  assert.equal(w.bf.describe().lost.state, 'lost', 'not dropped, not swapped: it says it isn’t where it was');
  w.bf.startSearch();
  assert.equal(w.bf.describe().lost.state, 'looking', 'it returns at once and looks in the background');
  await w.bf.lost.get(w.projectId).finding.done;
  const lost = w.bf.describe().lost;
  assert.deepEqual([lost.state, lost.matches.map((match) => match.folder)], ['one', [there]]);
  assert.equal(lost.matches[0].title, TITLE);
  assert.equal(saved(w), w.folder, 'the saved path is the old one until the person says yes');
  assert.deepEqual(snapshot(w.root), before, 'looking moved, copied, wrote and deleted nothing');
  assert.equal(fs.existsSync(w.folder), false, 'and made nothing at the old place');
});

test('a folder that was renamed is found beside where it was', async () => {
  const w = await world();
  const there = move(w.folder, path.join(w.parent, 'My new name'));
  const lost = await looked(w);
  assert.deepEqual([lost.state, lost.matches.map((match) => match.folder)], ['one', [there]]);
});

test('the old name in the folders beside it is found, and so is a folder in a cloud folder, two deep and no deeper', async () => {
  const beside = await world();
  const there = move(beside.folder, path.join(path.dirname(beside.parent), 'Other shelf', TITLE));
  assert.deepEqual((await looked(beside)).matches.map((match) => match.folder), [there]);

  const cloud = await world();
  const dropbox = move(cloud.folder, path.join(cloud.home, 'Dropbox', 'Writing', 'Anything'));
  assert.deepEqual((await looked(cloud)).matches.map((match) => match.folder), [dropbox]);

  const places = [['OneDrive - Made Up Ltd', 'x'], ['Google Drive', 'x'], ['iCloud Drive'], ['Syncthing', 'z'], ['Desktop', 'a'], ['Downloads', 'a']];
  for (const parts of places) {
    const w = await world();
    const found = move(w.folder, path.join(w.home, ...parts, 'The Book'));
    assert.deepEqual((await looked(w)).matches.map((match) => match.folder), [found], parts.join('/'));
  }

  const deep = await world();
  move(deep.folder, path.join(deep.home, 'Documents', 'a', 'b', 'Too deep'));
  assert.deepEqual([(await looked(deep)).state], ['none'], 'three folders down is not looked in');
  const outside = await world();
  move(outside.folder, path.join(outside.root, 'somewhere', 'else', 'Elsewhere'));
  assert.deepEqual([(await looked(outside)).state], ['none'], 'and neither is anywhere that is not named');
});

test('two folders for the same book are listed with when each was last written, and none is chosen for the person', async () => {
  const w = await world();
  const first = move(w.folder, path.join(w.home, 'Documents', 'Books', 'Copy one'));
  const second = copyOf({ folder: first }, path.join(w.home, 'Desktop', 'Copy two'), { newest: '2026-12-10T09:00:00.000Z' });
  setTimes(first, '2026-11-01T09:00:00.000Z');
  const lost = await looked(w);
  assert.equal(lost.state, 'many');
  assert.deepEqual(lost.matches.map((match) => match.folder), [second, first], 'newest first');
  assert.equal(lost.matches[0].modified, '2026-12-10T09:00:00.000Z');
  assert.equal(saved(w), w.folder, 'nothing was chosen');
  assert.equal(w.bf.describe().lost.state, 'many');
  // A folder that was not offered can't be used, even by asking for it.
  const stranger = copyOf({ folder: first }, path.join(w.home, 'Documents', 'Not offered'));
  await assert.rejects(w.bf.useFound({ folder: stranger }), /Choose one of the folders that was found/);
  assert.equal(saved(w), w.folder);
  // The person chooses.
  await w.bf.useFound({ folder: first });
  assert.equal(saved(w), first);
});

test('a folder with another book’s id is never offered, and never adopted when the person chooses it', async () => {
  const w = await world();
  const mine = move(w.folder, path.join(w.home, 'Documents', 'Mine'));
  const theirs = path.join(w.home, 'Documents', 'Not mine');
  fs.mkdirSync(path.join(theirs, 'story'), { recursive: true });
  fs.writeFileSync(path.join(theirs, 'recon-book.json'), makeMarker({ bookId: 'a-different-book', title: 'The Brindle Tide Table', createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z' }).text);
  const lost = await looked(w);
  assert.deepEqual(lost.matches.map((match) => match.folder), [mine], 'only this book’s');
  assert.equal(JSON.stringify(lost).includes('Brindle'), false, 'the other book is not even named in what is offered');

  const refused = await w.bf.chooseMoved({ folder: theirs });
  assert.deepEqual([refused.ok, refused.words], [false, WORDS.movedOther('The Brindle Tide Table')]);
  assert.match(refused.words, /different book/);
  await assert.rejects(w.bf.useFound({ folder: theirs }), /Choose one of the folders that was found/);
  const plain = path.join(w.home, 'Desktop', 'Just files');
  fs.mkdirSync(plain);
  assert.deepEqual(await w.bf.chooseMoved({ folder: plain }), { ok: false, words: WORDS.movedNoMarker });
  assert.equal(saved(w), w.folder, 'a refusal leaves the old path');
  assert.equal(w.bf.describe().lost.state, 'one', 'and it is still waiting for the person');
  assert.equal((await w.bf.chooseMoved({ folder: path.join(w.home, 'Nowhere') })).ok, false);
});

test('a marker that is still syncing or changing is skipped and counted, never read', async () => {
  const log = recorder();
  const w = await world({ io: log.io });
  const syncing = move(w.folder, path.join(w.home, 'Documents', 'Still arriving'));
  const marker = path.join(syncing, 'recon-book.json');
  // Changing while it is looked at.
  const slow = new BookFolder({ workspace: w.space, verifyPassword: async () => true, timers: clock(), io: log.io, home: w.home, syncOptions: { waitMs: 0, sleep: async () => fs.appendFileSync(marker, ' ') }, tick: async () => {} });
  const result = await findByBookId({ bookId: w.projectId, oldFolder: w.folder, home: w.home, io: log.io, read: slow.read, tick: async () => {} });
  assert.deepEqual([result.matches.length, result.syncing], [0, 1]);
  const reads = log.seen.filter((item) => item.name === 'readFile' && item.args.includes(marker));
  assert.equal(reads.length <= 1, true);
  // An online-only placeholder (a size and no blocks on disk) is the same.
  fs.writeFileSync(marker, makeMarker({ bookId: w.projectId, title: TITLE, createdBy: 'RT Story Tracker', createdAt: '2026-12-12T10:00:00.000Z' }).text);
  const lazy = { fs: new Proxy(fs.promises, { get(target, name) { const real = target[name]; return name === 'stat' ? async (file) => { const stat = await real.call(target, file); return file === marker ? Object.create(stat, { blocks: { value: 0 } }) : stat; } : typeof real === 'function' ? real.bind(target) : real; } }) };
  const placeholder = await findByBookId({ bookId: w.projectId, oldFolder: w.folder, home: w.home, io: lazy.fs, read: { ...quiet, platform: 'linux' }, tick: async () => {} });
  assert.deepEqual([placeholder.matches.length, placeholder.syncing], [0, 1]);
  // Through the app: it is counted, and said in plain words.
  const w2 = await world({ syncOptions: { waitMs: 0, sleep: async () => {} } });
  const there = move(w2.folder, path.join(w2.home, 'Documents', 'Fine'));
  const lost = await looked(w2);
  assert.deepEqual([lost.state, lost.syncing], ['one', 0]);
  assert.match(WORDS.syncingSkipped(2), /2 folders were still syncing, so they were skipped/);
  assert.match(WORDS.syncingSkipped(1), /1 folder was still syncing, so it was skipped/);
  assert.ok(there);
});

test('the search stops at its limits, and says so', async () => {
  const w = await world({ searchLimits: { maxFolders: 3 } });
  move(w.folder, path.join(w.home, 'Documents', 'Far away'));
  for (let n = 0; n < 6; n += 1) fs.mkdirSync(path.join(w.parent, `empty ${n}`));
  const folders = await looked(w);
  assert.deepEqual([folders.state, folders.stopped, folders.looked], ['none', true, 3]);

  let ticks = 0;
  const slow = await world({ searchLimits: { maxMs: 100 }, clockNow: () => ticks * 60 });
  move(slow.folder, path.join(slow.home, 'Documents', 'Far away'));
  slow.bf.tick = async () => { ticks += 1; };
  const timed = await looked(slow);
  assert.deepEqual([timed.state, timed.stopped], ['none', true], 'ended by time');
  assert.ok(timed.looked <= 3, `looked at ${timed.looked}`);
  // Without a limit being hit, it does not say it stopped.
  const free = await world();
  move(free.folder, path.join(free.home, 'Documents', 'Found'));
  assert.equal((await looked(free)).stopped, false);
  const direct = await findByBookId({ bookId: 'x', oldFolder: free.folder, home: free.home, tick: async () => {}, limits: { maxFolders: 2 } });
  assert.equal(direct.stopped, 'folders');
  const cancelled = await findByBookId({ bookId: 'x', oldFolder: free.folder, home: free.home, tick: async () => {}, cancelled: () => true });
  assert.equal(cancelled.stopped, 'cancelled');
});

test('looking changes nothing and reads nothing but the small marker files', async () => {
  const log = recorder();
  const w = await world({ io: log.io });
  move(w.folder, path.join(w.home, 'Documents', 'Moved'));
  fs.writeFileSync(path.join(w.home, 'Documents', 'diary.txt'), 'made-up private words');
  fs.mkdirSync(path.join(w.home, 'Desktop', 'Other'));
  fs.writeFileSync(path.join(w.home, 'Desktop', 'Other', 'notes.md'), 'made-up notes');
  await w.bf.checkFolder();
  const start = log.seen.length;
  w.bf.startSearch();
  await w.bf.lost.get(w.projectId).finding.done;
  const used = log.seen.slice(start);
  const reads = used.filter((item) => item.name === 'readFile');
  assert.ok(reads.length > 0);
  assert.ok(reads.every((item) => path.basename(item.args[0]) === 'recon-book.json'), 'only markers are read');
  const changes = used.filter((item) => ['writeFile', 'rename', 'rm', 'rmdir', 'unlink', 'copyFile', 'mkdir', 'open', 'appendFile', 'utimes', 'cp'].includes(item.name));
  assert.deepEqual(changes, [], 'nothing is written, moved, copied or deleted');
});

test('a link is never followed out of the folders searched', { skip: process.platform === 'win32' }, async () => {
  const w = await world();
  const outside = path.join(w.root, 'outside');
  const real = move(w.folder, path.join(outside, 'Real book folder'));
  // A link to it, from inside Documents, and a link to its marker, and a link to a place that is searched.
  fs.symlinkSync(outside, path.join(w.home, 'Documents', 'link out'));
  fs.mkdirSync(path.join(w.home, 'Documents', 'withLinkedMarker'));
  fs.symlinkSync(path.join(real, 'recon-book.json'), path.join(w.home, 'Documents', 'withLinkedMarker', 'recon-book.json'));
  fs.symlinkSync(real, path.join(w.home, 'Desktop', 'linked folder'));
  fs.rmSync(path.join(w.home, 'Downloads'), { recursive: true });
  fs.symlinkSync(outside, path.join(w.home, 'Downloads'));
  const lost = await looked(w);
  assert.deepEqual([lost.state, lost.matches.length], ['none', 0], 'nothing was reached through a link');
  const result = await findByBookId({ bookId: w.projectId, oldFolder: w.folder, home: w.home, tick: async () => {} });
  assert.ok(result.links >= 2, `links were counted and left alone: ${result.links}`);
});

test('the app’s own storage is never offered as the book folder', async () => {
  const w = await world();
  const inside = path.join(w.library, 'projects', 'copy-of-the-folder');
  copyOf({ folder: w.folder }, inside);
  fs.rmSync(w.folder, { recursive: true });
  const found = await findByBookId({ bookId: w.projectId, oldFolder: w.folder, home: w.library, avoid: (dir) => Boolean(w.bf.keepsAway(dir)), tick: async () => {} });
  assert.deepEqual(found.matches, []);
});

test('copies pause while the folder is missing, write nothing, and say so; and they start again once the person says yes', async () => {
  const w = await world();
  const there = move(w.folder, path.join(w.home, 'Documents', 'Moved'));
  const before = { home: snapshot(w.home), shelf: snapshot(path.join(w.root, 'shelf')) };
  // A change to the book, and a copy asked for, and the book closing: nothing is written anywhere, and the old place isn't made again.
  // A change before the app has noticed: a copy is planned, and finds the folder gone.
  w.space.saveChapter({ id: w.chapter, title: 'The Wick Room', body: doc(para(text('Brindle, the tide table is wrong.'))) });
  assert.equal(w.timers.live().length, 1);
  const first = await w.bf.copyNow({ reason: 'asked' });
  assert.equal(first.ok, false, 'the first try finds it is gone');
  assert.match(first.problem, /isn't where it was\. Copies are paused until the book folder is found again\. Nothing has been changed or deleted\./);
  assert.ok(w.bf.lost.has(w.projectId));
  const paused = await w.bf.copyNow({ reason: 'asked' });
  assert.deepEqual([paused.paused, paused.copy, paused.problem], [true, false, WORDS.paused]);
  w.space.saveChapter({ id: w.chapter, title: 'The Wick Room', body: doc(para(text('Another line.'))) });
  assert.equal(w.timers.live().length, 0, 'once it is known to be missing, no copy is planned');
  w.bf.closing();
  await w.bf.settle();
  assert.equal(fs.existsSync(w.folder), false);
  assert.deepEqual({ home: snapshot(w.home), shelf: snapshot(path.join(w.root, 'shelf')) }, before, 'nothing anywhere changed');

  // Found, and the person says yes: the saved path changes, and copies are written there.
  await w.bf.checkFolder();
  w.bf.startSearch();
  await w.bf.lost.get(w.projectId).finding.done;
  assert.equal(saved(w), w.folder);
  const old = fs.readdirSync(path.join(there, 'story')).map((name) => name);
  const done = await w.bf.useFound({ folder: there });
  assert.equal(saved(w), there);
  assert.equal(new BookFolder({ workspace: w.space, verifyPassword: async () => true, io: undefined }).state.projects[w.projectId].folder, there, 'kept in book-folder.json for this computer');
  assert.equal(done.lost, null);
  assert.equal(done.folder, there);
  assert.match(done.words, /Copies have started again/);
  assert.deepEqual(fs.readdirSync(path.join(there, 'story')).sort(), old.sort());
  const copy = fs.readFileSync(path.join(there, 'story', old.find((name) => name.endsWith('.rtstory'))));
  assert.ok(copy.length > 0);
  assert.equal(w.bf.describe().problem, '');
  w.space.saveChapter({ id: w.chapter, title: 'The Wick Room', body: doc(para(text('A line after it was found.'))) });
  assert.equal(w.timers.live().length, 1, 'and the quiet-time copy is planned again');
});

test('the saved path is not changed by Not now, by a refusal or by a search, only by yes; and a yes is checked again', async () => {
  const w = await world();
  const there = move(w.folder, path.join(w.home, 'Documents', 'Moved'));
  const lost = await looked(w);
  assert.equal(lost.state, 'one');
  assert.equal(saved(w), w.folder, 'offered, not used');
  assert.equal(w.bf.describe().lost.state, 'one', 'Not now: the window closes and it stays as it is, with copies paused');
  assert.equal((await w.bf.copyNow()).paused, true);
  // It changes between the offer and the yes: another book’s marker is now there.
  fs.writeFileSync(path.join(there, 'recon-book.json'), makeMarker({ bookId: 'another-book', title: 'The Brindle Tide Table', createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z' }).text);
  await assert.rejects(w.bf.useFound({ folder: there }), /different book/);
  assert.equal(saved(w), w.folder);
  // Turning the book folder off from here leaves everything where it is.
  const after = snapshot(w.home);
  const off = w.bf.turnOff();
  assert.equal(off.words, WORDS.off);
  assert.deepEqual(snapshot(w.home), after);
  assert.equal(w.bf.describe().on, false);
  assert.equal(w.bf.lost.size, 0);
});

test('a folder that is only still syncing is not called lost, and one that comes back stops being lost', async () => {
  const w = await world({ syncOptions: { waitMs: 0, sleep: async () => fs.appendFileSync(path.join(w2folder(), 'recon-book.json'), ' ') } });
  function w2folder() { return w.folder; }
  assert.equal((await w.bf.checkFolder()).lost, false, 'a marker that is still changing is not a missing folder');
  const back = await world();
  const there = move(back.folder, path.join(back.home, 'Documents', 'Away'));
  assert.equal((await back.bf.checkFolder()).lost, true);
  move(there, back.folder);
  assert.equal((await back.bf.checkFolder()).lost, false, 'back where it was');
  assert.equal(back.bf.describe().lost, null);
  // A folder that has another book's marker is not this book's, either.
  const swapped = await world();
  fs.writeFileSync(path.join(swapped.folder, 'recon-book.json'), makeMarker({ bookId: 'someone-else', title: 'Other', createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z' }).text);
  assert.equal((await swapped.bf.checkFolder()).lost, true);
  assert.equal(saved(swapped), swapped.folder, 'and still not dropped');
});

test('with none found the person can choose the folder themselves, and it is checked against the book’s id', async () => {
  const w = await world();
  const there = move(w.folder, path.join(w.root, 'a long way away', 'Book'));
  const lost = await looked(w);
  assert.deepEqual([lost.state, lost.matches], ['none', []]);
  const chosen = await w.bf.chooseMoved({ folder: there });
  assert.deepEqual([chosen.ok, chosen.folder], [true, there]);
  assert.equal(chosen.words, WORDS.useThisFolder(there));
  assert.equal(saved(w), w.folder, 'still only checked');
  await w.bf.useFound({ folder: there });
  assert.equal(saved(w), there);
  // Inside the app’s own storage is refused.
  const w2 = await world();
  fs.rmSync(w2.folder, { recursive: true });
  await w2.bf.checkFolder();
  assert.equal((await w2.bf.chooseMoved({ folder: w2.library })).ok, false);
});

test('the password is nowhere in what this writes or says', async () => {
  const w = await world();
  move(w.folder, path.join(w.home, 'Documents', 'Moved'));
  const lost = await looked(w);
  await w.bf.useFound({ folder: lost.matches[0].folder });
  const said = JSON.stringify([w.bf.describe(), lost, WORDS]);
  assert.equal(said.includes(PASSWORD), false);
  assert.equal(fs.readFileSync(w.bf.file, 'utf8').includes(PASSWORD), false);
});

test('the window, the channels and the help page say it, in the owner’s words', () => {
  const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', 'src', ...parts), 'utf8');
  assert.equal(WORDS.looking, "The book folder isn't where it was. Looking for it...");
  assert.equal(WORDS.foundOne('/made/up'), 'Found it here: /made/up. Use this folder?');
  assert.deepEqual([WORDS.useIt, WORDS.chooseAnother, WORDS.notNowLost], ['Use it', 'Choose another…', 'Not now']);
  assert.deepEqual([WORDS.chooseMyself, WORDS.turnOff], ['Choose the folder myself…', 'Turn off the book folder']);
  const dialog = read('renderer', 'book-folder-dialog.js');
  for (const id of ['book-folder-looking', 'book-folder-found', 'book-folder-found-use', 'book-folder-found-other', 'book-folder-not-now', 'book-folder-find-choose', 'book-folder-none', 'book-folder-matches', 'book-folder-chosen-use']) assert.ok(dialog.includes(`'${id}'`) || dialog.includes(`\`${id}`), id);
  for (const key of ['looking', 'foundOne', 'foundMany', 'foundNone', 'useIt', 'useThisOne', 'chooseAnother', 'chooseMyself', 'lookedWhere', 'paused', 'syncingSkipped']) assert.ok(dialog.includes(`WORDS.${key}`), key);
  const ipc = read('main', 'book-folder-ipc.js');
  for (const channel of ['bookFolder:find', 'bookFolder:foundChoose', 'bookFolder:foundUse']) assert.ok(ipc.includes(`'${channel}'`), channel);
  assert.match(read('main', 'preload.js'), /bookFolderFoundUse: \(folder\) => call\('bookFolder:foundUse', \{ folder \}\)/);
  assert.match(read('renderer', 'writing-room.js'), /Look for it/);
  const search = read('main', 'book-folder-search.js').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/\b(fetch|https?|net|rename|unlink|rmSync|writeFile|copyFile|mkdir|exportProject|publish|upload)\b/.test(search.replace(/https?:\/\//g, '')), false, 'the search only looks');
  const help = HELP_TOPICS.find((topic) => topic.body.some((paragraph) => paragraph.includes('isn’t where it was') || paragraph.includes("isn't where it was")));
  assert.ok(help, 'Help says what happens when the folder moves');
  const page = help.body.join(' ');
  for (const part of [/book id|its id|the book’s id/, /Documents, Desktop and Downloads/, /Use it/, /Choose the folder myself/, /nothing is chosen for you|Nothing is chosen for you/, /Copies are paused|copies are paused/]) assert.match(page, part);
  assert.equal(/\b(sync|merge|sha|hash|atomic|rename|marker)\b/i.test(page.replace(/syncing|synced/gi, '')), false, 'no jargon');
});
