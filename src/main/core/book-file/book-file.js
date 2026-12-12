'use strict';
// The encrypted .rtbook: a book kept in the shared book folder is sealed with the book's password, so nothing readable sits in a
// synced folder. The format is RT Press's (docs/design/rtbook.md, "The encrypted file"), and this piece is the one place that
// writes and reads it, so every app takes this and none writes its own. It has no Electron, no screen and no packages: Node's
// `crypto` only (scrypt for the key, AES-256-GCM for the file).
//
// The file, in bytes:
//    0-3   magic        RTBK
//    4     version      1
//    5     key maker    1 = scrypt
//    6     log2 N       17
//    7     r            8
//    8     p            1
//    9-24  salt         16 random bytes
//   25-36  nonce        12 random bytes, new for every file
//   37..   ciphertext    the plain .rtbook zip, AES-256-GCM
//   last 16 tag          the GCM tag
// The first 37 bytes are passed to GCM as additional authenticated data, so a changed setting, salt or nonce fails like a changed
// byte of the book.
//
// The rules, all tested:
//  - The key is scrypt(NFKC(password) as UTF-8, salt, 2^log2N, r, p), 32 bytes.
//  - A writer (`createSealer`) makes one salt and derives the key once, when the person unlocks the book, so saving doesn't ask for
//    the password or wait for scrypt again. Every file still gets a new nonce, and a key is never used for more than 2^32 files.
//  - A reader checks the settings before scrypt runs (the ranges, and 128 * N * r of memory at most 256 MiB), so a file from
//    anywhere can't make it spend minutes or gigabytes. Every scrypt call is the asynchronous one, with `maxmem` of 320 MiB.
//  - Nothing is returned from a file until its tag has checked. A wrong password and a changed file can't be told apart, and the
//    message doesn't pretend to.
//  - The password and the keys are never logged, stored or put in an error. Buffers this piece owns are zeroed when it is done with them.
const crypto = require('node:crypto');

const MAGIC = Buffer.from('RTBK', 'latin1');
const VERSION = 1;
const KEY_MAKER_SCRYPT = 1;
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const HEADER_BYTES = 37;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
// What a file may ask scrypt to use: 128 * N * r bytes, at most 256 MiB. A file that asks for more is refused before scrypt runs.
const MEMORY_CAP = 256 * 1024 * 1024;
// What is passed to scrypt as `maxmem`: the cap and room for the rest. Node's own default, 32 MiB, is too small for a normal file.
const MAXMEM = 320 * 1024 * 1024;
const MAX_FILES_PER_KEY = 2 ** 32;

const DEFAULTS = Object.freeze({ logN: 17, r: 8, p: 1 });
const LIMITS = Object.freeze({ logN: Object.freeze([14, 20]), r: Object.freeze([1, 16]), p: Object.freeze([1, 4]) });

// What the person reads. The same in every app.
const WORDS = Object.freeze({
  not_rtbook: 'This isn’t an encrypted book file',
  too_new: 'This book file was made by a newer version of the app. Update the app to open it',
  bad_settings: 'This file asks for more than this app will spend to open it',
  wrong_password_or_changed: 'The password is wrong, or the file was changed',
  empty_password: 'The password can’t be empty',
  closed: 'This book is locked again. Unlock it to save',
  used_up: 'This book has been saved too many times with one unlock. Lock it and unlock it again',
});

class BookFileError extends Error {
  constructor(code) {
    super(WORDS[code]);
    this.name = 'BookFileError';
    this.code = code;
  }
}

const inRange = (value, [low, high]) => Number.isInteger(value) && value >= low && value <= high;

// Is this a set of scrypt settings the piece will run? Asked before anything is derived. They have to be in the ranges, and the
// memory they ask for, 128 * N * r bytes, can be no more than 256 MiB (log2 N 17 with r 8 uses 128 MiB; log2 N 20 with r 16
// would use 2 GiB). Both are the file format's own rules.
function checkSettings({ logN, r, p }) {
  if (!inRange(logN, LIMITS.logN) || !inRange(r, LIMITS.r) || !inRange(p, LIMITS.p)) throw new BookFileError('bad_settings');
  if (128 * 2 ** logN * r > MEMORY_CAP) throw new BookFileError('bad_settings');
}

// The password as bytes: NFKC first, so the same word typed on another keyboard or another system is the same key. The caller
// zeroes the bytes.
function passwordBytes(password) {
  if (typeof password !== 'string') throw new TypeError('The password must be text');
  const normal = password.normalize('NFKC');
  if (normal === '') throw new BookFileError('empty_password');
  return Buffer.from(normal, 'utf8');
}

