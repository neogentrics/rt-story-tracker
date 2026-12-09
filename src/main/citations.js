'use strict';
// Citations (3.15.3). A source is a Research record. A chapter cites one with a hidden mark on a few words, like the mark that
// links a name to its record: the words are the citation as it reads in the project's style, and the mark holds only which
// source, and any page. Exports work the citation out again from the mark, so they are always right, and add the list of sources
// that were cited at the end of each book.
//
// Reading BibTeX and CSL JSON files, reading Zotero, and the five styles are the shared code in ./core/citations (recon-core),
// which knows nothing about this app. Everything here is the app's own: which field of a record is which part of a source, the
// mark in a chapter, and the project.
const crypto = require('node:crypto');
const { CITE_FIELDS, CITE_PARTS } = require('../shared/templates');
const { LIMITS, cleanType, parseRecord, parseType } = require('../shared/records');
const { parseDocument } = require('../shared/text');
const { findNode } = require('../shared/outline');
const { MAX_ENTRIES, fetchZotero, parseAuthors, parseFile, writeAuthors } = require('./core/citations/bibliography');
const { STYLES, STYLE_KEYS, assign, formatCitation, htmlRuns, listOrder, plainOf, referenceHtml, searchSources, pickerLine, sortKey } = require('./core/citations/styles');

const DEFAULT_STYLE = 'apa';
const MARK = 'citation';
const MAX_LOCATOR = 60;
// Bigger than any real file of sources, so a wrong file chosen by mistake is refused before it's read.
const MAX_FILE_BYTES = 40 * 1024 * 1024;

// What the field called Kind of source says, as a source's type (and a thesis's genre). The author can rename the choices, so the
// words are what's read, not the exact label.
function typeOfKind(label) {
  const s = String(label ?? '').toLowerCase();
  if (!s) return null;
  if (/master/.test(s)) return ['thesis', 'masters'];
  if (/thesis|dissertation|doctor|phd/.test(s)) return ['thesis', 'phd'];
  if (/chapter|section|essay/.test(s)) return ['chapter', ''];
  if (/article|journal|paper|magazine/.test(s)) return ['article', ''];
  if (/book/.test(s)) return ['book', ''];
  if (/report/.test(s)) return ['report', ''];
  if (/web|site|page|online|blog/.test(s)) return ['web', ''];
  return ['misc', ''];
}

// And the other way, for a source brought in from a file.
function kindLabelOf(type, genre) {
  if (type === 'thesis') return genre === 'masters' ? 'Master’s thesis' : 'Doctoral thesis';
  return { article: 'Journal article', book: 'Book', chapter: 'Chapter in a book', report: 'Report', web: 'Web page' }[type] ?? 'Other';
}

const clean = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => (Array.isArray(value) ? value.length : value !== '' && value !== 0 && value !== undefined && value !== null)));
const asText = (value) => (typeof value === 'string' ? value.trim() : Array.isArray(value) ? value.join(', ') : typeof value === 'number' ? String(value) : '');

// "2019", "2019-03" or "2019-03-05" as a year, month and day.
function readDate(value) {
  const [, year = '', month = '', day = ''] = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(asText(value)) ?? [];
  return { year, month: Number(month) || 0, day: Number(day) || 0 };
}

// A research record as a source, in the plain form the shared styles read. `type` is the research kind, parsed.
function entryOf(item, type) {
  const { values } = parseRecord(item.details);
  const part = (name) => (type.parts?.[name] ? asText(values[type.parts[name]]) : '');
  const [kind, genre] = typeOfKind(part('sourceKind')) ?? [];
  const container = part('container');
  const publisher = part('publisher');
  const address = part('address');
  const resolved = kind ?? (container ? 'article' : address && !publisher ? 'web' : publisher ? 'book' : 'misc');
  const date = readDate(part('date'));
  return clean({
    id: item.id,
    type: resolved,
    title: part('sourceTitle') || item.title,
    author: parseAuthors(part('author')),
    editor: parseAuthors(part('editors')),
    year: date.year,
    month: date.month,
    day: date.day,
    container,
    volume: part('volume'),
    issue: part('issue'),
    pages: part('pages').replace(/-+/g, '–'),
    publisher: resolved === 'thesis' ? '' : publisher,
    school: resolved === 'thesis' ? publisher : '',
    genre: genre ?? '',
    place: part('place'),
    edition: part('edition').replace(/(?:st|nd|rd|th)?\s*(?:ed\.?|edition)?$/i, ''),
    doi: part('doi').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ''),
    url: address,
  });
}

