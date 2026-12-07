'use strict';
// Bringing a Notion export in. The export here is made up, in the shapes Notion is understood to use: no real one has been seen.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { RecordImporter, splitNames } = require('../src/main/records-import');
const { databases, idOfTarget, parseRelation, readPage } = require('../src/main/notion-export');
const { parseRecord } = require('../src/shared/records');
const { plainText } = require('../src/shared/text');

const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-notion-'));
  tempDirs.push(dir);
  return dir;
};

function project() {
  const space = new Workspace(new Library(path.join(temp(), 'library')));
  workspaces.push(space);
  space.createProject('A Book');
  return { space, records: space.records };
}

const id = (n) => n.toString(16).padStart(32, '0');
const encoded = (folder, name, n) => `${encodeURIComponent(folder)}/${encodeURIComponent(`${name} ${id(n)}`)}.md`;
const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
const csv = (rows) => `﻿${rows.map((row) => row.map(quote).join(',')).join('\r\n')}\r\n`;

function write(dir, file, text) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}

// A page as Notion writes it: the title, the properties, then whatever's on the page.
const page = (title, properties, body = '') => `# ${title}\n\n${properties.map(([key, value]) => `${key}: ${value}`).join('\n')}\n\n${body}`;

function database(dir, name, n, headers, rows, { all = true, folder = name } = {}) {
  const table = csv([headers, ...rows.map((row) => row.cells)]);
  write(dir, `${name} ${id(n)}.csv`, all ? csv([headers, rows[0].cells]) : table);
  if (all) write(dir, `${name} ${id(n)}_all.csv`, table);
  for (const row of rows) {
    const properties = headers.slice(1).map((header, at) => [header, row.cells[at + 1]]).filter(([, value]) => value);
    write(dir, `${folder}/${row.cells[0].replace(/[\\/:]/g, ' ')} ${id(row.page)}.md`, page(row.cells[0], properties, row.body));
  }
}

const AT = 'Places';
const places = (dir, options) =>
  database(dir, AT, 1000, ['Name', 'Parent', 'Founded'], [
    { page: 1, cells: ['The Reach', '', ''] },
    { page: 2, cells: ['Harbour, Old Town', `The Reach (${encoded(AT, 'The Reach', 1)})`, '12 AF'], body: 'Fish and rope.' },
    { page: 3, cells: ['Mill', `The Reach (https://www.notion.so/The-Reach-${id(1)}?pvs=21)`, 'long ago'] },
    { page: 4, cells: ['Mill', `Harbour, Old Town (${encoded(AT, 'Harbour, Old Town', 2)})`, ''] },
  ], options);

const names = (records, type) => records.list(type).records.map((record) => record.title);
const mapping = (preview) => preview.columns.map(({ label, target }) => ({ label, target }));
const byName = (records, type, name) => records.list(type).records.filter((record) => record.title === name);
const field = (type, name) => type.fields.find((one) => one.name === name);

const OWN = { preset: 'own', eras: [{ id: 'bf', name: 'Before', short: 'BF', down: true }, { id: 'af', name: 'After', short: 'AF' }], months: [{ id: 'fr', name: 'Frostmonth', days: 40 }] };

test('relations are read from web addresses and from paths, commas and brackets in names and all', () => {
  assert.deepEqual(parseRelation(`Pim (https://www.notion.so/Pim-${id(1)}), Wren (https://www.notion.so/team/Wren-${id(2)}?pvs=4)`), { links: [{ name: 'Pim', id: id(1) }, { name: 'Wren', id: id(2) }], rest: '' });
  assert.deepEqual(parseRelation(`Hall (east) (Places/Hall%20(east)%20${id(3)}.md), Quay, North (../Places/Quay%2C%20North%20${id(4)}.md)`).links, [{ name: 'Hall (east)', id: id(3) }, { name: 'Quay, North', id: id(4) }]);
  assert.equal(parseRelation(`Pim (Places/Pim%20${id(5)}.md), Someone else`).rest, 'Someone else');
  assert.equal(parseRelation('The Hall (east wing)'), null);
  assert.equal(parseRelation('Pim, Wren'), null);
  const dashed = '01234567-89ab-cdef-0123-456789abcdef';
  assert.equal(idOfTarget(`https://www.notion.so/x/${dashed}`), dashed.replaceAll('-', ''));
  assert.equal(idOfTarget(`https://www.notion.so/Board-${id(9)}?p=${id(8)}&pm=s`), id(8));
});

