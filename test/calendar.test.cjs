'use strict';
// The calendar and story dates (3.14): eras, negative years, months, written dates, order, and what can't be taken away once
// dates use it. Everything here is made up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { exportRecords } = require('../src/main/export/records');
const {
  NORMAL,
  certainlyBefore,
  cleanCalendar,
  cleanDate,
  compareKeys,
  formatDate,
  parseDate,
  readCalendar,
  sortKey,
} = require('../src/shared/calendar');
const { applyView, cleanValues, matches, showValue } = require('../src/shared/records');

const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-calendar-'));
  tempDirs.push(dir);
  const space = new Workspace(new Library(path.join(dir, 'library')));
  workspaces.push(space);
  const { id, outline } = space.createProject('A Book');
  return { space, id, dir, records: space.records, bookId: outline.children[0].id };
}

// Two eras around a founding, with two months.
const OWN = {
  preset: 'own',
  eras: [
    { id: 'bf', name: 'Before the Founding', short: 'BF', down: true },
    { id: 'af', name: 'After the Founding', short: 'AF' },
  ],
  months: [
    { id: 'frost', name: 'Frostmonth', days: 40 },
    { id: 'thaw', name: 'Thawmonth', days: 30 },
  ],
};
const own = () => readCalendar(cleanCalendar(OWN));
const af = (year, month, day) => ({ era: 'af', year, ...(month ? { month } : {}), ...(day ? { day } : {}) });
const bf = (year) => ({ era: 'bf', year });

test('a calendar keeps its eras and months, and refuses names that can’t be told apart', () => {
  const kept = cleanCalendar(OWN);
  assert.deepEqual(kept.eras.map((era) => [era.id, era.short, era.down]), [['bf', 'BF', true], ['af', 'AF', false]]);
  assert.deepEqual(cleanCalendar({ preset: 'normal', eras: 'ignored' }), { preset: 'normal' });
  // One era can have no name at all: its years are just numbers.
  const epoch = readCalendar(cleanCalendar({ preset: 'own', eras: [{}] }));
  assert.equal(formatDate(epoch, { era: epoch.eras[0].id, year: -40 }), '-40');
  assert.throws(() => cleanCalendar({ preset: 'own', eras: [] }), /at least one era/);
  assert.throws(() => cleanCalendar({ preset: 'own', eras: [{ name: 'Dawn' }, {}] }), /Era 2 needs a name/);
  assert.throws(() => cleanCalendar({ preset: 'own', eras: [{ name: 'Dawn' }, { name: 'dawn' }] }), /Two things/);
  assert.throws(() => cleanCalendar({ ...OWN, months: [{ name: 'AF', days: 3 }] }), /Two things/);
  assert.throws(() => cleanCalendar({ ...OWN, months: [{ name: 'Month 2', days: 3 }] }), /digits/);
  assert.throws(() => cleanCalendar({ ...OWN, months: [{ name: 'About', days: 3 }] }), /means something else/);
  assert.throws(() => cleanCalendar({ ...OWN, months: [{ name: 'Rime', days: 0 }] }), /number of days/);
});

test('a date has to fit the calendar', () => {
  const calendar = own();
  assert.deepEqual(cleanDate(calendar, { ...af(212, 'frost', 40), extra: 1, about: false }), af(212, 'frost', 40));
  assert.throws(() => cleanDate(calendar, af(212, 'thaw', 31)), /has 30 days/);
  assert.throws(() => cleanDate(calendar, { era: 'af', year: 1, day: 3 }), /day but no month/);
  assert.throws(() => cleanDate(calendar, { era: 'gone', year: 1 }), /era the calendar doesn’t have/);
  assert.throws(() => cleanDate(calendar, { era: 'af', year: 1.5 }), /has to be a date/);
  assert.throws(() => cleanDate(null, af(1)), /calendar first/);
  assert.deepEqual(cleanDate(NORMAL, { era: 'ad', year: 2028, month: 'm2', day: 29 }), { era: 'ad', year: 2028, month: 'm2', day: 29 });
  assert.throws(() => cleanDate(NORMAL, { era: 'ad', year: 2100, month: 'm2', day: 29 }), /28 days/);
  // 5 BC is the astronomical year -4, a leap year.
  assert.equal(cleanDate(NORMAL, { era: 'bc', year: 5, month: 'm2', day: 29 }).day, 29);
  assert.throws(() => cleanDate(NORMAL, { era: 'ad', year: 0 }), /start at year 1/);
  const ending = readCalendar(cleanCalendar({ preset: 'own', eras: [{ id: 'a', name: 'First', last: 300 }, { id: 'b', name: 'Second' }] }));
  assert.throws(() => cleanDate(ending, { era: 'a', year: 301 }), /ends with year 300/);
});