// The project's research kind, or nothing.
function researchKind(project) {
  return project.recordTypes().find((item) => parseType(item.details).purpose === 'research') ?? null;
}

const styleOf = (type) => (STYLE_KEYS.includes(type?.citeStyle) ? type.citeStyle : DEFAULT_STYLE);

// Every source in the project, from what's there now: records in the Trash aren't sources. Needs only the project, so exports can use it.
function sourcesOf(project) {
  const kind = researchKind(project);
  if (!kind) return { sources: new Map(), style: DEFAULT_STYLE };
  const type = parseType(kind.details);
  const sources = new Map(project.recordRows(kind.id).map((item) => [item.id, entryOf(item, type)]));
  return { sources, style: styleOf(type) };
}

// ======================================================================== marks in a chapter
const sameMark = (a, b) => Boolean(a && b) && a.attrs?.id === b.attrs?.id && (a.attrs?.locator ?? '') === (b.attrs?.locator ?? '') && Boolean(a.attrs?.narrative) === Boolean(b.attrs?.narrative);

// The document with each cited run of words handed to `change(attrs, run)`, which gives the nodes that take its place. A run is the
// words under one citation mark, which bold or italic inside it may have split into several pieces: { text, first, nodes }.
function mapCitations(node, change) {
  if (!node.content) return node;
  const out = [];
  const kids = node.content;
  let at = 0;
  while (at < kids.length) {
    const kid = kids[at];
    const mark = kid.type === 'text' ? kid.marks?.find((one) => one.type === MARK) : null;
    if (!mark) {
      out.push(mapCitations(kid, change));
      at += 1;
      continue;
    }
    let end = at;
    let text = '';
    while (end < kids.length && kids[end].type === 'text' && sameMark(kids[end].marks?.find((one) => one.type === MARK), mark)) {
      text += kids[end].text;
      end += 1;
    }
    out.push(...change(mark.attrs ?? {}, { text, first: kid, nodes: kids.slice(at, end) }));
    at = end;
  }
  return { ...node, content: out };
}

// The sources cited in some documents, in the order they were first cited. Ones that aren't there any more are left out.
function citedIn(documents, sources) {
  const found = new Map();
  for (const document of documents) {
    mapCitations(document, (attrs, run) => {
      const source = sources.get(attrs.id);
      if (source && !found.has(source.id)) found.set(source.id, source);
      return run.nodes;
    });
  }
  return [...found.values()];
}

// What a cited run reads as, from the source and the style: [{ text, italic?, href? }].
function citationRuns(source, style, info, attrs) {
  return htmlRuns(formatCitation(source, style, {
    number: info.numberOf(source.id),
    suffix: info.suffixOf(source.id),
    locator: attrs.locator ?? '',
    narrative: Boolean(attrs.narrative),
  }));
}

const textNode = (text, marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });

