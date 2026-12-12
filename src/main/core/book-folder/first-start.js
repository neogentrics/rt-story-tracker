'use strict';
// The first start of an app: "Have you used these apps before?", asked before any tutorial. The wording and the state are here, and
// there is no screen: the app shows the question and the buttons itself.
//
//  - firstStartQuestion({ appName, apps }): the question and its two answers, yes and no.
//  - afterYes(folder): the person pointed at the book folder they were working in. It reads the folder (findBookFolder) and says what
//    was found and what is missing, and whether there are loose files to offer to sort (the app asks first: SORT_QUESTION).
//  - afterNo({ parent, title, appFolder }): start fresh. It makes a new book folder named for the title, never over one that is
//    already there, makes only the calling app's own sub-folder in it, and writes the marker last.
//
// Every app still works with no book folder at all. Nothing here runs unless the person answers.
//
// No Electron, no screen, no dependencies. The file system is a parameter (`options.fs`, shaped like `fs.promises`) for tests.

const nodeFs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { cleanText, isPlainSegment, makeMarker } = require('./marker');
const { APP_NAMES, findBookFolder, looseFiles } = require('./finder');
const { SafeWriteError, ensureFolder, writeMarkerLast } = require('./safe-write');

// The words the owner chose for the warning, said before anyone saves a file outside the book folder.
const OUTSIDE_WARNING = "If you keep it outside this folder, these apps won't be able to track it.";
// Asked before anything is sorted. Then the app asks what each file is.
const SORT_QUESTION = 'Some files in this folder are not in an app’s folder yet. May these apps sort them into the right folders? You will be asked what each file is first, and nothing is deleted or overwritten.';

const WORDS = Object.freeze({
  general: 'Have you used these apps before?',
  named: (name) => `Have you used ${name} before?`,
  yes: 'Yes',
  no: 'No',
  where: 'Where is the book folder you were working in?',
  fresh: 'Start fresh with a new book folder.',
  outsideWarning: OUTSIDE_WARNING,
  sortQuestion: SORT_QUESTION,
});

const NAME_MAX = 60;
const FOLDER_TITLE_MAX = 80;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

