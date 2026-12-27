import { FORMS } from '../shared/picture-book.js';
import { createAppsButton } from './apps-panel.js';
import { el, words } from './dom.js';
import { icon } from './icons.js';

const STATE_NOTES = {
  locked: 'Password needed',
  damaged: "This project didn't open.",
};

function projectRow(project, { onOpen, onUnlock, onRemoveSample, onRemovePractice, onTrashProject }) {
  const ready = project.state === 'ready';
  const locked = project.state === 'locked';
  return el(
    'li',
    { class: 'project-row' },
    el(
      'button',
      { class: 'project-open', disabled: !ready && !locked, onclick: () => (locked ? onUnlock(project) : onOpen(project.id)) },
      icon(locked ? 'lock' : 'book'),
      el('span', { class: 'project-title' }, project.title ?? 'Project'),
      el('span', { class: 'project-note' }, ready ? words(project.words) : STATE_NOTES[project.state]),
    ),
    removal(project, { ready, onRemoveSample, onRemovePractice, onTrashProject }),
  );
}

// The sample and the Tutorial's practice book can be removed outright. A practice book that has been given a password goes to the
// Trash like any other project.
function removal(project, { ready, onRemoveSample, onRemovePractice, onTrashProject }) {
  if (project.sample) return el('button', { class: 'quiet', onclick: () => onRemoveSample(project.id) }, 'Remove sample');
  if (project.practice && ready) return el('button', { class: 'quiet remove-practice', onclick: () => onRemovePractice(project.id) }, 'Remove practice book');
  return el(
    'button',
    { class: 'quiet icon-only', title: 'Move to Trash', 'aria-label': `Move ${project.title} to Trash`, onclick: () => onTrashProject(project) },
    icon('trash'),
  );
}

export function renderHome(root, { api, onPreferences, projects, waiting = [], onOpen, onUnlock, onCreate, onSample, onRemoveSample, onRemovePractice, onOpenFile, onFindFiles, onTrashProject, onShowTrash, onCatalog, onWhatsLeft }) {
  const first = projects.length === 0;
  const hasSample = projects.some((project) => project.sample);
  const title = el('input', {
    id: 'new-title',
    type: 'text',
    placeholder: 'The name of your book or series',
    'aria-label': 'Project name',
    maxlength: '500',
  });
  const kind = el('select', { id: 'new-kind', 'aria-label': 'Kind of book' }, FORMS.map((one) => el('option', { value: one.id }, one.label)));
  const form = el(
    'form',
    {
      class: 'start-form',
      onsubmit: (event) => {
        event.preventDefault();
        onCreate(title.value, kind.value);
      },
    },
    title,
    kind,
    el('button', { id: 'start-project', class: 'primary', type: 'submit' }, icon('plus'), 'Start a project'),
  );

  // A bar across the top, like the one in the writing room and in RT Markdown Reader: the apps icon, and Preferences, where the
  // themes and fonts are, so they can be found before any project is open.
  const bar = el(
    'header',
    { class: 'library-bar' },
    el('div', { class: 'library-bar-name' }, el('img', { src: 'icon.png', alt: '', width: '22', height: '22' }), 'RT Story Tracker'),
    el(
      'div',
      { class: 'bar-side bar-right' },
      createAppsButton(api).button,
      el('button', { id: 'library-prefs', class: 'bar-primary', onclick: onPreferences }, icon('settings'), 'Preferences'),
    ),
  );

  root.replaceChildren(
    el(
      'div',
      { class: 'library' },
      bar,
    el(
      'main',
      { class: 'home screen' },
      el(
        'section',
        { class: 'home-card' },
        el('div', { class: 'brand' }, el('img', { src: 'icon.png', alt: '', width: '40', height: '40' }), 'RT Story Tracker'),
        el('h1', {}, first ? 'Where do you want to start?' : 'Your library'),
        first ? el('p', { class: 'lead' }, 'Everything saves by itself, on this computer. There’s nothing to set up.') : null,
        waiting.length
          ? el('p', { id: 'inbox-note', class: 'inbox-note', role: 'status' }, `${waiting[0].from} sent “${waiting[0].name}”${waiting.length > 1 ? ` and ${waiting.length - 1} more` : ''}. Open a project to add it.`)
          : null,
        first
          ? null
          : el('ul', { class: 'project-list' }, projects.map((item) => projectRow(item, { onOpen, onUnlock, onRemoveSample, onRemovePractice, onTrashProject }))),
        form,
        el(
          'div',
          { class: 'home-links' },
          hasSample ? null : el('button', { id: 'try-sample', class: 'link' }, icon('sample'), 'Try a sample'),
          el('button', { id: 'find-files', class: 'link', onclick: onFindFiles }, icon('folder'), 'Find my files'),
          el('button', { id: 'open-file', class: 'link', onclick: onOpenFile }, icon('open'), 'Open a project file'),
          first ? null : el('button', { id: 'open-catalog', class: 'link', onclick: onCatalog }, icon('book'), 'Book catalog'),
          first ? null : el('button', { id: 'open-whats-left', class: 'link', onclick: onWhatsLeft }, icon('book'), 'What’s left'),
          el('button', { id: 'open-trash', class: 'link', onclick: onShowTrash }, icon('trash'), 'Trash'),
        ),
      ),
    ),
    ),
  );
  root.querySelector('#try-sample')?.addEventListener('click', onSample);
  if (first) title.focus();
}

export function renderFailure(root, message) {
  root.replaceChildren(
    el(
      'main',
      { class: 'home screen' },
      el(
        'section',
        { class: 'home-card' },
        el('div', { class: 'brand' }, el('img', { src: 'icon.png', alt: '', width: '40', height: '40' }), 'RT Story Tracker'),
        el('h1', {}, 'That didn’t work'),
        el('p', { id: 'failure', class: 'lead' }, message),
        el('button', { class: 'primary', onclick: () => window.location.reload() }, 'Try again'),
      ),
    ),
  );
}