test('written dates are read in the forms the app writes and the forms people write', () => {
  const calendar = own();
  const read = (text, options) => parseDate(calendar, text, options);
  assert.deepEqual(read('212 AF').date, af(212));
  assert.deepEqual(read('AF 212').date, af(212));
  assert.deepEqual(read('212 After the Founding').date, af(212));
  assert.deepEqual(read('-40 AF').date, af(-40));
  assert.deepEqual(read('12 B.F.').date, bf(12));
  assert.deepEqual(read('Frostmonth 212 AF').date, af(212, 'frost'));
  assert.deepEqual(read('9 Frostmonth 212 AF').date, af(212, 'frost', 9));
  assert.deepEqual(read('9th of Frostmonth, 212 AF').date, af(212, 'frost', 9));
  assert.deepEqual(read('Frostmonth 9, 212 AF').date, af(212, 'frost', 9));
  assert.deepEqual(read('212-02-09 AF').date, af(212, 'thaw', 9));
  assert.deepEqual(read('about 212 AF').date, { ...af(212), about: true });
  assert.deepEqual(read('c. 212 AF').date, { ...af(212), about: true });
  assert.deepEqual(read('210 to 215 AF'), { date: af(210), until: af(215) });
  assert.deepEqual(read('210–215 AF'), { date: af(210), until: af(215) });
  assert.deepEqual(read('12 BF → 3 AF'), { date: bf(12), until: af(3) });
  // A year with no era is only read once the author has said which era those are.
  assert.deepEqual(read('212'), { problem: 'era' });
  assert.deepEqual(read('212', { era: 'af' }).date, af(212));
  assert.deepEqual(read('210 to 215'), { problem: 'era' });
  for (const words of ['', 'the year of the flood', 'late summer', '212-215', 'Hailmonth 3 AF', '31 Thawmonth 212 AF', '212 AF or so']) {
    assert.deepEqual(read(words), { problem: 'unread' }, words);
  }
  // One era needs nothing said.
  const epoch = readCalendar(cleanCalendar({ preset: 'own', eras: [{ id: 'y' }] }));
  assert.deepEqual(parseDate(epoch, '-40').date, { era: 'y', year: -40 });
  assert.deepEqual(parseDate(epoch, '-40 to -12'), { date: { era: 'y', year: -40 }, until: { era: 'y', year: -12 } });
});

test('normal dates read real months, BC, and a day written with figures only when it can mean one thing', () => {
  const day = { era: 'ad', year: 2026, month: 'm3', day: 9 };
  for (const words of ['9 March 2026', 'March 9, 2026', 'Mar 9, 2026', '2026-03-09', 'March 9, 2026 10:00 AM', 'March 9, 2026 AD', '9 March 2026 CE']) {
    assert.deepEqual(parseDate(NORMAL, words).date, day, words);
  }
  assert.deepEqual(parseDate(NORMAL, '44 BC').date, { era: 'bc', year: 44 });
  assert.deepEqual(parseDate(NORMAL, '44 BCE').date, { era: 'bc', year: 44 });
  assert.deepEqual(parseDate(NORMAL, '25/12/2026').date, { era: 'ad', year: 2026, month: 'm12', day: 25 });
  assert.deepEqual(parseDate(NORMAL, '12/25/2026').date, { era: 'ad', year: 2026, month: 'm12', day: 25 });
  assert.deepEqual(parseDate(NORMAL, '03/09/2026'), { problem: 'unread' }, 'March or September, and it isn’t guessed');
  assert.deepEqual(parseDate(NORMAL, 'March 9, 2026 → March 12, 2026'), { date: day, until: { ...day, day: 12 } });
});

