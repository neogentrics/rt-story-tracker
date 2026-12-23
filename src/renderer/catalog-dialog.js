// The Book catalog: every book in the library with where it stands, grouped by series. One window with two faces, the list and
// the form for one book.
import { FORMATS, NO_STATUS, STATUSES, groupBooks, statusLabel } from '../shared/catalog.js';
import { el, fill, words } from './dom.js';
import { icon } from './icons.js';
import { forms } from './forms.js';

const ALL = 'all';

function day(value) {
  const [year, month, date] = value.split('-').map(Number);
  return new Date(year, month - 1, date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function editionLine(edition) {
  const what = [edition.format, edition.name, edition.date ? day(edition.date) : ''].filter(Boolean).join(', ');
  return el(
    'li',
    {},
    el('span', {}, what || 'Edition'),
    // Only a secure web address is a link. Anything else that was typed is shown as it was typed.
    edition.links.map((link) => (/^https:\/\//i.test(link)
      ? el('a', { href: link, target: '_blank', rel: 'noreferrer', title: link }, hostOf(link))
      : el('span', { class: 'catalog-plain-link' }, link))),
  );
}

function hostOf(link) {
  try {
    return new URL(link).hostname.replace(/^www\./, '');
  } catch {
    return link;
  }
}

function sentLine(entry) {
  return `Sent to ${entry.to} on ${entry.day}`;
}

function bookRow(book, edit, send = null) {
  return el(
    'li',
    { class: 'catalog-book', 'data-book': book.id },
    el(
      'div',
      { class: 'catalog-line' },
      book.seriesNumber ? el('span', { class: 'catalog-number' }, book.seriesNumber) : null,
      el('span', { class: 'catalog-title' }, book.title),
      el('span', { class: `catalog-status${book.status ? '' : ' none'}` }, statusLabel(book.status)),
      el('button', { type: 'button', class: 'catalog-edit', 'aria-label': `Edit ${book.title}`, onclick: () => edit(book) }, 'Edit'),
      send && book.status === 'finished' ? el('button', { type: 'button', class: 'catalog-send', 'aria-label': `Send ${book.title} to RT Press`, onclick: () => send(book) }, 'Send to RT Press') : null,
    ),
    el('small', {}, [book.project !== book.title ? book.project : null, words(book.words)].filter(Boolean).join(' · ')),
    book.editions.length ? el('ul', { class: 'catalog-editions' }, book.editions.map(editionLine)) : null,
    book.sent?.length ? el('p', { class: 'catalog-sent quiet-note' }, sentLine(book.sent.at(-1))) : null,
  );
}

function field(label, control) {
  return el('label', { class: 'field' }, el('span', {}, label), control);
}

function editionFields(edition, onRemove) {
  const format = el('input', { type: 'text', class: 'edition-format', list: 'catalog-formats', placeholder: 'For example Paperback', 'aria-label': 'Format' });
  const name = el('input', { type: 'text', class: 'edition-name', placeholder: 'For example First edition', 'aria-label': 'Edition' });
  const date = el('input', { type: 'date', class: 'edition-date', 'aria-label': 'Date published' });
  const links = el('textarea', { class: 'edition-links', rows: '2', placeholder: 'One on each line, starting https://', 'aria-label': 'Store links' });
  format.value = edition.format ?? '';
  name.value = edition.name ?? '';
  date.value = edition.date ?? '';
  links.value = (edition.links ?? []).join('\n');
  const box = el(
    'fieldset',
    { class: 'catalog-edition' },
    el('legend', {}, 'Edition'),
    field('Format', format),
    field('Edition', name),
    field('Date published', date),
    field('Store links', links),
    el('button', { type: 'button', class: 'quiet edition-remove', onclick: () => { box.remove(); onRemove(); } }, 'Remove this edition'),
  );
  box.read = () => ({ format: format.value, name: name.value, date: date.value, links: links.value.split('\n') });
  return box;
}

// `canSend` says whether a book can be sent from here (it is in the project that's open), and `onSend` sends it.
export async function openCatalog({ api, onError, canSend = () => false, onSend = null }) {
  if (document.getElementById('catalog')) return;
  let projects = await api.listCatalog();
  if (document.getElementById('catalog')) return;
  let filter = ALL;

  const dialog = el('dialog', { id: 'catalog', class: 'dialog wide catalog-window', 'aria-labelledby': 'catalog-heading' });
  dialog.addEventListener('close', () => dialog.remove());

  const showList = (focusBook = null) => {
    const groups = groupBooks(projects, filter === ALL ? null : filter);
    const choose = el(
      'select',
      { id: 'catalog-filter', 'data-no-guard': true, onchange: () => { filter = choose.value; showList(); dialog.querySelector('#catalog-filter').focus(); } },
      el('option', { value: ALL }, 'All books'),
      STATUSES.map((status) => el('option', { value: status.id }, status.label)),
      el('option', { value: '' }, NO_STATUS),
    );
    choose.value = filter;
    const closed = projects.filter((project) => project.state !== 'ready');
    const any = projects.some((project) => project.books.length);
    fill(
      dialog,
      el('h2', { id: 'catalog-heading' }, 'Book catalog'),
      any ? field('Show', choose) : null,
      groups.map((group) => el(
        'section',
        { class: 'catalog-group' },
        el('h3', {}, group.name || 'Not in a series'),
        el('ul', { class: 'catalog-books' }, group.books.map((book) => bookRow(book, showBook, onSend && canSend(book) ? (one) => { dialog.close(); onSend(one); } : null))),
      )),
      groups.length ? null : el('p', { id: 'catalog-empty', class: 'quiet-note' }, any ? 'No books with that status.' : 'Books appear here once you’ve started a project.'),
      closed.length
        ? el(
          'section',
          { id: 'catalog-closed', class: 'catalog-group' },
          el('h3', {}, 'Not shown'),
          el('ul', {}, closed.map((project) => el('li', {}, project.state === 'locked'
            ? `${project.title}: this project has a password. Open it, and its books are listed here.`
            : `${project.title || 'A project'}: this project didn’t open.`))),
        )
        : null,
      el('div', { class: 'dialog-actions' }, el('button', { 'data-dismiss': true, id: 'catalog-close', type: 'button', onclick: () => dialog.close() }, 'Close')),
    );
    if (focusBook) [...dialog.querySelectorAll('.catalog-book')].find((row) => row.dataset.book === focusBook)?.querySelector('.catalog-edit').focus();
  };

  const showBook = (book) => {
    const status = el('select', { id: 'catalog-status' }, el('option', { value: '' }, NO_STATUS), STATUSES.map((one) => el('option', { value: one.id }, one.label)));
    status.value = book.status;
    const series = el('input', { id: 'catalog-series', type: 'text', placeholder: book.shelf ?? '' });
    series.value = book.seriesName;
    const number = el('input', { id: 'catalog-series-number', type: 'text' });
    number.value = book.seriesNumber;
    const editions = el('div', { id: 'catalog-edition-list' });
    const add = el('button', { id: 'catalog-add-edition', type: 'button', onclick: () => {
      const box = editionFields({}, () => add.focus());
      editions.append(box);
      box.querySelector('input').focus();
    } }, icon('plus'), 'Add an edition');
    editions.append(...book.editions.map((edition) => editionFields(edition, () => add.focus())));
    const problem = el('p', { class: 'dialog-error', role: 'alert', hidden: true });
    const form = el(
      'form',
      {
        id: 'catalog-form',
        class: 'details-form',
        onsubmit: async (event) => {
          event.preventDefault();
          problem.hidden = true;
          try {
            await api.saveCatalog({
              projectId: book.projectId,
              bookId: book.id,
              status: status.value,
              seriesName: series.value,
              seriesNumber: number.value,
              editions: [...editions.children].map((box) => box.read()),
            });
            projects = await api.listCatalog();
          } catch (error) {
            problem.textContent = error.message;
            problem.hidden = false;
            return;
          }
          // A book whose status no longer fits the filter would seem to have gone.
          if (filter !== ALL && filter !== status.value) filter = ALL;
          showList(book.id);
        },
      },
      field('Writing status', status),
      field('Series name', series),
      field('Number in the series', number),
      el('p', { class: 'quiet-note' }, 'The series is the same one as in Book Details.'),
      el('h3', {}, 'Published editions'),
      editions,
      el('div', {}, add),
      el('datalist', { id: 'catalog-formats' }, FORMATS.map((format) => el('option', { value: format }))),
      problem,
      el(
        'div',
        { class: 'dialog-actions' },
        el('button', { 'data-dismiss': true, id: 'catalog-cancel', type: 'button', onclick: () => showList(book.id) }, 'Cancel'),
        el('button', { id: 'catalog-save', class: 'primary', type: 'submit' }, 'Save'),
      ),
    );
    fill(dialog, el('h2', { id: 'catalog-heading' }, book.title), form);
    status.focus();
  };

  try {
    showList();
    document.body.append(dialog);
    forms.add(dialog);
    dialog.showModal();
  } catch (error) {
    dialog.remove();
    onError(error.message);
  }
}
