'use strict';
// A whole recording into text (from RT Audio Studio 1.11.6, src/core/transcript.js): a part of up to 30 seconds at a time, cut where
// it is quietest, each line and word with its time in the recording. Audio Studio's editing (cuts, corrections, speakers) stays there.
// Nothing here touches the network or the disk, and nothing is kept: what to do with the lines is the app's.
const { Resampler } = require('./resample');

const RATE = 16000;
const LONGEST = 30 * RATE;
const EARLIEST = 20 * RATE;       // a part is cut somewhere between here and LONGEST
const QUIET_WINDOW = RATE / 5;    // the 0.2 s that is looked for
const SILENT_DB = -55;            // a part with nothing louder than this has nothing said in it
const PIECE_SECONDS = 5;          // read this much of the recording at a time
const LEFT_UNSAID = 2 * RATE;     // this much sound after the model's last phrase is heard again

/** Where to end a part that is too long: the middle of the quietest stretch near its end. */
function cutPoint(samples, from = EARLIEST, to = LONGEST, width = QUIET_WINDOW) {
  const end = Math.min(to, samples.length);
  const step = Math.floor(width / 4);
  let best = end;
  let quietest = Infinity;
  for (let at = from; at + width <= end; at += step) {
    let sum = 0;
    for (let i = at; i < at + width; i++) sum += samples[i] * samples[i];
    if (sum < quietest) { quietest = sum; best = at + Math.floor(width / 2); }
  }
  return best;
}

/** Whether there is nothing in it: a model given silence tends to make words up. */
function silent(samples, belowDb = SILENT_DB) {
  const width = RATE / 10;
  const limit = 10 ** (belowDb / 10);
  for (let at = 0; at < samples.length; at += width) {
    const end = Math.min(samples.length, at + width);
    let sum = 0;
    for (let i = at; i < end; i++) sum += samples[i] * samples[i];
    if (sum / (end - at) >= limit) return false;
  }
  return true;
}

/** Sound that is already in memory, such as a decoded file, as transcribe() reads it. Channels are interleaved. */
function soundOf(samples, sampleRate, channels = 1) {
  return { sampleRate, channels, frames: Math.floor(samples.length / channels), read: (at, count) => samples.subarray(at * channels, (at + count) * channels) };
}

/**
 * Turn a recording into lines of text.
 * @param {object} o
 * @param {object} o.sound      { sampleRate, channels, frames, read(at, count) }: `read` gives `count` frames from frame `at`, the
 *                              channels interleaved, as a Float32Array or a promise of one. It is asked for five seconds at a time.
 * @param {number} [o.from]     start here, in seconds: the `upTo` of a run that was stopped
 * @param {string} [o.lang]     the language's two-letter code, if it's known; otherwise it is worked out from the first words
 * @param {Function} o.hear     (samples, lang) => { lang, phrases }: up to 30 seconds of 16 kHz sound into words (SpeechStore.hear)
 * @param {Function} [o.onPart] ({ lines, upTo, seconds, lang }) after each part: its new lines, and how far it has got
 * @param {Function} [o.stopped] () => true to go no further. What was heard so far is still given back.
 * @returns {Promise<{ lines: { from, to, text, words?: { from, to, text }[] }[], lang: string, upTo: number, seconds: number, done: boolean }>}
 *          times in seconds from the start of the recording. A word keeps the space before it, so words join up into the line.
 */
