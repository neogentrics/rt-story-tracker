'use strict';
// What Claude suggested and what it changed, kept inside the project, so it's encrypted with the rest and travels with a saved copy.
// Like the pronunciation list, the tables are made when they're first written to and not by a numbered step in schema.js, so 3.12 can
// still open the project. A later step must not take these names for something else. Like earlier versions, none of this is logged as a
// change.

const TABLES = { suggestions: 'claude_suggestions', changes: 'claude_changes' };

const has = (db, table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

function make(db, table) {
  db.exec(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL)`);
}

function parsed(row) {
  try {
    return { ...JSON.parse(row.data), id: row.id, itemId: row.item_id, at: row.at };
  } catch {
    return null;
  }
}

class ClaudeLog {
  constructor(db) {
    this.db = db;
  }

  // Newest first.
  list(kind, limit = 500) {
    const table = TABLES[kind];
    if (!has(this.db, table)) return [];
    return this.db.prepare(`SELECT * FROM ${table} ORDER BY rowid DESC LIMIT ?`).all(limit).map(parsed).filter(Boolean);
  }

  count(kind) {
    const table = TABLES[kind];
    return has(this.db, table) ? this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n : 0;
  }

  get(kind, id) {
    const table = TABLES[kind];
    if (!has(this.db, table)) return null;
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
    return row ? parsed(row) : null;
  }

  add(kind, { id, itemId, at, ...data }) {
    const table = TABLES[kind];
    make(this.db, table);
    this.db.prepare(`INSERT INTO ${table} (id, item_id, at, data) VALUES (?, ?, ?, ?)`).run(id, itemId, at, JSON.stringify(data));
  }

  update(kind, entry) {
    const { id, itemId, at, ...data } = entry;
    this.db.prepare(`UPDATE ${TABLES[kind]} SET data = ? WHERE id = ?`).run(JSON.stringify(data), id);
  }

  remove(kind, id) {
    const table = TABLES[kind];
    if (has(this.db, table)) this.db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
  }
}

// When an item is removed for good, what was suggested or changed in it goes too.
function forgetItem(db, itemId) {
  for (const table of Object.values(TABLES)) if (has(db, table)) db.prepare(`DELETE FROM ${table} WHERE item_id = ?`).run(itemId);
}

module.exports = { ClaudeLog, forgetItem };
