'use strict';
// A chapter or a record's notes as Claude reads them, and a change to some of those words put back into the saved document.
//
// Claude sees plain text: paragraphs (and headings and list items) with a blank line between them, and a line break inside one as a
// single new line. A change names the old words exactly and the new ones. Only the words that differ are replaced, so everything
// around them keeps its bold, italics, colours, comments and record links.
const { diffArrays } = require('diff');

// A problem to tell Claude about in plain words, as opposed to a fault in the app.
class ToolError extends Error {}

const TEXT_BLOCKS = new Set(['paragraph', 'heading']);
const SEPARATOR = '\n\n';
// These two say something about particular words, so new words only get them when they land inside words that have them.
const ABOUT_WORDS = new Set(['comment', 'mention', 'citation']);
const TOKEN = /\n|[\p{L}\p{N}\p{M}_]+|[^\S\n]+|[\s\S]/gu;

const normalise = (text) => String(text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
const trimLines = (text) => text.replace(/^\n+|\n+$/g, '');

const textOfBlock = (node) => (node.content ?? []).map((child) => (child.type === 'hardBreak' ? '\n' : child.text ?? '')).join('');

function allBlocks(node, found = []) {
  (node.content ?? []).forEach((child, index) => {
    if (TEXT_BLOCKS.has(child.type)) found.push({ node: child, parent: node, index });
    else allBlocks(child, found);
  });
  return found;
}

// The text, and where each block with words in it starts in that text.
function read(document) {
  const blocks = [];
  let at = 0;
  for (const block of allBlocks(document)) {
    const text = textOfBlock(block.node);
    if (!text) continue;
    blocks.push({ ...block, text, start: at });
    at += text.length + SEPARATOR.length;
  }
  return { text: blocks.map((block) => block.text).join(SEPARATOR), blocks };
}

const documentText = (document) => read(document).text;

// One entry for each character or line break, with the marks on it.
function unitsOf(node) {
  const units = [];
  for (const child of node.content ?? []) {
    if (child.type === 'hardBreak') units.push({ char: '\n', br: true, marks: child.marks ?? [] });
    else for (const char of String(child.text ?? '').split('')) units.push({ char, marks: child.marks ?? [] });
  }
  return units;
}

const tokensOf = (units) => {
  const tokens = [];
  let at = 0;
  for (const [token] of units.map((unit) => unit.char).join('').matchAll(TOKEN)) {
    tokens.push({ key: token, units: units.slice(at, at + token.length) });
    at += token.length;
  }
  return tokens;
};

function contentOf(units) {
  const content = [];
  for (const unit of units) {
    const marks = unit.marks.length ? { marks: structuredClone(unit.marks) } : {};
    if (unit.br) {
      content.push({ type: 'hardBreak', ...marks });
      continue;
    }
    const last = content.at(-1);
    if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(unit.marks)) last.text += unit.char;
    else content.push({ type: 'text', text: unit.char, ...marks });
  }
  return content;
}

function setContent(node, units) {
  if (units.length) node.content = contentOf(units);
  else delete node.content;
}

// The marks new words get. Their look comes from the first word they take the place of, or the one before. A comment or a record link
// stays only when the words on both sides have the very same one.
function marksFor(removed, before, after) {
  const look = (removed ?? before ?? after)?.marks ?? [];
  const same = (mark) => [before, after].every((unit) => unit?.marks.some((other) => JSON.stringify(other) === JSON.stringify(mark)));
  const kept = look.filter((mark) => !ABOUT_WORDS.has(mark.type));
  for (const mark of before?.marks ?? []) if (ABOUT_WORDS.has(mark.type) && same(mark)) kept.push(mark);
  // The order the editor would save them in is the order they were in.
  const order = (before ?? removed ?? after)?.marks.map((mark) => mark.type) ?? [];
  return kept.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}

const newUnits = (text, marks) => text.split('').map((char) => (char === '\n' ? { char, br: true, marks } : { char, marks }));

// `tokens` of the old words, some of which may be breaks between blocks ({ block }), against the new words, where a blank line is such a
// break. Gives the tokens of the result.
function merge(tokens, pieces, around) {
  const wanted = [];
  pieces.forEach((piece, at) => {
    if (at) wanted.push({ key: SEPARATOR, block: null });
    wanted.push(...tokensOf(newUnits(piece, [])));
  });
  const parts = diffArrays(tokens, wanted, { comparator: (a, b) => a.key === b.key });
  const out = [];
  let used = 0;
  let removed = null;
  const lastUnit = () => {
    const token = out.at(-1);
    if (!token) return around.before;
    return token.units?.at(-1) ?? null;
  };
  parts.forEach((part, at) => {
    if (part.removed) {
      removed = part.value.find((token) => token.units)?.units[0] ?? null;
      used += part.value.length;
      return;
    }
    if (!part.added) {
      out.push(...tokens.slice(used, used + part.value.length));
      used += part.value.length;
      removed = null;
      return;
    }
    // A change can come as the new words first and then the old ones leaving.
    const leaving = removed ?? (parts[at + 1]?.removed ? parts[at + 1].value.find((token) => token.units)?.units[0] : null);
    const next = tokens.slice(used + (parts[at + 1]?.removed ? parts[at + 1].value.length : 0)).find((token) => token.units)?.units[0] ?? around.after;
    const marks = marksFor(leaving, lastUnit(), next);
    for (const token of part.value) out.push(token.units ? { key: token.key, units: token.units.map((unit) => ({ ...unit, marks })) } : token);
    removed = null;
  });
  return out;
}

