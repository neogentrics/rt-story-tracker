'use strict';
// Bookmarks are comments that begin with the word: listed in reading order, with the words around each.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Workspace } = require('../src/main/workspace');
const { Library } = require('../src/main/storage/library');

test('bookmarks are listed in reading order with their words, and other comments are not', () => {
  const workspace = new Workspace(new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-bm-'))));
  workspace.createProject('Test');
  const project = workspace.project;
  const [chapter] = project.chapters();
  const named = workspace.addComment({ chapterId: chapter.id, text: 'Bookmark: fix the tide' });
  const bare = workspace.addComment({ chapterId: chapter.id, text: 'Bookmark' });
  workspace.addComment({ chapterId: chapter.id, text: 'Bookmarks are not what this note is about' });
  const marked = (id, text) => ({ type: 'text', text, marks: [{ type: 'comment', attrs: { id } }] });
  project.putItem({ id: chapter.id, body: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The ' }, marked(named.id, 'tide'), { type: 'text', text: ' came in twice.' }] }] }) });

  const found = workspace.bookmarks();
  assert.deepEqual(found.map((mark) => [mark.id, mark.name, mark.near]), [
    [named.id, 'fix the tide', 'The tide came in twice.'],
    [bare.id, '', ''],
  ]);
  assert.equal(found[0].chapterId, chapter.id);
});
