// Check links: a list of everything that points at a record that's in the Trash or gone for good, and what can be done about each.
import { el } from './dom.js';
import { openRecordPicker } from './record-picker.js';

function whereIs(link) {
  if (link.sourceKind === 'chapter') return link.context ? `Chapter in ${link.context}` : 'Chapter';
  const part = { field: link.fieldName, notes: 'Notes', printNotes: 'Notes for print' }[link.part];
  return [link.context, part].filter(Boolean).join(' · ');
}

function whatIsWrong(link) {
  const words = link.words ? `“${link.words}”` : 'A link';
  const times = link.places > 1 ? `, in ${link.places} places,` : '';
  if (link.state === 'gone') return `${words}${times} points at a record that’s gone for good.`;
  const kind = link.kindTrashed ? `, with its kind “${link.kindTrashed}”` : '';
  return `${words}${times} points at “${link.targetTitle}”, which is in the Trash${kind}.`;
}

export async function openCheckLinks({ api, onBefore, onChanged, onOpen }) {
  const status = el('p', { id: 'links-status', class: 'quiet-note', role: 'status' }, 'Reading every page…');
  const problem = el('p', { class: 'dialog-error', role: 'alert', hidden: true });
  const list = el('ul', { id: 'links-list', class: 'links-list' });
  const dialog = el(
    'dialog',
    { id: 'check-links', class: 'dialog wide', 'aria-label': 'Check links' },
    el('h2', {}, 'Check links'),
    el('p', { class: 'quiet-note' }, 'Links to records, from @ and from link fields. Web addresses aren’t visited.'),
    status,
    problem,
    list,
    el('div', { class: 'dialog-actions' }, el('button', { id: 'links-close', type: 'button', onclick: () => dialog.close() }, 'Close')),
  );
  dialog.addEventListener('close', () => dialog.remove());

  const attempt = async (work) => {
    problem.hidden = true;
    try {
      await work();
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
  };

  const fix = (link, action, to) => attempt(async () => {
    let confirmLocked = false;
    if (link.locked && action !== 'restore') {
      if (!window.confirm(`“${link.sourceTitle}” is under canon lock. Change it anyway?`)) return;
      confirmLocked = true;
    }
    await onBefore();
    await api.fixLink({ action, sourceId: link.sourceId, part: link.part, fieldId: link.fieldId, targetId: link.targetId, to, confirmLocked });
    await onChanged();
    await load();
  });

  const row = (link) => {
    const point = el('button', { type: 'button', class: 'link-point' }, 'Point it somewhere else');
    point.addEventListener('click', () => {
      openRecordPicker({
        api,
        anchor: point,
        typeId: link.to || null,
        typeTitle: '',
        exclude: [link.sourceId, link.targetId],
        onPick: (entry) => fix(link, 'point', entry.id),
        onError: (text) => {
          problem.textContent = text;
          problem.hidden = false;
        },
      });
      // Under the row's buttons, with room for the names that arrive a moment later.
      setTimeout(() => point.closest('.link-row').querySelector('.record-picker')?.scrollIntoView({ block: 'nearest' }), 200);
    });
    return el(
      'li',
      { class: 'link-row', dataset: { source: link.sourceId, target: link.targetId, part: link.part, state: link.state } },
      el('strong', {}, link.sourceTitle || 'Untitled'),
      el('span', { class: 'search-where' }, whereIs(link)),
      el('p', {}, whatIsWrong(link)),
      el(
        'div',
        { class: 'link-actions' },
        el('button', { type: 'button', class: 'link-open', onclick: () => {
          dialog.close();
          onOpen(link);
        } }, 'Open the page'),
        link.state === 'trash' ? el('button', { type: 'button', class: 'link-restore', onclick: () => fix(link, 'restore') }, link.kindTrashed ? 'Put it and its kind back' : 'Put the record back') : null,
        point,
        el('button', { type: 'button', class: 'link-drop', onclick: () => fix(link, 'drop') }, link.part === 'field' ? 'Drop the link' : 'Drop the link, keep the words'),
      ),
    );
  };

  async function load() {
    const { broken } = await api.checkLinks();
    status.textContent = !broken.length ? 'Every link points at something.' : broken.length === 1 ? '1 link points at nothing.' : `${broken.length} links point at nothing.`;
    list.replaceChildren(...broken.map(row));
  }

  document.body.append(dialog);
  dialog.showModal();
  await attempt(load);
}
