'use strict';
// The first-start question: asked once on a new computer before the Tutorial, what a yes does with a book folder (what was found, copies
// to bring in, sorting loose files only after a yes), what a no does, and the one later offer of a book folder. Every book, folder and
// file here is made up, in temporary folders. No test waits.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { BookFolder } = require('../src/main/book-folder');
const { FirstStart } = require('../src/main/first-start');
const { Security } = require('../src/main/security');
const { Settings } = require('../src/main/settings');
const { Tutorial } = require('../src/main/tutorial');
const { makeMarker } = require('../src/main/core/book-folder/marker');
const { SORT_QUESTION, firstStartQuestion } = require('../src/main/core/book-folder/first-start');
const { Library } = require('../src/main/storage/library');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { Workspace } = require('../src/main/workspace');
const { HELP_TOPICS } = require('../src/shared/help-pages');
const { WORDS } = require('../src/shared/first-start-words');

const TITLE = 'The Marmalade Lighthouse';
const PASSWORD = 'quillon-ferrule-7413-mauve';
const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-firststart-'));
  tempDirs.push(dir);
  return dir;
}

const nobody = new TrustedComputer(tempDir(), { available: () => false, seal: () => Buffer.alloc(0), open: () => '' });
const quick = { waitMs: 0, sleep: async () => {} };

// A fresh computer: nothing made yet, as the app is the first time it starts.
function freshComputer({ mayAsk = true, syncOptions = quick } = {}) {
  const dir = tempDir();
  const library = new Library(path.join(dir, 'library'));
  const space = new Workspace(library);
  workspaces.push(space);
  const settings = new Settings(dir);
  const tutorialFile = path.join(dir, 'tutorial.json');
  const tutorial = new Tutorial({ file: tutorialFile, version: '3.17.0', workspace: () => space });
  const security = new Security({ workspace: space, trusted: nobody, onPassword: () => {}, onPasswordChanged: () => {} });
  const bookFolder = new BookFolder({ workspace: space, verifyPassword: async () => true, quietMs: 5000, syncOptions });
  const first = new FirstStart({ settings: () => settings, workspace: () => space, bookFolder: () => bookFolder, tutorial: () => tutorial, mayAsk });
  return { dir, library, space, settings, tutorial, tutorialFile, security, bookFolder, first };
}

