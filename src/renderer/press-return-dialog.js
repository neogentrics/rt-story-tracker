// What RT Press sent back, one change at a time, chapter by chapter. Nothing is changed until Apply, and every change needs an
// answer. A change that would cost something (changed here too, or looks would go) is left unanswered.
import { el } from './dom.js';
import { differences } from './history.js';

export async function openPressReturnDialog({ api, bookId, onApplied, onError }) {
  if (document.querySelector('dialog[open]:not(#press-return-dialog)')) return;
  document.getElementById('press-return-dialog')?.remove();
  const review = await api.pressReview(bookId);
  const choices = {};
  const apply = el('button', { id: 'press-apply', type: 'button', class: 'primary' }, review.changes.length ? 'Apply' : 'Done');
  const ready = () => { apply.disabled = review.changes.some((change) => typeof choices[change.key] !== 'boolean'); };

  const rows = review.changes.map((change) => {
    if (!change.both && !change.loses) choices[change.key] = true;
    const pick = (value, label) => el('label', {}, el('input', {
      type: 'radio',
      name: `press-${change.key}`,
      value: value ? 'take' : 'keep',
      ...(choices[change.key] === value ? { checked: 'checked' } : {}),
      onchange: () => { choices[change.key] = value; ready(); },
    }), ` ${label}`);
    const notes = [
      change.both ? 'You changed this here too since you sent it.' : null,
      change.loses ? 'Taking it removes comments, colours, alignment or record links from this place.' : null,
    ].filter(Boolean);
    return el('section', { class: 'trip-change' },
      el('h3', {}, change.title ? `${change.chapter}: its title` : `${change.chapter}: paragraph ${change.paragraph}`),
      el('div', { class: 'trip-diff' }, ...differences(change.yours, change.theirs)),
      ...notes.map((note) => el('p', { class: 'trip-warning' }, note)),
      el('div', { class: 'trip-pick' }, pick(true, 'Take Press’s'), pick(false, 'Keep what’s here')));
  });

  const later = el('button', { id: 'press-later', type: 'button' }, 'Later');
  const discard = el('button', { id: 'press-discard', type: 'button' }, 'Discard What Came Back');
  const dialog = el('dialog', { id: 'press-return-dialog', class: 'dialog trip-dialog', 'aria-label': 'Changes from RT Press' },
    el('h2', {}, `RT Press sent “${review.title}” back`),
    review.note ? el('p', { class: 'press-note' }, `Your note: ${review.note}`) : null,
    el('p', {}, review.changes.length
      ? 'Struck-through words are what’s here now; underlined words are from RT Press. Each chapter as it is now is kept in Earlier Versions.'
      : 'No words came back changed.'),
    review.missing ? el('p', { class: 'trip-warning' }, `${review.missing} changed in RT Press ${review.missing === 1 ? 'is' : 'are'} no longer in this book.`) : null,
    review.takenOut ? el('p', { class: 'trip-warning' }, `Tables or pictures taken out in RT Press: ${review.takenOut}. They’re still here; take them out yourself if you want that.`) : null,
    el('div', { class: 'trip-changes' }, ...rows),
    el('div', { class: 'dialog-actions' }, ...(review.changes.length ? [discard] : []), later, apply));

  const finish = async (answer) => {
    try {
      const result = await api.pressFinish({ bookId, choices: answer, sign: review.sign });
      dialog.close();
      // A chapter changed while this was open: work it out again.
      if (result.stale) await openPressReturnDialog({ api, bookId, onApplied, onError });
      else if (result.changed) await onApplied(result.outline);
    } catch (error) {
      dialog.close();
      onError(error.message);
    }
  };
  apply.addEventListener('click', () => finish(choices));
  later.addEventListener('click', () => dialog.close());
  discard.addEventListener('click', () => {
    if (discard.dataset.sure) finish(null);
    else { discard.dataset.sure = 'yes'; discard.textContent = 'Discard: Click Again'; }
  });
  dialog.addEventListener('close', () => dialog.remove());
  ready();
  document.body.append(dialog);
  dialog.showModal();
}
