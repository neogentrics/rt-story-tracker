'use strict';
// What a record type and a record are made of, shared by the main process (which checks everything that comes in) and
// the window (which filters and sorts what it has), so the two can't disagree.
//
// A record type is an item whose `details` hold its fields, numbering and saved views. A record is an item under it:
// its title is its name, its `body` is its notes, and its `details` hold the numbered place and the field values.

const { cleanDate, compareKeys, formatDate, isDate: onCalendar, isDateShape, parseDate, sortKey, certainlyBefore, within } = require('./calendar');

// `storydate` is a date on the project's own calendar, and `series` picks series and books from its outline.
const FIELD_KINDS = ['text', 'longtext', 'number', 'choice', 'date', 'storydate', 'link', 'series', 'yesno'];
const KIND_LABELS = {
  text: 'Text',
  longtext: 'Long text',
  number: 'Number',
  choice: 'Choice',
  date: 'Date',
  storydate: 'Story date',
  link: 'Link to records',
  series: 'Series or books',
  yesno: 'Yes or no',
};

const LIMITS = {
  fields: 60,
  options: 60,
  views: 30,
  ranges: 40,
  filters: 12,
  name: 200,
  text: 2000,
  longtext: 100000,
  links: 300,
  number: 99999999,
  prefix: 12,
  label: 30,
  corrections: 200,
  note: 500,
};

// What a field is for, where the app needs to know: on the timeline, in a tree of places, or for spotting clashes. A kind says
// which of its fields plays each part, by ID, so renaming a field changes nothing. `kind` is what that field has to be.
const ROLES = {
  when: { kind: 'storydate', name: 'When', also: ['date', 'story date', 'year'] },
  until: { kind: 'storydate', name: 'Until', also: ['end', 'ends', 'end date'] },
  after: { kind: 'link', name: 'After', also: ['follows', 'comes after'] },
  where: { kind: 'link', name: 'Where', also: ['place', 'places', 'location', 'locations'] },
  who: { kind: 'link', name: 'Who', also: ['characters', 'people', 'involved'] },
  series: { kind: 'series', name: 'Series or books', also: ['series', 'books', 'book'] },
  inside: { kind: 'link', name: 'Inside', also: ['part of', 'parent', 'within', 'located in', 'region'] },
  founded: { kind: 'storydate', name: 'Founded', also: ['built', 'established'] },
  destroyed: { kind: 'storydate', name: 'Destroyed', also: ['ruined', 'fell'] },
  born: { kind: 'storydate', name: 'Born', also: ['birth', 'date of birth'] },
  died: { kind: 'storydate', name: 'Died', also: ['death', 'date of death'] },
};

// What a ready-made kind is for, and which of its fields the app uses for what. Kept apart from the roles above, which the
// author chooses in the kind's own window.
const PURPOSES = ['lore', 'idea', 'word', 'research'];
const PARTS = {
  tags: 'choice', status: 'choice', books: 'series', forms: 'text', say: 'text', meaning: 'longtext',
  // A research source: where it's from, and the records it's about.
  address: 'text', sourceTitle: 'text', author: 'text', date: 'date', read: 'date', category: 'choice', about: 'link',
  // And what a citation needs (3.15.3). `date` above is when it was published, and `author` is its authors.
  sourceKind: 'choice', editors: 'text', container: 'text', volume: 'text', issue: 'text', pages: 'text', publisher: 'text', place: 'text', edition: 'text', doi: 'text',
};

function cleanParts(parts, fields) {
  const kept = {};
  for (const [part, kind] of Object.entries(PARTS)) {
    const field = fields.find((one) => one.id === parts?.[part]);
    if (field?.kind === kind) kept[part] = field.id;
  }
  return kept;
}

// The field a part would most likely be, going by what it's called.
function likelyField(role, fields) {
  const { kind, name, also } = ROLES[role];
  for (const word of [name, ...also]) {
    const found = fields.find((field) => field.kind === kind && field.name.trim().toLowerCase() === word.toLowerCase());
    if (found) return found;
  }
  return null;
}

// A place and everything inside it, however far down. `insideOf` gives the place each one is in.
function withInside(placeId, ids, insideOf) {
  const children = new Map();
  for (const id of ids) {
    const above = insideOf(id);
    if (above) children.set(above, [...(children.get(above) ?? []), id]);
  }
  const found = new Set([placeId]);
  for (const id of found) for (const child of children.get(id) ?? []) found.add(child);
  return found;
}