// A new block started by Claude's words: a paragraph, laid out like the one before it.
const freshBlock = (previous) => (previous.type === 'paragraph' && previous.attrs ? { type: 'paragraph', attrs: { ...previous.attrs } } : { type: 'paragraph' });

// New paragraphs from plain words, for a new chapter or notes that were empty.
function blocksFromText(text) {
  const clean = trimLines(normalise(text));
  if (!clean) return [{ type: 'paragraph' }];
  return clean.split(/\n{2,}/).map((piece) => {
    const node = { type: 'paragraph' };
    setContent(node, newUnits(piece, []));
    return node;
  });
}

const documentFrom = (text) => ({ type: 'doc', content: blocksFromText(text) });

// The document with `oldText` replaced by `newText`. The old words have to be there exactly once, so a change can't land in the wrong
// place. The document passed in is left alone.
function applyChange(document, oldText, newText) {
  if (typeof oldText !== 'string' || typeof newText !== 'string') throw new ToolError('Give old_text, copied exactly from the text, and new_text.');
  const from = trimLines(normalise(oldText));
  const to = trimLines(normalise(newText));
  const copy = structuredClone(document);
  const { text, blocks } = read(copy);
  if (!from) {
    if (text) throw new ToolError('old_text is empty. Copy the words to replace exactly from the text.');
    if (!to) throw new ToolError('new_text is empty too, so nothing would change.');
    return documentFrom(to);
  }
  if (from === to) throw new ToolError('old_text and new_text are the same.');
  const at = text.indexOf(from);
  if (at < 0) throw new ToolError('old_text isn’t there. Read it again and copy the words exactly.');
  if (text.indexOf(from, at + 1) >= 0) throw new ToolError('old_text appears more than once. Include more of the words around it.');
  const end = at + from.length;
  const first = blocks.findIndex((block) => at < block.start + block.text.length && at >= block.start);
  const last = blocks.findIndex((block) => end <= block.start + block.text.length && end > block.start);
  if (first < 0 || last < 0) throw new ToolError('old_text isn’t there. Read it again and copy the words exactly.');
  const spanned = blocks.slice(first, last + 1);
  const { parent } = spanned[0];
  const between = parent.content.slice(spanned[0].index, spanned.at(-1).index + 1);
  if (spanned.some((block) => block.parent !== parent) || between.some((node) => !TEXT_BLOCKS.has(node.type))) {
    throw new ToolError('That runs across a list, a quote or a scene break. Change it in smaller pieces, one at a time.');
  }
  const startIn = at - spanned[0].start;
  const endIn = end - spanned.at(-1).start;
  const pieces = to.split(/\n{2,}/);

  // The same number of paragraphs before and after: each is changed where it is, and keeps its kind and its layout.
  if (pieces.length === spanned.length) {
    spanned.forEach((block, number) => {
      const units = unitsOf(block.node);
      const begin = number === 0 ? startIn : 0;
      const stop = number === spanned.length - 1 ? endIn : units.length;
      const changed = merge(tokensOf(units.slice(begin, stop)), [pieces[number]], { before: units[begin - 1] ?? null, after: units[stop] ?? null });
      setContent(block.node, [...units.slice(0, begin), ...changed.flatMap((token) => token.units), ...units.slice(stop)]);
    });
    return copy;
  }

  const head = unitsOf(spanned[0].node).slice(0, startIn);
  const tailBlock = spanned.at(-1).node;
  const tail = unitsOf(tailBlock).slice(endIn);
  const tokens = [];
  between.forEach((node, number) => {
    const units = unitsOf(node);
    if (number) tokens.push({ key: SEPARATOR, block: node });
    tokens.push(...tokensOf(units.slice(number === 0 ? startIn : 0, number === between.length - 1 ? endIn : units.length)));
  });
  const merged = merge(tokens, pieces, { before: head.at(-1) ?? null, after: tail[0] ?? null });
  const made = [{ node: between[0], units: [...head] }];
  for (const token of merged) {
    if (token.units) made.at(-1).units.push(...token.units);
    else made.push({ node: token.block ?? freshBlock(made.at(-1).node), units: [] });
  }
  made.at(-1).units.push(...tail);
  let nodes = made.map(({ node, units }) => {
    const out = { type: node.type, ...(node.attrs ? { attrs: { ...node.attrs } } : {}) };
    setContent(out, units);
    return out;
  });
  // Words taken out altogether don't leave an empty paragraph behind, where there's something else to stand there.
  const removedAll = !to && !head.length && !tail.length;
  if (removedAll && parent.content.length > between.length) nodes = [];
  parent.content.splice(spanned[0].index, between.length, ...nodes);
  return copy;
}

module.exports = { ToolError, applyChange, documentFrom, documentText };