const treeOf = (dir, prefix = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (
  entry.isDirectory() ? treeOf(path.join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]
)).sort();
const snapshot = (dir) => Object.fromEntries(treeOf(dir).map((name) => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex')]));

// A made-up book folder, as another app or computer left it.
function bookFolderWith({ title = TITLE, bookId = 'made-up-book-1', marker = null, withStory = true, withPress = false } = {}) {
  const folder = path.join(tempDir(), 'My Book');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'recon-book.json'), marker ?? makeMarker({ bookId, title, createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z' }).text);
  if (withStory) {
    fs.mkdirSync(path.join(folder, 'story'));
    fs.writeFileSync(path.join(folder, 'story', 'book-other-pc.rtstory'), 'made-up bytes');
  }
  if (withPress) {
    fs.mkdirSync(path.join(folder, 'press'));
    fs.writeFileSync(path.join(folder, 'press', 'layout.json'), '{"made":"up"}');
  }
  return folder;
}

test('on a new computer the question is asked first, naming the app, before the Tutorial is touched', () => {
  const c = freshComputer();
  const status = c.first.status();
  assert.equal(status.ask, true);
  assert.equal(status.question, 'Have you used RT Story Tracker before?');
  assert.equal(status.question, firstStartQuestion({ apps: ['RT Story Tracker'] }).question, 'the shared piece’s own wording');
  assert.deepEqual(status.answers.map((answer) => answer.label), ['Yes', 'No']);
  assert.equal(status.after.yes, 'Where is the book folder you were working in?');
  assert.equal(c.tutorial.status().offer, true, 'the Tutorial has not been offered yet, and still waits');
  assert.equal(c.tutorial.saved.offered, '');
  assert.equal(c.settings.values.firstStart, '', 'asking is not answering');

  // The window asks it before Link all and the Tutorial, both when the library opens and at start-up.
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  const order = [...app.matchAll(/askFirstStartQuestion\(\);\s*(?:\/\/[^\n]*\n\s*)*await offerLinkAll\(api\);\s*tour\.offer\(\);/g)];
  assert.equal(order.length, 2, 'asked before Link all and the Tutorial in both places');
});

test('someone who is already using the app is never asked, and where nobody can answer it isn’t asked either', () => {
  const withProject = freshComputer();
  withProject.space.createProject(TITLE);
  assert.equal(withProject.first.status().ask, false);
  assert.equal(withProject.settings.values.firstStart, 'existing');

  for (const state of ['done', 'never', 'todo']) {
    const c = freshComputer();
    c.tutorial.set({ state });
    assert.equal(c.first.status().ask, false, `a Tutorial that is ${state}`);
  }
  const offered = freshComputer();
  offered.tutorial.offered();
  assert.equal(offered.first.status().ask, false, 'a Tutorial that was already offered');

  const nobodyThere = freshComputer({ mayAsk: false });
  assert.equal(nobodyThere.first.status().ask, false);
  assert.equal(nobodyThere.settings.values.firstStart, '', 'and nothing is recorded');
});

test('an answer is kept, and the question is not asked a second time', () => {
  for (const [given, kept] of [['no', 'no'], ['skip', 'skip'], ['yes', 'yes'], ['maybe', 'skip'], [undefined, 'skip']]) {
    const c = freshComputer();
    assert.equal(c.first.status().ask, true);
    assert.equal(c.first.reply(given).answer, kept);
    assert.equal(c.settings.values.firstStart, kept);
    assert.equal(c.first.status().ask, false, `after ${kept}`);
    // On another start of the app, from what is written down.
    const settings = new Settings(c.dir);
    assert.equal(settings.values.firstStart, kept);
    const again = new FirstStart({ settings: () => settings, workspace: () => c.space, bookFolder: () => c.bookFolder, tutorial: () => c.tutorial });
    assert.equal(again.status().ask, false);
  }
});

test('no and skip go on to the Tutorial as before, and make no book folder', () => {
  for (const answer of ['no', 'skip']) {
    const c = freshComputer();
    c.first.reply(answer);
    assert.equal(c.tutorial.status().offer, true, `the Tutorial is still offered after ${answer}`);
    assert.deepEqual(fs.readdirSync(c.dir).filter((name) => !['library', 'settings.json'].includes(name)), [], 'nothing else was made');
    assert.equal(c.bookFolder.describe().open, false);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(c.library.root, 'book-folder.json'), 'utf8')).projects), [], 'no book folder is on for any project');
  }
  const yes = freshComputer();
  yes.first.reply('yes');
  assert.equal(yes.tutorial.status().offer, false, 'a person who has used it before is not walked through it, and Help, Tutorial is still there');
});

test('Start over asks again, whatever was answered and whoever is asking', () => {
  const c = freshComputer();
  c.first.reply('no');
  assert.equal(c.first.status().ask, false);
  assert.equal(c.first.again().ask, true);
  assert.equal(c.first.status().ask, true, 'until it is answered');
  c.first.reply('yes');
  assert.equal(c.first.status().ask, false);
  // Someone who was never asked because they were already using the app.
  const used = freshComputer();
  used.space.createProject(TITLE);
  assert.equal(used.first.status().ask, false);
  assert.equal(used.first.again().ask, true);
  assert.equal(used.first.status().ask, true);
  used.first.reply('no');
  assert.equal(used.first.status().ask, false);
  // Even where nobody is meant to be asked, someone who chose Start over is.
  const quiet = freshComputer({ mayAsk: false });
  assert.equal(quiet.first.again().ask, true);
});

test('yes, with a book folder: it says what was found and what is missing, and changes nothing', async () => {
  const c = freshComputer();
  const folder = bookFolderWith({ withPress: true });
  const before = snapshot(folder);
  const found = await c.first.inspect(folder);
  assert.equal(found.ok, true);
  assert.equal(found.title, TITLE);
  assert.match(found.words, /^Found the book “The Marmalade Lighthouse”\./);
  assert.match(found.words, /Saved here so far: RT Story Tracker, RT Press\./);
  assert.match(found.words, /Nothing here yet from: RT Author Desk, RT Audio Studio\./);
  assert.deepEqual(found.found, ['story', 'press']);
  assert.deepEqual(found.missing, ['desk', 'audio']);
  assert.equal(found.askToSort, false);
  assert.deepEqual(found.copies.map((copy) => [copy.deviceId, copy.ready]), [['other-pc', true]]);
  assert.deepEqual(snapshot(folder), before, 'only looked');
  assert.equal(c.settings.values.firstStart, '');

  const empty = bookFolderWith({ withStory: false });
  const none = await c.first.inspect(empty);
  assert.equal(none.ok, true);
  assert.match(none.words, /No app has saved anything in it yet\./);
  assert.deepEqual(none.copies, []);
});