function cleanRoles(roles, fields) {
  const kept = {};
  for (const [role, { kind }] of Object.entries(ROLES)) {
    const field = fields.find((one) => one.id === roles?.[role]);
    if (field?.kind === kind) kept[role] = field.id;
  }
  return kept;
}

// Who a field is for. In a kind that keeps versions, a field is for the author alone unless it's said to be for print, so a
// new field can't reach a printed page by accident.
const AUDIENCES = ['print', 'author'];

// Every kind of field says which tests make sense for it. `value` is what the author types, when the test needs one.
const FILTER_TESTS = {
  text: ['contains', 'is', 'not', 'filled', 'empty'],
  longtext: ['contains', 'filled', 'empty'],
  number: ['is', 'not', 'more', 'less', 'filled', 'empty'],
  choice: ['is', 'not', 'filled', 'empty'],
  date: ['is', 'before', 'after', 'filled', 'empty'],
  storydate: ['is', 'before', 'after', 'filled', 'empty'],
  link: ['has', 'filled', 'empty'],
  series: ['has', 'filled', 'empty'],
  yesno: ['yes', 'no'],
};
const TEST_LABELS = {
  contains: 'contains',
  is: 'is',
  not: 'is not',
  more: 'is more than',
  less: 'is less than',
  before: 'is before',
  after: 'is after',
  has: 'includes',
  filled: 'is filled in',
  empty: 'is empty',
  yes: 'is yes',
  no: 'is no',
};
const NEEDS_VALUE = new Set(['contains', 'is', 'not', 'more', 'less', 'before', 'after', 'has']);

// The things every record has, which a view can use as if they were fields.
const BUILT_IN = [
  { id: '@name', name: 'Name', kind: 'text' },
  { id: '@number', name: 'Number', kind: 'number' },
  { id: '@updated', name: 'Last changed', kind: 'date' },
];

