// Export for RT Press asks first whether the file should have a password. A password is typed here, twice, and goes to the app
// once, to seal the file. It isn't kept: not in a setting, not in storage, not in a message. The fields are emptied as soon as the
// file is written or the window closes. (The app checks it again; what makes a password unusable is decided there.)
import { WORDS } from '../shared/rtbook-words.js';
import { el, fill } from './dom.js';

// Resolves with what the app saved ({ file, size, protected }), or null when the author cancelled. An error from the app (an
// empty password, a book that can't be sent) is shown in the window, which stays open for another try.
export function openRtbookExport({ api, book }) {
  document.getElementById('rtbook-protect')?.remove();
  return new Promise((resolve) => {
    const dialog = el('dialog', { id: 'rtbook-protect', class: 'dialog', 'aria-labelledby': 'rtbook-protect-title' });
    let result = null;
    let fields = [];
    let working = false;
    const scrub = () => fields.forEach((field) => { field.value = ''; });
    // Escape while the file is being made would hide the answer to a file that is still being written.
    dialog.addEventListener('cancel', (event) => { if (working) event.preventDefault(); });
    dialog.addEventListener('close', () => {
      scrub();
      dialog.remove();
      resolve(result);
    });
    const cancel = el('button', { id: 'rtbook-cancel', type: 'button', onclick: () => dialog.close() }, 'Cancel');

    const problem = el('p', { id: 'rtbook-error', class: 'lock-error', role: 'alert', hidden: true });
    const showProblem = (text) => { problem.textContent = text; problem.hidden = !text; };

    async function send(input, busy) {
      showProblem('');
      busy(true);
      working = true;
      try {
        result = await api.exportRtbook({ id: book.id, ...input });
        working = false;
        dialog.close();
      } catch (error) {
        working = false;
        showProblem(error.message);
        busy(false);
      }
    }

    function ask() {
      fields = [];
      showProblem('');
      fill(
        dialog,
        el('h2', { id: 'rtbook-protect-title' }, WORDS.ask),
        el('p', { class: 'quiet-note' }, WORDS.askNote(book.title)),
        el('section', {}, protect, el('p', { class: 'quiet-note' }, WORDS.protectNote)),
        el('section', {}, plain, el('p', { class: 'quiet-note' }, WORDS.plainNote)),
        problem,
        el('div', { class: 'dialog-actions' }, cancel),
      );
    }

    const protect = el('button', { id: 'rtbook-yes', type: 'button', class: 'primary', onclick: () => askPassword() }, WORDS.protectButton);
    const plain = el('button', {
      id: 'rtbook-no',
      type: 'button',
      onclick: () => send({ protect: false }, (on) => { plain.disabled = on; protect.disabled = on; cancel.disabled = on; }),
    }, WORDS.plainButton);

    function askPassword() {
      const first = el('input', { id: 'rtbook-password', type: 'password', autocomplete: 'off', spellcheck: 'false' });
      const second = el('input', { id: 'rtbook-password-again', type: 'password', autocomplete: 'off', spellcheck: 'false' });
      fields = [first, second];
      showProblem('');
      const save = el('button', { id: 'rtbook-save', type: 'submit', class: 'primary' }, WORDS.saveButton);
      const back = el('button', { id: 'rtbook-back', type: 'button', onclick: ask }, 'Back');
      const busy = (on) => {
        save.disabled = on;
        back.disabled = on;
        cancel.disabled = on;
        save.textContent = on ? WORDS.sealing : WORDS.saveButton;
      };
      fill(
        dialog,
        el('h2', { id: 'rtbook-protect-title' }, WORDS.passwordTitle),
        ...WORDS.passwordNotes.map((note) => el('p', { class: 'quiet-note' }, note)),
        el('form', {
          onsubmit: (event) => {
            event.preventDefault();
            if (first.value !== second.value) {
              showProblem(WORDS.mismatch);
              return;
            }
            send({ protect: true, password: first.value }, busy);
          },
        },
        el('label', { class: 'field' }, el('span', {}, WORDS.passwordLabel), first),
        el('label', { class: 'field' }, el('span', {}, WORDS.againLabel), second),
        problem,
        el('div', { class: 'dialog-actions' }, back, cancel, save)),
      );
      first.focus();
    }

    ask();
    document.body.append(dialog);
    dialog.showModal();
    protect.focus();
  });
}
