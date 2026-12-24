// Edit, Bookmarks: every marked place in the book, in reading order. Choosing one goes there.
import { el } from './dom.js';

export async function openBookmarks({ api, onGo }) {
  if (document.getElementById('bookmarks-dialog')) return;
  const found = await api.bookmarks();
  const dialog = el('dialog', { id: 'bookmarks-dialog', class: 'dialog', 'aria-labelledby': 'bookmarks-heading' });
  const go = (mark) => {
    dialog.close();
    onGo(mark);
  };
  dialog.addEventListener('close', () => dialog.remove());
  dialog.append(
    el('h2', { id: 'bookmarks-heading' }, 'Bookmarks'),
    found.length
      ? el('ul', { class: 'sources-list', 'aria-label': 'Bookmarks' }, found.map((mark) => el(
        'li',
        {},
        el('button', { type: 'button', class: 'comment-quote', onclick: () => go(mark) }, mark.name || mark.near || 'The words this was on are gone'),
        el('small', {}, mark.name && mark.near ? `${mark.chapter} · ${mark.near}` : mark.chapter),
      )))
      : el('p', {}, 'No bookmarks yet. Put the cursor on a place and choose Edit, Add Bookmark.'),
    el('form', { method: 'dialog', class: 'dialog-actions' }, el('button', { id: 'bookmarks-close' }, 'Close')),
  );
  document.body.append(dialog);
  dialog.showModal();
}
