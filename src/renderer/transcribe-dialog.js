// Turning a recording into text (issue 135). The window opens the recording's sound, the app listens to it on this computer, and
// what it heard is shown to be read and put right before it is kept as a new chapter or research note. Nothing is written over.
import { el, fill } from './dom.js';
import { forms } from './forms.js';

const RATE = 16000;
const PIECE = 1 << 20;
const STALLED = 15 * 60 * 1000;
const MODEL_KEY = 'rtst.speechModel';

// When listening last got a step further. The idle lock waits while it is getting somewhere, as for reading aloud.
let lastStep = 0;
export const listening = () => Boolean(lastStep) && Date.now() - lastStep < STALLED;

let shown = null;
let wired = false;

const clock = (seconds) => {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
};

// The recording as one channel at the rate the model hears. The browser engine opens MP3, M4A, WAV, OGG and FLAC.
async function soundOfRecording(api, fileId) {
  const seen = await api.previewFile(fileId);
  if (seen.kind !== 'sound') throw new Error(seen.why ?? 'That isn’t a recording.');
  const written = atob(seen.url.slice(seen.url.indexOf(',') + 1));
  const bytes = new Uint8Array(written.length);
  for (let at = 0; at < written.length; at += 1) bytes[at] = written.charCodeAt(at);
  let decoded;
  try {
    decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.buffer);
  } catch {
    throw new Error('This computer can’t open that kind of sound. Save a copy and turn it into an MP3 or WAV file first.');
  }
  const samples = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
    const data = decoded.getChannelData(channel);
    for (let at = 0; at < samples.length; at += 1) samples[at] += data[at] / decoded.numberOfChannels;
  }
  return { samples, url: seen.url };
}

