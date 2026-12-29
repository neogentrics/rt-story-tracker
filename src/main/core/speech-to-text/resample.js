'use strict';
// From RT Audio Studio 1.11.6, src/core/resample.js. Changing the sample rate, such as 48 kHz to 44.1 kHz: a windowed-sinc filter (Kaiser window),
// fed a piece at a time, so a take of any length goes through. Written here so the app needs no library for it.

const ZEROS = 32;                // zero crossings on each side of the filter's middle
const BETA = 9;                  // the Kaiser window's shape: about 90 dB down outside the pass band
const PASS = 0.95;               // the filter's edge, as a share of half the lower sample rate

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

function bessel0(x) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 40; k++) { term *= (x / (2 * k)) ** 2; sum += term; }
  return sum;
}

class Resampler {
  constructor({ from, to, channels }) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from <= 0 || to <= 0) throw new Error('Sample rates must be whole numbers');
    const g = gcd(from, to);
    this.up = to / g;
    this.down = from / g;
    this.channels = channels;
    this.cutoff = PASS * Math.min(1, to / from);       // as a share of half the input rate
    this.half = Math.ceil(ZEROS / this.cutoff);        // input frames on each side
    this.phases = new Map();
    this.buffer = new Float32Array(this.half * channels);   // silence before the first frame
    this.start = -this.half;                             // the input frame at the start of the buffer
    this.received = 0;
    this.next = 0;                                       // the next output frame
  }

  /** The filter's weights for an output frame that falls `phase / up` of the way between two input frames. */
  weights(phase) {
    let w = this.phases.get(phase);
    if (w) return w;
    const n = this.half * 2;
    w = new Float64Array(n);
    const norm = bessel0(BETA);
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const t = k - this.half + 1 - phase / this.up;
      const x = Math.PI * this.cutoff * t;
      const sinc = x === 0 ? 1 : Math.sin(x) / x;
      const r = t / this.half;
      w[k] = Math.abs(r) >= 1 ? 0 : sinc * (bessel0(BETA * Math.sqrt(1 - r * r)) / norm);
      sum += w[k];
    }
    for (let k = 0; k < n; k++) w[k] /= sum;
    this.phases.set(phase, w);
    return w;
  }

  run(limit) {
    const ch = this.channels;
    const end = this.start + this.buffer.length / ch;
    const out = [];
    for (; this.next < limit; this.next++) {
      const at = Math.floor((this.next * this.down) / this.up);
      if (at + this.half >= end) break;
      const w = this.weights((this.next * this.down) % this.up);
      const base = (at - this.half + 1 - this.start) * ch;
      for (let c = 0; c < ch; c++) {
        let s = 0;
        for (let k = 0, i = base + c; k < w.length; k++, i += ch) s += w[k] * this.buffer[i];
        out.push(s);
      }
    }
    const drop = Math.floor((this.next * this.down) / this.up) - this.half + 1 - this.start;
    if (drop > 0) {
      this.buffer = this.buffer.slice(Math.min(drop * ch, this.buffer.length));
      this.start += drop;
    }
    return Float32Array.from(out);
  }

  append(samples) {
    const joined = new Float32Array(this.buffer.length + samples.length);
    joined.set(this.buffer);
    joined.set(samples, this.buffer.length);
    this.buffer = joined;
  }

  /** How many frames come out for `frames` frames in. */
  length(frames) { return Math.round((frames * this.up) / this.down); }

  process(samples) {
    this.append(samples);
    this.received += samples.length / this.channels;
    return this.run(this.length(this.received));
  }

  flush() {
    this.append(new Float32Array((this.half + this.down + 1) * this.channels));
    return this.run(this.length(this.received));
  }
}

module.exports = { Resampler };
