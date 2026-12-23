'use strict';
// Saving by itself. A pause in the typing saves after two seconds, and steady typing still saves every five, so at most
// a few seconds of work are ever only in memory. Saves run one at a time, in order. A failed save stays dirty and tries
// again, and flush() refuses to pretend it worked.

const QUIET_MS = 2000;
const LONGEST_MS = 5000;
const RETRY_MS = 5000;
// Signing out of Linux ends an app without telling it (the closing rule can’t run), so there the pauses are much shorter:
// what is typed reaches the database, encrypted like the rest when there’s a password, within a second or two.
const LINUX_PAUSES = { quietMs: 600, longestMs: 1500 };
const pausesFor = (platform) => (/^linux/i.test(platform ?? '') ? LINUX_PAUSES : {});
// How long a lock waits for the pages to save, and then for one last try. Saving takes a moment. A lock must never wait for it forever.
const LOCK_WAIT_MS = 10000;
const LAST_SAVE_MS = 2000;

// Waits for `work`, but no longer than `ms`: { done: true, value }, or { done: false } when time ran out. A failure in time is passed on.
function within(work, ms, timers = globalThis) {
  return new Promise((resolve, reject) => {
    const timer = timers.setTimeout(() => resolve({ done: false }), ms);
    work.then(
      (value) => {
        timers.clearTimeout(timer);
        resolve({ done: true, value });
      },
      (error) => {
        timers.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

class Saver {
  constructor({ read, write, onState, timers = globalThis, quietMs = QUIET_MS, longestMs = LONGEST_MS }) {
    this.quietMs = quietMs;
    this.longestMs = longestMs;
    this.read = read;
    this.write = write;
    this.onState = onState;
    this.timers = timers;
    this.dirty = false;
    this.running = null;
    this.quietTimer = null;
    this.longestTimer = null;
    this.stopped = false;
    // When something was last changed here, for anything that waits for a pause in the typing.
    this.touchedAt = 0;
  }

  touch() {
    if (this.stopped) return;
    this.dirty = true;
    this.touchedAt = Date.now();
    this.onState('unsaved');
    this.timers.clearTimeout(this.quietTimer);
    this.quietTimer = this.timers.setTimeout(() => this.runQuietly(), this.quietMs);
    this.longestTimer ??= this.timers.setTimeout(() => this.runQuietly(), this.longestMs);
  }

  clearTimers() {
    this.timers.clearTimeout(this.quietTimer);
    this.timers.clearTimeout(this.longestTimer);
    this.quietTimer = null;
    this.longestTimer = null;
  }

  run() {
    this.clearTimers();
    this.running ??= this.saveUntilClean().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  // From a timer nobody is waiting, and the failure has already been shown through onState.
  runQuietly() {
    this.run().catch(() => {});
  }

  async saveUntilClean() {
    while (this.dirty && !this.stopped) {
      this.dirty = false;
      this.onState('saving');
      try {
        await this.write(this.read());
      } catch (error) {
        if (this.stopped) throw error;
        this.dirty = true;
        this.onState('failed', error);
        this.quietTimer = this.timers.setTimeout(() => this.runQuietly(), RETRY_MS);
        throw error;
      }
    }
    if (!this.stopped) this.onState('saved');
  }

  // Resolves once everything is on disk, and rejects if it couldn't be saved.
  async flush() {
    if (this.running) await this.running.catch(() => {});
    if (this.dirty) await this.run();
    // Whoever was waiting mustn't carry on as if it had been saved, and as if the page were still there.
    if (this.stopped) throw new Error('This page closed before it was saved.');
  }

  // One more save of what's there now, without waiting for a save before it, which may never finish. For a lock that can't wait.
  // Resolves false if the write says it didn't save, and rejects if it fails.
  async saveNow() {
    // Changed since the last save, or in a save that hasn't finished: either way it may not be on disk.
    if (!this.dirty && !this.running) return true;
    return (await this.write(this.read())) !== false;
  }

  // For a page that's gone. Nothing more is saved from it, whatever happens to it or to a save still going.
  stop() {
    this.stopped = true;
    this.dirty = false;
    this.clearTimers();
  }
}

module.exports = { LAST_SAVE_MS, LOCK_WAIT_MS, LONGEST_MS, QUIET_MS, RETRY_MS, Saver, pausesFor, within };
