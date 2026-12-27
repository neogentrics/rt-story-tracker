'use strict';
// What Claude can ask for, and the one place it's decided what it gets. Every call is checked again from the start: that the connector
// is on, that a project without a password is open, that its level allows what's asked, and that what's named is there to be seen.
// Nothing here deletes. The rest of what the app does, for Claude, is in actions.js.
const { parsePage } = require('../../shared/picture-book');
const { parseDetails } = require('../../shared/details');
const { atLeast, levelLabel } = require('../../shared/claude');
const { findNode } = require('../../shared/outline');
const { cleanValues, formatNumber, parseRecord, parseType } = require('../../shared/records');
const { example, formatDate, parseDate, readCalendar } = require('../../shared/calendar');
const { matchesIn } = require('../../shared/find');
const { toDocument } = require('../../shared/text');
const { createActions } = require('./actions');
const { forClaude, live, notesOf, plan, recordParts } = require('./changes');
const { ToolError, documentFrom, documentText } = require('./text');
const { createViews } = require('./views');

const MAX_TEXT = 1_000_000;
const MAX_CHANGE = 200_000;
const MAX_NEW = 400_000;
const MAX_FOUND = 50;
const MAX_LISTED = 1000;
const SNIPPET = 60;

const SAY = {
  off: 'Connect Claude is turned off in RT Story Tracker.',
  closed: 'No project is open in RT Story Tracker. Ask the writer to open one.',
  password: 'The project that’s open has a password, so it’s never shared with Claude.',
  none: 'The writer hasn’t let Claude into the open project. They choose that in the project, under Claude.',
  busy: 'RT Story Tracker is in the middle of something with this project. Try again in a moment.',
  moved: 'The project was closed or changed while this waited, so nothing was done.',
};
const NEEDS = {
  suggest: 'In this project Claude may only read. To suggest changes, the writer has to choose Suggest.',
  write: 'Claude can’t change this project itself. Use a suggestion, or the writer has to choose Read and write.',
};
const CAN = {
  read: 'You can read and search. You can’t suggest or change anything.',
  suggest: 'You can read, and suggest changes with the suggest tools. The writer accepts or rejects them later. When they ask, you can also send a finished book to RT Press, export copies, back up and add comments. You can’t change the story yourself.',
  write: 'You can read, suggest, change words and record values, add, rename and move, keep the catalog, send a book to RT Press and export. You can never delete anything or see what’s in the Trash. A record under canon lock only gets suggestions.',
};

const string = (value, what, limit) => {
  if (typeof value !== 'string') throw new ToolError(`${what} has to be text.`);
  if (value.length > limit) throw new ToolError(`${what} is too long. Do it in smaller pieces.`);
  return value;
};
const reasonOf = (params) => (typeof params.reason === 'string' ? params.reason.trim().slice(0, 500) : '');
const titleOf = (value, what) => {
  const title = string(value, what, 500).replace(/\s+/g, ' ').trim();
  if (!title) throw new ToolError(`${what} is empty.`);
  return title;
};

const snippet = (text, { start, end }) => `${start > SNIPPET ? '…' : ''}${text.slice(Math.max(0, start - SNIPPET), end + SNIPPET)}${end + SNIPPET < text.length ? '…' : ''}`;

