// Web clips filed as chapters before 3.15.2. The author ticks which become Research records: those chapters go to the Trash, and
// the rest stay as they are. Nothing is ticked to begin with.
import { el, words } from './dom.js';

export function openFiledClips({ api, clips, onMoved, onError }) {
  document.getElementById('filed-clips')?.remove();
  const ticks = clips.map((clip) => el('input', { type: 'checkbox', value: clip.id }));
  const move = el('button', { id: 'filed-move', type: 'button', class: 'primary' });
  const all = el('input', { id: 'filed-all', type: 'checkbox' });
  const chosen = () => ticks.filter((tick) => tick.checked).map((tick) => tick.value);

  const draw = () => {
    const count = chosen().length;
    move.disabled = count === 0;
    move.textContent = count ? `Move ${count} to Research` : 'Move to Research';
    all.checked = count === clips.length;
  };
  all.addEventListener('change', () => {
    for (const tick of ticks) tick.checked = all.checked;
    draw();
  });
  for (const tick of ticks) tick.addEventListener('change', draw);

  move.addEventListener('click', async () => {
    move.disabled = true;
    try {
      const result = await api.moveClips(chosen());
      dialog.close();
      await onMoved(result);
    } catch (error) {
      dialog.close();
      onError(error.message);
    }
  });

  const row = (clip, at) =>
    el(
      'li',
      {},
      el(
        'label',
        { class: 'check filed-clip' },
        ticks[at],
        el(
          'span',
          {},
          el('span', { class: 'filed-title' }, clip.title),
          el('small', {}, [clip.book, clip.line || 'No source at the top', words(clip.words)].filter(Boolean).join(' · ')),
          clip.stays.length ? el('small', { class: 'filed-stays' }, `Its ${clip.stays.join(', and its ')} would stay with the chapter in the Trash.`) : null,
        ),
      ),
    );

  const dialog = el(
    'dialog',
    { id: 'filed-clips', class: 'dialog wide', 'aria-label': 'Filed web clips' },
    el('h2', {}, 'Filed web clips'),
    el('p', { class: 'quiet-note' }, 'Tick the ones to turn into Research records. Each ticked chapter goes to the Trash, where it waits 30 days. The rest stay as they are. Pictures that came with older clips are still with their book: move them from Files.'),
    el('label', { class: 'check' }, all, 'Tick all'),
    el('ul', { class: 'filed-list' }, clips.map(row)),
    el('div', { class: 'dialog-actions' }, el('button', { id: 'filed-close', type: 'button', onclick: () => dialog.close() }, 'Cancel'), move),
  );
  dialog.addEventListener('close', () => dialog.remove());
  draw();
  document.body.append(dialog);
  dialog.showModal();
}