const randomId = (prefix) => `${prefix}${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;

function text(value, limit, what) {
  if (typeof value !== 'string') throw new Error(`${what} has to be text.`);
  return value.trim().slice(0, limit);
}

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const real = new Date(Date.UTC(year, month - 1, day));
  return real.getUTCFullYear() === year && real.getUTCMonth() === month - 1 && real.getUTCDate() === day;
}

// What a Date field takes since 3.15.3: a whole date (2019-03-05), a month (2019-03) or a year by itself (2019), because a source
// is often known no better than that. Year 0000 isn't one. A month or year sorts and compares as text, which puts 2019 before 2019-03.
function isLooseDate(value) {
  if (typeof value !== 'string') return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return isDate(value);
  const [, year, month] = /^(\d{4})(?:-(\d{2}))?$/.exec(value) ?? [];
  return Boolean(year) && Number(year) > 0 && (month === undefined || (Number(month) >= 1 && Number(month) <= 12));
}

function cleanNumber(value, what) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) throw new Error(`${what} has to be a number.`);
  if (Math.abs(number) > 1e15) throw new Error(`${what} is too large.`);
  return number;
}

function cleanOptions(options) {
  if (options === undefined) return [];
  if (!Array.isArray(options)) throw new Error('Choices have to be a list.');
  const seen = new Set();
  const clean = [];
  for (const option of options) {
    const value = text(option, LIMITS.name, 'A choice');
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    clean.push(value);
  }
  if (clean.length > LIMITS.options) throw new Error(`A field can have up to ${LIMITS.options} choices.`);
  return clean;
}

function cleanField(input, at) {
  if (!input || typeof input !== 'object') throw new Error('A field is missing.');
  const kind = FIELD_KINDS.includes(input.kind) ? input.kind : null;
  if (!kind) throw new Error(`“${String(input.name ?? '')}” needs a kind of field.`);
  const name = text(input.name ?? '', LIMITS.name, 'A field name');
  if (!name) throw new Error(`Field ${at + 1} needs a name.`);
  const field = { id: typeof input.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(input.id) ? input.id : randomId('f'), name, kind };
  if (AUDIENCES.includes(input.audience)) field.audience = input.audience;
  if (kind === 'choice') {
    field.options = cleanOptions(input.options);
    if (input.many) field.many = true;
    // A new choice can be typed on the record itself, and is offered from then on.
    if (input.open) field.open = true;
  }
  if (kind === 'link') {
    if (typeof input.to === 'string' && input.to) field.to = input.to;
    // "One record" is kept as a plain no, so saving the kind again can't turn it back into several.
    field.many = input.many !== false;
  }
  return field;
}

function cleanRanges(ranges) {
  if (ranges === undefined) return [];
  if (!Array.isArray(ranges) || ranges.length > LIMITS.ranges) throw new Error('Those number ranges can’t be saved.');
  return ranges.map((range) => {
    const from = Number(range?.from);
    const to = Number(range?.to);
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > LIMITS.number || to < from) {
      throw new Error('A number range needs a first and a last number, with the first not above the last.');
    }
    const name = text(range.name ?? '', LIMITS.name, 'A range name');
    if (!name) throw new Error('A number range needs a name, such as the series it belongs to.');
    return { id: typeof range.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(range.id) ? range.id : randomId('r'), name, from, to };
  });
}

function cleanNumbering(input) {
  if (!input) return null;
  const prefix = text(input.prefix ?? '', LIMITS.prefix, 'A prefix');
  const digits = input.digits === undefined ? 3 : Number(input.digits);
  if (!Number.isInteger(digits) || digits < 1 || digits > 8) throw new Error('Numbers can have 1 to 8 digits.');
  return { prefix, digits, ranges: cleanRanges(input.ranges) };
}

function cleanFilter(input, fields) {
  const known = [...BUILT_IN, ...fields].find((field) => field.id === input?.field);
  if (!known) throw new Error('A filter points at a field that isn’t there.');
  const test = input.test;
  if (!FILTER_TESTS[known.kind].includes(test)) throw new Error(`“${known.name}” can’t be filtered that way.`);
  const filter = { field: known.id, test };
  if (NEEDS_VALUE.has(test)) {
    filter.value = typeof input.value === 'string' || typeof input.value === 'number' ? String(input.value).slice(0, LIMITS.text) : '';
  }
  return filter;
}

function cleanView(input, fields) {
  if (!input || typeof input !== 'object') throw new Error('A view is missing.');
  const name = text(input.name ?? '', LIMITS.name, 'A view name');
  if (!name) throw new Error('A view needs a name.');
  const columns = (Array.isArray(input.columns) ? input.columns : []).filter((id) => fields.some((field) => field.id === id));
  const sortField = input.sort?.field;
  const sortable = [...BUILT_IN, ...fields].some((field) => field.id === sortField);
  return {
    id: typeof input.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(input.id) ? input.id : randomId('v'),
    name,
    mode: ['cards', 'tree'].includes(input.mode) ? input.mode : 'table',
    filters: (Array.isArray(input.filters) ? input.filters : []).slice(0, LIMITS.filters).map((filter) => cleanFilter(filter, fields)),
    sort: sortable ? { field: sortField, direction: input.sort.direction === 'down' ? 'down' : 'up' } : { field: '@name', direction: 'up' },
    columns,
  };
}

// What a record type keeps in its details. Anything unknown is dropped, so a type can't be filled with other things.
function cleanType(input) {
  if (!input || typeof input !== 'object') throw new Error('That record type can’t be saved.');
  const fields = (Array.isArray(input.fields) ? input.fields : []).map(cleanField);
  if (fields.length > LIMITS.fields) throw new Error(`A record type can have up to ${LIMITS.fields} fields.`);
  const names = new Set();
  for (const field of fields) {
    if (names.has(field.name.toLowerCase())) throw new Error(`Two fields are called “${field.name}”.`);
    names.add(field.name.toLowerCase());
  }
  const ids = new Set(fields.map((field) => field.id));
  if (ids.size !== fields.length) throw new Error('Two fields share an ID.');
  const views = (Array.isArray(input.views) ? input.views : []).map((view) => cleanView(view, fields));
  if (views.length > LIMITS.views) throw new Error(`A record type can have up to ${LIMITS.views} saved views.`);
  const type = { fields, numbering: cleanNumbering(input.numbering), views };
  if (input.versioning === true) type.versioning = true;
  const word = typeof input.labelWord === 'string' ? input.labelWord.trim().slice(0, LIMITS.label) : '';
  if (word && word !== 'Record') type.labelWord = word;
  const roles = cleanRoles(input.roles, fields);
  if (Object.keys(roles).length) type.roles = roles;
  if (PURPOSES.includes(input.purpose)) {
    type.purpose = input.purpose;
    type.parts = cleanParts(input.parts, fields);
    // 3.15.3: the fields a citation needs have been set up on this kind, so a field taken away later isn't put back. And the
    // style its citations are written in, which main/citations.js checks against the styles it has.
    if (input.cite === true) type.cite = true;
    if (typeof input.citeStyle === 'string' && /^[a-z]{2,12}$/.test(input.citeStyle)) type.citeStyle = input.citeStyle;
  }
  return type;
}

function parseType(details) {
  try {
    const parsed = JSON.parse(details);
    return {
      // Kinds saved before 3.14 left "one record" unsaid.
      fields: (parsed.fields ?? []).map((field) => (field.kind === 'link' ? { ...field, many: field.many === true } : field)),
      numbering: parsed.numbering ?? null,
      views: parsed.views ?? [],
      versioning: parsed.versioning === true,
      labelWord: typeof parsed.labelWord === 'string' && parsed.labelWord ? parsed.labelWord : 'Record',
      roles: parsed.roles ?? {},
      purpose: PURPOSES.includes(parsed.purpose) ? parsed.purpose : null,
      parts: parsed.parts ?? {},
      cite: parsed.cite === true,
      citeStyle: typeof parsed.citeStyle === 'string' ? parsed.citeStyle : '',
    };
  } catch {
    return { fields: [], numbering: null, views: [], versioning: false, labelWord: 'Record', roles: {}, purpose: null, parts: {}, cite: false, citeStyle: '' };
  }
}

// What a record keeps in its details beside its values: its number, whether it's under canon lock, the notes meant for print
// (a kind that keeps versions has these apart from the author's own notes), a log of corrections to frozen versions, the
// clashes on the timeline the author has said are meant, and the page it was brought in from.
function parseRecord(details) {
  try {
    const parsed = JSON.parse(details);
    return {
      number: Number.isInteger(parsed.number) ? parsed.number : null,
      values: parsed.values ?? {},
      locked: parsed.locked === true,
      printNotes: typeof parsed.printNotes === 'string' ? parsed.printNotes : '',
      corrections: Array.isArray(parsed.corrections) ? parsed.corrections : [],
      meant: Array.isArray(parsed.meant) ? parsed.meant.filter((key) => typeof key === 'string') : [],
      source: typeof parsed.source === 'string' ? parsed.source : '',
      // Made from the words of a chapter and not yet kept by the writer: where it came from (issue 133).
      found: parsed.found && typeof parsed.found === 'object' ? parsed.found : null,
    };
  } catch {
    return { number: null, values: {}, locked: false, printNotes: '', corrections: [], meant: [], source: '', found: null };
  }
}

// Only what's set is written, so a record that uses none of this keeps the small details it always had.
function writeRecord({ number, values, locked, printNotes, corrections, meant, source, found }) {
  const out = { number: number ?? null, values: values ?? {} };
  if (locked) out.locked = true;
  if (printNotes) out.printNotes = printNotes;
  if (corrections?.length) out.corrections = corrections;
  if (meant?.length) out.meant = meant;
  if (source) out.source = source;
  if (found) out.found = found;
  return JSON.stringify(out);
}

const audienceOf = (type, field) => field.audience ?? (type.versioning ? 'author' : 'print');

// The label on a printed record: “Record W-007 · Revision 2”, or “Record · Revision 2” for one with no number.
function versionLabel(type, number, revision, { draft = false } = {}) {
  const head = [type.labelWord ?? 'Record', formatNumber(type.numbering, number)].filter(Boolean).join(' ');
  return `${head} · Revision ${revision}${draft ? ' (draft)' : ''}`;
}

const isEmpty = (value) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// A value that has been checked against its field, or nothing when it's empty. Links, series and books are only checked for
// shape here: whether they exist is for the project to say.
function cleanValue(field, given, calendar = null) {
  if (isEmpty(given)) return undefined;
  // A field that used to hold story dates keeps them as words.
  const value = (field.kind === 'text' || field.kind === 'longtext') && isDateShape(given) ? formatDate(calendar, given) : given;
  switch (field.kind) {
    case 'text':
      return text(value, LIMITS.text, field.name) || undefined;
    case 'longtext':
      return text(value, LIMITS.longtext, field.name) || undefined;
    case 'storydate': {
      if (typeof value !== 'string') return cleanDate(calendar, value, field.name);
      // Words left from when the field held something else become a date if they clearly are one, and stay as they are if not,
      // so changing a field's kind never loses what was typed.
      const read = parseDate(calendar, value);
      return read.date && !read.until ? read.date : text(value, LIMITS.text, field.name) || undefined;
    }
    case 'series': {
      const ids = [...new Set((Array.isArray(value) ? value : [value]).filter((id) => typeof id === 'string' && id))];
      if (ids.length > LIMITS.links) throw new Error(`${field.name} can hold up to ${LIMITS.links} series and books.`);
      return ids.length ? ids : undefined;
    }
    case 'number':
      return cleanNumber(value, field.name);
    case 'date': {
      const written = typeof value === 'string' ? value.trim() : value;
      if (!isLooseDate(written)) throw new Error(`${field.name} has to be a date, a month such as 2019-03, or a year.`);
      return written;
    }
    case 'yesno':
      if (typeof value !== 'boolean') throw new Error(`${field.name} has to be yes or no.`);
      return value;
    case 'choice': {
      const picked = (Array.isArray(value) ? value : [value]).map((item) => text(item, LIMITS.name, field.name)).filter(Boolean);
      const unique = [...new Set(picked)];
      if (!unique.length) return undefined;
      if (!field.many) return unique[0];
      return unique;
    }
    case 'link': {
      const ids = (Array.isArray(value) ? value : [value]).filter((id) => typeof id === 'string' && id);
      const unique = [...new Set(ids)];
      if (unique.length > LIMITS.links) throw new Error(`${field.name} can link up to ${LIMITS.links} records.`);
      if (!field.many && unique.length > 1) throw new Error(`${field.name} links to one record.`);
      return unique.length ? unique : undefined;
    }
    default:
      return undefined;
  }
}

function cleanValues(type, values, calendar = null) {
  if (values === undefined || values === null) return {};
  if (typeof values !== 'object' || Array.isArray(values)) throw new Error('Those values can’t be saved.');
  const clean = {};
  for (const field of type.fields) {
    const value = cleanValue(field, values[field.id], calendar);
    if (value !== undefined) clean[field.id] = value;
  }
  return clean;
}

function cleanNumberOf(value) {
  if (isEmpty(value)) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > LIMITS.number) throw new Error('A record number is a whole number from 0 up.');
  return number;
}

// Numbering

function formatNumber(numbering, number) {
  if (number === null || number === undefined) return '';
  return `${numbering?.prefix ?? ''}${String(number).padStart(numbering?.digits ?? 3, '0')}`;
}

// “W-007”, “w-7” or “7” all mean 7. A different prefix doesn't.
function readNumber(numbering, typed) {
  const wanted = String(typed ?? '').trim();
  if (!wanted) return null;
  const prefix = numbering?.prefix ?? '';
  const rest = prefix && wanted.toLowerCase().startsWith(prefix.toLowerCase()) ? wanted.slice(prefix.length) : wanted;
  return /^\d{1,8}$/.test(rest.trim()) ? Number(rest.trim()) : null;
}

// The lowest number nobody has, inside the chosen range if there is one.
function nextFreeNumber(numbering, used, rangeId = null) {
  const range = numbering?.ranges?.find((item) => item.id === rangeId);
  const from = range?.from ?? 1;
  const to = range?.to ?? LIMITS.number;
  for (let number = from; number <= to; number += 1) if (!used.has(number)) return number;
  return null;
}

function rangeOf(numbering, number) {
  return numbering?.ranges?.find((range) => number >= range.from && number <= range.to) ?? null;
}

// Showing and filtering

function fieldsFor(type) {
  return [...BUILT_IN, ...type.fields];
}

function rawValue(record, field) {
  if (field.id === '@name') return record.title;
  if (field.id === '@number') return record.number;
  if (field.id === '@updated') return record.updatedAt?.slice(0, 10) ?? '';
  return record.values[field.id];
}

// What a value looks like in a table cell or on a card. Links and series need the other things' names, and a story date needs
// the calendar.
function showValue(field, value, titleOf = () => '', calendar = null) {
  if (isEmpty(value)) return '';
  if (field.kind === 'yesno') return value ? 'Yes' : 'No';
  if (field.kind === 'storydate' || isDateShape(value)) return formatDate(calendar, value);
  if ((field.kind === 'link' || field.kind === 'series') && Array.isArray(value)) return value.map((id) => titleOf(id)).filter(Boolean).join(', ');
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

// A story date against what was typed into a filter.
function passesDate(test, value, wanted, calendar) {
  const read = parseDate(calendar, wanted);
  if (!read.date || !onCalendar(calendar, value)) return false;
  // A filter is a way of looking, not a claim, so "about" doesn't stop a date being before or after.
  const sure = { ...value, about: false };
  if (test === 'before') return certainlyBefore(calendar, sure, { ...read.date, about: false });
  if (test === 'after') return certainlyBefore(calendar, { ...read.date, about: false }, sure);
  return within(calendar, value, read.date);
}

function passes(filter, record, type, calendar = null) {
  const field = fieldsFor(type).find((item) => item.id === filter.field);
  if (!field) return true;
  const value = rawValue(record, field);
  const wanted = filter.value ?? '';
  const list = Array.isArray(value) ? value : [value];
  if (field.kind === 'storydate' && ['is', 'before', 'after'].includes(filter.test)) return passesDate(filter.test, value, wanted, calendar);
  switch (filter.test) {
    case 'filled':
      return !isEmpty(value);
    case 'empty':
      return isEmpty(value);
    case 'yes':
      return value === true;
    case 'no':
      return value !== true;
    case 'has':
      return list.includes(wanted);
    case 'contains':
      return list.some((item) => String(item ?? '').toLowerCase().includes(String(wanted).toLowerCase()));
    case 'is':
      if (field.kind === 'number') return !isEmpty(value) && Number(value) === Number(wanted);
      return list.some((item) => String(item ?? '').toLowerCase() === String(wanted).toLowerCase());
    case 'not':
      if (field.kind === 'number') return isEmpty(value) || Number(value) !== Number(wanted);
      return !list.some((item) => String(item ?? '').toLowerCase() === String(wanted).toLowerCase());
    case 'more':
      return !isEmpty(value) && Number(value) > Number(wanted);
    case 'less':
      return !isEmpty(value) && Number(value) < Number(wanted);
    case 'before':
      return !isEmpty(value) && String(value) < wanted;
    case 'after':
      return !isEmpty(value) && String(value) > wanted;
    default:
      return true;
  }
}

function compare(field, a, b, titleOf, calendar = null) {
  const empty = [isEmpty(a), isEmpty(b)];
  if (empty[0] || empty[1]) return Number(empty[0]) - Number(empty[1]);
  if (field.kind === 'storydate' && calendar) {
    // Words that aren't a date on the calendar sort after the dates.
    const dated = [onCalendar(calendar, a), onCalendar(calendar, b)];
    if (dated[0] && dated[1]) return compareKeys(sortKey(calendar, a), sortKey(calendar, b));
    if (dated[0] !== dated[1]) return dated[0] ? -1 : 1;
  }
  if (field.kind === 'number') return Number(a) - Number(b);
  if (field.kind === 'yesno') return Number(Boolean(a)) - Number(Boolean(b));
  return showValue(field, a, titleOf, calendar).localeCompare(showValue(field, b, titleOf, calendar), undefined, { numeric: true, sensitivity: 'base' });
}

// A view's records, in order. Empty values always come last, whichever way it sorts.
function applyView(view, records, type, titleOf = () => '', calendar = null) {
  const filters = view?.filters ?? [];
  const found = records.filter((record) => filters.every((filter) => passes(filter, record, type, calendar)));
  const field = fieldsFor(type).find((item) => item.id === (view?.sort?.field ?? '@name')) ?? BUILT_IN[0];
  const sign = view?.sort?.direction === 'down' ? -1 : 1;
  return found.sort((a, b) => {
    const x = rawValue(a, field);
    const y = rawValue(b, field);
    if (isEmpty(x) || isEmpty(y)) return compare(field, x, y, titleOf, calendar);
    return sign * compare(field, x, y, titleOf, calendar) || a.title.localeCompare(b.title);
  });
}

// For the quick filter above a list, and for looking something up while writing: the name, number and every value.
function matches(query, record, type, titleOf = () => '', calendar = null) {
  const wanted = String(query ?? '').trim().toLowerCase();
  if (!wanted) return true;
  const label = type?.numbering ? formatNumber(type.numbering, record.number) : '';
  const haystack = [record.title, label, ...type.fields.map((field) => showValue(field, record.values[field.id], titleOf, calendar))];
  return haystack.some((part) => String(part).toLowerCase().includes(wanted));
}

module.exports = {
  AUDIENCES,
  BUILT_IN,
  FIELD_KINDS,
  FILTER_TESTS,
  KIND_LABELS,
  LIMITS,
  NEEDS_VALUE,
  PURPOSES,
  ROLES,
  TEST_LABELS,
  likelyField,
  withInside,
  applyView,
  audienceOf,
  cleanNumberOf,
  cleanType,
  cleanValues,
  cleanView,
  fieldsFor,
  formatNumber,
  isDate,
  isLooseDate,
  matches,
  nextFreeNumber,
  parseRecord,
  parseType,
  rangeOf,
  rawValue,
  readNumber,
  showValue,
  versionLabel,
  writeRecord,
};
