'use strict';
// 3.15.2: research sources with their pictures and PDFs, and moving web clips that were filed as chapters. Every name and page
// here is made up.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { checkLinks } = require('../src/main/check-links');
const { ClaudeAccess } = require('../src/main/claude/access');
const { Changes } = require('../src/main/claude/changes');
const { createTools } = require('../src/main/claude/tools');
const { exportEverything } = require('../src/main/export');
const { Files } = require('../src/main/files');
const { fileSource, filedClips, moveClips, sourceFiles } = require('../src/main/research');
const { searchProject } = require('../src/main/search');
const { Security } = require('../src/main/security');
const { migrate } = require('../src/main/storage/database');
const { Library } = require('../src/main/storage/library');
const { STEPS } = require('../src/main/storage/schema');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { Workspace } = require('../src/main/workspace');

const spaces = [];
const folders = [];
after(() => {
  for (const space of spaces) space.closeProject();
  for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function temporary() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-research-'));
  folders.push(dir);
  return dir;
}

function project() {
  const dir = temporary();
  const space = new Workspace(new Library(path.join(dir, 'library')));
  spaces.push(space);
  const { id } = space.createProject('Tide Book');
  return { space, records: space.records, dir, id, bookId: space.outline().children[0].id };
}

async function pdf(dir, name, line) {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.addPage().drawText(line, { x: 50, y: 700, size: 12, font });
  const file = path.join(dir, name);
  fs.writeFileSync(file, await document.save());
  return file;
}

const source = (records, title = 'Tide tables') => fileSource(records, { title, source: { source_url: 'https://example.com/tides' }, blocks: [] });
const found = async (space, query) => (await searchProject(space, { query })).groups.flatMap((group) => group.results);
const wordRows = (space) => space.project.db.prepare('SELECT count(*) AS n FROM file_words').get().n;
const paragraph = (words, marks) => ({ type: 'paragraph', content: [{ type: 'text', text: words, ...(marks ? { marks } : {}) }] });
const chapter = (space, bookId, title, blocks) => {
  const made = space.project.addItem({ kind: 'chapter', parentId: bookId, title });
  space.project.putItem({ id: made.id, body: JSON.stringify({ type: 'doc', content: blocks }) });
  return made.id;
};
const fieldValue = (records, id, name) => {
  const { type, record } = records.get(id);
  return record.values[type.fields.find((field) => field.name === name).id];
};

test('the ready-made Research kind has its fields, and a project has one', () => {
  const { records } = project();
  records.applyTemplate('research');
  records.applyTemplate('research');
  const kinds = records.overview().types;
  assert.equal(kinds.length, 1);
  assert.equal(kinds[0].purpose, 'research');
  assert.deepEqual(kinds[0].fields.map((field) => field.name), ['Web address', 'Source title', 'Author', 'Date', 'Date read', 'Category', 'Tags', 'For', 'For series or books', 'Kind of source', 'Editors', 'Where it appeared', 'Volume', 'Issue', 'Pages', 'Publisher', 'Place published', 'Edition', 'DOI']);
});

test('a source keeps pictures and PDFs, encrypted, and no other kind of record does', async () => {
  const { space, records, dir } = project();
  const made = source(records);
  const file = await pdf(dir, 'Harbour survey.pdf', 'The sluice gate was rebuilt in the year of the long frost.');
  assert.equal(await space.addAttachments({ parentId: made.id, files: [file] }), 1);
  assert.deepEqual(sourceFiles(space, made.id).map((one) => [one.name, one.ownerKind, one.look]), [['Harbour survey.pdf', 'record', 'text']]);
  const stored = fs.readdirSync(path.join(space.project.attachments.dir)).map((name) => fs.readFileSync(path.join(space.project.attachments.dir, name)));
  assert.equal(stored.some((data) => data.includes('%PDF')), false);

  const idea = records.jotIdea({ title: 'A ferry', text: 'Words.' });
  await assert.rejects(space.addAttachments({ parentId: idea.id, files: [file] }), /research source/);
  assert.deepEqual(sourceFiles(space, idea.id), []);
});

test('One search finds a PDF’s words under its source, keeps them in the project, and lets them go with the file', async () => {
  const { space, records, dir, id } = project();
  const made = source(records);
  await space.addAttachments({ parentId: made.id, files: [await pdf(dir, 'Survey.pdf', 'Seventeen eels live under the weir.')] });
  assert.equal(wordRows(space), 0);
  const [hit] = (await found(space, 'seventeen eels')).filter((one) => one.kind === 'pdf');
  assert.deepEqual([hit.title, hit.context], ['Survey.pdf', 'Tide tables']);
  assert.equal(wordRows(space), 1);

  // Opened again, the words come from the database: the file isn't read.
  space.closeProject();
  space.openProject(id);
  space.project.attachments.read = () => { throw new Error('The file was read again.'); };
  assert.equal((await found(space, 'seventeen eels')).length, 1);
  delete space.project.attachments.read;

  const [kept] = sourceFiles(space, made.id);
  space.trashItem(kept.id);
  assert.equal((await found(space, 'seventeen eels')).length, 0, 'the Trash isn’t searched');
  space.project.removeItem(kept.id);
  space.project.tidy();
  assert.equal(wordRows(space), 0, 'no words left behind');
});

test('a source in the Trash hides its files, brings them back, and Check links sees what it points at', async () => {
  const { space, records, dir } = project();
  const kind = records.createType({ title: 'Place', fields: [] });
  const place = records.create({ typeId: kind.id, title: 'Ashen Ford' });
  const made = source(records);
  const type = records.get(made.id).type;
  records.save({ id: made.id, values: { [type.fields.find((field) => field.name === 'For').id]: [place.id] } });
  assert.ok(records.backlinks(place.id).some((link) => link.title === 'Tide tables'), 'linked both ways');
  await space.addAttachments({ parentId: made.id, files: [await pdf(dir, 'Map.pdf', 'A ford.')] });

  space.trashItem(place.id);
  assert.match(JSON.stringify(checkLinks(space)), /Tide tables/);
  space.trashItem(made.id);
  assert.deepEqual(space.project.listAttachments(space.project.id), []);
  space.restoreItem(made.id);
  assert.equal(sourceFiles(space, made.id).length, 1);
});

test('the files view knows a file can belong to a source, and moves files there and back', async () => {
  const { space, records, dir, bookId } = project();
  const made = source(records);
  const locked = source(records, 'Settled');
  records.save({ id: locked.id, locked: true });
  await space.addAttachments({ parentId: bookId, files: [await pdf(dir, 'Loose.pdf', 'Loose.')] });
  const files = new Files(space);
  const listed = files.list(space.project.id);
  assert.deepEqual(listed.places.filter((place) => place.kind === 'record').map((place) => place.title), ['Tide tables'], 'one under canon lock is not offered');
  const [loose] = listed.files;
  files.move([loose.id], made.id);
  assert.deepEqual(files.list(space.project.id).files.map((file) => [file.owner, file.ownerKind]), [['Tide tables', 'record']]);
  files.move([loose.id], bookId);
  assert.equal(sourceFiles(space, made.id).length, 0);
  const idea = records.jotIdea({ title: 'A ferry', text: 'Words.' });
  assert.throws(() => files.move([loose.id], idea.id), /can't be moved/);
});

test('export, a project file and a new password all carry a source with its files', async () => {
  const { space, records, dir, id } = project();
  const made = source(records);
  await space.addAttachments({ parentId: made.id, files: [await pdf(dir, 'Survey.pdf', 'Seventeen eels live under the weir.')] });
  await found(space, 'eels');

  const out = temporary();
  const { folder } = await exportEverything(space.project, out);
  assert.ok(fs.existsSync(path.join(folder, 'attachments', 'Tide tables', 'Survey.pdf')));
  assert.match(fs.readFileSync(path.join(folder, 'Records', 'Research', 'Tide tables.md'), 'utf8'), /https:\/\/example\.com\/tides/);

  const packed = path.join(dir, 'packed.rtproject');
  space.packProject(id, packed);
  const elsewhere = new Workspace(new Library(temporary()));
  spaces.push(elsewhere);
  const imported = elsewhere.importProject(packed);
  elsewhere.openProject(imported.id ?? id);
  assert.equal(sourceFiles(elsewhere, made.id).length, 1);
  assert.equal((await found(elsewhere, 'seventeen eels')).length, 1);

  // A new password moves the files to new names, and the words are still theirs.
  const security = new Security({ workspace: space, trusted: new TrustedComputer(path.join(dir, 'library'), { available: () => false }) });
  security.makeRecovery();
  await security.setPassword({ password: 'a long enough password' });
  assert.equal((await found(space, 'seventeen eels')).length, 1);
  assert.equal(wordRows(space), 1);
});

test('Claude reads a source like any record, and never its files', async () => {
  const { space, records, dir } = project();
  const made = source(records);
  await space.addAttachments({ parentId: made.id, files: [await pdf(dir, 'Private survey.pdf', 'Seventeen eels live under the weir.')] });
  const access = new ClaudeAccess(path.join(dir, 'claude.json'));
  access.setOn(true);
  access.setLevel(space, 'read');
  const call = createTools({ space: () => space, access, changes: new Changes(() => space), hold: async () => () => {}, tell: () => {} });
  const answer = JSON.stringify([await call('get_record', { record_id: made.id }), await call('search', { query: 'eels' })]);
  assert.match(answer, /example\.com\/tides/);
  assert.equal(/Private survey|Seventeen eels/.test(answer), false);
});

test('filed clips are offered, only the ticked ones move, and their chapters go to the Trash', async () => {
  const { space, records, dir, bookId } = project();
  const shelf = space.project.addItem({ kind: 'book', parentId: space.project.id, title: 'Research' }).id;
  const lines = ['source_url: https://example.com/weirs', 'source_title: On weirs', 'source_author: A. Reeve', 'accessed: 2026-11-18', 'category: science', 'tags: water, stone'];
  const clip = chapter(space, shelf, 'Weirs', [...lines.map((line) => paragraph(line)), { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Stone' }] }, paragraph('A weir holds water.', [{ type: 'highlight', attrs: { color: '#ffee00' } }])]);
  space.addComment({ chapterId: clip, text: 'Check this.' });
  const own = chapter(space, shelf, 'My thoughts', [paragraph('Nothing sourced here.')]);
  const elsewhere = chapter(space, bookId, 'Strayed', [paragraph('source_url: https://example.com/eels'), paragraph('Eels.')]);
  chapter(space, bookId, 'A real chapter', [paragraph('category: the ferryman had none.')]);
  await space.addAttachments({ parentId: clip, files: [await pdf(dir, 'Figure.pdf', 'Figure.')] });

  const offered = filedClips(space);
  assert.deepEqual(offered.map((one) => one.title).sort(), ['My thoughts', 'Strayed', 'Weirs']);
  assert.deepEqual(offered.find((one) => one.id === clip).stays, ['comments', 'highlighting and letter colours']);
  assert.equal(records.overview().types.length, 0, 'looking changes nothing');
  assert.throws(() => moveClips(space, []), /Look at the list again/);
  assert.throws(() => moveClips(space, [clip, 'no-such-chapter']), /Look at the list again/);

  const wordsBefore = space.outline().words;
  assert.equal(moveClips(space, [clip, elsewhere]).moved, 2);
  assert.ok(space.outline().words < wordsBefore, 'source words stop counting toward a book');
  assert.deepEqual(space.listTrash().map((item) => item.title).sort(), ['Strayed', 'Weirs']);
  assert.equal(space.project.getItem(own).trashedAt, null);

  const type = records.overview().types.find((one) => one.purpose === 'research');
  const rows = records.list(type.id).records;
  const weirs = rows.find((row) => row.title === 'Weirs');
  assert.equal(fieldValue(records, weirs.id, 'Author'), 'A. Reeve');
  assert.equal(fieldValue(records, weirs.id, 'Category'), 'Science');
  assert.deepEqual(fieldValue(records, weirs.id, 'Tags'), ['water', 'stone']);
  assert.equal(fieldValue(records, weirs.id, 'For series or books'), undefined, 'the Research shelf is not a book it is about');
  assert.deepEqual(fieldValue(records, rows.find((row) => row.title === 'Strayed').id, 'For series or books'), [bookId]);
  const notes = records.get(weirs.id).notes;
  assert.match(notes, /A weir holds water\./);
  assert.equal(/highlight|source_url|"level":1/.test(notes), false, 'notes get only what they can hold');
  assert.deepEqual(sourceFiles(space, weirs.id).map((file) => file.name), ['Figure.pdf']);

  // The chapter can still be brought back whole.
  space.restoreItem(clip);
  assert.match(space.loadChapter(clip).body, /highlight/);
});

test('3.15.1 and earlier won’t open a project once this has, and a copy from before is kept', () => {
  const { space, id, dir } = project();
  const { file } = space.project;
  const as3151 = STEPS.filter((step) => step.version <= 11);
  assert.throws(() => migrate(space.project.db, file, { steps: as3151 }), /saved by a newer version/);
  // As 3.15.1 left it: step 11, and no table for words.
  space.project.db.exec('DROP TABLE file_words; PRAGMA user_version = 11');
  space.closeProject();
  space.openProject(id);
  assert.equal(space.project.db.pragma('user_version', { simple: true }), STEPS.at(-1).version);
  assert.ok(fs.readdirSync(path.join(space.library.projectDir(id), 'backups')).some((name) => name.startsWith('before-step-12-')));
});