test('names written together are told apart by trying the whole first', () => {
  const known = new Set(['smith, john', 'mary', 'a, b']);
  const split = (text) => splitNames(text, (name) => known.has(name.toLowerCase()));
  assert.deepEqual(split('Smith, John'), ['Smith, John']);
  assert.deepEqual(split('Smith, John, Mary'), ['Smith, John', 'Mary']);
  assert.deepEqual(split('Mary; A, B'), ['Mary', 'A, B']);
  assert.deepEqual(split('Pim, Wren'), ['Pim', 'Wren']);
});

test('a page gives its title, its ID, and its notes without the properties at the top', () => {
  const read = readPage(page('Quay', [['Parent', 'The Reach'], ['Founded', '12 AF']], 'Rope: coils of it.\n\nMore.'), `/x/Quay ${id(7)}.md`, ['Name', 'Parent', 'Founded']);
  assert.equal(read.title, 'Quay');
  assert.equal(read.id, id(7));
  assert.equal(read.body.join('\n'), 'Rope: coils of it.\n\nMore.');
  // A page with no properties keeps all of itself.
  assert.equal(readPage('# Quay\n\nRope: coils of it.', `/x/Quay ${id(7)}.md`, ['Name']).body.join('\n'), 'Rope: coils of it.');
});

test('the database with every row is used, and a folder can hold several', () => {
  const dir = temp();
  places(dir);
  database(dir, 'People', 2000, ['Name'], [{ page: 21, cells: ['Pim'] }], { all: false, folder: `People ${id(2000)}` });
  write(dir, 'notes.csv', 'a,b\n1,2\n');
  const found = databases(fs.readdirSync(dir).filter((name) => name.endsWith('.csv')).map((name) => path.join(dir, name)));
  assert.deepEqual(found.map((one) => one.name).sort(), ['People', 'Places']);
  const importer = new RecordImporter();
  const offered = importer.loadFolder(dir);
  assert.deepEqual(offered.databases.map((one) => one.name).sort(), ['People', 'Places']);
  const loaded = importer.loadDatabase(offered.databases.find((one) => one.name === 'Places').index);
  assert.deepEqual([loaded.rows, loaded.pages, loaded.notion], [4, 4, true]);
  const people = importer.loadDatabase(offered.databases.find((one) => one.name === 'People').index);
  assert.deepEqual([people.rows, people.pages], [1, 1]);
});

test('zips alone say to unzip, and an ordinary folder of Markdown is as it was', () => {
  const zipped = temp();
  write(zipped, 'Export-123.zip', 'x');
  assert.throws(() => new RecordImporter().loadFolder(zipped), /Unzip the export first/);
  const plain = temp();
  write(plain, 'One.md', '# One\n');
  assert.equal(new RecordImporter().loadFolder(plain).kind, 'markdown');
});

