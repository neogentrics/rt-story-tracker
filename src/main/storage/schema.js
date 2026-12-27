'use strict';
// Tables change in numbered steps, and a step that has shipped never changes. Add a new one instead.
// Rules from docs/design/working-with-rt-markdown-reader.md: every item has a permanent random ID, every change is
// logged, and a removal leaves a marker, because sync can't be added to a database that didn't record these.

const { countWords, plainText } = require('../../shared/text');

const STEPS = [
  {
    version: 1,
    up(db) {
      db.exec(`
        CREATE TABLE items (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          parent_id TEXT,
          position REAL NOT NULL DEFAULT 0,
          title TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          device_id TEXT NOT NULL
        );
        CREATE INDEX items_by_parent ON items (parent_id, position);

        CREATE TABLE changes (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          item_id TEXT NOT NULL,
          op TEXT NOT NULL CHECK (op IN ('put', 'remove')),
          fields TEXT NOT NULL,
          device_id TEXT NOT NULL,
          at TEXT NOT NULL
        );
        CREATE INDEX changes_by_item ON changes (item_id, seq);

        CREATE TABLE removals (
          item_id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          removed_at TEXT NOT NULL,
          device_id TEXT NOT NULL
        );
      `);
    },
  },
  {
    // The word count is worked out from the body on every save, so it's never logged or synced as a change.
    version: 2,
    up(db) {
      db.exec('ALTER TABLE items ADD COLUMN words INTEGER NOT NULL DEFAULT 0');
      const update = db.prepare('UPDATE items SET words = ? WHERE id = ?');
      for (const row of db.prepare("SELECT id, body FROM items WHERE body != ''").all()) {
        update.run(countWords(plainText(row.body)), row.id);
      }
    },
  },
  {
    // A goal is a word target: per day on the project, and per chapter on a chapter. Words written each day are kept by
    // the local date, because a goal for "today" means the author's today.
    version: 3,
    up(db) {
      db.exec(`
        ALTER TABLE items ADD COLUMN goal INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE writing_days (
          day TEXT PRIMARY KEY,
          words INTEGER NOT NULL DEFAULT 0
        );
      `);
    },
  },
  {
    // Trash is a date on the item, and everything under it hides with it. Versions are whole copies of a chapter, kept
    // beside it. They aren't logged as changes: history belongs to this copy of the project.
    version: 4,
    up(db) {
      db.exec(`
        ALTER TABLE items ADD COLUMN trashed_at TEXT;
        CREATE TABLE versions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          item_id TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          words INTEGER NOT NULL,
          reason TEXT NOT NULL,
          at TEXT NOT NULL
        );
        CREATE INDEX versions_by_item ON versions (item_id, id);
      `);
    },
  },
  {
    // A book's details are what stores ask for. Covers are pictures, so they sit apart from the writing.
    version: 5,
    up(db) {
      db.exec(`
        ALTER TABLE items ADD COLUMN details TEXT NOT NULL DEFAULT '';
        CREATE TABLE covers (
          item_id TEXT PRIMARY KEY,
          type TEXT NOT NULL,
          data BLOB NOT NULL,
          width INTEGER NOT NULL,
          height INTEGER NOT NULL
        );
      `);
    },
  },
  {
    // An attachment is an item, so it gets the Trash and sync for free, and this table says which stored file holds it.
    // Two items with the same contents share a file. A folder import writes down each file as it goes, so it can resume.
    version: 6,
    up(db) {
      db.exec(`
        CREATE TABLE attachment_files (
          sha256 TEXT PRIMARY KEY,
          file TEXT NOT NULL,
          size INTEGER NOT NULL
        );
        CREATE TABLE folder_imports (
          id TEXT PRIMARY KEY,
          root TEXT NOT NULL,
          state TEXT NOT NULL,
          status TEXT NOT NULL,
          started_at TEXT NOT NULL,
          finished_at TEXT
        );
        CREATE TABLE folder_import_files (
          import_id TEXT NOT NULL,
          file_id TEXT NOT NULL,
          outcome TEXT NOT NULL,
          item_id TEXT,
          note TEXT NOT NULL DEFAULT '',
          PRIMARY KEY (import_id, file_id)
        );
      `);
    },
  },
  {
    // Records are items (kind 'recordtype' under the project, 'record' under a type), so the Trash, change log and sync
    // already cover them. This table says what links to what: a link field, or an @ in a chapter or a record's notes. It
    // is worked out from the items on every save, so like the word count it is never logged or synced as a change.
    version: 7,
    up(db) {
      db.exec(`
        CREATE TABLE record_links (
          from_id TEXT NOT NULL,
          to_id TEXT NOT NULL,
          via TEXT NOT NULL,
          PRIMARY KEY (from_id, to_id, via)
        );
        CREATE INDEX record_links_to ON record_links (to_id);
      `);
    },
  },
  {
    // What each file of a folder import was when it was last looked at, and what it became, so the folder can be checked for changes.
    // `pieces` is, for a file that became chapters, each chapter with the marks of its text in the file and in the app. It's empty
    // where that wasn't written down, as in imports made before this step. Like earlier versions, none of this is logged as a change.
    version: 8,
    up(db) {
      db.exec(`
        CREATE TABLE folder_files (
          import_id TEXT NOT NULL,
          rel TEXT NOT NULL,
          size INTEGER NOT NULL,
          mtime INTEGER NOT NULL,
          sha256 TEXT NOT NULL DEFAULT '',
          kind TEXT NOT NULL,
          item_id TEXT,
          book_id TEXT,
          whole INTEGER NOT NULL DEFAULT 0,
          given TEXT NOT NULL DEFAULT '',
          chapters INTEGER NOT NULL DEFAULT 0,
          pieces TEXT NOT NULL DEFAULT '',
          PRIMARY KEY (import_id, rel)
        );
      `);
    },
  },
  {
    // This step changes no tables. It raises the project's number so that 3.11 and earlier won't open it. Their pages don't know
    // highlighting, letter colours, superscript or subscript, and a chapter with any of them opened there as an empty page, which the
    // first word typed then saved over the chapter. A later version that adds anything this one's pages don't know needs a step of
    // its own, for the same reason.
    version: 9,
    up() {},
  },
  {
    // No tables change here either. 3.14 adds story dates and fields for series, and 3.13 and earlier drop a value whose kind of
    // field they don't know the next time they save that record. So they mustn't open a project once 3.14 has.
    version: 10,
    up() {},
  },
  {
    // No tables change. 3.15 adds kinds of record that say what they're for (lore, ideas, dictionary words), and 3.14 and
    // earlier would drop that the next time they saved the kind. So they mustn't open a project once 3.15 has.
    version: 11,
    up() {},
  },
  {
    // 3.15.2 adds research sources: a kind that says it's research, with pictures and files under its records. 3.15.1 and earlier
    // would drop what the kind is for the next time they saved it, so they mustn't open a project once this has. The table keeps
    // the words read out of a PDF, so search doesn't have to read it again each time. Like the word count, it's worked out from
    // what's there, so it's never logged or synced as a change.
    version: 12,
    up(db) {
      db.exec('CREATE TABLE IF NOT EXISTS file_words (sha256 TEXT PRIMARY KEY, words TEXT NOT NULL)');
    },
  },
  {
    // No tables change. 3.16.0 (built as 3.15.3) adds citations: a mark in a chapter that points at a research source, the fields on a source that a
    // citation needs, and a Date field that can be a year by itself. 3.15.2 and earlier don't know the mark, so a chapter with one
    // would open there as an empty page, which the first word typed would save over the chapter, and they would drop a Date that
    // isn't a whole date. So they mustn't open a project once 3.16.0 has. (The mark is why this can't wait until a project first
    // uses a citation: the step is what stops the old version, and it has to be there before the first one is written.)
    version: 13,
    up() {},
  },
  {
    // 4.0 adds the Book catalog: a book's writing status and its published editions, in a column of their own so that saving
    // Book Details can't touch them. Empty for everything that isn't a book with something in the catalog.
    version: 14,
    up(db) {
      if (db.pragma('table_info(items)').some((column) => column.name === 'catalog')) return;
      db.exec("ALTER TABLE items ADD COLUMN catalog TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    // No tables change. 4.0.1 keeps more in that column: a book's and the project's to-dos, and a chapter's done mark. 4.0.0 cleans
    // the column down to a status and editions each time it saves a book's catalog, so it would drop the to-dos. So it mustn't
    // open a project once 4.0.1 has.
    version: 15,
    up() {},
  },
  {
    // No tables change. 4.0.3 keeps where a book was sent, in the same column. 4.0.2 and 4.0.1 clean the column down to what they know
    // each time they save a book's catalog, so they would drop that record. So they mustn't open a project once 4.0.3 has.
    version: 16,
    up() {},
  },
  {
    // No tables change in the database. 4.3 adds tables to a chapter's page. Older versions can't hold one and would show such a
    // chapter as words only, so they mustn't open a project once this has.
    version: 17,
    up() {},
  },
  {
    // No tables change. 4.8 keeps a picture book page's layout and picture on its chapter, and the kind of book in Book Details,
    // which older versions would drop the next time they saved it. So they mustn't open a project once this has.
    version: 18,
    up() {},
  },
];

module.exports = { STEPS };
