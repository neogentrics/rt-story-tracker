'use strict';
// A whole Notion export in one go. Every database becomes a kind of record, every other page becomes a lore page, and at the end
// every page in the export is accounted for: in a row, a lore page, left out by choice, or named with the reason it didn't come in.
// Nothing in the folder is changed, and it all lands in one step, so a failure leaves the project as it was.
const fs = require('node:fs');
const path = require('node:path');
const { databases, filesUnder } = require('./notion-export');
const { RecordImporter, SKIP } = require('./records-import');
const { importLore } = require('./lore-import');

const LIMIT = 30000;
const MAX_PROBLEMS = 200;
const count = (number, word) => `${number} ${number === 1 ? word : `${word}s`}`;

// The files that aren't pages or spreadsheets, such as pictures, which don't come in.
function otherFiles(dir) {
  const found = [];
  const walk = (folder, depth) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || found.length > LIMIT) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (depth < 8) walk(full, depth + 1);
      } else if (entry.isFile() && !/\.(csv|md|txt)$/i.test(entry.name)) found.push(full);
    }
  };
  walk(dir, 0);
  return found;
}

// What is in the folder: each database with its rows and the pages that belong to them, and the pages that belong to none.
function survey(dir) {
  const everything = filesUnder(dir, LIMIT);
  if (everything.length > LIMIT) throw new Error('That folder has too many files to bring in at once.');
  const found = databases(everything.filter((file) => /\.csv$/i.test(file)));
  const pages = everything.filter((file) => /\.md$/i.test(file)).map((file) => path.resolve(file));
  if (!found.length && !pages.length) {
    if (everything.some((file) => /\.zip$/i.test(file))) throw new Error('That folder only has zip files. Unzip the export first, then choose the folder.');
    throw new Error('That folder doesn’t look like a Notion export. Choose “Markdown & CSV” in Notion, unzip it, and choose the folder.');
  }
  const taken = new Set();
  const list = found.map(({ name }, index) => {
    const importer = new RecordImporter();
    importer.databases = found;
    try {
      const loaded = importer.loadDatabase(index);
      const own = importer.pageFiles.filter((file) => !taken.has(file));
      own.forEach((file) => taken.add(file));
      return { index, name, rows: loaded.rows, pages: own.length };
    } catch (error) {
      return { index, name, rows: 0, pages: 0, problem: error.message };
    }
  });
  const loose = pages.filter((file) => !taken.has(file));
  return { dir, found, databases: list, pages: pages.length, loose: loose.length, others: otherFiles(dir).length, rowPages: taken };
}

