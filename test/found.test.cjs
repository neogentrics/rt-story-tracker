'use strict';
// Records and events made from the words of a chapter, waiting to be kept or removed (issue 133). Made-up words only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { toDocument } = require('../src/shared/text');

const TEXT = [
  'The rain had not stopped when Marit Vale reached the gate of Tollmere. "Open up," Marit said.',
  'Nobody answered. In Tollmere the lamps were out, and Orrin was asleep.',
  'On 3 May 1804 Marit Vale watched Orrin burn the mill at Tollmere.',
  '"You are late," said Orrin. She had walked from Tollmere once before.',
];
const body = (lines) => JSON.stringify({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });

const open = [];
test.after(() => {
  for (const [space, dir] of open) {
    space.closeProject();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-found-'));
  const space = new Workspace(new Library(path.join(dir, 'library')));
  open.push([space, dir]);
  const { outline } = space.createProject('A Book');
  const bookId = outline.children[0].id;
  const chapterId = outline.children[0].children[0].id;
  const write = (lines, id = chapterId) => space.saveChapter({ id, title: 'Chapter 1', body: body(lines) });
  return { space, records: space.records, found: space.found, bookId, chapterId, write };
}

const titles = (list) => list.waiting.map((one) => `${one.sort}:${one.title}`);
const all = (records) => records.overview().types.flatMap((type) => records.list(type.id).records.map((record) => `${type.title}:${record.title}`));

test('new writing is looked through, and what is found waits, with its sentence', () => {
  const { found, records, write } = project();
  assert.deepEqual(found.list().waiting, []);
  write(TEXT);
  const result = found.run();
  assert.deepEqual(titles(result), ['character:Marit Vale', 'character:Orrin', 'place:Tollmere', 'event:On 3 May 1804 Marit Vale watched Orrin burn the mill at Tollmere']);
  assert.equal(result.added, 4);
  const marit = result.waiting[0];
  assert.match(marit.sentence, /Marit Vale reached the gate/);
  assert.equal(marit.chapter, 'Chapter 1');
  assert.equal(records.get(marit.id).record.unconfirmed, true);
  // The event is on the timeline, with who was there and where.
  const line = records.timeline();
  const [event] = line.events;
  assert.equal(event.unconfirmed, true);
  assert.deepEqual([event.when.year, event.when.month, event.when.day], [1804, 'm5', 3]);
  assert.deepEqual(event.who.map((id) => line.names[id]).sort(), ['Marit Vale', 'Orrin']);
  assert.deepEqual(event.where.map((id) => line.names[id]), ['Tollmere']);
  // Nothing changed, so nothing is looked at again.
  assert.equal(found.run().added, 0);
});

test('keeping takes the mark off, and can rename and re-sort', () => {
  const { found, records, write } = project();
  write(TEXT);
  const { waiting } = found.run();
  const [marit, orrin] = waiting;
  const after = found.keep({ ids: [marit.id, orrin.id], changes: { [orrin.id]: { title: 'Old Orrin', sort: 'group' } } });
  assert.equal(after.waiting.length, 2);
  assert.equal(records.get(marit.id).record.unconfirmed, false);
  const kept = records.get(orrin.id);
  assert.equal(kept.record.title, 'Old Orrin');
  assert.equal(kept.type.title, 'Group');
  assert.equal(found.keep({ ids: 'all' }).waiting.length, 0);
});

test('removed ones go to the Trash and stay removed, also after the Trash is emptied', () => {
  const { space, found, records, write } = project();
  write(TEXT);
  const { waiting } = found.run();
  assert.equal(found.remove({ ids: 'all' }).waiting.length, 0);
  assert.equal(space.listTrash().length, waiting.length);
  assert.deepEqual(all(records), []);
  write([...TEXT, 'Marit Vale and Orrin went back to Tollmere.']);
  assert.equal(found.run().added, 0);
  space.open().purgeTrash();
  write([...TEXT, 'Marit Vale, said Orrin, was from Tollmere.']);
  assert.equal(found.run().added, 0);
});

test('records already there are left exactly as they are, locked or not', () => {
  const { found, records, write } = project();
  records.applyTemplate('novel');
  const [character] = records.overview().types;
  const marit = records.create({ typeId: character.id, title: 'Marit Vale' });
  records.save({ id: marit.id, locked: true });
  const before = records.get(marit.id).record;
  write(TEXT);
  const result = found.run();
  assert.ok(!titles(result).includes('character:Marit Vale'));
  assert.deepEqual(records.get(marit.id).record, before);
  // The person the writer made is linked from the event all the same.
  assert.equal(records.timeline().events[0].who.includes(marit.id), true);
});

test('what was written before is left alone until the writer asks for the book to be scanned', () => {
  const { found, write, bookId } = project();
  write(TEXT);
  found.begin({ again: true });
  assert.equal(found.run().added, 0);
  assert.equal(found.run({ bookId }).added, 4);
});

test('it can be turned off, and turned back on it starts from there', () => {
  const { found, write, bookId } = project();
  found.setOn(false);
  write(TEXT);
  assert.equal(found.run().added, 0);
  assert.equal(found.setOn(true).on, true);
  assert.equal(found.run().added, 0);
  assert.equal(found.run({ bookId }).added, 4);
});

test('editing a found record by hand keeps it', () => {
  const { found, records, write } = project();
  write(TEXT);
  const [marit] = found.run().waiting;
  records.save({ id: marit.id, title: 'Marit of the Fen' });
  assert.equal(records.get(marit.id).record.unconfirmed, false);
  assert.equal(found.list().waiting.length, 3);
});
