// Preferences, AI and Claude: the switch, adding the connector to Claude's apps and taking it out, and what Claude may do in the
// project that's open. The Apps panel shows the same connection in one row, with Remove.
import { GOES_TO_ANTHROPIC, NEVER_WITH_PASSWORD } from '../shared/claude.js';
import { levelChooser } from './claude-dialog.js';
import { el, fill } from './dom.js';

const APPS = [
  { id: 'desktop', name: 'Claude Desktop', after: 'Close Claude Desktop completely and open it again.' },
  { id: 'code', name: 'Claude Code', after: 'It’s there in the next session you start.' },
];

const stateOf = (app) => {
  if (app.added) return 'Added';
  return app.found ? 'Not added' : 'Not found on this computer';
};

export function createClaudeSettings(api) {
  const toggle = el('input', { id: 'pref-claude-on', type: 'checkbox', onchange: () => change(() => api.setClaude(toggle.checked)) });
  const note = el('p', { id: 'pref-claude-note', class: 'quiet-note', role: 'status' });
  const apps = el('div', { class: 'claude-apps' });
  const project = el('div', { class: 'claude-project' });

  async function change(work, said = '') {
    note.textContent = '';
    try {
      show(await work());
      note.textContent ||= said;
    } catch (error) {
      note.textContent = error.message;
      await load({ keep: true });
    }
  }

  const row = (status, app) => {
    const found = status[app.id];
    return el(
      'li',
      { class: 'word-row claude-app', dataset: { app: app.id, added: String(found.added) } },
      el('span', {}, el('strong', {}, app.name), el('small', {}, ` · ${stateOf(found)}`)),
      el('button', {
        id: `pref-claude-${app.id}`,
        type: 'button',
        disabled: !status.install.ok || !found.found,
        onclick: () => change(() => api.addToClaude(app.id), `Added to ${app.name}. ${app.after}`),
      }, found.added ? `Add to ${app.name} again` : `Add to ${app.name}`),
    );
  };

  function showProject(status) {
    if (!status.open) {
      fill(project, el('p', { class: 'quiet-note' }, 'Each project starts closed to Claude. Open one to choose what Claude may do in it.'));
      return;
    }
    if (status.locked) {
      fill(project, el('p', { class: 'quiet-note' }, NEVER_WITH_PASSWORD));
      return;
    }
    const chooser = levelChooser({
      id: 'pref-claude-level',
      level: status.level,
      onChoose: (level) => change(async () => {
        await api.setClaudeLevel(level);
        return api.claudeStatus();
      }),
    });
    fill(project, el('p', {}, el('strong', {}, status.title)), ...chooser.nodes, status.on ? null : el('p', { class: 'quiet-note' }, 'This waits until Connect Claude is on.'));
  }

  function show(status) {
    toggle.checked = status.on;
    note.textContent = status.error || (status.install.ok ? '' : status.install.why);
    fill(
      apps,
      el('ul', { class: 'word-list' }, APPS.map((app) => row(status, app))),
      status.desktop.added || status.code.added
        ? el('p', {}, el('button', { id: 'pref-claude-remove', type: 'button', onclick: () => change(() => api.removeFromClaude(), 'Removed from Claude’s apps.') }, 'Remove from Claude’s apps'))
        : null,
    );
    showProject(status);
  }

  async function load({ keep = false } = {}) {
    try {
      const said = note.textContent;
      show(await api.claudeStatus());
      if (keep) note.textContent = said;
    } catch (error) {
      note.textContent = error.message;
    }
  }

  const body = [
    el('label', { class: 'check' }, toggle, 'Connect Claude'),
    el('p', { class: 'quiet-note' }, 'Lets Claude Desktop or Claude Code on this computer work with the one project that’s open, only as far as you allow in that project. It works only while this app is open, and nothing listens on the network.'),
    el('p', { class: 'quiet-note' }, GOES_TO_ANTHROPIC),
    note,
    el('h4', {}, 'Claude’s apps'),
    apps,
    el('p', { class: 'quiet-note' }, 'Adding to Claude Desktop changes its settings file, and keeps a copy of the file as it was beside it.'),
    el('h4', {}, 'This project'),
    project,
  ];

  return { body: () => body, load };
}

// For the Apps panel: one row, only while there's a connection to show or to remove.
export function createClaudeRow(api, { onSettings } = {}) {
  const list = el('ul', { id: 'claude-app', class: 'word-list', hidden: true });

  function show(status) {
    const added = APPS.filter((app) => status[app.id].added).map((app) => app.name);
    list.hidden = !status.on && !added.length;
    const words = [status.on ? 'Connect Claude is on' : 'Connect Claude is off', added.length ? `added to ${added.join(' and ')}` : 'not added to a Claude app'].join(', ');
    fill(
      list,
      el(
        'li',
        { class: 'word-row claude-row', dataset: { app: 'claude' } },
        el('span', { class: 'app-info' }, el('strong', {}, 'Claude'), el('small', { class: 'app-states' }, ` · ${words}`)),
        el(
          'span',
          { class: 'app-buttons' },
          onSettings ? el('button', { type: 'button', 'aria-label': 'Claude settings', onclick: onSettings }, 'Settings') : null,
          added.length ? el('button', { type: 'button', class: 'quiet', 'aria-label': 'Remove the connection to Claude', onclick: () => run(() => api.removeFromClaude()) }, 'Remove') : null,
        ),
      ),
    );
  }

  async function run(work) {
    try {
      show(await work());
    } catch (error) {
      list.hidden = false;
      fill(list, el('li', { class: 'quiet-note', role: 'alert' }, error.message));
    }
  }

  return { node: list, load: () => run(() => api.claudeStatus()) };
}
