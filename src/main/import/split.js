'use strict';
// One long file into chapters. The author sees the result before anything is saved and can pick another way to split it.
const { countWords, plainText } = require('../../shared/text');

const CHAPTER_LINE = /^(chapter|ch\.|book|part)\s+([0-9]+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty[a-z-]*|thirty[a-z-]*|forty[a-z-]*|fifty[a-z-]*)\b|^(prologue|epilogue|interlude|foreword|preface|introduction|afterword|acknowledg(e)?ments)\b/i;
const PART_LINE = /^part\s+/i;
const MAX_LINE = 90;

const textOf = (block) => (block.content ?? []).map((node) => node.text ?? ' ').join('').trim();

function isChapterLine(block) {
  if (block.type !== 'paragraph' && block.type !== 'heading') return false;
  const text = textOf(block);
  return text.length <= MAX_LINE && CHAPTER_LINE.test(text);
}

// How the file is put together, where its headings say: parts with their chapters a level below, or "Chapter One" lines sitting
// over the chapters' real titles.

const NUMBER = '(?:[0-9]+|[ivxlcdm]+|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)';
const PART_HEADING = new RegExp(`^(?:part|act)\\s+${NUMBER}\\b`, 'i');
const LABEL = new RegExp(`^(?:chapter|ch\\.?)\\s+${NUMBER}\\s*[.:]?$`, 'i');
const SPECIAL = /^(prologue|epilogue|interlude|foreword|preface|introduction|afterword|acknowledg(e)?ments|dedication|appendix)\b/i;
// More writing than an epigraph between a part and its first heading means the part is the chapter, and the headings are scenes.
const MAX_PART_OPENING = 80;

const isPartHeading = (block) => block.type === 'heading' && PART_HEADING.test(textOf(block));
const isLabelFor = (block, next) => block.type === 'paragraph' && LABEL.test(textOf(block))
  && next?.type === 'heading' && !LABEL.test(textOf(next)) && !PART_HEADING.test(textOf(next));

function labelledLevel(blocks) {
  const counts = new Map();
  blocks.forEach((block, at) => {
    if (isLabelFor(block, blocks[at + 1])) counts.set(blocks[at + 1].attrs.level, (counts.get(blocks[at + 1].attrs.level) ?? 0) + 1);
  });
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  return best?.[1] >= 2 ? best[0] : null;
}

// The levels parts and chapters are at, or null if the file isn't laid out that way. `partLevel` is null with no parts.
function structureOf(blocks) {
  const headings = blocks.map((block, at) => ({ block, at })).filter(({ block }) => block.type === 'heading');
  let chapterLevel = labelledLevel(blocks);
  let partLevel = null;
  if (chapterLevel) {
    const above = headings.filter(({ block }) => block.attrs.level < chapterLevel);
    const nearest = above.length ? Math.max(...above.map(({ block }) => block.attrs.level)) : null;
    const candidates = above.filter(({ block }) => block.attrs.level === nearest);
    // One heading over everything is the book's title, unless it calls itself a part.
    if (candidates.length >= 2 || candidates.some(({ block }) => isPartHeading(block))) partLevel = nearest;
  } else {
    const parts = headings.filter(({ block }) => isPartHeading(block));
    if (parts.length === 0) return null;
    partLevel = parts[0].block.attrs.level;
    if (parts.some(({ block }) => block.attrs.level !== partLevel)) return null;
    const inside = headings.filter(({ at }) => at > parts[0].at);
    // Chapters at the parts' own level are split at their headings, the ordinary way.
    if (inside.some(({ block }) => block.attrs.level < partLevel || (block.attrs.level === partLevel && !isPartHeading(block) && !SPECIAL.test(textOf(block))))) return null;
    const below = inside.filter(({ block }) => block.attrs.level > partLevel);
    if (below.length < 2) return null;
    chapterLevel = Math.min(...below.map(({ block }) => block.attrs.level));
    for (const part of parts) {
      const next = headings.find(({ at }) => at > part.at);
      const opening = blocks.slice(part.at + 1, next ? next.at : blocks.length);
      if (wordsIn(opening) > MAX_PART_OPENING) return null;
    }
  }
  return { partLevel, chapterLevel };
}

