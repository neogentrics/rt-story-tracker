'use strict';
// Smart search (3.15.4): search by meaning, beside One search. The model, the passages, the tokenizer and the process that runs it are
// the shared code (./core/smart-search, never edited here, taken from RT Markdown Reader). What's this app's own:
//
// - Nothing is downloaded unless the author has just agreed, here, to the model's size and licence.
// - What is read, and what is found. Chapters, and every kind of record with its fields and notes, are cut into passages and each
//   passage becomes one vector (a list of 384 numbers). Nothing in the Trash, and no passage's words, are kept: a vector and a line
//   number are enough to find the passage again in the page it came from.
// - Where the index lives: inside the project's own database, which is encrypted like everything else in it. Nothing is written
//   beside the model, and nothing leaves this computer: the process that reads has no network code and is given words only.
// - A locked or closed project has no smart search. Closing it ends the process, and the index leaves memory with it.
//
// The tables are made the first time smart search is turned on in a project, not by a database step: 3.15.3 and earlier don't know
// them, and don't need to. They only ever hold what can be worked out again from the pages.
const crypto = require('node:crypto');
const path = require('node:path');
const { SmartStore, FILES, LICENSE_URL, MODEL, REVISION } = require('./core/smart-search/smart-search');
const { DIMS, SmartIndex, passages } = require('./core/smart-search/smart-core');
const { parseRecord, parseType, showValue } = require('../shared/records');
const { plainText, toDocument } = require('../shared/text');

const BATCH = 8;                  // passages the process is asked for at a time, so progress shows and a lock doesn't wait long
const MAX_QUERY = 500;
const MAX_RESULTS = 20;
const SNIPPET = 220;
const GONE = 'The project was closed.';

const totalSize = FILES.reduce((sum, file) => sum + file.size, 0);

// What the author agrees to before anything is downloaded.
const TERMS = {
  title: 'Smart search',
  message: 'Download the smart search model?',
  detail: [
    `About ${Math.round(totalSize / 1e7) * 10} MB, downloaded once from a published copy of multilingual-e5-small. After that it works offline. Everything is read on this computer: your writing is never sent anywhere, and the list it makes of what your pages mean is kept inside the project, locked with it.`,
    '',
    'The model is multilingual-e5-small by intfloat (Microsoft researchers), under the MIT licence, which lets anyone use it for any purpose. The files are checked against their published fingerprints before they are used, and one that doesn’t match is deleted.',
    '',
    'You can turn smart search off in a project, or remove the download, at any time.',
  ].join('\n'),
  buttons: ['Download', 'Read the Licence', 'Cancel'],
};

// For tests: tiny stand-ins, which the engine's own test mode "downloads" by writing, and a model that hashes words into vectors.
const STAND_IN_FILES = [{ path: 'onnx/model_quantized.onnx', size: 32, sha256: '' }, { path: 'tokenizer.json', size: 32, sha256: '' }];

// ======================================================================== what is read
// A chapter, or a record, as the Markdown the passage cutter reads: a heading line, then paragraphs.
function chapterText(body) {
  const document = toDocument(body);
  return (document.content ?? []).map((block) => {
    const text = plainText(block).trim();
    return block.type === 'heading' && text ? `${'#'.repeat(Math.min(6, Math.max(1, Number(block.attrs?.level) || 1)))} ${text}` : text;
  }).filter(Boolean).join('\n\n');
}

function recordText(workspace, row, type, titleOf, calendar) {
  const record = workspace.records.recordView(row, type);
  const lines = type.fields
    .filter((field) => field.kind !== 'yesno' && record.values[field.id] !== undefined)
    .map((field) => {
      const value = record.values[field.id];
      const shown = Array.isArray(value) && (field.kind === 'link' || field.kind === 'series')
        ? value.map(titleOf).filter(Boolean).join(', ')
        : showValue(field, value, titleOf, calendar);
      return shown === undefined || shown === null || shown === '' ? '' : `${field.name}: ${shown}`;
    })
    .filter(Boolean);
  const notes = [type.versioning ? parseRecord(row.details).printNotes : '', row.body].map((body) => (body ? chapterText(body) : '')).filter(Boolean);
  // A record with nothing written yet is still found by its name.
  return { record, text: [...lines, ...notes].join('\n\n') || record.title };
}

