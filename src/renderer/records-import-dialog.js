// Bringing records in from spreadsheets or Markdown files: choose the files, say where each column goes, and see what
// happened. Nothing is written until the button is pressed, and a copy of the project is kept first.
import { KIND_LABELS } from '../shared/records.js';
import { openCalendarDialog } from './calendar-dialog.js';
import { el, fill } from './dom.js';
import { icon } from './icons.js';
import { forms } from './forms.js';

const NEW_KIND = '@newtype';
const SORTS = [['none', 'Just records'], ['events', 'Events on the timeline'], ['places', 'Places'], ['lives', 'People or things with a lifetime']];

export function openRecordsImport({ api, types, type = null, onDone, onError }) {
  document.getElementById('records-import')?.remove();
  const state = { loaded: null, databases: null, preview: null, typeId: type?.id ?? (types[0]?.id ?? NEW_KIND), newName: '', duplicates: null, sort: undefined, era: '', makeSeries: false };
  const targets = new Map();
  // Columns the author has chosen for, so asking for the suggestions again doesn't undo them.
  const chosen = new Set();

  const body = el('div', { class: 'import-body' });
  const message = el('p', { class: 'dialog-error', role: 'alert', hidden: true });
  const actions = el('div', { class: 'dialog-actions' });
  const dialog = el('dialog', { id: 'records-import', class: 'dialog wide' }, el('h2', {}, 'Bring in records'), body, message, actions);
  dialog.addEventListener('close', () => dialog.remove());

  const fail = (error) => {
    message.textContent = error.message;
    message.hidden = false;
  };
  const clearFail = () => {
    message.hidden = true;
  };
  const typeNow = () => types.find((item) => item.id === state.typeId) ?? null;

  const take = async (loaded) => {
    state.preview = null;
    state.loaded = null;
    state.databases = loaded.databases ?? state.databases;
    state.sort = undefined;
    state.duplicates = null;
    chosen.clear();
    if (loaded.databases) {
      drawChoose();
      return;
    }
    state.loaded = loaded;
    // A Notion database is named after itself, and starts a kind of its own unless one has its name.
    if (loaded.notion) {
      const name = loaded.names[0];
      state.typeId = type?.id ?? types.find((item) => item.title.toLowerCase() === name.toLowerCase())?.id ?? NEW_KIND;
      state.newName = name;
    } else if (!state.newName) state.newName = loaded.names[0]?.replace(/\.[^.]+$/, '') ?? '';
    await refresh();
  };

  const choose = async (picker) => {
    clearFail();
    try {
      const loaded = await picker();
      if (!loaded) return;
      state.databases = null;
      await take(loaded);
    } catch (error) {
      fail(error);
    }
  };

  const again = async () => {
    try {
      await refresh();
    } catch (error) {
      fail(error);
    }
  };

  // The suggestions depend on the kind chosen, so choosing another asks again.
  const refresh = async () => {
    state.preview = await api.previewRecordImport(state.typeId === NEW_KIND ? null : state.typeId, state.sort);
    for (const column of state.preview.columns) if (!chosen.has(column.label)) targets.set(column.label, column.target);
    state.duplicates ??= state.preview.duplicates;
    drawChoose();
  };

  const optionsFor = (column) => {
    const current = typeNow();
    return [
      el('option', { value: '@name' }, 'The name'),
      ...(current?.numbering ? [el('option', { value: '@number' }, 'The number')] : []),
      ...(current?.fields ?? []).map((field) => el('option', { value: field.id }, `Field: ${field.name} (${KIND_LABELS[field.kind].toLowerCase()})`)),
      el('option', { value: '@new' }, `A new field, ${column.label} (${KIND_LABELS[column.kind].toLowerCase()})`),
      ...['storydate', 'series', 'link'].filter((kind) => kind !== column.kind).map((kind) => el('option', { value: `@new:${kind}` }, `A new field of another kind: ${KIND_LABELS[kind].toLowerCase()}`)),
      el('option', { value: '@skip' }, state.preview.kind === 'markdown' ? 'Leave it in the notes' : 'Leave it out'),
    ];
  };

  const drawChoose = () => {
    const kindPick = el(
      'select',
      { id: 'import-kind', 'aria-label': 'Bring them in as' },
      types.map((item) => el('option', { value: item.id }, item.title)),
      el('option', { value: NEW_KIND }, 'A new kind of record…'),
    );
    kindPick.value = state.typeId;
    kindPick.addEventListener('change', async () => {
      state.typeId = kindPick.value;
      chosen.clear();
      if (state.loaded) await again();
      else drawChoose();
    });
    const sort = el('select', { id: 'import-sort', 'aria-label': 'These records are' }, SORTS.map(([value, label]) => el('option', { value }, label)));
    sort.value = state.preview?.sort ?? 'none';
    sort.addEventListener('change', async () => {
      state.sort = sort.value;
      await again();
    });
    const which = state.databases
      ? el(
          'div',
          { class: 'import-databases', role: 'group', 'aria-label': 'Which database' },
          el('p', {}, state.loaded ? 'In that export:' : 'That export has more than one database. Bring in places first, then people, then events. Which now?'),
          state.databases.map((database) =>
            el('button', { type: 'button', class: `import-database${state.loaded?.names[0] === database.name ? ' active' : ''}`, onclick: async () => {
              clearFail();
              try {
                await take(await api.chooseRecordDatabase(database.index));
              } catch (error) {
                fail(error);
              }
            } }, database.name)),
        )
      : null;
    const newName = el('input', { id: 'import-new-name', type: 'text', maxlength: '500', value: state.newName, 'aria-label': 'Name of the new kind', placeholder: 'Character, Place…' });
    newName.addEventListener('input', () => {
      state.newName = newName.value;
    });
    const files = el(
      'div',
      { class: 'import-files' },
      el('button', { id: 'import-choose-files', onclick: () => choose(() => api.chooseRecordFiles()) }, icon('open'), 'Choose files…'),
      el('button', { id: 'import-choose-folder', onclick: () => choose(() => api.chooseRecordFolder()) }, icon('folder'), 'Choose a folder…'),
      state.loaded
        ? el('span', { class: 'quiet-note', id: 'import-summary' }, state.loaded.notion
          ? `Notion export, ${state.loaded.names[0]}: ${state.loaded.rows} ${state.loaded.rows === 1 ? 'row' : 'rows'}, ${state.loaded.pages} with a page.`
          : `${state.loaded.kind === 'csv' ? 'Spreadsheet' : 'Markdown'}: ${state.loaded.rows} ${state.loaded.rows === 1 ? 'record' : 'records'} from ${state.loaded.files} ${state.loaded.files === 1 ? 'file' : 'files'}.`)
        : null,
    );
    fill(
      body,
      el('p', { class: 'quiet-note' }, 'A spreadsheet gives one record for each row. A Markdown file gives one record, and its “Label: value” lines can go to fields. For a Notion export (Markdown & CSV), unzip it and choose the folder. The files themselves aren’t changed.'),
      files,
      which,
      el('label', { class: 'field' }, el('span', {}, 'Bring them in as'), kindPick),
      state.typeId === NEW_KIND ? el('label', { class: 'field' }, el('span', {}, 'Name of the new kind'), newName) : null,
      state.typeId === NEW_KIND && state.preview?.kind === 'csv' ? el('label', { class: 'field' }, el('span', {}, 'These records are'), sort) : null,
      state.preview ? mapping() : null,
    );
    drawActions();
  };

  const mapping = () => {
    const rows = state.preview.columns.map((column) => {
      const pick = el('select', { 'aria-label': `Where ${column.label} goes`, dataset: { label: column.label } }, optionsFor(column));
      const wanted = targets.get(column.label);
      pick.value = [...pick.options].some((option) => option.value === wanted) ? wanted : '@skip';
      targets.set(column.label, pick.value);
      pick.addEventListener('change', () => {
        targets.set(column.label, pick.value);
        chosen.add(column.label);
        // What else has to be asked depends on where this goes.
        extras.replaceChildren(...questions());
        drawActions();
      });
      return el(
        'tr',
        {},
        el('th', { scope: 'row' }, column.label),
        el('td', { class: 'import-count' }, String(column.count)),
        el('td', { class: 'import-samples' }, column.samples.join(' · ')),
        el('td', {}, pick),
      );
    });
    const dupes = el('select', { id: 'import-duplicates', 'aria-label': 'If a name is already there' }, el('option', { value: 'skip' }, 'Leave it alone'), el('option', { value: 'update' }, 'Fill in what the file has'));
    dupes.value = state.duplicates;
    dupes.addEventListener('change', () => {
      state.duplicates = dupes.value;
    });
    extras.replaceChildren(...questions());
    return el(
      'div',
      { class: 'import-map' },
      el('h3', {}, 'Where each one goes'),
      el('div', { class: 'import-table-wrap' }, el('table', { class: 'import-table' }, el('thead', {}, el('tr', {}, el('th', {}, state.preview.kind === 'csv' ? 'Column' : 'Label'), el('th', {}, 'Filled'), el('th', {}, 'For example'), el('th', {}, 'Goes to'))), el('tbody', {}, rows))),
      el('label', { class: 'field' }, el('span', {}, 'A name that’s already there'), dupes),
      extras,
    );
  };

  const extras = el('div', { class: 'import-questions' });

  // The sort of field each column is going to.
  const kinds = () => {
    const fields = typeNow()?.fields ?? [];
    return (state.preview?.columns ?? []).map((column) => {
      const target = targets.get(column.label);
      const kind = target === '@new' ? column.kind : target?.startsWith('@new:') ? target.slice(5) : fields.find((field) => field.id === target)?.kind;
      return { column, kind };
    });
  };

  const needsCalendar = () => !state.preview.calendar && kinds().some((one) => one.kind === 'storydate');

  // Only what the columns call for: the calendar, which era bare years are in, and whether to make missing series.
  const questions = () => {
    const found = kinds();
    const parts = [];
    if (needsCalendar()) {
      parts.push(
        el('p', {}, 'Story dates are on your calendar, which isn’t set up yet.'),
        el('button', { type: 'button', id: 'import-calendar', onclick: () => openCalendarDialog({ api, onError, onSaved: () => again() }) }, 'Set up the calendar…'),
      );
    }
    if (found.some((one) => one.kind === 'storydate' && one.column.needsEra)) {
      const era = el('select', { id: 'import-era', 'aria-label': 'Era of years that name none' },
        el('option', { value: '' }, 'Don’t guess: keep them as written'),
        state.preview.eras.map((item) => el('option', { value: item.id }, `${item.name}${item.short ? ` (${item.short})` : ''}`)));
      era.value = state.era;
      era.addEventListener('change', () => {
        state.era = era.value;
      });
      parts.push(el('label', { class: 'field' }, el('span', {}, 'Some years don’t say their era. They are in'), era));
    }
    if (found.some((one) => one.kind === 'series')) {
      const make = el('input', { type: 'checkbox', id: 'import-make-series' });
      make.checked = state.makeSeries;
      make.addEventListener('change', () => {
        state.makeSeries = make.checked;
      });
      parts.push(el('label', { class: 'check' }, make, 'Make series that aren’t in the project yet'));
    }
    return parts;
  };

  const drawActions = () => {
    fill(
      actions,
      el('button', { 'data-dismiss': true, type: 'button', onclick: () => dialog.close() }, 'Cancel'),
      state.preview ? el('button', { id: 'import-run', class: 'primary', type: 'button', disabled: needsCalendar(), onclick: () => run() }, `Bring in ${state.preview.rows} ${state.preview.rows === 1 ? 'record' : 'records'}`) : null,
    );
  };

  const run = async () => {
    clearFail();
    const go = actions.querySelector('#import-run');
    if (go) go.disabled = true;
    try {
      const result = await api.runRecordImport({
        ...(state.typeId === NEW_KIND ? { newTypeName: state.newName, sort: state.preview.sort } : { typeId: state.typeId }),
        era: state.era || null,
        makeSeries: state.makeSeries,
        mapping: [...targets].map(([label, target]) => ({ label, target })),
        duplicates: state.duplicates,
      });
      drawResult(result);
      await onDone(result);
    } catch (error) {
      fail(error);
      if (go) go.disabled = false;
    }
  };

  const drawResult = (result) => {
    const parts = [`${result.created} made`, ...(result.updated ? [`${result.updated} filled in`] : []), ...(result.skipped ? [`${result.skipped} left alone`] : [])];
    fill(
      body,
      el('h3', {}, 'Done'),
      el('p', { id: 'import-result' }, parts.join(', ') + '.'),
      result.newFields.length ? el('p', { class: 'quiet-note' }, `New fields: ${result.newFields.join(', ')}.`) : null,
      result.newSeries.length ? el('p', { class: 'quiet-note' }, `New series: ${result.newSeries.join(', ')}.`) : null,
      checkTable(result),
      result.problems.length
        ? el('div', {}, el('h3', {}, 'Things to look at'), el('ul', { class: 'import-problems' }, [...result.problems.map((item) => el('li', {}, el('strong', {}, `${item.where}: `), item.message)), result.moreProblems ? el('li', {}, `…and ${result.moreProblems} more.`) : null]))
        : el('p', { class: 'quiet-note' }, 'Nothing needed a second look.'),
      result.clashes.length ? el('div', {}, el('h3', {}, 'Clashes on the timeline'), el('ul', { class: 'import-clashes' }, result.clashes.slice(0, 100).map((text) => el('li', {}, text)))) : null,
      el('p', { class: 'quiet-note' }, 'A copy of the project from before this was kept in its backups.'),
    );
    const copy = el('button', { id: 'import-copy', type: 'button', onclick: async () => {
      try {
        await navigator.clipboard.writeText(result.report);
        copy.textContent = 'Copied';
      } catch {
        // No clipboard to write to: the report is shown instead, to be selected by hand.
        const text = el('textarea', { rows: '12', readonly: true, 'aria-label': 'The report' });
        text.value = result.report;
        body.append(text);
        text.select();
      }
    } }, 'Copy the report');
    actions.replaceChildren(copy, el('button', { id: 'import-done', class: 'primary', type: 'button', onclick: () => dialog.close() }, 'Done'));
  };

  // For each column, how many values the file had and how many landed: what to check against the original.
  const checkTable = (result) =>
    el(
      'div',
      { class: 'import-check' },
      el('h3', {}, 'Check it against the file'),
      el('p', { class: 'quiet-note' }, `${result.rows} ${result.rows === 1 ? 'row' : 'rows'} in the file.`),
      el('div', { class: 'import-table-wrap' }, el('table', { class: 'import-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Column'), el('th', {}, 'Went to'), el('th', {}, 'In the file'), el('th', {}, 'Landed'))),
        el('tbody', {}, result.columns.map((column) =>
          el('tr', { class: column.to && column.landed < column.inFile ? 'short' : '' },
            el('th', { scope: 'row' }, column.label),
            el('td', {}, column.to || 'Left out'),
            el('td', { class: 'import-count' }, String(column.inFile)),
            el('td', { class: 'import-count' }, column.to ? String(column.landed) : '—')))))),
    );

  document.body.append(dialog);
  forms.add(dialog);
  dialog.showModal();
  drawChoose();
  return dialog.querySelector('#import-choose-files')?.focus();
}
