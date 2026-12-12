'use strict';
// Finding a book folder, and tidying one that has loose files in it.
//
//  - findBookFolder(dir): reads the marker (through the still-syncing guard), and says which of the four app sub-folders exist and
//    which apps have written something in theirs.
//  - looseFiles(dir): the files at the top of a folder that belong to no app (not the marker, not inside an app's sub-folder), each
//    with a kind guessed from its extension.
//  - sortPlan(loose, folders): PROPOSED moves { from, to, app }. It moves nothing and reads nothing from disk.
//  - applySortPlan(plan, { confirmed }): does the moves, and only when `confirmed === true`, which the app sets after asking the
//    person. Whole files, by rename. It never overwrites a file that is already there (it reports it), never touches a file that
//    is already in a sub-folder, and never follows a link. It returns a report.
//
// No Electron, no screen, no dependencies. The file system is a parameter (`options.fs`, shaped like `fs.promises`) for tests.

const nodeFs = require('node:fs');
const path = require('node:path');
const { DEFAULT_FOLDERS, FOLDER_KEYS, MARKER_NAME, MAX_BYTES, WORDS: MARKER_WORDS, isPlainSegment, readMarker } = require('./marker');
const { STILL_SYNCING, WORDS: SYNC_WORDS, checkSettled, readSettled, skippedName } = require('./settled-read');
const { ensureFolder } = require('./safe-write');

// Which app is behind each sub-folder. The app can pass its own names in `options.appNames`.
const APP_NAMES = Object.freeze({ story: 'RT Story Tracker', press: 'RT Press', desk: 'RT Author Desk', audio: 'RT Audio Studio' });

// A guess from the extension, only ever a guess: the person is asked what each file is before anything moves.
const KIND_BY_EXTENSION = Object.freeze({
  audio: ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'opus', 'aac', 'aiff', 'wma'],
  book: ['rtbook'],
  manuscript: ['md', 'markdown', 'txt', 'docx', 'doc', 'odt', 'rtf'],
  publication: ['epub', 'pdf', 'mobi', 'azw3'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'tif', 'tiff'],
});
const KINDS = Object.freeze([...Object.keys(KIND_BY_EXTENSION), 'other']);
// Where a kind goes unless the person says otherwise. A kind with no entry (images, other) is asked about, never moved by a guess.
const APP_FOR_KIND = Object.freeze({ audio: 'audio', book: 'story', manuscript: 'desk', publication: 'press' });

const EXTENSION_KIND = new Map();
for (const [kind, extensions] of Object.entries(KIND_BY_EXTENSION)) for (const extension of extensions) EXTENSION_KIND.set(extension, kind);

const NOT_A_BOOK_FILE = new Set(['desktop.ini', 'thumbs.db']);
const SCAN_DEPTH = 4;
const SCAN_BREADTH = 500;

