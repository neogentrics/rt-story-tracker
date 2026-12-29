'use strict';
// Turning a recording into text (issue 135). The listening is the shared code (./core/speech-to-text, never edited here): OpenAI's
// Whisper, run on this computer. What's this app's own:
// - Nothing is downloaded unless the writer has just agreed, here, to that model's size, licence and source.
// - Sound only reaches the listener while a project is open. Closing or locking it ends the listener and drops what was heard.
// - Nothing is written over. What was heard becomes a new chapter or a new research note, when the writer says so.
const path = require('node:path');
const { MODELS, SpeechStore } = require('./core/speech-to-text/speech-store');
const { RATE, paragraphs, soundOf } = require('./core/speech-to-text/recording');
const { documentFromText } = require('../shared/text');

// The longest recording taken in one go. Its sound is held in memory, about 230 MB an hour.
const MOST_SECONDS = 4 * 60 * 60;
const MAX_TEXT = 2_000_000;
const CALLED = { 'whisper-base': 'Faster', 'whisper-small': 'More accurate' };

// For tests: tiny stand-ins, which the engine's own test mode "downloads" by writing, and a listener that hears the same words.
const STAND_IN_FILES = [{ path: 'config.json', size: 32, sha256: '' }];

const sizeOf = (spec) => spec.files.reduce((sum, file) => sum + file.size, 0);
const megabytes = (spec) => Math.round(sizeOf(spec) / 1e6);

// What the writer agrees to before anything is downloaded.
const termsFor = (spec) => ({
  title: 'Turn recordings into text',
  message: `Download the ${CALLED[spec.id].toLowerCase()} speech model?`,
  detail: [
    `About ${megabytes(spec)} MB, downloaded once from huggingface.co. After that it works offline. Recordings are listened to on this computer: they are never sent anywhere.`,
    '',
    `The model is OpenAI’s ${spec.name}, under the ${spec.licence} licence, which lets anyone use it for any purpose. The files are checked against their published fingerprints before they are used, and one that doesn’t match is deleted.`,
    '',
    'You can remove the download at any time.',
  ].join('\n'),
  buttons: ['Download', 'See Where It Comes From', 'Cancel'],
});

class Transcriber {
  // `open` says whether a project is open: a locked one never is, because locking closes it.
  constructor({ root, worker, fetch, fork, open, fake = false }) {
    const stand = fake ? { files: STAND_IN_FILES } : {};
    this.stores = new Map(MODELS.map((spec) => [spec.id, new SpeechStore({ model: spec.id, root, worker, fetch, fork, fake, ...stand })]));
    this.open = open;
    this.job = null;
    this.next = 1;
  }

  store(id) {
    const store = this.stores.get(id);
    if (!store) throw new Error('That speech model isn’t known.');
    return store;
  }

  status() {
    return {
      busy: Boolean(this.job?.running),
      models: MODELS.map((spec) => {
        const { installed, downloading, done, total, error, licenseUrl } = this.store(spec.id).status();
        return { id: spec.id, label: CALLED[spec.id], name: spec.name, licence: spec.licence, megabytes: megabytes(spec), installed, downloading, done, total, error, licenseUrl };
      }),
    };
  }

  // `ask` shows the terms and gives the number of the button chosen; `openLicence` shows where the model comes from.
  async install(id, { ask, openLicence, onProgress = () => {} }) {
    const store = this.store(id);
    const now = store.status();
    if (now.installed || now.downloading) return this.status();
    for (;;) {
      const chosen = await ask(termsFor(store.spec));
      if (chosen === 1) {
        await openLicence(now.licenseUrl);
        continue;
      }
      if (chosen !== 0) return { ...this.status(), declined: true };
      break;
    }
    await store.install(() => onProgress(this.status()));
    const after = this.status();
    onProgress(after);
    return after;
  }

  cancelDownload(id) {
    this.store(id).cancel();
    return this.status();
  }

  async remove(id) {
    if (this.job?.model === id) this.stop();
    await this.store(id).remove();
    return this.status();
  }

