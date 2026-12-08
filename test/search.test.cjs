'use strict';
// 3.15.1: one search for the whole project, and Check links. Every name and page here is made up.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { checkLinks, fixLink, mentionsWithWords } = require('../src/main/check-links');
const { readPdfWords, searchProject } = require('../src/main/search');
const { mentionsIn, plainText } = require('../src/shared/text');

const spaces = [];
const folders = [];
after(() => {
  for (const space of spaces) space.closeProject();
  for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true });
});

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-search-'));
  folders.push(dir);
  const space = new Workspace(new Library(path.join(dir, 'library')));
  spaces.push(space);
  space.createProject('Tide Book');
  return { space, records: space.records, dir };
}

const text = (words, id) => ({ type: 'text', text: words, ...(id ? { marks: [{ type: 'mention', attrs: { id } }] } : {}) });
const page = (...parts) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: parts.map((part) => (typeof part === 'string' ? text(part) : part)) }] });

function chapterOf(space, title, body) {
  const book = space.outline().children[0] ?? space.project.addItem({ kind: 'book', parentId: space.project.id, title: 'Tide Book' });
  const chapter = space.project.addItem({ kind: 'chapter', parentId: book.id, title });
  space.project.putItem({ id: chapter.id, body });
  return chapter.id;
}

async function pdf(dir, name, line) {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.addPage().drawText(line, { x: 50, y: 700, size: 12, font });
  const file = path.join(dir, name);
  fs.writeFileSync(file, await document.save());
  return file;
}

test('one search finds a planted fact in each kind of thing, grouped by what it is', async () => {
  const { space, records, dir } = project();
  chapterOf(space, 'The crossing', page('The heron waits by the ferry.'));
  for (const id of ['lore', 'idea', 'word']) records.applyTemplate(id);
  const kind = (purpose) => records.kindFor(purpose).id;
  records.create({ typeId: kind('lore'), title: 'River law', notes: page('No heron may be harmed.') });
  records.create({ typeId: kind('idea'), title: 'A heron that talks' });
  records.create({ typeId: kind('word'), title: 'Skarn', values: { [records.overview().types.find((type) => type.purpose === 'word').parts.meaning]: 'A young heron.' } });
  const people = records.createType({ title: 'People', fields: [{ name: 'Keeps', kind: 'text' }, { name: 'Alive', kind: 'yesno' }], versioning: true });
  const ada = records.create({ typeId: people.id, title: 'Ada Fenn', values: { [people.fields[0].id]: 'a tame heron' }, notes: page('Secretly fears every heron.') });
  records.save({ id: ada.id, printNotes: page('Feeds the heron.') });
  await space.addAttachments({ parentId: space.outline().children[0].id, files: [await pdf(dir, 'birds.pdf', 'The grey heron nests high.')] });

  const found = await searchProject(space, { query: 'HERON' });
  assert.deepEqual(found.groups.map((group) => group.title), ['Chapters', 'Lore', 'Idea', 'Word', 'People', 'PDFs']);
  assert.equal(found.places, 6);
  assert.equal(found.unread, 0);
  const [person] = found.groups[4].results;
  assert.equal(person.count, 3, 'a field, the notes for print and the author-only notes');
  assert.deepEqual(person.where, { part: 'field', fieldId: people.fields[0].id, fieldName: 'Keeps' });
  assert.deepEqual(found.groups[2].results[0].where, { part: 'name' });
  const [file] = found.groups[5].results;
  assert.equal(file.context, 'Tide Book');
  assert.match((await readPdfWords(space, { id: file.id, query: 'heron' })).text, /grey heron nests/);

  assert.equal((await searchProject(space, { query: 'HERON', matchCase: true })).places, 0);
  assert.equal((await searchProject(space, { query: 'hero', wholeWord: true })).places, 0, 'the same rules as Find');
  assert.equal((await searchProject(space, { query: '  ' })).places, 0);
});

test('the Trash isn’t searched, and neither is a link to something in it', async () => {
  const { space, records, dir } = project();
  const chapter = chapterOf(space, 'Gone soon', page('An otter.'));
  const kind = records.createType({ title: 'Things', fields: [{ name: 'With', kind: 'link' }] });
  const otter = records.create({ typeId: kind.id, title: 'Otter' });
  records.create({ typeId: kind.id, title: 'Net', values: { [kind.fields[0].id]: [otter.id] } });
  await space.addAttachments({ parentId: space.outline().children[0].id, files: [await pdf(dir, 'otter.pdf', 'otter')] });
  assert.equal((await searchProject(space, { query: 'otter' })).places, 4);
  space.project.trashItem(otter.id);
  space.project.trashItem(chapter);
  space.project.trashItem(space.project.itemsOfKind('attachment')[0].id);
  assert.equal((await searchProject(space, { query: 'otter' })).places, 0);
});

test('a PDF that can’t be read is counted, and a search stops if the project is left', async () => {
  const { space, dir } = project();
  const broken = path.join(dir, 'broken.pdf');
  fs.writeFileSync(broken, 'not a pdf at all');
  await space.addAttachments({ parentId: space.project.id, files: [broken] });
  assert.equal((await searchProject(space, { query: 'anything' })).unread, 1);
  const running = searchProject(space, { query: 'anything' });
  space.closeProject();
  await assert.rejects(running, /closed/);
});