/** `skip` is the indexes of databases to leave out, and `lore` whether pages outside the databases come in. */
function bringIn(records, dir, { skip = [], lore = true } = {}) {
  const seen = survey(dir);
  const left = new Set(Array.isArray(skip) ? skip : []);
  const chosen = seen.databases.filter((one) => !left.has(one.index) && !one.problem);
  if (!chosen.length && !(lore && seen.loose)) throw new Error('Nothing is chosen to bring in.');
  const project = records.project;
  project.backupTo(path.join(path.dirname(project.file), 'backups', 'before-records-import.db'));

  return project.db.transaction(() => {
    const made = new Map(); // database index to the kind it went to
    const problems = [];
    const note = (name, text) => { if (problems.length < MAX_PROBLEMS) problems.push(`${name}: ${text}`); };
    const run = (database) => {
      const importer = new RecordImporter();
      importer.databases = seen.found;
      importer.loadDatabase(database.index);
      let typeItem = made.has(database.index) ? records.typeItem(made.get(database.index)) : null;
      if (!typeItem) {
        // A kind with the database's name is the same thing, unless another database has just gone into it.
        const used = new Set(made.values());
        typeItem = project.recordTypes().find((item) => !used.has(item.id) && item.title.toLowerCase() === database.name.toLowerCase()) ?? null;
      }
      // What plays a part on the timeline needs a calendar to read its dates with.
      let preview = importer.preview(typeItem, { records });
      if (!records.calendar() && preview.sort !== 'none') preview = importer.preview(typeItem, { records, sort: 'none' });
      const mapping = preview.columns.filter((column) => column.target !== SKIP).map(({ label, target }) => ({ label, target }));
      const newTypeName = typeItem ? undefined : records.uniqueTypeName(database.name);
      const result = importer.write(records, importer.plan(records, { typeId: typeItem?.id, newTypeName, mapping, duplicates: 'update', sort: typeItem ? 'none' : preview.sort }));
      made.set(database.index, result.typeId);
      return result;
    };

    const first = chosen.map((database) => ({ database, result: run(database) }));
    // A second time round, so that links to a database that came in later are made too.
    const results = chosen.length > 1 ? first.map(({ database, result }) => ({ database, result, again: run(database) })) : first;

    let pagesIn = 0;
    let already = 0;
    if (lore && seen.loose) {
      const loose = (relative) => !seen.rowPages.has(path.resolve(dir, relative));
      const result = importLore(records, dir, { only: loose });
      pagesIn = result.pages;
      already = result.skipped;
      for (const text of result.problems) note('Pages', text);
    }

    const lines = ['Bringing in a Notion export', ''];
    let inRows = 0;
    let leftOut = 0;
    for (const database of seen.databases) {
      if (database.problem) {
        note(database.name, database.problem);
        lines.push(`${database.name}: not brought in. ${database.problem}`);
        continue;
      }
      const one = results.find((item) => item.database.index === database.index);
      if (!one) {
        leftOut += database.pages;
        lines.push(`${database.name}: left out by your choice (${count(database.rows, 'row')}).`);
        continue;
      }
      const { result } = one;
      const last = one.again ?? result;
      const typeName = records.typeItem(result.typeId).title;
      inRows += database.pages;
      lines.push(`${database.name}: ${count(database.rows, 'row')}, into “${typeName}”: ${result.created} new, ${result.updated} filled in, ${result.skipped} left out. ${count(database.pages, 'page')} with them.`);
      for (const column of last.columns.filter((item) => item.inFile > item.landed)) {
        lines.push(`  ${column.label}: ${column.inFile} in the export, ${column.landed} landed${column.to ? '' : ' (not brought in)'}.`);
      }
      for (const problem of last.problems) note(`${database.name}, ${problem.where}`, problem.message);
    }
    const looseLeft = lore ? Math.max(0, seen.loose - pagesIn - already) : seen.loose;
    // A database that couldn't be read leaves its pages among the loose ones, which are counted there.
    const accounted = inRows + leftOut + pagesIn + already + looseLeft;
    lines.push(
      '',
      `Pages in the export: ${seen.pages}.`,
      `  With a row of a database: ${inRows}.`,
      `  Now lore pages: ${pagesIn}.${already ? ` Already there: ${already}.` : ''}`,
      ...(leftOut ? [`  In databases you left out: ${leftOut}.`] : []),
      ...(looseLeft ? [`  Not brought in: ${looseLeft}.`] : []),
      accounted >= seen.pages ? 'Every page is accounted for.' : `${seen.pages - accounted} not accounted for. Check them against Notion.`,
      ...(seen.others ? ['', `${count(seen.others, 'other file')}, such as pictures, ${seen.others === 1 ? 'was' : 'were'} not brought in.`] : []),
      ...(problems.length ? ['', 'To check:', ...problems.map((text) => `  ${text}`)] : []),
    );
    const sum = (key) => results.reduce((total, one) => total + one.result[key], 0);
    return {
      report: `${lines.join('\n')}\n`,
      databases: results.length,
      created: sum('created'),
      updated: sum('updated'),
      lorePages: pagesIn,
      accounted: accounted >= seen.pages,
      typeId: results[0]?.result.typeId ?? null,
    };
  })();
}

module.exports = { bringIn, survey };
