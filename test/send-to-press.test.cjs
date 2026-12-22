'use strict';
// Send to RT Press: the questions and the bundle they make, the file that is built, where the book was sent, and starting RT Press with
// a book. Every book here is made up, and RT Press is a stand-in.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { strFromU8, unzipSync } = require('fflate');
const { listCatalog } = require('../src/main/catalog');
const { pressQuestions, rtbookFile } = require('../src/main/export/rtbook');
const { launchInstalled } = require('../src/main/installed');
const { sendToFrom } = require('../src/main/launch-args');
const { LOCKED_WORDS } = require('../src/main/locked-words');
const { sendToPress, today } = require('../src/main/send-to-press');
const { Security } = require('../src/main/security');
const { Library } = require('../src/main/storage/library');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { STEPS } = require('../src/main/storage/schema');
const { Workspace } = require('../src/main/workspace');
const { applySend, bundleOf, cleanLayout, cleanSend, defaultSend, pagesWithWords } = require('../src/shared/bundle');
const { cleanSent, parseSent, storedEntry } = require('../src/shared/catalog');

const tempDirs = [];
const workspaces = [];
test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

const doc = (...content) => JSON.stringify({ type: 'doc', content });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', text: value }] });
const layout = { edition: 'paperback', trim: '5.5x8.5', paper: 'black-cream', bleed: false, chaptersStart: 'right', sceneBreak: '* * *', titlePage: true, contents: true };

// A made-up book: a prologue, a part with two chapters, and an epilogue.
function book() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-press-'));
  tempDirs.push(dir);
  const space = new Workspace(new Library(path.join(dir, 'library')));
  workspaces.push(space);
  const { id, outline } = space.createProject('The Tin Lighthouse');
  const bookId = outline.children[0].id;
  const first = outline.children[0].children[0].id;
  space.saveChapter({ id: first, title: 'Before the Lamp', body: doc(para('It began at dusk.')) });
  const part = space.addItem({ kind: 'part', parentId: bookId, title: 'Part One' }).item.id;
  const one = space.addItem({ kind: 'chapter', parentId: part, title: 'The Keeper' }).item.id;
  const two = space.addItem({ kind: 'chapter', parentId: part, title: 'The Storm' }).item.id;
  space.saveChapter({ id: one, title: 'The Keeper', body: doc(para('The keeper counted the steps.')) });
  space.saveChapter({ id: two, title: 'The Storm', body: doc(para('The storm came in.')) });
  const last = space.addItem({ kind: 'chapter', parentId: bookId, title: 'After the Lamp' }).item.id;
  space.saveChapter({ id: last, title: 'After the Lamp', body: doc(para('The lamp went out.')) });
  space.saveDetails({ id: bookId, details: { author: 'Ines Marsh', dedication: 'For the keeper.', acknowledgements: 'Thanks to the harbour.', aboutAuthor: 'Ines walks the coast.', copyrightHolder: 'Ines Marsh' } });
  return { space, projectId: id, bookId, ids: { first, part, one, two, last } };
}

const read = (data) => JSON.parse(strFromU8(unzipSync(new Uint8Array(data))['book.json']));

test('the pages offered are the ones with words, and the first answers are the usual ones', () => {
  assert.deepEqual(pagesWithWords({ dedication: 'For the keeper.', connect: '  ', copyrightYear: '2026' }), ['copyright', 'dedication']);
  assert.deepEqual(pagesWithWords({}), []);
  const answers = defaultSend([{ id: 'a' }, { id: 'b' }], { dedication: 'x', aboutAuthor: 'y', alsoBy: 'z' });
  assert.deepEqual(answers, {
    sections: [{ id: 'a', include: true, role: '' }, { id: 'b', include: true, role: '' }],
    partPages: true,
    front: ['dedication'],
    back: ['about-author', 'also-by'],
    layout: null,
  });
});

