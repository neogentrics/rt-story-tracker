'use strict';
// A picture on a chapter's page goes into every format, comes back from a trip to RT Markdown Reader, and only PNG and JPEG
// files get onto a page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { unzipSync, strFromU8 } = require('fflate');
const { Workspace } = require('../src/main/workspace');
const { Library } = require('../src/main/storage/library');
const { buildModel } = require('../src/main/export/model');
const { toDocx, toOdt } = require('../src/main/export/office');
const { toEpub } = require('../src/main/export/epub');
const { toHtml, toMarkdown, toRtf, toText, toXml } = require('../src/main/export/text-formats');
const { rtbookOf } = require('../src/main/export/rtbook');
const trip = require('../src/main/chapter-trip');
const { cleanLayout } = require('../src/shared/details');
const { PAGE_FONTS } = require('../src/shared/themes');

// A real, small PNG: 3 by 2, all one colour.
function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 90)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

async function open() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-pic-'));
  const workspace = new Workspace(new Library(dir));
  workspace.createProject('Test');
  const project = workspace.project;
  const [chapter] = project.chapters();
  const file = path.join(dir, 'lamp.png');
  fs.writeFileSync(file, png(3, 2));
  const [added] = await workspace.addPictures({ parentId: chapter.id, files: [file] });
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Before.' }] }, { type: 'picture', attrs: { attachment: added.id, alt: 'The lamp' } }] };
  project.putItem({ id: chapter.id, body: JSON.stringify(doc) });
  const book = workspace.outline().children.find((node) => node.kind === 'book');
  return { dir, workspace, project, chapter, book, doc, added };
}

test('only a PNG or JPEG that reads as one gets onto a page', async () => {
  const { dir, workspace, chapter } = await open();
  const words = path.join(dir, 'words.png');
  fs.writeFileSync(words, 'not a picture');
  const web = path.join(dir, 'lamp.webp');
  fs.writeFileSync(web, png(3, 2));
  for (const file of [words, web]) await assert.rejects(workspace.addPictures({ parentId: chapter.id, files: [file] }), /isn’t a PNG or JPEG/);
  assert.equal(workspace.listAttachments(chapter.id).length, 1);
});

test('every format writes the picture', async () => {
  const { project, book, added } = await open();
  const model = () => buildModel(project, { scope: 'book', id: book.id });
  const layout = cleanLayout({}, PAGE_FONTS);
  const data = `data:image/png;base64,${png(3, 2).toString('base64')}`;
  assert.ok(toHtml(model()).includes(`<img src="${data}" alt="The lamp"/>`));
  assert.ok(toMarkdown(model()).includes(`![The lamp](${data})`));
  assert.match(toText(model()), /Before\.\n\n\[Picture: The lamp\]/);
  assert.match(toXml(model()), /<picture name="lamp\.png" description="The lamp"\/>/);
  assert.match(toRtf(model()), /\\pict\\pngblip\\picw3\\pich2\\picwgoal45\\pichgoal30\n89504e47/);
  const word = unzipSync(new Uint8Array(await toDocx(model(), layout)));
  assert.ok(Object.keys(word).some((name) => /^word\/media\/.+\.png$/.test(name)));
  assert.match(strFromU8(word['word/document.xml']), /descr="The lamp"/);
  const odt = unzipSync(new Uint8Array(toOdt(model(), layout)));
  assert.deepEqual(Buffer.from(odt['Pictures/picture-1.png']), png(3, 2));
  assert.match(strFromU8(odt['content.xml']), /xlink:href="Pictures\/picture-1\.png"/);
  assert.match(strFromU8(odt['META-INF/manifest.xml']), /Pictures\/picture-1\.png/);
  const epub = unzipSync(new Uint8Array(toEpub(model())));
  assert.deepEqual(Buffer.from(epub['OEBPS/picture-1.png']), png(3, 2));
  assert.match(strFromU8(epub['OEBPS/chapter-1.xhtml']), /<img src="picture-1\.png" alt="The lamp"\/>/);
  assert.match(strFromU8(epub['OEBPS/content.opf']), /href="picture-1\.png" media-type="image\/png"/);

  const sent = rtbookOf(project, book.id);
  const text = JSON.stringify(sent.json.sections);
  assert.ok(text.includes('"file":"picture-1.png"'), 'the page names the picture');
  assert.equal(text.includes('attachment'), false, 'RT Press is never told this app’s own names');
  assert.equal(sent.pictures.size, 1);
  project.deleteItem?.(added.id);
});

test('a picture goes to the Reader and comes back to its place', async () => {
  const { doc, added } = await open();
  const sent = trip.toText(doc);
  assert.ok(sent.includes(`![The lamp](rtst-picture:${added.id})`));
  assert.equal(trip.plan({ base: sent, current: doc, returned: sent }).changes.length, 0);
  assert.deepEqual(trip.fromText(sent).at(-1), { type: 'picture', attrs: { attachment: added.id, alt: 'The lamp' } });
});