async function transcribe({ sound, from = 0, lang = '', hear, onPart = () => {}, stopped = () => false }) {
  const { sampleRate: rate, channels, frames } = sound;
  if (!Number.isInteger(rate) || rate <= 0 || !Number.isInteger(channels) || channels <= 0 || !(frames >= 0)) throw new Error('That isn’t a recording this can read');
  const seconds = frames / rate;
  const first = Math.min(frames, Math.max(0, Math.round(from * rate)));
  const resampler = rate === RATE ? null : new Resampler({ from: rate, to: RATE, channels: 1 });
  const lines = [];
  let waiting = new Float32Array(0);
  let done = 0;                       // 16 kHz samples already heard
  let upTo = first / rate;
  let language = lang;
  const joined = (a, b) => {
    const out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  const place = (samples16) => Math.min(seconds, first / rate + samples16 / RATE);
  const tell = (more, at) => {
    upTo = at;
    lines.push(...more);
    onPart({ lines: more, upTo, seconds, lang: language });
  };

  async function part(length) {
    const samples = waiting.slice(0, length);
    waiting = waiting.slice(length);
    const at = done;
    done += length;
    let found = [];
    if (length >= RATE / 5 && !silent(samples)) {
      const heard = await hear(samples, language);
      if (stopped()) return;
      language ||= heard.lang;
      const timed = (p) => ({ from: place(at + p.from * RATE), to: place(at + p.to * RATE), text: p.text });
      found = heard.phrases.map((p) => (p.words ? { ...timed(p), words: p.words.map(timed) } : timed(p)));
      // The model sometimes stops before the sound does. What it left is heard again, from where it stopped, which is
      // always at least a second further on, so this ends.
      const end = Math.round((heard.phrases.at(-1)?.to ?? 0) * RATE);
      if (end >= RATE && length - end > LEFT_UNSAID && !silent(samples.subarray(end))) {
        waiting = joined(samples.subarray(end), waiting);
        done = at + end;
      }
    }
    tell(found, place(done));
  }

  try {
    for (let at = first; at < frames && !stopped(); at += rate * PIECE_SECONDS) {
      const piece = await sound.read(at, Math.min(rate * PIECE_SECONDS, frames - at));
      const mono = new Float32Array(Math.floor(piece.length / channels));
      for (let i = 0; i < mono.length; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += piece[i * channels + c];
        mono[i] = sum / channels;
      }
      waiting = joined(waiting, resampler ? resampler.process(mono) : mono);
      while (waiting.length >= LONGEST && !stopped()) await part(cutPoint(waiting));
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (resampler && !stopped()) waiting = joined(waiting, resampler.flush());
    while (waiting.length && !stopped()) await part(waiting.length > LONGEST ? cutPoint(waiting) : waiting.length);
  } catch (err) {
    if (!stopped()) throw err;         // stopping ends the listening process, which ends the part it was on
  }
  const whole = !stopped();
  if (whole && upTo < seconds) tell([], seconds);
  return { lines, lang: language, upTo, seconds, done: whole };
}

// ---- Text and files for other programs ----

function stamp(seconds, mark) {
  const ms = Math.round(seconds * 1000);
  const two = (n) => String(n).padStart(2, '0');
  return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)}${mark}${String(ms % 1000).padStart(3, '0')}`;
}

/** Lines with times that don't run into the next one, and last at least a tenth of a second. */
const timed = (lines) => lines.map((l, i) => {
  const next = lines[i + 1]?.from ?? Infinity;
  return { ...l, to: Math.max(l.from + 0.1, Math.min(l.to, next)) };
});

const marked = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The words as paragraphs: a new one where nothing was said for `pause` seconds. */
function paragraphs(lines, pause = 2) {
  const out = [];
  lines.forEach((l, i) => {
    if (!i || l.from - lines[i - 1].to >= pause) out.push(l.text);
    else out[out.length - 1] += ` ${l.text}`;
  });
  return out;
}

const FORMATS = {
  txt: (lines) => `${paragraphs(lines).join('\n\n')}\n`,
  srt: (lines) => timed(lines).map((l, i) => `${i + 1}\n${stamp(l.from, ',')} --> ${stamp(l.to, ',')}\n${l.text}\n`).join('\n'),
  vtt: (lines) => `WEBVTT\n\n${timed(lines).map((l) => `${stamp(l.from, '.')} --> ${stamp(l.to, '.')}\n${marked(l.text)}\n`).join('\n')}`,
};

module.exports = { RATE, LONGEST, cutPoint, silent, soundOf, transcribe, paragraphs, FORMATS };
