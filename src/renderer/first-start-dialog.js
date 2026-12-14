// The first-start question: "Have you used RT Story Tracker before?", asked before the Tutorial and before anything else. The words
// are the shared book-folder piece's (the question and "Where is the book folder you were working in?" come through the app) and
// ../shared/first-start-words.js. The app checks everything again: this only shows it. Nothing here asks for a password.
import { WORDS } from '../shared/first-start-words.js';
import { el, fill } from './dom.js';

const when = (iso) => (iso ? new Date(iso).toLocaleString() : '');

// Shows the question and gives back when the window is closed: { answer: 'yes' | 'no' | 'skip', brought }. `brought` is the id of a
// copy the person asked to bring in, which the app then opens the way File, Open does. Closing the window any way at all is Skip,
// which counts as No.
export function askFirstStart({ api, state }) {
  document.getElementById('first-start')?.remove();
  return new Promise((resolve) => {
    const dialog = el('dialog', { id: 'first-start', class: 'dialog first-start', 'aria-labelledby': 'first-start-title' });
    let answer = '';
    let brought = null;
    const send = async (given) => {
      if (answer) return answer;
      answer = given;
      try {
        await api.firstStartAnswer(given);
      } catch {
        // Not being able to keep the answer is no reason to stop someone.
      }
      return answer;
    };
    dialog.addEventListener('close', async () => {
      // Escape, or any way of closing that isn't an answer, counts as No.
      await send('skip');
      dialog.remove();
      resolve({ answer, brought });
    });
    document.body.append(dialog);

    const problem = el('p', { id: 'first-start-error', class: 'lock-error', role: 'alert', hidden: true });
    const say = (text) => { problem.textContent = text; problem.hidden = !text; };
    const note = (text, id) => el('p', { class: 'quiet-note', ...(id ? { id } : {}) }, text);
    const heading = (text) => el('h2', { id: 'first-start-title' }, text);
    const later = () => el('button', { id: 'first-start-later', type: 'button', onclick: () => dialog.close() }, WORDS.notNow);
    const attempt = (work) => async () => {
      say('');
      try {
        await work();
      } catch (error) {
        say(error.message);
      }
    };

    function question() {
      fill(
        dialog,
        heading(state.question),
        el('div', { class: 'dialog-actions' },
          el('button', { id: 'first-start-skip', type: 'button', class: 'link', onclick: () => dialog.close() }, 'Skip'),
          el('button', { id: 'first-start-no', type: 'button', onclick: async () => { await send('no'); dialog.close(); } }, state.answers[1].label),
          el('button', { id: 'first-start-yes', type: 'button', class: 'primary', onclick: async () => { await send('yes'); where(); } }, state.answers[0].label)),
      );
    }

    // Yes: where is the folder.
    function where() {
      fill(
        dialog,
        heading(state.after.yes),
        note(WORDS.chooseNote),
        problem,
        el('div', { class: 'dialog-actions' }, later(), chooseButton(WORDS.chooseFolder)),
      );
    }

    function chooseButton(label) {
      return el('button', { id: 'first-start-choose', type: 'button', class: 'primary', onclick: attempt(async () => {
        const found = await api.firstStartChoose();
        if (found) found.ok ? seen(found) : cant(found);
      }) }, label);
    }

    // A folder that can't be used: what the app said, word for word.
    function cant(found) {
      fill(
        dialog,
        heading(WORDS.cantUse),
        el('p', { id: 'first-start-words' }, found.words),
        problem,
        el('div', { class: 'dialog-actions' }, later(), chooseButton(WORDS.tryAnother)),
      );
    }

    // What was found and what is missing, the copies that can be brought in and the loose files that can be sorted.
    function seen(found, report = '') {
      const copies = found.copies.length
        ? el('div', { id: 'first-start-copies' },
          el('h3', {}, WORDS.copiesTitle),
          note(WORDS.copiesNote),
          el('ul', { class: 'first-start-list' }, found.copies.map((copy) => el('li', { dataset: { device: copy.deviceId } },
            el('span', {}, `${copy.words}${copy.modified ? ` · ${when(copy.modified)}` : ''}`),
            copy.ready ? el('button', { type: 'button', class: 'first-start-bring', onclick: () => { brought = copy.deviceId; dialog.close(); } }, WORDS.bring) : null))))
        : note(WORDS.noCopies, 'first-start-no-copies');
      const sort = found.askToSort && !report
        ? el('div', { id: 'first-start-sort-ask' },
          el('p', {}, found.sortQuestion),
          el('div', { class: 'dialog-actions' },
            el('button', { id: 'first-start-sort-no', type: 'button', onclick: () => seen(found, WORDS.sortDeclined) }, WORDS.sortNo),
            el('button', { id: 'first-start-sort-yes', type: 'button', class: 'primary', onclick: attempt(() => sorting(found)) }, WORDS.sortYes)))
        : null;
      fill(
        dialog,
        heading(found.title),
        el('p', { id: 'first-start-words' }, found.words),
        copies,
        sort,
        report ? el('p', { id: 'first-start-report', role: 'status' }, report) : null,
        problem,
        el('div', { class: 'dialog-actions' }, el('button', { id: 'first-start-done', type: 'button', class: 'primary', onclick: () => dialog.close() }, WORDS.done)),
      );
    }

    // After the yes to sorting: what each file is, and what would move. Nothing moves until Move these files.
    async function sorting(found) {
      const kinds = Object.fromEntries(found.loose.map((file) => [file.name, file.kind]));
      const list = el('ul', { id: 'first-start-plan', class: 'first-start-list' });
      const left = el('p', { id: 'first-start-left', class: 'quiet-note' });
      const go = el('button', { id: 'first-start-sort-go', type: 'button', class: 'primary', disabled: true }, WORDS.sortGo);
      const refresh = attempt(async () => {
        const plan = await api.firstStartPlan(kinds);
        fill(list, plan.show.length ? plan.show.map((move) => el('li', {}, move.words)) : el('li', {}, WORDS.sortNothing));
        left.textContent = plan.left.length ? `${WORDS.sortLeft} ${plan.left.join(', ')}` : '';
        go.disabled = plan.show.length === 0;
      });
      go.addEventListener('click', attempt(async () => {
        go.disabled = true;
        const done = await api.firstStartSort({ kinds, confirmed: true });
        const lines = [done.moved.length ? WORDS.moved(done.moved.length) : done.words];
        for (const item of done.skipped) lines.push(item.words || WORDS.leftWhere(item.name, item.reason));
        for (const item of done.failed) lines.push(WORDS.leftWhere(item.name, item.reason));
        seen({ ...found, askToSort: false, loose: [] }, lines.join(' '));
      }));
      fill(
        dialog,
        heading(WORDS.sortPlanTitle),
        note(WORDS.sortKinds),
        el('ul', { class: 'first-start-list' }, found.loose.map((file) => el('li', {},
          el('span', { class: 'first-start-file' }, file.name),
          el('select', { 'aria-label': `What ${file.name} is`, dataset: { file: file.name }, onchange: (event) => { kinds[file.name] = event.target.value; refresh(); } },
            Object.entries(WORDS.kinds).map(([id, label]) => el('option', { value: id, selected: id === file.kind }, label)))))),
        list,
        left,
        problem,
        el('div', { class: 'dialog-actions' },
          el('button', { id: 'first-start-sort-cancel', type: 'button', onclick: () => seen(found, WORDS.sortDeclined) }, WORDS.sortCancel),
          go),
      );
      await refresh();
    }

    question();
    dialog.showModal();
  });
}

// The one offer of a book folder, once the first book has a password. `onOpen` opens the Book folder window. It is said once, and
// whichever way it is closed, it does not come back.
export function offerBookFolder({ onOpen }) {
  if (document.querySelector('dialog[open], #lock-screen')) return Promise.resolve(false);
  return new Promise((resolve) => {
    const dialog = el('dialog', { id: 'first-start-keep', class: 'dialog first-start', 'aria-labelledby': 'first-start-keep-title' },
      el('h2', { id: 'first-start-keep-title' }, WORDS.keepTitle),
      el('p', {}, WORDS.keepText),
      el('div', { class: 'dialog-actions' },
        el('button', { id: 'first-start-keep-no', type: 'button', onclick: () => dialog.close() }, WORDS.keepNo),
        el('button', { id: 'first-start-keep-yes', type: 'button', class: 'primary', onclick: () => { opened = true; dialog.close(); } }, WORDS.keepYes)));
    let opened = false;
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (opened) onOpen();
      resolve(opened);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
