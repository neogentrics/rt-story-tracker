'use strict';
// The book layout's sums (docs/design/reading-mode.md, "Book layout"): the pages for a window, which page a position is on, which way
// is "next" in a left-to-right and a right-to-left book, the direction a language asks for, the pile of pages, the plan of a turn, the
// settings that are saved, and the contrast of every paper look. All with made-up numbers and words.
const assert = require('node:assert/strict');
const test = require('node:test');
const book = require('../src/shared/book-layout');
const { contrast } = require('../src/shared/colour');
const { DEFAULT_SETTINGS, THEMES, cleanSettings } = require('../src/shared/themes');

test('book: the pages fit the window, whatever its size', () => {
  for (const width of [640, 800, 1024, 1280, 1920]) {
    for (const height of [400, 560, 768, 1080]) {
      for (const size of [14, 18, 24, 32]) {
        const fit = book.fitSpread({ width, height, size });
        const where = `${width}x${height} at ${size}`;
        assert.ok([1, 2].includes(fit.perSpread), where);
        assert.ok(fit.spreadWidth + 2 * fit.edge <= Math.max(width, fit.pageWidth + 2 * fit.edge), `${where}: the spread is inside the room`);
        assert.equal(fit.textHeight % fit.line, 0, `${where}: the text is a whole number of lines tall`);
        assert.equal(fit.pageHeight, fit.textHeight + 2 * fit.padY, where);
        assert.equal(fit.textWidth, fit.pageWidth - 2 * fit.padX, where);
        assert.ok(fit.textWidth > 0 && fit.textHeight >= 2 * fit.line, where);
        assert.equal(fit.stride, fit.pageWidth, where);
        for (const value of [fit.pageWidth, fit.pageHeight, fit.textWidth, fit.textHeight, fit.line, fit.padX, fit.padY]) assert.ok(Number.isInteger(value), where);
      }
    }
  }
});

test('book: two pages when there is room for two readable ones, and one page when there is not', () => {
  assert.equal(book.fitSpread({ width: 1920, height: 1080, size: 18 }).perSpread, 2);
  assert.equal(book.fitSpread({ width: 1024, height: 768, size: 18 }).perSpread, 2);
  assert.equal(book.fitSpread({ width: 640, height: 480, size: 18 }).perSpread, 1);
  assert.equal(book.fitSpread({ width: 1024, height: 768, size: 32 }).perSpread, 1, 'bigger letters need more room');
  // More room never takes a page away.
  let last = 1;
  for (let width = 300; width <= 2400; width += 20) {
    const now = book.fitSpread({ width, height: 800, size: 18 }).perSpread;
    assert.ok(now >= last, `at ${width}`);
    last = now;
  }
  // A page is about two thirds as wide as it is tall where there's room for it.
  const wide = book.fitSpread({ width: 1920, height: 900, size: 18 });
  assert.ok(Math.abs(wide.pageWidth / wide.pageHeight - 0.72) < 0.05);
});

test('book: it copes with nonsense', () => {
  for (const input of [{}, { width: 0, height: 0 }, { width: -5, height: 'x', size: 'big' }, { width: NaN, height: NaN, size: null }]) {
    const fit = book.fitSpread(input);
    assert.ok(fit.textWidth > 0 && fit.textHeight > 0 && [1, 2].includes(fit.perSpread));
  }
});

