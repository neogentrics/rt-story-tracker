'use strict';
// The calendar a project's story dates are on, shared by the main process (which checks everything) and the window.
//
// A calendar is a list of eras, oldest first, and optionally months. An era counts up (-5, -1, 0, 1) or down, as BC does.
// A story date is { era, year, month?, day?, about? }, with the era and the month held by their permanent IDs, so renaming or
// reordering them never rewrites a date. A date covers what it says: a year alone is the whole of that year.
// "Normal dates" is a ready-made calendar: BC and AD, no year 0, real months and leap years.

const LIMITS = { eras: 40, months: 40, days: 400, name: 60, short: 20, year: 999999999, units: 20, count: 1000000 };
// What a unit of the writer's own can be counted in, besides another of their units.
const BASE_UNITS = ['day', 'month', 'year'];

const NORMAL_MONTHS = [
  ['January', 31], ['February', 28], ['March', 31], ['April', 30], ['May', 31], ['June', 30],
  ['July', 31], ['August', 31], ['September', 30], ['October', 31], ['November', 30], ['December', 31],
];

const NORMAL = Object.freeze({
  preset: 'normal',
  eras: Object.freeze([
    Object.freeze({ id: 'bc', name: 'BC', short: 'BC', down: true, last: null }),
    Object.freeze({ id: 'ad', name: 'AD', short: 'AD', down: false, last: null }),
  ]),
  months: Object.freeze(NORMAL_MONTHS.map(([name, days], at) => Object.freeze({ id: `m${at + 1}`, name, days }))),
});

// Words that mean something else in a written date, so an era or a month can't be called by one.
const TAKEN_WORDS = new Set(['to', 'until', 'about', 'circa', 'around', 'c', 'ca', 'of']);

