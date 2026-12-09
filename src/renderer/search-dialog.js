// Search everything: one box for the whole project, with what's found grouped by what it is. Choosing a result opens it at the
// match. A PDF opens as its words. Smart search (3.15.4), once it's on, adds a group of passages that mean the same as the words
// typed, each marked smart, beside the rest.
import { matchesIn } from '../shared/find.js';
import { el } from './dom.js';
import { ensurePass } from './security-dialog.js';

const DELAY_MS = 250;
const PART = { name: 'Name', notes: 'Notes', printNotes: 'Notes for print', text: '' };

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

function noteFor(result) {
  const where = result.where.part === 'field' ? result.where.fieldName : result.kind === 'record' ? PART[result.where.part] : '';
  return [result.context, where, plural(result.count, 'match', 'matches')].filter(Boolean).join(' · ');
}

export async function saveCopy(api, id) {
  if (await ensurePass(api, 'A saved copy isn’t protected: anyone can open it.')) await api.saveAttachment(id);
}

// The words of a PDF, with every match marked and the first one in view. Its pages are seen by saving a copy.
export function showPdfWords({ api, id, title, context = '', find = { query: '' }, back = 'Back to the results' }) {
  const body = el('div', { class: 'pdf-words', tabindex: '0' }, el('p', { class: 'quiet-note' }, 'Opening…'));
  const note = el('p', { class: 'quiet-note' });
  const dialog = el(
    'dialog',
    { id: 'pdf-words', class: 'dialog wide', 'aria-label': title },
    el('h2', {}, title),
    note,
    body,
    el('div', { class: 'dialog-actions' },
      el('button', { id: 'pdf-save', type: 'button', onclick: () => saveCopy(api, id).catch((error) => { note.textContent = error.message; }) }, 'Save a copy'),
      el('button', { id: 'pdf-close', type: 'button', onclick: () => dialog.close() }, back)),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  api.pdfWords({ id, ...find }).then(({ text, cut }) => {
    note.textContent = `${context ? `On “${context}”. ` : ''}These are its words only${cut ? `, and it’s long, so this is ${find.query ? 'the part around the first match' : 'the first part'}` : ''}. Save a copy to see the pages.`;
    if (!text.trim()) note.textContent = 'No words could be found in it, as with a PDF that’s only a scan. Save a copy to see the pages.';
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

// The window hears about the model's download and the reading of the project through one listener, for as long as it lives.
let onSmart = null;
let listening = false;

const percent = (done, total) => (total ? Math.min(100, Math.floor((done / total) * 100)) : 0);

export function openSearch({ api, last, onOpen }) {
  let timer = null;
  let asked = 0;
  let smart = { installed: false, downloading: false, enabled: false, indexing: null, error: '' };
  const query = el('input', { id: 'search-query', type: 'search', placeholder: 'Search the whole project', 'aria-label': 'Search the whole project' });
  query.value = last.query;
  const matchCase = el('input', { id: 'search-case', type: 'checkbox' });
  matchCase.checked = last.matchCase;
  const wholeWord = el('input', { id: 'search-whole', type: 'checkbox' });
  wholeWord.checked = last.wholeWord;
  const status = el('p', { id: 'search-status', class: 'quiet-note', role: 'status' });
  const results = el('div', { id: 'search-results', class: 'search-results' });

  // Smart search: what it is, whether it's ready, and the buttons for each step. Nothing is downloaded until the window that asks has
  // been agreed to.
  const smartSummary = el('summary', { id: 'smart-summary' }, 'Smart search');
  const smartNote = el('p', { id: 'smart-note', class: 'quiet-note', role: 'status' });
  const smartBar = el('progress', { id: 'smart-progress', max: '100', value: '0', 'aria-label': 'Smart search progress', hidden: true });
  const smartActions = el('div', { class: 'smart-actions' });
  const smartBox = el('details', { id: 'smart-box', class: 'smart-box' }, smartSummary, smartNote, smartBar, smartActions);
  const smartWork = async (work) => {
    for (const button of smartActions.querySelectorAll('button')) button.disabled = true;
    try {
      smart = await work();
    } catch (error) {
      smart = { ...smart, error: error.message };
    }
    drawSmart();
    if (smart.enabled && query.value.trim()) search();
  };
  const smartButton = (id, label, work) => el('button', { id, type: 'button', onclick: () => smartWork(work) }, label);
  const drawSmart = () => {
    const percentDone = smart.downloading ? percent(smart.done, smart.total) : smart.indexing ? percent(smart.indexing.done, smart.indexing.total) : 0;
    smartBar.hidden = !(smart.downloading || smart.indexing);
    smartBar.value = percentDone;
    const buttons = [];
    let words;
    let summary;
    if (smart.downloading) {
      summary = `Smart search: downloading, ${percentDone}%`;
      words = `Downloading the model, ${percentDone}% of about ${Math.round(smart.total / 1e6)} MB.`;
      buttons.push(smartButton('smart-cancel', 'Cancel the download', () => api.smartCancelDownload()));
    } else if (!smart.installed) {
      summary = 'Smart search: off';
      words = 'Smart search also finds passages that mean the same as your words, even where no word is the same. It needs a one-time download of about 135 MB. Everything is read on this computer, and nothing you write is sent anywhere.';
      buttons.push(smartButton('smart-download', 'Download…', () => api.smartInstall()));
    } else if (!smart.enabled) {
      summary = 'Smart search: ready to turn on';
      words = 'The model is on this computer. Turn it on to read this project. The list it makes of what your pages mean stays inside the project, locked with it.';
      buttons.push(smartButton('smart-enable', 'Turn on in this project', () => api.smartEnable()));
      buttons.push(smartButton('smart-remove', 'Remove the download…', () => api.smartRemove()));
    } else {
      summary = smart.indexing ? `Smart search: reading, ${percentDone}%` : 'Smart search: on';
      words = smart.indexing
        ? `Reading your project for meaning: ${smart.indexing.done} of ${smart.indexing.total} passages. You can search meanwhile, but only what’s read so far is found.`
        : `Smart search is on. Passages that mean the same as your words are shown as smart results, beside the rest. ${smart.passages} ${smart.passages === 1 ? 'passage' : 'passages'} read.`;
      buttons.push(smartButton('smart-disable', 'Turn off in this project…', () => api.smartDisable()));
      buttons.push(smartButton('smart-remove', 'Remove the download…', () => api.smartRemove()));
    }
    smartSummary.textContent = summary;
    smartNote.textContent = smart.error ? `${words} ${smart.error}` : words;
    smartNote.classList.toggle('dialog-error', Boolean(smart.error));
    smartActions.replaceChildren(...buttons);
  };
  onSmart = (now) => {
    smart = now;
    drawSmart();
  };
  if (!listening) {
    api.onSmartProgress((now) => onSmart?.(now));
    listening = true;
  }

  const choose = (result, find) => {
    if (result.kind === 'pdf') {
      showPdfWords({ api, id: result.id, title: result.title, context: result.context, find });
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

  // A passage found by meaning: no word has to match, so there is nothing to mark, and it says it is smart.
  const smartRow = (result, find) =>
    el(
      'li',
      {},
      el(
        'button',
        { type: 'button', class: 'find-result', dataset: { id: result.id, kind: result.kind, smart: 'true' }, onclick: () => choose({ ...result, smart: true, where: { part: 'name' } }, find) },
        el('span', { class: 'find-result-title' }, result.title || 'Untitled', ' ', el('span', { class: 'smart-tag' }, 'smart')),
        el('span', { class: 'search-where' }, result.context),
        el('span', { class: 'find-result-text' }, result.snippet),
      ),
    );

  const smartGroup = (found, find) => el(
    'section',
    { class: 'search-group', dataset: { group: 'smart' }, 'aria-label': 'By meaning, smart search' },
    el('h3', {}, `By meaning (${found.results.length})`),
    el('ul', { class: 'search-list' }, found.results.map((result) => smartRow(result, find))),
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
    // Smart search is asked at the same time, and never holds up the words that match.
    const meaning = smart.installed && smart.enabled ? api.smartSearch(find.query).catch(() => null) : Promise.resolve(null);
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
      const smartFound = await meaning;
      if (mine !== asked) return;
      if (smartFound?.results.length) {
        results.append(smartGroup(smartFound, find));
        status.textContent = `${status.textContent} ${plural(smartFound.results.length, 'passage', 'passages')} by meaning.`;
      }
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
    smartBox,
    el('div', { class: 'dialog-actions' }, el('button', { id: 'search-close', type: 'button', onclick: () => dialog.close() }, 'Close')),
  );
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    asked += 1;
    onSmart = null;
    dialog.remove();
  });
  document.body.append(dialog);
  dialog.showModal();
  query.focus();
  query.select();
  api.smartStatus().then((now) => {
    smart = now;
    drawSmart();
    if (smart.installed && smart.enabled && query.value.trim()) search();
  }).catch(() => drawSmart());
  drawSmart();
  search();
}
