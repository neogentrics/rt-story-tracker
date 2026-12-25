'use strict';
// The rest of what the writer can do, for Claude (issue 152): the story's calendar, their own kinds of record, the Timeline, sources and
// citations, the changes RT Press sends back, and a new project. The same gate as the other tools, and nothing here deletes: a field, a
// source or a kind of record is never taken away.
const { randomUUID } = require('node:crypto');
const { adoptIds, example, formatDate, parseDate } = require('../../shared/calendar');
const { FIELD_KINDS, ROLES, parseType } = require('../../shared/records');
const { clashesFor, orderEvents } = require('../../shared/timeline');
const { toDocument } = require('../../shared/text');
const { parseAuthors } = require('../core/citations/bibliography');
const { cleanLocator } = require('../citations');
const { ToolError } = require('./text');

const SOURCE_TYPES = ['article', 'book', 'chapter', 'report', 'web', 'thesis', 'other'];

const list = (value, what) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ToolError(`${what} is a list.`);
  return value;
};
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

// The document with `runs` put in right after `after`, which has to be there exactly once. A citation reads as part of the sentence, so a
// space goes before it unless one is there already.
function insertAfter(document, after, runs, attrs, mark) {
  const copy = structuredClone(document);
  const places = [];
  const walk = (node) => {
    if (!Array.isArray(node.content)) return;
    let text = '';
    let parts = [];
    const look = () => {
      for (let at = text.indexOf(after); at !== -1; at = text.indexOf(after, at + 1)) places.push({ block: node, parts, end: at + after.length });
      text = '';
      parts = [];
    };
    node.content.forEach((child) => {
      if (child.type === 'text') {
        parts.push({ node: child, from: text.length });
        text += child.text;
      } else {
        look();
        walk(child);
      }
    });
    look();
  };
  walk(copy);
  if (!places.length) throw new ToolError('Those words aren’t in the chapter. Copy them exactly, from one paragraph.');
  if (places.length > 1) throw new ToolError(`Those words are in the chapter ${places.length} times. Give more of the sentence, so there’s only one place.`);
  const [{ block, parts, end }] = places;
  const part = parts.find((one) => end > one.from && end <= one.from + one.node.text.length);
  const { node } = part;
  const cut = end - part.from;
  const plain = (node.marks ?? []).filter((one) => one.type !== mark && one.type !== 'italic');
  const made = [];
  if (!/\s$/.test(node.text.slice(0, cut))) made.push({ type: 'text', text: ' ', ...(plain.length ? { marks: plain } : {}) });
  for (const run of runs) made.push({ type: 'text', text: run.text, marks: [...plain, ...(run.italic ? [{ type: 'italic' }] : []), { type: mark, attrs }] });
  const head = { ...node, text: node.text.slice(0, cut) };
  const tail = { ...node, text: node.text.slice(cut) };
  block.content.splice(block.content.indexOf(node), 1, head, ...made, ...(tail.text ? [tail] : []));
  return copy;
}

