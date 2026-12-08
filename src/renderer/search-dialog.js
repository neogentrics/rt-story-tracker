// Search everything: one box for the whole project, with what's found grouped by what it is. Choosing a result opens it at the
// match. A PDF opens as its words.
import { matchesIn } from '../shared/find.js';
import { el } from './dom.js';

const DELAY_MS = 250;
const PART = { name: 'Name', notes: 'Notes', printNotes: 'Notes for print', text: '' };

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

function noteFor(result) {
  const where = result.where.part === 'field' ? result.where.fieldName : result.kind === 'record' ? PART[result.where.part] : '';
  return [result.context, where, plural(result.count, 'match', 'matches')].filter(Boolean).join(' · ');
}

// The words of a PDF, with every match marked and the first one in view.
function showPdf({ api, result, find }) {
  const body = el('div', { class: 'pdf-words', tabindex: '0' }, el('p', { class: 'quiet-note' }, 'Opening…'));
  const note = el('p', { class: 'quiet-note' });
  const dialog = el(
    'dialog',
    { id: 'pdf-words', class: 'dialog wide', 'aria-label': result.title },
    el('h2', {}, result.title),
    note,
    body,
    el('div', { class: 'dialog-actions' }, el('button', { id: 'pdf-close', type: 'button', onclick: () => dialog.close() }, 'Back to the results')),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  api.pdfWords({ id: result.id, ...find }).then(({ text, cut }) => {
    note.textContent = `${result.context ? `On “${result.context}”. ` : ''}These are its words only${cut ? ', and it’s long, so this is the part around the first match' : ''}. Save a copy from Files to see the pages.`;
    body.replaceChildren(...text.split('\n').filter((line) => line.trim()).map((line) => {
      const parts = [];
      let at = 0;
      for (const { start, end } of matchesIn(line, find.query, find)) {
        parts.push(line.slice(at, start), el('mark', {}, line.slice(start, end)));
        at = end;
      }
      return el('p', {}, ...parts, line.slice(at));
    }));
    body.querySelector('mark')?.scrollIntoView({ block: 'center' });
  }).catch((error) => {
    body.replaceChildren(el('p', { class: 'dialog-error', role: 'alert' }, error.message));
  });
}

export function openSearch({ api, last, onOpen }) {
  let timer = null;
  let asked = 0;
  const query = el('input', { id: 'search-query', type: 'search', placeholder: 'Search the whole project', 'aria-label': 'Search the whole project' });
  query.value = last.query;
  const matchCase = el('input', { id: 'search-case', type: 'checkbox' });
  matchCase.checked = last.matchCase;
  const wholeWord = el('input', { id: 'search-whole', type: 'checkbox' });
  wholeWord.checked = last.wholeWord;
  const status = el('p', { id: 'search-status', class: 'quiet-note', role: 'status' });
  const results = el('div', { id: 'search-results', class: 'search-results' });

  const choose = (result, find) => {
    if (result.kind === 'pdf') {
      showPdf({ api, result, find });
      return;
    }
    dialog.close();
    onOpen(result, find);
  };

  const row = (result, find) =>
    el(
      'li',
      {},
      el(
        'button',
        { type: 'button', class: 'find-result', dataset: { id: result.id, kind: result.kind }, onclick: () => choose(result, find) },
        el('span', { class: 'find-result-title' }, result.title || 'Untitled'),
        el('span', { class: 'search-where' }, noteFor(result)),
        el('span', { class: 'find-result-text' }, result.first.before, el('mark', {}, result.first.match), result.first.after),
      ),
    );

  const search = async () => {
    const find = { query: query.value, matchCase: matchCase.checked, wholeWord: wholeWord.checked };
    Object.assign(last, find);
    const mine = (asked += 1);
    if (!find.query.trim()) {
      status.textContent = 'Chapters, records, notes and the words of attached PDFs. The Trash isn’t searched.';
      results.replaceChildren();
      return;
    }
    status.textContent = 'Searching…';
    try {
      const found = await api.searchAll(find);
      // A slower, older search doesn't write over a newer one.
      if (mine !== asked) return;
      const unread = found.unread ? ` ${plural(found.unread, 'PDF', 'PDFs')} couldn’t be read.` : '';
      status.textContent = `${found.places ? `Found in ${plural(found.places, 'place', 'places')}.` : 'Nothing matches.'}${unread}`;
      results.replaceChildren(...found.groups.map((group) =>
        el(
          'section',
          { class: 'search-group', dataset: { group: group.key }, 'aria-label': group.title },
          el('h3', {}, `${group.title} (${group.places})`),
          el('ul', { class: 'search-list' }, group.results.map((result) => row(result, find))),
          group.places > group.results.length ? el('p', { class: 'quiet-note' }, `The first ${group.results.length} are shown. Type more to narrow it down.`) : null,
        )));
    } catch (error) {
      if (mine === asked) status.textContent = error.message;
    }
  };

  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(search, DELAY_MS);
  };
  query.addEventListener('input', later);
  query.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    clearTimeout(timer);
    search();
  });
  matchCase.addEventListener('change', search);
  wholeWord.addEventListener('change', search);

  const dialog = el(
    'dialog',
    { id: 'search-all', class: 'dialog wide', 'aria-label': 'Search everything' },
    el('h2', {}, 'Search everything'),
    query,
    el('div', { class: 'search-options' }, el('label', { class: 'check' }, matchCase, 'Match case'), el('label', { class: 'check' }, wholeWord, 'Whole words')),
    status,
    results,
    el('div', { class: 'dialog-actions' }, el('button', { id: 'search-close', type: 'button', onclick: () => dialog.close() }, 'Close')),
  );
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    asked += 1;
    dialog.remove();
  });
  document.body.append(dialog);
  dialog.showModal();
  query.focus();
  query.select();
  search();
}
