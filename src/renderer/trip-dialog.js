// What came back from RT Markdown Reader, one change at a time (3.16.2). Nothing is changed until Apply, and every change
// needs an answer. A change that would cost something (both sides edited it, or formatting would go) is left unanswered.
import { el } from './dom.js';
import { differences } from './history.js';

export async function openTripDialog({ api, chapterId, onApplied, onError }) {
  document.getElementById('trip-dialog')?.remove();
  const review = await api.tripReview(chapterId);
  const choices = {};
  const apply = el('button', { id: 'trip-apply', type: 'button', class: 'primary' }, review.changes.length ? 'Apply' : 'Done');
  const ready = () => { apply.disabled = review.changes.some((change) => typeof choices[change.id] !== 'boolean'); };

  const rows = review.changes.map((change) => {
    const careful = change.both || change.loses;
    if (!careful) choices[change.id] = true;
    const pick = (value, label) => el('label', {}, el('input', {
      type: 'radio',
      name: `trip-${change.id}`,
      value: value ? 'take' : 'keep',
      ...(choices[change.id] === value ? { checked: 'checked' } : {}),
      onchange: () => { choices[change.id] = value; ready(); },
    }), ` ${label}`);
    const notes = [
      change.both ? 'You changed this here too since you sent it.' : null,
      change.loses ? 'Taking it removes comments, colours, alignment or record links from this place.' : null,
    ].filter(Boolean);
    return el('section', { class: 'trip-change' },
      el('h3', {}, `Change ${change.id}: paragraph ${change.paragraph}${change.after ? `, after “…${change.after}”` : ''}`),
      el('div', { class: 'trip-diff' }, ...differences(change.yours, change.theirs)),
      ...notes.map((note) => el('p', { class: 'trip-warning' }, note)),
      el('div', { class: 'trip-pick' }, pick(true, 'Take the Reader’s'), pick(false, 'Keep what’s here')));
  });

  const later = el('button', { id: 'trip-later', type: 'button' }, 'Later');
  const discard = el('button', { id: 'trip-discard', type: 'button' }, 'Discard What Came Back');
  const dialog = el('dialog', { id: 'trip-dialog', class: 'dialog trip-dialog', 'aria-label': 'Changes from RT Markdown Reader' },
    el('h2', {}, `Changes to “${review.title}”`),
    el('p', {}, review.changes.length
      ? 'Struck-through words are what’s here now; underlined words are from RT Markdown Reader. The chapter as it is now is kept in Earlier Versions.'
      : 'What came back is the same as what’s here. There’s nothing to change.'),
    el('div', { class: 'trip-changes' }, ...rows),
    el('div', { class: 'dialog-actions' }, ...(review.changes.length ? [discard] : []), later, apply));

  const finish = async (answer) => {
    try {
      const result = await api.tripFinish({ chapterId, choices: answer, sign: review.sign });
      dialog.close();
      // The chapter changed while this was open: work it out again.
      if (result.stale) await openTripDialog({ api, chapterId, onApplied, onError });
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
