'use strict';
// One search for the whole project: chapters, every kind of record (names, fields and notes) and the words of attached PDFs. It
// reads through the project as Find does, with Find's rules for what a match is. The Trash isn't searched. Author-only notes are,
// since this is the author's own screen.
//
// The one thing it writes is a PDF's words, into the project's own encrypted database, so the file is only read once. Reading
// again was slow: 6 seconds for a hundred 20-page PDFs, measured on a 2017 desktop processor, every time a project was opened.
const { findInDocument, matchesIn, snippet } = require('../shared/find');
const { findNode } = require('../shared/outline');
const { parseRecord, parseType, showValue } = require('../shared/records');
const { documentFromText, plainText, toDocument } = require('../shared/text');
const { readSource } = require('./import');
const { documentOf } = require('./import/split');

const MAX_IN_GROUP = 100;
const MAX_PDF = 200 * 1024 * 1024;
const MAX_SHOWN = 300000;
const CLOSED = 'The project was closed.';

// Reads in progress, and files that couldn't be read. Keyed by the open project, so they're let go with it.
const pdfWords = new WeakMap();

function sourceText(source) {
  const textOf = (blocks) => plainText(JSON.stringify(documentOf(blocks)));
  if (!source.sections) return textOf(source.blocks);
  return source.sections.map((section) => `${section.title}\n${section.blocks ? textOf(section.blocks) : ''}`).join('\n');
}

// The words of one stored file, or null if it can't be read. A file that couldn't be read isn't written down, so a later version of
// the app can try it again.
function wordsOf(project, attachment) {
  const saved = project.fileWords(attachment.file);
  if (saved !== null) return Promise.resolve(saved);
  let kept = pdfWords.get(project);
  if (!kept) pdfWords.set(project, (kept = new Map()));
  if (!kept.has(attachment.file)) {
    const read = attachment.size > MAX_PDF
      ? Promise.resolve(null)
      : project.attachments.read(attachment.file).then((data) => readSource(attachment.name, data)).then(sourceText).then((words) => {
        // Locked or left while it was being read: nothing is kept.
        if (project.db.open) project.keepFileWords(attachment.file, words);
        return words;
      }).catch(() => null);
    kept.set(attachment.file, read);
  }
  return kept.get(attachment.file);
}

function inString(text, query, options) {
  return matchesIn(text, query, options).map((match) => snippet(text, match));
}

// A group keeps the first hundred places and says how many there were.
function group(key, title) {
  return { key, title, results: [], places: 0 };
}

function add(into, result) {
  into.places += 1;
  if (into.results.length < MAX_IN_GROUP) into.results.push(result);
}

// `parts` are the places in one thing that could match, in the order they're read. The result says how many matches there are and
// shows the first one that isn't just the name, since the name is on the row already.
function resultFrom(base, parts) {
  const hits = parts.filter((part) => part.found.length);
  if (!hits.length) return null;
  const shown = hits.find((part) => !part.where.isName) ?? hits[0];
  const { isName, ...where } = shown.where;
  return { ...base, count: hits.reduce((sum, part) => sum + part.found.length, 0), first: shown.found[0], where };
}

function searchChapters(workspace, query, options) {
  const found = group('chapters', 'Chapters');
  const project = workspace.open();
  for (const chapter of workspace.chaptersIn({ scope: 'project' })) {
    const result = resultFrom({ kind: 'chapter', id: chapter.id, title: chapter.title, context: project.ancestor(chapter.id, 'book')?.title ?? '' }, [
      { where: { part: 'name', isName: true }, found: inString(chapter.title, query, options) },
      { where: { part: 'text' }, found: findInDocument(toDocument(chapter.body), query, options) },
    ]);
    if (result) add(found, result);
  }
  return found;
}

