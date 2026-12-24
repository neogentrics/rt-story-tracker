// The Claude window of a project: how much Claude may do here, the suggestions waiting for an answer, and what Claude has changed,
// with a way to put each thing back.
import { GOES_TO_ANTHROPIC, LEVELS, NEVER_WITH_PASSWORD } from '../shared/claude.js';
import { el, fill } from './dom.js';
import { icon } from './icons.js';
import { differences } from './history.js';

const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// The level of the open project, with what it means under it. Preferences uses it too.
export function levelChooser({ id, level, onChoose }) {
  const says = el('p', { id: `${id}-says`, class: 'quiet-note' });
  const select = el(
    'select',
    { id, 'aria-describedby': `${id}-says`, onchange: () => onChoose(select.value) },
    LEVELS.map((one) => el('option', { value: one.id }, one.label)),
  );
  const show = (chosen) => {
    select.value = chosen;
    says.textContent = LEVELS.find((one) => one.id === chosen)?.does ?? '';
  };
  show(level);
  return { nodes: [el('label', { class: 'field' }, el('span', {}, 'In this project, Claude may'), select), says], show };
}

const WHAT = { chapter: 'Changed', record: 'Changed', 'added-chapter': 'Added this chapter', 'added-record': 'Added this record', 'added-item': 'Added this', renamed: 'Renamed', moved: 'Moved' };
const KINDS = { record: 'Record', chapter: 'Chapter', part: 'Part', book: 'Book', series: 'Series', project: 'Project', recordtype: 'Kind of record' };
const VIA = { accepted: 'A suggestion you accepted', putback: 'You put a change back', claude: '' };

const place = (entry) => [KINDS[entry.kind] ?? 'Chapter', entry.where, entry.label].filter(Boolean).join(' · ');

function compare(entry) {
  if (entry.before === undefined) return null;
  return el('div', { class: 'history-view claude-diff', tabindex: '0', role: 'group', 'aria-label': 'What changes' }, differences(entry.before || '', entry.after || ''));
}