test('what’s written is read back as the same date', () => {
  for (const [calendar, dates] of [
    [own(), [af(212), af(-3, 'thaw'), bf(12), af(212, 'frost', 9), { ...af(5), about: true }]],
    [NORMAL, [{ era: 'ad', year: 33 }, { era: 'bc', year: 44, month: 'm3', day: 15 }, { era: 'ad', year: 2026, month: 'm12' }]],
  ]) {
    for (const date of dates) assert.deepEqual(parseDate(calendar, formatDate(calendar, date)).date, date, formatDate(calendar, date));
  }
});

test('order runs through the eras, with an era that counts down running backwards', () => {
  const calendar = own();
  const dates = [af(212, 'frost', 9), af(-5), bf(1), af(212), bf(40), af(0), af(212, 'frost'), af(212, 'thaw', 1)];
  const sorted = [...dates].sort((a, b) => compareKeys(sortKey(calendar, a), sortKey(calendar, b)));
  assert.deepEqual(sorted.map((date) => formatDate(calendar, date)), ['40 BF', '1 BF', '-5 AF', '0 AF', '212 AF', 'Frostmonth 212 AF', '9 Frostmonth 212 AF', '1 Thawmonth 212 AF']);
});

test('a date is before another only when there’s no doubt', () => {
  const calendar = own();
  assert.ok(certainlyBefore(calendar, af(211), af(212, 'frost', 1)));
  assert.ok(certainlyBefore(calendar, bf(1), af(1)));
  assert.ok(certainlyBefore(calendar, af(212, 'frost', 1), af(212, 'frost', 2)));
  assert.ok(!certainlyBefore(calendar, af(212), af(212, 'thaw', 3)), 'the year holds the day');
  assert.ok(!certainlyBefore(calendar, af(212, 'frost'), af(212, 'frost', 30)));
  assert.ok(!certainlyBefore(calendar, af(212, 'frost', 2), af(212, 'frost', 2)));
  assert.ok(!certainlyBefore(calendar, { ...af(100), about: true }, af(212)), 'a rough date is always in doubt');
  assert.ok(!certainlyBefore(calendar, 'once', af(212)));
});

test('story dates and series fields hold their values, and words from before are never lost', () => {
  const calendar = own();
  const type = { fields: [{ id: 'when', name: 'When', kind: 'storydate' }, { id: 'in', name: 'In', kind: 'series' }, { id: 'note', name: 'Note', kind: 'text' }] };
  assert.deepEqual(cleanValues(type, { when: af(212), in: ['a', 'a', 'b', 3] }, calendar), { when: af(212), in: ['a', 'b'] });
  assert.throws(() => cleanValues(type, { when: af(212) }), /calendar first/);
  assert.deepEqual(cleanValues(type, { when: '212 AF' }, calendar), { when: af(212) });
  assert.deepEqual(cleanValues(type, { when: 'after the flood' }, calendar), { when: 'after the flood' });
  assert.deepEqual(cleanValues(type, { note: af(212) }, calendar), { note: '212 AF' });
  assert.equal(showValue(type.fields[0], af(212), undefined, calendar), '212 AF');
  assert.equal(showValue(type.fields[1], ['a'], () => 'The Salt Road'), 'The Salt Road');
});

