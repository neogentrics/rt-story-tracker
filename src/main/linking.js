'use strict';
// This app's side of App Link, and Open in RT Markdown Reader. docs/design/working-with-rt-markdown-reader.md has the
// reasoning. It stays off until the author turns it on, and a locked project never leaves through here.
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { APP_ID, APP_NAME, AppLink, LinkError, MIN_PROTOCOL, PROTOCOL, sharedFolder, validId } = require('./app-link');
const { exportFile, safeName } = require('./export');
const { buildModel, coloursIn } = require('./export/model');
const { LOCKED_WORDS } = require('./locked-words');
const { fromInstaller, launchInstalled, readInstalled, writeInstalled } = require('./installed');
const { LinkAll, cleanAnswer, needUpdate, shouldAsk, toLink } = require('./core/link-all/link-all');
const { writeFileSafely } = require('./storage/keys');
const { colouredWords } = require('../shared/colour');
const { readReturn } = require('./press-return');
const { PressReturns } = require('./press-returns');
const { ChapterTrips } = require('./chapter-trips');
const { SUITE_APPS, UPDATE, appById, isNewer, linkability, stateOf, updateButton, updateLine } = require('../shared/suite-apps');

const READER_ID = 'rt-markdown-reader';
const PRESS_ID = 'rt-press';
const LINKS_FILE = 'app-links.bin';
const OLD_LINKS_FILE = 'links.bin';
const SENT_FOLDER = /^rtst-send-[0-9a-f]{16}$/;
const NOT_FOUND_WORDS = 'RT Markdown Reader isn’t on this computer, or it’s somewhere this app can’t find. If it’s running, link the two in Preferences.';

// Where the installers put it. There's no other way to ask for an app by name on Windows or Linux.
function readerPlaces({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  if (env.RTST_READER_APP) return [env.RTST_READER_APP];
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const programs = [path.join(local, 'Programs'), env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean);
    return programs.flatMap((dir) => ['neo-markdown-reader', 'rt-markdown-reader', 'RT Markdown Reader'].map((name) => path.join(dir, name, 'RT Markdown Reader.exe')));
  }
  if (platform === 'darwin') return ['/Applications/RT Markdown Reader.app', path.join(home, 'Applications', 'RT Markdown Reader.app')];
  return ['/opt/RT Markdown Reader/neo-markdown-reader', '/opt/RT Markdown Reader/rt-markdown-reader', '/usr/bin/neo-markdown-reader', '/usr/bin/rt-markdown-reader'];
}

function launchReader(app, file, { platform = process.platform, start = spawn } = {}) {
  const [command, args] = platform === 'darwin' && app.endsWith('.app') ? ['open', ['-a', app, file]] : [app, [file]];
  start(command, args, { detached: true, stdio: 'ignore' }).unref();
}

const LINK_FIRST = 'Link RT Markdown Reader first, in Preferences. A chapter can only come back through the link.';
const READER_TOO_OLD = 'Editing a chapter needs RT Markdown Reader 3.17.2 or later. Update it, then try again.';
const START_WAIT = 500;

const nodesOf = (node, kind) => (node.kind === kind ? [node] : node.children.flatMap((child) => nodesOf(child, kind)));

class Linking {
  // launchPath is where this app starts from, for the installed list, and is null when it isn't an installed copy.
  // startApp starts another installed app, and openPage opens a web page for the person.
  constructor({ workspace, settings, vault, inbox, root, home, dataDir, version, ask, places = readerPlaces, launch = launchReader, launchPath = null, startApp = launchInstalled, openPage = () => {}, versions = null, platform = process.platform, tempDir = os.tmpdir(), mayOfferLinkAll = false, onLinkAll = () => {}, linkAllWait = {}, onTrip = () => {}, askReturn = async () => 'no', onPressReturn = () => {} }) {
    // mayOfferLinkAll is false where nobody is there to be asked: a self-test, or a test that isn't about Link all. onLinkAll is told each
    // step while Link all is going.
    Object.assign(this, { workspace, settings, vault, inbox, root, home, dataDir, version, ask, places, launch, launchPath, startApp, openPage, platform, tempDir, mayOfferLinkAll, onLinkAll, linkAllWait });
    // Where the latest versions come from (a Versions, made by the app). Without one nothing is asked and no nudge is shown.
    this.versions = versions ?? { answer: null, check: async () => ({ state: 'unavailable', apps: {} }) };
    this.file = path.join(root, LINKS_FILE);
    this.trips = new ChapterTrips(workspace);
    this.onTrip = onTrip;
    this.askReturn = askReturn;
    this.onPressReturn = onPressReturn;
    this.pressReturns = new PressReturns(workspace);
    // Links made under this app's old App Link id can't work, so they go, and the app offers to link again.
    fs.rmSync(path.join(root, OLD_LINKS_FILE), { force: true });
    this.memory = null;
    this.server = null;
    // Link all, while it's going: { stop }. It can't be started twice.
    this.linkAllRun = null;
    this.sentFolder = null;
    this.sweep();
  }