test('the answers from the window are checked again, and nothing odd gets through', () => {
  assert.throws(() => cleanSend(null), /weren’t understood/);
  assert.throws(() => cleanSend({ sections: 'x' }), /weren’t understood/);
  assert.throws(() => cleanSend({ sections: [], front: ['nonsense'] }), /isn’t known/);
  assert.throws(() => cleanSend({ sections: [], front: 'copyright' }), /must be a list/);
  const clean = cleanSend({ sections: [{ id: 'a', role: 'prologue' }, { id: 'a' }, { id: 'b', role: 'villain', include: false }, { id: 7 }], front: ['dedication', 'dedication'], back: [] });
  assert.deepEqual(clean.sections, [{ id: 'a', include: true, role: 'prologue' }, { id: 'b', include: false, role: '' }]);
  assert.deepEqual(clean.front, ['dedication']);
  assert.equal(clean.partPages, true);
  assert.equal(clean.layout, null);
});

test('the size and paper are all or nothing, and only from the lists', () => {
  assert.equal(cleanLayout(null), null);
  assert.equal(cleanLayout(layout).trim.height_in, 8.5);
  assert.equal(cleanLayout(layout).bookTheme, 'classic');
  assert.throws(() => cleanLayout({ ...layout, paper: 'gold-leaf' }), /weren’t understood/);
  assert.throws(() => cleanLayout({ ...layout, trim: '40x40' }), /weren’t understood/);
  assert.throws(() => cleanLayout({ ...layout, edition: 'scroll' }), /weren’t understood/);
  assert.throws(() => cleanLayout({ ...layout, sceneBreak: '' }), /1 to 20/);
  assert.throws(() => cleanLayout({ ...layout, sceneBreak: 'x'.repeat(21) }), /1 to 20/);
  assert.throws(() => cleanLayout('wide'), /weren’t understood/);
});

test('the questions show the book in order, with its words, and the pages that have words', () => {
  const { space, bookId, ids } = book();
  const questions = pressQuestions(space, bookId);
  assert.equal(questions.title, 'The Tin Lighthouse');
  assert.equal(questions.author, 'Ines Marsh');
  assert.equal(questions.hasParts, true);
  assert.equal(questions.hasCover, false);
  assert.deepEqual(questions.sections.map((one) => one.id), [ids.first, ids.part, ids.one, ids.two, ids.last]);
  assert.deepEqual(questions.sections.map((one) => one.type), ['chapter', 'part', 'chapter', 'chapter', 'chapter']);
  assert.equal(questions.chapters, 4);
  assert.ok(questions.words > 10);
  assert.deepEqual(questions.pages, ['copyright', 'dedication', 'acknowledgements', 'about-author']);
  assert.deepEqual(questions.answers.front, ['copyright', 'dedication']);
  assert.deepEqual(questions.answers.back, ['acknowledgements', 'about-author']);
  assert.equal(questions.answers.layout, null);
});

test('with no answers the file is the one Export for RT Press has always made', () => {
  const { space, bookId } = book();
  const plain = read(rtbookFile(space, bookId).data);
  assert.equal(plain.bundle, undefined);
  assert.equal(plain.sections.filter((one) => one.role).length, 0);
  assert.deepEqual(plain.sections.map((one) => one.type), ['chapter', 'part', 'chapter', 'chapter', 'chapter']);
});

test('the order, what stays behind, the roles and the bundle all come out in the file', () => {
  const { space, bookId, ids } = book();
  const send = {
    sections: [
      { id: ids.last, include: true, role: 'epilogue' },
      { id: ids.first, include: true, role: 'prologue' },
      { id: ids.part, include: true, role: '' },
      { id: ids.two, include: false, role: '' },
      { id: ids.one, include: true, role: '' },
    ],
    partPages: true,
    front: ['dedication'],
    back: ['about-author'],
    layout,
  };
  const json = read(rtbookFile(space, bookId, { send }).data);
  assert.deepEqual(json.sections.map((one) => one.id), [ids.last, ids.first, ids.part, ids.one]);
  assert.deepEqual(json.sections.map((one) => one.role ?? ''), ['epilogue', 'prologue', '', '']);
  assert.deepEqual(json.bundle, { version: 1, front: ['dedication'], back: ['about-author'], partPages: true, layout: cleanLayout(layout) });
  // The words of a chapter left behind are not in the file at all.
  assert.equal(JSON.stringify(json).includes('The storm came in.'), false);
});

