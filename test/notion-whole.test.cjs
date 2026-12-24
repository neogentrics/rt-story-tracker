'use strict';
// A whole Notion export in one go: every database a kind of record, other pages lore, and every page accounted for.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { survey, bringIn } = require('../src/main/notion-whole');
const { Workspace } = require('../src/main/workspace');
const { Library } = require('../src/main/storage/library');

const id = (n) => String(n).padStart(32, 'a');

// Made-up data only. Two databases that point at each other, a loose page with a page inside it, and a picture.
function makeExport() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-notion-'));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write(`Keepers ${id(1)}.csv`, `Name,Home,Age\nOdile,Harbour (Ports%20${id(2)}/Harbour%20${id(21)}.md),40\n`);
  write(`Keepers ${id(1)}/Odile ${id(11)}.md`, '# Odile\n\nHome: Harbour\nAge: 40\n\nKeeps the lamp.\n');
  write(`Ports ${id(2)}.csv`, `Name,Keeper\nHarbour,Odile (Keepers%20${id(1)}/Odile%20${id(11)}.md)\n`);
  write(`Ports ${id(2)}/Harbour ${id(21)}.md`, '# Harbour\n\nA small port.\n');
  write(`Sea lore ${id(3)}.md`, '# Sea lore\n\nTides.\n');
  write(`Sea lore ${id(3)}/Winds ${id(31)}.md`, '# Winds\n\nFrom the west.\n');
  write('picture.png', 'not really a picture');
  return root;
}

function open() {
  const workspace = new Workspace(new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-lib-'))));
  workspace.createProject('Test world');
  return workspace;
}

test('the survey counts the databases, their pages, and the pages outside them', () => {
  const found = survey(makeExport());
  assert.deepEqual(found.databases.map((one) => [one.name, one.rows, one.pages]).sort(), [['Keepers', 1, 1], ['Ports', 1, 1]]);
  assert.equal(found.pages, 4);
  assert.equal(found.loose, 2);
  assert.equal(found.others, 1);
});

test('everything comes in, links between databases are made, and every page is accounted for', () => {
  const workspace = open();
  const dir = makeExport();
  const result = bringIn(workspace.records, dir);
  assert.equal(result.databases, 2);
  assert.equal(result.created, 2);
  assert.equal(result.lorePages, 2);
  assert.ok(result.accounted, result.report);
  assert.match(result.report, /Every page is accounted for\./);
  assert.match(result.report, /1 other file, such as pictures, was not brought in\./);
  const overview = workspace.records.overview();
  const byTitle = (name) => overview.types.find((type) => type.title === name);
  for (const [kind, field, other] of [['Keepers', 'Home', 'Harbour'], ['Ports', 'Keeper', 'Odile']]) {
    const [row] = workspace.project.recordRows(byTitle(kind).id);
    const view = workspace.records.get(row.id);
    const linked = view.record.values[byTitle(kind).fields.find((one) => one.name === field).id];
    assert.equal(workspace.project.getItem(linked[0]).title, other, `${kind}.${field}\n${result.report}`);
  }
  // Again: nothing is doubled.
  const again = bringIn(workspace.records, dir);
  assert.equal(again.created, 0, again.report);
  assert.equal(again.lorePages, 0);
  assert.equal(workspace.project.recordRows(byTitle('Keepers').id).length, 1);
});

test('a database can be left out, and so can the loose pages, and both are said', () => {
  const workspace = open();
  const dir = makeExport();
  const ports = survey(dir).databases.find((one) => one.name === 'Ports');
  const result = bringIn(workspace.records, dir, { skip: [ports.index], lore: false });
  assert.match(result.report, /Ports: left out by your choice/);
  assert.match(result.report, /Not brought in: 2\./);
  assert.ok(result.accounted);
  assert.throws(() => bringIn(workspace.records, dir, { skip: [0, 1], lore: false }), /Nothing is chosen/);
});
