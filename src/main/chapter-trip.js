'use strict';
// A chapter edited in RT Markdown Reader and brought back (3.16.2). This is the part that decides: what changed on each side
// since it was sent, and what the chapter is once the author has kept or rejected each change. It only compares and builds;
// nothing here reads or saves anything.
//
// The two sides are compared block by block (paragraph, heading, list, quote, break) as Markdown, because that's all that
// travels. A block nobody changed is the chapter's own, untouched, so its comments, colours and links to records stay.
const { blockMarkdown } = require('./export/text-formats');
const { markdownToBlocks } = require('./import/formats');

// Marks Markdown can't carry. A paragraph replaced by one from the Reader loses them, so the author is told first.
const CARRIED = new Set(['bold', 'italic', 'strike', 'underline', 'subscript', 'superscript']);

// The export writes a chapter's headings two levels down (under the book's and the chapter's titles), so put them back.
const lower = (block) => (block.type === 'heading' ? { ...block, attrs: { ...block.attrs, level: Math.max(1, block.attrs.level - 2) } } : block);

// What goes to the Reader: the chapter's own words, with no title or front matter.
const toText = (document) => (document.content ?? []).map((block) => blockMarkdown(block)).filter(Boolean).join('\n\n');
const fromText = (text) => markdownToBlocks(text, { page: true }).blocks.map(lower);

// Two blocks are the same if they'd read the same after the trip there and back.
const keyOf = (block) => fromText(blockMarkdown(block)).map((again) => blockMarkdown(again)).join('\n\n');

// The chapter's blocks, each with its words. A block with none (an empty paragraph, used as space) goes with the one before
// it, and is never thrown away.
function unitsOf(blocks) {
  const units = [];
  const lead = [];
  for (const block of blocks) {
    const key = keyOf(block);
    if (key) units.push({ blocks: [block], extras: [], key });
    else if (units.length) units.at(-1).extras.push(block);
    else lead.push(block);
  }
  return { lead, units };
}

// Which entries of `a` and `b` are the same ones, in order: the longest common run. Gives a map of a's place to b's.
function matches(a, b) {
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const map = new Map();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { map.set(i, j); i += 1; j += 1; } else if (table[i + 1][j] >= table[i][j + 1]) i += 1; else j += 1;
  }
  return map;
}

const same = (a, b) => a.length === b.length && a.every((value, at) => value === b[at]);

function loses(blocks) {
  const walk = (node) => (node.marks ?? []).some((mark) => !CARRIED.has(mark.type)) || Boolean(node.attrs?.textAlign && node.attrs.textAlign !== 'left') || (node.content ?? []).some(walk);
  return blocks.some(walk);
}

/**
 * @param {{ base: string, current: object, returned: string }} input what was sent, the chapter now, and what came back
 * @returns {{ lead: object[], regions: object[], changes: object[] }}
 */
function plan({ base, current, returned }) {
  const { lead, units } = unitsOf(current.content ?? []);
  const sent = unitsOf(fromText(base)).units.map((unit) => unit.key);
  const theirs = unitsOf(fromText(returned)).units;
  const mineKeys = units.map((unit) => unit.key);
  const theirKeys = theirs.map((unit) => unit.key);
  const toMine = matches(sent, mineKeys);
  const toTheirs = matches(sent, theirKeys);

  const regions = [];
  const changes = [];
  let [b, m, t] = [0, 0, 0];
  const between = (bEnd, mEnd, tEnd) => {
    const was = sent.slice(b, bEnd);
    const mine = units.slice(m, mEnd);
    const back = theirs.slice(t, tEnd);
    const wasMine = mine.map((unit) => unit.key);
    const nowTheirs = back.map((unit) => unit.key);
    // Nothing came back changed here, or both sides made the same change: the chapter stays as it is.
    if (same(was, nowTheirs) || same(wasMine, nowTheirs)) {
      if (mine.length) regions.push({ mine });
      return;
    }
    const id = changes.length + 1;
    const before = units.slice(0, m).at(-1)?.key ?? '';
    changes.push({
      id,
      paragraph: m + 1,
      after: before.replace(/\s+/g, ' ').slice(-60),
      yours: wasMine.join('\n\n'),
      theirs: nowTheirs.join('\n\n'),
      both: !same(was, wasMine),
      loses: loses(mine.flatMap((unit) => unit.blocks)),
    });
    regions.push({ mine, back, id });
  };
  for (let at = 0; at < sent.length; at += 1) {
    if (!toMine.has(at) || !toTheirs.has(at)) continue;
    between(at, toMine.get(at), toTheirs.get(at));
    [b, m, t] = [at, toMine.get(at), toTheirs.get(at)];
    regions.push({ mine: [units[m]] });
    [b, m, t] = [at + 1, m + 1, t + 1];
  }
  between(sent.length, units.length, theirs.length);
  return { lead, regions, changes };
}

/**
 * The chapter after the author's choices. Every change needs one: true takes the Reader's words, false keeps the chapter's.
 * @returns {object} a document
 */
function apply({ lead, regions }, choices) {
  const content = [...lead];
  const keep = (unit) => content.push(...unit.blocks, ...unit.extras);
  for (const region of regions) {
    if (region.id === undefined) { region.mine.forEach(keep); continue; }
    if (typeof choices?.[region.id] !== 'boolean') throw new Error('Choose keep or reject for every change.');
    if (!choices[region.id]) { region.mine.forEach(keep); continue; }
    for (const unit of region.back) content.push(...unit.blocks);
    for (const unit of region.mine) content.push(...unit.extras);
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

module.exports = { apply, fromText, matches, plan, toText };
