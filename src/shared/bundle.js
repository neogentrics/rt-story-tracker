'use strict';
// What a book sent to RT Press carries besides its words: which chapters go and in what order, which are a prologue or an epilogue,
// whether each part has a page of its own, which pages go before the story and which after, and, only if the author chose, the size
// and paper. The shape is RT Press's own (its docs/design/story-bundle.md). Everything the window sends is checked again here,
// because the window is only a window.

const PAGES = ['copyright', 'dedication', 'acknowledgements', 'about-author', 'also-by', 'stay-connected'];
const FRONT = ['copyright', 'dedication'];
const BACK = ['acknowledgements', 'about-author', 'also-by', 'stay-connected'];
const PAGE_NAMES = {
  copyright: 'Copyright page',
  dedication: 'Dedication',
  acknowledgements: 'Acknowledgements',
  'about-author': 'About the author',
  'also-by': 'Also by the author',
  'stay-connected': 'Stay connected',
};
const ROLES = ['', 'prologue', 'epilogue'];
const EDITIONS = ['paperback', 'hardcover'];
const TRIMS = [
  { id: '5x8', width_in: 5, height_in: 8, name: '5 × 8 in' },
  { id: '5.25x8', width_in: 5.25, height_in: 8, name: '5.25 × 8 in' },
  { id: '5.5x8.5', width_in: 5.5, height_in: 8.5, name: '5.5 × 8.5 in' },
  { id: '6x9', width_in: 6, height_in: 9, name: '6 × 9 in' },
];
// The paper names are the ones RT Press uses for what KDP prints.
const PAPERS = [
  { id: 'black-white', name: 'Black ink, white paper' },
  { id: 'black-cream', name: 'Black ink, cream paper' },
  { id: 'black-groundwood', name: 'Black ink, groundwood paper' },
  { id: 'standard-colour', name: 'Standard colour' },
  { id: 'premium-colour', name: 'Premium colour' },
];
const STARTS = ['right', 'next'];
const MAX_BREAK = 20;
const MAX_SECTIONS = 2000;

// Which of the pages have words to put on them, from the book's details. A page with no words is not made, so it is not offered.
function pagesWithWords(details = {}) {
  const has = (name) => typeof details[name] === 'string' && details[name].trim() !== '';
  return PAGES.filter((page) => {
    if (page === 'copyright') return ['notice', 'copyrightHolder', 'copyrightYear'].some(has);
    if (page === 'dedication') return has('dedication');
    if (page === 'acknowledgements') return has('acknowledgements');
    if (page === 'about-author') return has('aboutAuthor');
    if (page === 'also-by') return has('alsoBy');
    return has('connect');
  });
}

const DEFAULT_LAYOUT = { edition: 'paperback', trim: '5.5x8.5', paper: 'black-cream', bleed: false, chaptersStart: 'right', sceneBreak: '* * *', titlePage: true, contents: true };

// The answers as the window shows them before the author changes anything: nothing left out, nothing special, the usual front and
// back pages that have words, and the layout left for RT Press to decide.
function defaultSend(sections, details = {}) {
  const there = new Set(pagesWithWords(details));
  return {
    sections: sections.map((section) => ({ id: section.id, include: true, role: '' })),
    partPages: true,
    front: FRONT.filter((page) => there.has(page)),
    back: BACK.filter((page) => there.has(page)),
    layout: null,
  };
}

function cleanList(value, allowed, what) {
  if (!Array.isArray(value)) throw new Error(`${what} must be a list.`);
  const seen = new Set();
  const kept = [];
  for (const name of value) {
    if (!allowed.includes(name)) throw new Error(`${what} has a page that isn’t known.`);
    if (seen.has(name)) continue;
    seen.add(name);
    kept.push(name);
  }
  return kept;
}

function cleanLayout(layout) {
  if (layout === null || layout === undefined) return null;
  if (typeof layout !== 'object') throw new Error('The size and paper weren’t understood.');
  const trim = TRIMS.find((one) => one.id === layout.trim);
  const paper = PAPERS.find((one) => one.id === layout.paper);
  const sceneBreak = typeof layout.sceneBreak === 'string' ? layout.sceneBreak.trim() : '';
  if (!EDITIONS.includes(layout.edition) || !trim || !paper || !STARTS.includes(layout.chaptersStart)) throw new Error('The size and paper weren’t understood.');
  if (sceneBreak.length < 1 || [...sceneBreak].length > MAX_BREAK) throw new Error(`A scene break is 1 to ${MAX_BREAK} characters.`);
  return {
    edition: layout.edition,
    trim: { width_in: trim.width_in, height_in: trim.height_in },
    paper: paper.id,
    bleed: layout.bleed === true,
    bookTheme: 'classic',
    chaptersStart: layout.chaptersStart,
    sceneBreak,
    titlePage: layout.titlePage !== false,
    contents: layout.contents !== false,
  };
}

// What the window sent, made safe. Nothing in it is trusted: ids are strings, roles are the three, pages are the six.
function cleanSend(input) {
  if (!input || typeof input !== 'object') throw new Error('The choices for RT Press weren’t understood.');
  if (!Array.isArray(input.sections) || input.sections.length > MAX_SECTIONS) throw new Error('The chapters to send weren’t understood.');
  const seen = new Set();
  const sections = [];
  for (const one of input.sections) {
    const id = typeof one?.id === 'string' ? one.id : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const role = ROLES.includes(one.role) ? one.role : '';
    sections.push({ id, include: one.include !== false, role });
  }
  return {
    sections,
    partPages: input.partPages !== false,
    front: cleanList(input.front ?? [], PAGES, 'The front pages'),
    back: cleanList(input.back ?? [], PAGES, 'The back pages'),
    layout: cleanLayout(input.layout),
  };
}

// The sections of the book as they will be sent, and the `bundle` object. A part that has no chapters left in it is left out, and a
// section the choices don't name keeps its place at the end, so no words are ever dropped by accident.
function applySend(modelSections, choice) {
  const byId = new Map(modelSections.map((section) => [section.id, section]));
  const named = choice.sections.filter((one) => byId.has(one.id));
  const namedIds = new Set(named.map((one) => one.id));
  const rest = modelSections.filter((section) => !namedIds.has(section.id)).map((section) => ({ id: section.id, include: true, role: '' }));
  const ordered = [...named, ...rest].filter((one) => one.include);
  const out = [];
  for (const one of ordered) {
    const section = byId.get(one.id);
    if (section.type === 'part') {
      if (choice.partPages) out.push({ ...section });
    } else out.push({ ...section, ...(one.role ? { role: one.role } : {}) });
  }
  return out;
}

function bundleOf(choice) {
  return {
    version: 1,
    front: choice.front,
    back: choice.back,
    partPages: choice.partPages,
    ...(choice.layout ? { layout: choice.layout } : {}),
  };
}

module.exports = {
  BACK, DEFAULT_LAYOUT, EDITIONS, FRONT, MAX_BREAK, PAGES, PAGE_NAMES, PAPERS, ROLES, STARTS, TRIMS,
  applySend, bundleOf, cleanLayout, cleanSend, defaultSend, pagesWithWords,
};
