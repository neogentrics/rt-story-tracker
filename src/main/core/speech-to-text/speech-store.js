'use strict';
// Speech to text: getting a speech model onto this computer, and talking to the process that listens. The models are OpenAI's Whisper,
// as ONNX copies whose publishers mark them Apache-2.0, the same pinned copies as RT Audio Studio 1.11.6.
//
//  - Nothing is downloaded until the person agrees: install() doesn't ask, so the app does, with the size, licence and source.
//  - The download is the natural voices' one (voices.js): one fixed revision, each file checked by size and SHA-256, carried on after a
//    stop. The files are checked once more before the model is first used, because a damaged model writes nonsense.
//  - Listening happens in a separate process (listen-worker.js), started when it's first needed and ended after a quiet minute.
//  - The sound never leaves this computer.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { VoiceStore } = require('../read-aloud/voices');
const { transcribe } = require('./recording');

const IDLE_MS = 60 * 1000;
const HOST = 'huggingface.co';

/** Every model there is to choose from, the default first. A file's `from` is its name where it comes from. */
const MODELS = [
  {
    id: 'whisper-base', name: 'Whisper (base)', licence: 'Apache-2.0', repo: 'onnx-community/whisper-base',
    revision: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
    files: [
      { path: 'onnx/encoder_model_int8.onnx', size: 23201297, sha256: 'ca6177401f86a2c6b4dc5f7fc02fbca680678906bd0c22f6d89f0b80f124253f' },
      { path: 'onnx/decoder_model_merged_int8.onnx', size: 53693315, sha256: 'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b' },
      { path: 'config.json', size: 2243, sha256: 'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b' },
      { path: 'generation_config.json', size: 3832, sha256: '61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0' },
      { path: 'vocab.json', size: 1036584, sha256: '50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a' },
    ],
  },
  {
    // Larger, slower, and makes fewer mistakes.
    id: 'whisper-small', name: 'Whisper (small)', licence: 'Apache-2.0', repo: 'Xenova/whisper-small',
    revision: '2d67713f236afa48a18992566e7647f6ca848e13',
    files: [
      { path: 'onnx/encoder_model_int8.onnx', from: 'onnx/encoder_model_quantized.onnx', size: 92324809, sha256: '969f5ac12974340386bf7a02ea6626003e5e2dee396ffc6ab0eec282bf55ba06' },
      { path: 'onnx/decoder_model_merged_int8.onnx', from: 'onnx/decoder_model_merged_quantized.onnx', size: 156780950, sha256: 'fcfc6100dc7339e7507e10f8b274350be7c4f8d8b575f0293f94cc0e156d6d24' },
      { path: 'config.json', size: 2232, sha256: '5a6429d21d7a3379dd0861b74510f9f7076f32b563bffc9fcb072482d55ab3be' },
      { path: 'generation_config.json', size: 3837, sha256: '0b7407a4e53a677f826e03c75d409e6f830663932bf43dda3b08c5efa2223279' },
      { path: 'vocab.json', size: 1036584, sha256: '50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a' },
    ],
  },
];

async function sha256File(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

class SpeechStore extends VoiceStore {
  /**
   * One store for one model. An app that offers both makes two, in the same `root`: each model has a folder of its own there.
   * @param {object} options         as VoiceStore: root, fetch, fork, worker, fake
   * @param {string} [options.model] an id from MODELS; one that isn't known means the default
   */
  constructor({ model = '', ...options }) {
    const spec = MODELS.find((m) => m.id === model) ?? MODELS[0];
    super({ files: spec.files, base: `https://${HOST}/${spec.repo}/resolve/${spec.revision}`, revision: spec.revision, label: 'speech model', ...options, model: spec.id });
    this.spec = spec;
    this.genuine = false;          // the files have been read and found to be the right ones
  }

  /** What to show before asking, and while it downloads: `total` and `done` are bytes. */
  status() {
    const { installed, downloading, done, total, error } = super.status();
    const { id, name, licence, repo, revision } = this.spec;
    return { id, name, licence, host: HOST, licenseUrl: `https://${HOST}/${repo}/tree/${revision}`, installed, downloading, done, total, error };
  }

  install(onProgress) { this.genuine = false; return super.install(onProgress); }

  // A file may have another name where it comes from.
  fetchFile(f, ...rest) { return super.fetchFile({ ...f, path: f.from ?? f.path }, ...rest); }

  remove() { this.genuine = false; return super.remove(); }

  /** Read every file once before the first use. A damaged one is deleted, so the next download fetches just that one. */
  async verify() {
    if (this.genuine || this.fake) return;
    for (const f of this.files) {
      const file = path.join(this.dir, f.path);
      if (await sha256File(file) === f.sha256) continue;
      await fs.promises.rm(file, { force: true });
      await fs.promises.rm(this.marker(), { force: true });
      throw new Error('The speech model on this computer is damaged. Download it again.');
    }
    this.genuine = true;
  }

  // -------------------------------------------------------------- listening
  ask(message) {
    if (!this.child) {
      const child = this.fork(this.worker);
      this.child = child;
      child.on('message', ({ id, ok, error }) => {
        const waiting = this.pending.get(id);
        if (!waiting) return;
        this.pending.delete(id);
        if (error) waiting.reject(new Error(error)); else waiting.resolve(ok);
      });
      // Only the process in use: one that was stopped may say so after the next has begun.
      child.on('exit', () => { if (this.child === child) this.stop('Listening stopped unexpectedly'); });
    }
    clearTimeout(this.idle);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.postMessage({ ...message, id });
    }).finally(() => {
      if (this.pending.size || !this.child) return;
      clearTimeout(this.idle);
      this.idle = setTimeout(() => this.stop(), IDLE_MS);
      this.idle.unref?.();
    });
  }

  start() {
    if (this.ready) return this.ready;
    const ready = (async () => {
      await this.verify();
      if (this.ready !== ready) throw new Error('Listening stopped');
      await this.ask({ type: 'load', dir: this.dir, fake: this.fake });
    })();
    this.ready = ready;
    ready.catch(() => { if (this.ready === ready) this.stop(); });
    return ready;
  }

  /**
   * Up to 30 seconds of 16 kHz sound (Float32Array, one channel) into { lang, phrases: [{ from, to, text, words? }] }, in seconds from
   * the start of the sound. For something short, such as dictation. A recording goes through transcribe().
   */
  async hear(samples, lang = '') {
    if (!this.installed()) throw new Error('The speech model isn’t downloaded');
    await this.start();
    return this.ask({ type: 'hear', samples, lang });
  }

  /** A whole recording: as transcribe() in recording.js, with this model doing the hearing. */
  async transcribe(options) {
    if (!this.installed()) throw new Error('The speech model isn’t downloaded');
    return transcribe({ ...options, hear: (samples, lang) => this.hear(samples, lang) });
  }

  /** Whether the engine runs on this computer at all: 1.5 when it does. Needs no model. For an app's own test of its built package. */
  check() { return this.ask({ type: 'check' }); }

  /** End the process, and the part it was on. Its memory goes back to the computer. */
  stop(why = 'Listening stopped') {
    clearTimeout(this.idle);
    const { child } = this;
    this.child = null;
    this.ready = null;
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const p of pending) p.reject(new Error(why));
    try { child?.kill(); } catch { /* already gone */ }
  }
}

module.exports = { SpeechStore, MODELS };