function searchRecords(workspace, query, options) {
  const project = workspace.open();
  const calendar = workspace.records.calendar();
  // Something in the Trash isn't searched, so a link to it doesn't match by its name either.
  const titleOf = (id) => (project.isHidden(id) ? '' : project.getItem(id)?.title ?? '');
  return project.recordTypes().map((typeItem) => {
    const type = parseType(typeItem.details);
    const found = group(typeItem.id, typeItem.title);
    for (const row of project.recordRows(typeItem.id)) {
      const record = workspace.records.recordView(row, type);
      const fields = type.fields
        .filter((field) => field.kind !== 'yesno' && record.values[field.id] !== undefined)
        .map((field) => {
          const value = record.values[field.id];
          const shown = Array.isArray(value) && (field.kind === 'link' || field.kind === 'series')
            ? value.map(titleOf).filter(Boolean).join(', ')
            : showValue(field, value, titleOf, calendar);
          return { where: { part: 'field', fieldId: field.id, fieldName: field.name }, found: inString(String(shown ?? ''), query, options) };
        });
      const notes = (part, body) => ({ where: { part }, found: body ? findInDocument(toDocument(body), query, options) : [] });
      const result = resultFrom({ kind: 'record', id: record.id, title: record.title, context: record.label }, [
        { where: { part: 'name', isName: true }, found: inString(record.title, query, options) },
        { where: { part: 'name', isName: true }, found: record.label ? inString(record.label, query, options) : [] },
        ...fields,
        notes('printNotes', type.versioning ? parseRecord(row.details).printNotes : ''),
        notes('notes', row.body),
      ]);
      if (result) add(found, result);
    }
    return found;
  });
}

const livePdfs = (project) => project
  .itemsOfKind('attachment')
  .filter((item) => /\.pdf$/i.test(item.title) && !project.isHidden(item.id))
  .sort((a, b) => a.title.localeCompare(b.title));

// Where a file is, in words: the chapter, book, series or research source it hangs on.
function placeOf(workspace, item) {
  const root = workspace.outline();
  if (item.parentId === root.id) return 'This project';
  return findNode(root, item.parentId)?.title ?? workspace.open().getItem(item.parentId)?.title ?? '';
}

async function searchPdfs(workspace, query, options) {
  const project = workspace.open();
  const found = group('pdfs', 'PDFs');
  let unread = 0;
  for (const item of livePdfs(project)) {
    const text = await wordsOf(project, project.attachment(item.id));
    // Reading a big file takes a while, and the project may have been locked or left in that time.
    if (workspace.project !== project) throw new Error(CLOSED);
    if (text === null) unread += 1;
    const result = resultFrom({ kind: 'pdf', id: item.id, title: item.title, context: placeOf(workspace, item) }, [
      { where: { part: 'name', isName: true }, found: inString(item.title, query, options) },
      { where: { part: 'text' }, found: text ? findInDocument(documentFromText(text), query, options) : [] },
    ]);
    if (result) add(found, result);
  }
  return { found, unread };
}

async function searchProject(workspace, { query, matchCase, wholeWord } = {}) {
  workspace.open();
  if (typeof query !== 'string' || !query.trim()) return { groups: [], places: 0, unread: 0 };
  const options = { matchCase: Boolean(matchCase), wholeWord: Boolean(wholeWord) };
  const writing = [searchChapters(workspace, query, options), ...searchRecords(workspace, query, options)];
  const pdfs = await searchPdfs(workspace, query, options);
  const groups = [...writing, pdfs.found].filter((one) => one.places);
  return { groups, places: groups.reduce((sum, one) => sum + one.places, 0), unread: pdfs.unread };
}

// A PDF's words, to show them. A very long one is cut to the part around the first match.
async function readPdfWords(workspace, { id, query, matchCase, wholeWord } = {}) {
  const project = workspace.open();
  const attachment = project.attachment(String(id));
  if (!/\.pdf$/i.test(attachment.name) || project.isHidden(attachment.id)) throw new Error('That PDF isn’t here any more.');
  const text = await wordsOf(project, attachment);
  if (workspace.project !== project) throw new Error(CLOSED);
  if (text === null) throw new Error('This PDF couldn’t be read.');
  const [first] = typeof query === 'string' ? matchesIn(text, query, { matchCase, wholeWord }) : [];
  const from = text.length > MAX_SHOWN ? Math.max(0, Math.min((first?.start ?? 0) - MAX_SHOWN / 4, text.length - MAX_SHOWN)) : 0;
  return { name: attachment.name, text: text.slice(from, from + MAX_SHOWN), cut: text.length > MAX_SHOWN };
}

module.exports = { readPdfWords, searchProject };
