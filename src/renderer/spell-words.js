// The project's dictionary words aren't spelling mistakes. They're never copied to the computer's spelling list, which every
// project shares and which sits outside the lock: instead the page tells the spell checker to skip them. Nothing in the writing
// changes. One-line boxes, such as a record's name, are still checked.
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { dictionaryPattern } from '../shared/spell-words.js';

const key = new PluginKey('projectWords');
const views = new Set();
let pattern = null;

function marks(doc) {
  if (!pattern) return DecorationSet.empty;
  const found = [];
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    // A word can be part bold, so a block is read as one run of text. Anything that isn't text counts as a space.
    const text = node.textBetween(0, node.content.size, undefined, ' ');
    for (const match of text.matchAll(pattern)) {
      found.push(Decoration.inline(position + 1 + match.index, position + 1 + match.index + match[0].length, { spellcheck: 'false', class: 'own-word' }));
    }
    return false;
  });
  return DecorationSet.create(doc, found);
}

export const ProjectWords = Extension.create({
  name: 'projectWords',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: {
          init: (_config, state) => marks(state.doc),
          apply: (transaction, set) => (transaction.docChanged || transaction.getMeta(key) ? marks(transaction.doc) : set),
        },
        props: {
          decorations(state) {
            return key.getState(state);
          },
        },
        view(view) {
          views.add(view);
          return { destroy: () => views.delete(view) };
        },
      }),
    ];
  },
});

export function setProjectWords(words) {
  const next = dictionaryPattern(words);
  if (String(next) === String(pattern)) return;
  pattern = next;
  for (const view of views) view.dispatch(view.state.tr.setMeta(key, true).setMeta('addToHistory', false));
}

export async function refreshProjectWords(api) {
  setProjectWords(await api.projectWords());
}
