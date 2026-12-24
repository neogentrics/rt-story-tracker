'use strict';
// The book layout in Reading mode (docs/design/reading-mode.md, "Book layout"): the sums, with no screen and no files, so the tests can
// hold them to account. The size of the page for a window, which page a position is on, where "next" goes in a left-to-right book and
// in a right-to-left one, which direction a book's language asks for, the pile of pages at each edge, the plan of a page turn, and the
// paper looks. src/renderer/book-sheet.js draws it.

// ---- The settings ------------------------------------------------------------------------------------------------------------------

const LAYOUTS = ['page', 'book'];
const DIRECTIONS = ['auto', 'ltr', 'rtl'];
const DIRECTION_LABELS = { auto: 'Follow the book', ltr: 'Left to right', rtl: 'Right to left' };
const DEFAULT_BOOK = { layout: 'page', direction: 'auto', flip: true, paper: 'screen', size: 18 };
const BOOK_SIZE = [14, 32];

const cleanLayout = (value) => (LAYOUTS.includes(value) ? value : DEFAULT_BOOK.layout);
const cleanDirection = (value) => (DIRECTIONS.includes(value) ? value : DEFAULT_BOOK.direction);

// ---- Paper looks ---------------------------------------------------------------------------------------------------------------------
// The choices the printers sell (KDP, Lulu and Barnes & Noble Press, read on 22 December 2026), under the names RT Press gives them.
// Black ink comes on white, cream or groundwood paper; colour comes on white paper only, as standard colour and richer premium colour.
//
// `paper` is the paper at its DARKEST. The grain only lightens it (the ink is dark), so the ink's contrast with `paper` is the least a
// word ever has. `grain` is how strong the speckle is, `sat` what the colours are multiplied by, `sheen` how much gloss.
const PAPERS = {
  screen: { id: 'screen', label: 'Your theme’s page', mode: 'theme' },
  'black-white': { id: 'black-white', label: 'Black ink, white paper', mode: 'grey', paper: '#f4f4f2', ink: '#141414', grain: 0.5, coarse: false, sat: 0, sheen: 0 },
  'black-cream': { id: 'black-cream', label: 'Black ink, cream paper', mode: 'grey', paper: '#eadfc3', ink: '#1a1812', grain: 0.55, coarse: false, sat: 0, sheen: 0 },
  'black-groundwood': { id: 'black-groundwood', label: 'Black ink, groundwood paper', mode: 'grey', paper: '#d6caad', ink: '#1c1a14', grain: 0.8, coarse: true, sat: 0, sheen: 0 },
  'standard-colour': { id: 'standard-colour', label: 'Standard colour', mode: 'colour', grain: 0.45, coarse: false, sat: 0.92, sheen: 0 },
  'premium-colour': { id: 'premium-colour', label: 'Premium colour', mode: 'colour', grain: 0.3, coarse: false, sat: 1.08, sheen: 0.06 },
};
const PAPER_ORDER = ['screen', 'black-white', 'black-cream', 'black-groundwood', 'standard-colour', 'premium-colour'];
const cleanPaper = (value) => (Object.hasOwn(PAPERS, value) ? value : DEFAULT_BOOK.paper);

// ---- Direction -------------------------------------------------------------------------------------------------------------------------

// Languages written right to left, by their code. (Kurdish is not here: its usual code, `ku`, is Latin; Sorani is `ckb`.)
const RTL_CODES = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'iw', 'ps', 'pus', 'prs', 'sd', 'syr', 'ug', 'ur', 'yi', 'ydd', 'azb', 'ks', 'ota']);
const RTL_SCRIPTS = new Set(['arab', 'hebr', 'thaa', 'syrc', 'nkoo', 'adlm', 'rohg']);
const LTR_SCRIPTS = new Set(['latn', 'cyrl', 'grek']);
// And by name, in English and in the language itself.
const RTL_NAMES = [
  'arabic', 'hebrew', 'persian', 'farsi', 'dari', 'urdu', 'pashto', 'pushto', 'sindhi', 'uyghur', 'uighur', 'dhivehi', 'divehi', 'maldivian',
  'sorani', 'central kurdish', 'yiddish', 'syriac', 'aramaic', 'kashmiri',
  'العربية', 'عربي', 'עברית', 'فارسی', 'فارسي', 'اردو', 'پښتو', 'سنڌي', 'ئۇيغۇرچە', 'ދިވެހި', 'יידיש', 'کوردی', 'ܣܘܪܝܝܐ',
];

// Whether a book's language is written right to left. `language` is what Book Details says: a code such as `ar` or `he-IL`, or a name.
// Anything it can't tell is left to right.
function languageIsRtl(language) {
  const text = String(language ?? '').trim().toLowerCase();
  if (!text) return false;
  if (/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/.test(text)) {
    const [code, ...rest] = text.split(/[-_]/);
    const script = rest.find((part) => part.length === 4);
    if (script && RTL_SCRIPTS.has(script)) return true;
    if (script && LTR_SCRIPTS.has(script)) return false;
    return RTL_CODES.has(code);
  }
  return RTL_NAMES.some((name) => (/^[a-z ]+$/.test(name) ? new RegExp(`(?:^|[^a-z])${name}(?:[^a-z]|$)`).test(text) : text.includes(name)));
}