// The 32-byte key for a password, a salt and the settings. The caller zeroes it.
async function deriveKey(password, salt, { logN = DEFAULTS.logN, r = DEFAULTS.r, p = DEFAULTS.p } = {}) {
  checkSettings({ logN, r, p });
  const secret = passwordBytes(password);
  try {
    return await new Promise((resolve, reject) => {
      // Looked up each time, so a test can watch whether scrypt ran.
      crypto.scrypt(secret, salt, KEY_BYTES, { N: 2 ** logN, r, p, maxmem: MAXMEM }, (error, key) => {
        if (error) reject(new BookFileError('bad_settings'));
        else resolve(key);
      });
    });
  } finally {
    secret.fill(0);
  }
}

function headerOf({ logN, r, p }, salt, nonce) {
  return Buffer.concat([MAGIC, Buffer.from([VERSION, KEY_MAKER_SCRYPT, logN, r, p]), salt, nonce]);
}

const asBuffer = (data) => (Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength));

function sealWith(key, settings, salt, nonce, plain) {
  const header = headerOf(settings, salt, nonce);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(header);
  const parts = [cipher.update(asBuffer(plain)), cipher.final()];
  const file = Buffer.concat([header, ...parts, cipher.getAuthTag()]);
  parts.forEach((part) => part.fill(0));
  return file;
}

// The writer for one unlock of a book. It makes the salt and derives the key once, which takes a moment; each `seal` after that is
// quick. `close` zeroes the key, and after it nothing more can be sealed.
async function createSealer(password, { logN = DEFAULTS.logN, r = DEFAULTS.r, p = DEFAULTS.p } = {}) {
  const settings = { logN, r, p };
  checkSettings(settings);
  const salt = crypto.randomBytes(SALT_BYTES);
  let key = await deriveKey(password, salt, settings);
  let sealed = 0;
  return {
    salt: Buffer.from(salt),
    seal(plain) {
      if (!key) throw new BookFileError('closed');
      if (!(plain instanceof Uint8Array)) throw new TypeError('Only bytes can be sealed');
      if (sealed >= MAX_FILES_PER_KEY) throw new BookFileError('used_up');
      sealed += 1;
      return sealWith(key, settings, salt, crypto.randomBytes(NONCE_BYTES), plain);
    },
    close() {
      key?.fill(0);
      key = null;
    },
  };
}

// Reads a file and gives the plain bytes, or an error with a `code`. The settings in the file are checked before scrypt runs, and
// nothing is given back until the tag has checked.
async function open(password, file) {
  if (!(file instanceof Uint8Array)) throw new TypeError('A file is bytes');
  const data = asBuffer(file);
  const secret = passwordBytes(password);
  secret.fill(0);
  if (data.length < HEADER_BYTES + TAG_BYTES || !data.subarray(0, 4).equals(MAGIC)) throw new BookFileError('not_rtbook');
  const [version, keyMaker, logN, r, p] = data.subarray(4, 9);
  if (version === 0) throw new BookFileError('not_rtbook');
  if (version > VERSION || keyMaker !== KEY_MAKER_SCRYPT) throw new BookFileError('too_new');
  checkSettings({ logN, r, p });
  const key = await deriveKey(password, data.subarray(9, 25), { logN, r, p });
  const pieces = [];
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(25, HEADER_BYTES), { authTagLength: TAG_BYTES });
    decipher.setAAD(data.subarray(0, HEADER_BYTES));
    decipher.setAuthTag(data.subarray(data.length - TAG_BYTES));
    pieces.push(decipher.update(data.subarray(HEADER_BYTES, data.length - TAG_BYTES)));
    pieces.push(decipher.final());
    return Buffer.concat(pieces);
  } catch {
    throw new BookFileError('wrong_password_or_changed');
  } finally {
    // What was read before the tag was checked is never handed on.
    pieces.forEach((piece) => piece.fill(0));
    key.fill(0);
  }
}

// For tests only: the same file with the salt and nonce given, so the bytes are the same every time. Reusing a nonce with a key
// breaks GCM, so an app must never call this. Gives the key too, so a test can check it.
async function sealForTest(password, plain, { salt, nonce, logN = DEFAULTS.logN, r = DEFAULTS.r, p = DEFAULTS.p }) {
  if (!Buffer.isBuffer(salt) || salt.length !== SALT_BYTES || !Buffer.isBuffer(nonce) || nonce.length !== NONCE_BYTES) {
    throw new TypeError('A salt of 16 bytes and a nonce of 12 are needed');
  }
  const settings = { logN, r, p };
  const key = await deriveKey(password, salt, settings);
  return { key, file: sealWith(key, settings, salt, nonce, plain) };
}

module.exports = {
  BookFileError, DEFAULTS, HEADER_BYTES, KEY_BYTES, LIMITS, MAGIC, MAXMEM, MEMORY_CAP, NONCE_BYTES, SALT_BYTES, TAG_BYTES, VERSION, WORDS,
  createSealer, deriveKey, open, sealForTest,
};
