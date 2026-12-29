'use strict';
// From RT Audio Studio 1.11.6, src/core/whisper.js. Speech to text: OpenAI's Whisper model, run by ONNX Runtime. Sound goes in as 16 kHz samples, is turned
// into the 80-band picture of its frequencies that Whisper reads, and the model writes what was said one token at a
// time, with a mark for the time where each phrase begins and ends. From RT Markdown Reader's dictation, with the
// time marks added, and a time for each word (word-times.js). Plain JavaScript apart from the model; nothing here
// touches the network or the disk.

const { withAttention } = require('./onnx-outputs');
const { timeWords } = require('./word-times');

const SAMPLE_RATE = 16000;
const N_FFT = 400;
const HOP = 160;
const N_MELS = 80;
const FRAMES = 3000;                    // Whisper always reads 30 seconds; the rest is silence
const BINS = N_FFT / 2 + 1;
const MAX_SECONDS = 30;
const MARK_SECONDS = 0.02;              // one time mark stands for this much
const FIRST_MARKS = 50;                 // the first phrase has to begin within its first second

/** The triangular frequency bands Whisper was trained with (Slaney's mel scale, area-normalised). */
function melFilters() {
  const minLogHz = 1000;
  const minLogMel = 15;
  const logStep = Math.log(6.4) / 27;
  const toMel = (f) => (f < minLogHz ? (3 * f) / 200 : minLogMel + Math.log(f / minLogHz) / logStep);
  const toHz = (m) => (m < minLogMel ? (200 * m) / 3 : minLogHz * Math.exp(logStep * (m - minLogMel)));
  const top = toMel(SAMPLE_RATE / 2);
  const hz = Array.from({ length: N_MELS + 2 }, (_, i) => toHz((top * i) / (N_MELS + 1)));
  const out = new Float32Array(N_MELS * BINS);
  for (let m = 0; m < N_MELS; m++) {
    const norm = 2 / (hz[m + 2] - hz[m]);
    for (let k = 0; k < BINS; k++) {
      const f = (k * SAMPLE_RATE) / N_FFT;
      const rise = (f - hz[m]) / (hz[m + 1] - hz[m]);
      const fall = (hz[m + 2] - f) / (hz[m + 2] - hz[m + 1]);
      out[m * BINS + k] = Math.max(0, Math.min(rise, fall)) * norm;
    }
  }
  return out;
}

let tables = null;
function dftTables() {
  if (tables) return tables;
  const cos = new Float64Array(N_FFT);
  const sin = new Float64Array(N_FFT);
  const window = new Float64Array(N_FFT);
  for (let i = 0; i < N_FFT; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / N_FFT);
    sin[i] = Math.sin((2 * Math.PI * i) / N_FFT);
    window[i] = 0.5 - 0.5 * cos[i];
  }
  tables = { cos, sin, window, filters: melFilters() };
  return tables;
}

/** Whisper's input for up to 30 seconds of 16 kHz sound: Float32Array(80 × 3000), band by band. */
function logMel(samples) {
  const { cos, sin, window, filters } = dftTables();
  const n = Math.min(samples.length, SAMPLE_RATE * MAX_SECONDS);
  const pad = N_FFT / 2;
  // The frames are centred, with the sound mirrored at its start and silence after its end.
  const at = (i) => { const j = i < 0 ? -i : i; return j < n ? samples[j] : 0; };
  const used = Math.min(FRAMES, Math.ceil((n + pad) / HOP) + 1);
  const out = new Float32Array(N_MELS * FRAMES);
  const frame = new Float64Array(N_FFT);
  const power = new Float64Array(BINS);
  let peak = -Infinity;
  for (let t = 0; t < FRAMES; t++) {
    if (t < used) {
      for (let i = 0; i < N_FFT; i++) frame[i] = at(t * HOP + i - pad) * window[i];
      for (let k = 0; k < BINS; k++) {
        let re = 0;
        let im = 0;
        for (let i = 0, p = 0; i < N_FFT; i++, p += k) {
          if (p >= N_FFT) p -= N_FFT;
          re += frame[i] * cos[p];
          im -= frame[i] * sin[p];
        }
        power[k] = re * re + im * im;
      }
    }
    for (let m = 0; m < N_MELS; m++) {
      let v = 0;
      if (t < used) for (let k = 0; k < BINS; k++) v += filters[m * BINS + k] * power[k];
      const log = Math.log10(Math.max(v, 1e-10));
      out[m * FRAMES + t] = log;
      if (log > peak) peak = log;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], peak - 8) + 4) / 4;
  return out;
}

