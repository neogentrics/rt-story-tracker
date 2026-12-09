'use strict';
// 3.15.3 citations: the rules on their own. A source is a Research record, a chapter cites it with a hidden mark, and every export
// works the citation out again from the mark. Every name, title and page here is made up.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { strFromU8, unzipSync } = require('fflate');
const { checkLinks } = require('../src/main/check-links');
const { Citations, citeBook, cleanLocator, entryOf, kindLabelOf, typeOfKind } = require('../src/main/citations');
const { exportEverything, exportFile } = require('../src/main/export');
const { migrate } = require('../src/main/storage/database');
const { Library } = require('../src/main/storage/library');
const { STEPS } = require('../src/main/storage/schema');
const { Workspace } = require('../src/main/workspace');
const { CITE_PARTS, SOURCE_KINDS } = require('../src/shared/templates');
const { isLooseDate, parseRecord, parseType } = require('../src/shared/records');
const { mentionsIn, plainText } = require('../src/shared/text');

const spaces = [];
const folders = [];
after(() => {
  for (const space of spaces) space.closeProject();
  for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function temporary() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-cite-'));
  folders.push(dir);
  return dir;
}

function project() {
  const dir = temporary();
  const space = new Workspace(new Library(path.join(dir, 'library')));
  spaces.push(space);
  const { id } = space.createProject('Tide Book');
  return { space, id, dir, bookId: space.outline().children[0].id };
}

const BIB = `
@article{marsh2019,
  author  = {Marsh, Ines and Okoye, Tobias},
  title   = {Sluice gates in tidal harbours},
  journal = {Journal of Harbour Works},
  year    = {2019}, volume = {12}, number = {3}, pages = {45--67},
  doi     = {10.1000/jhw.2019.12}
}
@book{vale2021,
  author    = {Vale, Marit},
  title     = {The Long Frost},
  publisher = {Harbour Press},
  address   = {Port Anselm},
  year      = {2021}
}`;

const CSL = JSON.stringify([
  { id: 'a', type: 'article-journal', title: 'Sluice gates in tidal harbours', author: [{ family: 'Marsh', given: 'Ines' }], issued: { 'date-parts': [[2019]] }, DOI: '10.1000/JHW.2019.12' },
  { id: 'b', type: 'thesis', genre: 'PhD thesis', title: 'Ferries and the tide', author: [{ family: 'Rook', given: 'Alder' }], publisher: 'University of Eastmere', issued: { 'date-parts': [[2020, 6]] } },
]);

const para = (...content) => ({ type: 'paragraph', content });
const words = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const cite = (id, text, extra = {}) => words(text, { type: 'citation', attrs: { id, locator: '', narrative: false, ...extra } });

// A chapter whose one paragraph cites the sources given, each as the project would have it written.
function chapterCiting(space, bookId, title, ids, { before = 'The sluice was rebuilt ', locator = '' } = {}) {
  const made = space.project.addItem({ kind: 'chapter', parentId: bookId, title });
  const content = [words(before)];
  ids.forEach((id, at) => {
    const { runs } = space.citations.text({ id, chapterId: made.id, locator });
    content.push(...runs.map((run) => words(run.text, { type: 'citation', attrs: { id, locator, narrative: false } }, ...(run.italic ? [{ type: 'italic' }] : []))));
    if (at < ids.length - 1) content.push(words(' and '));
  });
  content.push(words(' after the frost.'));
  space.project.putItem({ id: made.id, body: JSON.stringify({ type: 'doc', content: [para(...content)] }) });
  return made.id;
}

const ids = (space) => Object.fromEntries(space.citations.overview().sources.map((one) => [one.title, one.id]));
const body = (space, id) => space.loadChapter(id).body;
const flat = (text) => plainText(JSON.parse(text));

test('step 13 is there, the older steps refuse a project once it has run, and a copy from before is kept first', () => {
  const { space, id } = project();
  assert.equal(STEPS.at(-1).version >= 13, true);
  const as3152 = STEPS.filter((step) => step.version <= 12);
  assert.throws(() => migrate(space.project.db, space.project.file, { steps: as3152 }), /saved by a newer version/);
  space.project.db.exec('PRAGMA user_version = 12');
  space.closeProject();
  space.openProject(id);
  assert.equal(space.project.db.pragma('user_version', { simple: true }), STEPS.at(-1).version);
  assert.ok(fs.readdirSync(path.join(space.library.projectDir(id), 'backups')).some((name) => name.startsWith('before-step-13-')));
});

test('a date can be a year, a month or a day, and nothing else', () => {
  for (const good of ['2019', '2019-03', '2019-03-05', '1850']) assert.equal(isLooseDate(good), true, good);
  for (const bad of ['', '19', '2019-3', '2019-13', '2019-02-30', '2019-03-05-01', 'spring 2019', '2019/03']) assert.equal(isLooseDate(bad), false, bad);
});

test('the kind of source is read from its words, and written back the same way', () => {
  assert.deepEqual(typeOfKind('Journal article'), ['article', '']);
  assert.deepEqual(typeOfKind('Master’s thesis'), ['thesis', 'masters']);
  assert.deepEqual(typeOfKind('Doctoral thesis'), ['thesis', 'phd']);
  assert.deepEqual(typeOfKind('Chapter in a book'), ['chapter', '']);
  assert.equal(typeOfKind(''), null);
  for (const label of SOURCE_KINDS) assert.equal(kindLabelOf(...typeOfKind(label)), label, label);
});

test('a Research record is a source: kind, authors, year, where it appeared, pages, publisher and DOI', () => {
  const { space } = project();
  const kind = space.citations.kind();
  const type = parseType(kind.details);
  assert.equal(type.cite, true);
  for (const part of Object.keys(CITE_PARTS)) assert.ok(type.fields.some((field) => field.id === type.parts[part]), part);
  const made = space.records.create({ typeId: kind.id, title: 'Sluice gates', values: space.citations.valuesOf({ type: 'article', title: 'Sluice gates in tidal harbours', author: [{ family: 'Marsh', given: 'Ines' }, { literal: 'Harbour Board' }], year: '2019', month: 3, container: 'Journal of Harbour Works', volume: '12', issue: '3', pages: '45-67', doi: 'https://doi.org/10.1000/jhw.2019.12' }, type) });
  const item = space.project.getItem(made.id);
  const entry = entryOf(item, type);
  assert.equal(entry.type, 'article');
  assert.equal(entry.title, 'Sluice gates in tidal harbours');
  assert.deepEqual(entry.author, [{ family: 'Marsh', given: 'Ines' }, { literal: 'Harbour Board' }]);
  assert.deepEqual([entry.year, entry.month, entry.container, entry.volume, entry.issue, entry.pages], ['2019', 3, 'Journal of Harbour Works', '12', '3', '45–67']);
  assert.equal(entry.doi, '10.1000/jhw.2019.12');
  assert.equal(parseRecord(item.details).values[type.parts.date], '2019-03');
});

test('a source with no kind chosen is worked out from what it has', () => {
  const { space } = project();
  const kind = space.citations.kind();
  const type = parseType(kind.details);
  const make = (values) => entryOf(space.project.getItem(space.records.create({ typeId: kind.id, title: 'X', values: Object.fromEntries(Object.entries(values).map(([part, value]) => [type.parts[part], value])) }).id), type);
  assert.equal(make({ container: 'A Journal' }).type, 'article');
  assert.equal(make({ publisher: 'Harbour Press' }).type, 'book');
  assert.equal(make({ address: 'https://example.com/tides' }).type, 'web');
  assert.equal(make({}).type, 'misc');
});

test('a Research kind from before gets the citation fields once, and one the author took away stays away', () => {
  const { space } = project();
  const kind = space.records.setUpKind('research');
  const old = parseType(kind.details);
  const keep = old.fields.filter((field) => !Object.values(CITE_PARTS).includes(field.name));
  const stripped = { ...old, fields: keep, parts: Object.fromEntries(Object.entries(old.parts).filter(([part]) => !(part in CITE_PARTS))) };
  delete stripped.cite;
  space.project.putItem({ id: kind.id, details: JSON.stringify(stripped) });
  assert.ok(!parseType(space.project.getItem(kind.id).details).cite);

  const topped = parseType(space.citations.kind().details);
  assert.equal(topped.cite, true);
  for (const part of Object.keys(CITE_PARTS)) assert.ok(topped.fields.some((field) => field.id === topped.parts[part]), part);
  assert.equal(topped.fields.length, keep.length + Object.keys(CITE_PARTS).length);

  const dropped = topped.fields.find((field) => field.id === topped.parts.volume);
  space.records.saveType({ id: kind.id, ...topped, fields: topped.fields.filter((field) => field.id !== dropped.id) });
  const again = parseType(space.citations.kind().details);
  assert.equal(again.fields.some((field) => field.name === dropped.name), false, 'a field taken away is not put back');
});

test('BibTeX and CSL JSON files bring sources in, once each, and a damaged entry doesn’t stop the rest', () => {
  const { space } = project();
  assert.deepEqual(space.citations.bringInFile('harbour.bib', BIB), { added: 2, skipped: 0, damaged: 0 });
  // The same article again, and the same one by its DOI in another case, are not made twice.
  const second = space.citations.bringInFile('more.json', CSL);
  assert.equal(second.added, 1);
  assert.equal(second.skipped, 1);
  assert.deepEqual(space.citations.bringInFile('harbour.bib', BIB), { added: 0, skipped: 2, damaged: 0 });
  const sources = space.citations.overview().sources;
  assert.deepEqual(sources.map((one) => one.who).sort(), ['Marsh & Okoye', 'Rook', 'Vale']);
  const thesis = sources.find((one) => one.who === 'Rook');
  const kind = space.citations.kind();
  const type = parseType(kind.details);
  const item = space.project.getItem(thesis.id);
  assert.equal(parseRecord(item.details).values[type.parts.sourceKind], 'Doctoral thesis');
  assert.equal(parseRecord(item.details).values[type.parts.date], '2020-06');
  assert.equal(parseRecord(item.details).values[type.parts.publisher], 'University of Eastmere');
  assert.throws(() => space.citations.bringInFile('broken.json', '{ not json'));
});

test('a file of sources that isn’t one brings in nothing', () => {
  const { space } = project();
  assert.deepEqual(space.citations.bringInFile('empty.bib', 'Dear diary, today the tide came in.'), { added: 0, skipped: 0, damaged: 0 });
  assert.equal(space.citations.overview().sources.length, 0);
});

test('Zotero is read from a server on this computer, nothing else, and says so when it isn’t running', async () => {
  const { space } = project();
  const seen = [];
  const server = http.createServer((request, response) => {
    seen.push([request.url, request.headers['zotero-allowed-request']]);
    const start = Number(new URL(request.url, 'http://x').searchParams.get('start'));
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(start === 0 ? [{ key: 'AAA', version: 1, data: { itemType: 'journalArticle', title: 'Sluice gates in tidal harbours', creators: [{ creatorType: 'author', firstName: 'Ines', lastName: 'Marsh' }], date: '2019-05-01', publicationTitle: 'Journal of Harbour Works', volume: '12', pages: '45-67', DOI: '10.1000/jhw.2019.12' } }, { key: 'NOTE', version: 1, data: { itemType: 'note', note: 'a note' } }] : []));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const result = await space.citations.bringInZotero(fetch, `http://127.0.0.1:${port}/api/users/0/items`);
    assert.deepEqual(result, { added: 1, skipped: 0, damaged: 0 });
    assert.equal(seen[0][1], '1');
    const [one] = space.citations.overview().sources;
    assert.equal(one.who, 'Marsh');
    assert.equal(one.year, '2019');
    assert.equal((await space.citations.bringInZotero(fetch, `http://127.0.0.1:${port}/api/users/0/items`)).added, 0, 'asked twice, made once');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  await assert.rejects(space.citations.bringInZotero(fetch, `http://127.0.0.1:${port}/api/users/0/items`), /Zotero isn’t running/);
});

test('a citation reads in each style, numbered styles number by order of citing in the book, and a page goes in', () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  const chapter = space.project.addItem({ kind: 'chapter', parentId: bookId, title: 'One' });
  const read = (style, id, extra = {}) => {
    space.project.putItem({ id: space.citations.kind().id, details: JSON.stringify({ ...parseType(space.citations.kind().details), citeStyle: style }) });
    return space.citations.text({ id, chapterId: chapter.id, ...extra }).runs.map((run) => run.text).join('');
  };
  const frost = by['The Long Frost'];
  const gates = by['Sluice gates in tidal harbours'];
  assert.equal(read('apa', gates, { locator: 'p. 5' }), '(Marsh & Okoye, 2019, p. 5)');
  assert.equal(read('apa', gates, { narrative: true }), 'Marsh and Okoye (2019)');
  assert.equal(read('mla', gates, { locator: '5' }), '(Marsh and Okoye 5)');
  assert.equal(read('chicago', frost), '(Vale 2021)');
  assert.equal(read('harvard', gates), '(Marsh and Okoye, 2019)');
  assert.equal(read('ieee', gates), '[1]', 'nothing cited yet, so the next number');
  assert.equal(cleanLocator('  p. 5\n6  '), 'p. 5 6');
  assert.equal(cleanLocator('x'.repeat(500)).length, 60);

  space.citations.setStyle('ieee');
  space.project.putItem({ id: chapter.id, body: JSON.stringify({ type: 'doc', content: [para(words('First '), cite(gates, '[1]'))] }) });
  assert.equal(space.citations.text({ id: frost, chapterId: chapter.id }).runs[0].text, '[2]', 'the next source is the next number');
  assert.equal(space.citations.text({ id: gates, chapterId: chapter.id }).runs[0].text, '[1]', 'one already cited keeps its number');
});

test('a source that isn’t in the project can’t be cited', () => {
  const { space, bookId } = project();
  const chapter = space.project.addItem({ kind: 'chapter', parentId: bookId, title: 'One' });
  assert.throws(() => space.citations.text({ id: 'nothing', chapterId: chapter.id }), /isn’t in this project any more/);
});

test('changing the style, or a source, writes every citation out again, keeps the earlier chapter, and a second pass changes nothing', () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  const one = chapterCiting(space, bookId, 'One', [by['Sluice gates in tidal harbours']]);
  const two = chapterCiting(space, bookId, 'Two', [by['The Long Frost'], by['Sluice gates in tidal harbours']]);
  assert.match(flat(body(space, one)), /\(Marsh & Okoye, 2019\)/);
  assert.equal(space.citations.refresh().changed, 0, 'already right, so nothing is rewritten');

  const { changed } = space.citations.setStyle('ieee');
  assert.equal(changed, 2);
  assert.equal(flat(body(space, one)), 'The sluice was rebuilt [1] after the frost.');
  assert.equal(flat(body(space, two)), 'The sluice was rebuilt [2] and [1] after the frost.', 'numbers follow the order the book cites them in');
  assert.ok(body(space, one).includes('"citation"'), 'the mark stays');
  assert.equal(space.citations.refresh().changed, 0);
  assert.ok(space.project.db.prepare('SELECT reason FROM versions WHERE item_id = ?').all(one).some((version) => version.reason === 'citations'), 'the chapter as it was is kept');

  // A source's year changes, and so does what the chapter says.
  const kind = space.citations.kind();
  const type = parseType(kind.details);
  const marsh = space.project.getItem(by['Sluice gates in tidal harbours']);
  space.records.save({ id: marsh.id, values: { ...parseRecord(marsh.details).values, [type.parts.date]: '2020' } });
  space.citations.setStyle('apa');
  assert.match(flat(body(space, one)), /\(Marsh & Okoye, 2020\)/);
});