function createStoryActions({ gate, changes, holding, tell, app, string, titleOf, reasonOf, found, bookOf, has, inWindow }) {
  const typeOf = (project, id) => {
    const item = found(project, id, ['recordtype'], 'kind of record');
    return { item, type: parseType(item.details) };
  };
  const nameOf = (project) => (id) => project.getItem(id)?.title ?? '';

  const written = (calendar, date) => (date ? formatDate(calendar, date) : '');

  const calendarView = (workspace) => {
    const calendar = workspace.records.calendar();
    return { calendar, ...(calendar ? { a_date_looks_like: example(calendar) } : {}) };
  };

  const reading = {
    get_calendar() {
      const { workspace } = gate();
      return { ...calendarView(workspace), kept: app?.calendars ? app.calendars.list().map((one) => one.name) : [] };
    },

    get_timeline() {
      const { project, workspace } = gate();
      const data = workspace.records.timeline();
      const { calendar } = data;
      if (!calendar) return { calendar: false, note: 'This project has no calendar yet. set_calendar sets one up.' };
      const title = nameOf(project);
      const names = (ids) => ids.map((id) => title(id));
      const { dated, undated } = orderEvents(calendar, data.events);
      const event = (one) => ({
        id: one.id,
        name: one.title,
        kind: title(one.typeId),
        when: written(calendar, one.when),
        until: written(calendar, one.until),
        after: names(one.after),
        where: names(one.where),
        who: names(one.who),
        series_or_books: names(one.series),
        ...(one.locked ? { canon_lock: true } : {}),
      });
      const { open, meant } = clashesFor(data);
      const clash = (one) => ({ key: one.key, says: one.text, record_ids: one.events });
      return {
        a_date_looks_like: example(calendar),
        events_in_order: dated.map(event),
        events_with_no_date: undated.map(event),
        clashes: open.map(clash),
        clashes_the_writer_means: meant.map(clash),
        note: 'The order comes from the dates and “After”. edit_record changes an event’s When, Until or After.',
      };
    },

    list_sources() {
      const { workspace } = gate();
      return workspace.citations.overview();
    },

    list_press_changes({ book_id: id }) {
      const { project, workspace } = gate();
      const returns = has('pressReturns')();
      if (!id) return { books_waiting: returns.waiting().map((book) => ({ book_id: book, title: project.getItem(book).title })) };
      const book = bookOf(project, id);
      if (!returns.waiting().includes(book.id)) throw new ToolError('Nothing from RT Press is waiting for that book.');
      return returns.review(book.id);
    },
  };

  const writes = {
    set_calendar({ preset, eras, months, units, name, use_kept: kept, keep }) {
      const { workspace } = gate('write');
      const before = workspace.records.calendar();
      let wanted;
      if (kept) {
        wanted = has('calendars').list().find((one) => same(one.name, kept));
        if (!wanted) throw new ToolError('There’s no kept calendar with that name. get_calendar lists them.');
      } else {
        if (preset !== 'normal' && preset !== 'own') throw new ToolError('preset is “normal” for ordinary dates, or “own” with eras and months.');
        wanted = { preset, eras, months, units, ...(name ? { name } : {}) };
      }
      // Eras and months with the same name keep their IDs, so the dates already written still mean them.
      workspace.records.saveCalendar(adoptIds(before, wanted));
      let keptAs;
      if (keep) keptAs = has('calendars').keep(workspace.records.calendar()).name;
      tell({ records: true, notice: 'Claude set the story’s calendar.' });
      return { outcome: 'saved', before, ...calendarView(workspace), ...(keptAs ? { kept_as: keptAs } : {}) };
    },

    add_kind({ name, fields, record_word: word, number_prefix: prefix }) {
      const { project, workspace } = gate('write');
      const made = workspace.records.createType({
        title: titleOf(name, 'name'),
        fields: list(fields, 'fields').map((field) => fieldFrom(project, field)),
        labelWord: word,
        numbering: prefix === undefined ? null : { prefix, digits: 3, ranges: [] },
      });
      tell({ records: true, outline: project.outline(), notice: `Claude added the kind of record “${made.title}”.` });
      return { outcome: 'added', id: made.id, name: made.title, fields: made.fields.map((field) => field.name) };
    },

    change_kind({ kind_id: id, add_fields: add, rename_fields: renames, add_choices: choices, record_word: word, number_prefix: prefix, number_digits: digits, number_ranges: ranges, timeline_parts: parts, keep_versions: versions }) {
      const { project, workspace } = gate('write');
      const { item, type } = typeOf(project, id);
      const fields = type.fields.map((field) => ({ ...field }));
      const named = (wanted) => {
        const field = fields.find((one) => same(one.name, wanted));
        if (!field) throw new ToolError(`“${item.title}” has no field called “${wanted}”.`);
        return field;
      };
      for (const { field, to } of list(renames, 'rename_fields')) named(field).name = titleOf(to, 'to');
      for (const { field, choices: more } of list(choices, 'add_choices')) {
        const one = named(field);
        if (one.kind !== 'choice') throw new ToolError(`${one.name} isn’t a choice field.`);
        one.options = [...one.options, ...list(more, 'choices').map(String).filter((option) => !one.options.some((had) => same(had, option)))];
      }
      // A new field gets its ID here, so the Timeline can be pointed at it in the same call.
      for (const field of list(add, 'add_fields')) fields.push({ id: `f${randomUUID().replace(/-/g, '').slice(0, 10)}`, ...fieldFrom(project, field) });
      const roles = { ...type.roles };
      // Checked before anything is saved, so a mistake changes nothing.
      for (const [part, wanted] of Object.entries(parts ?? {})) {
        if (!Object.hasOwn(ROLES, part)) throw new ToolError(`A Timeline part is one of: ${Object.keys(ROLES).join(', ')}.`);
        const field = named(wanted);
        if (field.kind !== ROLES[part].kind) throw new ToolError(`The “${part}” part needs a field of the kind “${ROLES[part].kind}”, and ${field.name} is “${field.kind}”.`);
        roles[part] = field.id;
      }
      // A range is added or moved by its name. Numbering comes on if it was off.
      let numbering;
      if (prefix !== undefined || digits !== undefined || list(ranges, 'number_ranges').length) {
        numbering = { prefix: '', digits: 3, ...type.numbering, ranges: (type.numbering?.ranges ?? []).map((range) => ({ ...range })) };
        if (prefix !== undefined) numbering.prefix = prefix;
        if (digits !== undefined) numbering.digits = digits;
        for (const { name: called, from, to } of list(ranges, 'number_ranges')) {
          const had = numbering.ranges.find((one) => same(one.name, called));
          if (had) Object.assign(had, { from, to });
          else numbering.ranges.push({ name: called, from, to });
        }
      }
      const made = workspace.records.saveType({
        id: item.id,
        fields,
        roles,
        labelWord: word,
        numbering,
        versioning: versions === true ? true : undefined,
      });
      tell({ records: true, outline: project.outline(), notice: `Claude changed the kind of record “${made.title}”.` });
      return { outcome: 'saved', name: made.title, fields: made.fields.map((field) => field.name), timeline_parts: Object.keys(made.roles ?? {}) };
    },

    set_up_timeline() {
      const { project, workspace } = gate('write');
      const { made } = workspace.records.setUpTimeline();
      tell({ records: true, outline: project.outline(), notice: made.length ? `Claude added ${made.join(', ')}.` : 'The Timeline was already set up.' });
      return { added: made, ...(workspace.records.calendar() ? {} : { note: 'There’s no calendar yet. set_calendar sets one up.' }) };
    },

    mark_clash({ key, meant }) {
      const { workspace } = gate('write');
      workspace.records.meanClash({ key: string(key, 'key', 2000), meant: meant !== false, confirmLocked: false });
      tell({ records: true, notice: 'Claude marked a clash on the Timeline.' });
      return { outcome: meant === false ? 'warned about again' : 'marked as meant' };
    },

    add_source(given) {
      const { project, workspace } = gate('write');
      const type = given.type ?? 'other';
      if (!SOURCE_TYPES.includes(type)) throw new ToolError(`type is one of: ${SOURCE_TYPES.join(', ')}.`);
      const text = (key) => (given[key] === undefined ? '' : string(String(given[key]), key, 2000).trim());
      const number = (key) => {
        const value = Number(text(key) || 0);
        if (!Number.isInteger(value) || value < 0) throw new ToolError(`${key} is a whole number.`);
        return value;
      };
      const entry = {
        type: type === 'other' ? 'misc' : type,
        title: titleOf(given.title, 'title'),
        author: parseAuthors(text('authors')),
        editor: parseAuthors(text('editors')),
        year: text('year'),
        month: number('month'),
        day: number('day'),
        container: text('publication'),
        volume: text('volume'),
        issue: text('issue'),
        pages: text('pages'),
        publisher: type === 'thesis' ? '' : text('publisher'),
        school: type === 'thesis' ? text('publisher') : '',
        place: text('place'),
        edition: text('edition'),
        doi: text('doi'),
        url: text('url'),
      };
      if (entry.year && !/^\d{4}$/.test(entry.year)) throw new ToolError('year is four digits.');
      const before = new Set(workspace.citations.overview().sources.map((source) => source.id));
      const { added } = workspace.citations.bringIn([entry]);
      if (!added) return { outcome: 'already there', note: 'A source with the same DOI, or the same title, year and first author, is in the project.' };
      const source = workspace.citations.overview().sources.find((one) => !before.has(one.id));
      changes.added('added-record', source.id, reasonOf(given));
      tell({ itemId: source.id, records: true, outline: project.outline(), notice: `Claude added the source “${entry.title}”.` });
      return { outcome: 'added', id: source.id, reads_as: source.line, missing: source.missing };
    },

    async bring_in_sources({ text, format, from_zotero: zotero }) {
      const { project, workspace } = gate('write');
      let result;
      if (zotero === true) result = await has('bringInZotero')();
      else {
        if (format !== 'bibtex' && format !== 'json') throw new ToolError('Give from_zotero true, or text with format “bibtex” or “json” (CSL JSON).');
        result = workspace.citations.bringInFile(format === 'bibtex' ? 'sources.bib' : 'sources.json', string(text, 'text', 200_000));
      }
      tell({ records: true, outline: project.outline(), notice: `Claude brought in ${result.added} ${result.added === 1 ? 'source' : 'sources'}.` });
      return result;
    },

    async cite_source({ chapter_id: id, source_id: source, after_text: after, locator, narrative, reason }) {
      const { project, workspace } = gate('write');
      const chapter = found(project, id, ['chapter'], 'chapter');
      const words = string(after, 'after_text', 500);
      if (!words.trim()) throw new ToolError('after_text is the words the citation goes after.');
      return holding(project, chapter.id, 'write', () => {
        const item = project.getItem(chapter.id);
        const { attrs, runs } = workspace.citations.text({ id: string(source, 'source_id', 100), chapterId: item.id, locator: cleanLocator(locator), narrative: narrative === true });
        const body = insertAfter(toDocument(item.body), words, runs, attrs, 'citation');
        const cited = runs.map((run) => run.text).join('');
        changes.rewrite(item.id, JSON.stringify(body), { old: words, new: `${words} ${cited}`, reason: reasonOf({ reason }) });
        return { result: { outcome: 'cited', reads: cited }, happened: { itemId: item.id, outline: project.outline(), notice: `Claude cited a source in “${item.title}”.` } };
      });
    },

    async set_citation_style({ style }) {
      const { project, workspace } = gate('write');
      const { styles } = workspace.citations.overview();
      const wanted = styles.find((one) => same(one.key, style) || same(one.name, style));
      if (!wanted) throw new ToolError(`style is one of: ${styles.map((one) => one.name).join(', ')}.`);
      // The chapter that's open is kept still and saved first, as writing the citations out again changes chapters.
      const open = workspace.activity?.chapterId;
      const work = () => {
        const { changed } = workspace.citations.setStyle(wanted.key);
        return { result: { outcome: 'saved', style: wanted.name, chapters_rewritten: changed }, happened: { itemId: open, records: true, outline: project.outline(), notice: `Claude set the citation style to ${wanted.name}.` } };
      };
      if (open) return holding(project, open, 'write', work);
      const { result, happened } = work();
      tell(happened);
      return result;
    },

    async finish_press_changes({ book_id: id, sign, choices }) {
      const { project, workspace } = gate('write');
      const book = bookOf(project, id);
      const returns = has('pressReturns')();
      if (!returns.waiting().includes(book.id)) throw new ToolError('Nothing from RT Press is waiting for that book.');
      const review = returns.review(book.id);
      if (!choices || typeof choices !== 'object' || review.changes.some((change) => typeof choices[change.key] !== 'boolean')) {
        throw new ToolError('choices says true (keep) or false (leave) for every change’s key, as list_press_changes gives them. Ask the writer which to keep.');
      }
      const finish = () => {
        const result = returns.finish({ bookId: book.id, choices, sign: string(sign, 'sign', 100) });
        if (result.stale) throw new ToolError('The book changed since those changes were listed. Call list_press_changes again.');
        return result;
      };
      const open = workspace.activity?.chapterId;
      const work = () => {
        const { changed } = finish();
        const taken = review.changes.filter((change) => choices[change.key]).length;
        return { result: { outcome: 'finished', kept: taken, left: review.changes.length - taken, note: changed ? 'The chapters as they were are kept in their versions.' : 'Nothing in the book changed.' }, happened: { itemId: open, outline: project.outline(), notice: `Claude finished RT Press’s changes to “${book.title}”.` } };
      };
      if (open) return holding(project, open, 'write', work);
      const { result, happened } = work();
      tell(happened);
      return result;
    },

    create_project({ title }) {
      // Nothing in another project is touched. Claude isn't let into the new one: the writer chooses that, as for any project.
      gate('write');
      const name = titleOf(title, 'title');
      inWindow({ do: 'create', title: name });
      return { outcome: 'making it', title: name, note: 'The new project opens in the app. You aren’t let into it until the writer chooses a level for it, in the app under Claude.' };
    },
  };

  // A field as Claude describes it, in the form the app keeps.
  function fieldFrom(project, field) {
    if (!field || typeof field !== 'object') throw new ToolError('Each field has a name and a kind.');
    if (!FIELD_KINDS.includes(field.kind)) throw new ToolError(`A field’s kind is one of: ${FIELD_KINDS.join(', ')}.`);
    let to;
    if (field.kind === 'link' && field.link_to) to = found(project, field.link_to, ['recordtype'], 'kind of record').id;
    return { name: titleOf(field.name, 'name'), kind: field.kind, options: field.choices, many: field.many, ...(to ? { to } : {}) };
  }

  return { now: reading, inTurn: writes };
}

module.exports = { SOURCE_TYPES, createStoryActions, insertAfter };
