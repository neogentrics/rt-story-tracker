'use strict';
// The first start of the app: "Have you used RT Story Tracker before?", asked before the Tutorial and before anything else. The
// wording, the folder reading and the sorting are the shared book-folder piece's (./core/book-folder); this file decides when to ask
// and what to do with the answer. It asks no password and keeps none.
//
//  - Asked once on a new computer. A person who has projects, or has been through or turned down the Tutorial, is already using the
//    app and is not asked. "Start over with the first-start question" in the Help menu asks again.
//  - Yes: the person chooses the book folder in the system's dialog. It is read, and what was found is said in words. Closed copies of
//    the book in its story folder can be brought in (through the same import as File, Open, which asks before anything is
//    replaced). Loose files at the top of it are sorted only after the person says yes and has seen where each would go.
//  - No, or closing the question: the Tutorial goes ahead as it always has, and no book folder is made, because turning one on needs
//    the book to have a password. Once the first book has one, a single offer appears.
const path = require('node:path');
const { WORDS: DEVICE_WORDS, listOtherDevices } = require('./core/book-folder/device-files');
const { APP_NAMES, applySortPlan, KINDS, looseFiles, sortPlan } = require('./core/book-folder/finder');
const { afterYes, firstStartQuestion } = require('./core/book-folder/first-start');
const { WORDS: SYNC_WORDS, checkSettled } = require('./core/book-folder/settled-read');
const { WORDS } = require('../shared/first-start-words');
const { BASE, EXTENSION } = require('./book-folder');

const ANSWERS = ['yes', 'no', 'skip'];

class FirstStart {
  // `mayAsk` is false where nobody is there to be asked: a self-test, or a test that isn't about this question.
  constructor({ settings, workspace, bookFolder, tutorial, mayAsk = true }) {
    Object.assign(this, { settings, workspace, bookFolder, tutorial, mayAsk });
    this.forced = false;
    // The one folder the person chose just now, and what was found in it.
    this.picked = null;
  }

  get answer() {
    return this.settings().values.firstStart;
  }

  // Someone who has been using the app: a project of their own, or the Tutorial already offered, done or turned down.
  usedBefore() {
    const saved = this.tutorial().saved;
    return this.workspace().listProjects().length > 0 || saved.state !== 'new' || saved.offered !== '';
  }

  question() {
    return { ...firstStartQuestion({ apps: [WORDS.appName] }), appName: WORDS.appName };
  }

  status() {
    if (this.answer && !this.forced) return { ask: false };
    if (!this.forced) {
      if (!this.mayAsk) return { ask: false };
      if (this.usedBefore()) {
        // Never asked, and never will be: they are already using it.
        this.settings().save({ firstStart: 'existing' });
        return { ask: false };
      }
    }
    return { ask: true, ...this.question() };
  }

  // Asks again: from Help, whoever is asking and whatever they answered before.
  again() {
    this.forced = true;
    this.picked = null;
    return { ask: true, ...this.question() };
  }

  // The answer is kept, so the question is not asked again on this computer. Closing it is a no.
  reply(answer) {
    const given = ANSWERS.includes(answer) ? answer : 'skip';
    this.forced = false;
    this.settings().save({ firstStart: given, bookFolderOffer: this.settings().values.bookFolderOffer || 'waiting' });
    if (given === 'yes') this.tutorial().offered();
    return { answer: given };
  }

  // What can be said of the folder the person chose in the system's dialog. Reads, and changes nothing.
  async inspect(folder) {
    this.picked = null;
    const away = this.bookFolder().keepsAway(folder);
    if (away) return { ok: false, reason: 'inside_storage', words: away };
    const found = await afterYes(folder, this.bookFolder().read);
    if (!found.ok) return { ok: false, reason: found.reason, words: found.words };
    this.picked = { folder, marker: found.marker };
    return {
      ok: true,
      title: found.book.title,
      words: found.words,
      found: found.found,
      missing: found.missing,
      askToSort: found.askToSort,
      sortQuestion: found.sortQuestion,
      loose: found.loose.filter((file) => !file.conflict).map((file) => ({ name: file.name, kind: file.kind })),
      copies: await this.copies(),
    };
  }

