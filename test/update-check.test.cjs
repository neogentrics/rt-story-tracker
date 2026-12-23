'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CHECK_LIMIT_MS, Updater } = require('../src/main/updater');

// An updater that's checking, with the looking itself stood in for.
function checking(look) {
  const updater = new Updater(() => {}, { system: () => ({ ok: true }) });
  updater.running = true;
  updater.look = look;
  return updater;
}

test('on a computer that isn’t supported nothing is looked for, and a check says why', async () => {
  const updater = new Updater(() => {}, { system: () => ({ ok: false, message: 'needs a newer Windows' }) });
  updater.running = true;
  updater.look = () => assert.fail('looked anyway');
  assert.deepEqual(await updater.check(), { state: 'unsupported', message: 'needs a newer Windows' });
});

test('a check that gets an answer gives it', async () => {
  assert.deepEqual(await checking(async () => ({ state: 'current' })).check(), { state: 'current' });
});

test('a check that gets no answer says so after the time limit, and not before', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer = null;
  const done = checking(() => new Promise(() => {})).check().then((value) => { answer = value; });
  t.mock.timers.tick(CHECK_LIMIT_MS - 1);
  await new Promise(setImmediate);
  assert.equal(answer, null);
  t.mock.timers.tick(1);
  await done;
  assert.equal(answer.state, 'error');
  assert.match(answer.message, /No answer came in time/);
});

const { EventEmitter } = require('node:events');
const { safeLogger } = require('../src/main/safe-logger');

// An updater watching a stand-in for the update library, which says what it is told.
function watching({ latest = '9.9.9' } = {}) {
  const library = new EventEmitter();
  let downloaded = false;
  library.on('update-downloaded', () => { downloaded = true; });
  library.checkForUpdates = async () => {
    if (!downloaded) library.emit('update-available', { version: latest });
    return { updateInfo: { version: latest } };
  };
  const updater = new Updater(() => {}, { system: () => ({ ok: true }) });
  updater.running = true;
  updater.autoUpdater = library;
  updater.currentVersion = () => '1.0.0';
  updater.watch(library);
  return { updater, library };
}

test('a download that failed is told in the next check, once, and the check starts it again', async () => {
  const { updater, library } = watching();
  library.emit('update-available', { version: '9.9.9' });
  library.emit('error', new Error('net::ERR_CONNECTION_RESET'));
  assert.match(updater.lastError.message, /ERR_CONNECTION_RESET/);
  const answer = await updater.check();
  assert.equal(answer.state, 'error');
  assert.match(answer.message, /Version 9\.9\.9 couldn’t be downloaded: net::ERR_CONNECTION_RESET/);
  assert.match(answer.message, /trying again/);
  // The retry is under way, so the next answer is the plain one.
  assert.deepEqual(await updater.check(), { state: 'downloading', version: '9.9.9' });
});

test('an error from a check that never found an update is kept, but isn’t told as a failed download', async () => {
  const { updater, library } = watching();
  library.emit('error', new Error('getaddrinfo ENOTFOUND'));
  assert.match(updater.lastError.message, /ENOTFOUND/);
  assert.deepEqual(await updater.check(), { state: 'downloading', version: '9.9.9' });
});

test('a download that finished clears an earlier failure', async () => {
  const { updater, library } = watching();
  library.emit('update-available', { version: '9.9.9' });
  library.emit('error', new Error('reset'));
  library.emit('update-downloaded', { version: '9.9.9' });
  assert.equal(updater.status.state, 'ready');
  assert.equal((await updater.check()).state, 'ready');
});

test('a console that has gone away can’t take the update library down', () => {
  const gone = { info() { throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }); }, warn() { throw new Error('x'); }, error() { throw new Error('x'); } };
  const logger = safeLogger(gone);
  for (const level of ['info', 'warn', 'error', 'debug']) assert.doesNotThrow(() => logger[level]('anything'), level);
  const seen = [];
  safeLogger({ info: (...args) => seen.push(args) }).info('a', 1);
  assert.deepEqual(seen, [['a', 1]]);
});

test('the updater gives electron-updater the guarded logger', () => {
  const text = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'main', 'updater.js'), 'utf8');
  assert.match(text, /autoUpdater\.logger = safeLogger\(\)/);
});
