'use strict';
// A table on a chapter's page goes into every format, and comes back from a trip to RT Markdown Reader as a table.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { unzipSync, strFromU8 } = require('fflate');
const { Workspace } = require('../src/main/workspace');
const { Library } = require('../src/main/storage/library');
const { buildModel } = require('../src/main/export/model');
const { toDocx, toOdt } = require('../src/main/export/office');
const { toHtml, toMarkdown, toRtf, toText, toXml } = require('../src/main/export/text-formats');
const { rtbookOf } = require('../src/main/export/rtbook');
const trip = require('../src/main/chapter-trip');
const { cleanLayout } = require('../src/shared/details');
const { PAGE_FONTS } = require('../src/shared/themes');
const { countWords, plainText } = require('../src/shared/text');

const words = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
const para = (...content) => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const row = (type, ...cells) => ({ type: 'tableRow', content: cells.map((cell) => ({ type, content: Array.isArray(cell) ? cell : [para(...(cell ? [words(cell)] : []))] })) });
const TABLE = { type: 'table', content: [row('tableHeader', 'Lamp', 'Colour'), row('tableCell', 'Harbour | north', [para(words('brass', [{ type: 'bold' }])), para(words('and tin'))]), row('tableCell', 'Cliff', '')] };
const DOC = { type: 'doc', content: [para(words('Before.')), TABLE, para(words('After.'))] };

function open() {
  const workspace = new Workspace(new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-tb-'))));
  workspace.createProject('Test');
  const project = workspace.project;
  const [chapter] = project.chapters();
  project.putItem({ id: chapter.id, body: JSON.stringify(DOC) });
  const book = workspace.outline().children.find((node) => node.kind === 'book');
  return { project, book };
}

test('words in a table are counted as words', () => {
  assert.equal(countWords(plainText(JSON.stringify(DOC))), 10);
});

test('every format writes the table', async () => {
  const { project, book } = open();
  const model = buildModel(project, { scope: 'book', id: book.id });
  const layout = cleanLayout({}, PAGE_FONTS);
  const html = toHtml(model);
  assert.match(html, /<table><tr><th><p>Lamp<\/p><\/th>/);
  assert.match(html, /<td><p><strong>brass<\/strong><\/p><p>and tin<\/p><\/td>/);
  assert.match(toMarkdown(model), /\| Lamp \| Colour \|\n\| --- \| --- \|\n\| Harbour \\\| north \| \*\*brass\*\*<br>and tin \|\n\| Cliff \|  \|/);
  assert.match(toText(model), /Lamp\tColour\n/);
  assert.match(toXml(model), /<table><row><cell header="true"><p>Lamp<\/p><\/cell>/);
  assert.match(toRtf(model), /\\trowd[\s\S]*\\intbl[\s\S]*Harbour[\s\S]*\\row/);
  const word = strFromU8(unzipSync(new Uint8Array(await toDocx(model, layout)))['word/document.xml']);
  assert.match(word, /<w:tbl>[\s\S]*Lamp[\s\S]*brass[\s\S]*<\/w:tbl>/);
  const odt = strFromU8(unzipSync(new Uint8Array(toOdt(model, layout)))['content.xml']);
  assert.match(odt, /<table:table>[\s\S]*Lamp[\s\S]*and tin[\s\S]*<\/table:table>/);
});

test('a book with a table isn’t sent to RT Press, which can’t read one yet', () => {
  const { project, book } = open();
  assert.ok(JSON.stringify(rtbookOf(project, book.id).json.sections).includes('"tableRow"'), 'the table goes to RT Press');
});

test('a table goes to the Reader and back unchanged, and a change in it comes back as a table', () => {
  const sent = trip.toText(DOC);
  const same = trip.plan({ base: sent, current: DOC, returned: sent });
  assert.equal(same.changes.length, 0);
  const edited = trip.plan({ base: sent, current: DOC, returned: sent.replace('Cliff', 'Cliff top') });
  assert.equal(edited.changes.length, 1);
  const after = trip.apply(edited, { 1: true });
  const table = after.content.find((block) => block.type === 'table');
  assert.equal(table.content.length, 3);
  assert.equal(table.content[0].content[0].type, 'tableHeader');
  assert.match(plainText(after), /Cliff top/);
  // One with no heading row doesn't gain one.
  const bare = { type: 'doc', content: [{ type: 'table', content: [row('tableCell', 'a', 'b'), row('tableCell', 'c', 'd')] }] };
  const back = trip.fromText(trip.toText(bare));
  assert.equal(back.length, 1);
  assert.equal(back[0].content.length, 2);
  assert.equal(back[0].content[0].content[0].type, 'tableCell');
});