  // Keys go in the system's encrypted storage. Where it has none, they last until the app closes, and never touch a file.
  load() {
    if (this.memory) return { ...this.memory };
    // Nothing saved, nothing to open: asking the system's storage can stop the whole app until a locked keyring is answered.
    if (!fs.existsSync(this.file)) return {};
    if (!this.vault.available()) return {};
    try {
      const saved = JSON.parse(this.vault.open(fs.readFileSync(this.file)));
      return saved && typeof saved === 'object' ? saved : {};
    } catch {
      return {};
    }
  }

  save(links) {
    if (!this.memory && !Object.keys(links).length && !fs.existsSync(this.file)) return;
    if (!this.vault.available()) {
      this.memory = { ...links };
      return;
    }
    writeFileSafely(this.file, this.vault.seal(JSON.stringify(links)));
  }

  async apply() {
    if (!this.settings.values.appLink) {
      await this.stop();
      return;
    }
    if (this.server) return;
    const server = new AppLink({
      folder: sharedFolder({ home: this.home }),
      dataDir: this.dataDir,
      version: this.version,
      load: () => this.load(),
      save: (links) => this.save(links),
      ask: this.ask,
      open: (document) => this.inbox.take(document),
      returned: (back) => this.takeBack(back),
      sentBack: (back) => this.takeBook(back),
      status: () => this.describe(),
      facts: this.factProvider(),
    });
    await server.start();
    this.server = server;
  }

  async stop() {
    const { server } = this;
    this.server = null;
    await server?.stop();
  }

  async setOn(on) {
    this.settings.save({ appLink: on === true });
    try {
      await this.apply();
      return this.status();
    } catch {
      this.settings.save({ appLink: false });
      return { ...(await this.status()), error: 'App Link couldn’t start.' };
    }
  }

  sharedFolder() {
    return sharedFolder({ home: this.home });
  }

  // Says this app is installed, so other apps can find it while it's closed. It holds no secrets, so it's written whether or
  // not App Link is on. Nothing connects to anything because of it.
  registerInstalled() {
    if (!this.launchPath) return false;
    try {
      return writeInstalled(this.sharedFolder(), { id: APP_ID, name: APP_NAME, version: this.version, launch: this.launchPath });
    } catch {
      return false;
    }
  }

