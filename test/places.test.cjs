const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Workspace } = require('../src/main/workspace');
const { Library } = require('../src/main/storage/library');

function open() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-places-'));
  const workspace = new Workspace(new Library(path.join(dir, 'library')));
  workspace.createProject('Made up');
  return { workspace, records: workspace.records, close: () => { workspace.closeProject?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

function places(records) {
  records.setUpTimeline();
  const type = records.overview().types.find((one) => one.title === 'Place');
  const inside = type.roles.inside;
  const add = (title, parent) => records.create({ typeId: type.id, title, values: parent ? { [inside]: [parent] } : {} }).id;
  return { type, inside, add };
}

test('setting up the timeline makes events and places once, with their parts named', () => {
  const { records, close } = open();
  try {
    assert.deepStrictEqual(records.setUpTimeline().made, ['Place', 'Event']);
    assert.deepStrictEqual(records.setUpTimeline().made, []);
    const types = records.overview().types;
    const event = types.find((one) => one.title === 'Event');
    const place = types.find((one) => one.title === 'Place');
    const named = (type, role) => type.fields.find((field) => field.id === type.roles[role]);
    assert.strictEqual(named(event, 'when').kind, 'storydate');
    assert.strictEqual(named(event, 'where').to, place.id);
    assert.strictEqual(named(event, 'after').to, event.id);
    assert.strictEqual(named(place, 'inside').to, place.id);
    assert.strictEqual(named(place, 'inside').many, false);
    assert.strictEqual(named(place, 'founded').name, 'Founded');
  } finally {
    close();
  }
});

test('a place kind that is already there is used, and nothing is added to it', () => {
  const { records, close } = open();
  try {
    const mine = records.createType({ title: 'Locations', fields: [{ name: 'Notes', kind: 'text' }] });
    assert.deepStrictEqual(records.setUpTimeline().made, ['Event']);
    const event = records.overview().types.find((one) => one.title === 'Event');
    assert.strictEqual(event.fields.find((field) => field.id === event.roles.where).to, mine.id);
  } finally {
    close();
  }
});

test('a link to one record stays one when the kind is saved again', () => {
  const { records, close } = open();
  try {
    const type = records.createType({ title: 'Person', fields: [{ name: 'Home', kind: 'link', many: false }] });
    const again = records.saveType({ id: type.id, fields: type.fields });
    assert.strictEqual(again.fields[0].many, false);
    assert.strictEqual(records.saveType({ id: type.id }).fields[0].many, false);
  } finally {
    close();
  }
});

test('a place cannot go inside itself, however far round, even through the Trash', () => {
  const { workspace, records, close } = open();
  try {
    const { inside, add } = places(records);
    const realm = add('Realm');
    const city = add('City', realm);
    const hall = add('Hall', city);
    assert.throws(() => records.movePlace({ id: realm, inside: hall }), /is already inside/);
    assert.throws(() => records.movePlace({ id: realm, inside: realm }), /./);
    workspace.trashItem(city);
    assert.throws(() => records.movePlace({ id: realm, inside: hall }), /is already inside/);
    records.movePlace({ id: hall, inside: realm });
    assert.deepStrictEqual(records.get(hall).record.values[inside], [realm]);
    records.movePlace({ id: hall, inside: null });
    assert.strictEqual(records.get(hall).record.values[inside], undefined);
  } finally {
    close();
  }
});

test('a place page knows the way down to it and what is in it', () => {
  const { workspace, records, close } = open();
  try {
    const { add } = places(records);
    const realm = add('Realm');
    const city = add('City', realm);
    const hall = add('Hall', city);
    add('Yard 10', city);
    add('Yard 2', city);
    assert.deepStrictEqual(records.get(hall).place.path.map((one) => one.title), ['Realm', 'City']);
    assert.deepStrictEqual(records.get(city).place.children.map((one) => one.title), ['Hall', 'Yard 2', 'Yard 10']);
    // A place in the Trash ends the way up.
    workspace.trashItem(city);
    assert.deepStrictEqual(records.get(hall).place.path, []);
  } finally {
    close();
  }
});

test('a kind can only become places if each record is inside at most one of its own kind', () => {
  const { records, close } = open();
  try {
    const type = records.createType({ title: 'Region', fields: [{ name: 'Part of', kind: 'link' }] });
    const field = type.fields[0].id;
    const add = (title, values = {}) => records.create({ typeId: type.id, title, values }).id;
    const a = add('North');
    const b = add('South');
    const c = add('Middle', { [field]: [a, b] });
    assert.throws(() => records.saveType({ id: type.id, roles: { inside: field } }), /only one/);
    records.save({ id: c, values: { [field]: [a] } });
    const saved = records.saveType({ id: type.id, roles: { inside: field } });
    assert.strictEqual(saved.roles.inside, field);
    assert.strictEqual(saved.fields[0].to, type.id);
    assert.strictEqual(saved.fields[0].many, false);
    // Taking the field away takes its part with it.
    assert.deepStrictEqual(records.saveType({ id: type.id, fields: [] }).roles, {});
  } finally {
    close();
  }
});

test('a part only goes to a field of the right sort', () => {
  const { records, close } = open();
  try {
    const type = records.createType({ title: 'Event', fields: [{ id: 'f_words', name: 'When', kind: 'text' }], roles: { when: 'f_words', nonsense: 'f_words' } });
    assert.deepStrictEqual(type.roles, {});
  } finally {
    close();
  }
});

test('a place lists the events that happen in it and further in, in story order', () => {
  const { records, close } = open();
  try {
    const { add } = places(records);
    const realm = add('Realm');
    const city = add('City', realm);
    const elsewhere = add('Elsewhere');
    records.saveCalendar({ preset: 'normal' });
    const type = records.overview().types.find((one) => one.title === 'Event');
    const event = (title, when, where) => records.create({ typeId: type.id, title, values: { ...(when ? { [type.roles.when]: when } : {}), [type.roles.where]: [where] } });
    event('Later', { era: 'ad', year: 40 }, city);
    event('Undated', null, realm);
    event('Earlier', { era: 'ad', year: 3 }, realm);
    event('Not here', { era: 'ad', year: 5 }, elsewhere);
    const here = records.get(realm).place.events;
    assert.deepStrictEqual(here.map((one) => one.title), ['Earlier', 'Later', 'Undated']);
    assert.strictEqual(here[1].where, 'City');
    assert.deepStrictEqual(records.get(city).place.events.map((one) => one.title), ['Later']);
  } finally {
    close();
  }
});
