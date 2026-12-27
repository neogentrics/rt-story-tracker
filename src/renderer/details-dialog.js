import { SECTIONS, TRIM_SIZES } from '../shared/details.js';
import { DEFAULT_TEXT_SIZE, DEFAULT_TRIM, FORMS, MAX_TEXT_SIZE, MIN_TEXT_SIZE } from '../shared/picture-book.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { forms } from './forms.js';

function fieldFor(field, value) {
  const props = { id: `detail-${field.name}`, 'data-field': field.name, placeholder: field.hint ?? '', 'aria-label': field.label };
  const control = field.long ? el('textarea', { ...props, rows: '3' }) : el('input', { ...props, type: 'text' });
  control.value = value ?? '';
  return el('label', { class: 'field' }, el('span', {}, field.label), control);
}

// What kind of book it is, and for a picture book the size of its pages and words.
function kindFields(details) {
  const pick = (name, label, options, value) => {
    const select = el('select', { id: `detail-${name}`, 'data-field': name, 'aria-label': label }, options.map(([id, text]) => el('option', { value: id }, text)));
    select.value = value;
    return el('label', { class: 'field' }, el('span', {}, label), select);
  };
  const form = pick('form', 'Kind of book', FORMS.map((one) => [one.id, one.label]), details.form ?? '');
  const size = el('input', { id: 'detail-textSize', 'data-field': 'textSize', type: 'number', min: String(MIN_TEXT_SIZE), max: String(MAX_TEXT_SIZE), value: details.textSize ?? String(DEFAULT_TEXT_SIZE), 'aria-label': 'Size of the words, in points' });
  const picture = el('div', {},
    pick('trim', 'Page size', Object.entries(TRIM_SIZES).map(([id, one]) => [id, one.label]), details.trim ?? DEFAULT_TRIM),
    el('label', { class: 'field' }, el('span', {}, 'Size of the words, in points'), size),
    pick('frontPages', 'Title and copyright pages', [['', 'Make them for me'], ['none', 'I’ll make my own pages']], details.frontPages ?? ''));
  const select = form.querySelector('select');
  const show = () => { picture.hidden = select.value !== 'picture'; };
  select.addEventListener('change', show);
  show();
  return [el('h3', {}, 'Kind of book'), form, picture];
}

export async function openDetails({ api, bookId, onError, onSaved }) {
  document.getElementById('details')?.remove();
  const { title, details, cover } = await api.getDetails(bookId);
  const picture = el('div', { id: 'cover-preview', class: 'cover-preview' });
  const showCover = (value) => {
    picture.replaceChildren(
      ...(value
        ? [el('img', { src: value.url, alt: 'The cover' }), el('span', { class: 'quiet-note' }, `${value.width} × ${value.height} pixels`)]
        : [el('span', { class: 'quiet-note' }, 'No cover yet. Most stores ask for a JPEG or PNG at least 1000 × 1600 pixels, and KDP suggests 1600 × 2560.')]),
    );
  };
  showCover(cover);

  const chooseCover = async () => {
    try {
      const chosen = await api.chooseCover(bookId);
      if (chosen) showCover(chosen);
    } catch (error) {
      onError(error.message);
    }
  };
  const removeCover = async () => {
    await api.removeCover(bookId);
    showCover(null);
  };

  const form = el(
    'form',
    {
      class: 'details-form',
      onsubmit: async (event) => {
        event.preventDefault();
        const values = {};
        for (const control of form.querySelectorAll('[data-field]')) values[control.dataset.field] = control.value;
        try {
          await api.saveDetails({ id: bookId, details: values });
          dialog.close();
          await onSaved?.();
        } catch (error) {
          onError(error.message);
        }
      },
    },
    kindFields(details),
    el('h3', {}, 'Cover'),
    picture,
    el('div', { class: 'word-form' }, el('button', { id: 'cover-choose', type: 'button', onclick: chooseCover }, icon('open'), 'Choose a picture…'), el('button', { id: 'cover-remove', type: 'button', onclick: removeCover }, 'Remove')),
    SECTIONS.map((section) => [el('h3', {}, section.title), section.fields.map((field) => fieldFor(field, details[field.name]))]),
    el(
      'div',
      { class: 'dialog-actions' },
      el('button', { 'data-dismiss': true, type: 'button', onclick: () => dialog.close() }, 'Cancel'),
      el('button', { id: 'details-save', class: 'primary', type: 'submit' }, 'Save'),
    ),
  );
  const dialog = el('dialog', { id: 'details', class: 'dialog' }, el('h2', {}, `Book details: ${title}`), form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  forms.add(dialog);
  dialog.showModal();
}