test('yes, with a folder that can’t be used: a folder with no marker, a marker from a newer app, a folder that isn’t there', async () => {
  const c = freshComputer();
  const plain = path.join(tempDir(), 'Just files');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'notes.txt'), 'made-up');
  const before = snapshot(plain);
  const noMarker = await c.first.inspect(plain);
  assert.deepEqual([noMarker.ok, noMarker.reason], [false, 'no_marker']);
  assert.equal(noMarker.words, 'That folder is not a book folder yet: it has no recon-book.json.');
  assert.deepEqual(snapshot(plain), before, 'nothing was made in it');

  const newer = bookFolderWith({ marker: JSON.stringify({ format: 99, bookId: 'b', title: TITLE, createdBy: 'RT Press', createdAt: '2026-12-12T10:00:00.000Z', folders: { story: 'story', press: 'press', desk: 'desk', audio: 'audio' } }) });
  const tooNew = await c.first.inspect(newer);
  assert.deepEqual([tooNew.ok, tooNew.reason], [false, 'too_new']);
  assert.equal(tooNew.words, 'Update this app to open this book folder');

  const gone = await c.first.inspect(path.join(tempDir(), 'Not here'));
  assert.deepEqual([gone.ok, gone.reason], [false, 'no_folder']);
  assert.equal(gone.words, 'That folder is not there.');
  await assert.rejects(c.first.sort({ confirmed: true }), /Choose the book folder first/, 'nothing is sorted in a folder that wasn’t chosen');
  await assert.rejects(c.first.copyFile('other-pc'), /Choose the book folder first/);

  // The book itself lives in the app’s own storage, which is never a book folder.
  const inside = await c.first.inspect(c.library.root);
  assert.equal(inside.ok, false);
  assert.match(inside.words, /holds this app’s own storage|inside this app’s own storage/);
});

// A book folder with loose files at its top, some in a sub-folder, and a file in another app’s folder.
function messyFolder() {
  const folder = bookFolderWith({ withPress: true });
  fs.writeFileSync(path.join(folder, 'theme-song.wav'), Buffer.from('RIFFmadeup'));
  fs.writeFileSync(path.join(folder, 'first-draft.docx'), 'made-up draft');
  fs.writeFileSync(path.join(folder, 'proof.pdf'), 'made-up proof');
  fs.writeFileSync(path.join(folder, 'my-cover.png'), Buffer.from([137, 80, 78, 71]));
  fs.writeFileSync(path.join(folder, 'mystery'), 'made-up');
  fs.writeFileSync(path.join(folder, 'book.rtbook'), 'made-up sealed bytes');
  fs.writeFileSync(path.join(folder, 'notes (Ann’s conflicted copy).txt'), 'made-up');
  return folder;
}

