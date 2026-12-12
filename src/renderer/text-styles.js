// The styles a paragraph can have, as the Styles menu on the formatting bar offers them. As in Word, a paragraph has one at a time:
// a heading isn't also a quote or a line in a list. An in-story document (a letter, a notice, a log or a sign) is a quote with a
// kind: the same block, so the exports treat it as a quote, and RT Press sets it as a document.
import { DOCUMENT_KIND } from './document-quote.js';

export const HEADING_LEVELS = [1, 2, 3, 4, 5, 6];

export const TEXT_STYLES = [
  { id: 'normal', name: 'Normal text' },
  ...HEADING_LEVELS.map((level) => ({ id: `heading-${level}`, name: `Heading ${level}`, level })),
  { id: 'quote', name: 'Block quote' },
  { id: 'document', name: 'In-story document' },
];

// The paragraphs and headings the selection touches, with where each one starts.
function textblocks(doc, { from, to }) {
  const found = [];
  doc.nodesBetween(from, to, (node, position) => {
    if (!node.isTextblock) return true;
    found.push({ node, position });
    return false;
  });
  return found;
}

function styleOf(doc, { node, position }) {
  if (node.type.name === 'heading') return `heading-${node.attrs.level}`;
  const at = doc.resolve(position);
  for (let depth = at.depth; depth > 0; depth -= 1) {
    if (at.node(depth).type.name === 'blockquote') return at.node(depth).attrs.kind === DOCUMENT_KIND ? 'document' : 'quote';
  }
  return 'normal';
}

// The style of what's selected, or null when it has more than one.
export function styleAt({ doc, selection }) {
  const styles = new Set(textblocks(doc, selection).map((block) => styleOf(doc, block)));
  return styles.size === 1 ? [...styles][0] : null;
}

// Joins the quote the selection is in to a quote of the same kind right before or after it, so quoting line by line makes one
// quote. A quote and a document next to each other stay two.
function joinQuotes({ tr }) {
  const { $from } = tr.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type.name !== 'blockquote') depth -= 1;
  if (depth === 0) return true;
  const start = $from.before(depth);
  const end = $from.after(depth);
  const { kind } = $from.node(depth).attrs;
  // The one after first, so the place of the one before doesn't move.
  for (const [at, beside] of [[end, tr.doc.resolve(end).nodeAfter], [start, tr.doc.resolve(start).nodeBefore]]) {
    if (beside?.type.name === 'blockquote' && beside.attrs.kind === kind) tr.join(at);
  }
  return true;
}

// Gives every selected paragraph one style, in a single step for Undo. Each one keeps its alignment.
export function applyStyle(editor, id) {
  const style = TEXT_STYLES.find((item) => item.id === id);
  if (!style) return false;
  // Nothing to change. Not for Normal text, which also takes a line out of a list.
  if (id !== 'normal' && styleAt(editor.state) === id) return editor.chain().focus().run();
  const aligned = textblocks(editor.state.doc, editor.state.selection).map(({ node }) => node.attrs.textAlign);
  const chain = editor
    .chain()
    .focus()
    // Out of any list or quote first.
    .clearNodes()
    .command(({ tr, state }) => {
      const type = state.schema.nodes[style.level ? 'heading' : 'paragraph'];
      textblocks(tr.doc, tr.selection).forEach(({ position }, at) => {
        const attrs = { ...(style.level ? { level: style.level } : {}), ...(aligned[at] ? { textAlign: aligned[at] } : {}) };
        tr.setNodeMarkup(position, type, attrs);
      });
      return true;
    });
  if (style.id === 'quote') chain.wrapIn('blockquote').command(joinQuotes);
  if (style.id === 'document') chain.wrapIn('blockquote', { kind: DOCUMENT_KIND }).command(joinQuotes);
  return chain.run();
}
