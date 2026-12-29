'use strict';
// Record types and records, as the window asks for them. Everything from the window is checked here.
const {
  applyView,
  cleanNumberOf,
  cleanType,
  cleanValues,
  formatNumber,
  LIMITS,
  matches,
  nextFreeNumber,
  audienceOf,
  parseRecord,
  parseType,
  showValue,
  withInside,
  writeRecord,
} = require('../shared/records');
const { cleanCalendar, compareKeys, formatDate, isDate, isDateShape, readCalendar, sortKey } = require('../shared/calendar');
const { clashesFor, findClashes } = require('../shared/timeline');
const { printable } = require('./export/printable');
const { STORY_KINDS, TEMPLATES, TIMELINE_KINDS } = require('../shared/templates');
const { documentFromText, parseDocument } = require('../shared/text');
const { cleanPronunciations } = require('../shared/reading');

const MAX_NAME = 500;
const MAX_NOTES = 8 * 1024 * 1024;
const MAX_FOUND = 30;
const LOCKED_WORDS = 'Canon lock';
const MAX_MEANT = 100;
const LIMIT_CORRECTIONS = 200;

const parseVersion = (item) => {
  try {
    return { ...JSON.parse(item.details), id: item.id, body: item.body };
  } catch {
    return { id: item.id, body: item.body, values: {}, fields: [], changes: { print: [], author: [] }, corrections: [] };
  }
};

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const quote = (text) => (text ? `“${text}”` : 'empty');

// Saved notes without the settings that are empty. An editor writes a setting it knows even when there's nothing in it, so the same
// notes can be saved with or without one, and that's no change.
const withoutEmpty = (body) => {
  const document = parseDocument(body ?? '');
  if (!document) return body ?? '';
  return JSON.stringify(document, (key, value) => {
    if (key !== 'attrs' || !value) return value;
    const set = Object.entries(value).filter(([, setting]) => setting !== null);
    return set.length ? Object.fromEntries(set) : undefined;
  });
};
const sameNotes = (a, b) => withoutEmpty(a) === withoutEmpty(b);

// What changed between the last frozen version and the record now. Two lists, because what changed in an author-only field is
// itself author-only: the printed list names print fields and nothing else.
function changesBetween(type, last, now, names, calendar) {
  const out = { print: [], author: [] };
  if (!last) return out;
  if (last.title !== now.title) out.print.push(`Name changed from ${quote(last.title)} to ${quote(now.title)}`);
  if (last.recordNumber !== now.number) out.print.push('Number changed');
  for (const field of type.fields) {
    const before = last.values?.[field.id];
    const after = now.values?.[field.id];
    if (same(before, after)) continue;
    const text = `${field.name}: ${quote(showValue(field, before, names, calendar))} → ${quote(showValue(field, after, names, calendar))}`;
    out[audienceOf(type, field) === 'print' ? 'print' : 'author'].push(field.kind === 'longtext' ? `${field.name} changed` : text);
  }
  if (!sameNotes(last.printNotes, now.printNotes)) out.print.push('Notes changed');
  if (!sameNotes(last.body, now.authorNotes)) out.author.push('Author notes changed');
  return out;
}

function needId(id) {
  if (typeof id !== 'string' || !id) throw new Error('That record is missing.');
  return id;
}

function cleanName(title, fallback) {
  if (title === undefined) return fallback;
  if (typeof title !== 'string') throw new Error('A name has to be text.');
  return title.trim().slice(0, MAX_NAME) || fallback;
}

class Records {
  constructor(workspace) {
    this.workspace = workspace;
  }

  get project() {
    return this.workspace.open();
  }

  typeItem(id) {
    const item = this.project.getItem(needId(id));
    if (item?.kind !== 'recordtype') throw new Error("That isn't a record type.");
    return item;
  }

  recordItem(id) {
    const item = this.project.getItem(needId(id));
    if (item?.kind !== 'record') throw new Error("That isn't a record.");
    return item;
  }

  typeView(item) {
    const type = parseType(item.details);
    return { id: item.id, title: item.title, ...type, count: this.project.recordCount(item.id), frozen: this.project.versionCount(item.id) };
  }

  // The calendar story dates are on, or null.
  calendar() {
    return readCalendar(this.project.calendarItem()?.details ?? '');
  }

  // How many dates use each era and each month, wherever they are: records, ones in the Trash and frozen versions. And the
  // highest year and day used, which a calendar can't be made too small for.
  calendarUse() {
    const eras = new Map();
    const months = new Map();
    let dates = 0;
    for (const kind of ['record', 'recordversion']) {
      for (const item of this.project.itemsOfKind(kind)) {
        let values;
        try {
          values = JSON.parse(item.details).values ?? {};
        } catch {
          continue;
        }
        for (const value of Object.values(values)) {
          if (!isDateShape(value)) continue;
          dates += 1;
          const era = eras.get(value.era) ?? { count: 0, last: -Infinity };
          eras.set(value.era, { count: era.count + 1, last: Math.max(era.last, value.year) });
          if (!value.month) continue;
          const month = months.get(value.month) ?? { count: 0, day: 0 };
          months.set(value.month, { count: month.count + 1, day: Math.max(month.day, value.day ?? 0) });
        }
      }
    }
    return { eras, months, dates };
  }