  // The window decodes the recording (it can open MP3 and the rest), then passes the sound on in pieces.
  begin({ model, frames } = {}) {
    const store = this.store(model);
    if (!this.open()) throw new Error('Open a project first.');
    if (!store.status().installed) throw new Error('Download the speech model first.');
    if (this.job?.running) throw new Error('A recording is already being listened to. Wait for it, or stop it.');
    if (!Number.isInteger(frames) || frames < 1) throw new Error('There’s no sound in that recording.');
    if (frames > MOST_SECONDS * RATE) throw new Error('That recording is longer than four hours. Cut it into shorter ones first.');
    this.job = { id: this.next++, model, samples: new Float32Array(frames), stopped: false, running: false };
    return this.job.id;
  }

  need(id) {
    if (!this.job || this.job.id !== id) throw new Error('That recording is no longer being listened to.');
    return this.job;
  }

  sound(id, at, piece) {
    const job = this.need(id);
    if (job.running || !(piece instanceof Float32Array) || !Number.isInteger(at) || at < 0 || at + piece.length > job.samples.length) {
      throw new Error('That sound couldn’t be taken in.');
    }
    job.samples.set(piece, at);
    return true;
  }

  // Gives { text, done, upTo, seconds }. A job that was stopped gives what was heard so far; one the project closed on gives nothing.
  async run(id, onPart = () => {}) {
    const job = this.need(id);
    if (job.running) throw new Error('That recording is already being listened to.');
    job.running = true;
    try {
      const heard = await this.store(job.model).transcribe({
        sound: soundOf(job.samples, RATE, 1),
        stopped: () => job.stopped,
        onPart: ({ upTo, seconds }) => {
          if (this.job === job) onPart({ upTo, seconds });
        },
      });
      if (this.job !== job) return { cancelled: true };
      return { text: paragraphs(heard.lines.map((line) => ({ ...line, text: line.text.trim() })).filter((line) => line.text)).join('\n\n'), done: heard.done, upTo: heard.upTo, seconds: heard.seconds };
    } finally {
      if (this.job === job) this.job = null;
    }
  }

  stop() {
    const { job } = this;
    if (!job) return false;
    job.stopped = true;
    this.stores.get(job.model).stop();
    if (!job.running) this.job = null;
    return true;
  }

  // The project is closing or locking. What was heard is dropped, and the listener ended with its memory.
  hush() {
    if (this.job) this.job.stopped = true;
    this.job = null;
    for (const store of this.stores.values()) store.stop();
  }
}

// What was heard, kept as a new chapter in a book or a new research note. The recording is then that one's, unless it already
// belonged somewhere.
function keepHeard(workspace, files, { fileId, as, bookId, text } = {}) {
  const project = workspace.open();
  const recording = files.need(fileId);
  const words = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!words.length) throw new Error('There are no words to keep.');
  const body = JSON.stringify(documentFromText(words.join('\n')));
  if (body.length > MAX_TEXT) throw new Error('That is too long for one page. Cut some of it, then keep it.');
  const title = path.parse(recording.name).name.slice(0, 200) || 'Recording';
  const targets = files.targets();
  const unattached = !files.aboutOf({ ...recording, ownerId: recording.parentId }, targets);
  let made;
  project.db.transaction(() => {
    if (as === 'chapter') {
      const parent = project.getItem(String(bookId));
      if (!parent || (parent.kind !== 'book' && parent.kind !== 'part')) throw new Error('Choose the book the chapter goes in.');
      const { item } = workspace.addItem({ kind: 'chapter', parentId: parent.id, title });
      project.putItem({ id: item.id, body });
      made = { as, id: item.id, title };
    } else if (as === 'note') {
      const kind = workspace.records.setUpKind('research');
      const record = workspace.records.create({ typeId: kind.id, title, notes: body });
      made = { as, id: record.id ?? record.record?.id, title };
    } else throw new Error('Keep it as a chapter or as a note.');
  })();
  if (unattached) files.attachTo(fileId, made.id);
  return { ...made, outline: workspace.outline() };
}

const workerIn = (appPath) => path.join(appPath, 'dist', 'listen-worker.cjs');

module.exports = { MOST_SECONDS, STAND_IN_FILES, Transcriber, keepHeard, termsFor, workerIn };