/** GPT-2's table from the characters in the vocabulary back to the bytes they stand for. */
function byteTable() {
  const keep = [];
  for (let b = 33; b <= 126; b++) keep.push(b);
  for (let b = 161; b <= 172; b++) keep.push(b);
  for (let b = 174; b <= 255; b++) keep.push(b);
  const table = new Map(keep.map((b) => [String.fromCodePoint(b), b]));
  let extra = 0;
  for (let b = 0; b < 256; b++) if (!keep.includes(b)) table.set(String.fromCodePoint(256 + extra++), b);
  return table;
}

/** Whether the last tokens are the same few over and over, which is the model stuck rather than someone speaking. */
function looping(tokens) {
  for (let size = 1; size <= 12; size++) {
    const times = size < 3 ? 8 : 4;
    if (tokens.length < size * times) continue;
    let same = true;
    for (let i = tokens.length - size * (times - 1); same && i < tokens.length; i++) same = tokens[i] === tokens[i - size];
    if (same) return true;
  }
  return false;
}

/**
 * The next token, holding the model to its own way of writing times: a mark where a phrase begins, its words, a mark
 * where it ends; the next phrase's mark may follow straight away. Marks never go back.
 * `written` is what has been written so far, `first` the id of the mark for 0 seconds, `end` the end-of-text token.
 */
function choose(scores, written, { first, end, suppress, beginSuppress }) {
  const isMark = (id) => id >= first;
  const last = written[written.length - 1];
  const before = written[written.length - 2];
  let marks = true;
  let words = true;
  if (!written.length) words = false;
  else if (isMark(last)) {
    if (before === undefined || isMark(before)) marks = false;      // a phrase has just begun: words next
    else words = false;                                            // a phrase has just ended: a mark or the end
  }
  let from = first;
  for (let i = written.length - 1; i >= 0; i--) {
    if (!isMark(written[i])) continue;
    // The same time may open the next phrase; a phrase can't end where it began.
    const closed = i > 0 && !isMark(written[i - 1]) && i === written.length - 1;
    from = written[i] + (closed ? 0 : 1);
    break;
  }
  let word = -1;
  let wordScore = -Infinity;
  if (words) {
    for (let id = 0; id < end; id++) {
      if (scores[id] <= wordScore || suppress.has(id)) continue;
      if (written.length <= 1 && beginSuppress.has(id)) continue;
      wordScore = scores[id];
      word = id;
    }
  }
  const endScore = written.length > 1 && !suppress.has(end) ? scores[end] : -Infinity;
  let mark = -1;
  let markScore = -Infinity;
  let markSum = 0;                       // in proportion to e^score, all the marks together
  let top = -Infinity;
  const to = written.length ? scores.length : Math.min(scores.length, first + FIRST_MARKS + 1);
  if (marks) {
    for (let id = from; id < to; id++) {
      if (scores[id] > markScore) { markScore = scores[id]; mark = id; }
    }
    if (mark >= 0) {
      top = markScore;
      for (let id = from; id < to; id++) markSum += Math.exp(scores[id] - top);
    }
  }
  if (mark >= 0 && top + Math.log(markSum) > Math.max(wordScore, endScore)) return mark;
  if (endScore >= wordScore && endScore > -Infinity) return end;
  return word >= 0 ? word : end;
}

