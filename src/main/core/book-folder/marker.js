'use strict';
// The marker file at the root of a book folder: recon-book.json. It says "this folder is one book" and which sub-folder belongs to
// which app, so every Recon Towers app finds the same book, and finds it again if the folder is moved (by the book id, never by
// the path). It is small, it is written last, and it can never hold a password, a key or any of the story.
//
// No Electron, no screen, no dependencies. Pure: it makes and reads text and touches no file. `safe-write.js` writes it.
//
// Rules, all tested:
//  - Writing rejects any field it doesn't know, so nobody can put a password, a key or story text into it by adding a field.
//  - Every string is cleaned of control and bidirectional characters and cut to a limit.
//  - A sub-folder name is one plain path segment: no separators, no dots-only, no drive letters, 40 characters at most.
//  - Reading takes at most 16 KB, drops keys it doesn't know, and says "too new" for a higher format number rather than guess.

const MARKER_NAME = 'recon-book.json';
const FORMAT = 1;
const MAX_BYTES = 16 * 1024;
const DEFAULT_FOLDERS = Object.freeze({ story: 'story', press: 'press', desk: 'desk', audio: 'audio' });
const FOLDER_KEYS = Object.freeze(Object.keys(DEFAULT_FOLDERS));
const FOLDER_NAME_MAX = 40;
const LIMITS = Object.freeze({ title: 200, createdBy: 60, createdAt: 40 });

// What the person reads when a marker was made by a newer format than this copy knows.
const WORDS = Object.freeze({ tooNew: 'Update this app to open this book folder' });

// Control characters (C0, DEL, C1) and the characters that change which way text runs, which can make a name look like another.
const CONTROL_OR_BIDI = /[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/g;
const HAS_CONTROL_OR_BIDI = /[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/;
const BOOK_ID = /^[A-Za-z0-9._-]{1,100}$/;
// Names Windows will not let a file or folder have, with or without an extension.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const WINDOWS_BAD_CHARS = /[<>:"/\\|?*]/;

// A string cleaned of control and bidi characters, trimmed, and cut to `max` characters (whole characters, not half of one).
function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(CONTROL_OR_BIDI, '').trim();
  const chars = Array.from(cleaned);
  return (chars.length > max ? chars.slice(0, max).join('') : cleaned).trim();
}

// One plain path segment: the only kind of name that can never leave the folder it is joined to. This is a test, not a cleaner.
function isPlainSegment(name, { max = FOLDER_NAME_MAX } = {}) {
  if (typeof name !== 'string') return false;
  if (name.length === 0 || Array.from(name).length > max) return false;
  if (HAS_CONTROL_OR_BIDI.test(name)) return false; // also covers NUL
  if (WINDOWS_BAD_CHARS.test(name)) return false; // separators and ":", which is where a drive letter and a stream name live
  if (/^\.+$/.test(name)) return false; // ".", ".." and every dots-only name
  if (name !== name.trim() || /[. ]$/.test(name)) return false; // Windows drops a trailing dot or space, so two names could be one
  if (WINDOWS_RESERVED.test(name)) return false;
  return true;
}

function isBookId(value) {
  return typeof value === 'string' && BOOK_ID.test(value);
}

const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });

// The folder names: the four defaults, any of which the caller may rename. Two apps can never share a folder.
function folderNamesOf(input, { strict }) {
  if (input === undefined || input === null) return { ok: true, folders: { ...DEFAULT_FOLDERS } };
  if (typeof input !== 'object' || Array.isArray(input)) return fail('bad_folders');
  if (strict) {
    for (const key of Object.keys(input)) if (!FOLDER_KEYS.includes(key)) return fail('extra_field', { field: `folders.${key}` });
  }
  const folders = {};
  for (const key of FOLDER_KEYS) {
    const given = Object.prototype.hasOwnProperty.call(input, key) ? input[key] : undefined;
    if (given === undefined || given === null) {
      folders[key] = DEFAULT_FOLDERS[key];
    } else if (isPlainSegment(given)) {
      folders[key] = given;
    } else {
      return fail('bad_folder', { field: `folders.${key}` });
    }
  }
  const seen = new Set(Object.values(folders).map((name) => name.toLowerCase())); // a computer may not tell Story from story
  if (seen.size !== FOLDER_KEYS.length) return fail('same_folder', { field: 'folders' });
  return { ok: true, folders };
}

function dateOf(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  const text = cleanText(value, LIMITS.createdAt);
  return text && !Number.isNaN(Date.parse(text)) ? text : '';
}

// The marker's fields after cleaning, or a refusal. `strict` is writing: an unknown field is a refusal. Reading drops it instead.
function build(input, { strict }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('not_marker');
  if (strict) {
    const known = ['format', 'bookId', 'title', 'createdBy', 'createdAt', 'folders'];
    for (const key of Object.keys(input)) {
      if (!known.includes(key)) return fail('extra_field', { field: key }); // a password, a key or story text would arrive this way
    }
    if (input.format !== undefined && input.format !== FORMAT) return fail('bad_format');
  }
  if (!isBookId(input.bookId)) return fail('bad_book_id', { field: 'bookId' });
  const title = cleanText(input.title, LIMITS.title);
  if (!title) return fail('bad_title', { field: 'title' });
  const createdBy = cleanText(input.createdBy, LIMITS.createdBy);
  if (!createdBy) return fail('bad_created_by', { field: 'createdBy' });
  const createdAt = dateOf(input.createdAt);
  if (!createdAt) return fail('bad_created_at', { field: 'createdAt' });
  const named = folderNamesOf(input.folders, { strict });
  if (!named.ok) return named;
  return { ok: true, marker: { format: FORMAT, bookId: input.bookId, title, createdBy, createdAt, folders: named.folders } };
}

// { ok: true, marker, text } with the text to write, or { ok: false, reason, field? }.
function makeMarker(input) {
  const built = build(input, { strict: true });
  if (!built.ok) return built;
  return { ok: true, marker: built.marker, text: `${JSON.stringify(built.marker, null, 2)}\n` };
}

// { ok: true, marker } or { ok: false, reason }. `text` is the file's text (or bytes). Nothing in it is ever run or followed.
function readMarker(text) {
  if (typeof text !== 'string' && !(text instanceof Uint8Array)) return fail('not_text');
  const bytes = typeof text === 'string' ? Buffer.byteLength(text, 'utf8') : text.length;
  if (bytes > MAX_BYTES) return fail('too_big');
  let source = typeof text === 'string' ? text : Buffer.from(text).toString('utf8');
  if (source.charCodeAt(0) === 0xfeff) source = source.slice(1); // a Windows editor's byte order mark
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch {
    return fail('not_json');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('not_marker');
  if (!Number.isInteger(parsed.format) || parsed.format < 1) return fail('bad_format');
  if (parsed.format > FORMAT) return fail('too_new', { format: parsed.format, words: WORDS.tooNew });
  return build(parsed, { strict: false });
}

module.exports = { DEFAULT_FOLDERS, FOLDER_KEYS, FOLDER_NAME_MAX, FORMAT, LIMITS, MARKER_NAME, MAX_BYTES, WORDS, cleanText, isBookId, isPlainSegment, makeMarker, readMarker };
