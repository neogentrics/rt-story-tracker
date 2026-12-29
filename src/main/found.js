'use strict';
// Records and Timeline events made from what the chapters say (issue 133). finder.js reads the words; this puts what it found into
// the project as ordinary records marked "not confirmed", until the writer keeps or removes them. It only ever makes new records:
// nothing already there is changed, so a locked record can't be touched.
const crypto = require('node:crypto');
const { findDates, findNames, sentences } = require('../shared/finder');
const { NORMAL } = require('../shared/calendar');
const { nextFreeNumber, parseRecord, parseType, writeRecord } = require('../shared/records');
const { TEMPLATES } = require('../shared/templates');
const { plainText } = require('../shared/text');

const SORTS = ['character', 'place', 'object', 'group'];
// Kinds a project may already have under another name.
const NAMES = {
  character: ['Character', 'Characters', 'People', 'Person'],
  place: ['Place', 'Places', 'Location', 'Locations'],
  object: ['Object', 'Objects', 'Item', 'Items', 'Artifact', 'Artifacts'],
  group: ['Group', 'Groups', 'Faction', 'Factions', 'Organization', 'Organizations', 'Organisation', 'Organisations'],
};
const TITLE = 70;

const hash = (text) => crypto.createHash('sha1').update(String(text ?? '')).digest('base64');
const small = (text) => String(text ?? '').trim().toLowerCase();
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const says = (text, name) => new RegExp(`(?<![\\p{L}\\p{N}])${literal(name)}(?![\\p{L}\\p{N}])`, 'iu').test(text);
const shortened = (sentence) => {
  const clean = sentence.replace(/^["“‘'\s]+/u, '').replace(/["”\s]+$/u, '');
  if (clean.length <= TITLE) return clean.replace(/[.,;:]+$/u, '');
  return `${clean.slice(0, clean.lastIndexOf(' ', TITLE) > 20 ? clean.lastIndexOf(' ', TITLE) : TITLE).replace(/[.,;:]+$/u, '')}…`;
};

class Found {
  constructor(workspace) {
    this.workspace = workspace;
  }

  get project() {
    return this.workspace.open();
  }

  get records() {
    return this.workspace.records;
  }