export async function openClaude({ api, before, apply, goTo, preferences, onClosed }) {
  document.getElementById('claude-dialog')?.remove();
  const problem = el('p', { class: 'claude-problem', role: 'alert', hidden: true });
  const access = el('section', { class: 'claude-access', 'aria-label': 'Access' });
  const lists = el('div', { class: 'claude-lists' });
  const done = el('button', { id: 'claude-close', class: 'primary', onclick: () => dialog.close() }, 'Done');
  const dialog = el(
    'dialog',
    { id: 'claude-dialog', class: 'dialog wide claude-window', 'aria-labelledby': 'claude-title' },
    el('h2', { id: 'claude-title' }, 'Claude'),
    access,
    problem,
    lists,
    el('div', { class: 'dialog-actions' }, done),
  );

  const say = (text) => {
    problem.textContent = text;
    problem.hidden = !text;
  };

  // One thing at a time: a second press while the first is under way does nothing.
  let busy = false;
  async function act(work) {
    if (busy) return;
    busy = true;
    say('');
    try {
      await work();
    } catch (error) {
      say(error.message);
    } finally {
      busy = false;
    }
    await refresh();
  }

  async function accept(entry, options = {}) {
    await before();
    const result = await api.acceptSuggestion(entry.id, options);
    if (result.confirm === 'locked') {
      if (window.confirm(`“${result.title}” is under canon lock. Change it anyway?`)) await accept(entry, { ...options, confirmLocked: true });
      return;
    }
    await apply(result);
  }

  async function putBack(entry, options = {}) {
    await before();
    const result = await api.putChangeBack(entry.id, options);
    if (result.confirm === 'changed') {
      if (window.confirm(`“${result.title}” has been changed since. Put it back anyway? What’s there now is kept.`)) await putBack(entry, { ...options, anyway: true });
      return;
    }
    if (result.confirm === 'locked') {
      if (window.confirm(`“${result.title}” is under canon lock. Change it anyway?`)) await putBack(entry, { ...options, confirmLocked: true });
      return;
    }
    await apply(result);
  }

  const button = (entry, does, face, run, extra = {}) => el(
    'button',
    { type: 'button', dataset: { does }, 'aria-label': `${face}: ${entry.title}`, onclick: run, ...extra },
    face,
  );

  const goButton = (entry) => (entry.gone ? null : button(entry, 'go', 'Go to it', () => {
    dialog.close();
    goTo(entry);
  }, { class: 'quiet' }));

  const card = (entry, heading, ...rest) => el(
    'li',
    { class: 'claude-card', dataset: { id: entry.id } },
    el('div', { class: 'claude-card-head' }, el('strong', {}, entry.title), el('span', { class: 'quiet-note' }, `${place(entry)} · ${when(entry.at)}`)),
    heading ? el('p', { class: 'claude-what' }, heading) : null,
    entry.reason ? el('p', { class: 'claude-reason' }, `Claude’s reason: ${entry.reason}`) : null,
    compare(entry),
    ...rest,
  );

  const suggestionCard = (entry) => card(
    entry,
    '',
    entry.stale ? el('p', { class: 'claude-stale' }, `This can’t be accepted now. ${entry.stale}`) : null,
    el(
      'div',
      { class: 'claude-actions' },
      entry.stale ? null : button(entry, 'accept', 'Accept', () => act(() => accept(entry)), { class: 'primary' }),
      button(entry, 'reject', entry.stale ? 'Remove' : 'Reject', () => act(async () => apply(await api.rejectSuggestion(entry.id)))),
      goButton(entry),
    ),
  );

  const changeCard = (entry) => {
    const added = entry.what.startsWith('added');
    return card(
      entry,
      [WHAT[entry.what], VIA[entry.via], entry.undone ? `${added ? 'Moved to the Trash' : 'Put back'} ${when(entry.undone)}` : ''].filter(Boolean).join(' · '),
      el(
        'div',
        { class: 'claude-actions' },
        entry.undone || entry.gone ? null : button(entry, 'put-back', added ? 'Move to Trash' : 'Put it back', () => act(() => putBack(entry))),
        goButton(entry),
      ),
    );
  };

  const section = (id, title, entries, one, none) => el(
    'section',
    { id },
    el('h3', {}, entries.length ? `${title} (${entries.length})` : title),
    entries.length ? el('ul', { class: 'claude-cards' }, entries.map(one)) : el('p', { class: 'quiet-note' }, none),
  );

  let chooser = null;
  function showAccess(state) {
    if (!state.on) {
      chooser = null;
      fill(
        access,
        el('p', {}, 'Connect Claude is off.'),
        el('p', {}, el('button', { id: 'claude-preferences', type: 'button', onclick: () => {
          dialog.close();
          preferences();
        } }, 'Open Preferences')),
      );
      return;
    }
    if (state.locked) {
      chooser = null;
      fill(access, el('p', { class: 'claude-never' }, icon('lock'), el('span', {}, NEVER_WITH_PASSWORD)));
      return;
    }
    if (chooser) {
      chooser.show(state.level);
      return;
    }
    chooser = levelChooser({ id: 'claude-level', level: state.level, onChoose: (level) => act(async () => { await api.setClaudeLevel(level); }) });
    fill(access, ...chooser.nodes, el('p', { class: 'quiet-note' }, GOES_TO_ANTHROPIC));
  }

  async function refresh() {
    if (!dialog.isConnected) return;
    let data;
    try {
      data = await api.claudeList();
    } catch (error) {
      say(error.message);
      return;
    }
    // Where the keyboard is, so it stays about there when the lists are drawn again.
    const focused = document.activeElement;
    const had = lists.contains(focused) ? { id: focused.closest('.claude-card')?.dataset.id, does: focused.dataset.does } : null;
    const { scrollTop } = dialog;
    showAccess(data.state);
    fill(
      lists,
      section('claude-suggestions', 'Suggestions', data.suggestions, suggestionCard, 'No suggestions are waiting.'),
      section('claude-changes', 'What Claude changed', data.changes, changeCard, 'Claude hasn’t changed anything in this project.'),
    );
    dialog.scrollTop = scrollTop;
    if (!had) return;
    const again = lists.querySelector(`.claude-card[data-id="${had.id}"] [data-does="${had.does}"]`) ?? lists.querySelector('.claude-actions button') ?? done;
    again.focus({ preventScroll: true });
  }

  const handle = { refresh, close: () => dialog.close() };
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClosed(handle);
  });
  document.body.append(dialog);
  dialog.showModal();
  await refresh();
  return handle;
}