// A number the same text always gives, to tell whether a page has changed since it was read.
const stampOf = (text) => Number.parseInt(crypto.createHash('sha256').update(text).digest('hex').slice(0, 12), 16);

/** Everything that's read, as [{ id, kind, title, context, text, stamp, size }]. The Trash isn't. */
function documentsOf(workspace) {
  const project = workspace.open();
  const out = [];
  for (const chapter of workspace.chaptersIn({ scope: 'project' })) {
    const text = chapterText(chapter.body);
    out.push({ id: chapter.id, kind: 'chapter', title: chapter.title, context: project.ancestor(chapter.id, 'book')?.title ?? '', text, stamp: stampOf(text), size: text.length });
  }
  const calendar = workspace.records.calendar();
  const titleOf = (id) => (project.isHidden(id) ? '' : project.getItem(id)?.title ?? '');
  for (const typeItem of project.recordTypes()) {
    const type = parseType(typeItem.details);
    for (const row of project.recordRows(typeItem.id)) {
      const { record, text } = recordText(workspace, row, type, titleOf, calendar);
      out.push({ id: record.id, kind: 'record', title: record.title, context: typeItem.title, text, stamp: stampOf(text), size: text.length });
    }
  }
  return out;
}

// ======================================================================== the index, inside the project
const TABLES = [
  'CREATE TABLE IF NOT EXISTS smart_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS smart_index (item_id TEXT PRIMARY KEY, stamp INTEGER NOT NULL, size INTEGER NOT NULL, n INTEGER NOT NULL, lines BLOB NOT NULL, scales BLOB NOT NULL, vecs BLOB NOT NULL)',
];
const MODEL_KEY = `${MODEL}@${REVISION}`;

class Kept {
  constructor(db) {
    this.db = db;
  }

  // Whether smart search is on in this project. Asking never makes a table.
  on() {
    try {
      return this.db.prepare('SELECT value FROM smart_state WHERE key = ?').get('on')?.value === '1';
    } catch {
      return false;
    }
  }

  turnOn() {
    this.db.transaction(() => {
      for (const sql of TABLES) this.db.exec(sql);
      const put = this.db.prepare('INSERT OR REPLACE INTO smart_state (key, value) VALUES (?, ?)');
      put.run('on', '1');
      put.run('model', MODEL_KEY);
      put.run('dims', String(this.dims));
    })();
  }

  turnOff() {
    this.db.transaction(() => {
      this.db.exec('DROP TABLE IF EXISTS smart_index');
      this.db.exec('DROP TABLE IF EXISTS smart_state');
    })();
  }

  get dims() {
    return DIMS;
  }

  // The index as it was kept, or an empty one if it was made by another model.
  load(dims) {
    const index = new SmartIndex(dims, MODEL);
    if (this.db.prepare('SELECT value FROM smart_state WHERE key = ?').get('model')?.value !== MODEL_KEY) {
      this.db.exec('DELETE FROM smart_index');
      return index;
    }
    for (const row of this.db.prepare('SELECT * FROM smart_index').all()) {
      const ok = index.restore(row.item_id, { mtime: row.stamp, size: row.size, n: row.n, lines: row.lines, scales: row.scales, vecs: row.vecs });
      if (!ok) this.db.prepare('DELETE FROM smart_index WHERE item_id = ?').run(row.item_id);
    }
    return index;
  }

