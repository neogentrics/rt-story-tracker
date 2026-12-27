'use strict';
// The print PDF of a picture book (4.8): one sheet to a page, the writer's layout for each, pictures running off the edge
// (bleed, as KDP and Lulu ask: 0.125 in on the outside, top and bottom), and words kept well inside the cut.
const { PDFDocument } = require('pdf-lib');
const { TRIM_SIZES } = require('../../shared/details');
const { BLEED, GOOD_PPI, KDP_MIN_PAGES, SAFE, numberPages, ppiOf } = require('../../shared/picture-book');
const { PAGE_FONTS } = require('../../shared/themes');
const { authorOf, copyrightLines } = require('./model');
const { dataUrl } = require('./pictures');
const { documentHtml, escapeXml } = require('./text-formats');

// The story's pages in printed order, with blank ones where a picture across two pages needs one, and at the end to make an
// even number. Page 1 is a right-hand page.
function sheetsOf(book) {
  const front = book.details.frontPages !== 'none';
  const pages = book.sections.filter((section) => section.type === 'chapter');
  const numbers = numberPages(pages.map((section) => section.page), front ? 3 : 1);
  const sheets = front ? [{ kind: 'title' }, { kind: 'copyright' }] : [];
  pages.forEach((section, at) => {
    if (numbers[at].blankBefore) sheets.push({ kind: 'blank' });
    if (section.page.layout === 'spread') sheets.push({ kind: 'page', section, half: 0 }, { kind: 'page', section, half: 1 });
    else sheets.push({ kind: 'page', section });
  });
  if (sheets.length % 2) sheets.push({ kind: 'blank' });
  return sheets;
}

// Where a page's picture goes, in inches of the printed sheet, for checking it has dots enough.
function artBox(page, trim) {
  const wide = trim.width + BLEED;
  const tall = trim.height + BLEED * 2;
  if (page.layout === 'spread') return [wide * 2, tall];
  if (page.layout === 'words-on-picture' || page.layout === 'picture-only') return [wide, tall];
  if (page.layout === 'words-around') return [(trim.width - SAFE * 2) * 0.55, (trim.width - SAFE * 2) * 0.55];
  return [wide, tall * 0.65];
}

// What a printer is likely to complain about. Nothing here stops an export.
function checkPictureBook(book) {
  const trim = TRIM_SIZES[book.details.trim];
  const sheets = sheetsOf(book);
  const problems = [];
  if (!book.details.author) problems.push('No author is set.');
  const numbers = numberPages(book.sections.filter((section) => section.type === 'chapter').map((section) => section.page), book.details.frontPages === 'none' ? 1 : 3);
  book.sections.filter((section) => section.type === 'chapter').forEach((section, at) => {
    const name = `Page ${numbers[at].from}`;
    const { page } = section;
    const words = section.words.content?.some((block) => block.content?.length);
    if (numbers[at].blankBefore) problems.push(`${name}: a blank page goes before it, so the picture across two pages starts on a left-hand page.`);
    if (page.layout === 'picture-only' && words) problems.push(`${name}: its words aren’t printed with a picture-only layout.`);
    if (page.layout !== 'words-only' && !section.art) problems.push(`${name}: no picture yet.`);
    if (page.layout === 'words-only' && !words) problems.push(`${name}: it’s empty.`);
    if (section.art && page.layout !== 'words-only') {
      const ppi = ppiOf(section.art, ...artBox(page, trim), page.fit);
      if (ppi < GOOD_PPI) problems.push(`${name}: the picture prints at about ${ppi} dots to the inch. Printers ask for ${GOOD_PPI}.`);
    }
  });
  if (sheets.length < KDP_MIN_PAGES) problems.push(`The book is ${sheets.length} pages. Amazon KDP prints no fewer than ${KDP_MIN_PAGES}.`);
  return problems;
}

