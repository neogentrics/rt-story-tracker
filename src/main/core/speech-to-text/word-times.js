'use strict';
// From RT Audio Studio 1.11.6, src/core/word-times.js. A time for every word, from where in the sound the speech model was looking as it wrote each token. The
// method is the published one (dynamic time warping over the attention of the heads that follow the sound), written
// here. The times are then pulled out of the pauses, which can be heard in the sound itself.

const FRAME_SECONDS = 0.02;       // one column of the attention stands for this much sound
const MEDIAN = 7;                 // columns smoothed together
const STEP = 160;                 // 10 ms of 16 kHz sound, for finding pauses
const PAUSE = 20;                 // this many quiet steps in a row (0.2 s) is a pause
const NO_SPACES = new Set(['zh', 'ja', 'yue', 'th', 'lo', 'my']);      // written without spaces between words

/**
 * The attention as one table, token by column. `rows[token][head]` is what one head saw while the token was written.
 * Each column of each head is levelled across the tokens, smoothed along time, and the heads are averaged.
 */
function table(rows, columns) {
  const tokens = rows.length;
  const heads = rows[0].length;
  const out = Array.from({ length: tokens }, () => new Float64Array(columns));
  const level = Array.from({ length: tokens }, () => new Float64Array(columns));
  const window = new Float64Array(MEDIAN);
  const half = (MEDIAN - 1) / 2;
  for (let h = 0; h < heads; h++) {
    for (let t = 0; t < columns; t++) {
      let mean = 0;
      for (let i = 0; i < tokens; i++) mean += rows[i][h][t];
      mean /= tokens;
      let spread = 0;
      for (let i = 0; i < tokens; i++) spread += (rows[i][h][t] - mean) ** 2;
      spread = Math.sqrt(spread / tokens) || 1;
      for (let i = 0; i < tokens; i++) level[i][t] = (rows[i][h][t] - mean) / spread;
    }
    for (let i = 0; i < tokens; i++) {
      for (let t = 0; t < columns; t++) {
        for (let k = 0; k < MEDIAN; k++) {
          const v = level[i][Math.min(columns - 1, Math.max(0, t + k - half))];
          let at = k;
          while (at > 0 && window[at - 1] > v) { window[at] = window[at - 1]; at--; }
          window[at] = v;
        }
        out[i][t] += window[half] / heads;
      }
    }
  }
  return out;
}

/**
 * The column at which each token begins, on the best path through the table from its first corner to its last: the
 * path only goes on, to the next token, the next column or both, and keeps to where the attention is.
 */
function starts(scores) {
  const tokens = scores.length;
  const columns = scores[0].length;
  const cost = new Float64Array(tokens * columns);
  const came = new Uint8Array(tokens * columns);        // 0 both on, 1 next token, 2 next column
  for (let i = 0; i < tokens; i++) {
    for (let t = 0; t < columns; t++) {
      const at = i * columns + t;
      let best = i || t ? Infinity : 0;
      if (i && t) best = cost[at - columns - 1];
      if (i && cost[at - columns] < best) { best = cost[at - columns]; came[at] = 1; }
      if (t && cost[at - 1] < best) { best = cost[at - 1]; came[at] = 2; }
      cost[at] = best - scores[i][t];
    }
  }
  const out = new Array(tokens).fill(0);
  for (let i = tokens - 1, t = columns - 1; i >= 0 && t >= 0;) {
    out[i] = t;
    const way = came[i * columns + t];
    if (!i && !t) break;
    if (way !== 2 && i) { i--; if (way === 0) t--; } else t--;
  }
  return out;
}

/**
 * The tokens put together into words: { text, first, last } (token places). A word keeps the space written before it,
 * so words joined together read as the model wrote them. `bytesOf(token)` gives the bytes a token stands for.
 */
