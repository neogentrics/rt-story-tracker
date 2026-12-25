'use strict';
// Connect Claude (docs/design/connect-claude.md), tied together: on or off, how much each project lets in, the channel Claude's helper
// uses, adding it to Claude's apps, and the author's side of suggestions and changes.
const path = require('node:path');
const { ClaudeAccess } = require('./access');
const { Changes } = require('./changes');
const { ConnectorServer } = require('./server');
const { writeHelper } = require('./helper');
const { addToCode, addToDesktop, findPerl, hasOldEntry, inDesktop, removeFromCode, removeFromDesktop, serverEntry } = require('./setup');
const { createTools } = require('./tools');
const { ToolError } = require('./text');

// How long a change waits for the window to say the page is free. The window itself gives up first.
const HOLD_MS = 45000;
const NOT_HELD = {
  typing: 'The writer is typing there just now, so nothing was changed. Try again in a minute.',
  reading: 'The writer is having that read aloud just now, so nothing was changed. Try again later.',
  unsaved: 'What’s on the page couldn’t be saved, so nothing was changed.',
  closed: 'The project was closed while this waited, so nothing was done.',
  slow: 'RT Story Tracker didn’t answer in time, so nothing was changed.',
};

class Claude {
  // `send` tells the window something, and says whether there is one. `installable`, `desktopFiles` and `findCode` say where this copy
  // and Claude's apps are.
  constructor({ dir, workspace, send, exe, bridge, installable, desktopFiles, findCode, spawn, app, holdMs = HOLD_MS, platform = process.platform }) {
    Object.assign(this, { dir, workspace, send, exe, bridge, installable, desktopFiles, findCode, spawn, holdMs, platform });
    this.access = new ClaudeAccess(path.join(dir, 'claude.json'));
    this.changes = new Changes(workspace);
    this.holds = new Map();
    this.turns = 0;
    this.startError = '';
    this.perl = findPerl({ platform });
    this.server = new ConnectorServer({
      dir,
      // `app` is the rest of the app, for what Claude may ask it to do (actions.js).
      handle: createTools({ space: workspace, access: this.access, changes: this.changes, hold: (itemId) => this.hold(itemId), tell: (event) => this.tell(event), app: { ...app, window: (request) => this.send('claude:do', request) } }),
    });
    workspace()?.whenClosed(() => this.dropHolds('closed'));
  }

  // The channel follows the switch.
  async apply() {
    this.startError = '';
    if (!this.access.on) {
      this.server.stop();
      return;
    }
    try {
      if (this.helped) await writeHelper(this.dir);
      await this.server.start();
    } catch (error) {
      this.startError = `Connect Claude couldn’t start. ${error.message}`;
    }
  }

  async setOn(on) {
    this.access.setOn(on);
    if (!this.access.on) this.dropHolds('closed');
    await this.apply();
    this.tell({});
    return this.status();
  }

  // What the open project's window needs to know.
  state() {
    const space = this.workspace();
    const open = Boolean(space?.project);
    return {
      on: this.access.on,
      open,
      locked: open && space.locked,
      level: open ? this.access.level(space) : 'off',
      waiting: open ? this.changes.waiting() : 0,
    };
  }

  // What Preferences and the Apps panel show.
  status() {
    const files = this.desktopFiles();
    const space = this.workspace();
    return {
      ...this.state(),
      title: space?.project ? space.project.title() : '',
      running: this.server.running,
      error: this.startError,
      install: this.installable(),
      desktop: { found: files.length > 0, added: inDesktop(files) },
      code: { found: Boolean(this.findCode()), added: this.access.addedToCode },
    };
  }

  setLevel(level) {
    this.access.setLevel(this.workspace(), level);
    this.tell({});
    return this.state();
  }

  forget(id) {
    if (!id) return;
    this.access.forget(id);
    this.tell({});
  }

  // Whether Claude starts a helper script here, and not this app's own program.
  get helped() {
    return this.platform === 'win32' || Boolean(this.perl);
  }

  entry() {
    return serverEntry({ exe: this.exe, bridge: this.bridge, dir: this.dir, platform: this.platform, perl: this.perl });
  }

  // Claude's settings written by an earlier version start this app's own program. They're changed to the helper, once, as the app starts.
  async moveToHelper() {
    if (!this.helped || !this.installable().ok) return;
    const files = this.desktopFiles();
    const desktop = hasOldEntry(files);
    const code = this.access.addedToCode && !this.access.codeUsesHelper && Boolean(this.findCode());
    if (!desktop && !code) return;
    await writeHelper(this.dir);
    if (desktop) addToDesktop(files, this.entry());
    if (code) {
      await addToCode({ spawn: this.spawn, bin: this.findCode(), entry: this.entry() });
      this.access.setAddedToCode(true, { helper: true });
    }
  }

  async add(target) {
    const install = this.installable();
    if (!install.ok) throw new Error(install.why);
    if (this.helped) await writeHelper(this.dir);
    if (target === 'desktop') addToDesktop(this.desktopFiles(), this.entry());
    else if (target === 'code') {
      await addToCode({ spawn: this.spawn, bin: this.findCode(), entry: this.entry() });
      this.access.setAddedToCode(true, { helper: this.helped });
    } else throw new Error('That isn’t one of Claude’s apps.');
    return this.status();
  }

  // Takes the connector out of Claude's settings, wherever it was added.
  async remove() {
    removeFromDesktop(this.desktopFiles());
    if (this.access.addedToCode) {
      await removeFromCode({ spawn: this.spawn, bin: this.findCode() });
      this.access.setAddedToCode(false);
    }
    return this.status();
  }

  // Waits for the window to save what's on a page and keep it still. What comes back lets it go, told what happened.
  async hold(itemId) {
    this.turns += 1;
    const token = this.turns;
    const release = (event = {}) => this.tell({ ...event, release: token });
    const answer = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, why: 'slow' }), this.holdMs);
      this.holds.set(token, (said) => {
        clearTimeout(timer);
        resolve(said);
      });
      // With no window, nothing is on a page.
      if (!this.send('claude:hold', { token, itemId })) this.holds.get(token)({ ok: true });
    });
    this.holds.delete(token);
    if (answer.ok) return release;
    release();
    throw new ToolError(NOT_HELD[answer.why] ?? NOT_HELD.slow);
  }

  held({ token, ok, why } = {}) {
    this.holds.get(token)?.({ ok: ok === true, why });
  }

  dropHolds(why) {
    for (const settle of this.holds.values()) settle({ ok: false, why });
  }

  tell(event) {
    this.send('claude:changed', { ...event, state: this.state() });
  }

  // The author's side. It needs the project open, and nothing else: what waits is theirs to deal with whether or not Claude is on.
  list() {
    return { ...this.changes.list(), state: this.state() };
  }

  after(result) {
    if (result.confirm) return result;
    return { ...result, outline: this.workspace().outline(), state: this.state() };
  }

  accept(id, options) {
    return this.after(this.changes.accept(id, { confirmLocked: options?.confirmLocked === true }));
  }

  reject(id) {
    this.changes.reject(id);
    return { state: this.state() };
  }

  putBack(id, options) {
    return this.after(this.changes.putBack(id, { anyway: options?.anyway === true, confirmLocked: options?.confirmLocked === true }));
  }

  close() {
    this.dropHolds('closed');
    this.server.stop();
  }
}

module.exports = { Claude, HOLD_MS };
