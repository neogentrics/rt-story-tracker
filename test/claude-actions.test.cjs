// What Claude can do in the app besides reading and writing text (claude/actions.js, issue 152), on a made-up project.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { ClaudeAccess } = require('../src/main/claude/access');
const { Changes } = require('../src/main/claude/changes');
const { createTools } = require('../src/main/claude/tools');
const { Backups } = require('../src/main/backups');
const { Security } = require('../src/main/security');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { cleanSettings } = require('../src/shared/themes');

function setting(t, { level = 'write', press = { installed: true, linked: true }, send } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-actions-'));
  const space = new Workspace(new Library(path.join(dir, 'library')));
  space.createProject('Made Up');
  const access = new ClaudeAccess(path.join(dir, 'claude.json'));
  access.setOn(true);
  access.setLevel(space, level);
  const changes = new Changes(() => space);
  const asked = [];
  const sent = [];
  const call = createTools({
    space: () => space,
    access,
    changes,
    hold: async () => () => {},
    tell: () => {},
    waitMs: 20,
    app: {
      pressApp: async () => press,
      sendToPress: send ?? (async (input) => {
        sent.push(input.id);
        return { sent: true, how: 'link', opened: true };
      }),
      openInReader: async () => {},
      backupNow: () => {},
      exportFolder: () => path.join(dir, 'exports'),
      window: (request) => Boolean(asked.push(request)),
    },
  });
  t.after(() => {
    space.closeProject();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 });
  });
  const bookId = space.outline().children.find((node) => node.kind === 'book').id;
  const titles = (node) => [node.title, ...node.children.flatMap(titles)];
  return { dir, space, access, changes, call, asked, sent, bookId, titles: () => titles(space.outline()) };
}

const chapterIn = async (at, text = 'The keeper lit the lamp.') => (await at.call('add_chapter', { book_id: at.bookId, title: 'Arrival', text })).id;

test('a book is sent to RT Press only after the writer has said it’s finished', async (t) => {
  const at = setting(t);
  await chapterIn(at);
  const asked = await at.call('send_to_press', { book_id: at.bookId });
  assert.equal(asked.ask, 'Have you finished the book, and is it ready to be sent?');
  assert.equal(asked.chapters, 2, "its first chapter and this one");
  assert.equal(at.sent.length, 0);
  for (const confirmed of ['yes', 1, false]) await at.call('send_to_press', { book_id: at.bookId, confirmed });
  assert.equal(at.sent.length, 0, 'only true counts');
  await at.call('send_to_press', { book_id: at.bookId, confirmed: true });
  assert.deepEqual(at.sent, [at.bookId]);
});

test('sending returns at once while RT Press is still asking, and says later how it went', async (t) => {
  let answer;
  const at = setting(t, { send: () => new Promise((resolve) => { answer = resolve; }) });
  await chapterIn(at);
  const out = await at.call('send_to_press', { book_id: at.bookId, confirmed: true });
  assert.match(out.outcome, /asking/);
  assert.equal((await at.call('press_status', {})).last_send.state, 'waiting');
  await assert.rejects(at.call('send_to_press', { book_id: at.bookId, confirmed: true }), /still waiting/);
  answer({ sent: false, reason: 'declined', message: 'RT Press didn’t open the book. Nothing was sent.' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await at.call('press_status', {})).last_send.state, 'not sent');
});

test('rename and move are made, listed and put back', async (t) => {
  const at = setting(t);
  const series = (await at.call('add_series', { title: 'A Series' })).id;
  await at.call('rename', { id: at.bookId, title: 'The Lantern Book' });
  await at.call('move', { id: at.bookId, into_id: series });
  assert.equal(at.space.open().getItem(at.bookId).parentId, series);
  const { changes } = await at.call('list_changes', {});
  for (const what of ['moved', 'renamed']) await at.call('undo_change', { change_id: changes.find((change) => change.what === what).id });
  assert.equal(at.space.open().getItem(at.bookId).parentId, at.space.open().id);
  assert.ok(at.titles().includes('Made Up'));
  await assert.rejects(at.call('undo_change', { change_id: changes.find((change) => change.what === 'added-item').id }), /Trash/);
  await assert.rejects(at.call('move', { id: series, into_id: at.bookId }), /can’t go into/);
});

