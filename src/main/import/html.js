'use strict';
// HTML into the app's own document. Word, Markdown and EPUB all come through here, so only what the editor understands
// gets through: nothing from a file is ever shown as HTML.
const { parse, parseFragment } = require('parse5');

const MARK_TAGS = { b: 'bold', strong: 'bold', i: 'italic', em: 'italic', cite: 'italic', u: 'underline', ins: 'underline', s: 'strike', strike: 'strike', del: 'strike', sup: 'superscript', sub: 'subscript' };
// Words are raised or lowered, never both. Where one is inside the other, the inner one counts.
const SCRIPTS = new Set(['superscript', 'subscript']);
const SKIPPED = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'noscript', 'template', 'svg', 'math', 'object', 'iframe', 'button', 'form']);
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'main', 'aside', 'header', 'footer', 'nav', 'body', 'html', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'hr', 'pre', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'center']);

// A Word file's letter colours and highlighting arrive as characters no manuscript uses, around the words they're on: an opening one,
// one saying which colours (a place in `context.inks`), and after the words a closing one.
const INK_OPEN = '\uE0D0';
const INK_CLOSE = '\uE0D1';
const INK_FIRST = 0xe200;
const INK_MARKS = /(\uE0D0[\uE200-\uF8FF]|\uE0D1)/;

const sealed = new WeakSet();
const attr = (node, name) => node.attrs?.find((item) => item.name === name)?.value ?? '';
const isText = (node) => node.nodeName === '#text';

function alignOf(node) {
  const style = attr(node, 'style');
  const found = /text-align\s*:\s*(left|right|center|justify)/i.exec(style)?.[1]?.toLowerCase()
    ?? (/\balign-(left|center|right|justify)\b/.exec(attr(node, 'class'))?.[1])
    ?? attr(node, 'align').toLowerCase();
  if (node.nodeName === 'center') return 'center';
  return ['center', 'right', 'justify'].includes(found) ? found : null;
}

function styleMarks(node) {
  const style = attr(node, 'style');
  const marks = [];
  if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) marks.push('bold');
  if (/font-style\s*:\s*italic/i.test(style)) marks.push('italic');
  if (/text-decoration[^;]*underline/i.test(style)) marks.push('underline');
  if (/text-decoration[^;]*line-through/i.test(style)) marks.push('strike');
  const place = /vertical-align\s*:\s*(super|sub)\b/i.exec(style)?.[1]?.toLowerCase();
  if (place) marks.push(place === 'super' ? 'superscript' : 'subscript');
  return marks;
}

function addText(out, text, marks, ink = []) {
  if (!text) return;
  const script = marks.findLast((mark) => SCRIPTS.has(mark));
  const names = [...new Set(marks)].filter((mark) => !SCRIPTS.has(mark) || mark === script).sort();
  const all = [...names.map((type) => ({ type })), ...ink];
  const last = out.at(-1);
  if (last?.type === 'text' && !sealed.has(last) && JSON.stringify(last.marks ?? []) === JSON.stringify(all)) {
    last.text += text;
    return;
  }
  out.push({ type: 'text', text, ...(all.length ? { marks: all } : {}) });
}

function addColoured(out, text, marks, context) {
  for (const piece of text.split(INK_MARKS)) {
    if (piece[0] === INK_OPEN) context.ink = context.inks[piece.charCodeAt(1) - INK_FIRST] ?? [];
    else if (piece === INK_CLOSE) context.ink = [];
    else {
      // Two spaces that meet where the colour changes are one, as they are anywhere else.
      const doubled = piece.startsWith(' ') && out.at(-1)?.text?.endsWith(' ');
      addText(out, doubled ? piece.slice(1) : piece, marks, context.ink);
    }
  }
}

function commentReference(node) {
  const link = node.nodeName === 'a' ? node : node.childNodes?.find((child) => child.nodeName === 'a');
  return /^#comment-(\d+)$/.exec(link ? attr(link, 'href') : '')?.[1] ?? null;
}