// The direction to turn pages: a choice made by hand wins, and otherwise the book's language says. True for right to left.
function bookIsRtl(language, choice) {
  const picked = cleanDirection(choice);
  if (picked === 'ltr') return false;
  if (picked === 'rtl') return true;
  return languageIsRtl(language);
}

// ---- Pages ------------------------------------------------------------------------------------------------------------------------------

// The size of a page, and how many fit, for the room there is. Every size is a whole number of pixels, and the text is a whole number of
// lines tall so a page never cuts a line in half.
function fitSpread({ width, height, size = DEFAULT_BOOK.size }) {
  const fontSize = Math.min(Math.max(Number(size) || DEFAULT_BOOK.size, BOOK_SIZE[0]), BOOK_SIZE[1]);
  const line = Math.round(fontSize * 1.55);
  const padX = Math.round(fontSize * 1.7);
  const padY = Math.round(fontSize * 1.5);
  const edge = 44; // the button down each outer edge
  const room = { width: Math.max(Number(width) || 0, 0) - 2 * edge, height: Math.max(Number(height) || 0, 0) - 40 };
  const minPage = Math.round(fontSize * 18 + 2 * padX);
  const pageHeight = Math.max(Math.floor(room.height), 4 * line + 2 * padY);
  const ideal = Math.round(pageHeight * 0.72);
  const two = room.width >= 2 * minPage;
  let pageWidth;
  if (two) pageWidth = Math.min(Math.floor(room.width / 2), ideal);
  else pageWidth = Math.min(Math.floor(room.width), Math.max(ideal, minPage));
  pageWidth = Math.max(pageWidth, 4 * padX);
  const textWidth = pageWidth - 2 * padX;
  const textHeight = Math.max(Math.floor((pageHeight - 2 * padY) / line), 2) * line;
  return {
    perSpread: two ? 2 : 1, fontSize, line, padX, padY, edge, pageWidth, pageHeight: textHeight + 2 * padY, textWidth, textHeight,
    // How far the strip of words moves for each page: one text column and the gap to the next.
    stride: pageWidth, spreadWidth: (two ? 2 : 1) * pageWidth,
  };
}

// The page a distance along the strip is on. `offset` is measured from the edge the first page starts at, so it is the same for a
// left-to-right book and a right-to-left one. A point exactly on a page's edge is that page's.
const pageAt = (offset, stride) => Math.max(0, Math.floor((Number(offset) + 1) / stride));

const spreadCount = (pages, perSpread) => Math.max(1, Math.ceil(Math.max(pages, 1) / perSpread));
const spreadOfPage = (page, perSpread) => Math.floor(Math.max(page, 0) / perSpread);
const clampSpread = (spread, spreads) => Math.min(Math.max(Math.trunc(Number(spread)) || 0, 0), Math.max(spreads, 1) - 1);

// The pages on show for a spread, by side. A page past the end is null (the paper is there and blank). One page on show is the right.
function sidePages(spread, { perSpread, pages, rtl }) {
  const first = spread * perSpread;
  const has = (page) => (page < pages ? page : null);
  if (perSpread === 1) return { left: null, right: has(first), only: has(first) };
  // Two: the first of a spread is on the left in a book read left to right, and on the right in one read right to left.
  return rtl ? { left: has(first + 1), right: has(first) } : { left: has(first), right: has(first + 1) };
}

// Where a key, an edge or a swipe takes you, as 'next', 'prev', 'first' or 'last' (or null when it isn't one of ours).
function keyStep(key, rtl) {
  switch (key) {
    case 'ArrowRight': return rtl ? 'prev' : 'next';
    case 'ArrowLeft': return rtl ? 'next' : 'prev';
    case 'PageDown': return 'next';
    case 'PageUp': return 'prev';
    case 'Home': return 'first';
    case 'End': return 'last';
    default: return null;
  }
}

// The edge button on the left means "back" in a left-to-right book, and "on" in a right-to-left one.
const edgeStep = (side, rtl) => ((side === 'left') !== Boolean(rtl) ? 'prev' : 'next');

// A finger dragged across the pages: towards the fold-side turns on, as pushing the page along does. A drag of 48 pixels or more, and
// clearly more across than up or down.
const SWIPE_LEAST = 48;
function swipeStep(dx, dy, rtl) {
  if (Math.abs(dx) < SWIPE_LEAST || Math.abs(dx) < Math.abs(dy) * 1.2) return null;
  return (dx < 0) !== Boolean(rtl) ? 'next' : 'prev';
}

// The spread a step leads to, never past either end.
function stepSpread(spread, step, spreads) {
  if (step === 'first') return 0;
  if (step === 'last') return Math.max(spreads, 1) - 1;
  if (step === 'next') return clampSpread(spread + 1, spreads);
  if (step === 'prev') return clampSpread(spread - 1, spreads);
  return clampSpread(spread, spreads);
}

