// Jot an idea: a small box that opens from anywhere in a project, takes a title and a few lines, and closes again.
import { el } from './dom.js';
import { forms } from './forms.js';

export function openJotIdea({ api, onSaved }) {
  // Another window is finished with first.
  if (document.querySelector('dialog[open]')) return;
  const title = el('input', { id: 'idea-title', type: 'text', maxlength: '500', 'aria-label': 'Title', placeholder: 'Title' });
  const text = el('textarea', { id: 'idea-text', rows: '5', maxlength: '20000', 'aria-label': 'The idea', placeholder: 'A few lines' });
  const problem = el('p', { class: 'dialog-error', role: 'alert', hidden: true });
  const save = el('button', { id: 'idea-save', type: 'submit', class: 'primary' }, 'Keep it');
  const form = el(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        save.disabled = true;
        try {
          const record = await api.jotIdea({ title: title.value, text: text.value });
          dialog.close();
          await onSaved(record);
        } catch (error) {
          problem.textContent = error.message;
          problem.hidden = false;
          save.disabled = false;
        }
      },
    },
    el('h2', {}, 'Jot an idea'),
    title,
    text,
    problem,
    el('div', { class: 'dialog-actions' }, el('button', { 'data-dismiss': true, id: 'idea-cancel', type: 'button', onclick: () => dialog.close() }, 'Cancel'), save),
  );
  const dialog = el('dialog', { id: 'jot-idea', class: 'dialog', 'aria-label': 'Jot an idea' }, form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  forms.add(dialog);
  dialog.showModal();
  title.focus();
}
