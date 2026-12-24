'use strict';
// The Universe Bible: one Markdown file with everything that is canon, for anything that can only read files. Every record goes
// through printable(), so the author-only part stays here as it does everywhere else: that includes the dates, places and people
// on the timeline. For a kind that keeps versions, canon is the latest frozen version.
const { audienceOf, formatNumber, parseRecord, parseType } = require('../../shared/records');
const { formatDate, readCalendar } = require('../../shared/calendar');
const { orderEvents } = require('../../shared/timeline');
const { printable, printableMarkdown } = require('./printable');
const { calendarMarkdown, parseVersion } = require('./records');

// Ideas aren't canon yet, and research is about the world outside the story.
const NOT_CANON = new Set(['idea', 'research']);

const canonTypes = (project) => project.recordTypes()
  .map((item) => ({ item, type: parseType(item.details) }))
  .filter(({ type }) => !NOT_CANON.has(type.purpose));

/** What there is to choose from: each kind, how many records it has, and how many of them have never been frozen. */
function bibleChoices(project) {
  return canonTypes(project).map(({ item, type }) => {
    const rows = project.recordRows(item.id);
    return {
      id: item.id,
      title: item.title,
      count: rows.length,
      unfrozen: type.versioning ? rows.filter((row) => !project.versionRows(row.id).length).length : 0,
    };
  }).filter((kind) => kind.count);
}

// What is canon about one record: its latest frozen version, or for a kind without versions what it says now.
function canonOf(project, type, row, drafts) {
  const last = type.versioning ? project.versionRows(row.id).map(parseVersion).filter(Boolean).at(-1) : null;
  if (last) {
    const values = last.values ?? {};
    return {
      shape: { ...type, versioning: true, fields: last.fields ?? type.fields },
      source: {
        title: last.title, number: last.recordNumber, values, printNotes: last.printNotes, authorNotes: last.body,
        fields: last.fields, versioning: true, revision: last.number,
      },
    };
  }
  if (type.versioning && !drafts) return null;
  const now = parseRecord(row.details);
  return {
    shape: type,
    source: {
      title: row.title, number: now.number, values: now.values, printNotes: now.printNotes, authorNotes: row.body,
      revision: 1, draft: type.versioning,
    },
  };
}

// Headings inside a record go below the record's own, and never past the sixth level. Code is left as it is.
function lower(markdown, by) {
  let fenced = false;
  return markdown.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = !fenced && /^(#{1,6}) /.exec(line);
    return heading ? `${'#'.repeat(Math.min(6, heading[1].length + by))}${line.slice(heading[1].length)}` : line;
  }).join('\n');
}

// Lore pages go inside pages: each is written after the page it is in, one level deeper.
function asTree(entries) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const placed = [];
  const seen = new Set();
  const place = (entry, depth) => {
    if (seen.has(entry.id)) return;
    seen.add(entry.id);
    placed.push({ ...entry, depth });
    for (const child of entries.filter((one) => one.inside === entry.id)) place(child, depth + 1);
  };
  for (const entry of entries) if (!byId.has(entry.inside)) place(entry, 0);
  for (const entry of entries) place(entry, 0); // a loop of pages inside each other
  return placed;
}

/**
 * The file, as { markdown, records, skipped, events }. `kinds` is the ids of the kinds to write (all of them when not given),
 * `timeline`, `calendar` and `books` are whether to write those parts, and `drafts` whether records that keep versions and
 * have never been frozen go in, marked as drafts.
 */
function universeBible({ project, records, title, when }, { kinds = null, timeline = true, calendar = true, books = true, drafts = true } = {}) {
  const wanted = Array.isArray(kinds) ? new Set(kinds) : null;
  const dates = records.calendar();
  const names = (id) => project.getItem(id)?.title ?? '';
  const sections = [];
  const events = [];
  let written = 0;
  let skipped = 0;

  for (const { item, type } of canonTypes(project)) {
    const entries = [];
    for (const row of project.recordRows(item.id)) {
      const canon = canonOf(project, type, row, drafts);
      if (!canon) { if (!wanted || wanted.has(item.id)) skipped += 1; continue; }
      const page = printable(type, canon.source, { names, calendar: dates });
      // A part of the timeline is read only from a field that is for print.
      const value = (role) => {
        const field = canon.shape.fields.find((one) => one.id === type.roles[role]);
        return field && audienceOf(canon.shape, field) === 'print' ? canon.source.values[field.id] : undefined;
      };
      const linked = (role) => [value(role) ?? []].flat().map(names).filter(Boolean);
      const when_ = value('when');
      if (type.roles.when && when_) {
        events.push({ id: row.id, title: page.title, when: when_, until: value('until'), after: value('after') ?? [], where: linked('where'), who: linked('who') });
      }
      entries.push({
        id: row.id,
        page,
        label: formatNumber(type.numbering, canon.source.number),
        number: canon.source.number ?? Infinity,
        inside: type.purpose === 'lore' ? value('inside')?.[0] ?? null : null,
      });
    }
    if (!entries.length || (wanted && !wanted.has(item.id))) continue;
    entries.sort((a, b) => a.number - b.number || a.page.title.localeCompare(b.page.title, undefined, { numeric: true }));
    const body = (type.purpose === 'lore' ? asTree(entries) : entries)
      .map((entry) => lower(printableMarkdown(entry.page, entry.label), 2 + (entry.depth ?? 0)));
    sections.push(`## ${item.title}\n\n${body.join('\n')}`);
    written += entries.length;
  }

  const parts = [`# ${title}: Universe Bible`, '', `What is canon as of ${when}. Notes that are for the author alone are not in it.`, ''];
  const series = records.seriesList();
  if (books && series.length) {
    parts.push('## Series and books', '');
    for (const one of series.filter((entry) => entry.kind === 'series')) {
      parts.push(`- ${one.title}`, ...series.filter((entry) => entry.seriesId === one.id).map((entry) => `  - ${entry.title}`));
    }
    parts.push(...series.filter((entry) => entry.kind === 'book' && !entry.seriesId).map((entry) => `- ${entry.title}`), '');
  }
  const own = readCalendar(project.calendarItem()?.details ?? '');
  if (calendar && own) parts.push(lower(calendarMarkdown(own), 1));
  let listed = 0;
  if (timeline && events.length) {
    const { dated } = orderEvents(dates, events);
    parts.push('## Timeline', '');
    for (const event of dated) {
      const span = [formatDate(dates, event.when), event.until ? formatDate(dates, event.until) : ''].filter(Boolean).join(' to ');
      const detail = [event.where.join(', '), event.who.join(', ')].filter(Boolean).join('; ');
      parts.push(`- ${span}: ${event.title}${detail ? ` (${detail})` : ''}`);
    }
    parts.push('');
    listed = dated.length;
  }
  parts.push(...sections);
  return { markdown: `${parts.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`, records: written, skipped, events: listed };
}

module.exports = { bibleChoices, universeBible };