test('book: which page a position is on, from where it is drawn', () => {
  assert.equal(book.pageAt(0, 500), 0);
  assert.equal(book.pageAt(400, 500), 0, 'the far end of the text, 400 across in a page 500 wide');
  assert.equal(book.pageAt(500, 500), 1, 'a point on the edge of a page is that page’s');
  assert.equal(book.pageAt(499.4, 500), 1, 'and a hair short of it, from rounding, is too');
  assert.equal(book.pageAt(1250, 500), 2);
  assert.equal(book.pageAt(-30, 500), 0);
  assert.equal(book.spreadCount(0, 2), 1);
  assert.equal(book.spreadCount(1, 2), 1);
  assert.equal(book.spreadCount(2, 2), 1);
  assert.equal(book.spreadCount(3, 2), 2);
  assert.equal(book.spreadCount(7, 1), 7);
  assert.equal(book.spreadOfPage(0, 2), 0);
  assert.equal(book.spreadOfPage(1, 2), 0);
  assert.equal(book.spreadOfPage(2, 2), 1);
  assert.equal(book.spreadOfPage(5, 1), 5);
  assert.equal(book.clampSpread(9, 4), 3);
  assert.equal(book.clampSpread(-2, 4), 0);
  assert.equal(book.clampSpread('x', 4), 0);
});

test('book: the pages on show, by side, in either direction', () => {
  const ltr = { perSpread: 2, pages: 5, rtl: false };
  assert.deepEqual(book.sidePages(0, ltr), { left: 0, right: 1 });
  assert.deepEqual(book.sidePages(2, ltr), { left: 4, right: null }, 'an odd last page has blank paper beside it');
  const rtl = { perSpread: 2, pages: 5, rtl: true };
  assert.deepEqual(book.sidePages(0, rtl), { left: 1, right: 0 }, 'the first page is on the right');
  assert.deepEqual(book.sidePages(2, rtl), { left: null, right: 4 });
  assert.deepEqual(book.sidePages(3, { perSpread: 1, pages: 5, rtl: false }), { left: null, right: 3, only: 3 });
  assert.deepEqual(book.sidePages(9, { perSpread: 1, pages: 5, rtl: true }), { left: null, right: null, only: null });
});

test('book: every key, edge and swipe goes the right way in both directions', () => {
  assert.equal(book.keyStep('ArrowRight', false), 'next');
  assert.equal(book.keyStep('ArrowLeft', false), 'prev');
  assert.equal(book.keyStep('ArrowRight', true), 'prev');
  assert.equal(book.keyStep('ArrowLeft', true), 'next');
  for (const rtl of [false, true]) {
    assert.equal(book.keyStep('PageDown', rtl), 'next');
    assert.equal(book.keyStep('PageUp', rtl), 'prev');
    assert.equal(book.keyStep('Home', rtl), 'first');
    assert.equal(book.keyStep('End', rtl), 'last');
    assert.equal(book.keyStep('a', rtl), null);
    assert.equal(book.keyStep('ArrowDown', rtl), null);
  }
  assert.equal(book.edgeStep('right', false), 'next');
  assert.equal(book.edgeStep('left', false), 'prev');
  assert.equal(book.edgeStep('right', true), 'prev');
  assert.equal(book.edgeStep('left', true), 'next');
  // A drag to the left turns on in a book read left to right, and a drag to the right in one read right to left.
  assert.equal(book.swipeStep(-120, 10, false), 'next');
  assert.equal(book.swipeStep(120, 10, false), 'prev');
  assert.equal(book.swipeStep(-120, 10, true), 'prev');
  assert.equal(book.swipeStep(120, 10, true), 'next');
  assert.equal(book.swipeStep(-47, 0, false), null, 'too short');
  assert.equal(book.swipeStep(-48, 0, false), 'next');
  assert.equal(book.swipeStep(-100, 90, false), null, 'more up and down than across');
  assert.equal(book.swipeStep(0, 200, false), null);
});

test('book: stepping stops at either end', () => {
  assert.equal(book.stepSpread(0, 'prev', 5), 0);
  assert.equal(book.stepSpread(4, 'next', 5), 4);
  assert.equal(book.stepSpread(2, 'next', 5), 3);
  assert.equal(book.stepSpread(2, 'prev', 5), 1);
  assert.equal(book.stepSpread(2, 'first', 5), 0);
  assert.equal(book.stepSpread(2, 'last', 5), 4);
  assert.equal(book.stepSpread(2, 'sideways', 5), 2);
  assert.equal(book.stepSpread(0, 'last', 0), 0);
});

