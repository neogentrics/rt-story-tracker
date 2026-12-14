'use strict';
// Finding a book folder again after it has been moved or renamed, by the book id in its marker (recon-book.json) and not by its old
// path. recon-core's book-folder piece reads one folder it is pointed at and does not search, so this is this app's own, and small.
//
// It looks only in places a person would sensibly have put it, and nowhere else:
//   - the folder it used to be in, and the folders inside that, two deep;
//   - the old folder's name inside the folders beside it (and beside the folder above);
//   - Documents, Desktop and Downloads, two deep;
//   - the cloud-sync folders that exist by their usual names (OneDrive, Dropbox, Google Drive, iCloud Drive, Syncthing), two deep.
// The only file it ever reads is a folder's small recon-book.json, through the shared still-syncing guard, so a marker that is still
// syncing or changing is skipped and counted. It never follows a link (a link is not looked into, and a marker that is a link is not
// read), never leaves the folders named above, never moves, copies or deletes anything, and stops at the limits it is given: a number
// of folders and a time. It gives the event loop a turn after every folder, so the window never freezes.
const nodeFs = require('node:fs');
const path = require('node:path');
const { MARKER_NAME, readMarker } = require('./core/book-folder/marker');
const { readSettled } = require('./core/book-folder/settled-read');

const DEPTH = 2;
// These are parameters, so a test gives smaller ones and a clock of its own.
const LIMITS = Object.freeze({ maxFolders: 3000, maxMs: 10000, maxEntries: 400 });
const SKIP = new Set(['node_modules']);
// Usual names of cloud-sync folders in a person's home folder. A folder that isn't there is skipped. OneDrive for work or school is
// "OneDrive - Name", so any name that starts with OneDrive is taken.
const CLOUD_NAMES = Object.freeze(['Dropbox', 'Google Drive', 'GoogleDrive', 'iCloud Drive', 'iCloudDrive', 'Syncthing', 'Sync']);
const CLOUD_PATHS = Object.freeze([['Library', 'Mobile Documents', 'com~apple~CloudDocs']]);
const PLACES = Object.freeze(['Documents', 'Desktop', 'Downloads']);

const absent = (error) => Boolean(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR');

async function lstatOrNull(io, file) {
  try {
    return await io.lstat(file);
  } catch (error) {
    if (absent(error)) return null;
    throw error;
  }
}

// The folders inside one, never through a link: a link to a folder is not a folder here.
async function childFolders(io, dir, maxEntries) {
  let entries;
  try {
    entries = await io.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (absent(error) || error.code === 'EACCES' || error.code === 'EPERM') return [];
    throw error;
  }
  return entries.slice(0, maxEntries).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIP.has(entry.name)).map((entry) => path.join(dir, entry.name));
}

// Where to look, in order: [{ dir, depth }] where depth is how many folders down from `dir` to look (0 is `dir` alone).
async function placesToLook({ oldFolder, home, io, maxEntries, cloud = CLOUD_NAMES }) {
  const places = [];
  const name = path.basename(oldFolder);
  const parent = path.dirname(oldFolder);
  places.push({ dir: parent, depth: DEPTH });
  // The old name in the folders beside it, and beside the folder above.
  const grand = path.dirname(parent);
  if (grand !== parent) places.push({ dir: path.join(grand, name), depth: 0 });
  for (const level of new Set([parent, grand])) {
    for (const sibling of await childFolders(io, level, maxEntries)) places.push({ dir: path.join(sibling, name), depth: 0 });
  }
  if (home) {
    for (const place of PLACES) places.push({ dir: path.join(home, place), depth: DEPTH });
    let names = [];
    try {
      names = (await io.readdir(home)).filter((entry) => /^OneDrive\b/i.test(entry));
    } catch {
      // No home folder to look in.
    }
    for (const entry of [...names.sort(), ...cloud]) places.push({ dir: path.join(home, entry), depth: DEPTH });
    for (const parts of CLOUD_PATHS) places.push({ dir: path.join(home, ...parts), depth: DEPTH });
  }
  return places;
}

