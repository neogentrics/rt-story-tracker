'use strict';
// Export for RT Press with a password: the plain zip, sealed with the shared book-file piece. Every book and every password here
// is made up. The password is a made-up phrase with an unusual spelling, so finding it anywhere is easy to see.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { strFromU8, unzipSync } = require('fflate');
const { BookFileError, MAGIC, WORDS: FILE_WORDS, open } = require('../src/main/core/book-file/book-file');
const { MAX_PASSWORD, checkRtbook, exportProtectedRtbook, exportRtbook, rtbookFile, sealRtbook, writeWhole } = require('../src/main/export/rtbook');
const { LOCKED_WORDS } = require('../src/main/locked-words');
const { Security } = require('../src/main/security');
const { Library } = require('../src/main/storage/library');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { Workspace } = require('../src/main/workspace');
const { WORDS } = require('../src/shared/rtbook-words');
const { HELP_TOPICS } = require('../src/shared/help-pages');

const PASSWORD = 'quillon-ferrule-7413-mauve';
const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-rtbook-pw-'));
  tempDirs.push(dir);
  return dir;
}

const text = (value) => ({ type: 'text', text: value });
const para = (...content) => ({ type: 'paragraph', content });
const docOf = (...content) => JSON.stringify({ type: 'doc', content });

const TITLE = 'The Marmalade Lighthouse';
const LINES = ['Zephyrine counted the lamps twice before dawn.', 'Dear Brindle, the tide table is wrong.'];

// A made-up book with a cover, two chapters, and words that must not show up in a sealed file.
function book() {
  const root = tempDir();
  const space = new Workspace(new Library(path.join(root, 'library')));
  workspaces.push(space);
  const { outline } = space.createProject(TITLE);
  const bookId = outline.children[0].id;
  const first = outline.children[0].children[0].id;
  space.saveChapter({ id: first, title: 'The Wick Room', body: docOf(para(text(LINES[0]))) });
  const second = space.addItem({ kind: 'chapter', parentId: bookId, title: 'The Tide Table' }).item.id;
  space.saveChapter({ id: second, title: 'The Tide Table', body: docOf(para(text(LINES[1]))) });
  space.saveDetails({ id: bookId, details: { author: 'Odalys Fenwick', subtitle: 'A Harbour Story' } });
  return { root, space, bookId, first, second };
}

// What the password must never be in: any line printed, any file written under a folder, any error's words.
function watchOutput() {
  const seen = [];
  const out = process.stdout.write;
  const err = process.stderr.write;
  // Looked at and passed on: the test runner reports through these, and must not lose a line.
  process.stdout.write = function write(chunk, ...rest) { seen.push(String(chunk)); return out.call(this, chunk, ...rest); };
  process.stderr.write = function write(chunk, ...rest) { seen.push(String(chunk)); return err.call(this, chunk, ...rest); };
  const consoles = {};
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) {
    consoles[name] = console[name];
    console[name] = (...args) => seen.push(args.map(String).join(' '));
  }
  return {
    seen,
    stop() {
      process.stdout.write = out;
      process.stderr.write = err;
      for (const name of Object.keys(consoles)) console[name] = consoles[name];
    },
  };
}

function everyFile(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? everyFile(full) : [full];
  });
}

const has = (buffer, word) => ['utf8', 'utf16le', 'latin1'].some((encoding) => buffer.includes(Buffer.from(word, encoding)));

test('a protected file opens with the password and gives back exactly the plain zip', async () => {
  const { space, bookId } = book();
  const { data: plain } = rtbookFile(space, bookId);
  const sealed = await sealRtbook(plain, PASSWORD);
  assert.ok(sealed.length > plain.length, 'the header and the tag are added');
  assert.equal(Buffer.compare(await open(PASSWORD, sealed), plain), 0, 'the same bytes, not just the same words');

  // Through the whole export, to a file: the same book, so the same entries.
  const file = path.join(tempDir(), 'Lighthouse.rtbook');
  const done = await exportProtectedRtbook(space, { id: bookId, file, password: PASSWORD });
  assert.deepEqual(done, { file, size: fs.statSync(file).size, protected: true });
  const back = await open(PASSWORD, fs.readFileSync(file));
  const entries = unzipSync(new Uint8Array(back));
  const json = JSON.parse(strFromU8(entries['book.json']));
  assert.equal(json.title, TITLE);
  assert.equal(json.sections.length, 2);
  assert.deepEqual(Object.keys(entries), Object.keys(unzipSync(new Uint8Array(plain))));
  assert.equal(strFromU8(entries['book.json']), strFromU8(unzipSync(new Uint8Array(plain))['book.json']));
});