test('book: the direction follows the language, and a choice made by hand wins', () => {
  for (const language of ['ar', 'AR', 'ar-EG', 'he', 'he-IL', 'fa', 'fa_IR', 'ur', 'ps', 'sd', 'ug', 'dv', 'yi', 'ckb', 'syr', 'Arabic', 'arabic (egypt)', 'Hebrew', 'Persian', 'Farsi', 'Urdu', 'Pashto', 'Sindhi', 'Uyghur', 'Dhivehi', 'Yiddish', 'Syriac', 'Sorani Kurdish', 'العربية', 'עברית', 'فارسی', 'اردو', 'az-Arab', 'ku-Arab', 'pa-Arab']) {
    assert.equal(book.languageIsRtl(language), true, language);
  }
  for (const language of ['', null, undefined, 'en', 'en-GB', 'English', 'fr', 'de', 'es', 'ja', 'zh', 'ru', 'ku', 'Kurdish', 'tr', 'sr-Latn', 'uz', 'xx', 'sa-Latn', 'he-Latn', 'ar-Latn']) {
    assert.equal(book.languageIsRtl(language), false, String(language));
  }
  // The word has to be a word: a language whose name only contains one isn't taken for it.
  assert.equal(book.languageIsRtl('Darian'), false);
  // Follow the book, or choose.
  assert.equal(book.bookIsRtl('ar', 'auto'), true);
  assert.equal(book.bookIsRtl('en', 'auto'), false);
  assert.equal(book.bookIsRtl('', 'auto'), false);
  assert.equal(book.bookIsRtl('ar', 'ltr'), false, 'by hand wins over the language');
  assert.equal(book.bookIsRtl('en', 'rtl'), true);
  assert.equal(book.bookIsRtl('he', undefined), true, 'a choice nobody understands is following the book');
  assert.equal(book.bookIsRtl('he', 'sideways'), true);
});

test('book: the pile of pages is thickest on the side with more pages', () => {
  const { left, right } = book.pileOf({ spread: 0, spreads: 10, rtl: false });
  assert.ok(right > left, 'at the start of a left-to-right book the thick side is the right');
  const end = book.pileOf({ spread: 9, spreads: 10, rtl: false });
  assert.ok(end.left > end.right, 'and at its end the left');
  const mid = book.pileOf({ spread: 5, spreads: 11, rtl: false });
  assert.equal(mid.left, mid.right, 'half way, both the same');
  // A right-to-left book is the mirror.
  const start = book.pileOf({ spread: 0, spreads: 10, rtl: true });
  assert.ok(start.left > start.right, 'a right-to-left book starts with the thick side on the left');
  assert.deepEqual(book.pileOf({ spread: 3, spreads: 10, rtl: true }), { left: book.pileOf({ spread: 3, spreads: 10, rtl: false }).right, right: book.pileOf({ spread: 3, spreads: 10, rtl: false }).left });
  // Never nothing, never more than the most, and a single spread has two thin sides.
  for (let spread = 0; spread < 30; spread += 1) {
    const pile = book.pileOf({ spread, spreads: 30, rtl: false });
    for (const value of [pile.left, pile.right]) assert.ok(value >= 2 && value <= 9);
  }
  assert.deepEqual(book.pileOf({ spread: 0, spreads: 1, rtl: false }), { left: 2, right: 2 });
});

