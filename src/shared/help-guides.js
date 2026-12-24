'use strict';
// The Help Center's guides: plain Markdown files in the help folder, numbered by their file names. Only what the guides use is
// read: a title, headings, paragraphs, bulleted lists, **bold**, *italics* and links. A link to "#do=…" opens a setting or starts
// something; one to "#guide=…" goes to another guide.

const INLINE = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(#(do|guide)=([a-z0-9:-]+)\)/g;

function parseInline(text) {
  const parts = [];
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) parts.push({ text: text.slice(at, match.index) });
    const [whole, bold, italic, label, kind, target] = match;
    if (bold) parts.push({ text: bold, bold: true });
    else if (italic) parts.push({ text: italic, italic: true });
    else parts.push({ text: label, [kind === 'do' ? 'action' : 'guide']: target });
    at = match.index + whole.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

const wordsOf = (parts) => parts.map((part) => part.text).join('');

function parseGuide(fileName, markdown) {
  const name = /^(\d+)-([a-z0-9-]+)\.md$/.exec(fileName);
  if (!name) return null;
  const chunks = markdown.replace(/\r\n/g, '\n').split(/\n{2,}/).map((chunk) => chunk.trim()).filter(Boolean);
  const title = /^# (.+)$/.exec(chunks.shift() ?? '')?.[1];
  if (!title) throw new Error(`The guide ${fileName} has no title.`);
  const blocks = chunks.map((chunk) => {
    if (chunk.startsWith('## ')) return { type: 'heading', parts: parseInline(chunk.slice(3)) };
    if (chunk.startsWith('- ')) return { type: 'list', items: chunk.split(/\n(?=- )/).map((item) => parseInline(item.slice(2).replace(/\n\s*/g, ' '))) };
    return { type: 'text', parts: parseInline(chunk.replace(/\n/g, ' ')) };
  });
  // The same words with no marks, for searching and for the tests that read them.
  const body = blocks.flatMap((block) => (block.type === 'list' ? block.items.map(wordsOf) : [wordsOf(block.parts)]));
  return { id: name[2], number: Number(name[1]), title, blocks, body };
}

module.exports = { parseGuide };
