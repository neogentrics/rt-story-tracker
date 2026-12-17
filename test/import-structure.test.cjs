'use strict';
// Parts from headings, chapter label lines and title pages (issues 114, 115 and 116), through Import and through Find my files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const docx = require('docx');
const { FolderImport } = require('../src/main/folder');
const { FolderLinks } = require('../src/main/folder/links');
const { piecesOf } = require('../src/main/folder/pieces');
const { FolderCheck } = require('../src/main/folder/recheck');
const { Importer, readSource, sectionsOf } = require('../src/main/import');
const { splitBlocks, splitOptions } = require('../src/main/import/split');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { plainText } = require('../src/shared/text');

const tempDirs = [];
const spaces = [];

test.after(() => {
  spaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-structure-'));
  tempDirs.push(dir);
  return dir;
}

function workspace() {
  const space = new Workspace(new Library(path.join(tempDir(), 'library')));
  spaces.push(space);
  space.createProject('Structure');
  return space;
}

const p = (text, options = {}) => new docx.Paragraph({ ...options, children: [new docx.TextRun(text)] });
const label = (text) => p(text, { style: 'ChapterLabel' });
const h = (level, text) => p(text, { heading: docx.HeadingLevel[`HEADING_${level}`] });
const words = (title) => `The text of ${title} goes here.`;
const chapter = (level, title) => [h(level, title), p(words(title))];

async function folderWith(children, name = 'lantern-coast-draft.docx') {
  const root = tempDir();
  const document = new docx.Document({ styles: { paragraphStyles: [{ id: 'ChapterLabel', name: 'ChapterLabel' }] }, sections: [{ children }] });
  const file = path.join(root, name);
  fs.writeFileSync(file, await docx.Packer.toBuffer(document));
  return { root, file };
}

// The book's outline as lines, with each chapter's text after its title.
function outlineOf(space, nodes, indent = '') {
  return nodes.flatMap((node) => {
    if (node.kind === 'chapter') return [`${indent}${node.title}: ${plainText(space.loadChapter(node.id).body)}`];
    if (node.kind === 'part') return [`${indent}[${node.title}]`, ...outlineOf(space, node.children, `${indent}  `)];
    return [];
  });
}

async function throughImport(children) {
  const { file } = await folderWith(children);
  const space = workspace();
  const importer = new Importer();
  const preview = await importer.inspect(file);
  const made = await importer.commit(space, { token: preview.token, accepted: [], mode: preview.mode, target: { kind: 'new', parentId: space.open().id } });
  const book = space.outline().children.find((node) => node.id === made.bookId);
  return { preview, title: book.title, outline: outlineOf(space, book.children) };
}

async function throughFindMyFiles(children) {
  const { root } = await folderWith(children);
  const space = workspace();
  const folder = new FolderImport();
  let view = await folder.scan(space, root, () => {});
  for (const ask of view.asks) view = await folder.edit(space, { type: 'answer', id: ask.id, value: 'books' });
  const { report } = await folder.run(space, () => {});
  const books = space.outline().children.filter((node) => node.kind === 'book').map((node) => outlineOf(space, node.children)).filter((lines) => lines.some((line) => !/: $/.test(line)));
  assert.equal(books.length, 1);
  return { outline: books[0], note: report.groups.find((group) => group.outcome === 'chapters').files[0].note };
}

const line = (title) => `${title}: ${words(title)}`;
const TWO_AND_TWO = (first, second) => [`[${first}]`, `  ${line('Low Water')}`, `  ${line('The Bell')}`, `[${second}]`, `  ${line('Salt')}`, `  ${line('Harbour Lights')}`];

const partsAtTwo = () => [
  h(1, 'The Lantern Coast'),
  h(2, 'Part 1'), ...chapter(3, 'Low Water'), ...chapter(3, 'The Bell'),
  h(2, 'Part 2'), ...chapter(3, 'Salt'), ...chapter(3, 'Harbour Lights'),
];
const acts = () => [
  h(1, 'Act One'), label('Chapter One'), ...chapter(2, 'Low Water'), label('Chapter Two'), ...chapter(2, 'The Bell'),
  h(1, 'Act Two'), label('Chapter Three'), ...chapter(2, 'Salt'), label('Chapter Four'), ...chapter(2, 'Harbour Lights'),
];
const titlePage = () => [
  p('The Lantern Coast'), p('Book 1'), p('by A. Writer'),
  ...chapter(1, 'Chapter 1'), ...chapter(1, 'Chapter 2'),
];

test('Import: parts at Heading 2 hold their Heading 3 chapters, and Heading 1 names the book', async () => {
  const result = await throughImport(partsAtTwo());
  assert.equal(result.preview.mode, 'outline');
  assert.equal(result.preview.options[0].label, 'At parts and their chapters (2 parts, 4 chapters)');
  assert.equal(result.title, 'The Lantern Coast');
  assert.deepEqual(result.outline, TWO_AND_TWO('Part 1', 'Part 2'));
});

test('Find my files: parts at Heading 2 hold their Heading 3 chapters', async () => {
  assert.deepEqual((await throughFindMyFiles(partsAtTwo())).outline, TWO_AND_TWO('Part 1', 'Part 2'));
});

test('Import: Acts become parts, and chapters take the titles under their labels', async () => {
  const result = await throughImport(acts());
  assert.deepEqual(result.outline, TWO_AND_TWO('Act One', 'Act Two'));
  assert.ok(result.preview.notes.includes('4 chapter labels, such as “Chapter One”, aren’t brought in: the titles under them name the chapters.'));
  assert.equal(result.preview.leftOutWords, 8);
  assert.equal(result.preview.importedWords + result.preview.titleWords + result.preview.leftOutWords, result.preview.originalWords, 'every word is accounted for');
});

test('Find my files: Acts become parts, and chapters take the titles under their labels', async () => {
  const result = await throughFindMyFiles(acts());
  assert.deepEqual(result.outline, TWO_AND_TWO('Act One', 'Act Two'));
  assert.match(result.note, /^4 chapters\. 4 chapter labels/);
});

test('Acts don’t need the word Act, when chapter labels show which headings are the chapters', async () => {
  const children = acts();
  children[0] = h(1, 'Ebb');
  children[children.length / 2] = h(1, 'Flood');
  assert.deepEqual((await throughImport(children)).outline, TWO_AND_TWO('Ebb', 'Flood'));
});

test('chapter labels with no parts: the one heading above them is the book’s title, not a part', async () => {
  const result = await throughImport([h(1, 'The Lantern Coast'), label('Chapter One'), ...chapter(2, 'Low Water'), label('Chapter Two'), ...chapter(2, 'The Bell')]);
  assert.equal(result.preview.options[0].label, 'At the titles under chapter labels (2)');
  assert.equal(result.title, 'The Lantern Coast');
  assert.deepEqual(result.outline, [line('Low Water'), line('The Bell')]);
});

test('a prologue ahead of the parts is a chapter of the book', async () => {
  const result = await throughImport([h(2, 'Prologue'), p(words('Prologue')), ...partsAtTwo().slice(1)]);
  assert.deepEqual(result.outline, [line('Prologue'), ...TWO_AND_TWO('Part 1', 'Part 2')]);
});

test('an epigraph under a part’s heading stays, at the start of its first chapter', async () => {
  const children = partsAtTwo();
  children.splice(2, 0, p('The tide keeps what it is given.'));
  const result = await throughImport(children);
  assert.equal(result.outline[1], `  Low Water: The tide keeps what it is given.\n${words('Low Water')}`);
});

test('Import: title-page lines are not chapters, and the dialog says which lines', async () => {
  const result = await throughImport(titlePage());
  assert.deepEqual(result.outline, [line('Chapter 1'), line('Chapter 2')]);
  assert.ok(result.preview.notes.includes('The title page isn’t made into a chapter: “The Lantern Coast”, “Book 1”, “by A. Writer”.'));
  assert.equal(result.preview.importedWords + result.preview.titleWords + result.preview.leftOutWords, result.preview.originalWords);
});

test('Find my files: title-page lines are not chapters, and the report says which lines', async () => {
  const result = await throughFindMyFiles(titlePage());
  assert.deepEqual(result.outline, [line('Chapter 1'), line('Chapter 2')]);
  assert.equal(result.note, '2 chapters. The title page isn’t made into a chapter: “The Lantern Coast”, “Book 1”, “by A. Writer”.');
});

test('a title page before a single chapter', async () => {
  const result = await throughImport([p('The Lantern Coast'), p('by A. Writer'), ...chapter(1, 'Chapter 1')]);
  assert.deepEqual(result.outline, [line('Chapter 1')]);
});

test('a title page whose first line is the file’s own name, extension and all', async () => {
  const result = await throughImport([h(1, 'lantern-coast-draft.docx'), p('A. Writer'), ...chapter(1, 'Chapter 1'), ...chapter(1, 'Chapter 2')]);
  assert.equal(result.title, 'lantern-coast-draft');
  assert.deepEqual(result.outline, [line('Chapter 1'), line('Chapter 2')]);
});

test('Find my files: writing before the first chapter is named for the file without its extension', async () => {
  const opening = 'Nobody in the town would say when the lamps had first gone out, or who had noticed.';
  const result = await throughFindMyFiles([p(opening), ...chapter(1, 'Chapter 1'), ...chapter(1, 'Chapter 2')]);
  assert.deepEqual(result.outline, [`lantern coast draft: ${opening}`, line('Chapter 1'), line('Chapter 2')]);
});

test('Find my files: a new file taken from a recheck is named without its extension', async () => {
  const { root, file } = await folderWith(titlePage(), 'Chapter 1.docx');
  const space = workspace();
  const folder = new FolderImport();
  await folder.scan(space, root, () => {});
  await folder.run(space, () => {});
  const links = new FolderLinks(tempDir());
  const [record] = space.project.folderImports();
  links.add(space.open().id, record.id, root);
  const opening = p('Nobody in the town would say when the lamps had first gone out, or who had noticed.');
  const document = new docx.Document({ sections: [{ children: [opening, ...chapter(1, 'Chapter 8'), ...chapter(1, 'Chapter 9')] }] });
  fs.writeFileSync(path.join(path.dirname(file), 'later-pages.docx'), await docx.Packer.toBuffer(document));
  const check = new FolderCheck();
  const found = await check.check(space, links);
  const entry = found.entries.find((one) => one.rel === 'later-pages.docx');
  const book = space.outline().children.find((node) => node.kind === 'book' && node.children.length);
  await check.apply(space, [{ key: entry.key, choice: 'chapter', bookId: book.id }]);
  const titles = space.outline().children.find((node) => node.id === book.id).children.map((node) => node.title);
  assert.ok(titles.includes('later pages'), titles.join(', '));
  assert.ok(!titles.some((title) => /\.docx/.test(title)));
});

// What must not change.

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const heading = (level, text) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const shape = (blocks, name = 'A Book') => {
  const sections = splitBlocks(blocks, splitOptions(blocks, { name })[0].mode, name);
  return { titles: sections.map((section) => section.title), leftOut: sections.leftOut };
};
const none = { titlePage: [], labels: [] };

test('short writing at the top is not a title page', () => {
  const rest = [heading(1, 'Chapter 1'), para('Words.'), heading(1, 'Chapter 2'), para('Words.')];
  for (const top of [[para('She left.')], [para('For my mother')], [para('The tide keeps what it is given.'), para('by the old harbour wall')], [heading(1, 'Low Water'), para('It rained.')]]) {
    assert.deepEqual(shape([...top, ...rest]).leftOut, none, JSON.stringify(top));
  }
});

test('a sign of a title page doesn’t take prose with it', () => {
  const blocks = [para('Book 1'), para('The ferry crossed the grey water, and nobody on it said a word to anyone.'), heading(1, 'Chapter 1'), para('Words.'), heading(1, 'Chapter 2'), para('Words.')];
  assert.deepEqual(shape(blocks).leftOut, none);
});

test('a part with real writing under it and scene headings below is not split at its scenes', () => {
  const prose = Array.from({ length: 12 }, () => 'The ferry crossed the grey water again that night.').join(' ');
  const blocks = [heading(1, 'Part One'), para(prose), heading(2, 'Morning'), para('Words.'), heading(2, 'Evening'), para('Words.')];
  assert.ok(!splitOptions(blocks).some((option) => option.mode === 'outline'));
});

test('parts and chapters at the same heading level split as they did, with scenes left inside', () => {
  const blocks = [heading(1, 'Part One'), heading(1, 'Chapter 1'), heading(2, 'Morning'), para('Words.'), heading(2, 'Evening'), para('Words.'), heading(1, 'Chapter 2'), para('Words.')];
  assert.ok(!splitOptions(blocks).some((option) => option.mode === 'outline'));
});

test('chapter lines with no headings under them still name their chapters', () => {
  const blocks = [para('Chapter One'), para('Words.'), para('Chapter Two'), para('Words.')];
  assert.deepEqual(shape(blocks), { titles: ['Chapter One', 'Chapter Two'], leftOut: none });
});

test('keeping a file as one chapter keeps every line of it', () => {
  const blocks = [para('Book 1'), para('by A. Writer'), heading(1, 'Chapter 1'), para('Words.')];
  const sections = splitBlocks(blocks, 'none', 'A Book');
  assert.equal(sections.length, 1);
  assert.equal(sections[0].blocks.length, 4);
  assert.deepEqual(sections.leftOut, none);
});

// A book brought in by 3.16.3 split its file the old way. Its chapters are matched by position when the file changes, and for this
// file the old way and the new both make four, so reading it the new way would offer one chapter's text in place of another's.
for (const [name, build] of [['parts', partsAtTwo], ['acts', acts], ['title page', () => [p('The Lantern Coast'), p('Book 1'), p('by A. Writer'), ...chapter(1, 'Chapter 1'), ...chapter(1, 'Chapter 2')]]]) {
  test(`a file brought in by 3.16.3 is still matched with the chapters it made: ${name}`, async () => {
    const { root, file } = await folderWith([...build(), p('The last line.')]);
    const space = workspace();
    const folder = new FolderImport();
    let view = await folder.scan(space, root, () => {});
    for (const ask of view.asks) view = await folder.edit(space, { type: 'answer', id: ask.id, value: 'books' });
    await folder.run(space, () => {});
    const project = space.open();
    const [record] = project.folderImports();
    const row = project.folderFiles(record.id).find((one) => one.kind === 'chapters');

    // Put the book back as 3.16.3 would have left it.
    const book = space.outline().children.find((node) => node.id === row.bookId);
    book.children.forEach((node) => project.removeItem(node.id));
    const given = 'lantern-coast-draft.docx';
    const old = sectionsOf(await readSource(file), null, given, { legacy: true });
    const made = space.importSections({ target: { kind: 'book', id: book.id }, sections: old });
    project.saveFolderFile(record.id, { ...row, itemId: made.first, given, chapters: made.chapters, pieces: piecesOf(project, made.made, old) });

    const document = new docx.Document({ styles: { paragraphStyles: [{ id: 'ChapterLabel', name: 'ChapterLabel' }] }, sections: [{ children: [...build(), p('The last line, rewritten.')] }] });
    fs.writeFileSync(file, await docx.Packer.toBuffer(document));
    fs.utimesSync(file, new Date(Date.now() + 60000), new Date(Date.now() + 60000));
    const links = new FolderLinks(tempDir());
    links.add(project.id, record.id, root);
    const found = await new FolderCheck().check(space, links);
    assert.deepEqual(found.entries.map((entry) => [entry.what, entry.title, entry.group]), [['A chapter', made.made.at(-1).title, 'folder']]);
  });
}
