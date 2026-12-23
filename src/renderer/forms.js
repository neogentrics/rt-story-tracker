// A dialog with something typed in it asks before Esc, Cancel or Close throws it away. The watching is the shared part
// (recon-core close-guard/forms.js). The question, and its words, are this app's.
import { guardForms } from '../main/core/close-guard/forms.js';
import { el } from './dom.js';

function askToDiscard() {
  return new Promise((resolve) => {
    let discard = false;
    const dialog = el(
      'dialog',
      { id: 'discard-typed', class: 'dialog', 'aria-labelledby': 'discard-typed-title' },
      el('h2', { id: 'discard-typed-title' }, 'Discard your changes?'),
      el('p', {}, 'They haven’t been saved.'),
      el(
        'div',
        { class: 'dialog-actions' },
        el('button', { id: 'discard-typed-yes', type: 'button', onclick: () => { discard = true; dialog.close(); } }, 'Discard'),
        el('button', { id: 'discard-typed-no', type: 'button', class: 'primary', autofocus: true, onclick: () => dialog.close() }, 'Keep editing'),
      ),
    );
    dialog.addEventListener('close', () => { dialog.remove(); resolve(discard); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export const forms = guardForms({ ask: askToDiscard });
