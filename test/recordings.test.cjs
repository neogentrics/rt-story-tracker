'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { matchRecording } = require('../src/shared/recordings');
const { Files } = require('../src/main/files');
const { Workspace } = require('../src/main/workspace');
const { Library } = require('../src/main/storage/library');
const { buildPlan } = require('../src/main/folder/plan');

const targets = [
  { id: 'a1', title: 'Chapter 1', bookId: 'a' },
  { id: 'a10', title: 'Chapter 10', bookId: 'a' },
  { id: 'a2', title: 'The Harbour', bookId: 'a' },
  { id: 'b1', title: 'Chapter 1', bookId: 'b' },
  { id: 'n', title: 'Notes', bookId: null },
  { id: 'u', title: 'Untitled', bookId: 'a' },
];

test('a recording is matched by its name, and only when there is one answer', () => {
  assert.equal(matchRecording('Chapter 1 take 2.mp3', targets, 'a'), 'a1');
  assert.equal(matchRecording('chapter_10.m4a', targets, 'a'), 'a10');
  assert.equal(matchRecording('Ch 01.wav', targets, 'b'), 'b1');
  assert.equal(matchRecording('The Harbour (read).mp3', targets, 'a'), 'a2');
  assert.equal(matchRecording('Notes for Marit.mp3', targets, 'a'), 'n');
  assert.equal(matchRecording('Chapter 1.mp3', targets, null), null, 'two books have a Chapter 1');
  assert.equal(matchRecording('The Harbour.mp3', targets, 'b'), null, 'another book’s chapter is never taken');
  assert.equal(matchRecording('untitled.mp3', targets, 'a'), null);
  assert.equal(matchRecording('voice memo 0042.mp3', targets, 'a'), null);
});

test('a chapter finds its recordings, the writer’s own choice wins, and moving a file’s section keeps it', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-rec-'));
  const space = new Workspace(new Library(path.join(dir, 'library')));
  t.after(() => {
    space.closeProject();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  space.createProject('Recorded');
  const outline = space.outline();
  const all = [];
  const walk = (node, book) => {
    if (node.kind === 'chapter') all.push({ ...node, bookId: book });
    node.children.forEach((child) => walk(child, node.kind === 'book' ? node.id : book));
  };
  walk(outline, null);
  const [chapter] = all;
  space.project.putItem({ id: chapter.id, title: 'Chapter 1' });
  const sound = path.join(dir, 'Chapter 1.mp3');
  fs.writeFileSync(sound, 'not really a sound');
  await space.addAttachments({ parentId: chapter.bookId, files: [sound] });
  const files = new Files(space);
  const [file] = files.list(chapter.bookId).files;
  assert.equal(file.about, chapter.id);
  assert.deepEqual(files.recordings(chapter.id).map((one) => one.name), ['Chapter 1.mp3']);
  files.attachTo(file.id, '');
  assert.deepEqual(files.recordings(chapter.id), []);
  assert.equal(files.list(chapter.bookId).files[0].about, '', 'not matched again once the writer says it belongs to nothing');
  files.attachTo(file.id, chapter.id);
  files.setSection([file.id], 'notes');
  assert.equal(files.recordings(chapter.id).length, 1);
  assert.throws(() => files.attachTo(file.id, 'nothing'), /isn't here/);
});

test('Find my files can leave audio out', () => {
  const entries = [{ id: '1', rel: 'Book 1 - Salt/Chapter 1.mp3', name: 'Chapter 1.mp3', size: 10, mtime: 0, sha256: 'x' }];
  const plan = buildPlan({ title: 'Stories', entries }, { noAudio: true });
  assert.equal(plan.files[0].role, 'skipped');
  assert.deepEqual(plan.audio, { files: 1, left: true });
});
