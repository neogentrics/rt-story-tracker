// Sources and citations: the style the project's citations are written in, the sources it has, bringing more in from a file of
// BibTeX or CSL JSON or from Zotero running on this computer, and writing the citations in the chapters out again. Nothing here
// goes over the internet.
import { el, fill } from './dom.js';

export async function openSources({ api, onChanged, onOpenResearch }) {
  document.getElementById('sources-dialog')?.remove();
  let overview = await api.citationOverview();

  const style = el('select', { id: 'sources-style', 'aria-label': 'Citation style' });
  const list = el('ul', { id: 'sources-list', class: 'sources-list', 'aria-label': 'Sources' });
  const summary = el('p', { id: 'sources-summary', class: 'quiet-note' });
  const result = el('p', { id: 'sources-result', class: 'quiet-note', role: 'status' });
  const buttons = [];

  const say = (text, bad = false) => {
    result.textContent = text;
    result.classList.toggle('dialog-error', bad);
  };

  const draw = () => {
    fill(style, overview.styles.map((one) => el('option', { value: one.key }, one.name)));
    style.value = overview.style;
    const count = overview.sources.length;
    summary.textContent = count ? `${count} ${count === 1 ? 'source' : 'sources'}, listed as ${overview.styles.find((one) => one.key === overview.style)?.name}.` : 'No sources yet.';
    list.replaceChildren(...overview.sources.map((source) => el('li', {},
      el('span', { class: 'source-line' }, source.line),
      el('small', {}, [source.cited ? `Cited in ${source.cited} ${source.cited === 1 ? 'chapter' : 'chapters'}` : 'Not cited yet', source.missing.length ? `No ${source.missing.join(' or ')} yet` : ''].filter(Boolean).join(' · ')))));
  };

  const run = (what, work) => async () => {
    for (const button of buttons) button.disabled = true;
    say(what);
    try {
      await work();
    } catch (error) {
      say(error.message, true);
    } finally {
      for (const button of buttons) button.disabled = false;
    }
  };

  const reload = async () => {
    overview = await api.citationOverview();
    draw();
  };
  const brought = ({ added, skipped, damaged }) => `${added} ${added === 1 ? 'source' : 'sources'} added${skipped ? `, ${skipped} already here or empty` : ''}${damaged ? `, ${damaged} damaged and left out` : ''}.`;

  const file = el('button', { id: 'sources-file', type: 'button' }, 'Bring in a BibTeX or CSL JSON file…');
  file.addEventListener('click', run('Reading the file…', async () => {
    const done = await api.bringInSources();
    if (!done) { say(''); return; }
    await reload();
    await onChanged();
    say(brought(done));
  }));
  const zotero = el('button', { id: 'sources-zotero', type: 'button' }, 'Read Zotero on this computer');
  zotero.addEventListener('click', run('Asking Zotero…', async () => {
    const done = await api.readZotero();
    await reload();
    await onChanged();
    say(brought(done));
  }));
  const update = el('button', { id: 'sources-update', type: 'button' }, 'Update the citations in my chapters');
  update.addEventListener('click', run('Writing the citations again…', async () => {
    const { changed, outline } = await api.refreshCitations();
    await onChanged(outline);
    await reload();
    say(changed ? `${changed} ${changed === 1 ? 'chapter' : 'chapters'} updated. Each kept its earlier version.` : 'Every citation already reads as it should.');
  }));
  style.addEventListener('change', run('Writing the citations in the new style…', async () => {
    const { changed, outline } = await api.setCitationStyle(style.value);
    await onChanged(outline);
    await reload();
    say(changed ? `Now in ${overview.styles.find((one) => one.key === style.value)?.name}. ${changed} ${changed === 1 ? 'chapter' : 'chapters'} updated, each keeping its earlier version.` : `Now in ${overview.styles.find((one) => one.key === style.value)?.name}.`);
  }));
  buttons.push(file, zotero, update, style);

  const dialog = el(
    'dialog',
    { id: 'sources-dialog', class: 'dialog wide', 'aria-label': 'Sources and citations' },
    el('h2', {}, 'Sources and citations'),
    el('p', { class: 'quiet-note' }, 'A source is a Research record. A chapter cites one with Insert Citation, and every export adds the list of the sources it cited at the end of each book. Nothing here goes over the internet: files are read from this computer, and so is Zotero.'),
    el('label', { class: 'field' }, 'Citation style', style),
    summary,
    list,
    el('div', { class: 'sources-actions' }, file, zotero, update),
    result,
    el('div', { class: 'dialog-actions' },
      el('button', { id: 'sources-research', type: 'button', onclick: () => { dialog.close(); onOpenResearch(); } }, 'Open Research'),
      el('button', { id: 'sources-close', type: 'button', class: 'primary', onclick: () => dialog.close() }, 'Done')),
  );
  dialog.addEventListener('close', () => dialog.remove());
  draw();
  document.body.append(dialog);
  dialog.showModal();
}