  // What the person sees: every app in the suite, whether it's on this computer, running or linked, and a line about what a
  // linked app that's running is doing. An app that isn't there is still listed, so it can be got. Something else that left an
  // installed file is listed too, with no button to start it. Finding an app never links it, and nothing here is asked on a
  // timer: it's looked at when the person asks.
  async apps({ latest = {} } = {}) {
    const rows = new Map();
    const row = (id, name) => {
      if (!rows.has(id)) rows.set(id, { id, name, about: '', version: '', installed: false, running: false, linked: false, known: false, canOpen: false, line: '' });
      return rows.get(id);
    };
    for (const app of SUITE_APPS) {
      if (app.id !== APP_ID) Object.assign(row(app.id, app.name), { about: app.about, known: true });
    }
    const launches = new Map();
    for (const item of readInstalled(this.sharedFolder())) {
      if (item.id === APP_ID) continue;
      launches.set(item.id, item.launch);
      Object.assign(row(item.id, item.name), { installed: true, version: item.version, known: item.known, protocol: item.protocol, minProtocol: item.minProtocol });
    }
    const running = this.server ? await this.server.found() : [];
    for (const item of running) {
      // What a running app says about itself is newer than the file it left, so it wins.
      Object.assign(row(item.id, item.name), { running: true, version: item.version || rows.get(item.id)?.version || '', protocol: item.protocol, minProtocol: item.minProtocol, accepts: item.accepts, kinds: item.kinds });
    }
    for (const [id, link] of Object.entries(this.load())) {
      const found = row(id, link.name);
      found.linked = true;
      if (!found.known) found.name = link.name || found.name;
    }
    const list = [...rows.values()];
    for (const item of list) {
      item.canOpen = item.installed && item.known && !item.running;
      item.state = stateOf(item);
      item.canGet = item.known && !item.installed && !item.running;
      // Whether it can be linked at all. Only the protocol and the formats of document decide: never its version number, or the kinds it
      // does something special with.
      const fit = item.protocol ? linkability({ mine: { protocol: PROTOCOL, minProtocol: MIN_PROTOCOL, accepts: ['markdown', 'text'] }, theirs: item }) : { ok: true };
      item.needsUpdate = fit.ok ? '' : fit.who;
      item.canLink = item.state === 'found' && fit.ok;
      // A nudge, and only a nudge: it never takes away a button that would otherwise be there.
      const newest = latest[item.id]?.version;
      item.update = item.version && newest && isNewer(newest, item.version) ? { have: item.version, latest: newest, line: updateLine({ have: item.version, latest: newest }), action: updateButton({ platform: this.platform, launch: launches.get(item.id), installer: this.platform === 'win32' && fromInstaller(launches.get(item.id)), running: item.running }) } : null;
    }
    await Promise.all(list.filter((item) => item.linked && item.running && this.server).map(async (item) => {
      try {
        item.line = (await this.server.statusOf(item.id)).line;
      } catch {
        // It didn't say, which is no reason to hide it.
      }
    }));
    const place = (item) => (item.known ? SUITE_APPS.findIndex((app) => app.id === item.id) : SUITE_APPS.length);
    return list.sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name));
  }

  // "Get it": opens the app's page on the store. The address comes from the shared list by id, never from the window.
  getApp(id) {
    const app = appById(id);
    if (!app || app.id === APP_ID || !/^https:\/\//.test(app.page)) throw new Error('That app isn’t known.');
    // An app that's newer than this one's list may have a page of its own, which the site's file gives. Only ever an https page on the site.
    this.openPage(this.versions.answer?.apps?.[id]?.url || app.page);
  }

  // `refresh` is the person pressing Refresh, which asks the site again. Otherwise the answer from the last day is used.
  async status({ refresh = false } = {}) {
    let updates = { state: 'unavailable', apps: {} };
    try {
      updates = await this.versions.check({ force: refresh === true });
    } catch {
      updates = { state: 'unreachable', apps: {} };
    }
    const apps = await this.apps({ latest: updates.apps });
    // With no link there is nothing to warn about, and the start-up look mustn't wake the system's storage (see load).
    const safe = this.memory || fs.existsSync(this.file) ? this.vault.available() : true;
    return { on: this.settings.values.appLink, safe, apps, updates: updates.state, linkAll: this.linkAllIn(apps) };
  }

  // Link all. The rules and the words are in core/link-all, which every Recon app shares. This is only what's this app's own: which
  // rows count as able to link, where the answer is kept, and how another app is opened and asked.

  // What the panel's rows say, as Link all sees them. An app whose protocol doesn't fit is never offered, and is named so the person
  // knows why.
  linkAllIn(apps) {
    const options = { self: APP_ID, compatible: (row) => !row.needsUpdate };
    const named = (rows) => rows.map(({ id, name }) => ({ id, name }));
    return {
      list: named(toLink(apps, options)),
      needUpdate: named(needUpdate(apps, options)),
      answered: cleanAnswer(this.settings.values.linkAll),
      // Link all needs this app to be listening, so saying yes turns App Link on, and the question says so.
      turnsOn: !this.settings.values.appLink,
      going: Boolean(this.linkAllRun),
    };
  }

  // At start-up: whether to ask, and if so about which apps. Asked once, in a window that has somebody there; after any answer, never.
  async linkAllOffer() {
    if (!this.mayOfferLinkAll || this.linkAllRun) return { offer: false };
    const apps = await this.apps();
    const state = this.linkAllIn(apps);
    return { ...state, offer: shouldAsk({ answered: state.answered, apps, self: APP_ID, compatible: (row) => !row.needsUpdate }) };
  }

  // 'no' is remembered so it isn't asked again. The Link all button in the panel is still there.
  answerLinkAll(answer) {
    this.settings.save({ linkAll: cleanAnswer(answer) });
    return cleanAnswer(this.settings.values.linkAll);
  }

  // Opens each app that isn't linked, one at a time, and asks it to link. The person clicks Link in each one. Gives the done list.
  async linkAll() {
    if (this.linkAllRun) throw new Error('Linking is already going.');
    const run = { stop: new AbortController() };
    this.linkAllRun = run;
    try {
      if (!this.settings.values.appLink) await this.setOn(true);
      if (!this.server) throw new Error('App Link couldn’t start.');
      if (!cleanAnswer(this.settings.values.linkAll)) this.settings.save({ linkAll: 'yes' });
      const { list, needUpdate: tooOld } = this.linkAllIn(await this.apps());
      const runner = new LinkAll({
        running: async (id) => (await this.server.found()).some((item) => item.id === id),
        open: async (id) => {
          const entry = readInstalled(this.sharedFolder()).find((item) => item.id === id);
          if (!entry) throw new Error('That app isn’t installed here.');
          // Told who is asking, so an app with App Link off can ask the person to turn it on and link with this app.
          this.startApp(entry, { linkAll: APP_ID });
        },
        pair: (id) => this.server.pairWith(id),
        show: (step) => this.onLinkAll(step),
        // How long to wait for an app to come up. Only a test changes it.
        ...this.linkAllWait,
      });
      const results = await runner.run(list, { signal: run.stop.signal });
      return { results, needUpdate: tooOld };
    } finally {
      this.linkAllRun = null;
    }
  }

  // Stops after the app being asked now. The ones not reached are in the done list as not linked.
  stopLinkAll() {
    this.linkAllRun?.stop.abort();
    return Boolean(this.linkAllRun);
  }

  // Looked at when the app starts, if App Link is on. The panel looks when it opens.
  checkVersions() {
    if (!this.settings.values.appLink) return Promise.resolve();
    return this.versions.check().catch(() => {});
  }

  async openApp(id) {
    if (!validId(id)) throw new Error('That app isn’t known.');
    const entry = readInstalled(this.sharedFolder()).find((item) => item.id === id);
    if (!entry) throw new Error('That app isn’t installed here.');
    if (!this.server || !(await this.server.found()).some((item) => item.id === id)) this.startApp(entry);
    return this.status();
  }

  // What this app tells a linked app about itself. A project with a password says nothing, open or not, and says the same
  // as no project at all, so the answer can't be used to find out that one exists.
  describe() {
    const space = this.workspace;
    if (!space.project || space.locked) return { state: 'idle' };
    if (space.busy > 0) return { state: 'busy', line: 'Busy with a long job' };
    const title = space.project.title();
    const { mode, chapterId } = space.activity;
    if (mode === 'records') return { state: 'open', line: `Looking at records in “${title}”` };
    if (mode === 'timeline') return { state: 'open', line: `Looking at the timeline of “${title}”` };
    const chapter = chapterId ? space.project.getItem(chapterId) : null;
    if (chapter?.kind === 'chapter' && !chapter.trashedAt) return { state: 'open', line: `Editing “${chapter.title}” in “${title}”` };
    return { state: 'open', line: `Open: “${title}”` };
  }

  // Numbers a linked app can ask for. Only the project that's open, and only if it has no password. No writing.
  factProvider() {
    const names = ['book.progress'];
    return {
      list: () => names,
      get: (name) => {
        const space = this.workspace;
        if (name !== 'book.progress') throw new LinkError('not_found', 'This app doesn’t have that.');
        if (!space.project || space.locked) throw new LinkError('not_found', 'No project is open.');
        const books = nodesOf(space.outline(), 'book');
        return {
          project: space.project.title(),
          books: books.map((book) => ({ title: book.title, words: book.words, chapters: nodesOf(book, 'chapter').length })),
        };
      },
    };
  }

  async pair(id) {
    if (!this.server || !validId(id)) throw new Error('Turn on App Link first.');
    await this.server.pairWith(id);
    return this.status();
  }

  async unlink(id) {
    if (validId(id)) await this.server?.unlink(id);
    return this.status();
  }

  // A chapter or a book, as Markdown. The exporter only writes files, so it passes through one that's removed at once.
  async markdownOf(project, { scope, id }) {
    const folder = fs.mkdtempSync(path.join(this.tempDir, 'rtst-make-'));
    const file = path.join(folder, 'out.md');
    try {
      await exportFile(project, { scope, id, format: 'md', file });
      return fs.readFileSync(file, 'utf8');
    } finally {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    }
  }

  // Edit a chapter there and send it back. Only over the link: nothing is written to a file, so a password-protected
  // project's chapter may go too (the Reader holds it in memory and can't save it).
  async editInReader(id) {
    if (!this.server || !Object.hasOwn(this.load(), READER_ID)) throw new Error(LINK_FIRST);
    const source = this.trips.source(id);
    const reader = await this.runningReader();
    if (!reader.features.includes('trip')) throw new Error(READER_TOO_OLD);
    const { already } = await this.server.send(READER_ID, { name: `${safeName(source.title)}.md`, text: source.text, trip: source.trip });
    // One that's still open there keeps what it was given first, so that's still what to measure from.
    if (!already) this.trips.sent(id, source.text);
    return { already: Boolean(already) };
  }

  async runningReader() {
    const find = async () => (await this.server.found()).find((item) => item.id === READER_ID);
    let reader = await find();
    if (reader) return reader;
    const entry = readInstalled(this.sharedFolder()).find((item) => item.id === READER_ID);
    if (!entry) throw new Error('Open RT Markdown Reader, then try again.');
    this.startApp(entry);
    for (let tries = 0; tries < 40 && !reader; tries += 1) {
      await new Promise((resolve) => { setTimeout(resolve, START_WAIT); });
      reader = await find();
    }
    if (!reader) throw new Error('RT Markdown Reader didn’t start in time. Open it, then try again.');
    return reader;
  }

  // A book back from RT Press. The file is read whole before anything is asked, since Press deletes it once it has an answer.
  async takeBook({ fromId, bookId, path: file }) {
    if (fromId !== 'rt-press') throw new LinkError('not_allowed', 'Only RT Press can send a book back.');
    if (!this.pressReturns.hasBook(bookId)) throw new LinkError('not_found', 'Open that book in RT Story Tracker, then send it again.');
    let back;
    try {
      back = readReturn(file, bookId);
    } catch (error) {
      throw new LinkError('failed', error.message);
    }
    const answer = await this.askReturn({ title: back.title, count: back.sections.length, note: back.note });
    if (answer !== 'look' && answer !== 'later') throw new LinkError('declined', 'It wasn’t accepted.');
    // The project can have been closed or locked while the question was up.
    if (!this.pressReturns.hasBook(bookId)) throw new LinkError('not_found', 'Open that book in RT Story Tracker, then send it again.');
    this.pressReturns.keep(back);
    if (answer === 'look') this.onPressReturn(bookId);
  }

  takeBack({ fromId, trip, text }) {
    if (fromId !== READER_ID) throw new LinkError('not_allowed', 'Only RT Markdown Reader can send a chapter back.');
    let id;
    try {
      id = this.trips.returned({ trip, text });
    } catch (error) {
      throw new LinkError('failed', error.message);
    }
    this.onTrip(id);
  }

  // Through the link if there is one and the app's running. If not, the same way as Open With, so no link is needed and it
  // starts the app if it's closed.
  async openInReader({ scope, id, publish = false }) {
    if (this.workspace.locked) throw new Error(LOCKED_WORDS);
    const project = this.workspace.open();
    const item = project.getItem(id);
    if (!item || !['chapter', 'book'].includes(item.kind) || item.kind !== scope) throw new Error('Choose a chapter or a book.');
    const text = await this.markdownOf(project, { scope, id });
    const name = `${safeName(item.title)}.md`;
    // Markdown has no colour. The author is told what the copy goes without, and so is the Reader, where there's a link to tell it by.
    const colours = coloursIn(buildModel(project, { scope, id }));
    const dropped = [['highlight', colours.highlight], ['text-color', colours.text]].filter(([, count]) => count).map(([what, count]) => ({ what, count }));
    const without = colouredWords(colours);
    const told = without ? { without } : {};
    if (this.server && Object.hasOwn(this.load(), READER_ID)) {
      try {
        await this.server.send(READER_ID, { name, text, dropped, ...(publish === true ? { intent: 'publish' } : {}) });
        return { how: 'link', ...told };
      } catch (error) {
        if (!(error instanceof LinkError) || !['not_running', 'not_linked', 'timed_out'].includes(error.code)) throw error;
      }
    }
    return { ...this.openThroughSystem(name, text), ...told };
  }

  // A file in this app's own private folder for what is being sent. Nobody else's folder, and swept when this app next starts.
  writeSent(name, data) {
    if (!this.sentFolder) {
      this.sentFolder = path.join(this.tempDir, `rtst-send-${crypto.randomBytes(8).toString('hex')}`);
      fs.mkdirSync(this.sentFolder, { mode: 0o700 });
    }
    const file = path.join(this.sentFolder, name);
    fs.writeFileSync(file, data, { mode: 0o600 });
    return file;
  }

  openThroughSystem(name, text) {
    const app = this.places().find((place) => fs.existsSync(place));
    if (!app) throw new Error(NOT_FOUND_WORDS);
    const file = this.writeSent(name, text);
    this.launch(app, file);
    return { how: 'system' };
  }

  // Send to RT Press. `data` is the whole book as a plain .rtbook, built by the caller, which has already refused a project with a
  // password. It is written to this app's private folder and handed over by the way that fits: over App Link if RT Press is running and
  // linked and says it takes `rtbook`, or by starting RT Press with the path as its only argument (a second start hands the path to
  // the one that is open). RT Press asks the person before it opens anything. `opened` is false when they said "Not now" over the link.
  // An app that isn't here is a plain error the window can offer to fix, and the file is gone again before this returns.
  async sendToPress({ data, title }) {
    const rows = await this.apps();
    const press = rows.find((row) => row.id === PRESS_ID);
    const entry = readInstalled(this.sharedFolder()).find((item) => item.id === PRESS_ID);
    if (!press?.installed && !press?.running) {
      throw Object.assign(new Error('RT Press isn’t on this computer.'), { code: 'not_installed' });
    }
    const file = this.writeSent(`${safeName(title)}.rtbook`, data);
    try {
      if (this.server && press.running && press.linked && press.accepts?.includes('rtbook')) {
        const { opened } = await this.server.sendPath(PRESS_ID, { name: title, path: file });
        // RT Press has answered, so it is finished with the file, whatever the person said.
        this.clearSent();
        return { how: 'link', opened };
      }
      if (!entry) throw Object.assign(new Error('RT Press is open, but this app can’t link with it. Link the two in the Apps panel, or save the file instead.'), { code: 'not_linked' });
      this.startApp(entry, { openFile: file });
      // The file has to stay until RT Press has read it, which it does when the person says yes, so it is swept when this app closes
      // or starts again, as everything sent from here is.
      return { how: 'start', opened: null };
    } catch (error) {
      this.clearSent();
      throw error;
    }
  }

  // The app that opened a file may still be reading it, so these wait for the app to close, and for the next start if it
  // didn't get that far. Only ever this app's own folders.
  sweep() {
    for (const name of fs.readdirSync(this.tempDir)) {
      if (SENT_FOLDER.test(name) || /^rtst-make-/.test(name)) fs.rmSync(path.join(this.tempDir, name), { recursive: true, force: true, maxRetries: 2 });
    }
  }

  clearSent() {
    if (this.sentFolder) fs.rmSync(this.sentFolder, { recursive: true, force: true, maxRetries: 2 });
    this.sentFolder = null;
  }

  async close() {
    this.clearSent();
    await this.stop();
  }
}

module.exports = { Linking, launchReader, readerPlaces };
