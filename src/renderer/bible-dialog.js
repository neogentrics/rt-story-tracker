// File, This Project, Universe Bible: choose what goes in, then save one file with everything that is canon.
import { el } from './dom.js';

export async function openBible({ api, onError }) {
  if (document.getElementById('bible')) return;
  const choices = await api.bibleChoices();
  if (document.getElementById('bible')) return;
  const tick = (id, words, checked = true, value = null) => el('label', { class: 'check' }, el('input', { type: 'checkbox', id, checked, value }), ` ${words}`);
  const kinds = choices.map((kind) => tick(`bible-kind-${kind.id}`, `${kind.title} (${kind.count})`, true, kind.id));
  const unfrozen = choices.reduce((sum, kind) => sum + kind.unfrozen, 0);
  const status = el('p', { id: 'bible-status', class: 'quiet-note', role: 'status' });
  const save = el('button', { type: 'button', id: 'bible-save', class: 'big-btn' }, 'Save the file…');
  const dialog = el('dialog', { id: 'bible', class: 'dialog', 'aria-labelledby': 'bible-heading' });
  const books = tick('bible-books', 'Series and books');
  const calendar = tick('bible-calendar', 'Your calendar');
  const timeline = tick('bible-timeline', 'Timeline');
  const drafts = unfrozen ? tick('bible-drafts', `Records never frozen (${unfrozen}), marked as drafts`) : null;
  const on = (label) => label?.querySelector('input').checked ?? true;
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      const made = await api.saveBible({
        kinds: kinds.map((label) => label.querySelector('input')).filter((box) => box.checked).map((box) => box.value),
        books: on(books),
        calendar: on(calendar),
        timeline: on(timeline),
        drafts: on(drafts),
      });
      if (made) {
        const left = made.skipped ? ` ${made.skipped} never frozen, left out.` : '';
        status.textContent = `Saved, with ${made.records} ${made.records === 1 ? 'record' : 'records'}.${left}`;
      }
    } catch (error) {
      onError(error.message);
    }
    save.disabled = false;
  });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.append(
    el('h2', { id: 'bible-heading' }, 'Universe Bible'),
    el('p', {}, 'One file with what your records say about your world, to give to Gemini or anything else that only reads files. Author-only notes and fields are never in it. Anyone who has the file can read it.'),
    el('div', { class: 'checks', role: 'group', 'aria-label': 'What goes in' }, books, calendar, timeline, ...kinds, drafts),
    status,
    el('div', { class: 'dialog-actions' }, el('form', { method: 'dialog' }, el('button', { id: 'bible-close' }, 'Close')), save),
  );
  document.body.append(dialog);
  dialog.showModal();
}