// A match's story folder lists its newest file, for the person to tell two apart (the marker's own time if there is none). Only names
// and times: nothing in it is read.
async function lastWritten(io, folder, story, markerMs, maxEntries) {
  let newest = 0;
  try {
    const dir = path.join(folder, story);
    for (const entry of (await io.readdir(dir, { withFileTypes: true })).slice(0, maxEntries)) {
      if (!entry.isFile()) continue;
      const info = await lstatOrNull(io, path.join(dir, entry.name));
      if (info?.isFile() && info.mtimeMs > newest) newest = info.mtimeMs;
    }
  } catch {
    // No story folder, or one that can't be listed: the marker's own time stands.
  }
  return newest || markerMs;
}

// { matches: [{ folder, title, modifiedMs, modified }], syncing, unreadable, looked, stopped }. `stopped` is '' or the limit that ended
// the search ('folders', 'time', 'cancelled'). Options: bookId, oldFolder, home, avoid (a function: folders not to offer, such as the
// app's own storage), limits, now, tick, cancelled (a function), fs, and the shared piece's read options (waitMs, sleep).
async function findByBookId({ bookId, oldFolder, home = '', avoid = () => false, limits = {}, now = Date.now, tick = () => new Promise((resolve) => setImmediate(resolve)), cancelled = () => false, io = null, read = {}, cloud } = {}) {
  const fs = io || nodeFs.promises;
  const max = { ...LIMITS, ...limits };
  const started = now();
  const result = { matches: [], syncing: 0, unreadable: 0, links: 0, looked: 0, stopped: '' };
  const seen = new Set();
  const stop = () => {
    if (cancelled()) result.stopped = 'cancelled';
    else if (result.looked >= max.maxFolders) result.stopped = 'folders';
    else if (now() - started >= max.maxMs) result.stopped = 'time';
    return result.stopped;
  };

  // One folder: is its marker this book's? Only that file is read, and only through the still-syncing guard.
  async function look(dir) {
    result.looked += 1;
    const file = path.join(dir, MARKER_NAME);
    const info = await lstatOrNull(fs, file);
    if (info && !info.isFile()) {
      result.links += 1; // a link, or a folder, called that: never followed
      return;
    }
    const got = await readSettled(file, { ...read, fs, encoding: 'utf8' });
    if (got.state === 'syncing' || got.state === 'changing') {
      result.syncing += 1;
      return;
    }
    if (got.state !== 'ready') return;
    const parsed = readMarker(got.data);
    if (!parsed.ok) {
      result.unreadable += 1;
      return;
    }
    if (parsed.marker.bookId !== bookId || path.resolve(dir) === path.resolve(oldFolder) || avoid(dir)) return;
    const modifiedMs = await lastWritten(fs, dir, parsed.marker.folders.story, got.mtimeMs ?? 0, max.maxEntries);
    result.matches.push({ folder: dir, title: parsed.marker.title, modifiedMs, modified: new Date(modifiedMs).toISOString() });
  }

  places: for (const place of await placesToLook({ oldFolder, home, io: fs, maxEntries: max.maxEntries, cloud })) {
    const top = await lstatOrNull(fs, place.dir);
    // A place that isn't there is skipped, and one that is a link is not looked into: it leads out of the folders named.
    if (!top) continue;
    if (!top.isDirectory()) {
      if (top.isSymbolicLink()) result.links += 1;
      continue;
    }
    let level = [place.dir];
    for (let depth = 0; depth <= place.depth && level.length; depth += 1) {
      const next = [];
      for (const dir of level) {
        const key = path.resolve(dir);
        if (seen.has(key)) continue;
        seen.add(key);
        if (stop()) break places;
        await tick();
        await look(dir);
        if (depth < place.depth) next.push(...(await childFolders(fs, dir, max.maxEntries)));
      }
      level = next;
    }
  }
  result.matches.sort((a, b) => b.modifiedMs - a.modifiedMs || a.folder.localeCompare(b.folder));
  return result;
}

module.exports = { CLOUD_NAMES, DEPTH, LIMITS, findByBookId, placesToLook };