test('bold or italic inside a citation, and the words around it, survive a rewrite', () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  const id = by['The Long Frost'];
  const made = space.project.addItem({ kind: 'chapter', parentId: bookId, title: 'One' });
  const mark = { type: 'citation', attrs: { id, locator: '', narrative: false } };
  space.project.putItem({ id: made.id, body: JSON.stringify({ type: 'doc', content: [para(words('Before ', { type: 'bold' }), words('(Old ', mark, { type: 'bold' }), words('words)', mark), words(' after.'))] }) });
  space.citations.refresh();
  const after = JSON.parse(body(space, made.id));
  assert.equal(plainText(after), 'Before (Vale, 2021) after.');
  const [, cited] = after.content[0].content;
  assert.deepEqual(cited.marks.map((one) => one.type).sort(), ['bold', 'citation']);
  assert.equal(after.content[0].content[0].marks[0].type, 'bold');
});

test('a citation to a source that has gone keeps its words, and one in the Trash is not a source', () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  const id = by['The Long Frost'];
  const made = chapterCiting(space, bookId, 'One', [id]);
  space.trashItem(id);
  assert.equal(space.citations.overview().sources.some((one) => one.id === id), false);
  space.citations.refresh();
  assert.match(flat(body(space, made)), /\(Vale, 2021\)/, 'the words stay as they were');
});