function words(tokens, bytesOf, lang) {
  const strict = new TextDecoder('utf-8', { fatal: true });
  const out = [];
  let held = [];
  let first = 0;
  const unspaced = NO_SPACES.has(lang);
  tokens.forEach((token, i) => {
    if (!held.length) first = i;
    held.push(...bytesOf(token));
    let piece;
    try {
      piece = strict.decode(Uint8Array.from(held));
    } catch {
      return;                                             // part of a character: the rest comes with the next token
    }
    held = [];
    if (!piece) return;
    const word = out[out.length - 1];
    const joins = word && !/^\s/.test(piece) && (!unspaced || /^[\p{P}\p{S}]+$/u.test(piece));
    if (joins) { word.text += piece; word.last = i; } else out.push({ text: piece, first, last: i });
  });
  return out;
}

/** Which 10 ms steps of the sound are quiet: near its noise, and well under how loud its speech is. */
function quietSteps(samples) {
  const power = new Float64Array(Math.ceil(samples.length / STEP));
  for (let s = 0; s < power.length; s++) {
    const end = Math.min(samples.length, (s + 1) * STEP);
    let sum = 0;
    for (let i = s * STEP; i < end; i++) sum += samples[i] * samples[i];
    power[s] = sum / Math.max(1, end - s * STEP);
  }
  const sorted = Float64Array.from(power).sort();
  const loud = sorted[Math.floor(power.length * 0.95)] ?? 0;
  const noise = sorted[Math.floor(power.length * 0.05)] ?? 0;
  // 10 dB over the noise between the words, but at least 15 dB under the speech; and never lower than 30 dB under it,
  // or than -55 dB.
  const limit = Math.max(Math.min(noise * 10, loud * 10 ** -1.5), loud * 10 ** -3, 10 ** -5.5);
  return Array.from(power, (p) => p < limit);
}

/**
 * A word's time with the pauses taken off it: the quiet at either end, and, where a pause falls inside it, whichever
 * side of the pause holds less of its sound.
 */
function trimmed(from, to, quiet) {
  const rate = 16000 / STEP;
  let a = Math.max(0, Math.round(from * rate));
  let b = Math.min(quiet.length, Math.max(a + 1, Math.round(to * rate)));
  for (let s = a; s < b;) {
    if (!quiet[s]) { s++; continue; }
    let e = s;
    while (e < quiet.length && quiet[e]) e++;
    if (e - s >= PAUSE && s > a && e < b) {
      let before = 0;
      let after = 0;
      for (let i = a; i < s; i++) before += quiet[i] ? 0 : 1;
      for (let i = e; i < b; i++) after += quiet[i] ? 0 : 1;
      if (before >= after) b = s; else a = e;
    }
    s = e;
  }
  let lo = a;
  let hi = b;
  while (lo < hi && quiet[lo]) lo++;
  while (hi > lo && quiet[hi - 1]) hi--;
  // All of it quiet, which is a soft word and not a pause: the time is left as it was.
  return lo < hi ? { from: lo / rate, to: hi / rate } : { from, to };
}

/**
 * The words of one stretch of sound, each with its time in seconds: { from, to, text }.
 * `tokens` are the text tokens in the order written; `rows` is the attention for each, and one row more for where the
 * last of them ends.
 */
function timeWords({ tokens, rows, samples, lang, bytesOf }) {
  if (!tokens.length) return [];
  const columns = Math.max(1, Math.min(rows[0][0].length, Math.ceil(samples.length / 16000 / FRAME_SECONDS)));
  const begins = starts(table(rows, columns));
  const quiet = quietSteps(samples);
  return words(tokens, bytesOf, lang).map((word) => {
    const from = begins[word.first] * FRAME_SECONDS;
    const to = Math.max(from + FRAME_SECONDS, (begins[word.last + 1] ?? columns) * FRAME_SECONDS);
    return { ...trimmed(from, to, quiet), text: word.text };
  });
}

module.exports = { timeWords, table, starts, words, quietSteps, trimmed, FRAME_SECONDS };
