'use strict';
// Picture books (4.8): the page numbers, what is kept from a page's settings, and the printed sheets.
const assert = require('node:assert/strict');
const test = require('node:test');
const { cleanDetails } = require('../src/shared/details');
const { cleanPage, numberPages, parsePage, ppiOf } = require('../src/shared/picture-book');
const { checkPictureBook, pictureHtml, sheetsOf } = require('../src/main/export/picture-pdf');

const words = (text) => ({ type: 'doc', content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }] });
const page = (settings, text = '', art = null) => ({ type: 'chapter', id: `p${Math.random()}`, title: 'Page', page: cleanPage(settings), words: words(text), art });
const book = (sections, details = {}) => ({ title: 'The Red Kite', language: 'en', sections, details: cleanDetails({ form: 'picture', author: 'A. Writer', ...details }) });
const art = { type: 'image/png', data: Buffer.from('x'), width: 900, height: 900 };

test('a picture across two pages starts on a left-hand page', () => {
  assert.deepEqual(numberPages([{ layout: 'words-below' }, { layout: 'spread' }, { layout: 'words-only' }]), [
    { from: 3, to: 3, blankBefore: false }, { from: 4, to: 5, blankBefore: false }, { from: 6, to: 6, blankBefore: false },
  ]);
  assert.deepEqual(numberPages([{ layout: 'spread' }]), [{ from: 4, to: 5, blankBefore: true }]);
});

test('a page keeps only settings the app knows, and a chapter without any starts with the words under the picture', () => {
  assert.equal(parsePage('').layout, 'words-below');
  const kept = cleanPage({ layout: 'sideways', x: 400, y: -3, panel: 'dark', extra: 1 });
  assert.equal(kept.layout, 'words-below');
  assert.deepEqual([kept.x, kept.y, kept.panel, 'extra' in kept], [100, 0, 'dark', false]);
  assert.equal(cleanDetails({ author: 'A' }).form, undefined);
  const details = cleanDetails({ form: 'picture' });
  assert.deepEqual([details.trim, details.textSize], ['8.5x8.5', '18']);
  assert.equal(ppiOf({ width: 2625, height: 2625 }, 8.75, 8.75, 'fill'), 300);
});

test('the sheets have title pages, a blank before a picture across two pages, and an even number', () => {
  const made = book([page({ layout: 'spread' }, 'Up.', art), page({}, 'Down.')]);
  assert.deepEqual(sheetsOf(made).map((sheet) => sheet.kind), ['title', 'copyright', 'blank', 'page', 'page', 'page']);
  const html = pictureHtml(made, '2026', 'fonts.css');
  assert.match(html, /size: 8\.625in 8\.75in/);
  assert.equal(html.match(/<section class="sheet/g).length, 6);
  assert.equal(html.match(/Up\./g).length, 1, 'the words of a spread are printed once');
});

test('the printer’s usual complaints are said before exporting', () => {
  const problems = checkPictureBook(book([page({ layout: 'picture-only' }, 'Lost words.'), page({}, 'No art.'), page({ layout: 'words-on-picture' }, 'Small.', art)])).join('\n');
  assert.match(problems, /picture-only layout/);
  assert.match(problems, /no picture yet/);
  assert.match(problems, /about 10[0-9] dots to the inch/);
  assert.match(problems, /no fewer than 24/);
});

test('a picture book goes to RT Press page by page, and a short book with no chapter title', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const zlib = require('node:zlib');
  const { unzipSync, strFromU8 } = require('fflate');
  const { pressQuestions, rtbookOf, toRtbook } = require('../src/main/export/rtbook');
  const { Library } = require('../src/main/storage/library');
  const { Workspace } = require('../src/main/workspace');

  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.from([0, 0, 0, 4, 0, 0, 0, 4, 8, 2, 0, 0, 0]);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.alloc(4 * 13))), chunk('IEND', Buffer.alloc(0))]);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-pbp-'));
  const workspace = new Workspace(new Library(dir));
  workspace.createProject('The Red Kite', 'picture');
  const { project } = workspace;
  const [first] = project.chapters();
  const book = workspace.outline().children.find((node) => node.kind === 'book');
  project.putItem({ id: first.id, body: JSON.stringify(words('Up went the kite.')) });
  const settings = (layout, more = {}) => cleanPage({ ...workspace.loadChapter(first.id).page, layout, ...more });

  assert.throws(() => rtbookOf(project, book.id), /no picture yet on page 3/);
  const file = path.join(dir, 'kite.png');
  fs.writeFileSync(file, png);
  const [added] = await workspace.addPictures({ parentId: first.id, files: [file] });
  workspace.savePage({ id: first.id, page: settings('words-around', { picture: added.id }) });
  assert.throws(() => rtbookOf(project, book.id), /words around a picture yet \(page 3\)/);

  workspace.savePage({ id: first.id, page: settings('spread', { picture: added.id, side: 'right', place: 'top', panel: 'dark', fit: 'whole', x: 20, alt: 'A kite' }) });
  const { json, pictures } = rtbookOf(project, book.id);
  assert.equal(json.format, 2);
  assert.equal(json.bundle.kind, 'picture');
  assert.deepEqual(json.bundle.layout.trim, { width_in: 8.5, height_in: 8.5 });
  assert.equal(json.bundle.layout.fontSize, 18);
  const [page] = json.sections;
  assert.deepEqual([page.type, page.layout, page.fit, page.image.alt], ['page', 'spread', 'margins', 'A kite']);
  assert.deepEqual(page.focus, { x: 0.2, y: 0.5 });
  assert.deepEqual(page.box, { x: 0.55, y: 0, width: 0.4, panel: 'dark' });
  assert.ok(pictures.has(page.image.file));
  assert.ok(page.image.file in unzipSync(new Uint8Array(toRtbook(project, book.id))));
  const asked = pressQuestions(workspace, book.id);
  assert.deepEqual([asked.picture, asked.pageCount, asked.words, asked.answers], [true, 1, 4, null]);

  if (process.env.KEEP_RTBOOK) fs.writeFileSync(path.join(process.env.KEEP_RTBOOK, 'picture.rtbook'), toRtbook(project, book.id));

  workspace.createProject('A Short One', 'short');
  const short = workspace.outline().children.find((node) => node.kind === 'book');
  workspace.project.putItem({ id: workspace.project.chapters()[0].id, body: JSON.stringify(words('Once.')) });
  const sent = JSON.parse(strFromU8(unzipSync(new Uint8Array(toRtbook(workspace.project, short.id)))['book.json']));
  assert.deepEqual([sent.format, sent.bundle.kind, sent.sections[0].title], [2, 'short', '']);
  if (process.env.KEEP_RTBOOK) {
    fs.writeFileSync(path.join(process.env.KEEP_RTBOOK, 'short.rtbook'), toRtbook(workspace.project, short.id));
  }
});
