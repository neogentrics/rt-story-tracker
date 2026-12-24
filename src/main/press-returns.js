'use strict';
// What RT Press has sent back and the author hasn't finished with, kept inside the project, so a password-protected book's words
// are protected exactly as its chapters are. Nothing in the book changes until the author has chosen.
const crypto = require('node:crypto');
const { apply } = require('./chapter-trip');
const { planChapter } = require('./press-return');
const { findNode } = require('../shared/outline');
const { toDocument } = require('../shared/text');

class PressReturns {
  constructor(workspace) {
    this.workspace = workspace;
  }

  db() {
    const project = this.workspace.open();
    project.db.exec('CREATE TABLE IF NOT EXISTS press_returns (book_id TEXT PRIMARY KEY, data TEXT NOT NULL)');
    return project.db;
  }

  hasBook(id) {
    return Boolean(this.workspace.project) && typeof id === 'string' && findNode(this.workspace.open().outline(), id)?.kind === 'book';
  }

  keep(back) {
    this.db().prepare('INSERT OR REPLACE INTO press_returns (book_id, data) VALUES (?, ?)').run(back.bookId, JSON.stringify(back));
  }

  waiting() {
    return this.db().prepare('SELECT book_id AS id FROM press_returns').all().map((row) => row.id).filter((id) => this.hasBook(id));
  }

  read(bookId) {
    const row = this.db().prepare('SELECT data FROM press_returns WHERE book_id = ?').get(bookId);
    if (!row) throw new Error('Nothing is waiting for this book.');
    return JSON.parse(row.data);
  }

  look(bookId) {
    const back = this.read(bookId);
    const project = this.workspace.open();
    const chapters = [];
    let missing = 0;
    for (const section of back.sections) {
      const item = project.getItem(section.id);
      if (!item || item.trashedAt || !['chapter', 'part'].includes(item.kind)) {
        missing += 1;
        continue;
      }
      const made = item.kind === 'chapter' ? planChapter({ current: toDocument(item.body), base: section.base.text, returned: section.theirs.text }) : null;
      const title = section.theirs.title && section.theirs.title !== section.base.title && item.title !== section.theirs.title
        ? { yours: item.title, theirs: section.theirs.title, both: item.title !== section.base.title }
        : null;
      chapters.push({ item, made, title });
    }
    // Says which words these changes were worked out from, so they can't be applied to others.
    const sign = crypto.createHash('sha256').update(JSON.stringify([back, chapters.map(({ item }) => [item.title, item.body])])).digest('hex');
    return { back, chapters, missing, sign };
  }

  review(bookId) {
    const { back, chapters, missing, sign } = this.look(bookId);
    const changes = chapters.flatMap(({ item, made, title }) => [
      ...(title ? [{ key: `${item.id}:title`, chapter: item.title, title: true, loses: false, ...title }] : []),
      ...(made?.changes ?? []).map((change) => ({ ...change, key: `${item.id}:${change.id}`, chapter: item.title })),
    ]);
    return { bookId, title: back.title, note: back.note, takenOut: back.takenOut ?? 0, missing, changes, sign };
  }

  // `choices` says for each change whether to take it. With none at all, what came back is thrown away.
  finish({ bookId, choices = null, sign }) {
    const found = this.look(bookId);
    if (choices && sign !== found.sign) return { stale: true };
    const project = this.workspace.open();
    let changed = false;
    project.db.transaction(() => {
      if (choices) {
        for (const { item, made, title } of found.chapters) {
          const mine = Object.fromEntries((made?.changes ?? []).map((change) => [change.id, choices[`${item.id}:${change.id}`]]));
          const body = made?.changes.length ? apply(made, mine) : null;       // every change still has to have been decided
          if (title && typeof choices[`${item.id}:title`] !== 'boolean') throw new Error('Choose keep or reject for every change.');
          const takeWords = Object.values(mine).includes(true);
          const takeTitle = Boolean(title) && choices[`${item.id}:title`];
          if (!takeWords && !takeTitle) continue;
          project.keepVersion(item, 'press');
          project.putItem({ id: item.id, ...(takeWords ? { body: JSON.stringify(body) } : {}), ...(takeTitle ? { title: title.theirs } : {}) });
          changed = true;
        }
      }
      this.db().prepare('DELETE FROM press_returns WHERE book_id = ?').run(bookId);
    })();
    return { changed, outline: this.workspace.outline() };
  }
}

module.exports = { PressReturns };
