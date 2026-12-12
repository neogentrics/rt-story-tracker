// The Book folder window: turning a book folder on or off, saving a copy now, and what another computer has saved. The app checks
// everything again (src/main/book-folder.js). The password is typed here and goes to the app once per action; the field is emptied
// when the window closes.
import { WORDS } from '../shared/book-folder-words.js';
import { el, fill } from './dom.js';

const when = (iso) => (iso ? new Date(iso).toLocaleString() : '');

// `onSecurity` opens Password and Lock, the app's own way of setting a password. `onReopen` is given the book when another computer's
// copy has replaced this one, so the window can show it.
export async function openBookFolder({ api, onSecurity, onReopen, onError }) {
  document.getElementById('book-folder')?.remove();
  const dialog = el('dialog', { id: 'book-folder', class: 'dialog', 'aria-labelledby': 'book-folder-title' });
  let password = null;
  dialog.addEventListener('close', () => {
    if (password) password.value = '';
    dialog.remove();
  });
  document.body.append(dialog);

  const problem = el('p', { id: 'book-folder-error', class: 'lock-error', role: 'alert', hidden: true });
  const say = (text) => { problem.textContent = text; problem.hidden = !text; };
  const heading = (text) => el('h2', { id: 'book-folder-title' }, text);
  const note = (text, id) => el('p', { class: 'quiet-note', ...(id ? { id } : {}) }, text);
  const close = el('button', { id: 'book-folder-close', type: 'button', onclick: () => dialog.close() }, 'Close');
  // A button that does its work and, if the app refuses, says why in the window and stays.
  const act = (button, work) => async () => {
    say('');
    button.disabled = true;
    try {
      await work();
    } catch (error) {
      say(error.message);
    } finally {
      button.disabled = false;
    }
  };

  async function show() {
    const status = await api.bookFolderStatus();
    if (!status.hasPassword) return showNeedPassword();
    if (status.on && status.lost) return showLost(status);
    return status.on ? showOn(status) : showOff(status);
  }

  function showNeedPassword() {
    password = null;
    fill(
      dialog,
      heading(WORDS.title),
      note(WORDS.intro),
      el('h3', {}, WORDS.needPasswordTitle),
      note(WORDS.needPassword, 'book-folder-need-password'),
      el('div', { class: 'dialog-actions' }, close, el('button', { id: 'book-folder-set-password', type: 'button', class: 'primary', onclick: () => { dialog.close(); onSecurity?.(); } }, WORDS.setPassword)),
    );
  }

  function showOff(status) {
    password = el('input', { id: 'book-folder-password', type: 'password', autocomplete: 'off', spellcheck: 'false' });
    const book = status.books.length
      ? el('label', { class: 'field' }, el('span', {}, WORDS.chooseBook), el('select', { id: 'book-folder-book' }, status.books.map((item) => el('option', { value: item.id }, item.title))))
      : null;
    const chosen = () => ({ password: password.value, rtbookId: book?.querySelector('select').value ?? '' });
    const make = el('button', { id: 'book-folder-new', type: 'button', class: 'primary' }, WORDS.makeNew);
    const pick = el('button', { id: 'book-folder-existing', type: 'button' }, WORDS.useExisting);
    make.addEventListener('click', act(make, async () => {
      const done = await api.bookFolderMakeNew(chosen());
      if (done) await show();
    }));
    pick.addEventListener('click', act(pick, async () => {
      const found = await api.bookFolderPick(chosen());
      if (found) showFound(found, status);
    }));
    fill(
      dialog,
      heading(WORDS.title),
      status.notice ? note(status.notice, 'book-folder-notice') : null,
      note(WORDS.intro),
      note(WORDS.copies),
      note(WORDS.titleNote),
      note(WORDS.bookFileAlways),
      el('label', { class: 'field' }, el('span', {}, WORDS.passwordLabel), password),
      note(WORDS.passwordNote),
      book,
      book ? note(WORDS.chooseBookNote) : null,
      problem,
      el('div', { class: 'dialog-actions' }, close, pick, make),
    );
    password.focus();
  }

  // What was found in a folder the person chose, and a clear yes before anything is used or made.
  function showFound(found, status) {
    const use = el('button', { id: 'book-folder-use', type: 'button', class: 'primary' }, found.kind === 'no_marker' ? WORDS.makeIt : WORDS.useThis);
    use.addEventListener('click', act(use, async () => {
      const done = await api.bookFolderUse({ password: password.value, makeHere: found.kind === 'no_marker', rtbookId: status.books.length ? dialog.querySelector('#book-folder-book')?.value ?? '' : '' });
      if (done) await show();
    }));
    const usable = found.kind === 'book' || found.kind === 'no_marker';
    fill(
      dialog,
      heading(WORDS.title),
      note(found.words, 'book-folder-found'),
      problem,
      el('div', { class: 'dialog-actions' }, el('button', { id: 'book-folder-back', type: 'button', onclick: () => show().catch((error) => say(error.message)) }, 'Back'), usable ? use : close),
    );
  }

  // The folder isn't where it was: it is looked for by the book's id, in the background, and only offered. Nothing changes until yes.
  async function showLost(status) {
    password = null;
    const lost = status.lost;
    if (lost.state === 'lost') {
      await api.bookFolderFind();
      fill(dialog, heading(WORDS.lostTitle), note(WORDS.looking, 'book-folder-looking'), note(WORDS.paused), problem, el('div', { class: 'dialog-actions' }, close));
      return wait();
    }
    if (lost.state === 'looking') {
      fill(dialog, heading(WORDS.lostTitle), note(WORDS.looking, 'book-folder-looking'), note(WORDS.paused), problem, el('div', { class: 'dialog-actions' }, close));
      return wait();
    }
    const button = (id, label, work, primary = false) => {
      const item = el('button', { id, type: 'button', ...(primary ? { class: 'primary' } : {}) }, label);
      item.addEventListener('click', act(item, work));
      return item;
    };
    const use = (folder) => async () => {
      const done = await api.bookFolderFoundUse(folder);
      await show();
      dialog.querySelector('h2')?.after(note(done.words, 'book-folder-resumed'));
    };
    // The person's own choice, checked by the app: another book's folder is refused in plain words.
    const choose = async () => {
      const chosen = await api.bookFolderFoundChoose();
      if (!chosen) return;
      if (!chosen.ok) {
        say(chosen.words);
        return;
      }
      fill(
        dialog,
        heading(WORDS.lostTitle),
        note(chosen.words, 'book-folder-chosen'),
        problem,
        el('div', { class: 'dialog-actions' }, button('book-folder-chosen-back', 'Back', () => show()), button('book-folder-chosen-use', WORDS.useIt, use(chosen.folder), true)),
      );
    };
    const off = button('book-folder-off', WORDS.turnOff, async () => {
      const done = await api.bookFolderOff();
      fill(dialog, heading(WORDS.title), note(done.words, 'book-folder-off-done'), note(done.warning, 'book-folder-warning'), el('div', { class: 'dialog-actions' }, close));
    });
    const notNow = el('button', { id: 'book-folder-not-now', type: 'button', onclick: () => dialog.close() }, WORDS.notNowLost);
    const again = button('book-folder-look-again', WORDS.lookAgain, async () => { await api.bookFolderFind(); await show(); });
    const notes = [
      lost.syncing ? note(WORDS.syncingSkipped(lost.syncing), 'book-folder-skipped') : null,
      lost.stopped ? note(WORDS.searchStopped, 'book-folder-stopped') : null,
      note(WORDS.lookedWhere),
      note(WORDS.paused, 'book-folder-paused'),
    ];
    if (lost.state === 'one') {
      const [match] = lost.matches;
      fill(
        dialog,
        heading(WORDS.lostTitle),
        note(WORDS.foundOne(match.folder), 'book-folder-found'),
        note(WORDS.lastWritten(when(match.modified))),
        notes,
        problem,
        el('div', { class: 'dialog-actions' }, notNow, button('book-folder-found-other', WORDS.chooseAnother, choose), button('book-folder-found-use', WORDS.useIt, use(match.folder), true)),
      );
    } else if (lost.state === 'many') {
      fill(
        dialog,
        heading(WORDS.lostTitle),
        note(WORDS.foundMany, 'book-folder-found-many'),
        el('ul', { id: 'book-folder-matches', class: 'book-folder-matches' }, lost.matches.map((match) => el('li', {},
          el('span', {}, `${match.folder} · ${WORDS.lastWritten(when(match.modified))}`),
          button(`book-folder-use-${lost.matches.indexOf(match)}`, WORDS.useThisOne, use(match.folder))))),
        notes,
        problem,
        el('div', { class: 'dialog-actions' }, notNow, button('book-folder-found-other', WORDS.chooseAnother, choose)),
      );
    } else {
      fill(
        dialog,
        heading(WORDS.lostTitle),
        note(WORDS.foundNone, 'book-folder-none'),
        notes,
        problem,
        el('div', { class: 'dialog-actions' }, notNow, off, again, button('book-folder-find-choose', WORDS.chooseMyself, choose, true)),
      );
    }
  }

  // While it looks, the window asks how it is going. It stops when the window closes.
  function wait() {
    const timer = setTimeout(async () => {
      if (!dialog.isConnected) return;
      try {
        await show();
      } catch (error) {
        if (dialog.isConnected) say(error.message);
      }
    }, 400);
    dialog.addEventListener('close', () => clearTimeout(timer), { once: true });
  }

  function showOn(status) {
    password = null;
    const copy = el('button', { id: 'book-folder-copy', type: 'button', class: 'primary' }, WORDS.copyNow);
    copy.addEventListener('click', act(copy, async () => {
      const done = await api.bookFolderCopyNow();
      await show();
      if (done.problem) say(done.problem);
    }));
    const off = el('button', { id: 'book-folder-off', type: 'button' }, WORDS.turnOff);
    off.addEventListener('click', act(off, async () => {
      const done = await api.bookFolderOff();
      fill(dialog, heading(WORDS.title), note(done.words, 'book-folder-off-done'), note(done.warning, 'book-folder-warning'), el('div', { class: 'dialog-actions' }, close));
    }));
    const file = status.bookFile.state === 'done' ? WORDS.bookFileDone(when(status.bookFile.at)) : status.bookFile.state === 'none' ? WORDS.bookFileNoChapters : WORDS.bookFileWaiting;
    const others = el('section', { id: 'book-folder-others' });
    fill(
      dialog,
      heading(WORDS.title),
      status.notice ? note(status.notice) : null,
      note(WORDS.on(status.folder), 'book-folder-path'),
      note(WORDS.copies),
      note(status.lastCopy ? WORDS.lastCopy(when(status.lastCopy)) : WORDS.noCopyYet, 'book-folder-last'),
      note(file, 'book-folder-bookfile'),
      note(WORDS.bookFileAlways),
      status.problem ? note(status.problem, 'book-folder-problem') : null,
      others,
      problem,
      el('div', { class: 'dialog-actions' }, close, off, copy),
    );
    showOthers(others, status);
  }

  async function showOthers(into, status) {
    let found = [];
    try {
      found = await api.bookFolderOthers();
    } catch (error) {
      fill(into, note(error.message));
      return;
    }
    fill(into, found.filter((other) => other.state === 'syncing' || other.ask).map((other) => offer(other, status)));
  }

  function offer(other, status) {
    if (other.state === 'syncing') return note(other.words, `book-folder-syncing-${other.deviceId}`);
    const choose = (choice) => async () => {
      const done = await api.bookFolderChoose({ deviceId: other.deviceId, choice });
      if (!done) return;
      if (done.opened) {
        dialog.close();
        await onReopen?.(done.opened);
        return;
      }
      await show();
    };
    const button = (id, label, choice, primary = false) => {
      const item = el('button', { id: `book-folder-${id}`, type: 'button', ...(primary ? { class: 'primary' } : {}) }, label);
      item.addEventListener('click', act(item, choose(choice)));
      return item;
    };
    return el(
      'div',
      { class: 'book-folder-offer', id: `book-folder-offer-${other.deviceId}` },
      el('h3', {}, WORDS.otherTitle),
      note(`${other.words} ${when(other.modified)}`),
      el('div', { class: 'dialog-actions' }, button('keep-both', status.labels.keepBoth, 'keep_both'), button('keep-mine', status.labels.keepMine, 'keep_mine'), button('use-theirs', status.labels.useTheirs, 'use_theirs', true)),
    );
  }

  try {
    await show();
  } catch (error) {
    dialog.remove();
    onError?.(error.message);
    return;
  }
  dialog.showModal();
}
