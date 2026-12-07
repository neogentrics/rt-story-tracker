const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { cleanCalendar, NORMAL } = require('../src/shared/calendar');
const { clashesFor, filterEvents, findClashes, lanes, lineColumns, orderEvents, yearsBetween } = require('../src/shared/timeline');

const calendar = NORMAL;
const on = (year, month, day, about) => ({ era: 'ad', year, ...(month ? { month: `m${month}` } : {}), ...(day ? { day } : {}), ...(about ? { about: true } : {}) });
const event = (id, when, more = {}) => ({ id, title: id, when, after: [], where: [], who: [], series: [], meant: [], ...more });
const world = (events, more = {}) => ({ calendar, events, places: [], people: [], names: {}, series: [], ...more });
const rules = (data) => findClashes(data).map((clash) => clash.rule).sort();

test('story order is by date, then by After, then by name', () => {
  const { dated, undated } = orderEvents(calendar, [
    event('c', on(5)),
    event('b', on(5), { after: ['c'] }),
    event('a', on(5, 2)),
    event('z', on(1)),
    event('u2', undefined, { after: ['u1'] }),
    event('u1', 'some time later'),
  ]);
  assert.deepStrictEqual(dated.map((one) => one.id), ['z', 'c', 'b', 'a']);
  assert.deepStrictEqual(undated.map((one) => one.id), ['u1', 'u2']);
});

test('a filter by series takes its books, and by place takes what is inside it', () => {
  const data = world(
    [event('one', on(1), { series: ['book'], where: ['room'] }), event('two', on(2), { series: ['other'], who: ['p'] })],
    { series: [{ id: 'saga' }, { id: 'book', seriesId: 'saga' }, { id: 'other' }], places: [{ id: 'town' }, { id: 'room', inside: 'town' }] },
  );
  assert.deepStrictEqual(filterEvents(data, { series: 'saga' }).map((one) => one.id), ['one']);
  assert.deepStrictEqual(filterEvents(data, { place: 'town' }).map((one) => one.id), ['one']);
  assert.deepStrictEqual(filterEvents(data, { who: 'p' }).map((one) => one.id), ['two']);
  assert.strictEqual(filterEvents(data, {}).length, 2);
});

test('the line has a row for each series and each book in none, and an event in two is in both', () => {
  const series = [{ id: 'saga', title: 'Saga' }, { id: 'inSaga', title: 'One', seriesId: 'saga' }, { id: 'alone', title: 'Alone' }, { id: 'unused', title: 'Unused' }];
  const rows = lanes(series, [event('a', on(1), { series: ['inSaga', 'alone'] }), event('b', on(2))]);
  assert.deepStrictEqual(rows.map((row) => [row.title, row.events.map((one) => one.id)]), [['Saga', ['a']], ['Alone', ['a']], ['No series', ['b']]]);
});

test('further apart in time is further apart on the line, and an unknown gap is marked', () => {
  const own = cleanCalendar({
    preset: 'own',
    eras: [{ id: 'old', name: 'Old' }, { id: 'new', name: 'New' }],
    months: [],
  });
  const dates = [{ era: 'old', year: 1 }, { era: 'old', year: 2 }, { era: 'old', year: 900 }, { era: 'new', year: 1 }];
  const line = lineColumns(own, dates.map((when, at) => event(`e${at}`, when)));
  const gaps = line.columns.slice(1).map((column, at) => column.x - line.columns[at].x);
  assert.ok(gaps[0] > 1 && gaps[1] > gaps[0] && gaps[1] <= 2.5, String(gaps));
  assert.deepStrictEqual(line.columns.map((column) => column.broken), [false, false, false, true]);
  assert.deepStrictEqual(line.eras.map((era) => era.name), ['Old', 'New']);
  // Counting down, or an era with a last year, says how long the gap is.
  assert.strictEqual(yearsBetween(NORMAL, { era: 'bc', year: 3 }, { era: 'ad', year: 4 }), 7);
  const ended = cleanCalendar({ preset: 'own', eras: [{ id: 'old', name: 'Old', last: 100 }, { id: 'new', name: 'New' }], months: [] });
  assert.strictEqual(yearsBetween(ended, { era: 'old', year: 90 }, { era: 'new', year: 5 }), 15);
});

test('someone in an event after dying or before being born is a clash, only when it is certain', () => {
  const people = [{ id: 'p', title: 'Pim', born: on(100), died: on(200) }];
  const data = (when, until) => world([event('e', when, { who: ['p'], until })], { people });
  assert.deepStrictEqual(rules(data(on(201))), ['dead']);
  assert.deepStrictEqual(rules(data(on(99))), ['unborn']);
  // The same year, either could be first. A rough date is always in doubt. No date is never a clash.
  assert.deepStrictEqual(rules(data(on(200))), []);
  assert.deepStrictEqual(rules(data(on(300, 0, 0, true))), []);
  assert.deepStrictEqual(rules(data(undefined)), []);
  // Something that lasts into their life isn't before they were born.
  assert.deepStrictEqual(rules(data(on(90), on(110))), []);
});