// For an export: each citation becomes the words it reads as, with the mark gone. A citation whose source has gone from the project
// keeps the words it had, so nothing is lost. Gives the new documents, and the sources cited in the order they were first cited.
function resolve(documents, sources, styleName) {
  const style = STYLES[styleName] ?? STYLES[DEFAULT_STYLE];
  const entries = citedIn(documents, sources);
  const info = assign(entries, style);
  const changed = documents.map((document) => mapCitations(document, (attrs, run) => {
    const source = sources.get(attrs.id);
    if (!source) return run.nodes.map((node) => textNode(node.text, (node.marks ?? []).filter((mark) => mark.type !== MARK)));
    const marks = (run.first.marks ?? []).filter((mark) => mark.type !== MARK && mark.type !== 'italic');
    return citationRuns(source, style, info, attrs).map(({ text, italic }) => textNode(text, [...marks, ...(italic ? [{ type: 'italic' }] : [])]));
  }));
  return { documents: changed, entries, style, info };
}

// The list of sources cited, as a section the formats lay out like a chapter: one paragraph for each source. `references` is how
// the export knows it isn't one of the author's own chapters.
function referenceSection(entries, style, info) {
  if (!entries.length) return null;
  const paragraphs = listOrder(entries, style).map((source) => ({
    type: 'paragraph',
    content: htmlRuns(referenceHtml(source, style, info)).map(({ text, italic }) => textNode(text, italic ? [{ type: 'italic' }] : [])),
  }));
  return { type: 'chapter', id: 'references', title: style.heading, references: true, document: { type: 'doc', content: paragraphs } };
}

// For a book in an export: its chapters' citations worked out, and the list of what was cited added at the end. A book with no
// citation is left exactly as it was.
function citeBook(book, { sources, style }) {
  const chapters = book.sections.filter((section) => section.type === 'chapter');
  if (!chapters.some((section) => JSON.stringify(section.document).includes(`"${MARK}"`))) return book;
  const { documents, entries, style: chosen, info } = resolve(chapters.map((section) => section.document), sources, style);
  let at = 0;
  const sections = book.sections.map((section) => (section.type === 'chapter' ? { ...section, document: documents[at++] } : section));
  const list = referenceSection(entries, chosen, info);
  return { ...book, sections: list ? [...sections, list] : sections };
}

function cleanLocator(locator) {
  return typeof locator === 'string' ? locator.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_LOCATOR) : '';
}

// ======================================================================== the project's side
class Citations {
  constructor(workspace) {
    this.workspace = workspace;
  }

  get project() {
    return this.workspace.open();
  }