test('no part pages leaves the part sections out and keeps every chapter, and no layout sends none', () => {
  const { space, bookId, ids } = book();
  const send = { sections: [], partPages: false, front: [], back: [], layout: null };
  const json = read(rtbookFile(space, bookId, { send }).data);
  assert.deepEqual(json.sections.map((one) => one.id), [ids.first, ids.one, ids.two, ids.last]);
  assert.equal(json.bundle.partPages, false);
  assert.equal('layout' in json.bundle, false);
});

test('a chapter the answers never name keeps its place at the end, so no words are lost', () => {
  const sections = [{ type: 'chapter', id: 'a' }, { type: 'chapter', id: 'b' }, { type: 'chapter', id: 'c' }];
  const out = applySend(sections, cleanSend({ sections: [{ id: 'c', include: true }, { id: 'zzz', include: true }] }));
  assert.deepEqual(out.map((one) => one.id), ['c', 'a', 'b']);
  assert.deepEqual(bundleOf({ front: [], back: [], partPages: true, layout: null }), { version: 1, front: [], back: [], partPages: true });
});

test('a book with every chapter left behind can’t be sent', () => {
  const { space, bookId, ids } = book();
  const send = { sections: [ids.first, ids.one, ids.two, ids.last].map((id) => ({ id, include: false })), partPages: true, front: [], back: [], layout: null };
  assert.throws(() => rtbookFile(space, bookId, { send }), /no chapters/);
});

test('a project with a password is refused before anything is asked or built', async () => {
  const { space, bookId } = book();
  const security = new Security({ workspace: space, trusted: new TrustedComputer(space.library.root, { available: () => false, seal: () => Buffer.alloc(0), open: () => '' }) });
  security.makeRecovery();
  await security.setPassword({ password: 'a long enough password' });
  assert.equal(space.locked, true);
  assert.throws(() => pressQuestions(space, bookId), new RegExp(LOCKED_WORDS.slice(0, 20)));
  assert.throws(() => rtbookFile(space, bookId, { send: { sections: [] } }), new RegExp(LOCKED_WORDS.slice(0, 20)));
});

test('where a book was sent is kept, newest last, and holds nothing but what the app wrote', () => {
  assert.deepEqual(cleanSent([{ to: 'RT Press', day: '2026-12-22', how: 'link', opened: true }]), [{ to: 'RT Press', day: '2026-12-22', how: 'link', opened: true }]);
  assert.deepEqual(cleanSent([{ to: 'Elsewhere', day: '2026-12-22', how: 'link' }, { to: 'RT Press', day: 'today', how: 'link' }, { to: 'RT Press', day: '2026-12-22', how: 'carrier pigeon' }, null]), []);
  assert.equal(cleanSent([{ to: 'RT Press', day: '2026-12-22', how: 'start' }])[0].opened, null);
  const many = Array.from({ length: 80 }, (_, index) => ({ to: 'RT Press', day: '2026-12-22', how: 'file', opened: index % 2 === 0 }));
  assert.equal(cleanSent(many).length, 50);
  assert.deepEqual(parseSent(storedEntry({ sent: [{ to: 'RT Press', day: '2026-12-22', how: 'start' }] })), [{ to: 'RT Press', day: '2026-12-22', how: 'start', opened: null }]);
  assert.equal(storedEntry({ sent: [] }), '');
});