test('a chapter’s citations count as mentions: backlinks and Check links see them', () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  const id = by['The Long Frost'];
  const made = chapterCiting(space, bookId, 'One', [id]);
  assert.deepEqual(mentionsIn(body(space, made)), [id]);
  assert.equal(space.citations.overview().sources.find((one) => one.id === id).cited, 1);
  assert.doesNotMatch(JSON.stringify(checkLinks(space)), /The Long Frost/, 'a source that is there is not a broken link');
  space.trashItem(id);
  assert.match(JSON.stringify(checkLinks(space)), /The Frost|One/, 'a citation whose source is gone is found');
});

test('the list of sources: only what was cited, in the style’s order, once each, at the end of each book', () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  space.citations.bringInFile('more.json', CSL);
  const by = ids(space);
  const chapterOne = chapterCiting(space, bookId, 'One', [by['The Long Frost'], by['Sluice gates in tidal harbours']]);
  chapterCiting(space, bookId, 'Two', [by['The Long Frost']]);
  const sources = new Map([...space.citations.overview().sources].map((one) => [one.id, null]));
  assert.equal(sources.size, 3);
  const book = { sections: [{ type: 'chapter', id: 'c1', title: 'One', document: JSON.parse(body(space, chapterOne)) }] };
  const { sourcesOf } = require('../src/main/citations');
  const cited = citeBook(book, sourcesOf(space.project));
  assert.equal(cited.sections.length, 2);
  const list = cited.sections.at(-1);
  assert.equal(list.references, true);
  assert.equal(list.title, 'References');
  assert.deepEqual(list.document.content.map((one) => plainText({ type: 'doc', content: [one] })), [
    'Marsh, I., & Okoye, T. (2019). Sluice gates in tidal harbours. Journal of Harbour Works, 12(3), 45–67. https://doi.org/10.1000/jhw.2019.12',
    'Vale, M. (2021). The Long Frost. Harbour Press.',
  ]);
  assert.equal(citeBook({ sections: [{ type: 'chapter', id: 'x', title: 'Plain', document: { type: 'doc', content: [para(words('No sources.'))] } }] }, sourcesOf(space.project)).sections.length, 1, 'no citation, no list');
});

