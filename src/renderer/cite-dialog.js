// Insert a citation: pick a source, say which page if you like, and the citation goes into the chapter where the cursor is. With the
// cursor in an existing citation, this changes that one instead. The words that go in are worked out by the app, in the project's
// style, so the same source always reads the same.
import { el } from './dom.js';
import { forms } from './forms.js';

const DELAY_MS = 150;

export function openCitation({ api, current = null, chapterId, onInsert, onSources, onError }) {
  document.getElementById('cite-dialog')?.remove();
  let sources = [];
  let chosen = current?.attrs.id ?? null;
  let timer = null;
  let asked = 0;

  const query = el('input', { id: 'cite-query', 'data-no-guard': true, type: 'search', placeholder: 'Author, year or title', 'aria-label': 'Find a source' });
  const list = el('ul', { id: 'cite-list', class: 'cite-list', role: 'radiogroup', 'aria-label': 'Sources' });
  const locator = el('input', { id: 'cite-locator', type: 'text', maxlength: '60', placeholder: 'Page or place, such as 12 or chap. 3', 'aria-label': 'Page or place (optional)', value: current?.attrs.locator ?? '' });
  const narrative = el('input', { id: 'cite-narrative', type: 'checkbox' });
  narrative.checked = current?.attrs.narrative === true;
  const message = el('p', { id: 'cite-message', class: 'dialog-error', role: 'alert', hidden: true });
  const insert = el('button', { id: 'cite-insert', type: 'button', class: 'primary', disabled: true }, current ? 'Change citation' : 'Insert citation');

  const draw = () => {
    insert.disabled = !chosen;
    if (!sources.length) {
      list.replaceChildren(el('li', { class: 'quiet-note cite-empty' }, query.value.trim() ? 'No source matches.' : 'This project has no sources yet. Bring some in, or add them in Records, under Research.'));
      return;
    }
    list.replaceChildren(...sources.map((source) => {
      const radio = el('input', { type: 'radio', name: 'cite-source', value: source.id, checked: source.id === chosen });
      radio.addEventListener('change', () => { chosen = source.id; draw(); });
      return el('li', {}, el('label', { class: 'check cite-source' }, radio, el('span', {}, el('span', { class: 'cite-who' }, [source.who || 'No author', source.year ? ` (${source.year})` : ' (n.d.)'].join('')), el('small', {}, source.title))));
    }));
  };

  const load = async () => {
    const mine = ++asked;
    try {
      const found = await api.findSources(query.value);
      if (mine !== asked) return;
      sources = found;
      draw();
    } catch (error) {
      onError(error.message);
    }
  };
  query.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(load, DELAY_MS);
  });

  const go = async () => {
    if (!chosen) return;
    insert.disabled = true;
    try {
      const made = await api.citationText({ id: chosen, chapterId, locator: locator.value, narrative: narrative.checked });
      dialog.close();
      onInsert(made, current);
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
      insert.disabled = false;
    }
  };
  insert.addEventListener('click', go);
  locator.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      go();
    }
  });
  query.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!chosen && sources.length) chosen = sources[0].id;
      go();
    }
  });

  const dialog = el(
    'dialog',
    { id: 'cite-dialog', class: 'dialog', 'aria-label': 'Insert a citation' },
    el('h2', {}, current ? 'Change this citation' : 'Insert a citation'),
    el('label', { class: 'field' }, 'Source', query),
    list,
    el('label', { class: 'field' }, 'Page or place (optional)', locator),
    el('label', { class: 'check' }, narrative, 'Use the name in the sentence, as in Smith (2019)'),
    message,
    el('div', { class: 'dialog-actions' },
      el('button', { 'data-dismiss': true, id: 'cite-sources', type: 'button', onclick: () => { dialog.close(); onSources(); } }, 'Sources…'),
      el('button', { 'data-dismiss': true, id: 'cite-cancel', type: 'button', onclick: () => dialog.close() }, 'Cancel'),
      insert),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  forms.add(dialog);
  dialog.showModal();
  load();
  query.focus();
}
