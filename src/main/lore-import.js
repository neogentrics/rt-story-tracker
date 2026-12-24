'use strict';
// A folder of pages, brought in as lore: the folders become the tree, and links between the pages become @ links. It reads
// Markdown and plain text, including the pages of an unzipped Notion export. Nothing is fetched and nothing in the folder is
// changed. A page already brought in from the same place isn't brought in twice.
const fs = require('node:fs');
const path = require('node:path');
const { parseRecord, parseType, writeRecord } = require('../shared/records');
const { markdownToBlocks } = require('./import/formats');
const { idOfTarget } = require('./notion-export');

const PAGES = /\.(md|markdown|txt)$/i;
const MAX_PAGES = 5000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DEPTH = 8;
// Private-use characters, which no page of writing has, stand for a link while the Markdown is read.
const [OPEN, MID, CLOSE] = ['', '', ''];

const NOTION_ID = /[\s_-]+[0-9a-f]{32}$/i;
const nameOf = (file) => path.basename(file, path.extname(file)).replace(NOTION_ID, '').trim();
const key = (name) => name.replace(NOTION_ID, '').trim().toLowerCase();

// Every page under the folder, by its path from there with forward slashes.
function pagesUnder(root) {
  const found = [];
  const walk = (folder, depth) => {
    const entries = fs.readdirSync(path.join(root, folder), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || found.length >= MAX_PAGES) continue;
      const rel = folder ? `${folder}/${entry.name}` : entry.name;
      // Shortcuts to elsewhere are neither, so nothing outside the folder is read.
      if (entry.isDirectory() && depth < MAX_DEPTH) walk(rel, depth + 1);
      else if (entry.isFile() && PAGES.test(entry.name)) found.push(rel);
    }
  };
  walk('', 0);
  return found;
}

// The page that stands for a folder: one beside it with its name, or one inside it that is its front page.
function frontOf(folder, files) {
  const parent = path.posix.dirname(folder);
  const name = key(path.posix.basename(folder));
  const beside = files.find((file) => path.posix.dirname(file) === parent && key(nameOf(file)) === name);
  if (beside) return beside;
  return files.find((file) => path.posix.dirname(file) === folder && [name, 'index', 'readme'].includes(key(nameOf(file)))) ?? null;
}

// A page's name and the rest of it. A first heading, or a title at the top, names it.
function readPage(text, file) {
  let body = text.replace(/^﻿/, '').replace(/[-]/g, '');
  let title = '';
  const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(body);
  if (front) {
    title = /^title:\s*(.+)$/im.exec(front[1])?.[1].trim().replace(/^["']|["']$/g, '') ?? '';
    body = body.slice(front[0].length);
  }
  const heading = /^\s*#\s+(.+?)\s*#*\s*(?:\r?\n|$)/.exec(body);
  if (heading && !/\.txt$/i.test(file)) {
    title ||= heading[1];
    body = body.slice(heading[0].length);
  }
  return { title: (title || nameOf(file)).slice(0, 500), body: body.trim() };
}

// Links to other pages are swapped for markers. `find` gives the ID of the page a link means, or nothing.
function markLinks(body, find, problem) {
  const targets = [];
  const marker = (id, text) => `${OPEN}${targets.push(id) - 1}${MID}${text}${CLOSE}`;
  let pictures = 0;
  const marked = body
    .replace(/!\[[^\]]*\]\([^)]*\)|!\[\[[^\]]*\]\]/g, () => {
      pictures += 1;
      return '';
    })
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (whole, name, shown) => {
      const id = find({ name: name.trim() });
      return id ? marker(id, (shown ?? name).trim()) : (shown ?? name).trim();
    })
    .replace(/\[((?:[^[\]]|\[[^\]]*\])+)\]\((<[^>]*>|[^()\s]*(?:\([^()]*\)[^()\s]*)*)(?:\s+"[^"]*")?\)/g, (whole, text, target) => {
      const address = target.replace(/^<|>$/g, '');
      const id = find({ address });
      return id ? marker(id, text) : whole;
    });
  if (pictures) problem(`${pictures} ${pictures === 1 ? 'picture wasn’t' : 'pictures weren’t'} brought in.`);
  return { marked, targets };
}

// The markers, turned into @ marks on the words between them. A link's words can be in several pieces, such as part bold.
function withMentions(blocks, targets) {
  let linked = null;
  const walk = (node) => {
    if (!node.content) return node;
    const content = [];
    for (const child of node.content) {
      if (child.type !== 'text') {
        content.push(walk(child));
        continue;
      }
      for (const piece of child.text.split(new RegExp(`(${OPEN}\\d+${MID}|${CLOSE})`))) {
        if (!piece) continue;
        if (piece.startsWith(OPEN)) linked = targets[Number(piece.slice(1, -1))];
        else if (piece === CLOSE) linked = null;
        else content.push({ ...child, text: piece, ...(linked ? { marks: [...(child.marks ?? []), { type: 'mention', attrs: { id: linked } }] } : {}) });
      }
    }
    return { ...node, content };
  };
  return blocks.map(walk);
}

