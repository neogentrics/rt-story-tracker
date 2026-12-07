'use strict';
// Where someone is with the Tutorial (docs/design/tutorial.md). It's kept on this computer and never in a project.
//
// It's offered once on a new install and once after each update, until it's been finished or turned down for good.
const fs = require('node:fs');
const { writeFileSafely } = require('./storage/keys');

const STATES = ['new', 'todo', 'done', 'never'];
const LAST_STEP = 99;
const ID = /^[0-9a-f-]{36}$/;

class Tutorial {
  // `mayOffer` is false where nobody is there to be asked: a self-test, or a test that isn't about the tour.
  constructor({ file, version, workspace, mayOffer = true }) {
    Object.assign(this, { file, version, workspace, mayOffer });
    this.saved = this.read();
  }

  read() {
    let found = {};
    try {
      found = JSON.parse(fs.readFileSync(this.file, 'utf8')) ?? {};
    } catch {
      // Nothing saved yet, or a damaged file.
    }
    return {
      state: STATES.includes(found.state) ? found.state : 'new',
      step: Number.isInteger(found.step) && found.step >= 0 && found.step <= LAST_STEP ? found.step : 0,
      offered: typeof found.offered === 'string' ? found.offered : '',
      practice: ID.test(found.practice) ? found.practice : '',
    };
  }

  change(changes) {
    Object.assign(this.saved, changes);
    writeFileSafely(this.file, `${JSON.stringify(this.saved, null, 2)}\n`);
  }

  // The practice book, if it's still in the library.
  practice() {
    const id = this.saved.practice;
    if (!id) return null;
    return this.workspace().listProjects().find((project) => project.id === id && project.practice) ?? null;
  }

  status() {
    const { state, step, offered } = this.saved;
    const practice = this.practice();
    return {
      state,
      step: practice ? step : 0,
      practice: practice?.id ?? null,
      offer: this.mayOffer && !['done', 'never'].includes(state) && offered !== this.version,
    };
  }

  offered() {
    this.change({ offered: this.version });
  }

  set({ state, step = 0 } = {}) {
    if (!STATES.includes(state) || !Number.isInteger(step) || step < 0 || step > LAST_STEP) throw new Error('That isn’t somewhere in the tutorial.');
    this.change({ state, step });
  }

  // Opens the practice book, making one if there's none that opens without a password.
  open() {
    const kept = this.practice();
    if (kept?.state === 'ready') return { opened: this.workspace().openProject(kept.id), fresh: false };
    const opened = this.workspace().createPractice();
    this.change({ practice: opened.id, step: 0 });
    return { opened, fresh: true };
  }

  // A practice book, removed outright: the tour's own unless another is named, as from the library.
  remove(id = this.saved.practice) {
    if (!id) return;
    const kept = this.workspace().listProjects().find((project) => project.id === id && project.practice);
    if (kept) this.workspace().removePractice(id);
    if (id === this.saved.practice) this.change({ practice: '', step: 0 });
  }
}

module.exports = { Tutorial };