test('words replaced everywhere can each be put back', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at, 'The keeper lit the lamp. The keeper waited.');
  const out = await at.call('replace_all', { find: 'keeper', replace_with: 'warden' });
  assert.equal(out.places, 2);
  assert.match((await at.call('read_chapter', { chapter_id: chapter })).text, /warden waited/);
  const change = (await at.call('list_changes', {})).changes.find((one) => one.what === 'chapter');
  await at.call('undo_change', { change_id: change.id });
  assert.match((await at.call('read_chapter', { chapter_id: chapter })).text, /keeper waited/);
});

test('the catalog is kept: status, details, to-dos, done, comments and ideas', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at);
  await at.call('set_book_status', { book_id: at.bookId, status: 'Revising' });
  await at.call('set_book_details', { book_id: at.bookId, details: { author: 'A Writer' } });
  const todo = await at.call('add_todo', { text: 'Check the ending', book_id: at.bookId });
  await at.call('tick_todo', { todo_id: todo.id, book_id: at.bookId });
  await at.call('mark_chapter_done', { chapter_id: chapter });
  await at.call('add_comment', { chapter_id: chapter, text: 'Bookmark: the lamp' });
  await at.call('jot_idea', { text: 'A light that answers back' });
  const [book] = (await at.call('get_catalog', {})).books;
  assert.equal(book.status, 'revising');
  assert.equal(book.todos[0].done, true);
  assert.equal((await at.call('get_book_details', { book_id: at.bookId })).details.author, 'A Writer');
  assert.equal((await at.call('list_bookmarks', {})).bookmarks.length, 1);
});

test('exports are written to the exports folder and never over an earlier one', async (t) => {
  const at = setting(t);
  await chapterIn(at);
  const first = await at.call('export_book', { id: at.bookId, format: 'md' });
  const second = await at.call('export_book', { id: at.bookId, format: 'md' });
  assert.notEqual(first.file, second.file);
  await at.call('export_universe_bible', {});
  await at.call('export_everything', {});
  assert.equal(fs.readdirSync(path.join(at.dir, 'exports')).length, 4);
  await assert.rejects(at.call('export_book', { id: at.bookId, format: '../x' }), /format is one of/);
});

test('the window is asked to show a chapter and to read it aloud', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at);
  await at.call('show', { id: chapter });
  await at.call('read_aloud', { chapter_id: chapter });
  await at.call('stop_reading_aloud', {});
  assert.deepEqual(at.asked.map((request) => request.do), ['show', 'read', 'stop']);
});

test('Suggest sends and exports but changes nothing, and Read only does neither', async (t) => {
  const at = setting(t);
  await chapterIn(at);
  at.access.setLevel(at.space, 'suggest');
  await at.call('export_book', { id: at.bookId, format: 'md' });
  await at.call('send_to_press', { book_id: at.bookId, confirmed: true });
  for (const [name, params] of [['rename', { id: at.bookId, title: 'No' }], ['add_book', { title: 'No' }], ['replace_all', { find: 'a', replace_with: 'b' }]]) {
    await assert.rejects(at.call(name, params), /Read and write/, name);
  }
  at.access.setLevel(at.space, 'read');
  await assert.rejects(at.call('export_book', { id: at.bookId, format: 'md' }), /only read/);
  await assert.rejects(at.call('send_to_press', { book_id: at.bookId, confirmed: true }), /only read/);
});

test('a project with a password is out of reach of every action', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at);
  const vault = { available: () => false };
  const security = new Security({ workspace: at.space, trusted: new TrustedComputer(path.join(at.dir, 'library'), vault), backups: new Backups(at.space, { values: cleanSettings({}) }) });
  security.makeRecovery();
  await security.setPassword({ password: 'a long enough password' });
  for (const [name, params] of [['send_to_press', { book_id: at.bookId, confirmed: true }], ['export_everything', {}], ['read_aloud', { chapter_id: chapter }], ['get_catalog', {}]]) {
    await assert.rejects(at.call(name, params), /password/, name);
  }
  assert.equal(at.sent.length, 0);
});

test('only projects the writer let Claude into are named or opened', async (t) => {
  const at = setting(t);
  const first = at.space.project.id;
  at.space.createProject('Not Let In');
  assert.deepEqual((await at.call('list_projects', {})).projects.map((project) => project.id), [first]);
  await assert.rejects(at.call('open_project', { project_id: at.space.project.id }), /hasn’t|isn’t/);
  await at.call('open_project', { project_id: first });
  assert.deepEqual(at.asked.at(-1), { do: 'open', id: first });
});

