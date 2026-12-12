'use strict';
// The book folder: one folder per book that the Recon Towers apps share. This app owns one sub-folder in it, `story` (the marker
// says what it is called), and puts only whole, closed files there:
//
//   story/book-<this computer's id>.rtstory   the project as a closed copy, one file per computer
//   story/book.rtbook                         the book for RT Press, sealed with the book's password
//
// The live project, an encrypted database, stays in the app's own storage, because a database in a synced folder can be damaged. The
// rules (write only in your own sub-folder, whole files, nothing merges silently, never read a file that is still syncing) are the
// shared piece's, in ./core/book-folder; this file decides when to use it and what to say. Nothing here builds, uploads or starts
// anything because a file in the folder changed.
//
// A password is needed to turn it on, and only while the project is open is it kept, in memory, to seal book.rtbook. It is never
// written to a file, a setting or a message. The plain, unprotected .rtbook is never written into a book folder.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createSealer } = require('./core/book-file/book-file');
const { WORDS: DEVICE_WORDS, fileNameFor, listOtherDevices } = require('./core/book-folder/device-files');
const { OUTSIDE_WARNING, afterNo, afterYes } = require('./core/book-folder/first-start');
const { MARKER_NAME, WORDS: MARKER_WORDS, readMarker } = require('./core/book-folder/marker');
const { SafeWriteError, ensureFolder, writeMarkerLast, writeWhole } = require('./core/book-folder/safe-write');
const { WORDS: SYNC_WORDS, checkSettled, readSettled } = require('./core/book-folder/settled-read');
const { toRtbook } = require('./export/rtbook');
const { WORDS } = require('../shared/book-folder-words');
const { WrongKeyError } = require('./storage/database');
const { writeFileSafely } = require('./storage/keys');

const STATE_FILE = 'book-folder.json';
const STORY = 'story';
const BASE = 'book';
const EXTENSION = 'rtstory';
const BOOK_FILE = 'book.rtbook';
const CREATED_BY = 'RT Story Tracker';
// How long the writing has to be left alone before a copy is saved. A parameter, because a test never waits.
const QUIET_MS = 2 * 60 * 1000;
// A copy is read into memory to be written whole, so a book bigger than this is told so and not copied.
const MAX_COPY_BYTES = 1024 * 1024 * 1024;
const STAGED_PREFIX = '.book-folder-';

const inside = (child, parent) => {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

function real(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    return path.resolve(file);
  }
}

// Every book in the project, wherever it sits (a book can be in a series).
function booksIn(node, found = []) {
  for (const child of node?.children ?? []) {
    if (child.kind === 'book') found.push({ id: child.id, title: child.title });
    else if (child.kind === 'series') booksIn(child, found);
  }
  return found;
}

const plain = (error) => (error instanceof SafeWriteError ? error.message : String(error?.message ?? error));

class BookFolder {
  constructor({ workspace, verifyPassword, quietMs = QUIET_MS, timers = { set: setTimeout, clear: clearTimeout }, now = () => new Date(), io = null, syncOptions = {} }) {
    this.workspace = workspace;
    this.verifyPassword = verifyPassword;
    this.quietMs = quietMs;
    this.timers = timers;
    this.now = now;
    this.io = io ? { fs: io } : {};
    this.read = { ...this.io, ...syncOptions };
    this.file = path.join(workspace.library.root, STATE_FILE);
    this.state = this.load();
    this.timer = null;
    this.secret = null;
    this.problem = '';
    this.notice = '';
    this.chain = Promise.resolve();
    this.jobs = 0;
    // Staged copies left by a crash are only ever this app's own, in its own storage.
    for (const name of fs.readdirSync(workspace.library.root)) {
      if (name.startsWith(STAGED_PREFIX)) fs.rmSync(path.join(workspace.library.root, name), { force: true });
    }
  }

