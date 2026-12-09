// A citation in a chapter (3.15.3). The words are the citation as it reads in the project's style, "(Smith, 2019, p. 4)", and stay
// in the text like any other words, so they count, search and read aloud. The mark only says which research source it is, and
// which page. Exports work the words out again from the mark, so they are always in the style chosen for the export.
//
// Anything added to what a chapter can hold needs a new step in ../main/storage/schema.js: this is why there is a step 13.
import { Mark, getMarkRange, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

export const CitationMark = Mark.create({
  name: 'citation',
  inclusive: false,
  excludes: '',
  addOptions() {
    return { onOpen: null };
  },
  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (node) => node.getAttribute('data-cite'),
        renderHTML: (attributes) => ({ 'data-cite': attributes.id }),
      },
      locator: {
        default: '',
        parseHTML: (node) => node.getAttribute('data-locator') || '',
        renderHTML: (attributes) => (attributes.locator ? { 'data-locator': attributes.locator } : {}),
      },
      narrative: {
        default: false,
        parseHTML: (node) => node.getAttribute('data-narrative') === 'true',
        renderHTML: (attributes) => (attributes.narrative ? { 'data-narrative': 'true' } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-cite]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'cite-mark', title: 'A citation. Ctrl or Cmd and click to open this source' }), 0];
  },
  // Plain clicks only place the cursor, so the words can still be edited.
  addProseMirrorPlugins() {
    const { onOpen } = this.options;
    return [
      new Plugin({
        key: new PluginKey('citationOpen'),
        props: {
          handleClick: (_view, _pos, event) => {
            const target = event.target instanceof Element ? event.target.closest('[data-cite]') : null;
            if (!target || !(event.ctrlKey || event.metaKey) || !onOpen) return false;
            onOpen(target.getAttribute('data-cite'));
            return true;
          },
        },
      }),
    ];
  },
});

// The citation the cursor is in or beside, with where it starts and ends, or null.
export function citationAt(editor) {
  const type = editor.state.schema.marks.citation;
  if (!type) return null;
  const range = getMarkRange(editor.state.selection.$from, type);
  if (!range) return null;
  const mark = editor.state.doc.nodeAt(range.from)?.marks.find((one) => one.type === type);
  return mark ? { from: range.from, to: range.to, attrs: mark.attrs } : null;
}