test('loose files: it asks permission first, shows where each would go, and moves nothing before a yes', async () => {
  const c = freshComputer();
  const folder = messyFolder();
  const before = snapshot(folder);
  const found = await c.first.inspect(folder);
  assert.equal(found.askToSort, true);
  assert.equal(found.sortQuestion, SORT_QUESTION);
  assert.match(found.words, /6 loose files are not in an app’s folder|\d loose files? (is|are) not in an app’s folder/);
  assert.ok(found.loose.every((file) => !/conflicted/.test(file.name)), 'a conflict copy is something to settle, not to file away');
  assert.deepEqual(Object.fromEntries(found.loose.map((file) => [file.name, file.kind])), { 'book.rtbook': 'book', 'first-draft.docx': 'manuscript', 'my-cover.png': 'image', mystery: 'other', 'proof.pdf': 'publication', 'theme-song.wav': 'audio' });

  const plan = await c.first.plan();
  assert.deepEqual(plan.show.map((move) => [move.name, move.folder]), [['book.rtbook', 'story'], ['first-draft.docx', 'desk'], ['proof.pdf', 'press'], ['theme-song.wav', 'audio']]);
  assert.match(plan.show[0].words, /^book\.rtbook goes to story\/, for RT Story Tracker$/);
  assert.deepEqual(plan.left, ['my-cover.png', 'mystery'], 'what can’t be guessed stays where it is');
  assert.deepEqual(snapshot(folder), before, 'the proposal moved nothing');

  // Not a yes: nothing happens.
  for (const confirmed of [undefined, false, 'yes', 1, null]) {
    const refused = await c.first.sort({ confirmed });
    assert.deepEqual([refused.refused, refused.moved], [true, []], String(confirmed));
    assert.equal(refused.words, WORDS.sortNeedsYes);
  }
  assert.deepEqual(snapshot(folder), before, 'still nothing moved');
});

test('after a yes the files are moved by rename and never over anything, and it says what moved and what stayed', async () => {
  const c = freshComputer();
  const folder = messyFolder();
  fs.writeFileSync(path.join(folder, 'press', 'proof.pdf'), 'someone else’s file that is already there');
  const before = snapshot(folder);
  const inode = fs.statSync(path.join(folder, 'theme-song.wav')).ino;
  await c.first.inspect(folder);

  // The person said what one of them is: a file the app couldn’t tell becomes a manuscript.
  const report = await c.first.sort({ confirmed: true, kinds: { mystery: 'manuscript', 'my-cover.png': 'bogus' } });
  assert.deepEqual(report.moved.sort(), ['book.rtbook', 'first-draft.docx', 'mystery', 'theme-song.wav']);
  assert.deepEqual(report.skipped.map((item) => item.name), ['proof.pdf']);
  assert.match(report.skipped[0].words, /^proof\.pdf is already in press, so the one here was left where it is\.$/);
  assert.match(report.words, /Nothing was overwritten or deleted\./);
  assert.equal(fs.statSync(path.join(folder, 'audio', 'theme-song.wav')).ino, inode, 'the same file, moved, not copied');
  assert.equal(fs.readFileSync(path.join(folder, 'press', 'proof.pdf'), 'utf8'), 'someone else’s file that is already there');
  assert.equal(fs.existsSync(path.join(folder, 'proof.pdf')), true, 'the one that couldn’t go stays');
  assert.equal(fs.existsSync(path.join(folder, 'my-cover.png')), true, 'a picture is never moved by a guess');
  assert.equal(fs.existsSync(path.join(folder, 'notes (Ann’s conflicted copy).txt')), true);
  const after = snapshot(folder);
  assert.equal(after['recon-book.json'], before['recon-book.json'], 'the marker is untouched');
  assert.equal(after['story/book-other-pc.rtstory'], before['story/book-other-pc.rtstory'], 'the closed copy is untouched');
  assert.equal(after['press/layout.json'], before['press/layout.json']);
  assert.deepEqual(Object.keys(after).filter((name) => !Object.hasOwn(before, name)).sort(), ['audio/theme-song.wav', 'desk/first-draft.docx', 'desk/mystery', 'story/book.rtbook']);
});

test('a file that is still being written is not moved, and no is simply nothing', async () => {
  const c = freshComputer({ syncOptions: { waitMs: 0, sleep: async () => fs.appendFileSync(path.join(growing, 'theme-song.wav'), 'more bytes arriving') } });
  const growing = messyFolder();
  await c.first.inspect(growing);
  const report = await c.first.sort({ confirmed: true });
  assert.ok(!report.moved.includes('theme-song.wav'));
  assert.equal(fs.existsSync(path.join(growing, 'theme-song.wav')), true);
  assert.match(report.skipped.find((item) => item.name === 'theme-song.wav').words, /still syncing|still changing/);

  // "No" is never calling sort: the people asked and nothing in the folder moves.
  const quiet = freshComputer();
  const folder = messyFolder();
  const before = snapshot(folder);
  await quiet.first.inspect(folder);
  await quiet.first.plan();
  assert.deepEqual(snapshot(folder), before);
});

