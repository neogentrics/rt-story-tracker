'use strict';
// A record as a page to read, in Reading mode: its number, each field that has something in it as "label: value", then its notes.
// Made in memory from the record, for reading by eye or by ear. Nothing is written.
const { showValue } = require('./records');
const { plainText } = require('./text');

const words = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) });

// "Label: value", with the label in bold. A value of several lines keeps them.
function line(label, value) {
  const lines = String(value).split(/\r?\n/);
  const content = [words(`${label}: `, [{ type: 'bold' }])];
  lines.forEach((text, at) => {
    if (at) content.push({ type: 'hardBreak' });
    if (text) content.push(words(text));
  });
  return { type: 'paragraph', content };
}

// `fields` are the kind's. `sections` are the notes, each a heading and a saved document. `titleOf` names a record that's linked to,
// and `calendar` is what story dates are on.
function recordDocument({ fields, values, label, sections }, titleOf = () => '', calendar = null) {
  const content = [];
  if (label) content.push(line('Number', label));
  for (const field of fields) {
    const shown = showValue(field, values[field.id], titleOf, calendar);
    if (shown) content.push(line(field.name, shown));
  }
  for (const section of sections) {
    if (!plainText(section.document).trim()) continue;
    content.push({ type: 'heading', attrs: { level: 2 }, content: [words(section.heading)] }, ...section.document.content);
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

module.exports = { recordDocument };