  read() {
    const db = this.project.db;
    db.exec('CREATE TABLE IF NOT EXISTS finder (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
    try {
      return JSON.parse(db.prepare("SELECT value FROM finder WHERE name = 'state'").get()?.value ?? 'null');
    } catch {
      return null;
    }
  }

  write(state) {
    this.project.db.prepare("INSERT INTO finder (name, value) VALUES ('state', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(JSON.stringify(state));
    return state;
  }

  chapters(bookId) {
    return this.workspace.chaptersIn(bookId ? { scope: 'book', bookId } : { scope: 'project' });
  }

  // What is already written when the project is first opened by this version is left as it is. Only writing from here on is looked
  // at by itself; "Scan this book" is for the rest.
  begin({ again = false } = {}) {
    const there = this.read();
    if (there && !again) return there;
    const seen = Object.fromEntries(this.chapters().map((chapter) => [chapter.id, hash(chapter.body)]));
    return this.write({ on: true, removed: [], events: [], kinds: {}, ...there, seen });
  }

  setOn(on) {
    const state = this.begin();
    this.write({ ...state, on: on === true });
    // Turned back on, it starts from here rather than going through everything written meanwhile.
    if (on === true && !state.on) this.begin({ again: true });
    return this.list();
  }

  // Looks through the chapters that changed since last time, or through one book when asked.
  run({ bookId = null } = {}) {
    const state = this.begin();
    if (!state.on && !bookId) return { ...this.list(), added: 0 };
    const all = this.chapters();
    const wanted = bookId ? this.chapters(bookId) : all.filter((chapter) => state.seen[chapter.id] !== hash(chapter.body));
    if (!wanted.length) return { ...this.list(), added: 0 };
    const added = this.project.db.transaction(() => {
      const texts = new Map(all.map((chapter) => [chapter.id, plainText(chapter.body)]));
      const count = this.addNames(state, wanted, texts) + this.addEvents(state, wanted, texts);
      for (const chapter of wanted) state.seen[chapter.id] = hash(chapter.body);
      this.write(state);
      return count;
    })();
    return { ...this.list(), added };
  }

  // Every name the project already has, so it isn't made twice. Records in the Trash count: removed stays removed.
  known(state) {
    const known = new Set(state.removed);
    const whole = (title) => title && known.add(small(title));
    for (const typeItem of this.project.recordTypes()) {
      const type = parseType(typeItem.details);
      // The words of a person's or a place's name are theirs too. The words of an idea's title are only words.
      const parts = !type.roles.when && !['idea', 'research', 'lore'].includes(type.purpose);
      for (const row of this.project.recordRows(typeItem.id, { all: true })) {
        whole(row.title);
        if (parts) for (const word of row.title.split(/\s+/)) if (word.length > 2 && /^\p{Lu}/u.test(word)) known.add(small(word));
      }
    }
    const walk = (node) => {
      whole(node.title);
      (node.children ?? []).forEach(walk);
    };
    walk(this.workspace.outline());
    return known;
  }

  // The kind of record a sort of thing goes into: the one used before, one of the project's own, or a new one.
  kindFor(state, sort) {
    const types = this.project.recordTypes();
    const used = types.find((item) => item.id === state.kinds[sort]);
    if (used) return used;
    let there = sort === 'place' ? this.records.typesWith('inside')[0] : null;
    there ??= NAMES[sort].map((name) => this.records.typeNamed(name)).find(Boolean);
    if (!there) {
      const spec = TEMPLATES.find((template) => template.id === 'series').types.find((type) => type.key === sort);
      const byKey = new Map();
      for (const other of SORTS) {
        const found = NAMES[other].map((name) => this.records.typeNamed(name)).find(Boolean);
        if (found) byKey.set(other, found.id);
      }
      this.records.makeKinds([{ ...spec, name: this.records.uniqueTypeName(spec.name) }], byKey);
      there = this.project.getItem(byKey.get(sort));
    }
    state.kinds[sort] = there.id;
    return there;
  }

  make(typeId, title, values, found) {
    const made = this.records.create({ typeId, title, values, number: null });
    const item = this.project.getItem(made.id);
    this.project.putItem({ id: made.id, details: writeRecord({ ...parseRecord(item.details), found }) });
    return made.id;
  }

  addNames(state, wanted, texts) {
    const everything = [...texts.values()].join('\n');
    const changed = wanted.map((chapter) => texts.get(chapter.id) ?? '');
    let added = 0;
    for (const one of findNames(everything, this.known(state))) {
      const at = changed.findIndex((text) => says(text, one.name));
      if (at < 0) continue;
      const sentence = sentences(changed[at]).find((line) => says(line, one.name)) ?? one.sentence;
      this.make(this.kindFor(state, one.kind).id, one.name, {}, { sort: one.kind, sentence, chapterId: wanted[at].id });
      added += 1;
    }
    return added;
  }

  addEvents(state, wanted, texts) {
    const calendar = this.records.calendar() ?? NORMAL;
    const dated = wanted.flatMap((chapter) => findDates(texts.get(chapter.id), calendar).map((one) => ({ ...one, chapterId: chapter.id })));
    if (!dated.length) return 0;
    if (!this.records.calendar()) this.records.saveCalendar({ preset: 'normal' });
    if (!this.records.typesWith('when').length) this.records.setUpTimeline();
    const typeItem = this.records.typesWith('when')[0];
    const type = parseType(typeItem.details);
    const field = (role) => type.fields.find((one) => one.id === type.roles[role]);
    const same = (a, b) => ['era', 'year', 'month', 'day'].every((part) => (a?.[part] ?? null) === (b?.[part] ?? null));
    // A date the writer has already put on the timeline needs no second event.
    const byHand = this.project.recordRows(typeItem.id, { all: true }).map((row) => parseRecord(row.details)).filter((record) => !record.found).map((record) => record.values[type.roles.when]);
    const people = this.linkable();
    const outline = this.workspace.outline();
    let added = 0;
    for (const one of dated) {
      const key = `${one.chapterId}|${[one.date.era, one.date.year, one.date.month, one.date.day].join('.')}`;
      if (state.events.includes(key) || byHand.some((date) => same(date, one.date))) continue;
      state.events.push(key);
      const values = { [type.roles.when]: one.date };
      if (one.until && type.roles.until) values[type.roles.until] = one.until;
      for (const [role, sort] of [['who', 'character'], ['where', 'place']]) {
        const link = field(role);
        if (!link) continue;
        const ids = people.filter((record) => record.sort === sort && (!link.to || link.to === record.typeId) && record.names.some((name) => says(one.sentence, name))).map((record) => record.id);
        if (ids.length) values[link.id] = link.many === false ? ids[0] : ids;
        if (values[link.id] && !Array.isArray(values[link.id])) values[link.id] = [values[link.id]];
      }
      const book = bookOf(outline, one.chapterId);
      if (book && type.roles.series) values[type.roles.series] = [book];
      this.make(typeItem.id, shortened(one.sentence), values, { sort: 'event', sentence: one.sentence, chapterId: one.chapterId, written: one.written });
      added += 1;
    }
    return added;
  }

  // The people and places an event can point at, with the names each goes by in a sentence.
  linkable() {
    const out = [];
    for (const typeItem of this.project.recordTypes()) {
      const name = small(typeItem.title);
      const sort = this.records.typesWith('inside').some((item) => item.id === typeItem.id) || NAMES.place.some((one) => small(one) === name) ? 'place'
        : NAMES.character.some((one) => small(one) === name) ? 'character' : null;
      if (!sort) continue;
      for (const row of this.project.recordRows(typeItem.id)) {
        const first = row.title.split(/\s+/)[0];
        out.push({ id: row.id, typeId: typeItem.id, sort, names: first.length > 2 && first !== row.title && /^\p{Lu}/u.test(first) ? [row.title, first] : [row.title] });
      }
    }
    return out;
  }

  // What is waiting to be kept or removed.
  list() {
    const state = this.begin();
    const waiting = [];
    for (const typeItem of this.project.recordTypes()) {
      for (const row of this.project.recordRows(typeItem.id)) {
        const { found } = parseRecord(row.details);
        if (!found) continue;
        const chapter = this.project.getItem(found.chapterId);
        waiting.push({ id: row.id, title: row.title, sort: found.sort, kind: typeItem.title, sentence: found.sentence, chapterId: chapter?.id ?? null, chapter: chapter?.title ?? '', written: found.written ?? '' });
      }
    }
    const order = [...SORTS, 'event'];
    waiting.sort((a, b) => order.indexOf(a.sort) - order.indexOf(b.sort) || a.title.localeCompare(b.title));
    return { on: state.on, waiting };
  }

  waitingItem(id) {
    const item = this.project.getItem(id);
    const record = item?.kind === 'record' && !item.trashedAt ? parseRecord(item.details) : null;
    if (!record?.found) throw new Error("That isn't waiting to be kept.");
    return { item, record };
  }

  // Keeps what was found. `title` and `sort` say what to call it and what it is, where the writer says otherwise.
  keep({ ids, changes = {} }) {
    const state = this.begin();
    return this.project.db.transaction(() => {
      for (const id of this.chosen(ids)) {
        const { item, record } = this.waitingItem(id);
        const { title, sort } = changes[id] ?? {};
        let typeId = item.parentId;
        if (sort && sort !== record.found.sort) {
          if (!SORTS.includes(sort) || record.found.sort === 'event') throw new Error('That can be a character, a place, an object or a group.');
          typeId = this.kindFor(state, sort).id;
        }
        const type = parseType(this.project.getItem(typeId).details);
        const number = type.numbering ? nextFreeNumber(type.numbering, new Set(this.records.usedNumbers(typeId).keys())) : null;
        const name = typeof title === 'string' && title.trim() ? title.trim().slice(0, 300) : item.title;
        this.project.putItem({ id, parentId: typeId, title: name, details: writeRecord({ ...record, number: typeId === item.parentId ? record.number ?? number : number, found: null }) });
      }
      this.write(state);
      return this.list();
    })();
  }

  // Moves what was found to the Trash, and remembers its name so it isn't made again.
  remove({ ids }) {
    const state = this.begin();
    return this.project.db.transaction(() => {
      for (const id of this.chosen(ids)) {
        const { item, record } = this.waitingItem(id);
        if (record.found.sort !== 'event' && !state.removed.includes(small(item.title))) state.removed.push(small(item.title));
        this.project.trashItem(id);
      }
      this.write(state);
      return this.list();
    })();
  }

  chosen(ids) {
    if (ids === 'all') return this.list().waiting.map((one) => one.id);
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw new Error('Say which ones.');
    return ids;
  }
}

function bookOf(outline, chapterId) {
  const walk = (node, book) => {
    if (node.id === chapterId) return book;
    for (const child of node.children ?? []) {
      const found = walk(child, node.kind === 'book' ? node.id : book);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return walk(outline, null) ?? null;
}

module.exports = { Found };