test('a copy of the book is brought in only from this folder’s story folder, and not while it is still syncing', async () => {
  const c = freshComputer();
  const folder = bookFolderWith();
  await c.first.inspect(folder);
  assert.equal(await c.first.copyFile('other-pc'), path.join(folder, 'story', 'book-other-pc.rtstory'));
  for (const bad of ['', '../x', 'nobody', '..\\..\\x', path.join(folder, 'story', 'book-other-pc.rtstory')]) {
    await assert.rejects(c.first.copyFile(bad), /not in the folder any more/, bad);
  }
  const slow = freshComputer({ syncOptions: { waitMs: 0, sleep: async () => fs.appendFileSync(path.join(folder, 'story', 'book-other-pc.rtstory'), 'more') } });
  const seen = await slow.first.inspect(folder);
  assert.deepEqual(seen.copies.map((copy) => [copy.ready, /still syncing/.test(copy.words)]), [[false, true]]);
  await assert.rejects(slow.first.copyFile('other-pc'), /still syncing/);
});

test('a real closed copy comes in the way File, Open brings one in, and never replaces a book without saying so', async () => {
  // Another computer's book, saved into a book folder.
  const theirs = freshComputer();
  const made = theirs.space.createProject('The Brindle Tide Table');
  const folder = bookFolderWith({ bookId: made.id, title: 'The Brindle Tide Table', withStory: false });
  fs.mkdirSync(path.join(folder, 'story'));
  theirs.space.packProject(made.id, path.join(folder, 'story', 'book-other-pc.rtstory'));

  const mine = freshComputer();
  const found = await mine.first.inspect(folder);
  assert.equal(found.copies[0].ready, true);
  const file = await mine.first.copyFile(found.copies[0].deviceId);
  const id = mine.space.importProject(file);
  assert.equal(id, made.id);
  mine.space.openProject(id);
  assert.equal(mine.space.project.title(), 'The Brindle Tide Table');
  // The same book again is not brought over the one that is here: the import says so, and the app asks by name first.
  assert.throws(() => mine.space.importProject(file), (error) => error.code === 'EXISTS' && error.title === 'The Brindle Tide Table');
  const ipc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'ipc.js'), 'utf8');
  assert.match(ipc, /bring: \(file\) => importProject\(workspace, window, file\)\.then\(arrived\)/, 'the same import as File, Open, which asks before it replaces');
  assert.match(ipc, /Replace it', 'Cancel'/);
});

// The later offer.
function withFirstBook({ answer = 'no' } = {}) {
  const c = freshComputer();
  c.first.reply(answer);
  c.space.createProject(TITLE);
  return c;
}

test('after the first book has a password a single offer of a book folder appears, and never again', async () => {
  const c = withFirstBook();
  assert.equal(c.settings.values.bookFolderOffer, 'waiting');
  assert.deepEqual(c.first.keepOffer(), { show: false }, 'not before the book has a password');
  assert.equal(c.settings.values.bookFolderOffer, 'waiting', 'and it keeps waiting');
  c.security.makeRecovery();
  await c.security.setPassword({ password: PASSWORD });
  assert.deepEqual(c.first.keepOffer(), { show: true });
  assert.deepEqual(c.first.keepOffer(), { show: false }, 'only once');
  assert.equal(new Settings(c.dir).values.bookFolderOffer, 'done', 'and not on another start either');
  assert.equal(c.settings.values.firstStart, 'no');
  assert.equal(c.bookFolder.describe().on, false, 'the offer turns nothing on by itself');
});

test('the offer is not made to someone already using the app, in the Tutorial’s practice book, or where a book folder is already on', async () => {
  const used = freshComputer();
  used.space.createProject(TITLE);
  used.first.status();
  used.security.makeRecovery();
  await used.security.setPassword({ password: PASSWORD });
  assert.deepEqual(used.first.keepOffer(), { show: false });

  const practice = freshComputer();
  practice.first.reply('no');
  practice.space.createPractice();
  practice.security.makeRecovery();
  await practice.security.setPassword({ password: PASSWORD });
  assert.equal(practice.space.locked, true);
  assert.deepEqual(practice.first.keepOffer(), { show: false });

  const on = withFirstBook({ answer: 'skip' });
  on.security.makeRecovery();
  await on.security.setPassword({ password: PASSWORD });
  await on.bookFolder.makeNew({ parent: tempDir(), password: PASSWORD });
  assert.deepEqual(on.first.keepOffer(), { show: false });
  assert.equal(on.settings.values.bookFolderOffer, 'done');
});

