'use strict';
// A book sent back by RT Press with its corrections (App Link `send_back`; RT Press's docs/design/rtbook.md, "Sent back"). This is
// the part that reads the file and decides: what Press changed since the book arrived there, and what each chapter is once the
// author has taken or refused each change. Press holds only bold and italic, so the chapter's other looks are kept.
const fs = require('node:fs');
const path = require('node:path');
const { strFromU8, unzipSync } = require('fflate');
const { fromText, matches, plan, toText } = require('./chapter-trip');

const MAX_FILE = 64 * 1024 * 1024;
const MAX_JSON = 32 * 1024 * 1024;
const MAX_NOTE = 2000;
const MAX_SECTIONS = 2000;
// The looks Press holds. Every other one is the chapter's own.
const HELD = new Set(['bold', 'italic']);
const PLAIN_NODES = new Set(['text', 'hardBreak', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'horizontalRule', 'sceneBreak']);
const BAD = 'That isn’t a book RT Press sent back.';

const str = (value, max = 500) => (typeof value === 'string' ? value.slice(0, max) : '');
// Tables and pictures can't be changed in Press, so they're left out of what's compared and stay where they are here.
const FIXED = new Set(['table', 'picture']);
const blocksOf = (section) => (Array.isArray(section?.document?.content) ? section.document.content : []);
const textOf = (section) => toText({ content: blocksOf(section).filter((block) => !FIXED.has(block?.type)) });
const fixedIn = (section) => blocksOf(section).filter((block) => FIXED.has(block?.type)).length;

// Reads the whole file, since Press deletes it once it's answered. Only the words come out of it, as Markdown.
function readReturn(file, bookId) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !/\.rtbook$/i.test(file)) throw new Error(BAD);
  let json;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_FILE) throw new Error(BAD);
    const entries = unzipSync(fs.readFileSync(file), { filter: (entry) => entry.name === 'book.json' && entry.originalSize <= MAX_JSON });
    json = JSON.parse(strFromU8(entries['book.json']));
  } catch {
    throw new Error(BAD);
  }
  const { sections, return: back } = json ?? {};
  if (json?.format !== 1 || json.id !== bookId || !Array.isArray(sections) || !Array.isArray(back?.base) || sections.length > MAX_SECTIONS) throw new Error(BAD);
  const before = new Map(back.base.filter((section) => typeof section?.id === 'string').map((section) => [section.id, section]));
  // A table or picture that was there and isn't now was taken out in Press. The author is told, and takes it out here if wanted.
  const takenOut = sections.reduce((sum, section) => sum + Math.max(0, fixedIn(before.get(section?.id)) - fixedIn(section)), 0);
  return {
    bookId,
    takenOut,
    title: str(json.title),
    note: str(back.note, MAX_NOTE),
    sections: sections
      .filter((section) => typeof section?.id === 'string' && before.has(section.id))
      .map((section) => {
        const base = before.get(section.id);
        return { id: section.id, base: { title: str(base.title), text: textOf(base) }, theirs: { title: str(section.title), text: textOf(section) } };
      }),
  };
}

// The block as Press would have it: no looks it doesn't hold, so that an underline never reads as an edit.
function asPress(node) {
  // Compared as nothing at all, so it's never offered as a change.
  if (FIXED.has(node.type)) return { type: 'paragraph' };
  const copy = { ...node };
  if (copy.marks) copy.marks = copy.marks.filter((mark) => HELD.has(mark.type));
  if (copy.attrs?.textAlign) copy.attrs = { ...copy.attrs, textAlign: null };
  if (copy.content) copy.content = copy.content.map(asPress);
  return copy;
}

const special = (node) => !PLAIN_NODES.has(node.type) || Boolean(node.content?.some(special));
const dressed = (node) => (node.marks ?? []).some((mark) => !HELD.has(mark.type)) || Boolean(node.attrs?.textAlign && node.attrs.textAlign !== 'left') || Boolean(node.content?.some(dressed));

// The words and the spaces and marks between them, each with its looks.
const tokens = (block) =>
  (block.content ?? []).flatMap((node) =>
    node.type === 'text'
      ? node.text.split(/(\s+|[^\p{L}\p{N}\s])/u).filter(Boolean).map((text) => ({ type: 'text', text, marks: node.marks ?? [] }))
      : [{ ...node, text: '\n' }]);

const textblock = (block) => (block?.type === 'paragraph' || block?.type === 'heading') && !(block.content ?? []).some((node) => node.type !== 'text' && node.type !== 'hardBreak');

// Press's words in the chapter's paragraph: words that are the same keep their other looks, and the paragraph its alignment.
// `lost` says whether any look went with a word that changed.
function carry(mine, theirs) {
  const old = tokens(mine);
  const now = tokens(theirs);
  const same = matches(old.map((token) => token.text), now.map((token) => token.text));
  const from = new Map([...same].map(([a, b]) => [b, old[a]]));
  const content = [];
  now.forEach((token, at) => {
    if (token.type !== 'text') {
      content.push({ type: 'hardBreak' });
      return;
    }
    const marks = [...(from.get(at)?.marks ?? []).filter((mark) => !HELD.has(mark.type)), ...token.marks.filter((mark) => HELD.has(mark.type))];
    const last = content.at(-1);
    if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) last.text += token.text;
    else content.push({ type: 'text', text: token.text, ...(marks.length ? { marks } : {}) });
  });
  const lost = old.some((token, at) => !same.has(at) && (token.marks ?? []).some((mark) => !HELD.has(mark.type)));
  return { block: { ...mine, content }, lost };
}

// One chapter's changes. Gives what `apply` (./chapter-trip.js) needs, over the chapter's own blocks.
function planChapter({ current, base, returned }) {
  const own = new Map();
  const stripped = (current.content ?? []).map((block) => {
    const copy = asPress(block);
    own.set(copy, block);
    return copy;
  });
  const made = plan({ base, current: { type: 'doc', content: stripped }, returned });
  const back = (block) => own.get(block) ?? block;
  made.lead = made.lead.map(back);
  for (const region of made.regions) region.mine = region.mine.map((unit) => ({ ...unit, blocks: unit.blocks.map(back), extras: unit.extras.map(back) }));
  for (const change of made.changes) {
    const region = made.regions.find((one) => one.id === change.id);
    const mine = region.mine.flatMap((unit) => unit.blocks);
    const theirs = region.back.flatMap((unit) => unit.blocks);
    const paired = mine.length === theirs.length && mine.every((block, at) => textblock(block) && textblock(theirs[at]) && block.type === theirs[at].type);
    if (paired) {
      const carried = mine.map((block, at) => carry(block, theirs[at]));
      region.back = carried.map(({ block }) => ({ blocks: [block], extras: [] }));
      change.loses = carried.some(({ lost }) => lost);
    } else {
      change.loses = mine.some(dressed) || mine.some(special);
    }
  }
  return made;
}

module.exports = { carry, fromText, planChapter, readReturn };