test('a send that reaches RT Press is written down, with the day, and the rest of the catalog is left alone', async () => {
  const { space, projectId, bookId } = book();
  const edition = { format: 'Paperback', name: '', date: '2026-03-04', links: [] };
  space.project.putItem({ id: bookId, catalog: storedEntry({ status: 'finished', editions: [edition], todos: [{ id: 't1', text: 'Check the tide', done: false, day: '' }] }) });
  const linking = { sendToPress: async ({ data, title }) => { assert.ok(data.length > 100); assert.equal(title, 'The Tin Lighthouse'); return { how: 'link', opened: true }; } };
  const answer = await sendToPress(space, linking, { id: bookId, send: null }, { now: new Date(2026, 11, 22) });
  assert.deepEqual(answer, { sent: true, how: 'link', opened: true });
  const [listed] = listCatalog(space).find((project) => project.id === projectId).books;
  assert.deepEqual(listed.sent, [{ to: 'RT Press', day: '2026-12-22', how: 'link', opened: true }]);
  assert.equal(listed.status, 'finished');
  assert.deepEqual(listed.editions, [edition]);
  assert.equal(listed.todos.length, 1);
  assert.equal(today(new Date(2027, 0, 5)), '2027-01-05');
});

test('Not now, or no RT Press, sends nothing and writes nothing down', async () => {
  const { space, projectId, bookId } = book();
  const declined = await sendToPress(space, { sendToPress: async () => ({ how: 'link', opened: false }) }, { id: bookId });
  assert.equal(declined.sent, false);
  assert.equal(declined.reason, 'declined');
  const missing = await sendToPress(space, { sendToPress: async () => { throw Object.assign(new Error('RT Press isn’t on this computer.'), { code: 'not_installed' }); } }, { id: bookId });
  assert.deepEqual([missing.sent, missing.reason], [false, 'not_installed']);
  assert.deepEqual(listCatalog(space).find((project) => project.id === projectId).books[0].sent, []);
  // Anything else that goes wrong is a real error, not an answer.
  await assert.rejects(sendToPress(space, { sendToPress: async () => { throw new Error('disk on fire'); } }, { id: bookId }), /disk on fire/);
});

test('a book started in RT Press is started with its path as the only argument, and only a real .rtbook on this computer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-start-'));
  tempDirs.push(dir);
  const program = path.join(dir, process.platform === 'win32' ? 'press.exe' : 'press');
  fs.writeFileSync(program, '', { mode: 0o755 });
  const file = path.join(dir, 'The Tin Lighthouse.rtbook');
  fs.writeFileSync(file, 'x');
  const entry = { id: 'rt-press', name: 'RT Press', known: true, launch: program };
  const calls = [];
  const start = (command, args, options) => { calls.push({ command, args, options }); return { unref() {} }; };
  launchInstalled(entry, { openFile: file, start, platform: process.platform === 'darwin' ? 'linux' : process.platform });
  assert.deepEqual(calls[0].args, [file]);
  assert.equal(calls[0].options.shell, false);
  for (const bad of ['relative.rtbook', path.join(dir, 'book.txt'), path.join(dir, 'missing.rtbook'), '\\\\server\\share\\a.rtbook', 'https://example.com/a.rtbook']) {
    assert.throws(() => launchInstalled(entry, { openFile: bad, start }), /can’t be opened/);
  }
  assert.throws(() => launchInstalled(entry, { openFile: file, linkAll: 'rt-story-tracker', start }), /can’t be opened/);
  assert.equal(calls.length, 1);
});

test('step 16 is there, and 4.0.2 won’t open a project once it has run', () => {
  assert.ok(STEPS.at(-1).version >= 16);
  assert.equal(STEPS.at(-1).up.length, 0);
});

test('RT Press can ask for a book with one exact argument, and nothing else is read', () => {
  assert.equal(sendToFrom(['app', '--send-to=rt-press']), 'rt-press');
  assert.equal(sendToFrom(['app', 'x.rtstory', '--send-to=rt-press']), 'rt-press');
  for (const bad of ['--send-to=rt-markdown-reader', '--send-to=', '--send-to=rt-press ', '--send-to=RT-PRESS', '--send-to=rt-press;calc', '--send-to', 'rt-press']) {
    assert.equal(sendToFrom(['app', bad]), null, bad);
  }
  assert.equal(sendToFrom(undefined), null);
  assert.equal(sendToFrom([42, null]), null);
});