  save(id, entry) {
    this.db.prepare('INSERT OR REPLACE INTO smart_index (item_id, stamp, size, n, lines, scales, vecs) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, entry.mtime, entry.size, entry.n, entry.lines, entry.scales, entry.vecs);
  }

  forget(ids) {
    const drop = this.db.prepare('DELETE FROM smart_index WHERE item_id = ?');
    this.db.transaction(() => ids.forEach((id) => drop.run(id)))();
  }
}

// ======================================================================== smart search
class SmartSearch {
  // `onProgress(status)` is told as the download and the reading go on.
  constructor({ workspace, root, worker, fetch, fork, fake = false, onProgress = () => {} }) {
    this.workspace = workspace;
    this.fake = fake;
    this.onProgress = onProgress;
    this.store = new SmartStore({ root, worker, fetch, fork, fake, ...(fake ? { files: STAND_IN_FILES } : {}) });
    this.state = null;            // for the open project: { project, kept, index, indexing, again, generation }
    this.generation = 0;
  }

  // The state of the open project, made when first asked for. A different project, or none, drops the last one.
  here() {
    const project = this.workspace.project;
    if (!project) {
      this.state = null;
      return null;
    }
    if (this.state?.project !== project) {
      const kept = new Kept(project.db);
      this.state = { project, kept, on: kept.on(), index: null, indexing: null, again: false, running: null };
    }
    return this.state;
  }

  alive(state, generation) {
    return this.generation === generation && this.workspace.project === state.project && state.project.db.open;
  }

  status() {
    const { installed, downloading, done, total, error } = this.store.status();
    const here = this.here();
    return {
      installed,
      downloading,
      done,
      total: this.fake ? totalSize : total,
      error: error || '',
      licenseUrl: LICENSE_URL,
      open: Boolean(here),
      enabled: Boolean(here?.on),
      indexing: here?.indexing ? { ...here.indexing } : null,
      passages: here?.index ? [...here.index.files.values()].reduce((sum, file) => sum + file.lines.length, 0) : 0,
    };
  }

  // `ask` shows the terms and gives the number of the button chosen; `openLicence` shows the licence.
  async install({ ask, openLicence }) {
    const now = this.status();
    if (now.installed || now.downloading) return now;
    for (;;) {
      const chosen = await ask(TERMS);
      if (chosen === 1) {
        await openLicence(LICENSE_URL);
        continue;
      }
      if (chosen !== 0) return { ...this.status(), declined: true };
      break;
    }
    await this.store.install(() => this.onProgress(this.status()));
    const after = this.status();
    this.onProgress(after);
    return after;
  }

  cancelDownload() {
    this.store.cancel();
    return this.status();
  }

  // Takes away the download. Projects that had smart search on keep their lists, which they can turn off, and which work again
  // if the model is downloaded again.
  async remove() {
    this.hush();
    await this.store.remove();
    return this.status();
  }

  // Turns smart search on in the open project, and starts reading it.
  enable() {
    const here = this.here();
    if (!here) throw new Error(GONE);
    if (!this.store.installed()) throw new Error('Download the smart search model first.');
    here.kept.turnOn();
    here.on = true;
    here.index = null;
    this.refresh();
    return this.status();
  }

  // Turns it off in the open project and takes its list out of the database.
  disable() {
    const here = this.here();
    if (!here) throw new Error(GONE);
    this.generation += 1;
    here.kept.turnOff();
    here.on = false;
    here.index = null;
    here.indexing = null;
    this.store.stop();
    this.onProgress(this.status());
    return this.status();
  }

  // The project is closing or locking. The process is ended, and its memory with it, and the index leaves ours.
  hush() {
    this.generation += 1;
    this.state = null;
    this.store.stop();
  }

  index(here) {
    here.index ??= here.kept.load(this.store.fake ? 1024 : DIMS);
    return here.index;
  }

