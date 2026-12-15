'use strict';
// What went to RT Markdown Reader and what has come back, for each chapter (3.16.2). Both are kept inside the project, so a
// password-protected book's are protected exactly as its chapters are, and neither is ever written anywhere else.
const crypto = require('node:crypto');
const { apply, plan, toText } = require('./chapter-trip');
const { toDocument } = require('../shared/text');

const MAX_RETURN = 8 * 1024 * 1024;
const NOT_OPEN = 'Open that book in RT Story Tracker, then send it again.';

class ChapterTrips {
  constructor(workspace) {
    this.workspace = workspace;
  }

  db() {
    const project = this.workspace.open();
    project.db.exec('CREATE TABLE IF NOT EXISTS chapter_trips (chapter_id TEXT PRIMARY KEY, base TEXT NOT NULL, pending TEXT)');
    return project.db;
  }

  chapter(id) {
    const item = typeof id === 'string' ? this.workspace.open().getItem(id) : null;
    if (!item || item.kind !== 'chapter' || item.trashedAt) throw new Error('That chapter isn’t here any more.');
    return item;
  }

  row(id) {
    return this.db().prepare('SELECT base, pending FROM chapter_trips WHERE chapter_id = ?').get(id) ?? null;
  }

  // What to send for a chapter. One with a return that hasn't been looked at waits for that first.
  source(id) {
    const item = this.chapter(id);
    if (this.row(id)?.pending != null) throw new Error('Something has already come back for this chapter. Review it first.');
    return { title: item.title, text: toText(toDocument(item.body)), trip: `${this.workspace.open().id}:${id}` };
  }

  sent(id, text) {
    this.db().prepare('INSERT OR REPLACE INTO chapter_trips (chapter_id, base, pending) VALUES (?, ?, NULL)').run(id, text);
  }

  // Something came back over the link. It's only kept: nothing changes until the author has looked. Gives the chapter's id.
  returned({ trip, text }) {
    const [projectId, chapterId] = String(trip ?? '').split(':');
    if (!this.workspace.project || this.workspace.project.id !== projectId) throw new Error(NOT_OPEN);
    if (typeof text !== 'string' || text.length > MAX_RETURN) throw new Error('That is too long to take back.');
    this.chapter(chapterId);
    if (!this.row(chapterId)) throw new Error('This chapter wasn’t sent from here.');
    this.db().prepare('UPDATE chapter_trips SET pending = ? WHERE chapter_id = ?').run(text, chapterId);
    return chapterId;
  }

  waiting() {
    return this.db()
      .prepare('SELECT chapter_id AS id FROM chapter_trips WHERE pending IS NOT NULL')
      .all()
      .map((row) => row.id)
      .filter((id) => { try { return Boolean(this.chapter(id)); } catch { return false; } });
  }

  look(id) {
    const item = this.chapter(id);
    const row = this.row(id);
    if (row?.pending == null) throw new Error('Nothing is waiting for this chapter.');
    const made = plan({ base: row.base, current: toDocument(item.body), returned: row.pending });
    // Says which chapter words and which return these changes were worked out from, so they can't be applied to others.
    const sign = crypto.createHash('sha256').update(JSON.stringify([item.body, row.base, row.pending])).digest('hex');
    return { item, row, made, sign };
  }

  review(id) {
    const { item, made, sign } = this.look(id);
    return { chapterId: id, title: item.title, changes: made.changes, sign };
  }

  // `choices` says for each change whether to take it. With none at all, what came back is thrown away.
  finish({ chapterId, choices = null, sign }) {
    const found = this.look(chapterId);
    const { item, row, made } = found;
    if (choices && sign !== found.sign) return { stale: true };
    const project = this.workspace.open();
    let changed = false;
    project.db.transaction(() => {
      if (choices && made.changes.some((change) => choices[change.id] === true)) {
        project.keepVersion(item, 'reader');
        project.putItem({ id: chapterId, body: JSON.stringify(apply(made, choices)) });
        changed = true;
      } else if (choices) {
        apply(made, choices);           // every change still has to have been decided
      }
      // What the Reader has now is what a later send back is measured from.
      this.db().prepare('UPDATE chapter_trips SET base = ?, pending = NULL WHERE chapter_id = ?').run(row.pending, chapterId);
    })();
    return { changed, outline: this.workspace.outline() };
  }
}

module.exports = { ChapterTrips };