test('places come in as places: inside one another, with notes, dates, and two of a name kept as two', () => {
  const { records } = project();
  records.saveCalendar(OWN);
  const dir = temp();
  places(dir);
  const importer = new RecordImporter();
  importer.loadFolder(dir);
  const preview = importer.preview(null, { records });
  assert.equal(preview.sort, 'places');
  assert.equal(preview.duplicates, 'update');
  assert.deepEqual(preview.columns.map((column) => [column.label, column.kind, column.target]), [['Name', 'text', '@name'], ['Parent', 'link', '@new'], ['Founded', 'storydate', '@new']]);
  const result = importer.run(records, { newTypeName: 'Location', mapping: mapping(preview), sort: preview.sort, duplicates: 'update' });
  assert.deepEqual([result.rows, result.created, result.updated, result.skipped], [4, 4, 0, 0]);
  const type = records.overview().types.find((one) => one.title === 'Location');
  assert.equal(type.roles.inside, field(type, 'Parent').id);
  assert.equal(type.roles.founded, field(type, 'Founded').id);
  assert.equal(field(type, 'Parent').many, false);

  const [reach] = byName(records, type.id, 'The Reach');
  const [harbour] = byName(records, type.id, 'Harbour, Old Town');
  const mills = byName(records, type.id, 'Mill');
  assert.equal(mills.length, 2);
  assert.deepEqual(harbour.values[type.roles.inside], [reach.id]);
  assert.deepEqual(mills.map((mill) => records.get(mill.id).place.path.at(-1).title).sort(), ['Harbour, Old Town', 'The Reach']);
  assert.equal(plainText(JSON.parse(records.get(harbour.id).notes)).trim(), 'Fish and rope.');
  assert.deepEqual(harbour.values[type.roles.founded], { era: 'af', year: 12 });
  // The one date that can't be read is kept as it was written, and said.
  const kept = mills.find((mill) => mill.values[field(type, 'Founded as written')?.id]);
  assert.equal(kept.values[field(type, 'Founded as written').id], 'long ago');
  assert.equal(kept.values[type.roles.founded], undefined);
  assert.ok(result.problems.some((one) => /“long ago” isn’t a date/.test(one.message)));
  assert.ok(result.problems.some((one) => /2 are called “Mill”/.test(one.message)));
  assert.deepEqual(result.columns.map((column) => [column.label, column.inFile, column.landed]), [['Name', 4, 4], ['Parent', 3, 3], ['Founded', 2, 1]]);
  assert.match(result.report, /Rows in the file: 4\. Made: 4\./);
  assert.match(result.report, /Founded: to Founded, 2 in the file, 1 landed/);
  assert.equal(parseRecord(records.recordItem(harbour.id).details).source, id(2));

  // Brought in again, nothing is doubled, and notes written since aren't written over.
  records.save({ id: harbour.id, notes: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'My own words.' }] }] }) });
  const again = new RecordImporter();
  again.loadFolder(dir);
  const second = again.preview(records.typeItem(type.id), { records });
  const redone = again.run(records, { typeId: type.id, mapping: mapping(second), duplicates: 'update' });
  assert.deepEqual([redone.created, redone.updated], [0, 4]);
  assert.equal(names(records, type.id).length, 4);
  assert.equal(plainText(JSON.parse(records.get(harbour.id).notes)).trim(), 'My own words.');
});

test('a timeline comes in with ranges, eras asked once, series by name, and links to places and people', () => {
  const { space, records } = project();
  records.saveCalendar(OWN);
  const outline = space.project.outline();
  space.addItem({ kind: 'series', parentId: outline.id, title: 'The Tide Books' });
  const dir = temp();
  places(dir);
  const first = new RecordImporter();
  first.loadFolder(dir);
  first.run(records, { newTypeName: 'Location', mapping: mapping(first.preview(null, { records })), sort: 'places' });
  const location = records.overview().types.find((one) => one.title === 'Location');

  const when = temp();
  database(when, 'Master Timeline', 3000, ['Event', 'Date', 'Location', 'Series', 'After'], [
    { page: 31, cells: ['The siege', '210 to 215 AF', `Harbour, Old Town (${encoded(AT, 'Harbour, Old Town', 2)})`, 'The Tide Books', ''] },
    { page: 32, cells: ['The peace', '9 Frostmonth 216', 'Mill', 'A Missing Series', `The siege (${encoded('Master Timeline', 'The siege', 31)})`] },
    { page: 33, cells: ['The rumour', 'in the cold times', 'Nowhere', '', ''] },
    { page: 34, cells: ['The first', '30 BF', 'The Reach', 'The Tide Books, A Missing Series', ''] },
  ]);
  const importer = new RecordImporter();
  importer.loadFolder(when);
  const preview = importer.preview(null, { records });
  assert.equal(preview.sort, 'events');
  assert.equal(preview.columns.find((column) => column.label === 'Date').needsEra, true);
  assert.deepEqual(preview.columns.map((column) => column.kind), ['text', 'storydate', 'link', 'series', 'link']);
  const result = importer.run(records, { newTypeName: 'Timeline', mapping: mapping(preview), sort: 'events', era: 'af' });
  assert.equal(result.created, 4);
  const type = records.overview().types.find((one) => one.title === 'Timeline');
  const { roles } = type;
  assert.equal(field(type, 'Location').to, location.id);
  const one = (name) => byName(records, type.id, name)[0];
  assert.deepEqual(one('The siege').values[roles.when], { era: 'af', year: 210 });
  assert.deepEqual(one('The siege').values[roles.until], { era: 'af', year: 215 });
  assert.deepEqual(one('The peace').values[roles.when], { era: 'af', year: 216, month: 'fr', day: 9 });
  assert.deepEqual(one('The peace').values[roles.after], [one('The siege').id]);
  assert.equal(one('The rumour').values[field(type, 'Date as written').id], 'in the cold times');
  assert.equal(one('The first').values[roles.series].length, 1);
  assert.deepEqual(result.newSeries, []);
  const said = result.problems.map((item) => item.message).join('\n');
  assert.match(said, /no series or book called “A Missing Series”/);
  assert.match(said, /“Nowhere” isn’t a record yet/);
  assert.match(said, /2 records are called “Mill”, so none was linked/);
  assert.deepEqual(records.timeline().events.length, 4);

  // Asked to, it makes the series that aren't there.
  const again = new RecordImporter();
  again.loadFolder(when);
  const redone = again.run(records, { typeId: type.id, mapping: mapping(again.preview(records.typeItem(type.id), { records })), duplicates: 'update', era: 'af', makeSeries: true });
  assert.deepEqual(redone.newSeries, ['A Missing Series']);
  assert.ok(redone.outline.children.some((node) => node.title === 'A Missing Series'));
  assert.equal(one('The first').values[roles.series].length, 2);
});