function inline(node, marks, out, context) {
  if (isText(node)) {
    const text = node.value.replace(/\s+/g, ' ');
    if (context.inks) addColoured(out, text, marks, context);
    else addText(out, text, marks);
    return;
  }
  const name = node.nodeName;
  if (SKIPPED.has(name) || name.startsWith('#comment')) return;
  if (name === 'br') {
    out.push({ type: 'hardBreak' });
    return;
  }
  if (name === 'img' || name === 'image') {
    // One of this app's own, coming back from a trip, keeps its place. Others are counted as left out.
    const own = context.page && /^rtst-picture:([0-9a-f-]{36})$/i.exec(node.attrs?.find((attribute) => attribute.name === 'src')?.value ?? '');
    if (own) {
      out.push({ type: 'picture', attrs: { attachment: own[1], alt: node.attrs.find((attribute) => attribute.name === 'alt')?.value ?? '' } });
      return;
    }
    context.pictures += 1;
    return;
  }
  const reference = name === 'sup' || name === 'a' ? commentReference(node) : null;
  if (reference) {
    const last = out.findLast((item) => item.type === 'text');
    if (last) {
      sealed.add(last);
      (context.commentMarks[reference] ??= []).push(last);
    }
    return;
  }
  const added = [...styleMarks(node), ...(MARK_TAGS[name] ? [MARK_TAGS[name]] : [])];
  for (const child of node.childNodes ?? []) inline(child, [...marks, ...added], out, context);
}

function tidy(content) {
  const out = content.filter((node) => node.type !== 'text' || node.text);
  while (out[0]?.type === 'hardBreak') out.shift();
  while (out.at(-1)?.type === 'hardBreak') out.pop();
  if (out[0]?.type === 'text') out[0].text = out[0].text.replace(/^\s+/, '');
  if (out.at(-1)?.type === 'text') out.at(-1).text = out.at(-1).text.replace(/\s+$/, '');
  return out.filter((node) => node.type !== 'text' || node.text);
}

function paragraph(content, align) {
  const clean = tidy(content);
  if (clean.length === 0) return null;
  return { type: 'paragraph', ...(align ? { attrs: { textAlign: align } } : {}), content: clean };
}

// A picture stands on a line of its own here, so the words around one in a paragraph are paragraphs before and after it.
function paragraphsAround(content, align) {
  const out = [];
  let run = [];
  const flush = () => {
    const block = paragraph(run, align);
    if (block) out.push(block);
    run = [];
  };
  for (const node of content) {
    if (node.type !== 'picture') {
      run.push(node);
      continue;
    }
    flush();
    out.push(node);
  }
  flush();
  return out;
}

// A list line or a quote holds paragraphs here, so a heading in one comes in as a paragraph. Its words are kept.
const asParagraph = (block) => (block.type === 'heading'
  ? { type: 'paragraph', ...(block.attrs.textAlign ? { attrs: { textAlign: block.attrs.textAlign } } : {}), content: block.content }
  : block);

function listOf(node, context) {
  const items = (node.childNodes ?? [])
    .filter((child) => child.nodeName === 'li')
    .map((child) => {
      const content = blocksOf(child, context).map(asParagraph);
      // A list line starts with words, even when a picture is all it holds.
      if (content[0]?.type === 'picture') content.unshift({ type: 'paragraph' });
      return { type: 'listItem', content: content.length ? content : [{ type: 'paragraph' }] };
    });
  if (items.length === 0) return [];
  return [{ type: node.nodeName === 'ol' ? 'orderedList' : 'bulletList', ...(node.nodeName === 'ol' ? { attrs: { start: 1 } } : {}), content: items }];
}

// Words in a cell, however they were marked up, as paragraphs.
const paragraphsOf = (blocks) => blocks.flatMap((block) => (block.type === 'paragraph' || block.type === 'heading' ? [asParagraph(block)] : paragraphsOf(block.content ?? [])));