function roleIn({ partLevel, chapterLevel }, block) {
  if (block.type !== 'heading') return null;
  const { level } = block.attrs;
  if (level === chapterLevel) return 'chapter';
  if (level === partLevel) return SPECIAL.test(textOf(block)) ? 'chapter' : 'part';
  // A prologue can sit above the chapters' level, beside the parts or the title.
  if (level < chapterLevel && SPECIAL.test(textOf(block))) return 'chapter';
  return null;
}

// A title page: the few short lines before the writing starts. It only counts as one if a line in it says so, such as "Book 1"
// or "by" a name, so a short first chapter or an epigraph is never taken for one.

const TITLE_PAGE_SIGNS = [
  new RegExp(`^(?:book|volume|vol\\.?)\\s+${NUMBER}\\b`, 'i'),
  /^[Bb]y\s+\p{Lu}/u,
  /^an?\s+(?:[\p{L}-]+\s+){0,3}(?:novel|novella|memoir)\.?$/iu,
  /^(?:copyright\b|©)/i,
  /^all rights reserved\b/i,
];
const EXTENSION = /\.(docx|odt|rtf|md|markdown|mdown|txt|text|html?|pages)$/i;
const sameName = (text) => String(text ?? '').replace(EXTENSION, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const withoutExtension = (title) => String(title ?? '').replace(EXTENSION, '').trim() || title;

function titlePageOf(blocks, name, structure) {
  let end = 0;
  let sure = false;
  for (; end < blocks.length && end < 15; end += 1) {
    const block = blocks[end];
    if (block.type === 'horizontalRule') continue;
    if (block.type !== 'paragraph' && block.type !== 'heading') break;
    const text = textOf(block);
    const sign = TITLE_PAGE_SIGNS.some((pattern) => pattern.test(text)) || (sameName(text) !== '' && sameName(text) === sameName(name));
    const titleOverParts = end === 0 && structure && block.type === 'heading' && !roleIn(structure, block);
    if (titleOverParts) {
      sure = true;
      continue;
    }
    if (sign && text.split(/\s+/).length <= 20) {
      sure = true;
      continue;
    }
    if (PART_HEADING.test(text) || LABEL.test(text) || SPECIAL.test(text) || isChapterLine(block)) break;
    // Otherwise only the title at the very top, or a short line with no sentence in it, such as a subtitle or a name.
    if (block.type === 'heading' && (end > 0 || (structure && roleIn(structure, block)))) break;
    if (text.split(/\s+/).length > 12 || /[.!?…]["'”’]?$/.test(text)) break;
  }
  const next = blocks[end];
  if (!sure || !next || !(next.type === 'heading' || isChapterLine(next) || isLabelFor(next, blocks[end + 1]))) return null;
  const page = blocks.slice(0, end).filter((block) => block.type !== 'horizontalRule');
  if (page.length === 0) return null;
  return { end, lines: page.map(textOf), title: page[0].type === 'heading' ? withoutExtension(textOf(page[0])) : null };
}

function splitByStructure(blocks, structure, fallbackTitle) {
  const sections = [];
  const labels = [];
  let current = null;
  let part = null;
  let opening = [];
  const open = (title, more = {}) => {
    current = { type: 'chapter', title, blocks: opening, ...more };
    opening = [];
    sections.push(current);
  };
  // Words under a part's heading with no chapter after them are a chapter of their own.
  const closePart = () => {
    if (opening.length) open(part ?? fallbackTitle, { named: true });
  };
  blocks.forEach((block, at) => {
    if (isLabelFor(block, blocks[at + 1]) && blocks[at + 1].attrs.level === structure.chapterLevel) {
      labels.push(textOf(block));
      return;
    }
    const role = roleIn(structure, block);
    if (role === 'part') {
      closePart();
      part = textOf(block);
      sections.push({ type: 'part', title: part });
      current = null;
    } else if (role === 'chapter') {
      open(textOf(block));
    } else if (current) {
      current.blocks.push(normaliseBlock(block));
    } else if (part !== null) {
      opening.push(normaliseBlock(block));
    } else {
      open(fallbackTitle, { named: true });
      current.blocks.push(normaliseBlock(block));
    }
  });
  closePart();
  return { sections, labels };
}

function matcher(mode) {
  if (mode === 'h1') return (block) => block.type === 'heading' && block.attrs.level === 1;
  if (mode === 'h2') return (block) => block.type === 'heading' && block.attrs.level <= 2;
  if (mode === 'pattern') return isChapterLine;
  return () => false;
}

function countFor(blocks, mode) {
  return blocks.filter(matcher(mode)).length;
}

// `name` is what the file is called, to know its title when a title page repeats it. `legacy` splits the way the app did up to
// 3.16.3, with no parts from headings and no title pages: see ../folder/recheck.js.
function splitOptions(all, { name = '', legacy = false } = {}) {
  const options = [];
  const structure = legacy ? null : structureOf(all);
  const page = legacy ? null : titlePageOf(all, name, structure);
  const blocks = page ? all.slice(page.end) : all;
  if (structure) {
    const { sections } = splitByStructure(blocks, structure, name);
    const parts = sections.filter((section) => section.type === 'part').length;
    const chapters = sections.length - parts;
    options.push({ mode: 'outline', label: parts ? `At parts and their chapters (${parts} ${parts === 1 ? 'part' : 'parts'}, ${chapters} ${chapters === 1 ? 'chapter' : 'chapters'})` : `At the titles under chapter labels (${chapters})` });
  }
  const h1 = countFor(blocks, 'h1');
  const h2 = countFor(blocks, 'h2');
  const lines = countFor(blocks, 'pattern');
  // With its title page set aside, a file with one chapter is still split, or the title page would stay in it.
  const enough = page ? 1 : 2;
  if (lines >= enough) options.push({ mode: 'pattern', label: `At chapter titles (${lines})` });
  if (h1 >= enough) options.push({ mode: 'h1', label: `At main headings (${h1})` });
  if (h2 > h1 && h2 >= enough) options.push({ mode: 'h2', label: `At main headings and subheadings (${h2})` });
  options.push({ mode: 'none', label: 'Keep it as one chapter' });
  return options;
}

// The editor has Heading 1 to 6, so anything deeper becomes Heading 6.
function normaliseBlock(block) {
  if (block.type !== 'heading') return block;
  const { bookTitle, ...rest } = block;
  return { ...rest, attrs: { ...block.attrs, level: Math.min(6, block.attrs.level) } };
}

// Returns the sections. What was in the file and went into none of them is on the array as `leftOut`.
function splitBlocks(all, mode, fallbackTitle, { legacy = false } = {}) {
  const structure = legacy || mode === 'none' ? null : structureOf(all);
  const page = legacy || mode === 'none' ? null : titlePageOf(all, fallbackTitle, structure);
  const blocks = page ? all.slice(page.end) : all;
  let sections;
  let labels = [];
  if (mode === 'outline' && structure) ({ sections, labels } = splitByStructure(blocks, structure, fallbackTitle));
  else sections = splitPlain(blocks, mode, fallbackTitle);
  return Object.assign(sections, { leftOut: { titlePage: page?.lines ?? [], labels }, pageTitle: page?.title ?? null });
}

function splitPlain(blocks, mode, fallbackTitle) {
  if (mode === 'none') {
    const [top, ...rest] = blocks;
    if (top?.type === 'heading' && rest.length) return [{ type: 'chapter', title: textOf(top), blocks: rest.map(normaliseBlock) }];
    return [{ type: 'chapter', title: fallbackTitle, named: true, blocks: blocks.map(normaliseBlock) }];
  }
  const isBreak = matcher(mode);
  const sections = [];
  let current = null;
  const open = (title) => {
    current = { type: 'chapter', title, blocks: [] };
    sections.push(current);
  };

  for (const block of blocks) {
    if (isBreak(block)) {
      const title = textOf(block);
      if (PART_LINE.test(title) && block.type === 'heading') {
        sections.push({ type: 'part', title });
        current = null;
      } else {
        open(title);
      }
    } else {
      if (!current) {
        open(sections.length === 0 ? fallbackTitle : 'Untitled chapter');
        current.named = true;
      }
      current.blocks.push(normaliseBlock(block));
    }
  }
  return sections.filter((section) => section.type === 'part' || section.blocks.length > 0 || section.title !== fallbackTitle);
}

const documentOf = (blocks) => ({ type: 'doc', content: blocks.length ? blocks : [{ type: 'paragraph' }] });
const wordsIn = (blocks) => countWords(plainText(documentOf(blocks)));

module.exports = { documentOf, isChapterLine, splitBlocks, splitOptions, withoutExtension, wordsIn };