// { question, named, answers: [{ id: 'yes', label }, { id: 'no', label }], after: { yes, no } }. `appName` is the app asking. `apps`
// are the apps the person may have used before (names, or objects with a `name`). If that is one app other than the one asking, the
// question names it ("Have you used RT Story Tracker before?"); otherwise it asks about "these apps".
function firstStartQuestion({ appName, apps } = {}) {
  const self = cleanText(typeof appName === 'string' ? appName : '', NAME_MAX).toLowerCase();
  const names = [];
  for (const entry of Array.isArray(apps) ? apps : []) {
    const name = cleanText(typeof entry === 'string' ? entry : entry && entry.name, NAME_MAX);
    if (name && name.toLowerCase() !== self && !names.some((known) => known.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  const named = names.length === 1 ? names[0] : null;
  return {
    question: named ? WORDS.named(named) : WORDS.general,
    named,
    answers: [{ id: 'yes', label: WORDS.yes }, { id: 'no', label: WORDS.no }],
    after: { yes: WORDS.where, no: WORDS.fresh },
  };
}

const listOf = (keys, names) => keys.map((key) => names[key] || key).join(', ');

// What the person is told about a folder they pointed the app at. Returns:
//   { ok: true, book: { bookId, title, createdBy, createdAt }, marker, folders, found, missing, loose, askToSort, sortQuestion, words }
//   { ok: false, reason, words, loose }
// `found` are the apps that have saved something in the folder, `missing` the apps that haven't yet. A marker still syncing says so.
async function afterYes(folder, options = {}) {
  const result = await findBookFolder(folder, options);
  if (!result.ok) return { ok: false, reason: result.reason, words: result.words, loose: [], askToSort: false };
  const loose = await looseFiles(folder, options);
  const names = result.apps || APP_NAMES;
  const lines = [`Found the book “${result.marker.title}”.`];
  lines.push(result.wrote.length ? `Saved here so far: ${listOf(result.wrote, names)}.` : 'No app has saved anything in it yet.');
  if (result.wrote.length && result.missing.length) lines.push(`Nothing here yet from: ${listOf(result.missing, names)}.`);
  const askToSort = loose.some((file) => !file.conflict);
  if (askToSort) lines.push(`${loose.length} loose ${loose.length === 1 ? 'file is' : 'files are'} not in an app’s folder.`);
  const { bookId, title, createdBy, createdAt } = result.marker;
  return {
    ok: true,
    book: { bookId, title, createdBy, createdAt },
    marker: result.marker,
    folders: result.folders,
    found: result.wrote,
    missing: result.missing,
    loose,
    askToSort,
    sortQuestion: SORT_QUESTION,
    words: lines.join(' '),
  };
}

// A folder name for the book, from its title: no separators or other characters a computer refuses, no leading or trailing dots or
// spaces, not a name Windows reserves, 80 characters at most. A title with nothing usable in it becomes "New book".
function folderNameFor(title) {
  let name = cleanText(typeof title === 'string' ? title : '', 200)
    .replace(/[<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '');
  name = Array.from(name).slice(0, FOLDER_TITLE_MAX).join('').replace(/[.\s]+$/, '');
  if (!name) return 'New book';
  return WINDOWS_RESERVED.test(name) ? `${name} book` : name;
}

const KNOWN_FAILURES = new Set(['bad_root', 'no_root', 'bad_folder', 'symlink', 'outside', 'not_folder', 'not_file', 'bad_marker', 'other_book', 'too_new']);

// Start fresh. `parent` is the folder the person chose to keep their books in (it must be there already). `title` names the book and,
// cleaned, its folder: if that folder is already there the next free one is used ("Title 2"), and nothing existing is touched.
// `appFolder` is the calling app's own sub-folder (its name in the marker, such as "story"): the only sub-folder made. Also:
// `bookId` (the book's stable id; one is made if the app has none), `createdBy` (the app's name), `createdAt`, `folders` (names
// other than the four defaults). The marker is written last, so a book folder that didn't finish has no marker, and the empty
// folders this call made are removed.
// Returns { ok: true, folder, appFolderPath, markerPath, marker } or { ok: false, reason }.
async function afterNo({ parent, title, appFolder, bookId, createdBy, createdAt, folders } = {}, options = {}) {
  const io = (options && options.fs) || nodeFs.promises;
  const made = makeMarker({
    bookId: bookId === undefined ? crypto.randomUUID() : bookId,
    title,
    createdBy: createdBy === undefined ? 'Recon Towers app' : createdBy,
    createdAt: createdAt === undefined ? new Date().toISOString() : createdAt,
    folders,
  });
  if (!made.ok) return { ok: false, reason: made.reason, field: made.field };
  if (typeof appFolder !== 'string' || !isPlainSegment(appFolder) || !Object.values(made.marker.folders).includes(appFolder)) {
    return { ok: false, reason: 'bad_app_folder' };
  }
  if (typeof parent !== 'string' || !path.isAbsolute(parent)) return { ok: false, reason: 'bad_parent' };
  try {
    if (!(await io.stat(parent)).isDirectory()) return { ok: false, reason: 'no_parent' };
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return { ok: false, reason: 'no_parent' };
    throw error;
  }

  // A name that differs from one already there only by capitals is the same folder in Windows, on a Mac and in most cloud folders.
  const taken = new Set((await io.readdir(parent)).map((entry) => entry.toLowerCase()));
  const base = folderNameFor(title);
  let folder = null;
  for (let n = 1; n <= 99 && !folder; n += 1) {
    const name = n === 1 ? base : `${base} ${n}`;
    if (taken.has(name.toLowerCase())) continue;
    const candidate = path.join(parent, name);
    try {
      await io.mkdir(candidate); // not recursive: it fails if anything is already called that, so nothing is ever reused or replaced
      folder = candidate;
    } catch (error) {
      if (!error || error.code !== 'EEXIST') throw error;
    }
  }
  if (!folder) return { ok: false, reason: 'name_taken' };

  try {
    const appFolderPath = await ensureFolder(folder, appFolder, { fs: io });
    const markerPath = await writeMarkerLast(folder, made.marker, { fs: io });
    return { ok: true, folder, appFolderPath, markerPath, marker: made.marker };
  } catch (error) {
    // Take back only what this call made, and only if it is still empty (rmdir refuses a folder with anything in it).
    await io.rmdir(path.join(folder, appFolder)).catch(() => {});
    await io.rmdir(folder).catch(() => {});
    if (error instanceof SafeWriteError && KNOWN_FAILURES.has(error.code)) return { ok: false, reason: error.code };
    throw error;
  }
}

module.exports = { OUTSIDE_WARNING, SORT_QUESTION, WORDS, afterNo, afterYes, firstStartQuestion, folderNameFor };