  // Dates keep their era and month by ID, so renaming and reordering are free. What would leave a date meaning nothing is
  // refused, and says how many dates are in the way.
  saveCalendar(input) {
    const clean = cleanCalendar(input);
    const project = this.project;
    return project.db.transaction(() => {
      const item = project.calendarItem();
      const before = this.calendar();
      if (before) {
        const use = this.calendarUse();
        const next = readCalendar(clean);
        const count = (number) => `${number} ${number === 1 ? 'date uses' : 'dates use'}`;
        if (before.preset !== next.preset && use.dates) throw new Error(`${count(use.dates)} this calendar, so it can’t be swapped for the other kind.`);
        for (const era of before.eras) {
          const used = use.eras.get(era.id);
          if (!used) continue;
          const kept = next.eras.find((other) => other.id === era.id);
          if (!kept) throw new Error(`${count(used.count)} the era “${era.name || 'with no name'}”, so it can’t be taken away.`);
          if (kept.last !== null && kept.last !== undefined && used.last > kept.last) throw new Error(`There’s a date in year ${used.last} of “${kept.name || 'the era'}”, so that can’t end at ${kept.last}.`);
        }
        for (const month of before.months) {
          const used = use.months.get(month.id);
          if (!used) continue;
          const kept = next.months.find((other) => other.id === month.id);
          if (!kept) throw new Error(`${count(used.count)} the month “${month.name}”, so it can’t be taken away.`);
          if (next.preset === 'own' && used.day > kept.days) throw new Error(`There’s a date on day ${used.day} of “${kept.name}”, so it can’t be only ${kept.days} days long.`);
        }
      }
      const id = item?.id ?? project.addItem({ kind: 'calendar', parentId: project.id, title: 'Calendar' }).id;
      project.putItem({ id, details: JSON.stringify(clean) });
      return this.calendar();
    })();
  }

  // The series and books a record can be tied to, in outline order. A book in a series says which.
  seriesList() {
    const found = [];
    const walk = (node, series) => {
      if (node.kind === 'series') {
        found.push({ id: node.id, title: node.title, kind: 'series', seriesId: null });
        node.children.forEach((child) => walk(child, node.id));
      } else if (node.kind === 'book') found.push({ id: node.id, title: node.title, kind: 'book', seriesId: series });
    };
    for (const node of this.project.outline()?.children ?? []) walk(node, null);
    return found;
  }