// The pile of pages at each outer edge, in pixels. The side where the book starts is the pages turned, and the other is those left: so a
// left-to-right book has the thick side on the left at the end, and a right-to-left book on the right.
function pileOf({ spread, spreads, rtl, least = 2, most = 9 }) {
  const last = Math.max(spreads - 1, 1);
  const thick = (n) => Math.round(least + (most - least) * (n / last));
  const turned = thick(Math.min(spread, last));
  const remaining = thick(Math.min(Math.max(spreads - 1 - spread, 0), last));
  return rtl ? { left: remaining, right: turned } : { left: turned, right: remaining };
}

// How a page turn is drawn. `toward` is where the page that is lifted ends up: going on in a left-to-right book, or back in a right-to-left
// one, takes it to the left. `lift` is the side of the spread the first leaf is on (the page being left), pivoting at the fold; `land` is
// the other side, where the next page swings down. With one page there's no other side, and a leaf pivots on the side the book is bound.
function turnPlan({ from, to, rtl, perSpread }) {
  const forward = to > from;
  const toward = forward !== Boolean(rtl) ? 'left' : 'right';
  if (perSpread === 1) {
    const bound = rtl ? 'right' : 'left';
    // Going on, the page being left folds away to the bound side. Going back, the page returning folds in from it.
    return { forward, toward: bound, mode: forward ? 'away' : 'in', pivot: bound, lift: 'right', land: null };
  }
  return { forward, toward, mode: 'spread', pivot: toward === 'left' ? 'left' : 'right', lift: toward === 'left' ? 'right' : 'left', land: toward === 'left' ? 'left' : 'right' };
}

// How far the top of the fold trails the bottom: the leaf is picked up by its lower outer corner, so that corner goes first.
const CURL_LEAD = 0.35;

// One moment of a leaf curling over, with `progress` from 0 (lying flat) to 1 (turned right over). The sums are done for a leaf whose
// spine is at x = 0 and whose outer edge is at x = width; `side` is where that leaf lies before the turn, and 'left' mirrors them.
// The fold is a straight line from (top, 0) to (bottom, height). What is this side of it stays; what is past it is folded back over,
// showing the leaf's other face. Returns, for drawing:
//   keep  - the corners of the part still lying flat, in the leaf's own page (0,0 at its top left)
//   flap  - the corners of the folded part, in the other face's own page, and the CSS matrix that lays that page where the fold puts it,
//           measured from the top of the spine
//   fold  - the middle of the fold line (from the spine) and its lean in degrees
function curlFrame(progress, { width, height, side = 'right' }) {
  const bottom = width * (1 - Math.min(Math.max(progress, 0), 1));
  const top = bottom * (1 + CURL_LEAD);
  const lean = top - bottom;
  const length = Math.hypot(height, lean);
  const [nx, ny] = [height / length, lean / length];
  const reflect = (x, y) => {
    const past = (x - bottom) * nx + (y - height) * ny;
    return [x - 2 * past * nx, y - 2 * past * ny];
  };
  // Where the fold leaves the top of the page, or the outer edge if it hasn't reached the top yet.
  const cross = top > width ? (height * (top - width)) / lean : 0;
  const start = [Math.min(top, width), cross];
  const kept = [[0, 0], [start[0], 0], start, [bottom, height], [0, height]];
  const folded = [start, [width, cross], [width, height], [bottom, height]];
  const left = side === 'left';
  // Page coordinates from the leaf's: the leaf on the left counts from its outer edge, the other way.
  const own = ([x, y]) => [left ? width - x : x, y];
  const back = ([x, y]) => [left ? x : width - x, y];
  const land = (u, v) => {
    const [x, y] = reflect(left ? u : width - u, v);
    return [left ? -x : x, y];
  };
  const [e, f] = land(0, 0);
  const [ax, ay] = land(1, 0);
  const [cx, cy] = land(0, 1);
  return {
    keep: kept.map(own),
    flap: { points: folded.map(back), matrix: [ax - e, ay - f, cx - e, cy - f, e, f] },
    fold: { x: (left ? -1 : 1) * ((top + bottom) / 2), lean: (left ? -1 : 1) * (Math.atan2(lean, height) * 180) / Math.PI },
  };
}

// ---- The theme's own page, and a printed one ----------------------------------------------------------------------------------

// Whether paper looks are drawn at all. High Contrast, forced colours and a request for more contrast show the theme's flat page.
const paperAllowed = ({ theme, forcedColours = false, moreContrast = false } = {}) => !String(theme ?? '').startsWith('contrast') && !forcedColours && !moreContrast;
const paperFor = (choice, context) => (paperAllowed(context) ? PAPERS[cleanPaper(choice)] : PAPERS.screen);

module.exports = {
  BOOK_SIZE, DEFAULT_BOOK, DIRECTIONS, DIRECTION_LABELS, LAYOUTS, PAPERS, PAPER_ORDER, SWIPE_LEAST,
  bookIsRtl, cleanDirection, cleanLayout, cleanPaper, clampSpread, curlFrame, edgeStep, fitSpread, keyStep, languageIsRtl,
  pageAt, paperAllowed, paperFor, pileOf, sidePages, spreadCount, spreadOfPage, stepSpread, swipeStep, turnPlan,
};
