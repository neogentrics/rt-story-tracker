// The Picture button on the chapter's toolbar: choose PNG or JPEG files, and they go on the page where the cursor is. Each is
// also kept with the chapter's attachments.
import { TextSelection } from '@tiptap/pm/state';
import { el } from './dom.js';
import { icon } from './icons.js';

// Puts the cursor on the line after a picture that was just inserted, making one if there is none. Left selected, the picture
// would be replaced by the next thing typed or inserted.
function moveOn({ tr, state }) {
  if (!tr.selection.node) return true;
  const after = tr.selection.to;
  if (!tr.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, state.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  return true;
}

export function pictureTool({ editor, chapterId, failed }) {
  const button = el('button', {
    class: 'tool picture-tool',
    type: 'button',
    title: 'Insert picture',
    'aria-label': 'Insert picture',
    onmousedown: (event) => event.preventDefault(),
    onclick: async () => {
      const now = editor();
      const id = chapterId();
      if (!now?.isEditable || !id) return;
      try {
        const added = await window.storyTracker.addPictures(id);
        // The chapter may have changed while the files were being chosen.
        if (!added.length || editor() !== now || chapterId() !== id) return;
        now.chain().focus().insertContent(added.map(({ id: attachment, name }) => ({ type: 'picture', attrs: { attachment, alt: name.replace(/\.[^.]+$/, '') } }))).command(moveOn).run();
      } catch (error) {
        failed(error);
      }
    },
  }, icon('picture'));
  return { root: el('div', { class: 'tool-group' }, button) };
}