test('book: where a turned page goes, in both directions', () => {
  const plan = (from, to, rtl, perSpread = 2) => book.turnPlan({ from, to, rtl, perSpread });
  // Going on in a left-to-right book lifts the right page and swings it to the left.
  assert.deepEqual(plan(0, 1, false), { forward: true, toward: 'left', mode: 'spread', pivot: 'left', lift: 'right', land: 'left' });
  assert.deepEqual(plan(1, 0, false), { forward: false, toward: 'right', mode: 'spread', pivot: 'right', lift: 'left', land: 'right' });
  // Right to left is the mirror: going on lifts the left page and swings it to the right.
  assert.deepEqual(plan(0, 1, true), { forward: true, toward: 'right', mode: 'spread', pivot: 'right', lift: 'left', land: 'right' });
  assert.deepEqual(plan(1, 0, true), { forward: false, toward: 'left', mode: 'spread', pivot: 'left', lift: 'right', land: 'left' });
  // One page: it folds away to the side the book is bound, and comes back from it.
  assert.deepEqual(plan(0, 3, false, 1), { forward: true, toward: 'left', mode: 'away', pivot: 'left', lift: 'right', land: null });
  assert.deepEqual(plan(3, 2, false, 1), { forward: false, toward: 'left', mode: 'in', pivot: 'left', lift: 'right', land: null });
  assert.deepEqual(plan(0, 1, true, 1).pivot, 'right');
});

test('book: a leaf curls from its lower outer corner and lands exactly on the other page', () => {
  const size = { width: 400, height: 600 };
  const near = (got, want) => got.forEach((value, at) => assert.ok(Math.abs(value - want[at]) < 1e-6, `${got} is not ${want}`));
  const place = ([a, b, c, d, e, f], [u, v]) => [a * u + c * v + e, b * u + d * v + f];
  for (const side of ['right', 'left']) {
    // Flat: the whole page is kept, and nothing is folded over yet but the very corner.
    const flat = book.curlFrame(0, { ...size, side });
    assert.ok(flat.keep.some(([x, y]) => x === (side === 'right' ? 400 : 0) && y === 0), 'the top corner is still down');
    // Turned: nothing is left behind, and the other face lies square on the other page, unmirrored.
    const done = book.curlFrame(1, { ...size, side });
    const origin = side === 'right' ? -400 : 0;
    near(place(done.flap.matrix, [0, 0]), [origin, 0]);
    near(place(done.flap.matrix, [400, 600]), [origin + 400, 600]);
    near([done.fold.x, done.fold.lean], [0, 0]);
    // On the way: the bottom leads, the face is turned and never mirrored, and every keyframe has the same number of corners.
    for (let at = 0; at <= 1; at += 0.1) {
      const frame = book.curlFrame(at, { ...size, side });
      assert.equal(frame.keep.length, 5);
      assert.equal(frame.flap.points.length, 4);
      const [a, b, c, d] = frame.flap.matrix;
      assert.ok(Math.abs(a * d - b * c - 1) < 1e-6, 'a turn and a move, never a mirror');
      assert.ok(Math.sign(frame.fold.lean) === (side === 'right' ? 1 : -1) || at > 0.999);
    }
  }
});

test('book: the settings are the choices on offer, and junk is not kept', () => {
  assert.equal(DEFAULT_SETTINGS.readingLayout, 'page');
  assert.equal(DEFAULT_SETTINGS.bookDirection, 'auto');
  assert.equal(DEFAULT_SETTINGS.bookFlip, true);
  assert.equal(DEFAULT_SETTINGS.bookPaper, 'screen');
  assert.equal(DEFAULT_SETTINGS.bookSize, 18);
  const kept = cleanSettings({ readingLayout: 'book', bookDirection: 'rtl', bookFlip: false, bookPaper: 'black-cream', bookSize: 24 });
  assert.deepEqual([kept.readingLayout, kept.bookDirection, kept.bookFlip, kept.bookPaper, kept.bookSize], ['book', 'rtl', false, 'black-cream', 24]);
  const junk = cleanSettings({ readingLayout: 'scroll', bookDirection: 'up', bookFlip: 'no', bookPaper: '../../x', bookSize: 400 });
  assert.deepEqual([junk.readingLayout, junk.bookDirection, junk.bookFlip, junk.bookPaper, junk.bookSize], ['page', 'auto', true, 'screen', 18]);
  assert.equal(cleanSettings({ bookSize: 'big' }).bookSize, 18);
  assert.equal(cleanSettings({ bookSize: 13 }).bookSize, 18);
  assert.equal(cleanSettings(null).readingLayout, 'page');
  assert.deepEqual(book.PAPER_ORDER, Object.keys(book.PAPERS), 'every paper is in the list, once');
});