test('events out of order, ending before they start, or going round in a circle', () => {
  assert.deepStrictEqual(rules(world([event('a', on(1), { after: ['b'] }), event('b', on(2))])), ['order']);
  assert.deepStrictEqual(rules(world([event('a', on(5), { until: on(4) })])), ['ends-first']);
  const loop = world([event('a', undefined, { after: ['c'] }), event('b', undefined, { after: ['a'] }), event('c', undefined, { after: ['b'] }), event('d', undefined, { after: ['a'] })]);
  const found = findClashes(loop);
  assert.deepStrictEqual(found.map((clash) => [clash.rule, clash.events]), [['circle', ['a', 'b', 'c']]]);
  assert.deepStrictEqual(rules(world([event('a', undefined, { after: ['a'] })])), ['circle']);
  // A very long chain is fine.
  const chain = Array.from({ length: 20000 }, (_, at) => event(`n${at}`, undefined, { after: at ? [`n${at - 1}`] : [] }));
  assert.deepStrictEqual(findClashes(world(chain)), []);
});

test('two places on the same day clash unless one is inside the other', () => {
  const places = [{ id: 'town', title: 'Town' }, { id: 'inn', title: 'Inn', inside: 'town' }, { id: 'far', title: 'Far' }];
  const data = (a, b, whenB = on(5, 3, 2)) => world([event('a', on(5, 3, 2), { who: ['p'], where: [a] }), event('b', whenB, { who: ['p'], where: [b] })], { places, names: { p: 'Pim' } });
  assert.deepStrictEqual(rules(data('town', 'far')), ['two-places']);
  assert.match(findClashes(data('town', 'far'))[0].text, /^Pim is at Town/);
  assert.deepStrictEqual(rules(data('town', 'inn')), []);
  assert.deepStrictEqual(rules(data('inn', 'inn')), []);
  assert.deepStrictEqual(rules(data('town', 'far', on(5, 3, 3))), []);
  // To the month isn't to the day.
  assert.deepStrictEqual(rules(data('town', 'far', on(5, 3))), []);
});

test('a place used before it was founded or after it was destroyed', () => {
  const places = [{ id: 'keep', title: 'Keep', founded: on(100), destroyed: on(200) }];
  const data = (when) => world([event('e', when, { where: ['keep'] })], { places });
  assert.deepStrictEqual(rules(data(on(50))), ['before-founded']);
  assert.deepStrictEqual(rules(data(on(250))), ['after-destroyed']);
  assert.deepStrictEqual(rules(data(on(150))), []);
});

test('a clash said to be meant is hidden, and comes back when a date changes', () => {
  const people = [{ id: 'p', title: 'Pim', died: on(200) }];
  const data = world([event('e', on(201), { who: ['p'] })], { people });
  const [clash] = findClashes(data);
  data.events[0].meant = [clash.key];
  assert.deepStrictEqual(clashesFor(data).open, []);
  assert.strictEqual(clashesFor(data).meant.length, 1);
  data.events[0].when = on(202);
  assert.strictEqual(clashesFor(data).open.length, 1);
});

test('the app gives the timeline its events, marks records, and keeps what was meant', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-timeline-'));
  const workspace = new Workspace(new Library(path.join(dir, 'library')));
  try {
    workspace.createProject('Made up');
    const records = workspace.records;
    records.saveCalendar({ preset: 'normal' });
    records.setUpTimeline();
    const type = records.createType({ title: 'Person', fields: [{ id: 'f_born', name: 'Born', kind: 'storydate' }, { id: 'f_died', name: 'Died', kind: 'storydate' }], roles: { born: 'f_born', died: 'f_died' } });
    const pim = records.create({ typeId: type.id, title: 'Pim', values: { f_died: on(200) } });
    const events = records.overview().types.find((one) => one.title === 'Event');
    const made = records.create({ typeId: events.id, title: 'The feast', values: { [events.roles.when]: on(201), [events.roles.who]: [pim.id] } });
    let data = records.timeline();
    assert.deepStrictEqual(data.events.map((one) => one.title), ['The feast']);
    assert.strictEqual(data.names[pim.id], 'Pim');
    const [clash] = records.get(made.id).clashes;
    assert.strictEqual(clash.rule, 'dead');
    assert.strictEqual(records.get(pim.id).clashes.length, 1);

    // A locked record asks first.
    records.save({ id: made.id, locked: true });
    assert.throws(() => records.meanClash({ key: clash.key, meant: true }), /^Error: Canon lock/);
    records.meanClash({ key: clash.key, meant: true, confirmLocked: true });
    assert.strictEqual(records.get(made.id).clashes[0].meant, true);
    // Saving the record keeps what was said.
    records.save({ id: made.id, title: 'The great feast', confirmLocked: true });
    assert.strictEqual(records.get(made.id).clashes[0].meant, true);
    records.meanClash({ key: clash.key, meant: false, confirmLocked: true });
    assert.strictEqual(records.get(made.id).clashes[0].meant, undefined);

    // Someone in the Trash isn't on the timeline.
    workspace.trashItem(pim.id);
    data = records.timeline();
    assert.deepStrictEqual(data.events[0].who, []);
    assert.deepStrictEqual(records.get(made.id).clashes, []);
  } finally {
    workspace.closeProject();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