/** The phrases in what was written: { from, to, ids } in seconds from the start of the sound. */
function phrases(written, first, seconds) {
  const out = [];
  let from = null;
  let ids = [];
  const time = (id) => Math.min(seconds, (id - first) * MARK_SECONDS);
  const close = (to) => {
    if (ids.length) out.push({ from: from ?? 0, to: Math.max(to, from ?? 0), ids });
    ids = [];
    from = null;
  };
  for (const id of written) {
    if (id < first) ids.push(id);
    else if (ids.length) close(time(id));
    else from = time(id);
  }
  close(seconds);
  return out;
}

class Whisper {
  /**
   * @param {object} ort       ONNX Runtime
   * @param {string} dir       the folder holding the model
   * @param {Function} read    (file) => Promise<Buffer>
   */
  static async load(ort, dir, read) {
    const join = (f) => `${dir}/${f}`;
    const open = async (f) => ort.InferenceSession.create(await read(join(f)), { graphOptimizationLevel: 'all' });
    const json = async (f) => JSON.parse((await read(join(f))).toString('utf8'));
    const generation = await json('generation_config.json');
    const encoder = await open('onnx/encoder_model_int8.onnx');
    // Told to give out where it is looking, for the word times. A model that can't be is used as it is, without them.
    let decoder = null;
    const aligned = generation.alignment_heads ?? [];
    if (aligned.length) {
      try {
        const changed = withAttention(await read(join('onnx/decoder_model_merged_int8.onnx')), [...new Set(aligned.map(([layer]) => layer))]);
        decoder = await ort.InferenceSession.create(changed, { graphOptimizationLevel: 'all' });
      } catch { /* the plain model, below */ }
    }
    decoder ??= await open('onnx/decoder_model_merged_int8.onnx');
    return new Whisper(ort, encoder, decoder, generation, await json('vocab.json'), await json('config.json'));
  }

  constructor(ort, encoder, decoder, generation, vocab, config) {
    this.ort = ort;
    this.encoder = encoder;
    this.decoder = decoder;
    this.g = generation;
    this.heads = config.decoder_attention_heads;
    this.headDim = config.d_model / config.decoder_attention_heads;
    this.tokens = [];
    for (const [text, id] of Object.entries(vocab)) this.tokens[id] = text;
    this.bytes = byteTable();
    this.past = decoder.inputNames.filter((n) => n.startsWith('past_key_values'));
    this.suppress = new Set(generation.suppress_tokens);
    this.beginSuppress = new Set(generation.begin_suppress_tokens);
    this.aligned = decoder.outputNames.some((n) => n.startsWith('cross.')) ? generation.alignment_heads : null;
  }

  /** What the heads that follow the sound saw for the token just asked for: a row for each. */
  attention(res) {
    return this.aligned?.map(([layer, head]) => {
      const { dims, data } = res[`cross.${layer}`];
      const [asked, columns] = dims.slice(-2);                // one sound at a time, so the first is the head
      return data.slice((head * asked + asked - 1) * columns, (head * asked + asked) * columns);
    });
  }

  ids(list) {
    return new this.ort.Tensor('int64', BigInt64Array.from(list.map(BigInt)), [1, list.length]);
  }

  /** One step of the decoder. Returns the scores for the next token and the memory for the step after it. */
  async step(tokens, hidden, memory) {
    const feeds = { input_ids: this.ids(tokens), encoder_hidden_states: hidden, use_cache_branch: new this.ort.Tensor('bool', [!!memory], [1]) };
    for (const name of this.past) {
      feeds[name] = memory ? memory[name] : new this.ort.Tensor('float32', new Float32Array(0), [1, this.heads, 0, this.headDim]);
    }
    const res = await this.decoder.run(feeds);
    const next = {};
    for (const name of this.past) {
      const present = name.replace('past_key_values', 'present');
      // The encoder's part is worked out once, on the first step, and doesn't change after that.
      next[name] = memory && name.includes('.encoder.') ? memory[name] : res[present];
    }
    const { dims, data } = res.logits;
    return { scores: data.subarray((dims[1] - 1) * dims[2], dims[1] * dims[2]), memory: next, saw: this.attention(res) };
  }