test('a wrong password, a nearly right one and a changed file are refused with the piece’s own words', async () => {
  const { space, bookId } = book();
  const file = path.join(tempDir(), 'a.rtbook');
  await exportProtectedRtbook(space, { id: bookId, file, password: PASSWORD });
  const bytes = fs.readFileSync(file);
  for (const wrong of ['not-the-password', `${PASSWORD} `, PASSWORD.toUpperCase()]) {
    await assert.rejects(open(wrong, bytes), (error) => error instanceof BookFileError && error.code === 'wrong_password_or_changed' && error.message === FILE_WORDS.wrong_password_or_changed && !error.message.includes(wrong));
  }
  const changed = Buffer.from(bytes);
  changed[changed.length - 20] ^= 1;
  await assert.rejects(open(PASSWORD, changed), (error) => error.code === 'wrong_password_or_changed');
  // The same word typed in another form is the same password.
  const sealed = await sealRtbook(Buffer.from('made-up bytes'), 'café plum 99');
  assert.equal((await open('café plum 99', sealed)).toString(), 'made-up bytes');
});

test('the file has the magic, and holds none of the text, the title, the author or even the names of its entries in the clear', async () => {
  const { space, bookId } = book();
  const { data: plain } = rtbookFile(space, bookId);
  const file = path.join(tempDir(), 'b.rtbook');
  await exportProtectedRtbook(space, { id: bookId, file, password: PASSWORD });
  const bytes = fs.readFileSync(file);
  assert.deepEqual([...bytes.subarray(0, 4)], [...MAGIC]);
  assert.equal(bytes.subarray(0, 4).toString('latin1'), 'RTBK');
  assert.equal(bytes[0], 0x52);
  // The plain file gives away its entry names; the sealed one gives away nothing.
  assert.ok(has(plain, 'book.json'), 'the check can see what it looks for');
  const everything = [TITLE, 'Marmalade', 'Zephyrine', ...LINES, 'Odalys Fenwick', 'Harbour', 'The Wick Room', 'The Tide Table', 'book.json', 'format', 'sections', 'PK\u0003\u0004']; // the zip’s own four-byte start: two letters alone turn up by chance in random bytes
  for (const word of everything) assert.equal(has(bytes, word), false, `“${word}” is not in the sealed file`);
  // And the words really are inside it, so the check above isn't looking at an empty book.
  const inside = strFromU8(unzipSync(new Uint8Array(await open(PASSWORD, bytes)))['book.json']);
  for (const word of [TITLE, 'Odalys Fenwick', ...LINES]) assert.ok(inside.includes(word), word);
  assert.equal(has(bytes, PASSWORD), false);
});

test('the password is nowhere: not in any file, setting, line printed or error', async () => {
  const { root, space, bookId } = book();
  const out = tempDir();
  const watch = watchOutput();
  const errors = [];
  const shown = [];
  try {
    const file = path.join(out, 'Lighthouse.rtbook');
    await exportProtectedRtbook(space, { id: bookId, file, password: PASSWORD });
    // Every way it can fail, with the password in hand each time.
    const tries = [
      () => exportProtectedRtbook(space, { id: bookId, file: path.join(out, 'no', 'such', 'folder', 'x.rtbook'), password: PASSWORD }),
      () => exportProtectedRtbook(space, { id: 'not-a-book', file: path.join(out, 'y.rtbook'), password: PASSWORD }),
      () => exportProtectedRtbook(space, { id: bookId, file: path.join(out, 'z.rtbook'), password: PASSWORD.repeat(20) }),
      () => open(`${PASSWORD}x`, fs.readFileSync(file)),
      () => open(PASSWORD, Buffer.from('not a book at all')),
    ];
    for (const attempt of tries) {
      try { await attempt(); } catch (error) { errors.push(error); shown.push(error.message, String(error.stack || ''), JSON.stringify(Object.getOwnPropertyNames(error).map((name) => error[name]))); }
    }
  } finally {
    watch.stop();
  }
  assert.ok(errors.length >= 4, 'the failures really happened');
  for (const line of [...watch.seen, ...shown]) assert.equal(line.includes(PASSWORD), false);
  const files = [...everyFile(root), ...everyFile(out)];
  assert.ok(files.length > 3, 'the library, its settings and the exported file were all searched');
  for (const file of files) {
    assert.equal(has(fs.readFileSync(file), PASSWORD), false, `not in ${path.basename(file)}`);
    assert.equal(file.includes(PASSWORD), false);
  }
  // And nothing is left beside the file but the file.
  assert.deepEqual(fs.readdirSync(out), ['Lighthouse.rtbook']);
});