// ============================================================================ every export format
const FORMATS = ['md', 'txt', 'html', 'xml', 'rtf', 'epub', 'docx', 'odt'];

async function inEveryFormat(space, bookId) {
  const out = {};
  for (const format of FORMATS) {
    const file = path.join(temporary(), `book.${format}`);
    await exportFile(space.project, { scope: 'book', id: bookId, format, file });
    out[format] = ['epub', 'docx', 'odt'].includes(format)
      ? Object.entries(unzipSync(new Uint8Array(fs.readFileSync(file)))).filter(([name]) => /\.(x?html|xml)$/.test(name) && !/^META-INF|mimetype/.test(name)).map(([, data]) => strFromU8(data)).join('\n')
      : fs.readFileSync(file, 'utf8');
  }
  return out;
}

test('a planted citation is in every export format as its words, with no mark, and the list of sources follows', async () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  chapterCiting(space, bookId, 'The Frost', [by['Sluice gates in tidal harbours']], { locator: 'p. 9' });
  const files = await inEveryFormat(space, bookId);
  for (const format of FORMATS) {
    const text = files[format];
    assert.match(text, /Marsh &amp; Okoye, 2019, p\. 9|Marsh & Okoye, 2019, p\. 9|Marsh \\\{?&\}? Okoye|Marsh &#38; Okoye, 2019, p\. 9/, `${format} has the citation`);
    assert.match(text, /References/, `${format} has the list`);
    assert.match(text, /Sluice gates in tidal harbours/, `${format} lists the source`);
    assert.match(text, /Journal of Harbour Works/, `${format} lists where it appeared`);
    assert.match(text, /10\.1000\/jhw\.2019\.12/, `${format} lists the DOI`);
    assert.doesNotMatch(text, /"citation"|data-cite|class="cite/, `${format} carries no trace of the mark`);
  }
  assert.ok(files.md.indexOf('(Marsh & Okoye, 2019, p. 9)') < files.md.indexOf('## References') || files.md.indexOf('# References') > 0);
});

test('the style a project chose reaches the exports, and a book with no citation has no list', async () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  chapterCiting(space, bookId, 'The Frost', [by['The Long Frost']]);
  space.citations.setStyle('mla');
  const mla = (await inEveryFormat(space, bookId)).txt;
  assert.match(mla, /Works Cited/);
  assert.match(mla, /Vale, Marit\. The Long Frost\. Harbour Press, 2021\./);
  space.citations.setStyle('ieee');
  const ieee = (await inEveryFormat(space, bookId)).txt;
  assert.match(ieee, /\[1\] M\. Vale, The Long Frost\. Port Anselm: Harbour Press, 2021\./);

  const plain = project();
  const made = plain.space.project.addItem({ kind: 'chapter', parentId: plain.bookId, title: 'Plain' });
  plain.space.project.putItem({ id: made.id, body: JSON.stringify({ type: 'doc', content: [para(words('No sources.'))] }) });
  assert.doesNotMatch((await inEveryFormat(plain.space, plain.bookId)).txt, /References|Works Cited|Bibliography/);
});

test('export everything has each book’s citations and its list', async () => {
  const { space, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  chapterCiting(space, bookId, 'The Frost', [by['The Long Frost']]);
  const { folder } = await exportEverything(space.project, temporary());
  const all = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : all.push(fs.readFileSync(path.join(dir, entry.name), 'utf8'))));
  walk(folder);
  assert.ok(all.some((text) => text.includes('(Vale, 2021)')), 'the citation is worked out');
  assert.ok(all.some((text) => text.includes('Vale, M. (2021). *The Long Frost*. Harbour Press.')), 'and the list is there');
});

test('a project saved with citations still reads: the marks are in the chapter and the sources in the records', () => {
  const { space, id, bookId } = project();
  space.citations.bringInFile('harbour.bib', BIB);
  const by = ids(space);
  const made = chapterCiting(space, bookId, 'The Frost', [by['The Long Frost']]);
  space.closeProject();
  space.openProject(id);
  assert.equal(space.citations.overview().sources.length, 2);
  assert.deepEqual(mentionsIn(body(space, made)), [by['The Long Frost']]);
  assert.match(flat(body(space, made)), /\(Vale, 2021\)/);
  assert.ok(Citations);
});