test('an @ split by bold is one place, and its words are read whole', () => {
  const body = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [text('Old ', 'a'), { type: 'text', text: 'Maud', marks: [{ type: 'bold' }, { type: 'mention', attrs: { id: 'a' } }] }, text(' and '), text('Maud', 'a')] }] });
  assert.deepEqual([...mentionsWithWords(body)], [['a', { words: 'Old Maud', places: 2 }]]);
});

function broken() {
  const { space, records } = project();
  const kind = records.createType({ title: 'People', fields: [{ name: 'Friend', kind: 'link' }, { name: 'Others', kind: 'link', many: true }] });
  const [friend, others] = kind.fields.map((field) => field.id);
  const make = (title, values, notes) => records.create({ typeId: kind.id, title, values, notes });
  const trashed = make('Bram');
  const gone = make('Cole');
  const spare = make('Dilys');
  const ada = make('Ada', { [friend]: [trashed.id], [others]: [gone.id, spare.id] }, page('Met ', text('Cole', gone.id), ' once.'));
  const chapter = chapterOf(space, 'One', page(text('Bram', trashed.id), ' and ', text('Cole', gone.id), ' and ', text('Dilys', spare.id), '.'));
  space.project.trashItem(trashed.id);
  space.project.removeItem(gone.id);
  const find = (sourceId, targetId, part) => checkLinks(space).broken.find((link) => link.sourceId === sourceId && link.targetId === targetId && link.part === part);
  return { space, records, kind, friend, others, trashed, gone, spare, ada, chapter, find };
}

test('Check links lists every @ and link field that points at the Trash or at nothing, even with no row in the table of links', () => {
  const { space, chapter, ada, trashed, gone, find } = broken();
  assert.equal(space.project.linksTo(gone.id).length, 0, 'removing for good took the rows');
  const list = checkLinks(space).broken;
  assert.equal(list.length, 5);
  assert.deepEqual([find(chapter, trashed.id, 'text').state, find(chapter, trashed.id, 'text').targetTitle], ['trash', 'Bram']);
  assert.deepEqual([find(chapter, gone.id, 'text').state, find(chapter, gone.id, 'text').words], ['gone', 'Cole']);
  assert.equal(find(ada.id, gone.id, 'field').fieldName, 'Others');
  assert.equal(find(ada.id, gone.id, 'notes').words, 'Cole');
});

test('dropping a link keeps the words, keeps the other links and keeps the chapter as it was', () => {
  const { space, chapter, ada, others, gone, spare, trashed, find } = broken();
  fixLink(space, { action: 'drop', ...find(chapter, gone.id, 'text') });
  const after = space.project.getItem(chapter).body;
  assert.equal(plainText(after), 'Bram and Cole and Dilys.');
  assert.deepEqual(mentionsIn(after).sort(), [spare.id, trashed.id].sort());
  assert.equal(space.project.listVersions(chapter)[0].reason, 'links');
  fixLink(space, { action: 'drop', ...find(ada.id, gone.id, 'field') });
  assert.deepEqual(JSON.parse(space.project.getItem(ada.id).details).values[others], [spare.id]);
  assert.equal(checkLinks(space).broken.length, 3);
});

test('a link can point somewhere else, and the record it points at then lists it', () => {
  const { space, records, chapter, ada, friend, trashed, spare, find } = broken();
  fixLink(space, { action: 'point', ...find(chapter, trashed.id, 'text'), to: spare.id });
  assert.deepEqual(mentionsIn(space.project.getItem(chapter).body).includes(trashed.id), false);
  fixLink(space, { action: 'point', ...find(ada.id, trashed.id, 'field'), to: spare.id });
  assert.deepEqual(records.get(ada.id).record.values[friend], [spare.id]);
  assert.ok(records.backlinks(spare.id).some((link) => link.id === chapter));
  assert.throws(() => fixLink(space, { action: 'point', ...find(ada.id, checkLinks(space).broken.find((link) => link.part === 'notes').targetId, 'notes'), to: ada.id }), /itself/);
  assert.throws(() => fixLink(space, { action: 'point', sourceId: chapter, part: 'text', targetId: trashed.id, to: trashed.id }), /Trash/);
});

test('putting a record back mends its links, with its kind if that’s in the Trash too', () => {
  const { space, kind, trashed, find, chapter } = broken();
  space.project.trashItem(kind.id);
  assert.equal(find(chapter, trashed.id, 'text').kindTrashed, 'People');
  fixLink(space, { action: 'restore', targetId: trashed.id });
  assert.equal(find(chapter, trashed.id, 'text'), undefined);
  assert.throws(() => fixLink(space, { action: 'restore', targetId: 'nothing' }), /gone for good/);
});

test('a record under canon lock changes only with a yes', () => {
  const { space, records, ada, gone, find } = broken();
  records.save({ id: ada.id, locked: true });
  const link = find(ada.id, gone.id, 'notes');
  assert.equal(link.locked, true);
  assert.throws(() => fixLink(space, { action: 'drop', ...link }), /Canon lock/);
  fixLink(space, { action: 'drop', ...link, confirmLocked: true });
  assert.equal(find(ada.id, gone.id, 'notes'), undefined);
});
