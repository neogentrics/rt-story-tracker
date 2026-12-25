'use strict';
// Whether Connect Claude is on, and how much Claude may do in each project. It's kept on this computer and never in a project, so a
// project file someone else made can't arrive with Claude already let in.
//
// Read and write lasts until the app closes. What's written down is Suggest, so that's what's there next time, however the app ended.
const fs = require('node:fs');
const { LEVEL_IDS } = require('../../shared/claude');
const { writeFileSafely } = require('../storage/keys');

const ID = /^[0-9a-f-]{36}$/;

class ClaudeAccess {
  constructor(file) {
    this.file = file;
    this.writing = new Set();
    this.saved = this.read();
  }

  read() {
    let found = {};
    try {
      found = JSON.parse(fs.readFileSync(this.file, 'utf8')) ?? {};
    } catch {
      // Nothing saved, or a damaged file: Claude is off, and no project lets it in.
    }
    const levels = Object.fromEntries(Object.entries(found.levels ?? {}).filter(([id, level]) => ID.test(id) && (level === 'read' || level === 'suggest')));
    return { on: found.on === true, code: found.code === true, codeHelper: found.codeHelper === true, levels };
  }

  save() {
    writeFileSafely(this.file, `${JSON.stringify(this.saved, null, 2)}\n`);
  }

  get on() {
    return this.saved.on;
  }

  setOn(on) {
    this.saved.on = on === true;
    this.save();
  }

  // Whether the connector was added to Claude Code from here, so Remove knows to take it out.
  get addedToCode() {
    return this.saved.code;
  }

  // Whether what Claude Code was given starts the Windows helper (claude/setup.js), or this app's own program as earlier versions did.
  get codeUsesHelper() {
    return this.saved.codeHelper;
  }

  setAddedToCode(added, { helper = false } = {}) {
    this.saved.code = added === true;
    this.saved.codeHelper = added === true && helper;
    this.save();
  }

  // The level of the open project. A project with a password has none, and loses any it had, so taking the password off later doesn't
  // quietly let Claude back in.
  level(space) {
    const id = space.project?.id;
    if (!id) return 'off';
    if (space.locked) {
      this.forget(id);
      return 'off';
    }
    if (this.writing.has(id)) return 'write';
    return this.saved.levels[id] ?? 'off';
  }

  // The level a project was given, open or not. A project with a password has none, and is left out before this is asked.
  levelOf(id) {
    if (this.writing.has(id)) return 'write';
    return this.saved.levels[id] ?? 'off';
  }

  setLevel(space, level) {
    if (!LEVEL_IDS.includes(level)) throw new Error('That isn’t a level.');
    const { id } = space.open();
    if (space.locked && level !== 'off') throw new Error('A project with a password is never shared with Claude.');
    if (level === 'off') {
      this.forget(id);
      return;
    }
    if (level === 'write') this.writing.add(id);
    else this.writing.delete(id);
    this.saved.levels[id] = level === 'write' ? 'suggest' : level;
    this.save();
  }

  forget(id) {
    this.writing.delete(id);
    if (!Object.hasOwn(this.saved.levels, id)) return;
    delete this.saved.levels[id];
    this.save();
  }
}

module.exports = { ClaudeAccess };