test('a view sorts and filters story dates in story order', () => {
  const calendar = own();
  const type = { fields: [{ id: 'when', name: 'When', kind: 'storydate' }], numbering: null };
  const records = [['Later', af(300)], ['Unsaid', undefined], ['Early', bf(9)], ['Middle', af(212, 'frost', 2)]].map(([title, when]) => ({ id: title, title, values: when ? { when } : {} }));
  const order = (view) => applyView(view, [...records], type, undefined, calendar).map((record) => record.title);
  assert.deepEqual(order({ sort: { field: 'when', direction: 'up' } }), ['Early', 'Middle', 'Later', 'Unsaid']);
  assert.deepEqual(order({ sort: { field: 'when', direction: 'down' } }), ['Later', 'Middle', 'Early', 'Unsaid']);
  assert.deepEqual(order({ filters: [{ field: 'when', test: 'before', value: '212 AF' }] }), ['Early']);
  assert.deepEqual(order({ filters: [{ field: 'when', test: 'after', value: '212 AF' }] }), ['Later']);
  assert.deepEqual(order({ filters: [{ field: 'when', test: 'is', value: '212 AF' }] }), ['Middle']);
  assert.ok(matches('frostmonth', records[3], type, undefined, calendar));
});

test('a project has one calendar, kept like everything else, and out of the outline', () => {
  const { space, records, id } = project();
  assert.equal(records.calendar(), null);
  records.saveCalendar(OWN);
  records.saveCalendar({ ...OWN, months: [...OWN.months, { name: 'Rainmonth', days: 31 }] });
  assert.equal(records.calendar().months.length, 3);
  assert.equal(space.project.itemsOfKind('calendar').length, 1);
  assert.ok(!space.outline().children.some((node) => node.kind === 'calendar'));
  assert.throws(() => space.trashItem(space.project.calendarItem().id), /Trash/);
  space.closeProject();
  space.openProject(id);
  assert.equal(space.records.calendar().eras[1].short, 'AF');
});

test('what dates use can’t be taken away from the calendar, wherever the dates are', () => {
  const { records, space, bookId } = project();
  records.saveCalendar(OWN);
  const type = records.createType({ title: 'Event', fields: [{ name: 'When', kind: 'storydate' }, { name: 'In', kind: 'series' }], versioning: true });
  const [when, inside] = type.fields;
  const record = records.create({ typeId: type.id, title: 'The flood', values: { [when.id]: af(212, 'frost', 35), [inside.id]: [bookId, 'nothing'] } });
  assert.deepEqual(record.values[inside.id], [bookId], 'a series or book that isn’t there is dropped');
  assert.equal(records.list(type.id).targets[bookId].title, space.project.getItem(bookId).title);
  // Renaming and reordering are free.
  records.saveCalendar({ ...OWN, eras: [OWN.eras[0], { ...OWN.eras[1], short: 'SF', name: 'Since the Founding' }] });
  assert.equal(showValue(when, records.get(record.id).record.values[when.id], undefined, records.calendar()), '35 Frostmonth 212 SF');
  const without = { ...OWN, eras: [OWN.eras[0]] };
  assert.throws(() => records.saveCalendar(without), /1 date uses the era/);
  assert.throws(() => records.saveCalendar({ ...OWN, months: [OWN.months[1]] }), /uses the month “Frostmonth”/);
  assert.throws(() => records.saveCalendar({ ...OWN, months: [{ ...OWN.months[0], days: 30 }, OWN.months[1]] }), /day 35/);
  assert.throws(() => records.saveCalendar({ ...OWN, eras: [OWN.eras[0], { ...OWN.eras[1], last: 100 }] }), /year 212/);
  assert.throws(() => records.saveCalendar({ preset: 'normal' }), /can’t be swapped/);
  // In the Trash, and in a frozen version, still counts.
  records.freeze({ id: record.id, bookId });
  records.save({ id: record.id, values: {} });
  space.trashItem(record.id);
  assert.throws(() => records.saveCalendar(without), /1 date uses the era/);
});