  // Link values only keep records that still exist. A record in the Trash is kept, because it may come back.
  recordView(item, type) {
    const { number, values, locked } = parseRecord(item.details);
    const shown = {};
    for (const field of type.fields) {
      let value = values[field.id];
      if (field.kind === 'link' && Array.isArray(value)) value = value.filter((id) => this.project.getItem(id)?.kind === 'record');
      if (field.kind === 'series' && Array.isArray(value)) value = value.filter((id) => ['series', 'book'].includes(this.project.getItem(id)?.kind));
      if (value !== undefined && !(Array.isArray(value) && value.length === 0)) shown[field.id] = value;
    }
    return {
      id: item.id,
      typeId: item.parentId,
      title: item.title,
      number,
      label: formatNumber(type.numbering, number),
      values: shown,
      locked,
      unconfirmed: parseRecord(item.details).found !== null,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  }

  // Name and type for each record that others link to, so a link can show who it is and say if it's in the Trash.
  targetsOf(type, records) {
    const targets = {};
    for (const field of type.fields.filter((item) => item.kind === 'series')) {
      for (const record of records) {
        for (const id of record.values[field.id] ?? []) {
          const item = !targets[id] && this.project.getItem(id);
          if (item) targets[id] = { title: item.title, trashed: this.project.isHidden(id) };
        }
      }
    }
    const linkFields = type.fields.filter((field) => field.kind === 'link');
    for (const record of records) {
      for (const field of linkFields) {
        for (const id of record.values[field.id] ?? []) {
          if (targets[id]) continue;
          const item = this.project.getItem(id);
          const parent = item && this.project.getItem(item.parentId);
          if (!item || !parent) continue;
          targets[id] = { title: item.title, typeId: parent.id, typeTitle: parent.title, trashed: this.project.isHidden(id) };
        }
      }
    }
    return targets;
  }

  overview() {
    return { types: this.project.recordTypes().map((item) => this.typeView(item)) };
  }

  list(typeId) {
    const item = this.typeItem(typeId);
    const type = parseType(item.details);
    const records = this.project.recordRows(item.id).map((row) => this.recordView(row, type));
    return { type: this.typeView(item), records, targets: this.targetsOf(type, records), calendar: this.calendar() };
  }

  get(id) {
    const item = this.recordItem(id);
    const typeItem = this.project.getItem(item.parentId);
    const type = parseType(typeItem.details);
    const record = this.recordView(item, type);
    const kept = parseRecord(item.details);
    const versions = this.versionList(item.id);
    return {
      type: this.typeView(typeItem),
      record,
      notes: item.body,
      printNotes: kept.printNotes,
      corrections: kept.corrections,
      versions,
      revision: (versions.at(-1)?.number ?? 0) + 1,
      targets: this.targetsOf(type, [record]),
      backlinks: this.backlinks(id),
      calendar: this.calendar(),
      series: type.fields.some((field) => field.kind === 'series') ? this.seriesList() : [],
      place: type.roles.inside ? this.placeInfo(item, type) : null,
      // Only a kind that plays a part on the timeline can be in a clash, or one that events link to.
      clashes: this.typesWith('when').length ? this.clashesOf(item.id) : [],
    };
  }

  // Who points at this record: other records through a link field, and chapters or notes through an @.
  backlinks(id) {
    return this.project.linksTo(needId(id)).map(({ item, via }) => {
      if (item.kind === 'record') {
        const typeItem = this.project.getItem(item.parentId);
        const field = parseType(typeItem.details).fields.find((candidate) => candidate.id === via);
        return {
          kind: 'record',
          id: item.id,
          title: item.title,
          context: typeItem.title,
          via: field?.name ?? null,
          typeId: typeItem.id,
        };
      }
      const book = this.project.ancestor(item.id, 'book');
      return { kind: 'chapter', id: item.id, title: item.title, context: book?.title ?? '', via: null, bookId: book?.id ?? null };
    });
  }

  // Checks that every link points at a record that exists, and at the right type if the field names one.
  checkLinks(type, values, ownId) {
    for (const field of type.fields) {
      if (field.kind === 'series' && values[field.id]) {
        const there = values[field.id].filter((id) => ['series', 'book'].includes(this.project.getItem(id)?.kind));
        if (there.length) values[field.id] = there;
        else delete values[field.id];
      }
      if (field.kind !== 'link' || !values[field.id]) continue;
      const kept = [];
      for (const id of values[field.id]) {
        if (id === ownId) throw new Error("A record can't link to itself.");
        const target = this.project.getItem(id);
        if (target?.kind !== 'record') continue;
        if (field.to && target.parentId !== field.to) throw new Error(`${field.name} links to a different kind of record.`);
        if (ownId && type.roles?.inside === field.id) this.checkNotInside(id, ownId, field);
        kept.push(id);
      }
      if (kept.length) values[field.id] = kept;
      else delete values[field.id];
    }
  }

  // A place can't end up inside itself, however far round. Places in the Trash count, so putting one back can't make a loop.
  checkNotInside(targetId, ownId, field) {
    const seen = new Set();
    for (let at = targetId; at && !seen.has(at); at = parseRecord(this.project.getItem(at)?.details ?? '').values[field.id]?.[0]) {
      if (at === ownId) {
        const name = (id) => this.project.getItem(id)?.title ?? '';
        throw new Error(`“${name(targetId)}” is already inside “${name(ownId)}”, so “${name(ownId)}” can’t go inside it.`);
      }
      seen.add(at);
    }
  }

  // Where a place is, and what's in it. The path stops below a place that's in the Trash, which is where the tree stops too.
  placeInfo(item, type) {
    const field = type.roles.inside;
    const insideOf = (row) => parseRecord(row.details).values[field]?.[0];
    const path = [];
    const seen = new Set([item.id]);
    for (let at = insideOf(item); at && !seen.has(at); ) {
      const above = this.project.getItem(at);
      if (above?.kind !== 'record' || this.project.isHidden(at)) break;
      path.unshift({ id: above.id, title: above.title });
      seen.add(at);
      at = insideOf(above);
    }
    const rows = this.project.recordRows(item.parentId);
    const above = new Map(rows.map((row) => [row.id, insideOf(row)]));
    const children = rows
      .filter((row) => above.get(row.id) === item.id)
      .map((row) => ({ id: row.id, title: row.title }))
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
    const within = withInside(item.id, above.keys(), (id) => above.get(id));
    return { field, path, children, events: this.eventsAt(within) };
  }

  // The events that happen at any of these places, in story order. Those with no date come last.
  eventsAt(placeIds) {
    const calendar = this.calendar();
    const found = [];
    for (const typeItem of this.typesWith('when')) {
      const { roles } = parseType(typeItem.details);
      if (!roles.where) continue;
      for (const row of this.project.recordRows(typeItem.id)) {
        const { values } = parseRecord(row.details);
        const here = (values[roles.where] ?? []).find((id) => placeIds.has(id));
        if (!here) continue;
        const date = values[roles.when];
        found.push({
          id: row.id,
          title: row.title,
          when: date ? formatDate(calendar, date) : '',
          key: isDate(calendar, date) ? sortKey(calendar, date) : null,
          where: this.project.getItem(here)?.title ?? '',
          whereId: here,
        });
      }
    }
    found.sort((a, b) => (!a.key !== !b.key ? (a.key ? -1 : 1) : (a.key && compareKeys(a.key, b.key)) || a.title.localeCompare(b.title)));
    return found.map(({ key, ...event }) => event);
  }

  // Puts a place inside another, or at the top level when `inside` is null.
  movePlace({ id, inside, confirmLocked }) {
    const item = this.recordItem(id);
    const type = parseType(this.project.getItem(item.parentId).details);
    if (!type.roles.inside) throw new Error('This kind of record isn’t places.');
    const values = { ...parseRecord(item.details).values };
    if (inside) values[type.roles.inside] = [needId(inside)];
    else delete values[type.roles.inside];
    return this.save({ id: item.id, values, confirmLocked });
  }

  // Everything the timeline is drawn from: the events, and the places and people the checks need. Links to records that are
  // in the Trash are left out, as they are everywhere on the timeline.
  timeline() {
    const calendar = this.calendar();
    const kinds = [];
    const events = [];
    const places = [];
    const people = [];
    const names = {};
    for (const typeItem of this.project.recordTypes()) {
      const type = parseType(typeItem.details);
      const roles = type.purpose === 'lore' ? { ...type.roles, inside: undefined } : type.roles;
      if (!roles.when && !roles.inside && !roles.born && !roles.died) continue;
      if (roles.when) kinds.push({ id: typeItem.id, title: typeItem.title, roles });
      for (const row of this.project.recordRows(typeItem.id)) {
        const record = parseRecord(row.details);
        const value = (role) => record.values[roles[role]];
        const list = (role) => value(role) ?? [];
        const base = { id: row.id, title: row.title || 'Untitled', typeId: typeItem.id, unconfirmed: record.found !== null };
        if (roles.when) {
          events.push({ ...base, when: value('when'), until: value('until'), after: list('after'), where: list('where'), who: list('who'), series: list('series'), locked: record.locked, meant: record.meant });
        }
        if (roles.inside) places.push({ ...base, inside: value('inside')?.[0] ?? null, founded: value('founded'), destroyed: value('destroyed') });
        if (roles.born || roles.died) people.push({ ...base, born: value('born'), died: value('died') });
      }
    }
    // The names of what events link to. A link to something in the Trash is taken off the event for the timeline.
    const alive = (id) => {
      if (id in names) return true;
      const item = this.project.getItem(id);
      if (item?.kind !== 'record' || this.project.isHidden(id)) return false;
      names[id] = item.title || 'Untitled';
      return true;
    };
    for (const event of events) for (const role of ['after', 'where', 'who']) event[role] = event[role].filter(alive);
    return { calendar, kinds, events, places, people, names, series: this.seriesList(), hasPlaces: this.typesWith('inside').length > 0 };
  }

  // The clashes that involve one record, for its page.
  clashesOf(id) {
    const { open, meant } = clashesFor(this.timeline());
    const involves = (clash) => clash.events.includes(id) || clash.about.includes(id);
    return [...open.filter(involves), ...meant.filter(involves).map((clash) => ({ ...clash, meant: true }))];
  }

  // "This is meant" hides one clash. It's kept on the first of its events, and said again, takes the hiding off.
  meanClash({ key, meant, confirmLocked }) {
    return this.project.db.transaction(() => {
      const data = this.timeline();
      const clash = findClashes(data).find((one) => one.key === key);
      if (!clash) throw new Error('That clash isn’t there any more.');
      const holders = meant ? [clash.events[0]] : clash.events;
      for (const id of holders) {
        const item = this.recordItem(id);
        const before = parseRecord(item.details);
        const next = meant ? [...new Set([...before.meant, key])].slice(-MAX_MEANT) : before.meant.filter((one) => one !== key);
        if (next.length === before.meant.length && meant === before.meant.includes(key)) continue;
        if (before.locked && !confirmLocked) throw new Error(`${LOCKED_WORDS}: “${item.title}” is settled. Say yes to change it.`);
        this.project.putItem({ id: item.id, details: writeRecord({ ...before, meant: next }) });
      }
      return { meant: Boolean(meant) };
    })();
  }

  // Numbers stay taken while a record waits in the Trash, so putting it back can't clash.
  usedNumbers(typeId, exceptId = null) {
    const used = new Map();
    for (const row of this.project.recordRows(typeId, { all: true })) {
      if (row.id === exceptId) continue;
      const { number } = parseRecord(row.details);
      if (number !== null) used.set(number, row);
    }
    return used;
  }

  checkNumber(typeItem, type, number, exceptId = null) {
    if (number === null) return;
    const taken = this.usedNumbers(typeItem.id, exceptId).get(number);
    if (taken) throw new Error(`${formatNumber(type.numbering, number)} is already used by “${taken.title}”.`);
  }

  nextNumber({ typeId, rangeId }) {
    const item = this.typeItem(typeId);
    const type = parseType(item.details);
    const used = new Set(this.usedNumbers(item.id).keys());
    const number = nextFreeNumber(type.numbering, used, typeof rangeId === 'string' ? rangeId : null);
    return { number, label: number === null ? '' : formatNumber(type.numbering, number) };
  }

  checkNotes(notes) {
    if (typeof notes !== 'string' || notes.length > MAX_NOTES) throw new Error("Those notes can't be saved.");
    if (notes && !parseDocument(notes)) throw new Error("Those notes can't be saved.");
    return notes;
  }

  // Only a research source has pictures and files of its own.
  holdsFiles(id) {
    const item = this.project.getItem(String(id));
    return item?.kind === 'record' && parseType(this.project.getItem(item.parentId).details).purpose === 'research';
  }

  create({ typeId, title, number, values, notes }) {
    const typeItem = this.typeItem(typeId);
    const type = parseType(typeItem.details);
    const project = this.project;
    return project.db.transaction(() => {
      const clean = cleanValues(type, values, this.calendar());
      this.checkLinks(type, clean, null);
      let wanted = cleanNumberOf(number);
      // A type with numbering gives a new record the next free number, unless the caller says none or picks one.
      if (number === undefined && type.numbering) wanted = nextFreeNumber(type.numbering, new Set(this.usedNumbers(typeItem.id).keys()));
      this.checkNumber(typeItem, type, wanted);
      this.learnChoices(typeItem, type, clean);
      const added = project.addItem({ kind: 'record', parentId: typeItem.id, title: cleanName(title, 'Untitled') });
      const saved = project.putItem({
        id: added.id,
        details: writeRecord({ number: wanted, values: clean }),
        ...(notes ? { body: this.checkNotes(notes) } : {}),
      });
      return this.recordView(saved, type);
    })();
  }

  // A record under canon lock changes only when the author has said yes to that. The window asks first. This is the second
  // gate, so nothing that skips the window gets round it.
  save({ id, title, number, values, notes, printNotes, locked, confirmLocked }) {
    const item = this.recordItem(id);
    const typeItem = this.project.getItem(item.parentId);
    const type = parseType(typeItem.details);
    const before = parseRecord(item.details);
    if (before.locked && confirmLocked !== true) throw new Error(`${LOCKED_WORDS}: “${item.title}” is locked. Confirm to change it.`);
    return this.project.db.transaction(() => {
      const changes = { id: item.id };
      if (title !== undefined) changes.title = cleanName(title, item.title);
      let wanted = before.number;
      if (number !== undefined) {
        wanted = cleanNumberOf(number);
        this.checkNumber(typeItem, type, wanted, item.id);
      }
      let kept = before.values;
      if (values !== undefined) {
        kept = cleanValues(type, values, this.calendar());
        this.checkLinks(type, kept, item.id);
        this.learnChoices(typeItem, type, kept);
      }
      let notesForPrint = before.printNotes;
      if (printNotes !== undefined) {
        if (!type.versioning) throw new Error('This kind of record keeps one set of notes.');
        notesForPrint = this.checkNotes(printNotes);
      }
      if (locked !== undefined && typeof locked !== 'boolean') throw new Error('Canon lock is on or off.');
      // Changing a found record by hand is keeping it, and it then takes its number.
      if (before.found && number === undefined && wanted === null && type.numbering) wanted = nextFreeNumber(type.numbering, new Set(this.usedNumbers(typeItem.id).keys()));
      changes.details = writeRecord({ ...before, number: wanted, values: kept, printNotes: notesForPrint, locked: locked ?? before.locked, found: null });
      if (notes !== undefined) {
        changes.body = this.checkNotes(notes);
        // A lore page is writing, so what it said before is kept, as a chapter's is.
        if (type.purpose === 'lore' && !sameNotes(item.body, changes.body)) this.project.versionIfDue(item);
      }
      const saved = this.project.putItem(changes);
      return this.recordView(saved, type);
    })();
  }

  createType({ title, fields, numbering, versioning, labelWord, roles }) {
    const clean = cleanType({ fields: fields ?? [], numbering, versioning, labelWord, roles });
    return this.project.db.transaction(() => {
      this.checkTypeLinks(clean, null);
      const item = this.project.addItem({ kind: 'recordtype', parentId: this.project.id, title: this.uniqueTypeName(cleanName(title, 'New type')) });
      this.ownLinks(clean, item.id);
      const saved = this.project.putItem({ id: item.id, details: JSON.stringify(clean) });
      return this.typeView(saved);
    })();
  }

  // "Inside" is a link to one other place of the same kind, and "After" a link to events of the same kind. A field given either
  // part is made so, unless what's already in it says otherwise.
  ownLinks(type, typeId) {
    for (const role of ['inside', 'after']) {
      const field = type.fields.find((one) => one.id === type.roles?.[role]);
      if (!field) continue;
      if (field.to && field.to !== typeId) {
        if (role === 'after') continue;
        throw new Error(`${field.name} links to another kind of record, so it can’t say which place a place is inside.`);
      }
      for (const row of this.project.recordRows(typeId, { all: true })) {
        const held = parseRecord(row.details).values[field.id] ?? [];
        if (role === 'inside' && held.length > 1) throw new Error(`“${row.title}” is linked to ${held.length} places in ${field.name}. A place can be inside only one, so take the others off first.`);
        if (held.some((id) => this.project.getItem(id) && this.project.getItem(id).parentId !== typeId)) {
          if (role === 'after') return;
          throw new Error(`“${row.title}” links to something in ${field.name} that isn’t one of these, so that field can’t say what a place is inside.`);
        }
      }
      field.to = typeId;
      if (role === 'inside') field.many = false;
    }
  }

  uniqueTypeName(name) {
    const taken = new Set(this.project.recordTypes().map((item) => item.title.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let copy = 2; ; copy += 1) if (!taken.has(`${name} ${copy}`.toLowerCase())) return `${name} ${copy}`;
  }

  checkTypeLinks(type, ownId) {
    for (const field of type.fields) {
      if (field.kind !== 'link' || !field.to) continue;
      if (field.to !== ownId && this.project.getItem(field.to)?.kind !== 'recordtype') throw new Error(`${field.name} links to a kind of record that isn't there.`);
    }
  }

  // Fields keep their IDs when they're renamed or reordered, so values survive. A removed field's values stay stored but
  // aren't shown, so adding it back is a new field.
  saveType({ id, title, fields, numbering, views, versioning, labelWord, roles }) {
    const item = this.typeItem(id);
    const old = parseType(item.details);
    const clean = cleanType({
      fields: fields ?? old.fields,
      numbering: numbering === undefined ? old.numbering : numbering,
      views: views ?? old.views,
      versioning: versioning === undefined ? old.versioning : versioning,
      labelWord: labelWord === undefined ? old.labelWord : labelWord,
      roles: roles === undefined ? old.roles : roles,
      purpose: old.purpose,
      parts: old.parts,
      cite: old.cite,
      citeStyle: old.citeStyle,
    });
    if (old.versioning && !clean.versioning && this.project.versionCount(item.id) > 0) {
      throw new Error('This kind has frozen versions, so it keeps versions for good. Frozen versions are never taken away.');
    }
    this.checkTypeLinks(clean, item.id);
    return this.project.db.transaction(() => {
      this.ownLinks(clean, item.id);
      const changes = { id: item.id, details: JSON.stringify(clean) };
      if (title !== undefined) changes.title = this.renamedTypeName(item, cleanName(title, item.title));
      const saved = this.project.putItem(changes);
      this.project.reindexType(item.id);
      return this.typeView(saved);
    })();
  }

  renamedTypeName(item, name) {
    const clash = this.project.recordTypes().some((other) => other.id !== item.id && other.title.toLowerCase() === name.toLowerCase());
    if (clash) throw new Error(`There's already a record type called “${name}”.`);
    return name;
  }

  templates() {
    const ready = [
      { id: 'lore', name: 'Lore pages', kind: STORY_KINDS.lore },
      { id: 'idea', name: 'Story ideas', kind: STORY_KINDS.idea },
      { id: 'word', name: 'Dictionary', kind: STORY_KINDS.word },
      { id: 'research', name: 'Research', kind: STORY_KINDS.research },
    ];
    return [
      ...TEMPLATES.map(({ id, name, summary, types }) => ({ id, name, summary, types: types.map((type) => type.name) })),
      ...ready.map(({ id, name, kind }) => ({ id, name, summary: kind.summary, types: [kind.name] })),
    ];
  }

  // Makes the template's types that aren't there yet. A type with the same name is left alone, and links point at it.
  applyTemplate(id) {
    if (Object.hasOwn(STORY_KINDS, id)) {
      const there = this.kindFor(id);
      const made = there ? there : this.setUpKind(id);
      return { made: there ? [] : [made.title], skipped: there ? [there.title] : [], ...this.overview() };
    }
    const template = TEMPLATES.find((item) => item.id === id);
    if (!template) throw new Error("That template isn't known.");
    return this.project.db.transaction(() => {
      const byKey = new Map();
      const wanted = [];
      const skipped = [];
      for (const spec of template.types) {
        const existing = this.typeNamed(spec.name);
        if (existing) {
          byKey.set(spec.key, existing.id);
          skipped.push(spec.name);
        } else wanted.push(spec);
      }
      this.makeKinds(wanted, byKey);
      return { made: wanted.map((spec) => spec.name), skipped, ...this.overview() };
    })();
  }

  typeNamed(name) {
    return this.project.recordTypes().find((item) => item.title.toLowerCase() === name.toLowerCase());
  }

  // The kind of record playing a part: 'when' finds events, 'inside' finds places. Lore pages sit inside each other too, and
  // aren't places.
  typesWith(role) {
    return this.project.recordTypes().filter((item) => {
      const type = parseType(item.details);
      return type.roles[role] && !(role === 'inside' && type.purpose === 'lore');
    });
  }

  // The project's kind for lore, ideas, words or research, or nothing yet.
  kindFor(purpose) {
    return this.project.recordTypes().find((item) => parseType(item.details).purpose === purpose);
  }

  setUpKind(purpose) {
    const there = this.kindFor(purpose);
    if (there) return there;
    const spec = STORY_KINDS[purpose];
    if (!spec) throw new Error("That kind isn't known.");
    return this.project.db.transaction(() => {
      const byKey = new Map();
      this.makeKinds([{ ...spec, name: this.uniqueTypeName(spec.name) }], byKey);
      return this.project.getItem(byKey.get(spec.key));
    })();
  }

  // What's typed into an open choice is offered from then on.
  learnChoices(typeItem, type, values) {
    let changed = false;
    for (const field of type.fields.filter((one) => one.open)) {
      for (const value of [values[field.id] ?? []].flat()) {
        if (field.options.some((option) => option.toLowerCase() === value.toLowerCase())) continue;
        if (field.options.length >= LIMITS.options) break;
        field.options = [...field.options, value];
        changed = true;
      }
    }
    if (!changed) return;
    const stored = JSON.parse(typeItem.details);
    stored.fields = stored.fields.map((field) => ({ ...field, ...(field.open ? { options: type.fields.find((one) => one.id === field.id).options } : {}) }));
    this.project.putItem({ id: typeItem.id, details: JSON.stringify(stored) });
  }

  // Story ideas

  // From anywhere in the project: a title and a few lines.
  jotIdea({ title, text = '' }) {
    if (typeof text !== 'string' || typeof title !== 'string') throw new Error('An idea is words.');
    if (!title.trim() && !text.trim()) throw new Error('Write the idea first.');
    return this.project.db.transaction(() => {
      const typeItem = this.setUpKind('idea');
      const { parts, fields } = parseType(typeItem.details);
      const status = fields.find((field) => field.id === parts.status);
      const name = title.trim() || text.trim().split('\n')[0].slice(0, 60);
      return this.create({
        typeId: typeItem.id,
        title: name,
        values: status?.options.length ? { [status.id]: status.options[0] } : {},
        notes: text.trim() ? JSON.stringify(documentFromText(text.trim())) : '',
      });
    })();
  }

  // After a book has been made from an idea: the idea stays, marked used, and linked to the book.
  ideaUsed({ id, bookId, confirmLocked }) {
    const item = this.recordItem(id);
    const { parts, purpose } = parseType(this.project.getItem(item.parentId).details);
    if (purpose !== 'idea') throw new Error("That isn't a story idea.");
    const values = { ...parseRecord(item.details).values };
    if (parts.status) values[parts.status] = 'Used';
    if (parts.books) values[parts.books] = [...new Set([...(values[parts.books] ?? []), bookId])];
    return this.save({ id: item.id, values, confirmLocked });
  }

  // The dictionary

  // Each word with its other forms and how it's said.
  words() {
    const typeItem = this.kindFor('word');
    if (!typeItem) return [];
    const { parts } = parseType(typeItem.details);
    return this.project.recordRows(typeItem.id).map((row) => {
      const { values } = parseRecord(row.details);
      return {
        id: row.id,
        word: row.title,
        forms: String(values[parts.forms] ?? '').split(/[,;]/).map((form) => form.trim()).filter(Boolean),
        say: String(values[parts.say] ?? ''),
      };
    });
  }

  wordNamed(word, words = this.words()) {
    const wanted = word.toLowerCase();
    return words.find((one) => one.word.toLowerCase() === wanted) ?? words.find((one) => one.forms.some((form) => form.toLowerCase() === wanted)) ?? null;
  }

  addWord(word, say = '') {
    const name = cleanName(word, '');
    if (!name) throw new Error('There’s no word to add.');
    return this.project.db.transaction(() => {
      const there = this.wordNamed(name);
      if (there) return there.id;
      const typeItem = this.setUpKind('word');
      const { parts } = parseType(typeItem.details);
      return this.create({ typeId: typeItem.id, title: name, values: say && parts.say ? { [parts.say]: say } : {} }).id;
    })();
  }

  // For read aloud: every word that has a "say it like", and its other forms. A form that is the word with something on the
  // end, such as a plural, is said with the same ending.
  spoken() {
    const rows = new Map();
    for (const { word, forms, say } of this.words()) {
      if (!say) continue;
      for (const form of forms) {
        const ending = form.toLowerCase().startsWith(word.toLowerCase()) ? form.slice(word.length) : '';
        rows.set(form.toLowerCase(), { word: form, say: `${say}${ending}` });
      }
      rows.set(word.toLowerCase(), { word, say });
    }
    return cleanPronunciations([...rows.values()]);
  }

  // The pronunciation window's rows: the words that say how they're said.
  pronunciationRows() {
    return cleanPronunciations(this.words());
  }

  // The window saves its whole list. A row is a word's "say it like", made if there's no such word. A word whose row was
  // taken away stays in the dictionary, and is no longer respelled.
  savePronunciations(list) {
    const wanted = cleanPronunciations(list);
    this.project.db.transaction(() => {
      const words = this.words();
      const kept = new Set();
      const set = (id, say) => {
        const item = this.recordItem(id);
        const { parts } = parseType(this.project.getItem(item.parentId).details);
        if (!parts.say) return;
        const values = { ...parseRecord(item.details).values };
        if ((values[parts.say] ?? '') === say) return;
        if (say) values[parts.say] = say;
        else delete values[parts.say];
        // Respelling a word under canon lock is the author's own act in that window.
        this.save({ id, values, confirmLocked: true });
      };
      for (const row of wanted) {
        const there = this.wordNamed(row.word, words);
        const id = there?.id ?? this.addWord(row.word);
        kept.add(id);
        set(id, row.say);
      }
      for (const word of words) if (word.say && !kept.has(word.id)) set(word.id, '');
    })();
    return this.pronunciationRows();
  }

  // Before 3.15 a project kept its pronunciation list by itself. Its rows become dictionary words, once.
  takeInPronunciations() {
    const old = this.project.pronunciations();
    if (!old.length) return 0;
    this.project.db.transaction(() => {
      for (const row of old) {
        const there = this.wordNamed(row.word);
        if (!there) this.addWord(row.word, row.say);
      }
      this.project.savePronunciations([]);
    })();
    return old.length;
  }

  // What the timeline needs to start: a kind for events, and somewhere for them to happen. Kinds already there are used.
  setUpTimeline() {
    return this.project.db.transaction(() => {
      const byKey = new Map();
      const wanted = [];
      const places = this.typesWith('inside')[0] ?? ['Place', 'Places', 'Location', 'Locations'].map((name) => this.typeNamed(name)).find(Boolean);
      if (places) byKey.set('place', places.id);
      else wanted.push(TIMELINE_KINDS.place);
      const events = this.typesWith('when')[0];
      if (events) byKey.set('event', events.id);
      else wanted.push({ ...TIMELINE_KINDS.event, name: this.uniqueTypeName(TIMELINE_KINDS.event.name) });
      this.makeKinds(wanted, byKey);
      return { made: wanted.map((spec) => spec.name), ...this.overview() };
    })();
  }

  makeKinds(specs, byKey) {
    const made = specs.map((spec) => {
      const clean = cleanType({
        fields: spec.fields.map((field) => ({ ...field, to: undefined })),
        numbering: spec.numbering ?? null,
        purpose: spec.purpose,
      });
      const item = this.project.addItem({ kind: 'recordtype', parentId: this.project.id, title: spec.name });
      this.project.putItem({ id: item.id, details: JSON.stringify(clean) });
      byKey.set(spec.key, item.id);
      // Parts are named by the field's name here, and kept by its ID.
      const roles = Object.fromEntries(Object.entries(spec.roles ?? {}).map(([role, name]) => [role, clean.fields.find((field) => field.name === name)?.id]));
      const parts = Object.fromEntries(Object.entries(spec.parts ?? {}).map(([part, name]) => [part, clean.fields.find((field) => field.name === name)?.id]));
      return { spec, id: item.id, clean: { ...clean, ...(Object.keys(roles).length ? { roles } : {}), ...(spec.purpose ? { parts, ...(spec.cite ? { cite: true } : {}) } : {}) } };
    });
    // Links need every type to exist first, so they're filled in as a second step.
    for (const { spec, id: typeId, clean } of made) {
      const fields = clean.fields.map((field, at) => {
        const wanted = spec.fields[at].to;
        const linked = wanted && byKey.has(wanted) ? { ...field, to: byKey.get(wanted) } : { ...field };
        return linked;
      });
      this.project.putItem({ id: typeId, details: JSON.stringify({ ...clean, fields }) });
    }
  }

  // Versions

  versionList(recordId) {
    return this.project.versionRows(recordId).map((row) => {
      const version = parseVersion(row);
      return { id: row.id, number: version.number, bookId: version.bookId, bookTitle: version.bookTitle, frozenAt: version.frozenAt };
    });
  }

  // The books a version can cover.
  books() {
    const found = [];
    const walk = (node) => {
      if (node.kind === 'book') found.push({ id: node.id, title: node.title });
      else node.children.forEach(walk);
    };
    walk(this.workspace.outline());
    return found;
  }

  // Freezing writes the record as it is now, once, as the next version, tied to the book it covers. There is no way back from
  // this: a frozen version is never edited, and fixes go in the next one. What's being edited carries on as that next version.
  freeze({ id, bookId }) {
    const item = this.recordItem(id);
    const typeItem = this.project.getItem(item.parentId);
    const type = parseType(typeItem.details);
    if (!type.versioning) throw new Error('This kind of record doesn’t keep versions.');
    const book = typeof bookId === 'string' ? this.project.getItem(bookId) : null;
    if (book?.kind !== 'book' || this.project.isHidden(book.id)) throw new Error('Choose the book this version covers.');
    return this.project.db.transaction(() => {
      const versions = this.project.versionRows(item.id).map(parseVersion);
      const taken = versions.find((version) => version.bookId === book.id);
      if (taken) throw new Error(`Version ${taken.number} already covers “${book.title}”. Fixes go in the version for the next book.`);
      const now = parseRecord(item.details);
      const last = versions.at(-1);
      const authorNotes = item.body;
      if (last && same(last.values, now.values) && last.title === item.title && last.recordNumber === now.number
        && sameNotes(last.printNotes, now.printNotes) && sameNotes(last.body, authorNotes)) {
        throw new Error(`Nothing has changed since version ${last.number}.`);
      }
      const names = (other) => this.project.getItem(other)?.title ?? '';
      const changes = changesBetween(type, last, { title: item.title, number: now.number, values: now.values, printNotes: now.printNotes, authorNotes }, names, this.calendar());
      for (const fix of now.corrections) changes.author.push(`Corrects version ${fix.version}: ${fix.note}`);
      const number = (last?.number ?? 0) + 1;
      this.project.putItem({
        kind: 'recordversion',
        parentId: item.id,
        position: number,
        title: `v${number}`,
        body: authorNotes,
        details: JSON.stringify({
          number,
          state: 'frozen',
          bookId: book.id,
          bookTitle: book.title,
          frozenAt: this.project.now().toISOString(),
          title: item.title,
          recordNumber: now.number,
          values: now.values,
          fields: type.fields.map((field) => ({ ...field, audience: audienceOf(type, field) })),
          printNotes: now.printNotes,
          changes,
          corrections: now.corrections,
        }),
      });
      if (now.corrections.length) this.project.putItem({ id: item.id, details: writeRecord({ ...now, corrections: [] }) });
      return this.get(item.id);
    })();
  }

  versionItem(id) {
    const row = this.project.getItem(needId(id));
    if (row?.kind !== 'recordversion') throw new Error('That version isn’t there.');
    return row;
  }

  // A frozen version as the author sees it: everything in it, with each field marked for print or for the author alone.
  getVersion(id) {
    const row = this.versionItem(id);
    const version = parseVersion(row);
    const record = this.project.getItem(row.parentId);
    const typeItem = this.project.getItem(record.parentId);
    const type = parseType(typeItem.details);
    const targets = {};
    for (const field of version.fields.filter((item) => item.kind === 'link' || item.kind === 'series')) {
      for (const other of version.values[field.id] ?? []) targets[other] = this.project.getItem(other)?.title ?? '';
    }
    return {
      id: row.id,
      recordId: record.id,
      number: version.number,
      bookId: version.bookId,
      bookTitle: version.bookTitle,
      frozenAt: version.frozenAt,
      title: version.title,
      label: printable(type, this.versionSource(type, version, row.body), { names: (other) => targets[other] ?? '' }).label,
      calendar: this.calendar(),
      recordLabel: formatNumber(type.numbering, version.recordNumber),
      fields: version.fields,
      values: version.values,
      printNotes: version.printNotes ?? '',
      authorNotes: row.body,
      changes: version.changes,
      corrections: version.corrections ?? [],
      targets,
    };
  }

  versionSource(type, version, authorNotes) {
    return {
      title: version.title,
      number: version.recordNumber,
      values: version.values,
      printNotes: version.printNotes,
      authorNotes,
      fields: version.fields,
      versioning: true,
      revision: version.number,
      changes: version.changes,
    };
  }

  // A mistake in a frozen version is never edited out of it. It's written down against that version, and the fix is made in
  // the next one, which is what the record is already open as. The note goes with that version when it's frozen.
  correct({ id, versionId, note }) {
    const item = this.recordItem(id);
    const row = this.versionItem(versionId);
    if (row.parentId !== item.id) throw new Error('That version belongs to another record.');
    if (typeof note !== 'string' || !note.trim()) throw new Error('Say what needs correcting.');
    const before = parseRecord(item.details);
    if (before.corrections.length >= LIMIT_CORRECTIONS) throw new Error('That’s a lot of corrections waiting. Freeze the next version first.');
    const number = parseVersion(row).number;
    const corrections = [...before.corrections, { version: number, note: note.trim().slice(0, 500), at: this.project.now().toISOString() }];
    this.project.putItem({ id: item.id, details: writeRecord({ ...before, corrections }) });
    return { revision: (this.project.versionRows(item.id).at(-1) ? parseVersion(this.project.versionRows(item.id).at(-1)).number : 0) + 1, corrections };
  }

  // The printable pages for a set of records. `version` is 'frozen' (the latest frozen version of each), 'working' (what's being
  // edited now), or the ID of one frozen version. Only the printable part of anything is ever in a page.
  printPages({ typeId, ids, version = 'working' }) {
    const typeItem = this.typeItem(typeId);
    const type = parseType(typeItem.details);
    const names = (other) => this.project.getItem(other)?.title ?? '';
    const wanted = Array.isArray(ids) ? new Set(ids.filter((value) => typeof value === 'string')) : null;
    const calendar = this.calendar();
    const rows = this.project.recordRows(typeItem.id).filter((row) => !wanted || wanted.has(row.id));
    rows.sort((a, b) => (parseRecord(a.details).number ?? Infinity) - (parseRecord(b.details).number ?? Infinity) || a.title.localeCompare(b.title));
    const pages = [];
    let skipped = 0;
    for (const row of rows) {
      const versions = this.project.versionRows(row.id);
      if (version !== 'working' && version !== 'frozen') {
        const one = versions.find((candidate) => candidate.id === version);
        if (!one) continue;
        pages.push(printable(type, this.versionSource(type, parseVersion(one), one.body), { names, calendar }));
      } else if (version === 'frozen' && type.versioning) {
        const last = versions.at(-1);
        if (!last) skipped += 1;
        else pages.push(printable(type, this.versionSource(type, parseVersion(last), last.body), { names, calendar }));
      } else {
        const now = parseRecord(row.details);
        pages.push(printable(type, {
          title: row.title,
          number: now.number,
          values: now.values,
          printNotes: now.printNotes,
          authorNotes: row.body,
          revision: (versions.length ? parseVersion(versions.at(-1)).number : 0) + 1,
          draft: type.versioning,
        }, { names, calendar }));
      }
    }
    return { pages, skipped, title: typeItem.title };
  }

  // For @ and for looking something up while writing: records of any type whose name or number matches.
  find({ query, typeId }) {
    const wanted = typeof query === 'string' ? query.trim() : '';
    const found = [];
    const types = this.project.recordTypes().filter((item) => !typeId || item.id === typeId);
    for (const typeItem of types) {
      const type = { ...parseType(typeItem.details), fields: [] };
      for (const row of this.project.recordRows(typeItem.id)) {
        const record = this.recordView(row, type);
        if (!matches(wanted, record, type)) continue;
        found.push({ id: record.id, title: record.title, label: record.label, typeId: typeItem.id, typeTitle: typeItem.title });
      }
    }
    const lower = wanted.toLowerCase();
    const rank = (entry) => (entry.title.toLowerCase().startsWith(lower) ? 0 : 1);
    return found.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title)).slice(0, MAX_FOUND);
  }

  // The same filter and order a saved view uses, for callers that want a view's records without the window.
  view(typeId, view) {
    const { type, records, calendar } = this.list(typeId);
    const names = (id) => this.project.getItem(id)?.title ?? '';
    return applyView(view, records, type, names, calendar);
  }
}

module.exports = { Records, sameNotes };
