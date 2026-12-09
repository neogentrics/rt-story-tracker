// Link all: one question, then each Recon Towers app that's on this computer is opened in turn and the person clicks Link in it, and
// a list at the end of what happened. The rules and the words are in ../main/core/link-all/link-all.js, which every Recon app
// shares, so they're the same in each. Nothing here chooses an app or starts one: the app does, and this only shows it.
import { WORDS } from '../main/core/link-all/link-all.js';
import { el } from './dom.js';

// Shows the question (and, on yes, the steps and the list) and gives back when the window is closed. `asked` is true when this is the
// start-up question, where closing it any way but Link all is a no that's remembered. From the Apps panel nothing is remembered by
// leaving.
export function openLinkAll(api, state, { asked = false, onDone = () => {} } = {}) {
  document.getElementById('link-all-dialog')?.remove();
  const names = state.list.map((app) => app.name);
  const body = el('div', { class: 'link-all-body' });
  const actions = el('div', { class: 'dialog-actions' });
  const dialog = el('dialog', { id: 'link-all-dialog', class: 'dialog link-all', 'aria-label': WORDS.question }, el('h2', {}, WORDS.question), body, actions);
  let going = false;
  let answered = false;

  const finish = () => {
    if (asked && !answered && !going) api.linkAllAnswer('no').catch(() => {});
    answered = true;
  };
  // A window that's being asked something can't be dismissed by Escape half way: it's the Stop button that stops.
  dialog.addEventListener('cancel', (event) => {
    if (going) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    finish();
    dialog.remove();
    onDone();
  });

  const question = () => {
    body.replaceChildren(...WORDS.detail(names, { turnsOn: state.turnsOn }).split('\n\n').map((text) => el('p', {}, text)));
    if (state.needUpdate.length) body.append(el('p', { class: 'quiet-note' }, `Not offered, because they need an update to link: ${state.needUpdate.map((app) => app.name).join(', ')}.`));
    actions.replaceChildren(
      el('button', { id: 'link-all-no', type: 'button', onclick: () => dialog.close() }, WORDS.no),
      el('button', { id: 'link-all-yes', type: 'button', class: 'primary', onclick: begin }, WORDS.yes),
    );
  };

  const rows = new Map();
  const mark = (id, text) => {
    const row = rows.get(id);
    if (row) row.querySelector('.link-all-state').textContent = text;
  };

  async function begin() {
    going = true;
    answered = true;
    const head = el('p', { id: 'link-all-step', class: 'link-all-step', role: 'status' }, WORDS.opening(names[0] ?? ''));
    const list = el('ol', { id: 'link-all-list', class: 'link-all-list' });
    for (const app of state.list) {
      const row = el('li', { dataset: { app: app.id } }, el('strong', {}, app.name), el('span', { class: 'link-all-state' }, ' · waiting'));
      rows.set(app.id, row);
      list.append(row);
    }
    body.replaceChildren(head, list);
    const stop = el('button', { id: 'link-all-stop', type: 'button', onclick: () => {
      stop.disabled = true;
      head.textContent = 'Stopping after the app being asked now…';
      api.linkAllStop().catch(() => {});
    } }, 'Stop');
    actions.replaceChildren(stop);
    api.onLinkAllStep((step) => {
      if (!dialog.isConnected || !going) return;
      if (step.step === 'opening') mark(step.id, ' · opening');
      if (step.step === 'asking') mark(step.id, ' · click Link in it');
      if (step.step === 'done') mark(step.id, ` · ${step.result === 'linked' ? 'linked' : 'not linked'}`);
      if (step.step !== 'done' && !stop.disabled) head.textContent = `${step.at + 1} of ${step.total}. ${step.text}`;
    });
    try {
      const done = await api.linkAllStart();
      going = false;
      results(done);
    } catch (error) {
      going = false;
      body.replaceChildren(el('p', { class: 'dialog-error', role: 'alert' }, error.message));
      actions.replaceChildren(el('button', { id: 'link-all-done', type: 'button', class: 'primary', onclick: () => dialog.close() }, 'Done'));
    }
  }

  function results({ results: list, needUpdate }) {
    const linked = list.filter((one) => one.result === 'linked').length;
    body.replaceChildren(
      el('p', { id: 'link-all-summary', class: 'link-all-step', role: 'status' }, list.length ? `${linked} of ${list.length} linked.` : 'There was nothing to link.'),
      el('ul', { id: 'link-all-results', class: 'link-all-list' }, ...list.map((one) => el('li', { dataset: { app: one.id, result: one.result } }, WORDS[one.result](one.name)))),
      needUpdate.length ? el('p', { class: 'quiet-note' }, `${needUpdate.map((app) => app.name).join(', ')} ${needUpdate.length === 1 ? 'needs' : 'need'} an update before it can be linked.`) : null,
      el('p', { class: 'quiet-note' }, 'The Recon Towers apps panel has Link all again if you want to try the rest, and Remove beside any app to undo a link.'),
    );
    actions.replaceChildren(el('button', { id: 'link-all-done', type: 'button', class: 'primary', onclick: () => dialog.close() }, 'Done'));
    dialog.querySelector('#link-all-done')?.focus();
  }

  question();
  document.body.append(dialog);
  dialog.showModal();
}

// At start-up. Asks only if the app says to, and gives back when the person has dealt with it, so the next thing waits.
export async function offerLinkAll(api) {
  // Never over a lock screen or a window that's already open.
  if (document.querySelector('#lock-screen, dialog[open]')) return;
  let state;
  try {
    state = await api.linkAllOffer();
  } catch {
    return;
  }
  if (!state?.offer) return;
  await new Promise((resolve) => { openLinkAll(api, state, { asked: true, onDone: resolve }); });
}