// The rest of issue 152 (claude/story.js).

test('Claude sets up the story’s calendar, and a date already written keeps its meaning', async (t) => {
  const at = setting(t);
  const own = { preset: 'own', eras: [{ name: 'Lamp Age', short: 'LA' }], months: [{ name: 'Frost', days: 30 }, { name: 'Thaw', days: 31 }], name: 'Lamps' };
  const set = await at.call('set_calendar', own);
  assert.equal(set.before, null);
  assert.equal(set.calendar.months.length, 2);
  await at.call('set_up_timeline', {});
  const events = at.space.records.overview().types.find((type) => type.roles?.when);
  await at.call('add_record', { kind_id: events.id, name: 'The lamp goes out', fields: { When: '3 Thaw 12 LA' } });

  // Renaming the era’s neighbour and reordering keeps the date; taking away a month in use is refused.
  await at.call('set_calendar', { ...own, months: [{ name: 'Thaw', days: 31 }, { name: 'Frost', days: 30 }] });
  const line = await at.call('get_timeline', {});
  assert.match(line.events_in_order[0].when, /Thaw/);
  await assert.rejects(at.call('set_calendar', { ...own, months: [{ name: 'Frost', days: 30 }] }), /can’t be taken away/);
});

test('Claude makes a kind of record and changes it, and takes no field away', async (t) => {
  const at = setting(t);
  const made = await at.call('add_kind', { name: 'Ships', fields: [{ name: 'Masts', kind: 'number' }, { name: 'State', kind: 'choice', choices: ['Afloat'] }] });
  const changed = await at.call('change_kind', {
    kind_id: made.id,
    rename_fields: [{ field: 'Masts', to: 'Sails' }],
    add_choices: [{ field: 'State', choices: ['Sunk', 'afloat'] }],
    add_fields: [{ name: 'Launched', kind: 'storydate' }],
    timeline_parts: { when: 'Launched' },
  });
  assert.deepEqual(changed.fields, ['Sails', 'State', 'Launched']);
  assert.deepEqual(changed.timeline_parts, ['when']);
  const type = at.space.records.overview().types.find((one) => one.id === made.id);
  assert.deepEqual(type.fields[1].options, ['Afloat', 'Sunk']);
  await assert.rejects(at.call('change_kind', { kind_id: made.id, rename_fields: [{ field: 'Keel', to: 'x' }] }), /no field called/);
  // A field of the wrong kind for the Timeline changes nothing at all.
  await assert.rejects(at.call('change_kind', { kind_id: made.id, add_fields: [{ name: 'Notes', kind: 'text' }], timeline_parts: { until: 'Notes' } }), /needs a field/);
  assert.equal(at.space.records.overview().types.find((one) => one.id === made.id).fields.length, 3);
});

test('Claude reads the Timeline’s clashes, and marks one as meant only for the writer to see hidden', async (t) => {
  const at = setting(t);
  await at.call('set_calendar', { preset: 'normal' });
  await at.call('set_up_timeline', {});
  const events = at.space.records.overview().types.find((type) => type.roles?.when);
  await at.call('add_record', { kind_id: events.id, name: 'The long night', fields: { When: '1900-05-02', Until: '1900-05-01' } });
  const before = await at.call('get_timeline', {});
  assert.equal(before.clashes.length, 1);
  await at.call('mark_clash', { key: before.clashes[0].key });
  const after = await at.call('get_timeline', {});
  assert.equal(after.clashes.length, 0);
  assert.equal(after.clashes_the_writer_means.length, 1);
});

