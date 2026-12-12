'use strict';
// Safe writes into a book folder. An app writes only inside its own sub-folder, and always a whole file: the bytes go to a temp file
// in the same folder, are flushed to disk, and then one rename puts the file in place. A crash or a power cut at any point leaves
// either the old file whole or the new file whole, never half of one. (A cloud folder can't make a half-written file look like a
// finished one to the other computers either: the file only gets its real name when it is complete.)
//
// No Electron, no screen, no dependencies. It touches nothing but:
//  - the sub-folder named by the caller (made when it is missing, and never followed out of the root if it is a link),
//  - its own temp file, which it removes if the write fails,
//  - the marker at the root, through `writeMarkerLast`, which is meant to be called after everything else.
// It never lists, edits or deletes anything else, so it can never touch another app's sub-folder.
//
// The file system is a parameter (`options.fs`, shaped like `fs.promises`) so a test can make any step fail.

const nodeFs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MARKER_NAME, MAX_BYTES, isPlainSegment, makeMarker, readMarker } = require('./marker');

const NAME_MAX = 150; // the temp name adds about 25 characters, and file names stop at 255 bytes

class SafeWriteError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'SafeWriteError';
    this.code = code;
    Object.assign(this, extra);
  }
}

// A file name that can be written: one plain segment, no leading dot, and never a name that ends .tmp (those are temp files, and
// other apps never read one).
function badName(name) {
  if (typeof name !== 'string' || !isPlainSegment(name, { max: NAME_MAX })) return true;
  if (name.startsWith('.')) return true;
  return name.toLowerCase().endsWith('.tmp');
}

const ioOf = (options) => (options && options.fs) || nodeFs.promises;

async function lstatOrNull(io, file) {
  try {
    return await io.lstat(file);
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    throw error;
  }
}

// The root must be there already: an app never invents a book folder out of a mistyped path.
async function rootOf(io, root) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new SafeWriteError('bad_root', 'The book folder must be a full path.');
  let real;
  try {
    const stat = await io.stat(root);
    if (!stat.isDirectory()) throw new SafeWriteError('no_root', 'The book folder is not a folder.');
    real = await io.realpath(root);
  } catch (error) {
    if (error instanceof SafeWriteError) throw error;
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) throw new SafeWriteError('no_root', 'The book folder is not there.');
    throw error;
  }
  return real;
}

// Is `dir` still a real folder directly inside the root? Checked after making it and again just before the swap, so a link put in
// its place between the two can't lead the write out of the root.
async function stillInside(io, realRoot, dir) {
  const stat = await lstatOrNull(io, dir);
  if (!stat) throw new SafeWriteError('not_folder', 'The folder went away.');
  if (stat.isSymbolicLink()) throw new SafeWriteError('symlink', 'That folder is a link, and a link is never followed out of the book folder.');
  if (!stat.isDirectory()) throw new SafeWriteError('not_folder', 'That name is a file, not a folder.');
  const real = await io.realpath(dir);
  if (path.dirname(real) !== realRoot) throw new SafeWriteError('outside', 'That folder is not inside the book folder.');
}

// The sub-folder of the root, made when it is missing. Returns its path as the caller named it.
async function folderIn(io, root, folder, { create }) {
  const realRoot = await rootOf(io, root);
  const dir = path.join(root, folder);
  let stat = await lstatOrNull(io, dir);
  if (!stat && create) {
    try {
      await io.mkdir(dir); // not recursive: the root is there, and nothing above it is made
    } catch (error) {
      if (!error || error.code !== 'EEXIST') throw error;
    }
  } else if (!stat) {
    return { realRoot, dir: null };
  }
  await stillInside(io, realRoot, dir);
  return { realRoot, dir };
}

