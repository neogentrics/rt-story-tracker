// File, This Project, Bring In a Notion Export: choose the unzipped folder, say what comes in, and read what landed.
import { el, fill } from './dom.js';

export function openNotionImport({ api, onDone, onError }) {
  if (document.getElementById('notion-import')) return;
  const dialog = el('dialog', { id: 'notion-import', class: 'dialog wide', 'aria-labelledby': 'notion-heading' });
  const body = el('div', {});
  const actions = el('div', { class: 'dialog-actions' });
  const count = (number, word) => `${number} ${number === 1 ? word : `${word}s`}`;
  const close = () => el('form', { method: 'dialog' }, el('button', { id: 'notion-close' }, 'Close'));
  const busy = async (button, work) => {
    button.disabled = true;
    try {
      await work();
    } catch (error) {
      onError(error.message);
    }
    button.disabled = false;
  };

  const start = () => {
    fill(body, el('p', {}, 'In Notion, export as “Markdown & CSV”, with subpages included, and unzip it. Then choose the folder. The files themselves aren’t changed.'));
    const choose = el('button', { type: 'button', id: 'notion-choose', class: 'big-btn' }, 'Choose the folder…');
    choose.addEventListener('click', () => busy(choose, async () => {
      const found = await api.chooseNotionExport();
      if (found) chosen(found);
    }));
    fill(actions, close(), choose);
  };

  const chosen = (found) => {
    const boxes = found.databases.map((database) => el(
      'label',
      { class: 'check' },
      el('input', { type: 'checkbox', checked: !database.problem, disabled: Boolean(database.problem), value: String(database.index) }),
      database.problem ? ` ${database.name}: ${database.problem}` : ` ${database.name} (${count(database.rows, 'row')})`,
    ));
    const lore = el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'notion-lore', checked: found.loose > 0, disabled: !found.loose }), ` Pages outside the databases become lore pages (${found.loose})`);
    fill(
      body,
      el('p', {}, `${count(found.databases.length, 'database')} and ${count(found.pages, 'page')}. Each database becomes a kind of record, or goes into the kind with its name.`),
      found.others ? el('p', { class: 'quiet-note' }, `Pictures and other files (${found.others}) aren’t brought in.`) : null,
      el('div', { class: 'checks', role: 'group', 'aria-label': 'What comes in' }, boxes, lore),
    );
    const run = el('button', { type: 'button', id: 'notion-run', class: 'big-btn' }, 'Bring it in');
    run.addEventListener('click', () => busy(run, async () => {
      const skip = boxes.map((label) => label.querySelector('input')).filter((box) => !box.checked).map((box) => Number(box.value));
      const result = await api.bringNotionExport({ skip, lore: lore.querySelector('input').checked });
      done(result);
      await onDone(result);
    }));
    fill(actions, close(), run);
  };

  const done = (result) => {
    const text = el('textarea', { id: 'notion-report', rows: '16', readonly: true, 'aria-label': 'What landed' });
    text.value = result.report;
    const copy = el('button', { type: 'button', id: 'notion-copy' }, 'Copy the report');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(result.report);
        copy.textContent = 'Copied';
      } catch {
        text.select();
      }
    });
    fill(body, el('p', {}, `${count(result.created, 'new record')}, ${result.updated} filled in, ${count(result.lorePages, 'lore page')}. Check this against Notion before you rely on it.`), text);
    fill(actions, copy, close());
  };

  dialog.addEventListener('close', () => dialog.remove());
  dialog.append(el('h2', { id: 'notion-heading' }, 'Bring in a Notion export'), body, actions);
  start();
  document.body.append(dialog);
  dialog.showModal();
}
