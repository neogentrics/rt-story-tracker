'use strict';
// A change to a chapter or a record that came from Claude: checked, made, written down, and put back. Suggestions waiting for the author
// are the same changes, not yet made. Nothing here waits, so what was checked is what gets changed.
const crypto = require('node:crypto');
const { audienceOf, parseRecord, parseType, showValue } = require('../../shared/records');
const { toDocument } = require('../../shared/text');
const { sameNotes } = require('../records');
const { readCalendar } = require('../../shared/calendar');
const { ClaudeLog } = require('../storage/claude-log');
const { ToolError, applyChange, documentText } = require('./text');

const MAX_WAITING = 200;

// Where something stands: in what, and before which of the others there.
function placeOf(project, id) {
  const item = project.getItem(id);
  const rows = project.listChildren(item.parentId).filter((row) => !row.trashedAt);
  return { parentId: item.parentId, beforeId: rows[rows.findIndex((row) => row.id === id) + 1]?.id ?? null };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const mark = (body) => crypto.createHash('sha256').update(JSON.stringify(toDocument(body), (key, value) => (value === null ? undefined : value))).digest('hex');

// Fields and notes that are for the author alone are never shown to Claude, so it can't change them either.
const forClaude = (type, field) => audienceOf(type, field) !== 'author';

// An item of one kind that's there to be seen: not removed, not in the Trash and not inside anything that is.
function live(project, id, kind) {
  const item = typeof id === 'string' && id ? project.getItem(id) : null;
  return item && (!kind || item.kind === kind) && !project.isHidden(item.id) ? item : null;
}

function recordParts(project, id) {
  const item = live(project, id, 'record');
  const typeItem = item && live(project, item.parentId, 'recordtype');
  if (!typeItem) return null;
  return { item, typeItem, type: parseType(typeItem.details), kept: parseRecord(item.details) };
}

// The notes Claude may see: a kind that keeps versions has its notes for print apart from the author's own.
const notesOf = ({ type, item, kept }) => (type.versioning ? kept.printNotes : item.body);

function fieldOf(parts, fieldId) {
  const field = parts.type.fields.find((one) => one.id === fieldId);
  if (!field || !forClaude(parts.type, field)) throw new ToolError('That field isn’t there any more, or it’s now for the author alone.');
  return field;
}

function valueOf(parts, { target, fieldId }) {
  if (target === 'name') return parts.item.title;
  if (target === 'notes') return notesOf(parts);
  return parts.kept.values[fieldId] ?? null;
}

const labelOf = (parts, { target, fieldId }) => {
  if (target === 'name') return 'Name';
  if (target === 'notes') return parts.type.versioning ? 'Notes for print' : 'Notes';
  return parts.type.fields.find((one) => one.id === fieldId)?.name ?? 'A field';
};

// A value in words, as the author reads it.
function wordsFor(project, parts, { target, fieldId }, value) {
  const calendar = readCalendar(project.calendarItem()?.details ?? '');
  if (target === 'name') return String(value ?? '');
  if (target === 'notes') return documentText(toDocument(value ?? ''));
  const field = parts.type.fields.find((one) => one.id === fieldId);
  if (!field) return '';
  return showValue(field, value ?? undefined, (id) => project.getItem(id)?.title ?? '', calendar) ?? '';
}

// What saving a record takes to give one part of it a value.
function savingFor(parts, { target, fieldId }, value) {
  if (target === 'name') return { title: value };
  if (target === 'notes') return parts.type.versioning ? { printNotes: value } : { notes: value };
  const values = { ...parts.kept.values };
  if (value === null || value === undefined) delete values[fieldId];
  else values[fieldId] = value;
  return { values };
}

// What a proposal would do to the project as it is now. Throws, in words, if it can't be done any more.
function plan(project, proposal) {
  if (proposal.kind === 'chapter') {
    const item = live(project, proposal.itemId, 'chapter');
    if (!item) throw new ToolError('That chapter is in the Trash, or gone.');
    return { item, body: JSON.stringify(applyChange(toDocument(item.body), proposal.old, proposal.new)) };
  }
  const parts = recordParts(project, proposal.itemId);
  if (!parts) throw new ToolError('That record is in the Trash, or gone.');
  if (proposal.target === 'field') fieldOf(parts, proposal.fieldId);
  const now = valueOf(parts, proposal);
  if (proposal.target === 'notes') return { parts, item: parts.item, before: now, after: JSON.stringify(applyChange(toDocument(now), proposal.old, proposal.new)) };
  if (!same(now, proposal.before)) throw new ToolError(`${labelOf(parts, proposal)} has been changed since.`);
  return { parts, item: parts.item, before: now, after: proposal.after };
}

class Changes {
  constructor(workspace) {
    this.workspace = workspace;
  }

  get space() {
    return this.workspace();
  }

  get project() {
    return this.space.open();
  }

  get log() {
    return new ClaudeLog(this.project.db);
  }

  stamp() {
    return { id: crypto.randomUUID(), at: this.project.now().toISOString() };
  }

  waiting() {
    return this.space.project ? this.log.count('suggestions') : 0;
  }

  // Keeps a proposal for the author. The same one asked twice is kept once.
  suggest(proposal) {
    plan(this.project, proposal);
    const known = this.log.list('suggestions');
    const keys = ['itemId', 'target', 'fieldId', 'old', 'new', 'after'];
    const twin = known.find((one) => keys.every((key) => same(one[key], proposal[key])));
    if (twin) return twin.id;
    if (known.length >= MAX_WAITING) throw new ToolError(`There are already ${MAX_WAITING} suggestions waiting. The writer needs to go through some of them first.`);
    const stamp = this.stamp();
    this.log.add('suggestions', { ...proposal, ...stamp });
    return stamp.id;
  }

  // Makes a proposed change and writes down how to put it back. `via` is 'claude' for one it made itself, and 'accepted' for a suggestion.
  make(proposal, { via, confirmLocked = false }) {
    const { project } = this;
    return project.db.transaction(() => {
      const done = plan(project, proposal);
      const entry = { ...this.stamp(), itemId: done.item.id, reason: proposal.reason ?? '', via };
      if (proposal.kind === 'chapter') {
        const versionId = project.keepVersion(done.item, 'claude');
        project.putItem({ id: done.item.id, body: done.body });
        this.log.add('changes', { ...entry, what: 'chapter', versionId, after: mark(done.body), old: proposal.old, new: proposal.new });
      } else {
        this.space.records.save({ id: done.item.id, ...savingFor(done.parts, proposal, done.after), confirmLocked });
        const after = valueOf(recordParts(project, done.item.id), proposal);
        this.log.add('changes', { ...entry, what: 'record', target: proposal.target, fieldId: proposal.fieldId, before: done.before, after });
      }
      return done.item.id;
    })();
  }

  // For a chapter or a record Claude added.
  added(what, itemId, reason) {
    this.log.add('changes', { ...this.stamp(), itemId, what, reason, via: 'claude' });
  }

  // A chapter’s whole text written again, for a change made in several places at once. Put back like any change to a chapter.
  rewrite(itemId, body, { old, new: next, reason }) {
    const { project } = this;
    return project.db.transaction(() => {
      const item = live(project, itemId, 'chapter');
      if (!item) throw new ToolError('That chapter is in the Trash, or gone.');
      const versionId = project.keepVersion(item, 'claude');
      project.putItem({ id: item.id, body });
      this.log.add('changes', { ...this.stamp(), itemId: item.id, reason, via: 'claude', what: 'chapter', versionId, after: mark(body), old, new: next });
    })();
  }

  renamed(itemId, before, after, reason) {
    const { project } = this;
    project.db.transaction(() => {
      project.putItem({ id: itemId, title: after });
      this.log.add('changes', { ...this.stamp(), itemId, what: 'renamed', via: 'claude', reason, before, after });
    })();
  }

  moved(itemId, parentId, beforeId, reason) {
    const { project } = this;
    project.db.transaction(() => {
      const before = placeOf(project, itemId);
      project.moveItem(itemId, { parentId, beforeId });
      this.log.add('changes', { ...this.stamp(), itemId, what: 'moved', via: 'claude', reason, before, after: placeOf(project, itemId) });
    })();
  }

  suggestion(id) {
    const found = this.log.get('suggestions', String(id));
    if (!found) throw new Error('That suggestion has gone.');
    return found;
  }

  accept(id, { confirmLocked = false } = {}) {
    const proposal = this.suggestion(id);
    plan(this.project, proposal);
    if (proposal.kind === 'record' && recordParts(this.project, proposal.itemId).kept.locked && !confirmLocked) {
      return { confirm: 'locked', title: this.project.getItem(proposal.itemId).title };
    }
    return this.project.db.transaction(() => {
      const itemId = this.make(proposal, { via: 'accepted', confirmLocked });
      this.log.remove('suggestions', proposal.id);
      return { itemId };
    })();
  }

  reject(id) {
    this.log.remove('suggestions', String(id));
  }

  // Puts one change back. Where the thing has changed since, it asks first (`anyway`), and what's replaced is kept: a chapter in its
  // earlier versions, and a record's value in this list.
  putBack(id, { anyway = false, confirmLocked = false } = {}) {
    const { project } = this;
    const change = this.log.get('changes', String(id));
    if (!change) throw new Error('That change has gone from the list.');
    if (change.undone) throw new Error('That has already been put back.');
    const done = () => {
      this.log.update('changes', { ...change, undone: project.now().toISOString() });
      return { itemId: change.itemId };
    };
    if (change.what.startsWith('added')) {
      if (live(project, change.itemId)) this.space.trashItem(change.itemId);
      return { ...done(), removed: true };
    }
    if (change.what === 'renamed' || change.what === 'moved') {
      const item = live(project, change.itemId);
      if (!item) throw new Error('That is in the Trash, or gone.');
      const now = change.what === 'renamed' ? item.title : placeOf(project, item.id);
      if (!same(now, change.after) && !anyway) return { confirm: 'changed', title: item.title };
      return project.db.transaction(() => {
        if (change.what === 'renamed') project.putItem({ id: item.id, title: change.before });
        else {
          // Where it stood before may have gone since: then it goes to the end of where it was.
          const { parentId, beforeId } = change.before;
          if (!live(project, parentId)) throw new Error('Where it was is in the Trash, or gone.');
          const still = beforeId && live(project, beforeId)?.parentId === parentId ? beforeId : null;
          project.moveItem(item.id, { parentId, beforeId: still });
        }
        return done();
      })();
    }
    if (change.what === 'chapter') {
      const item = live(project, change.itemId, 'chapter');
      const version = project.getVersion(change.versionId);
      if (!item || !version) throw new Error('That chapter is in the Trash, or gone.');
      if (mark(item.body) !== change.after && !anyway) return { confirm: 'changed', title: item.title };
      return project.db.transaction(() => {
        project.keepVersion(item, 'restore');
        project.putItem({ id: item.id, body: version.body });
        return done();
      })();
    }
    const parts = recordParts(project, change.itemId);
    if (!parts) throw new Error('That record is in the Trash, or gone.');
    const now = valueOf(parts, change);
    const changed = change.target === 'notes' ? !sameNotes(now, change.after) : !same(now, change.after);
    if (changed && !anyway) return { confirm: 'changed', title: parts.item.title };
    if (parts.kept.locked && !confirmLocked) return { confirm: 'locked', title: parts.item.title };
    return project.db.transaction(() => {
      this.space.records.save({ id: parts.item.id, ...savingFor(parts, change, change.before), confirmLocked });
      if (changed) {
        this.log.add('changes', { ...this.stamp(), itemId: parts.item.id, what: 'record', via: 'putback', reason: '', target: change.target, fieldId: change.fieldId, before: now, after: change.before });
      }
      return done();
    })();
  }

  // Both lists, in words the window can show.
  list() {
    const { project } = this;
    const bookOf = (id) => project.ancestor(id, 'book')?.title ?? '';
    const about = (entry, isRecord) => {
      const item = project.getItem(entry.itemId);
      if (!item) return { title: 'Something that has been removed', where: '', kind: isRecord ? 'record' : 'chapter', gone: true };
      const record = item.kind === 'record';
      return { title: item.title, where: record ? project.getItem(item.parentId)?.title ?? '' : bookOf(item.id), kind: record ? 'record' : item.kind, gone: project.isHidden(item.id) };
    };
    const suggestions = this.log.list('suggestions').map((entry) => {
      const isRecord = entry.kind === 'record';
      const parts = isRecord ? recordParts(project, entry.itemId) : null;
      let stale = '';
      try {
        plan(project, entry);
      } catch (error) {
        stale = error.message;
      }
      const words = !isRecord || entry.target === 'notes'
        ? { before: entry.old, after: entry.new }
        : { before: parts ? wordsFor(project, parts, entry, entry.before) : '', after: parts ? wordsFor(project, parts, entry, entry.after) : '' };
      return { id: entry.id, itemId: entry.itemId, at: entry.at, reason: entry.reason, ...about(entry, isRecord), label: parts ? labelOf(parts, entry) : '', ...words, stale };
    });
    const changes = this.log.list('changes', 200).map((entry) => {
      const parts = entry.what === 'record' ? recordParts(project, entry.itemId) : null;
      let words = {};
      const titled = (id) => project.getItem(id)?.title ?? '';
      if (entry.what === 'chapter') words = { before: entry.old, after: entry.new };
      else if (entry.what === 'renamed') words = { before: entry.before, after: entry.after };
      else if (entry.what === 'moved') words = { before: titled(entry.before.parentId), after: titled(entry.after.parentId) };
      else if (parts) words = { before: wordsFor(project, parts, entry, entry.before), after: wordsFor(project, parts, entry, entry.after) };
      return { id: entry.id, itemId: entry.itemId, at: entry.at, what: entry.what, via: entry.via, reason: entry.reason, undone: entry.undone ?? '', ...about(entry, entry.what.endsWith('record')), label: parts ? labelOf(parts, entry) : '', ...words };
    });
    return { suggestions, changes };
  }
}

module.exports = { Changes, forClaude, live, notesOf, plan, recordParts };
