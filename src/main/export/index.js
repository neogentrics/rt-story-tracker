'use strict';
// Everything that leaves the app goes through here.
const fs = require('node:fs');
const path = require('node:path');
const { colouredWords } = require('../../shared/colour');
const { EXPORT_FORMATS: FORMATS, cleanLayout } = require('../../shared/details');
const { PAGE_FONTS } = require('../../shared/themes');
const { buildModel, checkBook, coloursIn } = require('./model');
const { STYLE_KEYS } = require('../core/citations/styles');
const { exportRecords } = require('./records');
const { documentMarkdown, toHtml, toMarkdown, toRtf, toText, toXml } = require('./text-formats');

// The style an export was asked to write its citations in, or nothing to use the project's own.
const cleanCiteStyle = (style) => (STYLE_KEYS.includes(style) ? style : undefined);

const isPictureBook = (model) => model.books.some((book) => book.details.form === 'picture');

// A picture book is laid out page by page, which so far only the print PDF does.
function onlyPdf(model, format) {
  if (!isPictureBook(model)) return false;
  if (model.books.length > 1) throw new Error('Export a picture book by itself: choose that one book.');
  if (format !== 'pdf') throw new Error('A picture book exports as a PDF for print for now. Choose PDF.');
  return true;
}

async function exportToBuffer(model, format, layout) {
  if (onlyPdf(model, format)) return (await require('./pdf').toPictureBookPdf(model)).bytes;
  switch (format) {
    case 'md':
      return Buffer.from(toMarkdown(model));
    case 'txt':
      return Buffer.from(toText(model));
    case 'html':
      return Buffer.from(toHtml(model));
    case 'xml':
      return Buffer.from(toXml(model));
    case 'rtf':
      return Buffer.from(toRtf(model));
    case 'epub':
      return require('./epub').toEpub(model);
    case 'docx':
      return require('./office').toDocx(model, layout);
    case 'odt':
      return require('./office').toOdt(model, layout);
    case 'pdf':
      return (await require('./pdf').toPdf(model, layout)).bytes;
    default:
      throw new Error("That format isn't known.");
  }
}

async function exportFile(project, { scope, id, format, layout, file, citeStyle }) {
  const model = buildModel(project, { scope, id, citeStyle: cleanCiteStyle(citeStyle) });
  if (FORMATS[format]?.oneBook && model.books.length > 1) throw new Error('An e-book holds one book. Choose a single book.');
  const data = await exportToBuffer(model, format, cleanLayout(layout, PAGE_FONTS));
  fs.writeFileSync(file, data);
  return { file, size: data.length };
}

// The formats that have no colour in them.
const NO_COLOUR = { md: 'Markdown', txt: 'Plain text' };

function checkExport(project, { scope, id, format, citeStyle }) {
  const model = buildModel(project, { scope, id, citeStyle: cleanCiteStyle(citeStyle) });
  if (isPictureBook(model)) {
    if (model.books.length > 1) return ['Export a picture book by itself: choose that one book.'];
    if (format !== 'pdf') return ['A picture book exports as a PDF for print for now.'];
    return require('./picture-pdf').checkPictureBook(model.books[0]);
  }
  const problems = model.books.flatMap((book) => checkBook(book, { ebook: format === 'epub' }));
  const lost = Object.hasOwn(NO_COLOUR, format) ? colouredWords(coloursIn(model)) : '';
  if (lost) problems.unshift(`${NO_COLOUR[format]} can’t keep colours, so the file won’t show them: ${lost}. Your project keeps them.`);
  return problems;
}

const safeName = (text) => String(text).replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const number = (at) => String(at).padStart(3, '0');

// Two attachments can share a name, and neither should overwrite the other.
function freeName(dir, name) {
  const { name: stem, ext } = path.parse(name);
  let candidate = path.join(dir, name);
  for (let copy = 2; fs.existsSync(candidate); copy += 1) candidate = path.join(dir, `${stem} ${copy}${ext}`);
  return candidate;
}

// The way out with nothing held back: every book as Markdown files, plus covers, comments and word counts as CSV, and every
// record as Markdown with a spreadsheet for each kind.
async function exportEverything(project, folder) {
  const outline = project.outline();
  const root = path.join(folder, safeName(outline.title));
  fs.mkdirSync(root, { recursive: true });
  const model = buildModel(project, { scope: 'project' });
  const words = [['Book', 'Chapter', 'Words']];
  const comments = [['Book', 'Chapter', 'Comment']];
  let files = 0;
  for (const book of model.books) {
    const dir = path.join(root, safeName(book.title));
    fs.mkdirSync(dir, { recursive: true });
    if (book.cover) {
      fs.writeFileSync(path.join(dir, `cover.${book.cover.extension}`), book.cover.data);
      files += 1;
    }
    let chapter = 0;
    let part = '';
    for (const section of book.sections) {
      if (section.type === 'part') {
        part = `${safeName(section.title)} - `;
      } else {
        chapter += 1;
        const name = `${number(chapter)} ${part}${safeName(section.title)}.md`;
        fs.writeFileSync(path.join(dir, name), `# ${section.title}\n\n${documentMarkdown(section.document)}\n`);
        files += 1;
        // The list of sources (3.15.3) is made for the export and isn't an item of the project, so it has no word count or notes.
        if (section.references) continue;
        const item = project.getItem(section.id);
        words.push([book.title, section.title, item.words]);
        for (const note of project.listChildren(section.id)) {
          if (note.kind === 'comment') comments.push([book.title, section.title, note.title]);
        }
      }
    }
  }
  const csv = (rows) => `${rows.map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
  fs.writeFileSync(path.join(root, 'word-counts.csv'), csv(words));
  fs.writeFileSync(path.join(root, 'comments.csv'), csv(comments));
  for (const attachment of project.listAttachments(project.id)) {
    const dir = path.join(root, 'attachments', safeName(attachment.owner));
    fs.mkdirSync(dir, { recursive: true });
    await project.attachments.saveTo(project.attachment(attachment.id).file, freeName(dir, safeName(attachment.name)));
    files += 1;
  }
  files += exportRecords(project, root);
  const colours = colouredWords(coloursIn(model));
  const note = colours ? `Chapters are saved as Markdown, which can’t keep colours, so these files don’t show them: ${colours}. Your project keeps them.` : '';
  return { folder: root, files: files + 2, note };
}

module.exports = { checkExport, exportEverything, exportFile, safeName };
