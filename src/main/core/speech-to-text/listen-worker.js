'use strict';
// The process that listens. Started by speech-store.js with Electron's utilityProcess, so working out what was said never holds up the
// app's windows. Bundled with the WebAssembly build of ONNX Runtime into one file, like voice-worker.js, next to the same voice/*.wasm.
// From RT Audio Studio 1.11.6. Nothing here touches the network.
//
// Messages in:  { type: 'load', id, dir, fake } | { type: 'hear', id, samples, lang } | { type: 'check', id }
// Messages out: { id, ok: value } | { id, error }
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const port = process.parentPort;
let ort = null;
let whisper = null;
let queue = Promise.resolve();

function engine() {
  if (ort) return ort;
  ort = require('onnxruntime-web');
  // A file:// URL, not a path: ONNX Runtime imports the script, and on Windows "E:/…" reads as a URL with the scheme "e:".
  ort.env.wasm.wasmPaths = `${pathToFileURL(path.join(__dirname, 'voice')).href}/`;
  // Leave a processor for the rest of the computer: a long recording keeps this busy for minutes.
  ort.env.wasm.numThreads = Math.max(1, Math.min(4, (os.availableParallelism?.() || os.cpus().length) - 1));
  return ort;
}

/** The smallest model there is, one that gives back the number it is given: it shows the engine runs on this computer. */
function smallest() {
  // An ONNX model is a protocol buffer. Every number and length here is small enough for one byte.
  const field = (n, value) => (typeof value === 'number' ? [n << 3, value] : [(n << 3) | 2, value.length, ...value]);
  const text = (t) => [...Buffer.from(t)];
  const floats = (name) => [...field(1, text(name)), ...field(2, field(1, [...field(1, 1), ...field(2, field(1, field(1, 1)))]))];
  const node = [...field(1, text('x')), ...field(2, text('y')), ...field(4, text('Identity'))];
  const graph = [...field(1, node), ...field(2, text('g')), ...field(11, floats('x')), ...field(12, floats('y'))];
  return Uint8Array.from([...field(1, 8), ...field(7, graph), ...field(8, field(2, 13))]);
}

/** Test stand-in: one phrase for each part of the sound, with a time for each word, made instantly. */
function pretend() {
  let parts = 0;
  return {
    async transcribe(samples, lang) {
      const seconds = samples.length / 16000;
      const texts = [' Part', ` ${++parts}`, ' was', ' heard.'];
      const words = texts.map((text, i) => ({ from: (seconds * i) / texts.length, to: (seconds * (i + 1)) / texts.length, text }));
      return { lang: lang || 'en', phrases: [{ from: 0, to: seconds, text: texts.join('').trim(), words }] };
    },
  };
}

const work = {
  async load({ dir, fake }) {
    whisper = fake ? pretend() : await require('./whisper').Whisper.load(engine(), dir, (f) => fs.promises.readFile(f));
    return true;
  },
  hear: ({ samples, lang }) => whisper.transcribe(samples, lang),
  async check() {
    const session = await engine().InferenceSession.create(smallest());
    const out = await session.run({ x: new ort.Tensor('float32', Float32Array.of(1.5), [1]) });
    await session.release();
    return out.y.data[0];
  },
};

port.on('message', ({ data: msg }) => {
  queue = queue.then(async () => {
    try { port.postMessage({ id: msg.id, ok: await work[msg.type](msg) }); } catch (err) { port.postMessage({ id: msg.id, error: err?.message || String(err) }); }
  });
});