async function flushFolder(io, dir) {
  // Makes the rename itself survive a power cut. Windows can't open a folder, and some file systems refuse: that is fine.
  let handle;
  try {
    handle = await io.open(dir, 'r');
    await handle.sync();
  } catch {
    // best effort
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

// Temp file, flush, rename. `check` runs just before the rename.
async function swapIn(io, dir, name, data, check) {
  if (typeof data !== 'string' && !(data instanceof Uint8Array)) throw new SafeWriteError('bad_data', 'Only text or bytes can be written.');
  const target = path.join(dir, name);
  const existing = await lstatOrNull(io, target);
  if (existing && !existing.isFile()) throw new SafeWriteError('not_file', 'There is something else with that name already.');
  const temp = path.join(dir, `${name}.${process.pid}-${crypto.randomBytes(6).toString('hex')}.tmp`);
  let handle = null;
  try {
    handle = await io.open(temp, 'wx'); // wx: never opens a temp file that is already there
    await handle.writeFile(data);
    await handle.sync();
    await handle.close();
    handle = null;
    await check();
    await io.rename(temp, target);
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await io.unlink(temp).catch(() => {}); // our own temp file only. If even this fails, the temp name keeps it from being read
    throw error;
  }
  await flushFolder(io, dir);
  return target;
}

// Writes `data` as <root>/<appFolder>/<name>, whole, and returns that path. `appFolder` is the caller's own sub-folder.
// Throws a SafeWriteError with a `code`: bad_root, no_root, bad_folder, bad_name, bad_data, symlink, outside, not_folder, not_file.
async function writeWhole(root, appFolder, name, data, options = {}) {
  const io = ioOf(options);
  if (!isPlainSegment(appFolder)) throw new SafeWriteError('bad_folder', 'That is not a folder name an app can write in.');
  if (badName(name)) throw new SafeWriteError('bad_name', 'That is not a file name an app can write.');
  if (typeof data !== 'string' && !(data instanceof Uint8Array)) throw new SafeWriteError('bad_data', 'Only text or bytes can be written.');
  const { realRoot, dir } = await folderIn(io, root, appFolder, { create: true });
  return swapIn(io, dir, name, data, () => stillInside(io, realRoot, dir));
}

// Makes the caller's own sub-folder if it is missing, and returns its path. Used when a book folder is first made.
async function ensureFolder(root, appFolder, options = {}) {
  const io = ioOf(options);
  if (!isPlainSegment(appFolder)) throw new SafeWriteError('bad_folder', 'That is not a folder name an app can write in.');
  const { dir } = await folderIn(io, root, appFolder, { create: true });
  return dir;
}

// Writes recon-book.json at the root, by the same method, and returns its path. Call it after everything else has been written: a
// folder without a marker is not yet a book, so a crash earlier leaves nothing that looks finished. It refuses a marker with a
// field it doesn't know (nothing secret can get in), never replaces the marker of another book, and never replaces one made by a
// newer format.
async function writeMarkerLast(root, marker, options = {}) {
  const io = ioOf(options);
  const made = makeMarker(marker);
  if (!made.ok) throw new SafeWriteError('bad_marker', `The marker is not valid: ${made.reason}.`, { reason: made.reason, field: made.field });
  const realRoot = await rootOf(io, root);
  const target = path.join(root, MARKER_NAME);
  const existing = await lstatOrNull(io, target);
  if (existing && existing.isFile() && existing.size <= MAX_BYTES) {
    const old = readMarker(await io.readFile(target));
    if (!old.ok && old.reason === 'too_new') throw new SafeWriteError('too_new', 'A newer app made this marker. Update this app first.');
    if (old.ok && old.marker.bookId !== made.marker.bookId) throw new SafeWriteError('other_book', 'This folder already belongs to another book.');
  }
  return swapIn(io, root, MARKER_NAME, made.text, async () => {
    const again = await io.realpath(root);
    if (again !== realRoot) throw new SafeWriteError('outside', 'The book folder moved while it was being written.');
  });
}

module.exports = { NAME_MAX, SafeWriteError, badName, ensureFolder, writeMarkerLast, writeWhole };
