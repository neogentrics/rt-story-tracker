// A block quote that can say what it is. Plain, it's a quote. With `kind` set to 'document' it's an in-story document: a letter,
// a notice, a log or a sign inside a chapter, which RT Press sets as a document and not as a quote. It's the same node, so older
// chapters have nothing to change, and the saved text only has `kind` on a quote that has been given one.
import Blockquote from '@tiptap/extension-blockquote';

export const DOCUMENT_KIND = 'document';

export const DocumentQuote = Blockquote.extend({
  addAttributes() {
    return {
      kind: {
        default: null,
        // Nothing is written to the page unless it's set.
        parseHTML: (element) => element.getAttribute('data-kind') || null,
        renderHTML: (attributes) => (attributes.kind ? { 'data-kind': attributes.kind } : {}),
      },
    };
  },
});