  /** The language being spoken, as its two-letter code. */
  async detect(hidden) {
    const { scores } = await this.step([this.g.decoder_start_token_id], hidden, null);
    let best = null;
    for (const [token, id] of Object.entries(this.g.lang_to_id)) if (best === null || scores[id] > scores[best[1]]) best = [token, id];
    return best[0].replace(/[<|>]/g, '');
  }

  /**
   * @param {Float32Array} samples  16 kHz sound, up to 30 seconds
   * @param {string} [lang]         the language's two-letter code, if it's known
   * @returns {Promise<{ lang: string, phrases: { from: number, to: number, text: string,
   *   words?: { from: number, to: number, text: string }[] }[] }>}
   */
  async transcribe(samples, lang = '') {
    const { ort, g } = this;
    const features = new ort.Tensor('float32', logMel(samples), [1, N_MELS, FRAMES]);
    const { last_hidden_state: hidden } = await this.encoder.run({ input_features: features });
    const code = g.lang_to_id[`<|${lang}|>`] === undefined ? await this.detect(hidden) : lang;
    const rules = { first: g.no_timestamps_token_id + 1, end: g.eos_token_id, suppress: this.suppress, beginSuppress: this.beginSuppress };
    const written = [];
    const rows = [];                    // for each token of text, what was seen as it was written
    let after = null;                   // and the same for whatever followed the last of them
    let input = [g.decoder_start_token_id, g.lang_to_id[`<|${code}|>`], g.task_to_id.transcribe];
    let memory = null;
    while (written.length < 224) {
      const step = await this.step(input, hidden, memory);
      memory = step.memory;
      const next = choose(step.scores, written, rules);
      if (next < rules.end) {
        rows.push(step.saw);
        after = null;
      } else after ??= step.saw;
      if (next === rules.end) break;
      written.push(next);
      if (looping(written)) break;
      input = [next];
    }
    const found = phrases(written, rules.first, samples.length / SAMPLE_RATE);
    const lines = found.map((p) => ({ from: p.from, to: p.to, text: this.text(p.ids) }));
    if (this.aligned && rows.length) this.addWords(lines, found, [...rows, after ?? rows[rows.length - 1]], samples, code);
    return { lang: code, phrases: lines.filter((p) => p.text) };
  }

  /** Each phrase's words with their times, and the phrase's own times drawn in to them. */
  addWords(lines, found, rows, samples, lang) {
    const bytesOf = (id) => this.bytesFor([id]);
    const tokens = found.flatMap((p) => p.ids);
    // The words are looked for up to the model's own last time mark (and a little on): past it there may be sound it
    // never wrote down, which would draw the last words out into it.
    const upTo = Math.min(samples.length, Math.round((found[found.length - 1].to + 0.5) * SAMPLE_RATE));
    const words = timeWords({ tokens, rows, samples: samples.subarray(0, upTo), lang, bytesOf });
    // A word belongs to the phrase that wrote its first token.
    let token = 0;
    let next = 0;
    found.forEach((phrase, i) => {
      let count = 0;
      for (const id of phrase.ids) count += this.bytesFor([id]).length;
      token += phrase.ids.length;
      const mine = [];
      for (let had = 0; next < words.length && had < count;) {
        had += new TextEncoder().encode(words[next].text).length;
        mine.push(words[next++]);
      }
      if (!mine.length) return;
      lines[i].words = mine;
      lines[i].from = mine[0].from;
      lines[i].to = Math.max(mine[mine.length - 1].to, mine[0].from);
    });
  }

  bytesFor(ids) {
    const bytes = [];
    for (const id of ids) for (const ch of this.tokens[id] ?? '') if (this.bytes.has(ch)) bytes.push(this.bytes.get(ch));
    return bytes;
  }

  text(ids) {
    return new TextDecoder().decode(Uint8Array.from(this.bytesFor(ids))).trim();
  }
}

module.exports = { Whisper, logMel, melFilters, choose, phrases, looping, SAMPLE_RATE, MAX_SECONDS };