test('book: the paper looks are the printers’ own, under RT Press’s names', () => {
  assert.deepEqual(book.PAPER_ORDER.slice(1).map((id) => book.PAPERS[id].label), ['Black ink, white paper', 'Black ink, cream paper', 'Black ink, groundwood paper', 'Standard colour', 'Premium colour']);
  assert.equal(book.PAPERS.screen.label, 'Your theme’s page');
  // Black ink is grey: no colour. Colour ink is on white paper only, so there is no colour on cream or on groundwood.
  assert.deepEqual(book.PAPER_ORDER.slice(1).map((id) => book.PAPERS[id].mode), ['grey', 'grey', 'grey', 'colour', 'colour']);
  assert.equal(book.PAPERS['premium-colour'].sat > book.PAPERS['standard-colour'].sat, true, 'premium is richer');
  assert.equal(book.PAPERS['black-groundwood'].coarse, true);
  // High Contrast, forced colours and more contrast show the theme's flat page and no paper.
  assert.equal(book.paperFor('black-cream', { theme: 'light' }).id, 'black-cream');
  assert.equal(book.paperFor('black-cream', { theme: 'contrast' }).id, 'screen');
  assert.equal(book.paperFor('black-cream', { theme: 'light', forcedColours: true }).id, 'screen');
  assert.equal(book.paperFor('black-cream', { theme: 'light', moreContrast: true }).id, 'screen');
  assert.equal(book.paperFor('nonsense', { theme: 'light' }).id, 'screen');
});

// What the grain does to the paper's colour at its strongest. It only moves away from the ink: lighter under dark words, and darker under
// light ones. So the words' contrast with the paper's own colour is the least there is.
const mixToward = (hex, toward, amount) => {
  const one = (value) => parseInt(value, 16);
  const parts = [1, 3, 5].map((at) => Math.round(one(hex.slice(at, at + 2)) * (1 - amount) + one(toward.slice(at, at + 2)) * amount));
  return `#${parts.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
};

test('book: the ink on every black ink paper reads at least 7 to 1, with the grain at its worst', () => {
  for (const id of ['black-white', 'black-cream', 'black-groundwood']) {
    const { paper, ink, grain } = book.PAPERS[id];
    assert.ok(contrast(ink, paper) >= 7, `${id}: ${contrast(ink, paper).toFixed(1)} to 1`);
    // Grain that moved toward the ink instead would be the worst case; the speckle is the other way, so this is only a bound.
    const darkened = mixToward(paper, ink, 0.08 * grain);
    assert.ok(contrast(ink, darkened) >= 7, `${id} even if the grain went the wrong way`);
    assert.ok(grain <= 1);
  }
});

test('book: colour paper adds nothing that lowers the theme’s own contrast', () => {
  for (const [name, theme] of Object.entries(THEMES)) {
    const own = contrast(theme.ink, theme.sheet);
    assert.ok(own >= 4.5, `${name}: ${own.toFixed(1)} to 1 on its own page`);
    for (const id of ['standard-colour', 'premium-colour']) {
      const { sheen } = book.PAPERS[id];
      // The sheen is light on a light page and dark on a dark one: it moves away from the ink.
      const away = theme.tone === 'dark' ? '#000000' : '#ffffff';
      const shown = mixToward(theme.sheet, away, sheen);
      assert.ok(contrast(theme.ink, shown) >= own - 1e-9, `${name} with the ${id} sheen`);
    }
  }
});