// `space()` is the workspace. `hold(itemId)` waits until the window isn't being typed in there, and gives back what lets it go again,
// told what happened. `tell(event)` lets the window know of something that didn't need holding.
function createTools({ space, access, changes, hold, tell, app, waitMs }) {
  function gate(wanted = 'read') {
    if (!access.on) throw new ToolError(SAY.off);
    const workspace = space();
    if (!workspace?.project) throw new ToolError(SAY.closed);
    // Asked first, because a project that now has a password loses any level it had.
    const level = access.level(workspace);
    if (workspace.locked) throw new ToolError(SAY.password);
    if (workspace.busy > 0) throw new ToolError(SAY.busy);
    if (level === 'off') throw new ToolError(SAY.none);
    if (!atLeast(level, wanted)) throw new ToolError(NEEDS[wanted]);
    return { workspace, project: workspace.project, level };
  }

  const need = (found, what) => {
    if (!found) throw new ToolError(`There’s no ${what} with that id in the open project. Ids come from get_project, list_records and search.`);
    return found;
  };
  const chapterOf = (project, id) => need(live(project, id, 'chapter'), 'chapter');
  const partsOf = (project, id) => need(recordParts(project, id), 'record');
  const kindOf = (project, id) => need(live(project, id, 'recordtype'), 'kind of record');

  const recordName = (project, id) => {
    const item = live(project, id, 'record');
    return item ? { id: item.id, name: item.title } : null;
  };

  const calendarOf = (project) => readCalendar(project.calendarItem()?.details ?? '');
  const seriesName = (project, id) => {
    const item = live(project, id);
    return item && (item.kind === 'series' || item.kind === 'book') ? item.title : null;
  };

  // A value as Claude reads it: records by name and id, series and books by name, and a story date in the calendar's words.
  function shownValue(project, field, value) {
    if (field.kind === 'link') return (value ?? []).map((id) => recordName(project, id)).filter(Boolean);
    if (field.kind === 'series') return (value ?? []).map((id) => seriesName(project, id)).filter(Boolean);
    if (field.kind === 'storydate') return value ? formatDate(calendarOf(project), value) : null;
    return value ?? null;
  }

  const fieldValue = (project, parts, field) => shownValue(project, field, parts.kept.values[field.id]);

  const describeField = (project, type, field) => ({
    name: field.name,
    kind: field.kind,
    ...(field.kind === 'choice' ? { choices: field.options, several: Boolean(field.many) } : {}),
    ...(field.kind === 'link' ? { links_to: live(project, field.to, 'recordtype')?.title ?? 'any record', several: Boolean(field.many) } : {}),
    ...(field.kind === 'series' ? { choices: seriesAndBooks(project).map((one) => one.title), several: true } : {}),
    ...(field.kind === 'storydate' ? { written_like: example(calendarOf(project)) || 'The writer hasn’t set up a calendar yet.' } : {}),
  });

  // Who points at a record, leaving out anything that would give away what's for the author alone: a link held in an author-only field,
  // or an @ in author-only notes.
  function linkedFrom(project, id) {
    const found = [];
    for (const { item, via } of project.linksTo(id)) {
      if (item.kind === 'chapter') found.push({ id: item.id, type: 'chapter', title: item.title });
      if (item.kind !== 'record') continue;
      const type = parseType(project.getItem(item.parentId)?.details ?? '');
      const field = type.fields.find((one) => one.id === via);
      if (via === '@' ? !type.versioning : field && forClaude(type, field)) found.push({ id: item.id, type: 'record', title: item.title, ...(field ? { field: field.name } : {}) });
    }
    return found;
  }

  function outlineFor(node) {
    return { id: node.id, type: node.kind, title: node.title, words: node.words, ...(node.kind === 'chapter' ? {} : { inside: node.children.map(outlineFor) }) };
  }

  function seriesAndBooks(project) {
    const found = [];
    const walk = (node) => {
      if (node.kind === 'series' || node.kind === 'book') found.push(node);
      if (node.kind === 'series' || node.kind === 'project') node.children.forEach(walk);
    };
    walk(project.outline());
    return found;
  }

  function chaptersIn(project) {
    const found = [];
    const walk = (node, book) => {
      if (node.kind === 'chapter') found.push({ id: node.id, title: node.title, book });
      else node.children.forEach((child) => walk(child, node.kind === 'book' ? node.title : book));
    };
    walk(project.outline(), '');
    return found;
  }

  // Reading

  const reading = {
    get_project() {
      const { project, level } = gate();
      return {
        project: project.title(),
        access: levelLabel(level),
        what_you_can_do: CAN[level],
        books: project.outline().children.map(outlineFor),
        record_kinds: project.recordTypes().map((item) => ({ id: item.id, name: item.title, records: project.recordCount(item.id) })),
      };
    },

    read_chapter({ chapter_id: id }) {
      const { project } = gate();
      const chapter = chapterOf(project, id);
      const text = documentText(toDocument(chapter.body));
      const book = project.ancestor(chapter.id, 'book');
      // A picture book's page also says how it is laid out.
      const page = book && parseDetails(project.getItem(book.id).details).form === 'picture' ? parsePage(chapter.details) : null;
      return { id: chapter.id, title: chapter.title, book: book?.title ?? '', words: chapter.words, text: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT, ...(page ? { page: { ...page, picture: Boolean(page.picture) } } : {}) };
    },

    search({ query }) {
      const { project } = gate();
      const wanted = string(query, 'query', 200).trim();
      if (!wanted) throw new ToolError('Give some words to search for.');
      const chapters = [];
      for (const chapter of chaptersIn(project)) {
        const text = documentText(toDocument(project.getItem(chapter.id).body));
        const found = matchesIn(text, wanted, {});
        const inTitle = matchesIn(chapter.title, wanted, {}).length > 0;
        if (found.length || inTitle) chapters.push({ ...chapter, matches: found.length, ...(found.length ? { first: snippet(text, found[0]) } : {}) });
      }
      const records = [];
      for (const typeItem of project.recordTypes()) {
        for (const row of project.recordRows(typeItem.id)) {
          const parts = recordParts(project, row.id);
          if (!parts) continue;
          const places = [['name', row.title], ['notes', documentText(toDocument(notesOf(parts)))]];
          for (const field of parts.type.fields.filter((one) => forClaude(parts.type, one))) {
            const value = fieldValue(project, parts, field);
            const words = field.kind === 'link' ? value.map((one) => one.name).join(', ') : [value ?? ''].flat().join(', ');
            places.push([field.name, words]);
          }
          const hits = places.map(([where, text]) => ({ where, text, found: matchesIn(text, wanted, {}) })).filter((one) => one.found.length);
          if (hits.length) records.push({ id: row.id, name: row.title, kind: typeItem.title, found_in: hits.map((one) => ({ where: one.where, first: snippet(one.text, one.found[0]) })) });
        }
      }
      return { chapters: chapters.slice(0, MAX_FOUND), records: records.slice(0, MAX_FOUND), more: chapters.length > MAX_FOUND || records.length > MAX_FOUND };
    },

    list_records({ kind_id: kindId }) {
      const { project } = gate();
      const kinds = kindId ? [kindOf(project, kindId)] : project.recordTypes();
      let left = MAX_LISTED;
      return {
        kinds: kinds.map((item) => {
          const type = parseType(item.details);
          const rows = project.recordRows(item.id);
          const shown = rows.slice(0, left);
          left -= shown.length;
          return {
            id: item.id,
            name: item.title,
            fields: type.fields.filter((field) => forClaude(type, field)).map((field) => describeField(project, type, field)),
            ...(type.numbering?.ranges.length ? { number_ranges: type.numbering.ranges.map(({ name, from, to }) => ({ name, from, to })) } : {}),
            records: shown.map((row) => {
              const kept = parseRecord(row.details);
              const number = formatNumber(type.numbering, kept.number);
              return { id: row.id, name: row.title, ...(number ? { number } : {}), ...(kept.locked ? { canon_lock: true } : {}) };
            }),
            ...(rows.length > shown.length ? { not_listed: rows.length - shown.length } : {}),
          };
        }),
      };
    },

    get_record({ record_id: id }) {
      const { project, workspace } = gate();
      const parts = partsOf(project, id);
      const { item, type, typeItem, kept } = parts;
      const number = formatNumber(type.numbering, kept.number);
      return {
        id: item.id,
        name: item.title,
        kind: typeItem.title,
        ...(number ? { number } : {}),
        canon_lock: kept.locked,
        fields: type.fields.filter((field) => forClaude(type, field)).map((field) => ({ ...describeField(project, type, field), value: fieldValue(project, parts, field) })),
        notes: documentText(toDocument(notesOf(parts))),
        linked_from: linkedFrom(project, item.id),
        ...(type.versioning
          ? {
              frozen_revisions: workspace.records.versionList(item.id).map((version) => ({ revision: version.number, covers: version.bookTitle, frozen_at: version.frozenAt })),
              author_only: 'This kind of record has notes, and may have fields, that are for the writer alone. They’re never shown to you.',
            }
          : {}),
      };
    },

    get_revision({ record_id: id, revision }) {
      const { project, workspace } = gate();
      const parts = partsOf(project, id);
      const found = workspace.records.versionList(parts.item.id).find((version) => version.number === Number(revision));
      if (!found) throw new ToolError('That record has no frozen revision with that number.');
      const version = workspace.records.getVersion(found.id);
      // Only what was for print when it was frozen, and isn't for the author alone now.
      const shape = { ...parts.type, versioning: true };
      const shown = version.fields.filter((field) => forClaude(shape, field) && !parts.type.fields.some((now) => now.id === field.id && !forClaude(parts.type, now)));
      return {
        id: parts.item.id,
        revision: version.number,
        covers: version.bookTitle,
        frozen_at: version.frozenAt,
        name: version.title,
        fields: shown.map((field) => ({ name: field.name, kind: field.kind, value: shownValue(project, field, version.values[field.id]) })),
        notes: documentText(toDocument(version.printNotes)),
        changes: version.changes?.print ?? [],
        frozen: 'A frozen revision can never be changed.',
      };
    },
  };

  // Proposing changes

  function chapterProposal(project, params) {
    const chapter = chapterOf(project, params.chapter_id);
    const proposal = {
      kind: 'chapter',
      itemId: chapter.id,
      old: string(params.old_text, 'old_text', MAX_CHANGE),
      new: string(params.new_text, 'new_text', MAX_CHANGE),
      reason: reasonOf(params),
    };
    plan(project, proposal);
    return proposal;
  }

  // A new value for a field, checked as the record page's own values are, and more: a choice has to be one of the choices, and a link a
  // record that can be seen.
  function checkValue(workspace, parts, field, given) {
    const { project } = workspace;
    const before = parts.kept.values[field.id] ?? null;
    let value = given;
    const empty = value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);
    if (!empty && field.kind === 'choice') {
      value = [value].flat().map((one) => {
        const choice = field.options.find((option) => option.toLowerCase() === String(one).trim().toLowerCase());
        if (!choice) throw new ToolError(`${field.name} is one of: ${field.options.join(', ')}.`);
        return choice;
      });
      if (!field.many) {
        if (value.length > 1) throw new ToolError(`${field.name} takes one choice.`);
        [value] = value;
      }
    }
    if (!empty && field.kind === 'storydate') {
      const calendar = calendarOf(project);
      if (!calendar) throw new ToolError('This project has no calendar yet. The writer sets one up on the Timeline.');
      const read = parseDate(calendar, string(value, field.name, 120));
      if (read.problem === 'era') throw new ToolError(`${field.name}: say which era. A date looks like “${example(calendar)}”.`);
      if (!read.date || read.until) throw new ToolError(`${field.name} takes one date, written like “${example(calendar)}”.`);
      value = read.date;
    }
    if (!empty && field.kind === 'series') {
      const known = seriesAndBooks(project);
      value = [value].flat().map((one) => {
        const found = known.find((node) => node.title.toLowerCase() === String(one).trim().toLowerCase());
        if (!found) throw new ToolError(`${field.name} is one or more of the project’s series and books: ${known.map((node) => node.title).join(', ')}.`);
        return found.id;
      });
    }
    if (!empty && field.kind === 'link') {
      value = [value].flat();
      for (const id of value) if (!live(project, id, 'record')) throw new ToolError(`${field.name} links to records. Give their ids.`);
    }
    // Links to records that are in the Trash can't be seen, so they aren't lost by being left out.
    if (field.kind === 'link') {
      const unseen = (before ?? []).filter((id) => project.getItem(id)?.kind === 'record' && !live(project, id, 'record'));
      if (unseen.length) value = [...(empty ? [] : value), ...unseen];
    }
    const clean = cleanValues({ fields: [field] }, { [field.id]: value }, calendarOf(project))[field.id] ?? null;
    if (clean !== null) workspace.records.checkLinks({ fields: [field], roles: parts.type.roles }, { [field.id]: structuredClone(clean) }, parts.item.id);
    if (JSON.stringify(clean) === JSON.stringify(before)) throw new ToolError('That’s already what it says.');
    return { before, after: clean };
  }

  const fieldNamed = (parts, name) => parts.type.fields.find((field) => forClaude(parts.type, field) && (field.id === name || field.name.toLowerCase() === name.toLowerCase()));

  function recordProposal(workspace, params) {
    const { project } = workspace;
    const parts = partsOf(project, params.record_id);
    const wanted = titleOf(params.field, 'field');
    const base = { kind: 'record', itemId: parts.item.id, reason: reasonOf(params) };
    const field = fieldNamed(parts, wanted);
    if (field) return { ...base, target: 'field', fieldId: field.id, ...checkValue(workspace, parts, field, params.value) };
    if (wanted.toLowerCase() === 'name') {
      const after = titleOf(params.value, 'The new name');
      if (after === parts.item.title) throw new ToolError('That’s already its name.');
      return { ...base, target: 'name', before: parts.item.title, after };
    }
    if (wanted.toLowerCase() === 'notes') {
      const proposal = { ...base, target: 'notes', old: string(params.old_text, 'old_text', MAX_CHANGE), new: string(params.new_text, 'new_text', MAX_CHANGE) };
      plan(project, proposal);
      return proposal;
    }
    throw new ToolError(`This record has no field called “${wanted}”. get_record lists the fields; “name” and “notes” work too.`);
  }

  function suggested(project, proposal, extra = {}) {
    const id = changes.suggest(proposal);
    const title = project.getItem(proposal.itemId).title;
    tell({ notice: `Claude suggested a change to “${title}”.` });
    return { outcome: 'waiting', suggestion: id, note: 'It’s in the writer’s list of suggestions. They’ll accept or reject it when they like, so carry on.', ...extra };
  }

  // Waits for the writer to stop typing there, then checks everything again, because anything can have happened meanwhile.
  async function holding(project, itemId, wanted, work) {
    const release = await hold(itemId);
    let event = {};
    try {
      const again = gate(wanted);
      if (again.project !== project) throw new ToolError(SAY.moved);
      const { result, happened } = work(again);
      event = happened;
      return result;
    } finally {
      release(event);
    }
  }

  function changed(project, itemId, title) {
    return { itemId, outline: project.outline(), notice: `Claude changed “${title}”.` };
  }

  const writing = {
    suggest_chapter_edit(params) {
      const { project } = gate('suggest');
      return suggested(project, chapterProposal(project, params));
    },

    suggest_record_edit(params) {
      const { project, workspace } = gate('suggest');
      return suggested(project, recordProposal(workspace, params));
    },

    async edit_chapter(params) {
      const { project } = gate('write');
      const proposal = chapterProposal(project, params);
      return holding(project, proposal.itemId, 'write', () => {
        changes.make(proposal, { via: 'claude' });
        return { result: { outcome: 'changed', note: 'The writer can put it back.' }, happened: changed(project, proposal.itemId, project.getItem(proposal.itemId).title) };
      });
    },

    async edit_record(params) {
      const { project, workspace } = gate('write');
      const proposal = recordProposal(workspace, params);
      return holding(project, proposal.itemId, 'write', () => {
        if (partsOf(project, proposal.itemId).kept.locked) {
          return { result: suggested(project, proposal, { why: 'This record is under canon lock, so it only gets suggestions.' }), happened: {} };
        }
        changes.make(proposal, { via: 'claude' });
        return { result: { outcome: 'changed', note: 'The writer can put it back.' }, happened: changed(project, proposal.itemId, project.getItem(proposal.itemId).title) };
      });
    },

    add_chapter(params) {
      const { project } = gate('write');
      const holder = live(project, params.book_id);
      if (!holder || !['book', 'part'].includes(holder.kind) || !findNode(project.outline(), holder.id)) throw new ToolError('Give the id of a book, or of a part in one. get_project lists them.');
      const title = titleOf(params.title, 'title');
      const document = documentFrom(string(params.text ?? '', 'text', MAX_NEW));
      const id = project.db.transaction(() => {
        const item = project.addItem({ kind: 'chapter', parentId: holder.id, title });
        project.putItem({ id: item.id, body: JSON.stringify(document) });
        changes.added('added-chapter', item.id, reasonOf(params));
        return item.id;
      })();
      tell({ outline: project.outline(), notice: `Claude added the chapter “${title}”.` });
      return { outcome: 'added', id };
    },

    add_record(params) {
      const { project, workspace } = gate('write');
      const typeItem = kindOf(project, params.kind_id);
      const type = parseType(typeItem.details);
      const title = titleOf(params.name, 'name');
      const given = params.fields ?? {};
      if (typeof given !== 'object' || Array.isArray(given)) throw new ToolError('fields is a list of field names with their values.');
      const values = {};
      for (const [name, value] of Object.entries(given)) {
        const field = fieldNamed({ type }, name);
        if (!field) throw new ToolError(`“${typeItem.title}” has no field called “${name}”.`);
        const checked = checkValue(workspace, { item: { id: null }, type, kept: { values: {} } }, field, value);
        if (checked.after !== null) values[field.id] = checked.after;
      }
      const notes = string(params.notes ?? '', 'notes', MAX_NEW).trim();
      let number;
      if (params.number_range !== undefined) {
        const range = type.numbering?.ranges.find((one) => one.name.toLowerCase() === String(params.number_range).trim().toLowerCase());
        if (!range) throw new ToolError(`“${typeItem.title}” has no number range called “${params.number_range}”.`);
        number = workspace.records.nextNumber({ typeId: typeItem.id, rangeId: range.id }).number;
        if (number === null) throw new ToolError(`Every number in “${range.name}” is taken.`);
      }
      const id = project.db.transaction(() => {
        const made = workspace.records.create({ typeId: typeItem.id, title, values, number });
        if (notes) workspace.records.save({ id: made.id, [type.versioning ? 'printNotes' : 'notes']: JSON.stringify(documentFrom(notes)) });
        changes.added('added-record', made.id, reasonOf(params));
        return made.id;
      })();
      tell({ itemId: id, records: true, notice: `Claude added the record “${title}”.` });
      return { outcome: 'added', id };
    },
  };

  const views = createViews({ gate, tell, titleOf, kindOf, partsOf, live, forClaude, seriesAndBooks, calendarOf, most: MAX_LISTED });
  const actions = createActions({ gate, access, space, changes, holding, tell, app, string, titleOf, reasonOf, waitMs });
  const atOnce = { ...reading, ...views.reading, ...actions.now };
  const tools = { ...atOnce, ...writing, ...views.writing, ...actions.inTurn };
  // One change at a time, so two can't both be waiting on the same page.
  let line = Promise.resolve();

  return async (method, params) => {
    if (!Object.hasOwn(tools, method)) throw new ToolError('Unknown tool.');
    const given = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    try {
      if (Object.hasOwn(atOnce, method)) return await tools[method](given);
      const turn = line.then(() => tools[method](given));
      line = turn.catch(() => {});
      return await turn;
    } catch (error) {
      // The app's own messages are in plain words. Anything else is a fault, and its message isn't Claude's business.
      if (error instanceof ToolError || error.constructor === Error) throw new ToolError(error.message);
      throw new ToolError('RT Story Tracker couldn’t do that.');
    }
  };
}

module.exports = { SAY, createTools };
