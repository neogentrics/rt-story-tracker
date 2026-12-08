'use strict';
// 3.15: lore pages, story ideas and the project's dictionary. Every name and page here is made up.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { importLore } = require('../src/main/lore-import');
const { contextTemplate } = require('../src/main/context-menu');
const { dictionaryPattern } = require('../src/shared/spell-words');
const { parseType } = require('../src/shared/records');
const { mentionsIn, plainText } = require('../src/shared/text');

const spaces = [];
const folders = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-lore-'));
  folders.push(dir);
  return dir;
};
after(() => {
  for (const space of spaces) space.closeProject();
  for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true });
});

function project() {
  const space = new Workspace(new Library(path.join(tempDir(), 'library')));
  spaces.push(space);
  const { id } = space.createProject('Salt Road');
  return { space, id, records: space.records };
}

const body = (...lines) => JSON.stringify({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
const part = (type, name) => type.fields.find((field) => field.name === name).id;

test('each ready-made kind is made once, knows what it’s for, and keeps knowing when it’s changed', () => {
  const { records } = project();
  assert.deepEqual(records.applyTemplate('lore').made, ['Lore']);
  assert.deepEqual(records.applyTemplate('lore'), { ...records.applyTemplate('lore'), made: [], skipped: ['Lore'] });
  const lore = records.overview().types[0];
  assert.equal(lore.purpose, 'lore');
  const renamed = records.saveType({ id: lore.id, title: 'World', fields: lore.fields.filter((field) => field.name !== 'Tags'), roles: undefined });
  assert.equal(renamed.purpose, 'lore');
  assert.equal(renamed.parts.tags, undefined, 'a field that was taken out plays no part');
  assert.equal(records.kindFor('lore').title, 'World');
});

test('a kind of your own with the same name is left alone', () => {
  const { records } = project();
  const own = records.createType({ title: 'Idea', fields: [{ name: 'Mood', kind: 'text' }] });
  records.jotIdea({ title: 'A bell under the lake' });
  assert.equal(records.overview().types.find((type) => type.id === own.id).count, 0);
  assert.equal(records.kindFor('idea').title, 'Idea 2');
});

test('lore pages sit inside each other, and aren’t places on the timeline', () => {
  const { records } = project();
  const type = parseType(records.setUpKind('lore').details);
  const typeId = records.kindFor('lore').id;
  const magic = records.create({ typeId, title: 'Salt magic' });
  const cost = records.create({ typeId, title: 'What it costs', values: { [type.roles.inside]: [magic.id] } });
  assert.deepEqual(records.get(cost.id).place.path.map((page) => page.title), ['Salt magic']);
  assert.deepEqual(records.get(magic.id).place.children.map((page) => page.title), ['What it costs']);
  assert.deepEqual(records.typesWith('inside'), []);
  assert.equal(records.timeline().places.length, 0);
  assert.equal(records.timeline().hasPlaces, false);
  assert.deepEqual(records.setUpTimeline().made.sort(), ['Event', 'Place'], 'the timeline makes its own places');
});

test('a lore page keeps what it said before, and goes back to it, unless it’s under canon lock', () => {
  const { space, records } = project();
  const typeId = records.setUpKind('lore').id;
  const page = records.create({ typeId, title: 'The ferry law', notes: body('Nobody crosses after dark.') });
  records.save({ id: page.id, notes: body('Anyone may cross after dark.') });
  const [kept] = space.listVersions(page.id);
  assert.equal(plainText(space.getVersion({ chapterId: page.id, versionId: kept.id }).body), 'Nobody crosses after dark.');
  records.save({ id: page.id, locked: true });
  assert.throws(() => space.restoreVersion({ chapterId: page.id, versionId: kept.id }), /Canon lock/);
  records.save({ id: page.id, locked: false, confirmLocked: true });
  space.restoreVersion({ chapterId: page.id, versionId: kept.id });
  assert.equal(plainText(records.get(page.id).notes), 'Nobody crosses after dark.');
  // Other records keep none.
  const person = records.createType({ title: 'Person', fields: [] });
  const one = records.create({ typeId: person.id, title: 'Odile', notes: body('Tall.') });
  records.save({ id: one.id, notes: body('Short.') });
  assert.throws(() => space.listVersions(one.id), /isn't a chapter/);
});

test('an idea is jotted from nothing, takes new tags, and can become a book', () => {
  const { space, records } = project();
  assert.throws(() => records.jotIdea({ title: ' ', text: '' }), /Write the idea first/);
  const idea = records.jotIdea({ title: '', text: 'A bell under the lake.\nIt rings in frost.' });
  assert.equal(idea.title, 'A bell under the lake.');
  let type = records.get(idea.id).type;
  const [status, tags, books] = ['Status', 'Tags', 'Series or books'].map((name) => part(type, name));
  assert.equal(records.get(idea.id).record.values[status], 'New');
  records.save({ id: idea.id, values: { [status]: 'New', [tags]: ['winter', 'water'] } });
  type = records.get(idea.id).type;
  assert.deepEqual(type.fields.find((field) => field.id === tags).options, ['winter', 'water'], 'new tags are offered from then on');
  assert.equal(type.purpose, 'idea');

  const made = space.bookFromIdea({ id: idea.id });
  const book = made.outline.children.find((child) => child.id === made.bookId);
  assert.equal(book.title, 'A bell under the lake.');
  const now = records.get(idea.id).record.values;
  assert.equal(now[status], 'Used');
  assert.deepEqual(now[books], [made.bookId]);
  assert.deepEqual(now[tags], ['winter', 'water']);
});

test('the dictionary says its words for read aloud, forms and all', () => {
  const { records } = project();
  records.addWord('Karthen', 'kar-then');
  const [word] = records.words();
  const type = records.get(word.id).type;
  records.save({ id: word.id, values: { [part(type, 'Say it like')]: 'kar-then', [part(type, 'Other forms')]: 'Karthens, Karthish' } });
  assert.deepEqual(records.spoken().map((row) => `${row.word}=${row.say}`).sort(), ['Karthen=kar-then', 'Karthens=kar-thens', 'Karthish=kar-then']);
  assert.equal(records.addWord('karthens'), word.id, 'a form is the same word');
  assert.equal(records.words().length, 1);
});

test('the pronunciation window adds words and respells them, and never throws a word away', () => {
  const { records } = project();
  assert.deepEqual(records.savePronunciations([{ word: 'Ysolde', say: 'ee-ZOLD' }, { word: 'Brack', say: 'brahk' }]).map((row) => row.word).sort(), ['Brack', 'Ysolde']);
  assert.deepEqual(records.savePronunciations([{ word: 'ysolde', say: 'ih-SOLD' }]), [{ word: 'Ysolde', say: 'ih-SOLD' }]);
  assert.deepEqual(records.words().map((word) => word.word).sort(), ['Brack', 'Ysolde'], 'Brack stays, no longer respelled');
});

test('a list from before 3.15 becomes dictionary words when the project opens', () => {
  const { space, id } = project();
  space.project.savePronunciations([{ word: 'Ysolde', say: 'ee-ZOLD' }]);
  space.closeProject();
  space.openProject(id);
  assert.deepEqual(space.records.words().map(({ word, say }) => [word, say]), [['Ysolde', 'ee-ZOLD']]);
  assert.deepEqual(space.project.pronunciations(), []);
});

test('dictionary words are matched whole, in any capitals, with an apostrophe s', () => {
  const pattern = dictionaryPattern([{ word: 'Ash', forms: ['Ashen'] }, { word: 'Ash Vale' }, { word: 'K.T.' }]);
  assert.deepEqual('Ash Vale, ash’s, ASHEN, ashes, Nash, K.T. and KxT.'.match(pattern), ['Ash Vale', 'ash’s', 'ASHEN', 'K.T.']);
  assert.equal(dictionaryPattern([]), null);
});

test('a right-click offers the project’s dictionary or the computer’s list, and only the one picked is used', () => {
  const params = { isEditable: true, misspelledWord: 'Karthen', dictionarySuggestions: [], editFlags: {} };
  const said = [];
  const menu = contextTemplate(params, { replace() {}, send() {}, learn: () => said.push('computer'), learnForProject: () => said.push('project') });
  menu.find((item) => item.label === 'Add “Karthen” to This Project’s Dictionary').click();
  assert.deepEqual(said, ['project']);
  assert.ok(menu.some((item) => item.label === 'Add “Karthen” to This Computer’s Spelling List'));
  assert.ok(contextTemplate(params, { replace() {}, send() {}, learn() {} }).some((item) => item.label === 'Add “Karthen” to Dictionary'), 'with no project, as before');
});

test('a folder of pages comes in as a tree, with links between pages as @ links', () => {
  const { records } = project();
  const dir = tempDir();
  const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  const id = '0123456789abcdef0123456789abcdef';
  put(`Salt magic ${id}.md`, '# Salt magic\n\nSee [what it **costs**](Salt%20magic/Costs.md) and [[Ferries]]. Not [a site](https://example.invalid/x).\n\n![map](map.png)\n');
  put('Salt magic/Costs.md', `Paid in years. Back to [magic](../Salt%20magic%20${id}.md).`);
  put('Customs/Ferries.txt', 'Nobody crosses after dark.');
  put('.hidden/Secret.md', 'no');

  const result = importLore(records, dir);
  assert.deepEqual([result.pages, result.links, result.skipped], [4, 3, 0]);
  assert.match(result.problems[0], /picture wasn’t brought in/);
  const { records: pages, type } = records.list(result.typeId);
  const named = (title) => pages.find((page) => page.title === title);
  const inside = (title) => pages.find((page) => page.id === named(title).values[type.roles.inside]?.[0])?.title ?? null;
  assert.deepEqual(['Salt magic', 'Costs', 'Customs', 'Ferries'].map(inside), [null, 'Salt magic', null, 'Customs']);
  const magic = records.get(named('Salt magic').id);
  assert.deepEqual(mentionsIn(magic.notes).sort(), [named('Costs').id, named('Ferries').id].sort());
  assert.match(plainText(magic.notes), /See what it costs and Ferries\. Not a site\./);
  assert.ok(!/[-]/.test(magic.notes));
  assert.ok(records.backlinks(named('Salt magic').id).some((link) => link.title === 'Costs'));

  const again = importLore(records, dir);
  assert.deepEqual([again.pages, again.skipped], [0, 4]);
  assert.throws(() => importLore(records, tempDir()), /no Markdown or text pages/);
});

test('3.14 and earlier won’t open a project once 3.15 has', () => {
  const { space } = project();
  assert.equal(space.project.db.pragma('user_version', { simple: true }), 11);
});
