// The Picture button on the chapter's toolbar: choose PNG or JPEG files, and they go on the page where the cursor is. Each is
// also kept with the chapter's attachments.
import { el } from './dom.js';
import { icon } from './icons.js';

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
        now.chain().focus().insertContent(added.map(({ id: attachment, name }) => ({ type: 'picture', attrs: { attachment, alt: name.replace(/\.[^.]+$/, '') } }))).run();
      } catch (error) {
        failed(error);
      }
    },
  }, icon('picture'));
  return { root: el('div', { class: 'tool-group' }, button) };
}