  // Reads what is new or changed since it was last read, in the background, and forgets what has gone. Many calls at once are one:
  // a change made meanwhile is picked up when the one running finishes.
  refresh() {
    const here = this.here();
    if (!here?.on || !this.store.installed()) return Promise.resolve();
    if (here.running) {
      here.again = true;
      return here.running;
    }
    const generation = this.generation;
    here.running = this.read(here, generation)
      .catch((error) => {
        if (this.alive(here, generation)) this.onProgress({ ...this.status(), error: `Smart search couldn’t read the project: ${error.message}` });
      })
      .finally(() => {
        here.running = null;
        here.indexing = null;
        if (this.alive(here, generation)) {
          this.onProgress(this.status());
          if (here.again) {
            here.again = false;
            this.refresh();
          }
        }
      });
    return here.running;
  }

  async read(here, generation) {
    const index = this.index(here);
    const documents = documentsOf(this.workspace);
    const ids = new Set(documents.map((one) => one.id));
    const gone = [...index.files.keys()].filter((id) => !ids.has(id));
    if (gone.length) {
      here.kept.forget(gone);
      index.keep([...ids]);
    }
    const todo = documents
      .filter((one) => !index.has(one.id, one.stamp, one.size))
      .map((one) => ({ ...one, parts: passages(one.text, one.title) }));
    const total = todo.reduce((sum, one) => sum + one.parts.length, 0);
    let done = 0;
    here.indexing = total ? { done, total } : null;
    if (total) this.onProgress(this.status());
    let told = 0;
    for (const one of todo) {
      const items = [];
      for (let at = 0; at < one.parts.length; at += BATCH) {
        const batch = one.parts.slice(at, at + BATCH);
        const vectors = await this.store.embed(batch.map((part) => part.text), 'passage');
        // Locked, closed or turned off while it was being read: nothing more is kept.
        if (!this.alive(here, generation) || !here.on) return;
        batch.forEach((part, i) => items.push({ line: part.line, vector: vectors[i] }));
        done += batch.length;
        here.indexing = { done, total };
        if (Date.now() - told > 250) {
          told = Date.now();
          this.onProgress(this.status());
        }
      }
      index.set(one.id, one.stamp, one.size, items);
      here.kept.save(one.id, index.take(one.id));
    }
  }

  // What the words mean, found: { results: [{ kind, id, title, context, snippet, score }], indexing }.
  async search(query) {
    const here = this.here();
    if (!here) throw new Error(GONE);
    if (!here.on) throw new Error('Smart search is off in this project.');
    if (!this.store.installed()) throw new Error('The smart search model isn’t downloaded.');
    const text = typeof query === 'string' ? query.trim().slice(0, MAX_QUERY) : '';
    if (!text) return { results: [], indexing: null };
    const generation = this.generation;
    const index = this.index(here);
    const [vector] = await this.store.embed([text], 'query');
    if (!this.alive(here, generation)) throw new Error(GONE);
    const found = this.store.fake ? index.search(vector, MAX_RESULTS).filter((hit) => hit.score > 0.05) : index.closeEnough(index.search(vector, MAX_RESULTS));
    // What was found is shown from the pages as they are now. A page changed since it was read is read again behind this.
    const documents = new Map(documentsOf(this.workspace).map((one) => [one.id, one]));
    let stale = false;
    const results = [];
    for (const hit of found) {
      const one = documents.get(hit.path);
      if (!one) continue;
      if (!index.has(one.id, one.stamp, one.size)) stale = true;
      const part = passages(one.text, one.title).find((candidate) => candidate.line === hit.line);
      results.push({
        kind: one.kind,
        id: one.id,
        title: one.title,
        context: one.context,
        snippet: (part?.text ?? one.text).slice(0, SNIPPET).trim(),
        score: Number(hit.score.toFixed(3)),
      });
    }
    if (stale || [...documents.values()].some((one) => !index.has(one.id, one.stamp, one.size))) this.refresh();
    return { results, indexing: here.indexing ? { ...here.indexing } : null };
  }
}

const workerIn = (appPath) => path.join(appPath, 'dist', 'smart-worker.cjs');

module.exports = { MAX_RESULTS, SmartSearch, STAND_IN_FILES, TERMS, chapterText, documentsOf, stampOf, workerIn };