// A page's notes have two sizes of heading.
const fitHeadings = (block) => (block.type === 'heading' ? { ...block, attrs: { ...block.attrs, level: Math.min(Math.max(block.attrs?.level ?? 2, 2), 3) } } : block);

// `only` says which of the pages under the folder to take, by their path from it.
function importLore(records, root, { only = () => true } = {}) {
  const files = pagesUnder(root).filter(only);
  if (!files.length) throw new Error('There are no Markdown or text pages in that folder.');
  const project = records.project;
  const problems = [];
  const skipped = [];

  return project.db.transaction(() => {
    const typeItem = records.setUpKind('lore');
    const type = parseType(typeItem.details);
    const inside = type.roles.inside;
    const already = new Map(project.recordRows(typeItem.id, { all: true }).map((row) => [parseRecord(row.details).source, row.id]));

    // Folders that hold pages, each with the page standing for it. A folder with none gets an empty page of its name.
    const folders = new Set();
    for (const file of files) {
      for (let folder = path.posix.dirname(file); folder !== '.'; folder = path.posix.dirname(folder)) folders.add(folder);
    }
    const fronts = new Map([...folders].map((folder) => [folder, frontOf(folder, files) ?? `${folder}/`]));
    const stands = new Map([...fronts].map(([folder, file]) => [file, folder]));

    const pages = [...files, ...[...fronts.values()].filter((file) => file.endsWith('/'))].map((file) => {
      const folder = file.endsWith('/') ? file.slice(0, -1) : path.posix.dirname(file);
      // A front page sits where its folder does.
      const home = stands.has(file) ? path.posix.dirname(stands.get(file)) : folder;
      const level = home === '.' ? 0 : home.split('/').length;
      if (file.endsWith('/')) return { file, home, level, title: path.posix.basename(folder).replace(NOTION_ID, '').trim(), body: '' };
      const full = path.join(root, file);
      if (fs.statSync(full).size > MAX_BYTES) {
        problems.push(`${file}: too long to bring in, so its page is empty.`);
        return { file, home, level, title: nameOf(file), body: '' };
      }
      return { file, home, level, ...readPage(fs.readFileSync(full, 'utf8'), file) };
    });

    // Parents are made before what's inside them.
    pages.sort((a, b) => a.level - b.level);
    const made = new Map();
    const fresh = [];
    for (const page of pages) {
      const source = `lore:${page.file}`;
      if (already.has(source)) {
        made.set(page.file, already.get(source));
        skipped.push(page.title);
        continue;
      }
      const above = page.home === '.' ? null : made.get(fronts.get(page.home));
      const record = records.create({ typeId: typeItem.id, title: page.title, values: above && inside ? { [inside]: [above] } : {} });
      const item = project.getItem(record.id);
      project.putItem({ id: record.id, details: writeRecord({ ...parseRecord(item.details), source }) });
      made.set(page.file, record.id);
      fresh.push(page);
    }

    const byName = new Map();
    const byNotion = new Map();
    for (const page of pages) {
      const id = made.get(page.file);
      for (const name of [page.title, nameOf(page.file)]) if (!byName.has(key(name))) byName.set(key(name), id);
      const notion = idOfTarget(page.file);
      if (notion) byNotion.set(notion, id);
    }

    let links = 0;
    for (const page of fresh) {
      if (!page.body) continue;
      const find = ({ name, address }) => {
        if (name !== undefined) return byName.get(key(name.split('/').at(-1))) ?? null;
        if (/^[a-z]+:/i.test(address) && !/notion\.(so|site)/i.test(address)) return null;
        const notion = idOfTarget(address);
        if (notion && byNotion.has(notion)) return byNotion.get(notion);
        let plain = address.split('#')[0].split('?')[0];
        try {
          plain = decodeURIComponent(plain);
        } catch {
          // Left as written.
        }
        if (!plain) return null;
        return made.get(path.posix.normalize(path.posix.join(path.posix.dirname(page.file), plain))) ?? null;
      };
      const { marked, targets } = markLinks(page.body, find, (text) => problems.push(`${page.file}: ${text}`));
      if (!marked.trim()) continue;
      const blocks = /\.txt$/i.test(page.file) ? documentLines(marked) : markdownToBlocks(marked).blocks.map(fitHeadings);
      if (!blocks.length) continue;
      links += targets.length;
      records.save({ id: made.get(page.file), notes: JSON.stringify({ type: 'doc', content: withMentions(blocks, targets) }) });
    }
    return { typeId: typeItem.id, pages: fresh.length, links, skipped: skipped.length, problems: problems.slice(0, 100) };
  })();
}

const documentLines = (text) => text.split(/\r?\n/).filter((line) => line.trim()).map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line.trim() }] }));

module.exports = { importLore, markLinks, withMentions };