function css(details) {
  const trim = TRIM_SIZES[details.trim];
  const wide = trim.width + BLEED;
  const tall = trim.height + BLEED * 2;
  const inset = BLEED + SAFE;
  return `
  @page { size: ${wide}in ${tall}in; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: ${PAGE_FONTS.georgia.stack}; font-size: ${details.textSize}pt; line-height: 1.35; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { position: relative; width: ${wide}in; height: ${tall}in; overflow: hidden; break-after: page; display: flex; flex-direction: column; }
  .sheet:last-child { break-after: auto; }
  p { margin: 0 0 .5em; } ul, ol { margin: 0 0 .5em 1.2em; padding: 0; } h1, h2, h3, h4 { margin: 0 0 .4em; font-size: 1.3em; }
  .align-center { text-align: center; } .align-right { text-align: right; } .align-left { text-align: left; }
  .art { position: relative; overflow: hidden; }
  .art img { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
  /* Words are kept SAFE inches inside the cut edge. The sheet has bleed on its outside edge only: right on odd pages, left on even. */
  .odd .words { padding-left: ${SAFE}in; padding-right: ${inset}in; }
  .even .words { padding-left: ${inset}in; padding-right: ${SAFE}in; }
  .words-below .art, .words-above .art { flex: 1; min-height: 0; }
  .words-below .words { max-height: 60%; overflow: hidden; padding-top: ${SAFE / 2}in; padding-bottom: ${inset}in; }
  .words-above { flex-direction: column-reverse; }
  .words-above .words { max-height: 60%; overflow: hidden; padding-top: ${inset}in; padding-bottom: ${SAFE / 2}in; }
  .words-only .words, .words-around .words { padding-top: ${inset}in; padding-bottom: ${inset}in; display: flow-root; }
  .words-around .art { float: left; width: ${(trim.width - SAFE * 2) * 0.55}in; height: ${(trim.width - SAFE * 2) * 0.55}in; margin: 0 .25in .15in 0; }
  .words-around.right .art { float: right; margin: 0 0 .15in .25in; }
  .words-on-picture .art, .picture-only .art, .spread .art { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
  .spread .art { width: 200%; }
  .spread.second .art { left: -100%; }
  .words-on-picture .words, .spread .words { position: absolute; left: 0; right: 0; max-height: 45%; overflow: hidden; }
  .words-on-picture.odd .words, .spread.odd .words { left: ${SAFE}in; right: ${inset}in; padding: .12in .18in; }
  .words-on-picture.even .words, .spread.even .words { left: ${inset}in; right: ${SAFE}in; padding: .12in .18in; }
  .top .words { top: ${inset}in; } .bottom .words { bottom: ${inset}in; } .middle .words { top: 50%; transform: translateY(-50%); }
  .light .words { background: rgba(255,255,255,.85); border-radius: 6px; }
  .dark .words { background: rgba(0,0,0,.72); border-radius: 6px; color: #fff; }
  .centred { justify-content: center; text-align: center; padding: ${inset}in; }
  .title { font-size: 2em; margin-bottom: .6em; }
  .small { font-size: 9pt; justify-content: flex-end; }
  `;
}

function sheetHtml(sheet, at, book, year) {
  const side = at % 2 === 0 ? 'odd' : 'even';
  if (sheet.kind === 'blank') return '<section class="sheet"></section>';
  if (sheet.kind === 'title') {
    return `<section class="sheet centred"><div class="title">${escapeXml(book.title)}</div>${book.details.subtitle ? `<p>${escapeXml(book.details.subtitle)}</p>` : ''}<p>${escapeXml(authorOf(book))}</p></section>`;
  }
  if (sheet.kind === 'copyright') {
    const lines = [...(book.details.dedication ? book.details.dedication.split('\n') : []), '', ...copyrightLines(book, year), ...(book.details.isbnPrint ? [`ISBN ${book.details.isbnPrint}`] : [])];
    return `<section class="sheet centred small">${lines.map((line) => `<p>${escapeXml(line) || '&#160;'}</p>`).join('')}</section>`;
  }
  const { page, art, words } = sheet.section;
  const spread = page.layout === 'spread';
  const over = spread || page.layout === 'words-on-picture';
  // The words of a picture across two pages sit on the side the writer chose.
  const hasWords = page.layout !== 'picture-only' && words.content?.some((block) => block.content?.length) && (!spread || (page.side === 'right') === (sheet.half === 1));
  const picture = art && page.layout !== 'words-only'
    ? `<div class="art"><img src="${dataUrl(art)}" alt="${escapeXml(page.alt)}" style="object-fit:${page.fit === 'whole' ? 'contain' : 'cover'};object-position:${page.x}% ${page.y}%"/></div>`
    : page.layout === 'words-below' || page.layout === 'words-above' ? '<div class="art"></div>' : '';
  const text = hasWords ? `<div class="words">${documentHtml(words)}</div>` : '';
  const inside = page.layout === 'words-around' ? `<div class="words">${picture}${hasWords ? documentHtml(words) : ''}</div>` : `${picture}${text}`;
  const classes = ['sheet', page.layout, side, page.side, over ? `${page.place} ${page.panel}` : '', sheet.half === 1 ? 'second' : ''].join(' ');
  return `<section class="${classes}">${inside}</section>`;
}

function pictureHtml(book, year, fonts) {
  const sheets = sheetsOf(book);
  return `<!DOCTYPE html><html lang="${escapeXml(book.language)}"><head><meta charset="utf-8"/><title>${escapeXml(book.title)}</title>
  <link rel="stylesheet" href="${fonts}"/><style>${css(book.details)}</style></head><body>${sheets.map((sheet, at) => sheetHtml(sheet, at, book, year)).join('\n')}</body></html>`;
}

// `render` is the print window from pdf.js, given in so this file needs no window to be tested.
async function toPicturePdf(model, { render, fonts }) {
  const [book] = model.books;
  const bytes = await render(pictureHtml(book, model.year, fonts), false, { printBackground: true });
  const document = await PDFDocument.load(bytes);
  document.setTitle(book.title);
  if (authorOf(book)) document.setAuthor(authorOf(book));
  document.setProducer('RT Story Tracker');
  document.setCreator('RT Story Tracker');
  return { bytes: Buffer.from(await document.save()), pages: document.getPageCount() };
}

module.exports = { checkPictureBook, pictureHtml, sheetsOf, toPicturePdf };