test('Claude adds a source once, cites it in a chapter after the words given, and changes the style', async (t) => {
  const at = setting(t);
  const chapter = await chapterIn(at, 'Lamps burned whale oil for years. The keeper knew it.');
  const source = { type: 'book', title: 'A History of Lamps', authors: 'Smith, Ann', year: '2019', publisher: 'Made Up Press' };
  const added = await at.call('add_source', source);
  assert.equal(added.outcome, 'added');
  assert.equal((await at.call('add_source', source)).outcome, 'already there');

  const cited = await at.call('cite_source', { chapter_id: chapter, source_id: added.id, after_text: 'burned whale oil', locator: '12' });
  assert.match(cited.reads, /Smith/);
  const read = await at.call('read_chapter', { chapter_id: chapter });
  assert.ok(read.text.includes(`burned whale oil ${cited.reads} for years.`), read.text);
  assert.equal((await at.call('list_sources', {})).sources[0].cited, 1);
  await assert.rejects(at.call('cite_source', { chapter_id: chapter, source_id: added.id, after_text: 'no such words' }), /aren’t in the chapter/);
  await assert.rejects(at.call('cite_source', { chapter_id: chapter, source_id: added.id, after_text: 'e' }), /times/);

  const { styles, style } = await at.call('list_sources', {});
  const other = styles.find((one) => one.key !== style);
  assert.equal((await at.call('set_citation_style', { style: other.name })).style, other.name);

  const brought = await at.call('bring_in_sources', { format: 'bibtex', text: '@book{x, title={Oil and Wick}, author={Lee, Bo}, year={2001}}' });
  assert.equal(brought.added, 1);
});

test('only Read and write changes the calendar, kinds and sources, and a new project is made by the window', async (t) => {
  const looking = setting(t, { level: 'suggest' });
  for (const [tool, params] of [['set_calendar', { preset: 'normal' }], ['add_kind', { name: 'Ships' }], ['add_source', { title: 'x' }], ['set_up_timeline', {}], ['create_project', { title: 'x' }]]) {
    await assert.rejects(looking.call(tool, params), /Read and write/, tool);
  }
  const at = setting(t);
  const made = await at.call('create_project', { title: 'Another Made Up' });
  assert.equal(made.outcome, 'making it');
  assert.deepEqual(at.asked.at(-1), { do: 'create', title: 'Another Made Up' });
});

test('saved views are made and changed by field names, show their records in order, and are never taken away', async (t) => {
  const at = setting(t);
  const kind = await at.call('add_kind', { name: 'Ships', fields: [{ name: 'Masts', kind: 'number' }, { name: 'State', kind: 'choice', choices: ['Afloat', 'Sunk'] }] });
  for (const [name, masts, state] of [['Gull', 1, 'Afloat'], ['Heron', 3, 'Afloat'], ['Tern', 2, 'Sunk']]) {
    await at.call('add_record', { kind_id: kind.id, name, fields: { Masts: masts, State: state } });
  }
  const added = await at.call('save_view', { kind_id: kind.id, name: 'Afloat', filters: [{ field: 'State', test: 'is', value: 'afloat' }], sort: { field: 'Masts', direction: 'down' }, columns: ['Masts'] });
  assert.equal(added.outcome, 'added');
  assert.deepEqual(added.view.filters, [{ field: 'State', test: 'is', value: 'Afloat' }]);
  const shown = await at.call('get_views', { kind_id: kind.id, view: 'afloat' });
  assert.deepEqual(shown.records.map((one) => one.name), ['Heron', 'Gull']);
  // Only what's given changes.
  const changed = await at.call('save_view', { kind_id: kind.id, name: 'Afloat', new_name: 'Still afloat', shows_as: 'cards' });
  assert.equal(changed.outcome, 'changed');
  assert.deepEqual([changed.view.name, changed.view.shows_as, changed.view.columns, changed.view.sort.direction], ['Still afloat', 'cards', ['Masts'], 'down']);
  assert.equal((await at.call('get_views', { kind_id: kind.id })).views.length, 1);
  await assert.rejects(at.call('save_view', { kind_id: kind.id, name: 'x', shows_as: 'tree' }), /tree/);
  await assert.rejects(at.call('save_view', { kind_id: kind.id, name: 'x', filters: [{ field: 'Masts', test: 'contains', value: '1' }] }), /can be tested with/);
  await assert.rejects(at.call('save_view', { kind_id: kind.id, name: 'x', filters: [{ field: 'State', test: 'is', value: 'Lost' }] }), /one of: Afloat, Sunk/);
  await assert.rejects(at.call('save_view', { kind_id: kind.id, name: 'x', filters: [{ field: 'Keel', test: 'filled' }] }), /no field called/);
  assert.equal((await at.call('get_views', { kind_id: kind.id })).views.length, 1);
});