test('an empty password is refused in the piece’s words, and a long one in plain words, and nothing is written', async () => {
  const { space, bookId } = book();
  const folder = tempDir();
  const file = path.join(folder, 'c.rtbook');
  for (const empty of ['', undefined, null, 42, {}]) {
    await assert.rejects(exportProtectedRtbook(space, { id: bookId, file, password: empty }), (error) => error.code === 'empty_password' && error.message === FILE_WORDS.empty_password);
  }
  await assert.rejects(exportProtectedRtbook(space, { id: bookId, file, password: 'x'.repeat(MAX_PASSWORD + 1) }), /at most 256 characters/);
  // The longest allowed works, counted in characters and not in bytes.
  await exportProtectedRtbook(space, { id: bookId, file, password: '\u{1F511}'.repeat(MAX_PASSWORD) });
  assert.deepEqual(fs.readdirSync(folder), ['c.rtbook']);
  fs.rmSync(file);
  assert.deepEqual(fs.readdirSync(folder), []);
});

test('the file is written whole: a temporary name, then renamed, with the old file kept if it fails', async () => {
  const folder = tempDir();
  const file = path.join(folder, 'd.rtbook');
  fs.writeFileSync(file, 'the earlier file');
  writeWhole(file, Buffer.from('the new file'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'the new file');
  assert.deepEqual(fs.readdirSync(folder), ['d.rtbook'], 'no temporary file is left');

  // A name that can't be replaced (a folder is there): nothing is left behind and the folder is untouched.
  const taken = path.join(folder, 'taken.rtbook');
  fs.mkdirSync(taken);
  fs.writeFileSync(path.join(taken, 'keep.txt'), 'kept');
  assert.throws(() => writeWhole(taken, Buffer.from('x')));
  assert.deepEqual(fs.readdirSync(folder).sort(), ['d.rtbook', 'taken.rtbook']);
  assert.equal(fs.readFileSync(path.join(taken, 'keep.txt'), 'utf8'), 'kept');

  // A book that is refused leaves an earlier file as it was.
  const { space, bookId, first } = book();
  const earlier = path.join(folder, 'e.rtbook');
  fs.writeFileSync(earlier, 'an earlier sealed file');
  await assert.rejects(exportProtectedRtbook(space, { id: first, file: earlier, password: PASSWORD }), /Choose a book/);
  await assert.rejects(exportProtectedRtbook(space, { id: bookId, file: earlier, password: '' }), (error) => error.code === 'empty_password');
  assert.equal(fs.readFileSync(earlier, 'utf8'), 'an earlier sealed file');
  // The mode is private to the person until the rename.
  await exportProtectedRtbook(space, { id: bookId, file: earlier, password: PASSWORD });
  assert.equal(has(fs.readFileSync(earlier), 'an earlier'), false);
  assert.equal(fs.readFileSync(earlier).subarray(0, 4).toString(), 'RTBK');
});

test('a project with a password and a book with no chapters are still refused, protected or not', async () => {
  const { space, bookId } = book();
  const empty = space.addItem({ kind: 'book', parentId: space.outline().id, title: 'Empty Shelf' }).item.id;
  for (const chapter of space.outline().children.find((one) => one.id === empty).children) space.trashItem(chapter.id);
  const folder = tempDir();
  const file = path.join(folder, 'f.rtbook');
  assert.equal(checkRtbook(space, bookId), true);
  assert.throws(() => checkRtbook(space, empty), /no chapters yet/);
  await assert.rejects(exportProtectedRtbook(space, { id: empty, file, password: PASSWORD }), /no chapters yet/);

  const security = new Security({ workspace: space, trusted: new TrustedComputer(space.library.root, { available: () => false, seal: () => Buffer.alloc(0), open: () => '' }) });
  security.makeRecovery();
  await security.setPassword({ password: 'a long enough project password' });
  assert.equal(space.locked, true);
  assert.throws(() => checkRtbook(space, bookId), (error) => error.message === LOCKED_WORDS);
  await assert.rejects(exportProtectedRtbook(space, { id: bookId, file, password: PASSWORD }), (error) => error.message === LOCKED_WORDS);
  assert.throws(() => exportRtbook(space, { id: bookId, file }), (error) => error.message === LOCKED_WORDS);
  assert.deepEqual(fs.readdirSync(folder), []);
});

test('the plain export is as it was: the zip itself, with nothing added and nothing sealed', () => {
  const { space, bookId } = book();
  const file = path.join(tempDir(), 'g.rtbook');
  const done = exportRtbook(space, { id: bookId, file });
  assert.deepEqual(Object.keys(done), ['file', 'size'], 'the plain result has the shape it had');
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  assert.equal(has(bytes, 'RTBK'), false);
  assert.deepEqual(Object.keys(unzipSync(new Uint8Array(bytes))), ['book.json']);
  assert.equal(Buffer.compare(bytes, rtbookFile(space, bookId).data), 0);
});

test('the window, the menu, the channels and the help page say it', () => {
  const root = path.join(__dirname, '..', 'src');
  const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
  // The two choices and the words the owner chose.
  assert.equal(WORDS.ask, 'Protect this file with a password?');
  assert.equal(WORDS.plainNote, 'Anyone who has this file can read the book. Keep it out of synced folders and delete it when you are done.');
  assert.match(WORDS.protectNote, /RT Press will ask for this password/);
  assert.ok(WORDS.passwordNotes.some((note) => /RT Press will ask for this password/.test(note) && /forgotten password can’t be recovered/.test(note)));
  assert.ok(WORDS.passwordNotes.some((note) => /same as the book’s password, but it doesn’t have to be/.test(note)));
  assert.match(WORDS.savedProtected('T', 'F'), /RT Press will ask for this password.*forgotten password can’t be recovered/);
  assert.match(WORDS.savedPlain('T', 'F'), /Anyone who has this file can read the book\. Keep it out of synced folders and delete it when you are done\./);
  const dialog = read('renderer', 'rtbook-dialog.js');
  for (const id of ['rtbook-protect', 'rtbook-yes', 'rtbook-no', 'rtbook-password', 'rtbook-password-again', 'rtbook-save', 'rtbook-error']) assert.ok(dialog.includes(`'${id}'`), id);
  for (const key of ['ask', 'askNote', 'protectButton', 'protectNote', 'plainButton', 'plainNote', 'passwordTitle', 'passwordNotes', 'mismatch', 'saveButton']) assert.ok(dialog.includes(`WORDS.${key}`), key);
  assert.match(dialog, /type: 'password'/);
  assert.match(dialog, /autocomplete: 'off'/);
  assert.equal(/localStorage|sessionStorage|console\./.test(dialog), false, 'the password is never stored or logged');
  assert.match(read('renderer', 'writing-room.js'), /openRtbookExport\(\{ api: this\.api, book \}\)/);
  // The channels, and that a password is only used when it was asked for.
  assert.match(read('main', 'ipc.js'), /handle\('export:rtbook', busy\(\(input\) => runRtbook/);
  assert.match(read('main', 'ipc.js'), /handle\('export:rtbook-check'/);
  assert.match(read('main', 'preload.js'), /checkRtbook: \(input\) => call\('export:rtbook-check', input\)/);
  assert.match(read('main', 'ipc.js'), /const protect = input\?\.protect === true;/);
  assert.match(read('main', 'menu.js'), /label: 'Export for RT Press…'[^\n]*send\('export-rtbook'\)/);
  // The Help page.
  const help = HELP_TOPICS.find((topic) => topic.body.some((paragraph) => paragraph.includes('Export for RT Press')));
  const page = help.body.join(' ');
  assert.match(page, /Protect this file with a password\?/);
  assert.match(page, /RT Press will ask you for that password/);
  assert.match(page, /a forgotten password can’t be recovered/);
  assert.match(page, /same as the book’s password or a different one/);
  assert.match(page, /anyone who has it can read|can be read by anyone who has it/);
  assert.match(page, /synced folders/);
  assert.match(page, /A project with a password is never exported/);
  // The piece is the taken-in one, at the tag, and nothing here makes its own.
  const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'core.lock'), 'utf8'));
  assert.equal(lock.tag, 'v0.11.0');
  assert.ok(lock.pieces['book-file']);
  assert.match(read('main', 'export', 'rtbook.js'), /require\('\.\.\/core\/book-file\/book-file'\)/);
  assert.equal(/createCipheriv|scryptSync|crypto\.scrypt/.test(read('main', 'export', 'rtbook.js')), false, 'no sealing of its own');
});
