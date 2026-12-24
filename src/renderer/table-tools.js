// The Table button on the chapter's toolbar: a new table where the cursor is, or, inside one, what can be done with it. Tab moves
// from cell to cell, and Tab in the last one adds a row.
import { el } from './dom.js';
import { icon } from './icons.js';
import { openMenu } from './popup-menu.js';

export function tableTools(editor) {
  // The page takes the keyboard at once: the editor's own focus() waits for the next frame, and letters typed first are lost.
  const act = (command, options) => {
    editor().view.focus();
    editor().chain().focus()[command](options).run();
  };
  const item = (label, command, options) => ({ label, run: () => act(command, options) });
  const button = el('button', {
    class: 'tool table-tool',
    type: 'button',
    title: 'Table',
    'aria-label': 'Table',
    'aria-haspopup': 'menu',
    'aria-pressed': 'false',
    onmousedown: (event) => event.preventDefault(),
    onclick: () => {
      const now = editor();
      if (!now?.isEditable) return;
      const box = button.getBoundingClientRect();
      openMenu({
        label: 'Table',
        returnTo: button,
        at: { x: box.left, y: box.bottom + 2 },
        items: now.isActive('table')
          ? [
            item('Add a row above', 'addRowBefore'),
            item('Add a row below', 'addRowAfter'),
            item('Add a column before', 'addColumnBefore'),
            item('Add a column after', 'addColumnAfter'),
            'separator',
            item('Heading row on or off', 'toggleHeaderRow'),
            'separator',
            item('Delete this row', 'deleteRow'),
            item('Delete this column', 'deleteColumn'),
            item('Delete the table', 'deleteTable'),
          ]
          : [2, 3, 4, 5].map((cols) => item(`Insert a table with ${cols} columns`, 'insertTable', { rows: 3, cols, withHeaderRow: true })),
      });
    },
  }, icon('table'));
  return {
    root: el('div', { class: 'tool-group' }, button),
    update: () => button.setAttribute('aria-pressed', String(Boolean(editor()?.isActive('table')))),
  };
}