const ioOf = (options) => (options && options.fs) || nodeFs.promises;
const absent = (error) => Boolean(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR');

async function lstatOrNull(io, file) {
  try {
    return await io.lstat(file);
  } catch (error) {
    if (absent(error)) return null;
    throw error;
  }
}

// Has an app written anything in this sub-folder? Looks a few levels down, never through a link, and ignores temp and hidden files.
async function hasFiles(io, dir, depth = SCAN_DEPTH) {
  let entries;
  try {
    entries = await io.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (absent(error)) return false;
    throw error;
  }
  for (const entry of entries.slice(0, SCAN_BREADTH)) {
    if (entry.name.startsWith('.') || skippedName(entry.name) === 'temp_file') continue;
    if (entry.isFile()) return true;
    if (entry.isDirectory() && depth > 0 && (await hasFiles(io, path.join(dir, entry.name), depth - 1))) return true;
  }
  return false;
}

// What went wrong, in plain words, for a reason from findBookFolder.
const WHY = Object.freeze({
  no_folder: 'That folder is not there.',
  no_marker: 'That folder is not a book folder yet: it has no recon-book.json.',
  syncing: `${STILL_SYNCING}: the book folder’s marker is not on this computer yet. Try again when it has finished.`,
  changing: 'The book folder is still changing. Try again in a moment.',
  too_new: MARKER_WORDS.tooNew,
  unreadable: 'The marker in that folder could not be read.',
});

// { ok: true, dir, marker, folders: { story: { name, exists, hasFiles }, … }, present, wrote, missing, apps } or
// { ok: false, reason, words }. `present` are the keys whose sub-folder is there, `wrote` the apps that have saved something in
// theirs, `missing` the rest. A sub-folder that is a link counts as not there.
async function findBookFolder(dir, options = {}) {
  const io = ioOf(options);
  const names = { ...APP_NAMES, ...(options.appNames || {}) };
  const refuse = (reason, extra = {}) => ({ ok: false, reason, words: WHY[reason] || WHY.unreadable, ...extra });
  let stat;
  try {
    stat = await io.stat(dir);
  } catch (error) {
    if (absent(error)) return refuse('no_folder');
    throw error;
  }
  if (!stat.isDirectory()) return refuse('no_folder');

  const markerPath = path.join(dir, MARKER_NAME);
  const marker = await lstatOrNull(io, markerPath);
  if (marker && marker.size > MAX_BYTES) return refuse('unreadable', { detail: 'too_big' });
  const read = await readSettled(markerPath, { ...options, encoding: 'utf8' });
  if (read.state === 'missing') return refuse('no_marker');
  if (read.state === 'syncing') return refuse('syncing');
  if (read.state !== 'ready') return refuse('changing');
  const parsed = readMarker(read.data);
  if (!parsed.ok) return parsed.reason === 'too_new' ? refuse('too_new', { format: parsed.format }) : refuse('unreadable', { detail: parsed.reason });

  const folders = {};
  const present = [];
  const wrote = [];
  const missing = [];
  for (const key of FOLDER_KEYS) {
    const name = parsed.marker.folders[key];
    const sub = path.join(dir, name);
    const info = await lstatOrNull(io, sub);
    const exists = Boolean(info) && info.isDirectory(); // lstat: a link to a folder is not a folder here
    const written = exists && (await hasFiles(io, sub));
    folders[key] = { name, exists, hasFiles: written };
    if (exists) present.push(key);
    if (written) wrote.push(key);
    else missing.push(key);
  }
  return { ok: true, dir, marker: parsed.marker, folders, present, wrote, missing, apps: names };
}

function kindOf(name) {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return 'other';
  return EXTENSION_KIND.get(name.slice(dot + 1).toLowerCase()) || 'other';
}

// The files at the top of `dir` that belong to no app: [{ name, path, ext, kind, size, modifiedMs }], by name. Left out: the marker,
// hidden files, temp files, macOS online-only stubs, system litter, folders and links. Everything in a sub-folder is some app's.
async function looseFiles(dir, options = {}) {
  const io = ioOf(options);
  let entries;
  try {
    entries = await io.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (absent(error)) return [];
    throw error;
  }
  const found = [];
  for (const entry of entries) {
    const name = entry.name;
    if (!entry.isFile() || name === MARKER_NAME || name.startsWith('.') || NOT_A_BOOK_FILE.has(name.toLowerCase())) continue;
    const skipped = skippedName(name);
    if (skipped === 'temp_file') continue;
    const file = path.join(dir, name);
    let stat;
    try {
      stat = await io.stat(file);
    } catch (error) {
      if (absent(error)) continue;
      throw error;
    }
    // A conflict copy is something to settle between computers, not to file away.
    found.push({ name, path: file, ext: path.extname(name).slice(1).toLowerCase(), kind: skipped ? 'other' : kindOf(name), conflict: Boolean(skipped), size: stat.size, modifiedMs: stat.mtimeMs });
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

// The moves it would propose, [{ from, to, app, kind, name }]. `folders` is the marker's folders ({ story: 'story', … }). A file
// whose kind has no home (an image, an unknown type, a conflict copy) is left out: the app asks the person what it is, sets its
// `kind`, and asks again. `options.appForKind` changes where a kind goes. It moves nothing and reads nothing from disk.
function sortPlan(loose, folders, options = {}) {
  const homes = { ...APP_FOR_KIND, ...(options.appForKind || {}) };
  const plan = [];
  for (const item of Array.isArray(loose) ? loose : []) {
    if (!item || typeof item.path !== 'string' || typeof item.name !== 'string' || item.conflict) continue;
    const app = homes[item.kind];
    if (!FOLDER_KEYS.includes(app)) continue;
    const folder = folders && folders[app];
    if (!isPlainSegment(folder) || path.basename(item.path) !== item.name) continue;
    plan.push({ from: item.path, to: path.join(path.dirname(item.path), folder, item.name), app, kind: item.kind, name: item.name });
  }
  return plan;
}

const REFUSED_WORDS = 'Nothing was moved. Sorting needs your permission first.';

// Does the moves. `options.confirmed` must be exactly true, set by the app after the person said yes. Also: `folders` (the marker's
// folders, default names if none), `only` (one app key or a list: moves for other apps are left alone), `waitMs` (the pause that
// decides a file is not still changing, default 200), `fs` and `sleep` for tests.
// Returns { ok, refused, moved, skipped, failed, words }. A move is skipped, with a reason, when the file is gone, is not a plain
// file, is still changing or syncing, is for an app not asked for, or when a file with that name is already there (nothing is
// ever overwritten). A rename that the file system refuses is `failed`.
async function applySortPlan(plan, options = {}) {
  const report = { ok: false, refused: false, moved: [], skipped: [], failed: [], words: '' };
  if (!options || options.confirmed !== true) return { ...report, refused: true, reason: 'not_confirmed', words: REFUSED_WORDS };
  const io = ioOf(options);
  const folders = { ...DEFAULT_FOLDERS, ...(options.folders || {}) };
  const only = options.only === undefined ? null : [].concat(options.only);
  const waitMs = Number.isFinite(options.waitMs) ? options.waitMs : 200;
  for (const move of Array.isArray(plan) ? plan : []) {
    const skip = (reason, extra = {}) => report.skipped.push({ from: move && move.from, to: move && move.to, app: move && move.app, reason, ...extra });
    if (!move || typeof move.from !== 'string' || typeof move.to !== 'string') {
      skip('bad_move');
      continue;
    }
    // A move is always: <book>/<name> into <book>/<an app's sub-folder>/<same name>. Anything else is not a move made by sortPlan.
    const book = path.dirname(move.from);
    const name = path.basename(move.from);
    const folder = path.basename(path.dirname(move.to));
    const shaped = path.isAbsolute(move.from) && path.dirname(path.dirname(move.to)) === book && path.basename(move.to) === name;
    if (!shaped || !FOLDER_KEYS.includes(move.app) || folders[move.app] !== folder || !isPlainSegment(folder)) {
      skip('bad_move');
      continue;
    }
    if (only && !only.includes(move.app)) {
      skip('other_app');
      continue;
    }
    if (name === MARKER_NAME || name.startsWith('.') || skippedName(name)) {
      skip('not_movable');
      continue;
    }
    try {
      // Only the top of a book folder is ever sorted: the folder the file is in must be the one with the marker. A file already
      // inside an app's sub-folder (or any other folder) belongs to somebody and is never moved.
      const marker = await lstatOrNull(io, path.join(book, MARKER_NAME));
      if (!marker || !marker.isFile()) {
        skip('not_a_book_folder');
        continue;
      }
      const source = await lstatOrNull(io, move.from);
      if (!source) {
        skip('missing');
        continue;
      }
      if (!source.isFile()) {
        skip('not_a_file'); // a link or a folder is never moved
        continue;
      }
      const quiet = await checkSettled(move.from, { fs: io, waitMs, sleep: options.sleep });
      if (quiet.state !== 'ready') {
        skip(quiet.state === 'syncing' ? 'syncing' : 'changing', { words: SYNC_WORDS[quiet.state === 'syncing' ? 'syncing' : 'changing'](name) });
        continue;
      }
      const target = await ensureFolder(book, folder, { fs: io }); // refuses a link, and a folder outside the book
      const destination = path.join(target, name);
      if (await lstatOrNull(io, destination)) {
        skip('exists', { words: `${name} is already in ${folder}, so the one here was left where it is.` });
        continue;
      }
      await io.rename(move.from, destination);
      report.moved.push({ from: move.from, to: destination, app: move.app });
    } catch (error) {
      report.failed.push({ from: move.from, to: move.to, app: move.app, reason: (error && error.code) || 'failed' });
    }
  }
  report.ok = report.failed.length === 0;
  const parts = [`${report.moved.length} moved`];
  if (report.skipped.length) parts.push(`${report.skipped.length} left where ${report.skipped.length === 1 ? 'it was' : 'they were'}`);
  if (report.failed.length) parts.push(`${report.failed.length} could not be moved`);
  report.words = `${parts.join(', ')}. Nothing was overwritten or deleted.`;
  return report;
}

module.exports = { APP_FOR_KIND, APP_NAMES, KINDS, WHY, applySortPlan, findBookFolder, kindOf, looseFiles, sortPlan };