test('ranges of record numbers are set up, used for new records and for one there already', async (t) => {
  const at = setting(t);
  const kind = await at.call('add_kind', { name: 'Lamps', fields: [] });
  await at.call('change_kind', { kind_id: kind.id, number_prefix: 'L-', number_ranges: [{ name: 'North', from: 100, to: 101 }, { name: 'South', from: 200, to: 299 }] });
  const first = await at.call('add_record', { kind_id: kind.id, name: 'Harbour', number_range: 'north' });
  const second = await at.call('add_record', { kind_id: kind.id, name: 'Point' });
  const listed = (await at.call('list_records', { kind_id: kind.id })).kinds[0];
  assert.deepEqual(listed.number_ranges.map((one) => one.name), ['North', 'South']);
  assert.equal(listed.records.find((one) => one.id === first.id).number, 'L-100');
  assert.deepEqual(await at.call('number_record', { record_id: second.id, range: 'South' }), { outcome: 'numbered', before: 'L-001', after: 'L-200' });
  await assert.rejects(at.call('number_record', { record_id: second.id, number: 100 }), /already used/);
  await assert.rejects(at.call('number_record', { record_id: second.id, range: 'South' }), /already has a number in that range/);
  await assert.rejects(at.call('number_record', { record_id: second.id }), /either/);
  await at.call('add_record', { kind_id: kind.id, name: 'Reef', number_range: 'North' });
  await assert.rejects(at.call('add_record', { kind_id: kind.id, name: 'Shoal', number_range: 'North' }), /is taken/);
  // A range is moved by its name, never taken away.
  await at.call('change_kind', { kind_id: kind.id, number_ranges: [{ name: 'North', from: 100, to: 150 }] });
  assert.equal((await at.call('list_records', { kind_id: kind.id })).kinds[0].number_ranges.length, 2);
  at.space.records.save({ id: first.id, locked: true, confirmLocked: true });
  await assert.rejects(at.call('number_record', { record_id: first.id, number: 120 }), /canon lock/);
});

test('a view that leans on what is for the writer alone is named but not opened or changed', async (t) => {
  const at = setting(t);
  const kind = await at.call('add_kind', { name: 'Crew', fields: [{ name: 'Secret', kind: 'text' }, { name: 'Post', kind: 'text' }] });
  const { records } = at.space;
  const fields = records.overview().types.find((type) => type.id === kind.id).fields;
  records.saveType({ id: kind.id, fields: fields.map((field) => (field.name === 'Secret' ? { ...field, audience: 'author' } : field)) });
  records.saveType({ id: kind.id, views: [{ name: 'Mine', filters: [{ field: fields.find((field) => field.name === 'Secret').id, test: 'filled' }] }] });
  const shown = await at.call('get_views', { kind_id: kind.id, view: 'Mine' });
  assert.equal(shown.records, undefined);
  assert.deepEqual(shown.view.filters, []);
  assert.ok(!JSON.stringify(shown).includes('Secret'));
  await assert.rejects(at.call('save_view', { kind_id: kind.id, name: 'Mine', filters: [] }), /for the writer alone/);
  await assert.rejects(at.call('save_view', { kind_id: kind.id, name: 'Other', columns: ['Secret'] }), /no field called/);
});

test('names and dates found in a book can be listed and kept, never removed', async (t) => {
  const at = setting(t);
  await chapterIn(at, 'The rain fell when Marit Vale reached Tollmere. "Open up," said Orrin.\n\nOn 3 May 1804 Orrin saw Marit Vale leave Tollmere. "Go," said Orrin. Marit Vale walked to Tollmere.');
  const scan = await at.call('scan_for_names', { book_id: at.bookId });
  assert.ok(scan.added >= 3, JSON.stringify(scan));
  const { waiting } = await at.call('list_found', {});
  const orrin = waiting.find((one) => one.name === 'Orrin');
  assert.match(orrin.sentence, /Orrin/);
  await assert.rejects(at.call('keep_found', { name: 'Old Orrin' }), /one at a time/);
  assert.equal((await at.call('keep_found', { ids: [orrin.id], name: 'Old Orrin' })).kept, 1);
  assert.equal(at.space.records.get(orrin.id).record.title, 'Old Orrin');
  assert.equal((await at.call('keep_found', {})).still_waiting, 0);
  await assert.rejects(at.call('remove_found', { ids: [orrin.id] }));
});

test('at Read only, Claude can see what was found and change none of it', async (t) => {
  const at = setting(t, { level: 'read' });
  await at.call('list_found', {});
  await assert.rejects(at.call('keep_found', {}), /Read/i);
  await assert.rejects(at.call('scan_for_names', { book_id: at.bookId }), /Read/i);
});
