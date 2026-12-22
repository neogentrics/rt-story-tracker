// Reading order: the open project's books in the order they were published, beside the order their stories happen in. It is worked
// out each time it opens from the catalog's editions and the timeline's dates, so there is nothing here to keep up to date.
import { el, fill } from './dom.js';

function column(id, heading, note, entries, detail) {
  const dated = entries.filter((entry) => detail(entry));
  const rest = entries.filter((entry) => !detail(entry));
  return el(
    'section',
    { id, class: 'reading-order-column' },
    el('h3', {}, heading),
    el('p', { class: 'quiet-note' }, note),
    dated.length
      ? el(
        'ol',
        { class: 'reading-order-list' },
        dated.map((entry) => el('li', { 'data-book': entry.id }, el('span', { class: 'catalog-title' }, entry.title), el('small', {}, detail(entry)))),
      )
      : el('p', { class: 'quiet-note reading-order-none' }, 'Nothing has a date yet.'),
    rest.length
      ? el(
        'div',
        { class: 'reading-order-rest' },
        el('h4', {}, 'No date yet'),
        el('ul', {}, rest.map((entry) => el('li', { 'data-book': entry.id }, entry.title))),
      )
      : null,
  );
}

export async function openReadingOrder({ api, onError }) {
  if (document.getElementById('reading-order')) return;
  const data = await api.readingOrder();
  if (document.getElementById('reading-order')) return;
  const dialog = el('dialog', { id: 'reading-order', class: 'dialog wide catalog-window reading-order-window', 'aria-labelledby': 'reading-order-heading' });
  dialog.addEventListener('close', () => dialog.remove());
  const summary = !data.books
    ? 'This project has no books yet.'
    : data.differs
      ? 'The two orders are different. Read the books in the order you want the story told.'
      : 'Both orders are the same for the books that have a date on both sides.';
  try {
    fill(
      dialog,
      el('h2', { id: 'reading-order-heading' }, 'Reading order'),
      el('p', { id: 'reading-order-summary', class: 'quiet-note' }, summary),
      data.books
        ? el(
          'div',
          { class: 'reading-order-columns' },
          column(
            'reading-order-publication',
            'In publication order',
            'By the first day each book came out, from its editions in the Book catalog.',
            data.publication,
            (entry) => (entry.published ? `${entry.published}${entry.storyPlace ? `, #${entry.storyPlace} in story order` : ''}` : ''),
          ),
          column(
            'reading-order-story',
            'In story order',
            data.hasCalendar
              ? 'By the earliest dated event on the Timeline that names the book.'
              : 'Add dates on the Timeline and name a book in an event to see this order.',
            data.story,
            (entry) => (entry.storyDate ? `${entry.storyDate}${entry.publicationPlace ? `, #${entry.publicationPlace} in publication order` : ''}` : ''),
          ),
        )
        : null,
      el('div', { class: 'dialog-actions' }, el('button', { id: 'reading-order-close', type: 'button', onclick: () => dialog.close() }, 'Close')),
    );
    document.body.append(dialog);
    dialog.showModal();
  } catch (error) {
    dialog.remove();
    onError(error.message);
  }
}