  // The research kind, made if there isn't one yet, with the fields a citation needs. A kind made before 3.15.3 gets them once,
  // beside what it has. A field the author took away afterwards isn't put back.
  kind() {
    const item = this.workspace.records.setUpKind('research');
    const type = parseType(item.details);
    if (type.cite) return item;
    return this.project.db.transaction(() => {
      const fields = type.fields.map((field) => ({ ...field }));
      const parts = { ...type.parts };
      const taken = new Set(fields.map((field) => field.name.toLowerCase()));
      for (const [part, name] of Object.entries(CITE_PARTS)) {
        if (fields.some((field) => field.id === parts[part])) continue;
        const spec = CITE_FIELDS.find((field) => field.name === name);
        const used = new Set(Object.values(parts));
        // A field the author already made with this name and kind is used, rather than another beside it.
        const same = fields.find((field) => field.name.toLowerCase() === name.toLowerCase() && field.kind === spec.kind && !used.has(field.id));
        if (same) {
          parts[part] = same.id;
          continue;
        }
        if (fields.length >= LIMITS.fields) continue;
        const label = taken.has(name.toLowerCase()) ? `${name} (citation)` : name;
        const id = `f${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
        fields.push({ id, name: label, kind: spec.kind, ...(spec.options ? { options: [...spec.options] } : {}) });
        taken.add(label.toLowerCase());
        parts[part] = id;
      }
      const made = cleanType({ ...type, fields, parts, cite: true });
      return this.project.putItem({ id: item.id, details: JSON.stringify(made) });
    })();
  }

  // How many chapters cite each source.
  counts() {
    const counts = new Map();
    for (const chapter of this.project.chapters()) {
      if (chapter.trashedAt || !chapter.body.includes(`"${MARK}"`)) continue;
      const document = parseDocument(chapter.body);
      const here = new Set();
      if (document) mapCitations(document, (attrs, run) => { if (attrs.id) here.add(attrs.id); return run.nodes; });
      for (const id of here) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }

  overview() {
    const { sources, style } = sourcesOf(this.project);
    const counts = this.counts();
    const chosen = STYLES[style];
    const list = [...sources.values()].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    return {
      style,
      styles: STYLE_KEYS.map((key) => ({ key, name: STYLES[key].name })),
      sources: list.map((entry) => ({
        id: entry.id,
        ...pickerLine(entry),
        line: plainOf(referenceHtml(entry, chosen, assign([entry], chosen))),
        cited: counts.get(entry.id) ?? 0,
        missing: [!entry.author?.length ? 'authors' : '', !entry.year ? 'year' : ''].filter(Boolean),
      })),
    };
  }

  // Sources matching what's typed, for the box that picks one to cite.
  find(query) {
    const { sources } = sourcesOf(this.project);
    const sorted = [...sources.values()].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    return searchSources(sorted, String(query ?? '').slice(0, 200)).slice(0, 100).map((entry) => ({ id: entry.id, ...pickerLine(entry) }));
  }

  // The words a citation reads as, to put in a chapter, and what to mark them with. A number in a numbered style is the source's
  // place among those its book has cited so far, or the next one.
  text({ id, chapterId, locator = '', narrative = false }) {
    const { sources, style } = sourcesOf(this.project);
    const source = sources.get(String(id));
    if (!source) throw new Error('That source isn’t in this project any more.');
    const chosen = STYLES[style];
    const book = this.bookOf(chapterId);
    const before = (book ? this.chaptersOf(book) : []).filter((chapter) => chapter.body.includes(`"${MARK}"`)).map((chapter) => parseDocument(chapter.body)).filter(Boolean);
    const entries = citedIn(before, sources);
    if (!entries.some((entry) => entry.id === source.id)) entries.push(source);
    const attrs = { id: source.id, locator: cleanLocator(locator), narrative: narrative === true };
    return { attrs, runs: citationRuns(source, chosen, assign(entries, chosen), attrs) };
  }

  bookOf(chapterId) {
    const book = typeof chapterId === 'string' ? this.project.ancestor(chapterId, 'book') : null;
    return book ? findNode(this.workspace.outline(), book.id) : null;
  }

  chaptersOf(book) {
    return this.workspace.chaptersIn({ scope: 'book', bookId: book.id });
  }

  // Sources from a file of BibTeX or CSL JSON, or from Zotero. A source already here (the same DOI, or the same title, year and
  // first author) isn't made again.
  bringIn(entries) {
    const found = Array.isArray(entries) ? entries.slice(0, MAX_ENTRIES) : [];
    const kind = this.kind();
    const type = parseType(kind.details);
    const keys = (entry) => [
      entry.doi ? `doi:${entry.doi.toLowerCase()}` : '',
      `t:${String(entry.title ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}|${entry.year ?? ''}|${String(entry.author?.[0]?.family ?? entry.author?.[0]?.literal ?? '').toLowerCase()}`,
    ].filter(Boolean);
    const known = new Set([...sourcesOf(this.project).sources.values()].flatMap(keys));
    let added = 0;
    let skipped = 0;
    this.project.db.transaction(() => {
      for (const entry of found) {
        const mine = keys(entry);
        if ((!entry.title && !entry.author?.length) || mine.some((key) => known.has(key))) {
          skipped += 1;
          continue;
        }
        for (const key of mine) known.add(key);
        this.workspace.records.create({ typeId: kind.id, title: entry.title || 'Untitled source', values: this.valuesOf(entry, type) });
        added += 1;
      }
    })();
    return { added, skipped };
  }

  // A source from a file, as the values of a research record's fields. A value its field wouldn't hold is left out.
  valuesOf(entry, type) {
    const field = (part) => type.fields.find((one) => one.id === type.parts[part]);
    const date = entry.year ? [entry.year, entry.month ? String(entry.month).padStart(2, '0') : '', entry.month && entry.day ? String(entry.day).padStart(2, '0') : ''].filter(Boolean).join('-') : '';
    const wanted = {
      sourceKind: kindLabelOf(entry.type, entry.genre),
      sourceTitle: entry.title,
      author: writeAuthors(entry.author),
      editors: writeAuthors(entry.editor),
      date,
      container: entry.container,
      volume: entry.volume,
      issue: entry.issue,
      pages: entry.pages,
      publisher: entry.type === 'thesis' ? entry.school : entry.publisher,
      place: entry.place,
      edition: entry.edition,
      doi: entry.doi,
      address: entry.url,
    };
    const values = {};
    for (const [part, value] of Object.entries(wanted)) {
      const one = field(part);
      if (!one || !value) continue;
      if (one.kind === 'choice') {
        // The author may have changed the choices, so only one that's offered goes in.
        const option = one.options?.find((choice) => choice.toLowerCase() === String(value).toLowerCase());
        if (option) values[one.id] = option;
      } else values[one.id] = String(value).slice(0, LIMITS.text);
    }
    return values;
  }

  bringInFile(name, text) {
    const { entries, skipped } = parseFile(name, text);
    return { ...this.bringIn(entries), damaged: skipped };
  }

  async bringInZotero(fetch, url) {
    const { entries } = await fetchZotero(fetch, url);
    return { ...this.bringIn(entries), damaged: 0 };
  }

  // Changes the style the project's citations are written in, and writes them out again in it.
  setStyle(name) {
    if (!STYLE_KEYS.includes(name)) throw new Error('That style isn’t known.');
    const kind = this.kind();
    const type = parseType(kind.details);
    if (type.citeStyle !== name) this.project.putItem({ id: kind.id, details: JSON.stringify(cleanType({ ...type, citeStyle: name })) });
    return this.refresh();
  }

  // Every citation in every chapter, written out again from its source in the project's style, numbered by its book. Only the words
  // under the marks change, and a chapter that changes keeps its earlier version.
  refresh() {
    const project = this.project;
    const { sources, style } = sourcesOf(project);
    const chosen = STYLES[style];
    const books = [];
    const walk = (node) => {
      if (node.kind === 'book') books.push(node);
      else node.children?.forEach(walk);
    };
    walk(this.workspace.outline());
    let changed = 0;
    project.db.transaction(() => {
      for (const book of books) {
        const chapters = this.chaptersOf(book).filter((chapter) => chapter.body.includes(`"${MARK}"`));
        const info = assign(citedIn(chapters.map((chapter) => parseDocument(chapter.body)).filter(Boolean), sources), chosen);
        for (const chapter of chapters) {
          const document = parseDocument(chapter.body);
          if (!document) continue;
          const after = mapCitations(document, (attrs, run) => {
            const source = sources.get(attrs.id);
            if (!source) return run.nodes;
            const runs = citationRuns(source, chosen, info, attrs);
            // Words that are already right stay exactly as they are, so nothing is rewritten for no reason.
            if (runs.map((one) => one.text).join('') === run.text) return run.nodes;
            const mark = run.first.marks.find((one) => one.type === MARK);
            const others = run.first.marks.filter((one) => one.type !== MARK && one.type !== 'italic');
            return runs.map(({ text, italic }) => textNode(text, [...others, ...(italic ? [{ type: 'italic' }] : []), mark]));
          });
          const body = JSON.stringify(after);
          if (body === chapter.body) continue;
          project.keepVersion(chapter, 'citations');
          project.putItem({ id: chapter.id, body });
          changed += 1;
        }
      }
    })();
    return { changed, outline: this.workspace.outline() };
  }
}

module.exports = { Citations, MARK, MAX_FILE_BYTES, citeBook, citedIn, cleanLocator, entryOf, kindLabelOf, mapCitations, referenceSection, resolve, sourcesOf, typeOfKind };