  load() {
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      // The first time, or a file that can't be read: nothing is on.
    }
    const state = { deviceId: typeof saved.deviceId === 'string' ? saved.deviceId : '', projects: {} };
    for (const [id, entry] of Object.entries(saved.projects ?? {})) {
      if (entry && typeof entry.folder === 'string' && typeof entry.bookId === 'string') state.projects[id] = entry;
    }
    if (!/^[A-Za-z0-9-]{1,40}$/.test(state.deviceId)) {
      state.deviceId = `pc-${crypto.randomBytes(4).toString('hex')}`;
      this.state = state;
      this.save();
    }
    return state;
  }

  // A folder's path, a book's id and when copies were made: nothing secret, and nothing the marker holds.
  save() {
    writeFileSafely(this.file, `${JSON.stringify(this.state, null, 2)}\n`);
  }

  get deviceId() {
    return this.state.deviceId;
  }

  // Wires it to the workspace: told of changes, takes the last copy before a project closes, and lets go of the password after.
  attach() {
    this.workspace.onChange = () => this.noteChange();
    this.workspace.willClose = () => this.closing();
    this.workspace.whenClosed(() => this.forget());
    return this;
  }

  // The password, for as long as the project is open and no longer. Held as bytes so it can be zeroed.
  remember(id, secret) {
    if (this.workspace.project?.id !== id || !this.state.projects[id] || typeof secret !== 'string' || !secret) return;
    this.secret?.fill(0);
    this.secret = Buffer.from(secret, 'utf8');
  }

  forget() {
    this.secret?.fill(0);
    this.secret = null;
    this.stopTimer();
    this.problem = '';
  }

  stopTimer() {
    if (this.timer) this.timers.clear(this.timer);
    this.timer = null;
  }

  // The open project's book folder, or null. A project that has lost its password is never kept in one.
  current() {
    const project = this.workspace.project;
    if (!project) return null;
    const entry = this.state.projects[project.id];
    if (!entry) return null;
    if (!this.workspace.locked) {
      delete this.state.projects[project.id];
      this.save();
      this.forget();
      this.notice = WORDS.passwordGone;
      return null;
    }
    return { id: project.id, ...entry };
  }

  need() {
    if (!this.workspace.project) throw new Error('Open a book first.');
    if (!this.workspace.locked) throw new Error(WORDS.needPasswordShort);
  }

  books() {
    return booksIn(this.workspace.outline());
  }

  bookChosen(wanted) {
    const books = this.books();
    return books.find((book) => book.id === wanted)?.id ?? books[0]?.id ?? '';
  }

  describe() {
    const project = this.workspace.project;
    if (!project) return { open: false };
    const cur = this.current();
    const books = this.books();
    const notice = this.notice;
    this.notice = '';
    const out = {
      open: true,
      title: project.title(),
      hasPassword: this.workspace.locked,
      on: Boolean(cur),
      books: books.length > 1 ? books : [],
      deviceId: this.deviceId,
      notice,
      problem: this.problem,
      outsideWarning: OUTSIDE_WARNING,
      tooNew: MARKER_WORDS.tooNew,
      labels: { useTheirs: DEVICE_WORDS.useTheirs, keepMine: DEVICE_WORDS.keepMine, keepBoth: DEVICE_WORDS.keepBoth },
    };
    if (!cur) return out;
    const bookTitle = books.find((book) => book.id === cur.rtbookId)?.title ?? '';
    return {
      ...out,
      folder: cur.folder,
      rtbookId: cur.rtbookId ?? '',
      rtbookTitle: bookTitle,
      lastCopy: cur.lastCopy?.at ?? null,
      bookFile: this.bookFileState(cur),
      passwordInMemory: Boolean(this.secret),
    };
  }

  // Whether book.rtbook is as new as the book. One that is older stays where it is, protected, until the password is back.
  bookFileState(cur) {
    const updatedAt = this.workspace.project.summary().updatedAt ?? '';
    if (cur.bookFile?.updatedAt === updatedAt) return { state: 'done', at: cur.bookFile.at };
    return { state: this.secret ? 'none' : 'waiting', ...(cur.bookFile?.at ? { earlier: cur.bookFile.at } : {}) };
  }

  // Both ways of turning on need the project's password first, checked here and not just in the window.
  async prove(password) {
    this.need();
    await this.verifyPassword(password);
  }

  // The new folder (or the chosen one) can't be where the app keeps the book itself.
  keepsAway(folder) {
    const storage = real(this.workspace.library.root);
    const there = real(folder);
    if (inside(there, storage)) return WORDS.insideStorage;
    if (inside(storage, there)) return WORDS.holdsStorage;
    return '';
  }

  async turnOn(project, { folder, rtbookId, password }) {
    this.state.projects[project.id] = { folder, bookId: project.id, rtbookId: this.bookChosen(rtbookId) };
    this.save();
    this.notice = '';
    this.problem = '';
    this.secret?.fill(0);
    this.secret = Buffer.from(password, 'utf8');
    // The first copy, and book.rtbook with it, straight away.
    await this.copyNow({ reason: 'turned on', force: true });
    return this.describe();
  }

  // A new book folder: the person chose the parent, and it is named for the title. Only story/ is made, and the marker is last.
  async makeNew({ parent, password, rtbookId }) {
    await this.prove(password);
    const project = this.workspace.project;
    const away = this.keepsAway(parent);
    if (away) throw new Error(away);
    const made = await afterNo({ parent, title: project.title(), appFolder: STORY, bookId: project.id, createdBy: CREATED_BY }, this.io);
    if (!made.ok) throw new Error(WORDS.couldNotMake);
    return this.turnOn(project, { folder: made.folder, rtbookId, password });
  }

  // What is in a folder the person picked, in words. Nothing is written.
  async inspect({ folder }) {
    this.need();
    const away = this.keepsAway(folder);
    if (away) return { kind: 'refused', words: away };
    const found = await afterYes(folder, this.read);
    if (!found.ok) {
      if (found.reason === 'no_marker') return { kind: 'no_marker', folder, words: WORDS.noMarker };
      return { kind: 'refused', words: found.words };
    }
    if (found.book.bookId !== this.workspace.project.id) return { kind: 'other_book', words: WORDS.otherBook(found.book.title) };
    return { kind: 'book', folder, words: found.words, found: found.found, missing: found.missing };
  }

  // A folder that is a book folder already, or (with a clear yes) one that gets made into one. Loose files in it are left alone.
  async useExisting({ folder, makeHere = false, password, rtbookId }) {
    await this.prove(password);
    const project = this.workspace.project;
    const looked = await this.inspect({ folder });
    if (looked.kind === 'no_marker') {
      if (makeHere !== true) throw new Error(looked.words);
      await ensureFolder(folder, STORY, this.io);
      await writeMarkerLast(folder, { bookId: project.id, title: project.title(), createdBy: CREATED_BY, createdAt: this.now().toISOString() }, this.io);
    } else if (looked.kind !== 'book') {
      throw new Error(looked.words);
    }
    return this.turnOn(project, { folder, rtbookId, password });
  }

  // Stops the copies. Nothing in the folder is deleted or changed.
  turnOff() {
    const project = this.workspace.project;
    if (project && this.state.projects[project.id]) {
      delete this.state.projects[project.id];
      this.save();
    }
    this.forget();
    return { words: WORDS.off, warning: OUTSIDE_WARNING };
  }

  // Is a file the person is about to keep somewhere else outside this project's book folder?
  outside(file) {
    const cur = this.current();
    if (!cur) return null;
    return inside(path.resolve(file), real(cur.folder)) || inside(real(path.dirname(file)), real(cur.folder)) ? null : OUTSIDE_WARNING;
  }

  // The folder for this app's files, from the marker, which also proves the folder is still this book's.
  async storyFolder(cur) {
    const read = await readSettled(path.join(cur.folder, MARKER_NAME), { ...this.read, encoding: 'utf8' });
    if (read.state === 'missing') throw new Error(WORDS.folderGone);
    if (read.state !== 'ready') throw new Error(SYNC_WORDS.syncing('The book folder’s marker'));
    const marker = readMarker(read.data);
    if (!marker.ok) throw new Error(marker.reason === 'too_new' ? MARKER_WORDS.tooNew : WORDS.folderGone);
    if (marker.marker.bookId !== cur.bookId) throw new Error(WORDS.folderOther);
    return marker.marker.folders.story;
  }

  // Anything in the writing changed: the copy waits until it has been quiet for a while.
  noteChange() {
    if (!this.current()) return;
    this.stopTimer();
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.copyNow({ reason: 'quiet' }).catch(() => {});
    }, this.quietMs);
    this.timer.unref?.();
  }

  // Everything that has to be known about the project is taken while it is open, so the rest can carry on after it has closed.
  stage(cur, { force = false } = {}) {
    const project = this.workspace.project;
    const updatedAt = project.summary().updatedAt ?? '';
    const bookFresh = cur.bookFile?.updatedAt === updatedAt;
    const copyFresh = cur.lastCopy?.updatedAt === updatedAt;
    const wantBook = Boolean(this.secret) && !bookFresh;
    if (!force && copyFresh && !wantBook) return null;
    const job = { id: project.id, folder: cur.folder, bookId: cur.bookId, updatedAt, staged: null, zip: null, secret: null, rtbookProblem: '' };
    if (force || !copyFresh) {
      job.staged = path.join(this.workspace.library.root, `${STAGED_PREFIX}${crypto.randomUUID()}.${EXTENSION}`);
      try {
        this.workspace.packProject(project.id, job.staged);
      } catch (error) {
        fs.rmSync(job.staged, { force: true });
        throw error;
      }
    }
    if (this.secret) {
      try {
        job.zip = toRtbook(project, this.bookChosen(cur.rtbookId));
        job.secret = Buffer.from(this.secret);
      } catch (error) {
        job.rtbookProblem = plain(error);
      }
    }
    return job;
  }

  enqueue(job) {
    this.jobs += 1;
    const run = this.chain.then(() => this.finish(job)).finally(() => { this.jobs -= 1; });
    this.chain = run.catch(() => {});
    return run;
  }

  // The closed copy, then book.rtbook, each written whole in this app's own sub-folder.
  async finish(job) {
    const result = { ok: true, copy: false, bookFile: false, problem: '', bookFileProblem: job.rtbookProblem };
    try {
      const story = await this.storyFolder(job);
      if (job.staged) {
        if (fs.statSync(job.staged).size > MAX_COPY_BYTES) throw new Error(WORDS.tooBig);
        await writeWhole(job.folder, story, fileNameFor(BASE, this.deviceId, EXTENSION), fs.readFileSync(job.staged), this.io);
        result.copy = true;
        this.mark(job.id, 'lastCopy', job.updatedAt);
      }
      if (job.zip && job.secret) {
        const sealer = await createSealer(job.secret.toString('utf8'));
        let sealed;
        try {
          sealed = sealer.seal(job.zip);
        } finally {
          sealer.close();
        }
        await writeWhole(job.folder, story, BOOK_FILE, sealed, this.io);
        result.bookFile = true;
        this.mark(job.id, 'bookFile', job.updatedAt);
      }
      this.problem = '';
    } catch (error) {
      result.ok = false;
      result.problem = plain(error);
      this.problem = result.problem;
    } finally {
      if (job.staged) fs.rmSync(job.staged, { force: true });
      job.secret?.fill(0);
      job.zip = null;
    }
    return result;
  }

  mark(id, field, updatedAt) {
    const entry = this.state.projects[id];
    if (!entry) return;
    entry[field] = { at: this.now().toISOString(), updatedAt };
    this.save();
  }

  // Save a copy now, or after a quiet time, or when the book is turned on. Resolves when the files are written.
  async copyNow({ reason = 'asked', force = false } = {}) {
    const cur = this.current();
    if (!cur) throw new Error('The book folder is not on for this book.');
    this.stopTimer();
    const job = this.stage(cur, { force: force || reason === 'asked' });
    if (!job) return { ok: true, copy: false, bookFile: false, problem: '', unchanged: true };
    return this.enqueue(job);
  }

  // The last copy before the project closes. The files are written after it has closed, so this only stages them.
  closing() {
    const cur = this.current();
    if (!cur) return;
    this.stopTimer();
    const job = this.stage(cur);
    if (job) this.enqueue(job).catch(() => {});
  }

  pending() {
    return this.jobs > 0;
  }

  // For the app to wait for before it quits.
  settle() {
    return this.chain;
  }

  // The other computers' copies, whether each is safe to read and whether it is newer than what is here.
  async others() {
    const cur = this.current();
    if (!cur) return [];
    const story = await this.storyFolder(cur);
    const dir = path.join(cur.folder, story);
    const listed = await listOtherDevices(dir, BASE, EXTENSION, this.deviceId, this.io);
    const mine = Date.parse(this.workspace.project.summary().updatedAt ?? '') || 0;
    const out = [];
    for (const other of listed) {
      const looked = await checkSettled(other.path, this.read);
      // A file that is still copying, or only a placeholder, is not read. Either way it is still syncing.
      if (looked.state === 'syncing' || looked.state === 'changing') {
        out.push({ deviceId: other.deviceId, name: other.name, modified: other.modified, state: 'syncing', ask: false, words: SYNC_WORDS.syncing(other.name) });
        continue;
      }
      if (looked.state !== 'ready') continue;
      const newer = other.modifiedMs > mine;
      const seen = cur.dismissed?.[other.deviceId] ?? 0;
      out.push({ deviceId: other.deviceId, name: other.name, modified: other.modified, state: 'ready', newer, ask: newer && other.modifiedMs > seen, words: DEVICE_WORDS.question(other.deviceId), file: other.path, modifiedMs: other.modifiedMs });
    }
    return out;
  }

  // Keep mine, or keep both: nothing changes, and this computer's copy isn't asked about again until theirs changes.
  dismiss(other) {
    const cur = this.current();
    if (!cur) return;
    this.state.projects[cur.id].dismissed = { ...cur.dismissed, [other.deviceId]: other.modifiedMs };
    this.save();
  }

  // Use theirs: only after the person says yes to words that name what is replaced. Their copy replaces this one, and this one goes to
  // the Trash for 30 days. `confirm` asks; `ask` is false until it has been answered.
  async useTheirs({ deviceId, confirm }) {
    const cur = this.current();
    if (!cur) throw new Error('The book folder is not on for this book.');
    const found = (await this.others()).find((other) => other.deviceId === deviceId);
    if (!found) throw new Error(WORDS.notNewer);
    if (found.state !== 'ready') throw new Error(found.words);
    const title = this.workspace.project.title();
    if ((await confirm({ title, deviceId, modified: found.modified })) !== true) return null;
    const id = cur.id;
    const key = Buffer.from(this.workspace.key);
    try {
      try {
        this.workspace.importProject(found.file, { replace: true, projectKey: key });
      } catch (error) {
        // Importing closes the open project first, so it is opened again as it was.
        this.workspace.openProject(id, key);
        throw error.code === 'LOCKED' || error instanceof WrongKeyError ? new Error(WORDS.useTheirsKeys) : error;
      }
      return this.workspace.openProject(id, key);
    } finally {
      key.fill(0);
    }
  }
}

module.exports = { BASE, BOOK_FILE, EXTENSION, MAX_COPY_BYTES, QUIET_MS, STORY, BookFolder, booksIn };