const randomId = (prefix) => `${prefix}${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
const keepId = (id, prefix) => (typeof id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(id) ? id : randomId(prefix));
const tidy = (value, limit) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
// "B.C." and "bc" are the same words.
const plain = (value) => String(value).replace(/\./g, '').toLowerCase();

function checkWord(word, what) {
  if (TAKEN_WORDS.has(plain(word))) throw new Error(`${what} can’t be called “${word}”, because that word means something else in a written date.`);
}

// What's kept for a calendar. Anything unknown is dropped.
function cleanCalendar(input) {
  if (!input || typeof input !== 'object') throw new Error('That calendar can’t be saved.');
  if (input.preset === 'normal') return { preset: 'normal' };
  if (input.preset !== 'own') throw new Error('A calendar is normal dates or your own.');
  const given = Array.isArray(input.eras) ? input.eras : [];
  if (!given.length) throw new Error('A calendar needs at least one era.');
  if (given.length > LIMITS.eras) throw new Error(`A calendar can have up to ${LIMITS.eras} eras.`);
  const taken = new Set();
  const take = (word, what) => {
    const key = plain(word);
    if (taken.has(key)) throw new Error(`Two things on the calendar are called “${word}”. ${what} needs a name of its own.`);
    taken.add(key);
  };
  const eras = given.map((era, at) => {
    const name = tidy(era?.name, LIMITS.name);
    let short = tidy(era?.short, LIMITS.short);
    // One era can do without a name or a short form: its years are just numbers. With more, each has to be told apart.
    if (given.length > 1) {
      if (!name) throw new Error(`Era ${at + 1} needs a name.`);
      short ||= name.slice(0, LIMITS.short);
    }
    for (const word of new Set([name, short].filter(Boolean))) checkWord(word, 'An era');
    if (name) take(name, 'An era');
    if (short && plain(short) !== plain(name)) take(short, 'An era');
    const down = era?.down === true;
    let last = null;
    if (!down && era?.last !== null && era?.last !== undefined && era?.last !== '') {
      last = Number(era.last);
      if (!Number.isInteger(last) || Math.abs(last) > LIMITS.year) throw new Error(`The last year of ${name || 'the era'} has to be a whole number.`);
    }
    return { id: keepId(era?.id, 'e'), name, short, down, last };
  });
  const listed = Array.isArray(input.months) ? input.months : [];
  if (listed.length > LIMITS.months) throw new Error(`A calendar can have up to ${LIMITS.months} months.`);
  const months = listed.map((month, at) => {
    const name = tidy(month?.name, LIMITS.name);
    if (!name) throw new Error(`Month ${at + 1} needs a name.`);
    if (/\d/.test(name)) throw new Error('A month’s name can’t have digits in it.');
    checkWord(name, 'A month');
    take(name, 'A month');
    const days = Number(month?.days);
    if (!Number.isInteger(days) || days < 1 || days > LIMITS.days) throw new Error(`${name} needs a number of days, from 1 to ${LIMITS.days}.`);
    return { id: keepId(month?.id, 'm'), name, days };
  });
  if (new Set(eras.map((era) => era.id)).size !== eras.length || new Set(months.map((month) => month.id)).size !== months.length) {
    throw new Error('That calendar can’t be saved.');
  }
  const units = cleanUnits(input.units, take);
  const title = tidy(input.name, LIMITS.name);
  return { preset: 'own', eras, months, ...(units.length ? { units } : {}), ...(title ? { name: title } : {}) };
}

// Units of the writer's own, such as a span of so many years. Each says what one of it equals: a number of days, months, years or of a
// unit listed above it. A file written by hand may name that unit instead of giving its ID.
function cleanUnits(input, take) {
  const listed = Array.isArray(input) ? input : [];
  if (listed.length > LIMITS.units) throw new Error(`A calendar can have up to ${LIMITS.units} units of its own.`);
  const units = [];
  for (const [at, unit] of listed.entries()) {
    const name = tidy(unit?.name, LIMITS.name);
    if (!name) throw new Error(`Unit ${at + 1} needs a name.`);
    if (/\d/.test(name)) throw new Error('A unit’s name can’t have digits in it.');
    if (BASE_UNITS.includes(plain(name).replace(/s$/, ''))) throw new Error(`A unit of your own can’t be called “${name}”.`);
    checkWord(name, 'A unit');
    take(name, 'A unit');
    const count = Number(unit?.count);
    if (!Number.isInteger(count) || count < 1 || count > LIMITS.count) throw new Error(`${name} needs a number, from 1 to ${LIMITS.count}.`);
    const of = BASE_UNITS.includes(unit?.of) ? unit.of : units.find((other) => other.id === unit?.of || plain(other.name) === plain(unit?.of ?? ''))?.id;
    if (!of) throw new Error(`${name} has to equal a number of days, months, years, or of a unit above it.`);
    units.push({ id: keepId(unit?.id, 'u'), name, count, of });
  }
  if (new Set(units.map((unit) => unit.id)).size !== units.length) throw new Error('That calendar can’t be saved.');
  return units;
}

// How many years one of a unit is, or null when it's counted in days or months.
function unitYears(calendar, unit) {
  if (!unit) return null;
  if (unit.of === 'year') return unit.count;
  const inner = unitYears(calendar, calendar.units?.find((other) => other.id === unit.of));
  return inner === null ? null : unit.count * inner;
}

// A calendar coming in from a file keeps the dates already written: an era or month with the same name as one the project has takes
// that one's ID, so those dates still mean it.
function adoptIds(before, next) {
  if (before?.preset !== 'own' || next?.preset !== 'own') return next;
  const adopt = (had, got) => got.map((item) => {
    if (had.some((other) => other.id === item.id)) return item;
    const same = had.find((other) => plain(other.name) === plain(item.name) && !got.some((one) => one.id === other.id));
    return same ? { ...item, id: same.id } : item;
  });
  return { ...next, eras: adopt(before.eras, next.eras), months: adopt(before.months, next.months) };
}

// The calendar as everything else uses it, from what's kept. Null when there's none, or what's kept can't be read.
function readCalendar(details) {
  try {
    const parsed = typeof details === 'string' ? JSON.parse(details) : details;
    if (parsed?.preset === 'normal') return NORMAL;
    if (parsed?.preset === 'own' && parsed.eras?.length) {
      return { preset: 'own', eras: parsed.eras, months: parsed.months ?? [], ...(parsed.units?.length ? { units: parsed.units } : {}), ...(parsed.name ? { name: parsed.name } : {}) };
    }
  } catch {
    // No calendar, then.
  }
  return null;
}

const eraOf = (calendar, id) => calendar?.eras.find((era) => era.id === id) ?? null;
const monthAt = (calendar, id) => calendar?.months.findIndex((month) => month.id === id) ?? -1;

const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

function daysIn(calendar, date) {
  const month = calendar.months[monthAt(calendar, date.month)];
  if (!month) return 0;
  // 1 BC is the year before AD 1, so for leap years it counts as year 0.
  const year = date.era === 'bc' ? 1 - date.year : date.year;
  return calendar.preset === 'normal' && month.id === 'm2' && isLeap(year) ? 29 : month.days;
}

const isDateShape = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && typeof value.era === 'string' && Number.isInteger(value.year);

// A date that fits the calendar, with only what it should hold. Throws, in words, if it doesn't.
function cleanDate(calendar, value, what = 'The date') {
  if (!calendar) throw new Error('Set up the project’s calendar first.');
  if (!isDateShape(value)) throw new Error(`${what} has to be a date.`);
  const era = eraOf(calendar, value.era);
  if (!era) throw new Error(`${what} is in an era the calendar doesn’t have.`);
  const { year } = value;
  if (Math.abs(year) > LIMITS.year) throw new Error(`${what} has a year that’s too large.`);
  if (calendar.preset === 'normal' && year < 1) throw new Error(`${what}: normal dates start at year 1, in AD and in BC.`);
  if (era.last !== null && era.last !== undefined && year > era.last) throw new Error(`${what}: ${era.name || 'the era'} ends with year ${era.last}.`);
  const date = { era: era.id, year };
  if (value.month !== undefined && value.month !== null && value.month !== '') {
    if (monthAt(calendar, value.month) < 0) throw new Error(`${what} is in a month the calendar doesn’t have.`);
    date.month = value.month;
    if (value.day !== undefined && value.day !== null && value.day !== '') {
      const day = Number(value.day);
      const most = daysIn(calendar, date);
      if (!Number.isInteger(day) || day < 1 || day > most) throw new Error(`${what}: ${calendar.months[monthAt(calendar, date.month)].name} has ${most} days then.`);
      date.day = day;
    }
  } else if (value.day !== undefined && value.day !== null && value.day !== '') {
    throw new Error(`${what} has a day but no month.`);
  }
  if (value.about === true) date.about = true;
  return date;
}

// A date in words, in a form parseDate reads back. Something that isn't a date, such as words kept from before a field held
// dates, comes back as it is.
function formatDate(calendar, value) {
  if (value === undefined || value === null || value === '') return '';
  if (!isDateShape(value)) return String(value);
  const era = eraOf(calendar, value.era);
  if (!era) return '';
  const month = value.month ? calendar.months[monthAt(calendar, value.month)] : null;
  // Normal dates leave AD unsaid.
  const short = calendar.preset === 'normal' && era.id === 'ad' ? '' : era.short;
  return [value.about ? 'about' : '', month && value.day ? String(value.day) : '', month?.name ?? '', String(value.year), short].filter(Boolean).join(' ');
}

// Reading written dates. Nothing is guessed: what isn't clearly a date comes back as a problem.

const ABOUT = /^(?:(?:about|circa|around|approximately)\s+|(?:ca\.|c\.|~)\s*|(?:ca|c)\s+(?=-?\d))/i;
const RANGE = /\s*(?:→|–|—)\s*|\s+(?:to|until|-)\s+/i;
const CLOCK = /\s+(?:at\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?(?:\s*\([^)]*\))?$/i;

function eraWords(calendar) {
  const words = calendar.eras.flatMap((era) => [era.name, era.short].filter(Boolean).map((word) => ({ word: plain(word), id: era.id })));
  if (calendar.preset === 'normal') words.push({ word: 'bce', id: 'bc' }, { word: 'ce', id: 'ad' });
  return words.sort((a, b) => b.word.length - a.word.length);
}

// The era written at the end of the text, or at its start, and what's left.
function takeEra(calendar, text) {
  const words = eraWords(calendar);
  // Dots are ignored in era names, so places in the shortened text are found again in the real one.
  const at = [];
  let bare = '';
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '.') continue;
    at.push(index);
    bare += text[index].toLowerCase();
  }
  for (const { word, id } of words) {
    if (bare.endsWith(word)) {
      const start = bare.length - word.length;
      if (start > 0 && /[\s\d,]/.test(bare[start - 1])) return { era: id, rest: text.slice(0, at[start]).replace(/[\s,]+$/, '') };
    }
    if (bare.startsWith(word) && /[\s]/.test(bare[word.length] ?? '')) return { era: id, rest: text.slice(at[word.length - 1] + 1).replace(/^[.\s,]+/, '') };
  }
  return { era: null, rest: text.replace(/\.$/, '') };
}

function monthNamed(calendar, name) {
  const wanted = plain(name);
  let found = calendar.months.find((month) => plain(month.name) === wanted);
  if (!found && calendar.preset === 'normal' && wanted.length >= 3) {
    const short = wanted === 'sept' ? 'sep' : wanted;
    if (short.length === 3) found = calendar.months.find((month) => month.name.toLowerCase().startsWith(short));
  }
  return found?.id ?? null;
}

// Year, month and day from what's left once "about" and the era are taken off, or null.
function readParts(calendar, text) {
  let found = /^(-?\d{1,9})$/.exec(text);
  if (found) return { year: Number(found[1]) };
  found = /^(-?\d{1,9})-(\d{1,2})-(\d{1,3})$/.exec(text);
  if (found) {
    const month = calendar.months[Number(found[2]) - 1];
    return month ? { year: Number(found[1]), month: month.id, day: Number(found[3]) } : null;
  }
  const month = (name, rest) => {
    const id = monthNamed(calendar, name);
    return id ? { ...rest, month: id } : null;
  };
  // "9 Frostmonth 212", "9th of Frostmonth, 212"
  found = /^(\d{1,3})(?:st|nd|rd|th)?\s+(?:of\s+)?([^\d,]+?),?\s+(-?\d{1,9})$/i.exec(text);
  if (found) return month(found[2], { year: Number(found[3]), day: Number(found[1]) });
  // "Frostmonth 9, 212". The comma, or a short day before a long year, is what says which number is which.
  found = /^([^\d,]+?)\s+(\d{1,3})(?:st|nd|rd|th)?(?:,\s*|\s+)(-?\d{1,9})$/i.exec(text);
  if (found) return month(found[1], { year: Number(found[3]), day: Number(found[2]) });
  // "Frostmonth 212"
  found = /^([^\d,]+?),?\s+(-?\d{1,9})$/.exec(text);
  if (found) return month(found[1], { year: Number(found[2]) });
  // 25/12/2026, only where one reading is possible.
  found = calendar.preset === 'normal' ? /^(\d{1,2})\/(\d{1,2})\/(\d{1,9})$/.exec(text) : null;
  if (found) {
    const [first, second] = [Number(found[1]), Number(found[2])];
    if (first > 12 && second <= 12) return { year: Number(found[3]), month: `m${second}`, day: first };
    if (second > 12 && first <= 12) return { year: Number(found[3]), month: `m${first}`, day: second };
    if (first === second && first <= 12) return { year: Number(found[3]), month: `m${first}`, day: second };
  }
  return null;
}

// One written date, with the era it named if it named one.
function readOne(calendar, written) {
  let text = written.trim();
  let about = false;
  const rough = ABOUT.exec(text);
  if (rough) {
    about = true;
    text = text.slice(rough[0].length);
  }
  if (calendar.preset === 'normal') text = text.replace(CLOCK, '');
  const { era, rest } = takeEra(calendar, text);
  const parts = readParts(calendar, rest.trim());
  return parts ? { era, parts: { ...parts, ...(about ? { about: true } : {}) } } : null;
}

function finish(calendar, read, era) {
  let chosen = read.era ?? era;
  if (!chosen && calendar.eras.length === 1) chosen = calendar.eras[0].id;
  if (!chosen && calendar.preset === 'normal' && read.parts.year > 0) chosen = 'ad';
  if (!chosen) return { problem: calendar.preset === 'normal' ? 'unread' : 'era' };
  try {
    return { date: cleanDate(calendar, { ...read.parts, era: chosen }) };
  } catch {
    return { problem: 'unread' };
  }
}

// "Span 3" or "the 3rd Span": the years that one covers, counting from the era's first year. So with a Span of ten years, Span 3 is
// years 21 to 30. Only units that come to whole years can be read.
function readUnit(calendar, written, era) {
  if (!calendar.units?.length) return null;
  let text = written.trim();
  const rough = ABOUT.exec(text);
  if (rough) text = text.slice(rough[0].length);
  const taken = takeEra(calendar, text);
  const rest = taken.rest.trim();
  const before = /^(?:the\s+)?(\d{1,9})(?:st|nd|rd|th)?\s+([^\d]+)$/i.exec(rest);
  const after = /^([^\d]+?)\s+(\d{1,9})$/.exec(rest);
  const [name, number] = before ? [before[2], Number(before[1])] : after ? [after[1], Number(after[2])] : [null, 0];
  if (!name || number < 1) return null;
  const years = unitYears(calendar, calendar.units.find((unit) => plain(unit.name) === plain(name)));
  if (years === null) return null;
  const chosen = taken.era ?? era ?? (calendar.eras.length === 1 ? calendar.eras[0].id : null);
  if (!chosen) return { problem: 'era' };
  const found = eraOf(calendar, chosen);
  if (!found) return null;
  const about = rough ? { about: true } : {};
  const first = (number - 1) * years + 1;
  const last = Math.min(number * years, found.last ?? Infinity);
  if (first > last || last > LIMITS.year) return null;
  // Where the years count down, the higher number comes first in time.
  const [from, to] = found.down ? [last, first] : [first, last];
  const date = { era: chosen, year: from, ...about };
  return from === to ? { date } : { date, until: { era: chosen, year: to, ...about } };
}

// Written words as { date } or { date, until } for a range, or { problem: 'unread' | 'era' }. `era` is the one a year with no
// era written belongs to, where the calendar has several and the author has said.
function parseDate(calendar, written, { era = null } = {}) {
  const text = String(written ?? '').replace(/\s+/g, ' ').trim();
  if (!calendar || !text || text.length > 120) return { problem: 'unread' };
  const whole = readOne(calendar, text);
  if (whole) return finish(calendar, whole, era);
  const unit = readUnit(calendar, text, era);
  if (unit) return unit;
  const ends = text.split(RANGE).filter((part) => part !== '');
  if (ends.length !== 2) return { problem: 'unread' };
  const [from, to] = ends.map((part) => readOne(calendar, part));
  if (!from || !to) return { problem: 'unread' };
  // "210 to 215 AF" gives both ends the era written once.
  const first = finish(calendar, from, from.era ?? to.era ?? era);
  const second = finish(calendar, to, to.era ?? from.era ?? era);
  if (first.problem || second.problem) return { problem: first.problem ?? second.problem };
  return { date: first.date, until: second.date };
}

// Order

// Where a date sits, as [era, year, month, day]. A part that isn't said is 0, so a year alone comes before any day in it.
function sortKey(calendar, date) {
  const at = calendar.eras.findIndex((era) => era.id === date.era);
  const down = calendar.eras[at]?.down;
  return [at, down ? -date.year : date.year, date.month ? monthAt(calendar, date.month) + 1 : 0, date.day ?? 0];
}

function compareKeys(a, b) {
  for (let at = 0; at < a.length; at += 1) {
    if (a[at] !== b[at]) return a[at] < b[at] ? -1 : 1;
  }
  return 0;
}

// The first and last moments a date could mean.
function span(calendar, date) {
  const [era, year, month, day] = sortKey(calendar, date);
  return {
    first: [era, year, month, day],
    last: [era, year, month || Infinity, day || Infinity],
  };
}

const isDate = (calendar, value) => Boolean(calendar) && isDateShape(value) && Boolean(eraOf(calendar, value.era));

// True only when there's no doubt that all of `a` comes before all of `b`. A rough date is always in doubt.
function certainlyBefore(calendar, a, b) {
  if (!isDate(calendar, a) || !isDate(calendar, b) || a.about || b.about) return false;
  return compareKeys(span(calendar, a).last, span(calendar, b).first) < 0;
}

// Whether `date` is at, or inside, what `wanted` says: any day of 212 is "in 212".
function within(calendar, date, wanted) {
  if (!isDate(calendar, date) || !isDate(calendar, wanted)) return false;
  return date.era === wanted.era && date.year === wanted.year
    && (!wanted.month || date.month === wanted.month) && (!wanted.day || date.day === wanted.day);
}

// An example in this calendar's own words, for where a date is typed.
function example(calendar) {
  if (!calendar) return '';
  if (calendar.preset === 'normal') return '9 March 2026';
  const era = calendar.eras.at(-1);
  return formatDate(calendar, { era: era.id, year: era.last !== null && era.last !== undefined ? Math.min(212, era.last) : 212 });
}

module.exports = {
  LIMITS,
  NORMAL,
  adoptIds,
  unitYears,
  certainlyBefore,
  cleanCalendar,
  cleanDate,
  compareKeys,
  daysIn,
  eraOf,
  example,
  formatDate,
  isDate,
  isDateShape,
  parseDate,
  readCalendar,
  sortKey,
  span,
  within,
};