test('story dates leave in the calendar’s words, with the calendar beside them', () => {
  const { records, space, dir, bookId } = project();
  records.saveCalendar(OWN);
  const type = records.createType({ title: 'Event', fields: [{ name: 'When', kind: 'storydate' }, { name: 'In', kind: 'series' }] });
  const [when, inside] = type.fields;
  records.create({ typeId: type.id, title: 'The flood', values: { [when.id]: af(212, 'frost', 9), [inside.id]: [bookId] } });
  const out = path.join(dir, 'out');
  exportRecords(space.project, out);
  const title = space.project.getItem(bookId).title;
  assert.match(fs.readFileSync(path.join(out, 'Records', 'Event', 'The flood.md'), 'utf8'), new RegExp(`\\*\\*When:\\*\\* 9 Frostmonth 212 AF\\n\\*\\*In:\\*\\* ${title}`));
  assert.match(fs.readFileSync(path.join(out, 'Records', 'Event.csv'), 'utf8'), /"The flood","9 Frostmonth 212 AF"/);
  assert.match(fs.readFileSync(path.join(out, 'Records', 'Calendar.md'), 'utf8'), /Before the Founding \(BF\): counts down[\s\S]*Frostmonth: 40 days/);
  const { pages } = records.printPages({ typeId: type.id });
  assert.equal(pages[0].fields[0].text, '9 Frostmonth 212 AF');
});

test('a project once opened here can’t be opened by 3.13, which would drop story dates', () => {
  const { space } = project();
  assert.ok(space.project.db.pragma('user_version', { simple: true }) >= 10);
});

test('units of the writer’s own, and a calendar in a file', () => {
  const { Calendars, fileText, parseText } = require('../src/main/calendars');
  const { adoptIds, cleanCalendar, parseDate, readCalendar } = require('../src/shared/calendar');
  const input = {
    preset: 'own',
    name: 'Tides',
    eras: [{ id: 'e1', name: 'Before', short: 'BF', down: true }, { id: 'e2', name: 'After', short: 'AF', down: false }],
    units: [{ id: 'u1', name: 'Span', count: 10, of: 'year' }, { name: 'Age', count: 5, of: 'Span' }, { name: 'Watch', count: 4, of: 'day' }],
  };
  const calendar = readCalendar(cleanCalendar(input));
  assert.deepEqual(parseDate(calendar, 'Span 3 AF'), { date: { era: 'e2', year: 21 }, until: { era: 'e2', year: 30 } });
  assert.deepEqual(parseDate(calendar, 'the 2nd Age AF'), { date: { era: 'e2', year: 51 }, until: { era: 'e2', year: 100 } });
  assert.deepEqual(parseDate(calendar, 'Span 1 BF'), { date: { era: 'e1', year: 10 }, until: { era: 'e1', year: 1 } });
  assert.equal(parseDate(calendar, 'Span 3').problem, 'era');
  assert.equal(parseDate(calendar, 'Watch 3 AF').problem, 'unread', 'a unit of days can’t be placed');
  assert.throws(() => cleanCalendar({ ...input, units: [{ name: 'Years', count: 2, of: 'year' }] }), /can’t be called/);
  assert.throws(() => cleanCalendar({ ...input, units: [{ name: 'Span', count: 2, of: 'Age' }] }), /has to equal/);

  const back = parseText(fileText(input));
  assert.equal(back.name, 'Tides');
  assert.equal(back.units.length, 3);
  assert.equal(back.units[1].of, 'u1');
  assert.throws(() => parseText('{"eras": []}'), /isn’t a calendar file/);
  assert.throws(() => fileText({ preset: 'normal' }), /built in/);

  const theirs = cleanCalendar({ ...input, eras: [{ name: 'Before', short: 'BF', down: true }, { name: 'After', short: 'AF' }] });
  assert.deepEqual(adoptIds(calendar, theirs).eras.map((era) => era.id), ['e1', 'e2'], 'dates already written keep their eras');

  const dir = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'rtst-cal-'));
  const kept = new Calendars(require('node:path').join(dir, 'calendars.json'));
  kept.keep(input);
  kept.keep({ ...input, units: [] });
  assert.deepEqual(kept.list().map((item) => [item.name, item.units]), [['Tides', undefined]]);
  assert.deepEqual(kept.forget('Tides'), []);
  require('node:fs').rmSync(dir, { recursive: true, force: true });
});