test('the people who answer yes are offered it too, once, when they have a password', async () => {
  const c = withFirstBook({ answer: 'yes' });
  c.security.makeRecovery();
  await c.security.setPassword({ password: PASSWORD });
  assert.deepEqual(c.first.keepOffer(), { show: true });
});

test('no password is asked for or kept: not in the files written, the windows or the messages', async () => {
  const c = withFirstBook();
  c.security.makeRecovery();
  await c.security.setPassword({ password: PASSWORD });
  c.first.keepOffer();
  const folder = messyFolder();
  await c.first.inspect(folder);
  await c.first.sort({ confirmed: true });
  for (const name of treeOf(c.dir)) {
    if (/\.(sqlite|db)$|keys/.test(name) || name.startsWith('library/projects/')) continue;
    assert.equal(fs.readFileSync(path.join(c.dir, name)).includes(PASSWORD), false, name);
  }
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(c.dir, 'settings.json'), 'utf8'))).filter((key) => /pass|secret|key/i.test(key)), []);
  const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', 'src', ...parts), 'utf8');
  for (const file of [['main', 'first-start.js'], ['main', 'first-start-ipc.js'], ['renderer', 'first-start-dialog.js'], ['shared', 'first-start-words.js']]) {
    const source = read(...file).replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/type: 'password'|verifyPassword|\.password\b|secret/i.test(source), false, file.join('/'));
  }
});

test('it never builds, exports, uploads or publishes, and never reaches the network', () => {
  const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', 'src', ...parts), 'utf8');
  for (const file of [['main', 'first-start.js'], ['main', 'first-start-ipc.js']]) {
    const source = read(...file).replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/\b(fetch|http|https|net|exportProject|toRtbook|publish|upload|watch|chokidar)\b/.test(source.replace(/https?:\/\//g, '')), false, file.join('/'));
  }
});

test('the menu, the window, the channels and the help page say it, in the same words', () => {
  const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', 'src', ...parts), 'utf8');
  assert.match(read('main', 'menu.js'), /HELP_MENU\.firstStart\.label[^\n]*send\('first-start'\)/);
  assert.equal(WORDS.menu, 'Start over with the first-start question');
  assert.match(read('shared', 'family.js'), /label: 'Start over with the first-start question'/);
  assert.match(read('renderer', 'app.js'), /command === 'first-start'\) startOver\(\)/);
  const dialog = read('renderer', 'first-start-dialog.js');
  for (const id of ['first-start', 'first-start-yes', 'first-start-no', 'first-start-skip', 'first-start-choose', 'first-start-sort-yes', 'first-start-sort-no', 'first-start-sort-go', 'first-start-sort-cancel', 'first-start-keep', 'first-start-keep-yes', 'first-start-keep-no']) assert.ok(dialog.includes(`'${id}'`), id);
  for (const key of ['sortYes', 'sortNo', 'sortGo', 'sortCancel', 'keepTitle', 'keepText', 'bring', 'chooseFolder']) assert.ok(dialog.includes(`WORDS.${key}`), key);
  const preload = read('main', 'preload.js');
  for (const channel of ['status', 'again', 'answer', 'offer', 'choose', 'plan', 'sort', 'bring']) assert.ok(preload.includes(`'firstStart:${channel}'`), channel);
  assert.match(read('main', 'main.js'), /RTST_FIRSTSTART/);
  const help = HELP_TOPICS.find((topic) => topic.body.some((paragraph) => paragraph.includes('Have you used RT Story Tracker before?')));
  assert.ok(help, 'Help says what the question is');
  const page = help.body.join(' ');
  for (const part of [/Have you used RT Story Tracker before\?/, /Start over with the first-start question/, /asks whether it may sort them first/, /Keep this book in a book folder\?/, /Book Folder/, /needs a password|has a password/]) assert.match(page, part);
  assert.equal(/\b(sync|merge|sha|hash|atomic|rename|marker)\b/i.test(page.replace(/syncing|synced/gi, '')), false, 'no jargon');
});