// `books` are [{ id, title }] to put a chapter in, `bookId` the one that's open. `keepAs` ('chapter' or 'note') keeps what was
// heard without asking, for when Claude was asked to do it.
export async function openTranscribe({ api, file, books = [], bookId = null, onKept, onError, keepAs = null }) {
  if (shown?.open) {
    shown.querySelector('button')?.focus();
    return shown;
  }
  let models = [];
  let chosen = localStorage.getItem(MODEL_KEY);
  let job = null;
  let heard = null;
  let kept = false;

  const status = el('p', { id: 'speech-said', class: 'quiet-note', role: 'status' });
  const problem = el('p', { class: 'dialog-error', role: 'alert', hidden: true });
  const choices = el('fieldset', { class: 'speech-models' });
  const player = el('div', { class: 'speech-player' });
  const progress = el('progress', { id: 'speech-progress', max: '1', value: '0', 'aria-label': 'How much has been listened to', hidden: true });
  const result = el('div', { class: 'speech-result', hidden: true });
  const start = el('button', { type: 'button', id: 'speech-start', class: 'primary', disabled: true }, 'Turn into text');
  const stop = el('button', { type: 'button', id: 'speech-stop', hidden: true }, 'Stop');

  const say = (text) => {
    status.textContent = text ?? '';
  };
  const attempt = async (work) => {
    problem.hidden = true;
    try {
      await work();
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
      onError?.(error.message);
    }
  };

  const draw = () => {
    if (!models.some((model) => model.id === chosen && model.installed)) chosen = models.find((model) => model.installed)?.id ?? chosen ?? models[0]?.id;
    fill(choices, el('legend', {}, 'Speech model'), models.map((model) => {
      const input = el('input', { type: 'radio', name: 'speech-model', value: model.id, id: `speech-${model.id}`, checked: model.id === chosen, disabled: Boolean(job), 'data-no-guard': true });
      input.addEventListener('change', () => {
        chosen = model.id;
        localStorage.setItem(MODEL_KEY, chosen);
        draw();
      });
      const act = model.downloading
        ? el('button', { type: 'button', class: 'speech-cancel', onclick: () => attempt(async () => api.speechCancelDownload(model.id)) }, 'Cancel download')
        : model.installed
          ? el('button', { type: 'button', class: 'speech-remove', disabled: Boolean(job), 'aria-label': `Remove the ${model.label.toLowerCase()} model`, onclick: () => attempt(async () => {
              ({ models } = await api.speechRemove(model.id));
              draw();
            }) }, 'Remove')
          : el('button', { type: 'button', class: 'speech-download', 'aria-label': `Download the ${model.label.toLowerCase()} model`, onclick: () => attempt(async () => {
              const after = await api.speechInstall(model.id);
              ({ models } = after);
              const now = models.find((one) => one.id === model.id);
              if (now.installed) chosen = model.id;
              draw();
              if (now.error) throw new Error(now.error);
            }) }, 'Download…');
      const state = model.downloading
        ? `Downloading, ${Math.floor((100 * model.done) / (model.total || 1))}%`
        : model.installed ? 'On this computer' : 'Not downloaded';
      return el('div', { class: 'speech-model' },
        el('label', { for: `speech-${model.id}` }, input, el('span', {}, el('strong', {}, model.label), el('small', {}, `${model.megabytes} MB · ${state}`))),
        act);
    }), el('p', { class: 'quiet-note' }, 'The faster one is enough for clear speech. The more accurate one is slower, and usually better with accents, names and poor sound.'));
    start.disabled = Boolean(job) || !models.some((model) => model.id === chosen && model.installed);
    start.hidden = Boolean(job);
    stop.hidden = !job;
  };

  const keep = (as, targetBook) => attempt(async () => {
    const made = await api.speechKeep({ fileId: file.id, as, bookId: targetBook, text: result.querySelector('textarea').value });
    kept = true;
    await onKept?.(made);
    say(as === 'chapter' ? `Kept as the chapter “${made.title}”.` : `Kept as the research note “${made.title}”.`);
  });

  const showResult = () => {
    const text = el('textarea', { id: 'heard-text', rows: '12', 'aria-label': 'What was heard', spellcheck: 'true' });
    text.value = heard.text;
    text.addEventListener('input', () => {
      kept = false;
    });
    const book = el('select', { id: 'heard-book', 'aria-label': 'Book for the new chapter', 'data-no-guard': true }, books.map((one) => el('option', { value: one.id }, one.title)));
    if (books.some((one) => one.id === bookId)) book.value = bookId;
    fill(result,
      el('p', { class: 'quiet-note' }, 'It makes mistakes, above all with names. Read it against the recording before you rely on it. You can put it right here.'),
      text,
      el('div', { class: 'speech-keep' },
        books.length ? [book, el('button', { type: 'button', id: 'keep-chapter', onclick: () => keep('chapter', book.value) }, 'Make a chapter')] : null,
        el('button', { type: 'button', id: 'keep-note', onclick: () => keep('note') }, 'Make a research note')));
    result.hidden = false;
  };

  const run = () => attempt(async () => {
    heard = null;
    result.hidden = true;
    fill(result);
    job = 'opening';
    lastStep = Date.now();
    draw();
    try {
      say('Opening the recording…');
      const { samples } = await soundOfRecording(api, file.id);
      if (!dialog.open) return;
      job = await api.speechBegin({ model: chosen, frames: samples.length });
      for (let at = 0; at < samples.length; at += PIECE) await api.speechSound({ id: job, at, piece: samples.slice(at, at + PIECE) });
      if (!dialog.open) return;
      say('Listening…');
      progress.value = 0;
      progress.hidden = false;
      const done = await api.speechRun(job);
      if (done.cancelled) return;
      heard = done;
      say(done.done ? `Listened to all ${clock(done.seconds)}.` : `Stopped at ${clock(done.upTo)} of ${clock(done.seconds)}.`);
      if (!done.text) {
        say('No words were heard.');
        return;
      }
      showResult();
      if (keepAs && done.done) await keep(keepAs, books.some((one) => one.id === bookId) ? bookId : books[0]?.id);
    } catch (error) {
      say('');
      throw error;
    } finally {
      job = null;
      lastStep = 0;
      progress.hidden = true;
      draw();
    }
  });
  start.addEventListener('click', run);
  stop.addEventListener('click', () => attempt(async () => {
    say('Stopping…');
    await api.speechStop();
  }));

  const dialog = el(
    'dialog',
    { id: 'transcribe', class: 'dialog wide', 'aria-labelledby': 'transcribe-title' },
    el('h2', { id: 'transcribe-title' }, 'Turn into text'),
    el('p', { class: 'speech-name' }, file.name),
    player,
    el('p', { class: 'quiet-note' }, 'The recording is listened to on this computer and is never sent anywhere.'),
    choices,
    progress,
    status,
    problem,
    result,
    el('div', { class: 'dialog-actions' },
      el('button', { type: 'button', 'data-dismiss': true, id: 'transcribe-close', onclick: () => dialog.close() }, 'Close'),
      stop,
      start),
  );
  dialog.addEventListener('close', () => {
    if (job) api.speechStop().catch(() => {});
    lastStep = 0;
    shown = null;
    dialog.remove();
  });
  shown = dialog;
  dialog.redraw = (next) => {
    models = next;
    draw();
  };
  dialog.heard = ({ upTo, seconds }) => {
    lastStep = Date.now();
    progress.value = seconds ? upTo / seconds : 0;
    say(`Listened to ${clock(upTo)} of ${clock(seconds)}…`);
  };
  if (!wired) {
    wired = true;
    api.onSpeechDownload((next) => shown?.redraw(next.models));
    api.onSpeechHeard((part) => shown?.heard(part));
  }
  document.body.append(dialog);
  forms.add(dialog, { changed: () => Boolean(job) || Boolean(heard?.text && !kept) });
  dialog.showModal();
  await attempt(async () => {
    ({ models } = await api.speechStatus());
    draw();
    const seen = await api.previewFile(file.id);
    if (seen.kind === 'sound') fill(player, el('audio', { controls: true, src: seen.url, 'aria-label': `Recording ${file.name}` }));
    else throw new Error(seen.why);
    if (keepAs) {
      if (models.some((model) => model.id === chosen && model.installed)) await run();
      else say('Download a speech model first, then choose Turn into text.');
    }
  });
  return dialog;
}
