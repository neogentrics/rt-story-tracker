'use strict';
// Reading a Notion export ("Markdown & CSV", unzipped). A database is a spreadsheet of its rows and a folder with a Markdown
// page for each row, with a long ID in the file names. This was written without a real export to look at, so it takes the shapes
// broadly: with and without the "_all" spreadsheet, with the ID on the folder or not, and relations written as web addresses or
// as paths to the pages.
const fs = require('node:fs');
const path = require('node:path');

const ID = /(?:^|[\s_-])([0-9a-f]{32})(?=$|_all$)/i;
const stemOf = (file) => path.basename(file, path.extname(file));
const idIn = (name) => ID.exec(name)?.[1].toLowerCase() ?? '';
const withoutId = (name) => name.replace(/_all$/, '').replace(/[\s_-]+[0-9a-f]{32}$/i, '').trim();

function decodePath(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// The page ID in a link's address: a notion.so address, or a path to an exported page.
function idOfTarget(target) {
  if (/^https?:\/\//i.test(target)) {
    // An ID can be written with its dashes, and a page opened over another is named after "p=".
    const address = target.replace(/([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})/gi, '$1$2$3$4$5');
    const found = /[?&]p=([0-9a-f]{32})/i.exec(address) ?? /([0-9a-f]{32})\/?$/i.exec(address.split(/[?#]/)[0]);
    return found ? found[1].toLowerCase() : '';
  }
  return idIn(stemOf(decodePath(target)));
}

const isTarget = (text) => /^https?:\/\/(?:[\w-]+\.)?notion\.(?:so|site)\//i.test(text) || (/\.(?:md|csv)$/i.test(text) && (/%20|\//.test(text) || Boolean(idOfTarget(text))));

// Where the bracket opened at `open` closes, minding brackets inside it, or -1.
function closing(text, open) {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === '(') depth += 1;
    else if (text[at] === ')') {
      depth -= 1;
      if (depth === 0) return at;
    }
  }
  return -1;
}

// A relation written as "Name (address), Other name (address)", as [{ name, id }]. A name can have commas and brackets in it,
// since the address says where it ends. `rest` is anything left over without an address. Null when nothing has one.
function parseRelation(value) {
  const links = [];
  let from = 0;
  let open = value.indexOf(' (');
  while (open !== -1) {
    const bracket = open + 1;
    const end = closing(value, bracket);
    if (end !== -1) {
      const target = value.slice(bracket + 1, end).trim();
      if (isTarget(target)) {
        const name = value.slice(from, open).replace(/^[\s,;]+/, '').trim();
        if (name) links.push({ name, id: idOfTarget(target) });
        from = end + 1;
        open = value.indexOf(' (', from);
        continue;
      }
    }
    open = value.indexOf(' (', open + 2);
  }
  if (!links.length) return null;
  return { links, rest: value.slice(from).replace(/^[\s,;]+/, '').trim() };
}

// Every spreadsheet, page and zip under a folder, without following hidden folders.
function filesUnder(dir, limit) {
  const found = [];
  const walk = (folder, depth) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || found.length > limit) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (depth < 8) walk(full, depth + 1);
      } else if (entry.isFile() && /\.(csv|md|zip)$/i.test(entry.name)) found.push(full);
    }
  };
  walk(dir, 0);
  return found;
}

const sameName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

// The folder of pages that goes with a spreadsheet: beside it, with its name, ID or no ID. Without one, the pages beside it.
function pagesFor(csv) {
  const dir = path.dirname(csv);
  const stem = stemOf(csv).replace(/_all$/, '');
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const folder = entries.find((entry) => entry.isDirectory() && sameName(entry.name, stem))
    ?? entries.find((entry) => entry.isDirectory() && sameName(withoutId(entry.name), withoutId(stem)));
  const from = folder ? path.join(dir, folder.name) : dir;
  return fs.readdirSync(from, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name) && idIn(stemOf(entry.name)))
    .map((entry) => path.join(from, entry.name));
}

// The databases among these spreadsheets. The one with every row ("_all") is used where there are both. A spreadsheet is
// Notion's if its name carries an ID, or its pages' names do.
function databases(csvFiles) {
  const found = new Map();
  for (const file of csvFiles) {
    const stem = stemOf(file);
    const key = path.join(path.dirname(file), stem.replace(/_all$/, '').toLowerCase());
    const held = found.get(key);
    if (!held || /_all$/.test(stem)) found.set(key, file);
  }
  return [...found.values()]
    .filter((file) => idIn(stemOf(file)) || /_all$/.test(stemOf(file)) || pagesFor(file).length > 0)
    .map((file) => ({ file, name: withoutId(stemOf(file)) || stemOf(file) }));
}

// A page: its title, its ID, the "Property: value" lines at the top, and the lines of the page itself.
function readPage(text, file, headers) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const heading = lines.findIndex((line) => /^#\s+\S/.test(line));
  const title = heading === -1 ? withoutId(stemOf(file)) : lines[heading].replace(/^#\s+/, '').trim();
  let at = heading + 1;
  while (at < lines.length && !lines[at].trim()) at += 1;
  const known = new Set(headers.map((header) => header.toLowerCase()));
  const labelled = (line) => {
    const colon = line.indexOf(': ');
    return colon > 0 && known.has(line.slice(0, colon).trim().toLowerCase()) ? [line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 2).trim()] : null;
  };
  const properties = new Map();
  if (at < lines.length && labelled(lines[at])) {
    for (; at < lines.length && lines[at].trim(); at += 1) {
      const pair = labelled(lines[at]);
      if (pair) properties.set(...pair);
    }
    while (at < lines.length && !lines[at].trim()) at += 1;
  }
  return { file, title, id: idIn(stemOf(file)), properties, body: lines.slice(at) };
}

const plainValue = (value) => {
  const relation = parseRelation(value);
  return (relation ? relation.links.map((link) => link.name).join(', ') : value).trim().toLowerCase();
};

// Gives each row its page, by the name in the first column. Where several pages share a name, the one whose properties agree
// best with the row is taken. Returns, for each row, the page or null.
function pairPages(rows, pages, headers) {
  const byTitle = new Map();
  for (const page of pages) {
    const key = page.title.toLowerCase();
    byTitle.set(key, [...(byTitle.get(key) ?? []), page]);
  }
  return rows.map((cells) => {
    const waiting = byTitle.get((cells[0] ?? '').trim().toLowerCase());
    if (!waiting?.length) return null;
    const agreement = (page) => headers.reduce((count, header, at) => {
      const wanted = page.properties.get(header.toLowerCase());
      return wanted !== undefined && plainValue(wanted) === plainValue(cells[at] ?? '') ? count + 1 : count;
    }, 0);
    let best = 0;
    for (let at = 1; at < waiting.length; at += 1) if (agreement(waiting[at]) > agreement(waiting[best])) best = at;
    return waiting.splice(best, 1)[0];
  });
}

module.exports = { databases, filesUnder, idOfTarget, pagesFor, pairPages, parseRelation, readPage };
