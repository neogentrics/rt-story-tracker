'use strict';
// Two computers, one file. When a book folder is synced, two computers can both change "the same" file before either has seen the
// other's change, and a sync tool then makes a "conflicted copy" or silently keeps one. So each computer writes only its own file,
// named for the computer: <base>-<deviceId>.<ext>. An app lists the files the other computers wrote, and asks the person: use
// theirs, keep mine, or keep both. Nothing is ever merged for them, and nothing is ever deleted: this file only lists.
//
// No Electron, no screen, no dependencies. The app writes its own file with `writeWhole` from safe-write.js.

const nodeFs = require('node:fs');
const path = require('node:path');
const { skippedName } = require('./settled-read');

const ID_MAX = 40;
const BASE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const EXTENSION = /^[A-Za-z0-9]{1,10}$/;
const CHOICES = Object.freeze(['use_theirs', 'keep_mine', 'keep_both']);

// What the person reads, the same in every app.
const WORDS = Object.freeze({
  useTheirs: 'Use theirs',
  keepMine: 'Keep mine',
  keepBoth: 'Keep both',
  question: (deviceId) => `Another computer (${deviceId}) saved its own copy of this. Use theirs, keep mine, or keep both?`,
});

function problem(code, message) {
  const error = new RangeError(message);
  error.code = code;
  return error;
}

// A device id cleaned to letters, digits and dashes (anything else becomes a dash), 40 characters at most. '' if nothing is left.
function cleanDeviceId(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[^A-Za-z0-9-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+/, '');
  return text.slice(0, ID_MAX).replace(/-+$/, '');
}

function partsOf(base, ext) {
  if (typeof base !== 'string' || !BASE.test(base) || base.includes('..') || /[.-]$/.test(base)) throw problem('bad_base', 'That is not a name a device file can start with.');
  const extension = typeof ext === 'string' ? ext.replace(/^\./, '') : '';
  if (!EXTENSION.test(extension) || extension.toLowerCase() === 'tmp') throw problem('bad_extension', 'That is not an extension a device file can have.');
  return { base, extension };
}

// '<base>-<deviceId>.<ext>'. Throws a RangeError with a `code` (bad_base, bad_extension, bad_device_id) rather than make a name that
// could be another file's.
function fileNameFor(base, deviceId, ext) {
  const { base: start, extension } = partsOf(base, ext);
  const id = cleanDeviceId(deviceId);
  if (!id) throw problem('bad_device_id', 'A device file needs the computer’s id.');
  return `${start}-${id}.${extension}`;
}

// The files the other computers wrote, newest first: [{ deviceId, name, path, size, modifiedMs, modified }]. `ownId` is this
// computer's id, so its own file is left out. It only lists: it reads no file and changes none, and a file that is a temp file or
// a conflict copy is not a device's file and is left out. A folder that isn't there lists nothing.
// Note for the app: one `base` that is the start of another (`list` and `list-2`) makes the dashes ambiguous. Pick bases that aren't.
async function listOtherDevices(dir, base, ext, ownId, options = {}) {
  const io = (options && options.fs) || nodeFs.promises;
  const { base: start, extension } = partsOf(base, ext);
  const own = cleanDeviceId(ownId).toLowerCase();
  if (!own) throw problem('bad_device_id', 'This computer’s id is needed to tell its own file from the others.');
  let entries;
  try {
    entries = await io.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return [];
    throw error;
  }
  const prefix = `${start}-`;
  const suffix = `.${extension}`;
  const found = [];
  for (const entry of entries) {
    const name = entry.name;
    if (!entry.isFile() || skippedName(name)) continue; // a link is not a file here, and a temp or conflict name is no device's
    if (!name.startsWith(prefix) || !name.toLowerCase().endsWith(suffix.toLowerCase()) || name.length <= prefix.length + suffix.length) continue;
    const deviceId = name.slice(prefix.length, name.length - suffix.length);
    if (deviceId !== cleanDeviceId(deviceId) || deviceId.toLowerCase() === own) continue;
    const file = path.join(dir, name);
    let stat;
    try {
      stat = await io.stat(file);
    } catch (error) {
      if (error && error.code === 'ENOENT') continue; // gone since the listing
      throw error;
    }
    found.push({ deviceId, name, path: file, size: stat.size, modifiedMs: stat.mtimeMs, modified: new Date(stat.mtimeMs).toISOString() });
  }
  return found.sort((a, b) => b.modifiedMs - a.modifiedMs || a.name.localeCompare(b.name));
}

module.exports = { CHOICES, ID_MAX, WORDS, cleanDeviceId, fileNameFor, listOtherDevices };