  need() {
    if (!this.picked) throw new Error('Choose the book folder first.');
    return this.picked;
  }

  // This app's closed copies in the folder's story folder: a copy that is still syncing is said to be, and not offered.
  async copies() {
    const { folder, marker } = this.need();
    const book = this.bookFolder();
    const listed = await listOtherDevices(path.join(folder, marker.folders.story), BASE, EXTENSION, book.deviceId, book.io);
    const out = [];
    for (const copy of listed) {
      const looked = await checkSettled(copy.path, book.read);
      if (looked.state === 'syncing' || looked.state === 'changing') {
        out.push({ deviceId: copy.deviceId, name: copy.name, modified: copy.modified, ready: false, words: WORDS.stillSyncing(copy.name) });
      } else if (looked.state === 'ready') {
        out.push({ deviceId: copy.deviceId, name: copy.name, modified: copy.modified, ready: true, words: WORDS.copyFrom(copy.deviceId) });
      }
    }
    return out;
  }

  // The file for one copy, only if it is still one the folder holds and is safe to read. The window never names a path.
  async copyFile(deviceId) {
    const { folder, marker } = this.need();
    const book = this.bookFolder();
    const listed = await listOtherDevices(path.join(folder, marker.folders.story), BASE, EXTENSION, book.deviceId, book.io);
    const found = listed.find((copy) => copy.deviceId === deviceId);
    if (!found) throw new Error('That copy is not in the folder any more.');
    const looked = await checkSettled(found.path, book.read);
    if (looked.state !== 'ready') throw new Error(SYNC_WORDS.syncing(found.name));
    return found.path;
  }

  // What would move, by what the person says each loose file is (the guess is used for any they leave). Moves nothing.
  async plan(kinds = {}) {
    const { folder, marker } = this.need();
    const read = this.bookFolder().read;
    const loose = (await looseFiles(folder, read)).map((file) => {
      const said = kinds && Object.hasOwn(kinds, file.name) ? kinds[file.name] : null;
      return KINDS.includes(said) ? { ...file, kind: said } : file;
    });
    const moves = sortPlan(loose, marker.folders);
    const names = APP_NAMES;
    return {
      moves,
      show: moves.map((move) => ({ name: move.name, app: move.app, folder: marker.folders[move.app], words: WORDS.sortMove(move.name, `${marker.folders[move.app]}/`, names[move.app] ?? move.app) })),
      left: loose.filter((file) => !file.conflict && !moves.some((move) => move.from === file.path)).map((file) => file.name),
    };
  }

  // Does the moves, and only when `confirmed` is exactly true, which the window sets when the person presses Move these files.
  async sort({ kinds, confirmed } = {}) {
    if (confirmed !== true) return { ok: false, refused: true, moved: [], skipped: [], failed: [], words: WORDS.sortNeedsYes };
    const { marker } = this.need();
    const { moves } = await this.plan(kinds);
    const report = await applySortPlan(moves, { ...this.bookFolder().read, confirmed: true, folders: marker.folders });
    const named = (list) => list.map((item) => ({ name: path.basename(item.from), words: item.words ?? '', reason: item.reason }));
    return { ok: report.ok, refused: false, moved: report.moved.map((item) => path.basename(item.from)), skipped: named(report.skipped), failed: named(report.failed), words: report.words };
  }

  // The one offer of a book folder, once the first book has a password. Said once and then done, whatever the answer.
  keepOffer() {
    const space = this.workspace();
    const project = space.project;
    // The Tutorial's practice book and the sample are not the person's own book.
    const listed = project ? space.listProjects().find((item) => item.id === project.id) : null;
    if (this.settings().values.bookFolderOffer !== 'waiting' || !project || listed?.practice || listed?.sample || !space.locked) return { show: false };
    if (this.bookFolder().current()) {
      this.settings().save({ bookFolderOffer: 'done' });
      return { show: false };
    }
    this.settings().save({ bookFolderOffer: 'done' });
    return { show: true };
  }
}

module.exports = { FirstStart, ANSWERS, DEVICE_WORDS };
