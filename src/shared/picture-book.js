'use strict';
// Picture books and short books (4.8). A picture book's page is a chapter underneath, so saving, versions, comments, search and
// read aloud work as they do anywhere; what makes it a page is its layout, its picture and the note to the illustrator, kept on
// that chapter. Nothing here touches the words.

const FORMS = [
  { id: '', label: 'Chapter book' },
  { id: 'short', label: 'Short book, no chapters' },
  { id: 'picture', label: 'Picture book, page by page' },
];

const LAYOUTS = [
  { id: 'words-below', label: 'Words under the picture' },
  { id: 'words-above', label: 'Words over the picture' },
  { id: 'words-around', label: 'Words around the picture' },
  { id: 'words-on-picture', label: 'Words on top of the picture' },
  { id: 'picture-only', label: 'Picture only' },
  { id: 'words-only', label: 'Words only' },
  { id: 'spread', label: 'One picture across two pages' },
];
const SIDES = [{ id: 'left', label: 'Picture on the left' }, { id: 'right', label: 'Picture on the right' }];
const PLACES = [{ id: 'top', label: 'Words at the top' }, { id: 'middle', label: 'Words in the middle' }, { id: 'bottom', label: 'Words at the bottom' }];
const PANELS = [{ id: 'light', label: 'Light panel behind the words' }, { id: 'dark', label: 'Dark panel behind the words' }, { id: 'none', label: 'No panel' }];
const FITS = [{ id: 'fill', label: 'Fill the space (edges may be cut)' }, { id: 'whole', label: 'Show the whole picture' }];

const DEFAULT_PAGE = { layout: 'words-below', picture: '', alt: '', side: 'left', place: 'bottom', panel: 'light', fit: 'fill', x: 50, y: 50, note: '' };
const DEFAULT_TRIM = '8.5x8.5';
const DEFAULT_TEXT_SIZE = 18;
const MIN_TEXT_SIZE = 9;
const MAX_TEXT_SIZE = 48;
const MAX_NOTE = 4000;
// Inches. KDP's bleed, and how far words stay inside the cut edge.
const BLEED = 0.125;
const SAFE = 0.5;
const GOOD_PPI = 300;
const KDP_MIN_PAGES = 24;

const oneOf = (list, value, fallback) => (list.some((one) => one.id === value) ? value : fallback);
const percent = (value) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.min(100, Math.max(0, Math.round(Number(value)))) : 50);
const short = (value, most) => (typeof value === 'string' ? value.slice(0, most) : '');

function cleanPage(input) {
  const source = input && typeof input === 'object' ? input : {};
  return {
    layout: oneOf(LAYOUTS, source.layout, DEFAULT_PAGE.layout),
    picture: short(source.picture, 100),
    alt: short(source.alt, 500),
    side: oneOf(SIDES, source.side, DEFAULT_PAGE.side),
    place: oneOf(PLACES, source.place, DEFAULT_PAGE.place),
    panel: oneOf(PANELS, source.panel, DEFAULT_PAGE.panel),
    fit: oneOf(FITS, source.fit, DEFAULT_PAGE.fit),
    x: percent(source.x),
    y: percent(source.y),
    note: short(source.note, MAX_NOTE),
  };
}

// A chapter keeps its page settings in its own details.
function parsePage(details) {
  try {
    return cleanPage(JSON.parse(details).page);
  } catch {
    return { ...DEFAULT_PAGE };
  }
}

// Where each page falls in the printed book. A picture across two pages has to start on a left-hand (even) page, so a blank
// page goes before it when it would not.
function numberPages(pages, first = 3) {
  let next = first;
  return pages.map((page) => {
    const spread = page.layout === 'spread';
    const blankBefore = spread && next % 2 === 1;
    if (blankBefore) next += 1;
    const from = next;
    next += spread ? 2 : 1;
    return { from, to: next - 1, blankBefore };
  });
}

// How many dots to the inch a picture has at the size it prints.
function ppiOf({ width, height }, boxWide, boxTall, fit) {
  const scale = fit === 'whole' ? Math.min(boxWide / width, boxTall / height) : Math.max(boxWide / width, boxTall / height);
  return Math.round(1 / scale);
}

module.exports = {
  BLEED, DEFAULT_PAGE, DEFAULT_TEXT_SIZE, DEFAULT_TRIM, FITS, FORMS, GOOD_PPI, KDP_MIN_PAGES, LAYOUTS, MAX_NOTE, MAX_TEXT_SIZE,
  MIN_TEXT_SIZE, PANELS, PLACES, SAFE, SIDES, cleanPage, numberPages, parsePage, ppiOf,
};
