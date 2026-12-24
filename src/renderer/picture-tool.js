// The Picture button on the chapter's toolbar: choose PNG or JPEG files, or one already attached to the chapter, and it goes on
// the page where the cursor is. A new file is also kept with the chapter's attachments.
import { TextSelection } from '@tiptap/pm/state';
import { el } from './dom.js';
import { icon } from './icons.js';
import { openMenu } from './popup-menu.js';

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
  // Asks for the pictures, then puts them in, unless the chapter has changed in the meantime.
  const insert = async (choose) => {
    const now = editor();
    const id = chapterId();
    if (!now?.isEditable || !id) return;
    try {
      const added = await choose(id);
      if (!added.length || editor() !== now || chapterId() !== id) return;
      const pictures = added.map(({ id: attachment, name }) => ({ type: 'picture', attrs: { attachment, alt: name.replace(/\.[^.]+$/, '') } }));
      now.view.focus();
      now.chain().focus().insertContent(pictures).command(moveOn).run();
    } catch (error) {
      failed(error);
    }
  };
  const fromFiles = () => insert((id) => window.storyTracker.addPictures(id));

  const button = el('button', {
    class: 'tool picture-tool',
    type: 'button',
    title: 'Insert picture',
    'aria-label': 'Insert picture',
    onmousedown: (event) => event.preventDefault(),
    onclick: async () => {
      if (!editor()?.isEditable || !chapterId()) return;
      let attached = [];
      try {
        attached = (await window.storyTracker.listAttachments(chapterId())).filter((file) => ['image/png', 'image/jpeg'].includes(file.type));
      } catch (error) {
        failed(error);
      }
      // With nothing attached yet there is only one thing to do.
      if (!attached.length) {
        fromFiles();
        return;
      }
      const box = button.getBoundingClientRect();
      openMenu({
        label: 'Insert picture',
        returnTo: button,
        at: { x: box.left, y: box.bottom + 2 },
        items: [
          { label: 'Choose files…', run: fromFiles },
          'separator',
          ...attached.slice(0, 20).map((file) => ({ label: file.name, run: () => insert(async () => [file]) })),
        ],
      });
    },
  }, icon('picture'));
  return { root: el('div', { class: 'tool-group' }, button) };
}
