'use strict';
// From RT Audio Studio 1.11.6, src/core/onnx-outputs.js. The speech model works out where in the sound it is looking as it writes each token (its attention over the sound),
// and keeps that to itself. Word times are read from it, so the model is told to give it out: its file is changed in
// memory, never on disk. An ONNX file is a protobuf message, of which only the few fields below are touched.

/** The fields of a protobuf message: { no, start, end, body } (body only for the length-prefixed ones). */
function fields(buf) {
  const out = [];
  let p = 0;
  const varint = () => {
    let value = 0;
    let scale = 1;
    let byte;
    do {
      byte = buf[p++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte & 128);
    return value;
  };
  while (p < buf.length) {
    const start = p;
    const key = varint();
    const wire = key % 8;
    let body = null;
    if (wire === 0) varint();
    else if (wire === 1) p += 8;
    else if (wire === 5) p += 4;
    else if (wire === 2) {
      const length = varint();
      body = buf.subarray(p, p + length);
      p += length;
    } else throw new Error('Not an ONNX model');
    out.push({ no: Math.floor(key / 8), start, end: p, body });
  }
  if (p !== buf.length) throw new Error('Not an ONNX model');
  return out;
}

function varintBytes(value) {
  const out = [];
  do {
    const byte = value % 128;
    value = Math.floor(value / 128);
    out.push(value ? byte | 128 : byte);
  } while (value);
  return Buffer.from(out);
}

/** A length-prefixed field. */
const field = (no, body) => Buffer.concat([varintBytes(no * 8 + 2), varintBytes(body.length), body]);
const text = (buf, no) => String(fields(buf).find((f) => f.no === no)?.body ?? '');
/** The message with each field passed through `change`, which gives its replacement or nothing to keep it. */
const rewrite = (buf, change) => Buffer.concat(fields(buf).map((f) => change(f) ?? buf.subarray(f.start, f.end)));
/** What a graph says about one of its outputs: its name, and that it holds 32-bit numbers. */
const output = (name) => Buffer.concat([field(1, Buffer.from(name)), field(2, field(1, Buffer.from([0x08, 0x01])))]);

// ModelProto.graph 7; GraphProto.node 1, .output 12; NodeProto.output 2, .op_type 4, .attribute 5; AttributeProto.g 6.
const GRAPH = 7;
const NODE = 1;
const OUTPUTS = 12;
const NODE_OUTPUT = 2;
const OP_TYPE = 4;
const ATTRIBUTE = 5;
const SUBGRAPH = 6;

const attention = (layer) => `/model/decoder/layers.${layer}/encoder_attn/Softmax_output_0`;

/**
 * The decoder with the attention over the sound of the given layers among its outputs, named `cross.<layer>`. The
 * decoder is one If node with the same layers in both branches. Throws if the model isn't shaped like that.
 */
function withAttention(model, layers) {
  let found = 0;
  const bytes = rewrite(model, (g) => {
    if (g.no !== GRAPH) return null;
    let graph = rewrite(g.body, (n) => {
      if (n.no !== NODE || text(n.body, OP_TYPE) !== 'If') return null;
      const node = rewrite(n.body, (a) => {
        if (a.no !== ATTRIBUTE) return null;
        return field(ATTRIBUTE, rewrite(a.body, (s) => {
          if (s.no !== SUBGRAPH) return null;
          const made = new Set();
          for (const inner of fields(s.body)) if (inner.no === NODE) for (const o of fields(inner.body)) if (o.no === NODE_OUTPUT) made.add(String(o.body));
          if (!layers.every((l) => made.has(attention(l)))) throw new Error('The model has no attention to read');
          found++;
          return field(SUBGRAPH, Buffer.concat([s.body, ...layers.map((l) => field(OUTPUTS, output(attention(l))))]));
        }));
      });
      return field(NODE, Buffer.concat([node, ...layers.map((l) => field(NODE_OUTPUT, Buffer.from(`cross.${l}`)))]));
    });
    graph = Buffer.concat([graph, ...layers.map((l) => field(OUTPUTS, output(`cross.${l}`)))]);
    return field(GRAPH, graph);
  });
  if (found !== 2) throw new Error('The model has no attention to read');
  return bytes;
}

module.exports = { withAttention, fields };
