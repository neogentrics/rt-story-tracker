'use strict';
// Turning a recording into text (issue 135), with a stand-in listener and made-up data only. No model is downloaded here.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Workspace } = require('../src/main/workspace');
const { Library } = require('../src/main/storage/library');
const { Files } = require('../src/main/files');
const { Transcriber, keepHeard, termsFor } = require('../src/main/transcribe');
const { MODELS } = require('../src/main/core/speech-to-text/speech-store');
const { plainText } = require('../src/shared/text');

const work = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-speech-'));

// A listener in this process, answering as the real one does.
function listener() {
  const child = new EventEmitter();
  let heard = 0;
  child.postMessage = ({ id, type }) => setImmediate(() => {
    if (type !== 'hear') return child.emit('message', { id, ok: true });
    heard += 1;
    return child.emit('message', { id, ok: { lang: 'en', phrases: [{ from: 0, to: 29, text: ` Part ${heard} was heard.` }] } });
  });
  child.kill = () => {};
  return child;
}

const make = (open = () => true) => new Transcriber({ root: work(), worker: 'listen', fetch: () => assert.fail('nothing is fetched'), fork: listener, open, fake: true });

// Sound that isn't silence, so it is listened to.
const tone = (seconds) => Float32Array.from({ length: seconds * 16000 }, (_, at) => Math.sin(at / 8) / 2);

const give = (transcriber, samples, model = 'whisper-base') => {
  const id = transcriber.begin({ model, frames: samples.length });
  transcriber.sound(id, 0, samples);
  return id;
};

test('nothing is downloaded without a yes, and the question says size, licence and where from', async () => {
  const transcriber = make();
  const asked = [];
  const opened = [];
  let answers = [1, 2];
  const ask = async (terms) => {
    asked.push(terms);
    return answers.shift();
  };
  const refused = await transcriber.install('whisper-base', { ask, openLicence: async (url) => opened.push(url) });
  assert.equal(refused.declined, true);
  assert.equal(refused.models[0].installed, false);
  assert.match(opened[0], /^https:\/\/huggingface\.co\/onnx-community\/whisper-base\/tree\//);
  assert.match(asked[0].detail, /About 78 MB/);
  assert.match(asked[0].detail, /Apache-2\.0/);
  assert.match(termsFor(MODELS[1]).detail, /About 250 MB/);
  assert.throws(() => transcriber.begin({ model: 'whisper-base', frames: 100 }), /Download the speech model first/);
  answers = [0];
  const done = await transcriber.install('whisper-base', { ask, openLicence: async () => {} });
  assert.equal(done.models[0].installed, true);
  assert.equal(done.models[1].installed, false);
});

test('a recording is heard in parts, and stopping keeps what was heard', async () => {
  const transcriber = make();
  await transcriber.install('whisper-base', { ask: async () => 0 });
  const parts = [];
  const whole = await transcriber.run(give(transcriber, tone(70)), (part) => parts.push(part.upTo));
  assert.match(whole.text, /^Part 1 was heard\./);
  assert.equal(whole.done, true);
  assert.equal(whole.seconds, 70);
  assert.ok(parts.length >= 3 && parts.at(-1) === 70, parts.join());
  const stopped = await transcriber.run(give(transcriber, tone(70)), () => transcriber.stop());
  assert.equal(stopped.done, false);
  assert.ok(stopped.upTo < 70);
  assert.equal(transcriber.status().busy, false);
});

test('closing the project drops the recording, and a shut project takes none', async () => {
  let open = true;
  const transcriber = make(() => open);
  await transcriber.install('whisper-base', { ask: async () => 0 });
  const running = transcriber.run(give(transcriber, tone(70)), () => transcriber.hush());
  assert.deepEqual(await running, { cancelled: true });
  open = false;
  assert.throws(() => transcriber.begin({ model: 'whisper-base', frames: 100 }), /Open a project/);
  open = true;
  assert.throws(() => transcriber.begin({ model: 'whisper-base', frames: 5 * 60 * 60 * 16000 }), /longer than four hours/);
  const id = transcriber.begin({ model: 'whisper-base', frames: 100 });
  assert.throws(() => transcriber.sound(id, 50, new Float32Array(100)), /couldn’t be taken in/);
});

test('what was heard becomes a new chapter or research note, and nothing is written over', async () => {
  const folder = work();
  const space = new Workspace(new Library(path.join(folder, 'library')));
  space.createProject('Heard');
  const book = space.outline().children.find((node) => node.kind === 'book');
  const first = book.children.find((node) => node.kind === 'chapter');
  const sound = path.join(folder, 'Walk in the rain.wav');
  fs.writeFileSync(sound, Buffer.alloc(100));
  await space.addAttachments({ parentId: book.id, files: [sound] });
  const files = new Files(space);
  const recording = files.list(space.project.id).files[0];
  const chapter = keepHeard(space, files, { fileId: recording.id, as: 'chapter', bookId: book.id, text: 'One line.\n\nAnother line.' });
  assert.equal(chapter.title, 'Walk in the rain');
  assert.notEqual(chapter.id, first.id);
  assert.equal(plainText(space.loadChapter(chapter.id).body), 'One line.\nAnother line.');
  // The recording was nobody's, so it is the new chapter's now, and stays that way when a note is made too.
  assert.deepEqual(files.recordings(chapter.id).map((file) => file.id), [recording.id]);
  const note = keepHeard(space, files, { fileId: recording.id, as: 'note', text: 'A thought.' });
  assert.equal(space.project.getItem(note.id).title, 'Walk in the rain');
  assert.equal(files.recordings(chapter.id).length, 1);
  assert.throws(() => keepHeard(space, files, { fileId: recording.id, as: 'chapter', bookId: first.id, text: 'x' }), /Choose the book/);
  assert.throws(() => keepHeard(space, files, { fileId: recording.id, as: 'note', text: '  \n ' }), /no words/);
  space.closeProject();
  fs.rmSync(folder, { recursive: true, force: true });
});