test('without an era chosen, years that name none are kept as written', () => {
  const { records } = project();
  records.saveCalendar(OWN);
  records.setUpTimeline();
  const type = records.overview().types.find((one) => one.title === 'Event');
  const dir = temp();
  write(dir, 'events.csv', 'Name,When\nOne,212\n');
  const importer = new RecordImporter();
  importer.loadFolder(dir);
  const result = importer.run(records, { typeId: type.id, mapping: mapping(importer.preview(records.typeItem(type.id), { records })) });
  const [record] = records.list(type.id).records;
  assert.equal(record.values[type.roles.when], undefined);
  assert.ok(result.problems.some((item) => /doesn’t say which era/.test(item.message)));
});

test('a column named like a part goes to the field that plays it, and a loop in Inside is left out', () => {
  const { records } = project();
  records.setUpTimeline();
  const type = records.overview().types.find((one) => one.title === 'Place');
  const dir = temp();
  write(dir, 'places.csv', 'Name,Part of\nA,B\nB,C\nC,A\n');
  const importer = new RecordImporter();
  importer.loadFolder(dir);
  const preview = importer.preview(records.typeItem(type.id), { records });
  assert.equal(preview.columns[1].target, type.roles.inside);
  const result = importer.run(records, { typeId: type.id, mapping: mapping(preview) });
  assert.equal(result.created, 3);
  assert.equal(result.columns[1].landed, 2);
  assert.ok(result.problems.some((item) => /is already inside/.test(item.message)));
});

test('a column with two names for a field that takes one links the first, and says so', () => {
  const { records } = project();
  records.setUpTimeline();
  const type = records.overview().types.find((one) => one.title === 'Place');
  const dir = temp();
  write(dir, 'places.csv', 'Name,Inside\nNorth,\nSouth,\nMiddle,"North, South"\n');
  const importer = new RecordImporter();
  importer.loadFolder(dir);
  const result = importer.run(records, { typeId: type.id, mapping: mapping(importer.preview(records.typeItem(type.id), { records })) });
  const [middle] = byName(records, type.id, 'Middle');
  assert.equal(records.get(middle.id).place.path.at(-1).title, 'North');
  assert.ok(result.problems.some((item) => /takes one, so only “North” was linked of 2/.test(item.message)));
});

test('date columns need a calendar first', () => {
  const { records } = project();
  records.setUpTimeline();
  const type = records.overview().types.find((one) => one.title === 'Event');
  const dir = temp();
  write(dir, 'events.csv', 'Name,When\nOne,1990\n');
  const importer = new RecordImporter();
  importer.loadFolder(dir);
  assert.throws(() => importer.run(records, { typeId: type.id, mapping: mapping(importer.preview(records.typeItem(type.id), { records })) }), /Set up the calendar first/);
  assert.equal(records.list(type.id).records.length, 0);
});