function tableOf(node, context) {
  const rows = [];
  const walk = (parent) => {
    for (const child of parent.childNodes ?? []) {
      if (child.nodeName === 'tr') rows.push(child);
      else if (child.nodeName !== 'table') walk(child);
    }
  };
  walk(node);
  const cells = rows.map((row) => (row.childNodes ?? [])
    .filter((child) => child.nodeName === 'td' || child.nodeName === 'th')
    .map((child) => {
      const content = paragraphsOf(blocksOf(child, context));
      return { type: child.nodeName === 'th' ? 'tableHeader' : 'tableCell', content: content.length ? content : [{ type: 'paragraph' }] };
    }))
    .filter((row) => row.length);
  // The heading row Markdown needs, for a table with none, is empty and goes.
  if (cells.length > 1 && cells[0].every((cell) => cell.type === 'tableHeader' && cell.content.every((block) => !block.content?.length))) cells.shift();
  if (!cells.length) return [];
  const width = Math.max(...cells.map((row) => row.length));
  const blank = () => ({ type: 'tableCell', content: [{ type: 'paragraph' }] });
  return [{ type: 'table', content: cells.map((row) => ({ type: 'tableRow', content: [...row, ...Array.from({ length: width - row.length }, blank)] })) }];
}

function blocksOf(parent, context) {
  const out = [];
  let run = [];
  const flush = (align) => {
    out.push(...paragraphsAround(run, align));
    run = [];
  };
  const parentAlign = alignOf(parent);

  for (const node of parent.childNodes ?? []) {
    const name = node.nodeName;
    if (SKIPPED.has(name)) continue;
    if (isText(node) || !BLOCKS.has(name)) {
      inline(node, [], run, context);
      continue;
    }
    flush(parentAlign);
    if (name === 'table' && context.page) {
      out.push(...tableOf(node, context));
    } else if (name === 'hr') {
      out.push({ type: 'horizontalRule' });
    } else if (/^h[1-6]$/.test(name)) {
      const content = [];
      for (const child of node.childNodes ?? []) inline(child, [], content, context);
      const clean = tidy(content);
      if (clean.length) {
        out.push({
          type: 'heading',
          attrs: { level: Number(name[1]), ...(alignOf(node) ? { textAlign: alignOf(node) } : {}) },
          ...(attr(node, 'class').includes('book-title') ? { bookTitle: true } : {}),
          content: clean,
        });
      }
    } else if (name === 'ul' || name === 'ol') {
      out.push(...listOf(node, context));
    } else if (name === 'blockquote') {
      const content = blocksOf(node, context).map(asParagraph);
      if (content.length) out.push({ type: 'blockquote', content });
    } else if (name === 'p') {
      const content = [];
      for (const child of node.childNodes ?? []) inline(child, [], content, context);
      out.push(...paragraphsAround(content, alignOf(node)));
    } else if (name === 'pre') {
      const text = textOf(node);
      for (const line of text.split('\n')) {
        const block = paragraph([{ type: 'text', text: line }]);
        if (block) out.push(block);
      }
    } else {
      out.push(...blocksOf(node, context));
    }
  }
  flush(parentAlign);
  return out;
}

function textOf(node) {
  if (isText(node)) return node.value;
  return (node.childNodes ?? []).map(textOf).join('');
}

function find(node, name) {
  if (node.nodeName === name) return node;
  for (const child of node.childNodes ?? []) {
    const found = find(child, name);
    if (found) return found;
  }
  return null;
}

function newContext() {
  return { pictures: 0, commentMarks: {} };
}

function htmlToBlocks(html, context = newContext()) {
  const document = /<html[\s>]|<body[\s>]/i.test(html) ? parse(html) : parseFragment(html);
  const body = find(document, 'body') ?? document;
  return { blocks: blocksOf(body, context), context, title: textOf(find(document, 'title') ?? { nodeName: '#text', value: '' }).trim() };
}

module.exports = { INK_CLOSE, INK_FIRST, INK_MARKS, INK_OPEN, asParagraph, find, htmlToBlocks, newContext, textOf };
