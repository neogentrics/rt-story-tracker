'use strict';
// Reading a file that other apps and other computers may be writing. A book folder can live in Google Drive, OneDrive, Dropbox or
// iCloud, so a file can be half copied, still changing, or only a placeholder that is online and not on this computer yet. Reading
// one of those gives a broken file or starts a big download nobody asked for. So an app reads through here, and gets one of:
//
//   { state: 'ready', data }   the file looked the same twice, a short wait apart, and was read whole
//   { state: 'changing' }      its size or its time moved between the two looks (or while it was read)
//   { state: 'syncing' }       an online-only placeholder: it has a size but no blocks on disk, or it is a macOS ".icloud" stub,
//                              or reading it timed out. The words are STILL_SYNCING.
//   { state: 'missing' }       it is not there
//   { state: 'skipped' }       the name says not to: a temp file (.tmp) or a conflict copy. Never read, `reason` says which.
//
// No Electron, no screen, no dependencies. The wait, the read timeout and the file system are parameters.

const nodeFs = require('node:fs');
const path = require('node:path');

// What the person reads. 'Still syncing' is the same in every app.
const STILL_SYNCING = 'Still syncing';
const WORDS = Object.freeze({
  syncing: (name) => `${name || 'This file'} is still syncing. Try again when it has finished.`,
  changing: (name) => `${name || 'This file'} is still changing. Try again in a moment.`,
});

// Names a sync tool gives a copy it made because two computers changed one file: Dropbox "(Bob's conflicted copy …)", Syncthing
// ".sync-conflict-…", a "(Case Conflict)", a "(1)" (one or two digits, so "(1965)" is not one) before the extension (Google Drive, Windows). A name that only has the word in
// it, like "Conflict of Kings.rtbook", is a book and is not skipped.
const CONFLICT_NAMES = [/conflicted copy/i, /sync-conflict/i, /case conflict/i, /\([^)]*\bconflict\b[^)]*\)/i, /[-_.]conflict[-_.]/i];
const NUMBERED_COPY = /\(\d{1,2}\)(\.[^.\\/ ]+)?$/;
const ICLOUD_STUB = /^\..+\.icloud$/i;

// null for a name that may be read, or 'temp_file' or 'conflict_copy'.
function skippedName(file) {
  const name = path.basename(String(file));
  if (name.toLowerCase().endsWith('.tmp')) return 'temp_file';
  if (CONFLICT_NAMES.some((pattern) => pattern.test(name)) || NUMBERED_COPY.test(name)) return 'conflict_copy';
  return null;
}

const ioOf = (options) => (options && options.fs) || nodeFs.promises;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function statOrNull(io, file) {
  try {
    return await io.stat(file);
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    throw error;
  }
}

// The two looks, without reading the file. Used by readSettled, and by anything that only wants to know a file is quiet (moving
// a file is no less wrong while it is still being copied).
async function checkSettled(file, options = {}) {
  const io = ioOf(options);
  const waitMs = Number.isFinite(options.waitMs) && options.waitMs >= 0 ? options.waitMs : 300;
  const sleep = options.sleep || pause;
  const name = path.basename(String(file));
  const skipped = skippedName(name);
  if (skipped) return { state: 'skipped', reason: skipped };
  if (ICLOUD_STUB.test(name)) return { state: 'syncing', reason: 'icloud_stub' };
  const first = await statOrNull(io, file);
  if (!first) {
    // macOS keeps an online-only file as a hidden ".name.icloud" stub beside where it would be.
    const stub = await statOrNull(io, path.join(path.dirname(file), `.${name}.icloud`));
    return stub ? { state: 'syncing', reason: 'icloud_stub' } : { state: 'missing' };
  }
  if (!first.isFile()) return { state: 'missing', reason: 'not_a_file' };
  // A placeholder has a size and nothing on disk. Windows reports 0 blocks for EVERY file, so there the count means nothing and
  // only a read that times out is the sign.
  const platform = options.platform || process.platform;
  if (platform !== 'win32' && first.size > 0 && first.blocks === 0) return { state: 'syncing', reason: 'no_blocks' };
  await sleep(waitMs);
  const second = await statOrNull(io, file);
  if (!second) return { state: 'missing' };
  if (second.size !== first.size || second.mtimeMs !== first.mtimeMs) return { state: 'changing' };
  return { state: 'ready', size: second.size, mtimeMs: second.mtimeMs };
}

async function readWithin(io, file, ms) {
  const controller = new AbortController();
  const late = Symbol('late');
  let timer;
  const clock = new Promise((resolve) => {
    timer = setTimeout(() => resolve(late), ms);
  });
  const reading = io.readFile(file, { signal: controller.signal }).then((data) => ({ data }), (error) => ({ error }));
  const outcome = await Promise.race([reading, clock]);
  clearTimeout(timer);
  if (outcome === late) {
    controller.abort();
    return { late: true };
  }
  return outcome;
}

// { state, data? }. Options: waitMs (the pause between the two looks, default 300), readTimeoutMs (default 10000), encoding (give a
// string instead of bytes), fs and sleep (for tests).
async function readSettled(file, options = {}) {
  const io = ioOf(options);
  const looked = await checkSettled(file, options);
  if (looked.state !== 'ready') return looked;
  const timeout = Number.isFinite(options.readTimeoutMs) && options.readTimeoutMs > 0 ? options.readTimeoutMs : 10000;
  const read = await readWithin(io, file, timeout);
  if (read.late) return { state: 'syncing', reason: 'read_timed_out' };
  if (read.error) {
    const code = read.error.code;
    if (code === 'ENOENT') return { state: 'missing' };
    if (code === 'ETIMEDOUT') return { state: 'syncing', reason: 'read_timed_out' };
    if (code === 'EBUSY' || code === 'EAGAIN') return { state: 'changing' };
    throw read.error;
  }
  // One more look after the read: if it moved while we were reading, what we hold may be half of two versions.
  const after = await statOrNull(io, file);
  if (!after) return { state: 'missing' };
  if (after.size !== looked.size || after.mtimeMs !== looked.mtimeMs || read.data.length !== looked.size) return { state: 'changing' };
  const data = typeof options.encoding === 'string' ? read.data.toString(options.encoding) : read.data;
  return { state: 'ready', data, size: looked.size, mtimeMs: looked.mtimeMs };
}

// The words for a result that isn't ready, or '' for one that is.
function wordsFor(result, name) {
  if (!result) return '';
  if (result.state === 'syncing') return WORDS.syncing(name);
  if (result.state === 'changing') return WORDS.changing(name);
  return '';
}

module.exports = { STILL_SYNCING, WORDS, checkSettled, readSettled, skippedName, wordsFor };
