// Preferences, AI and Claude: the AI writing help. Off until turned on. The key is typed here, goes straight to the main
// part of the app to be stored, and is never shown again.
import { el, fill } from './dom.js';

const TASK_NAMES = { proofread: 'Proofread', rewrite: 'Rewrite', shorten: 'Shorten', translate: 'Translate', summarize: 'Summarise' };

export function createAiSettings(api) {
  const toggle = el('input', { id: 'pref-ai-on', type: 'checkbox', onchange: () => configure({ enabled: toggle.checked }) });
  const details = el('div', { id: 'pref-ai-details' });
  const note = el('p', { id: 'pref-ai-note', class: 'quiet-note', role: 'status' });
  const models = el('datalist', { id: 'pref-ai-models' });
  let status = null;
  let tasksOpen = false;

  const attempt = async (work) => {
    note.textContent = '';
    try {
      await work();
    } catch (error) {
      note.textContent = error.message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
    }
  };
  const configure = (changes) => attempt(async () => show(await api.aiConfigure(changes)));

  const modelBox = (id, value, label, onChange) => el('input', {
    id, type: 'text', list: 'pref-ai-models', value, 'aria-label': label, spellcheck: 'false', autocomplete: 'off',
    onchange: (event) => onChange(event.target.value.trim()),
  });

  function show(next) {
    status = next;
    if (next.notice) note.textContent = next.notice;
    const { settings, saved, providers, tasks } = status;
    const provider = providers.find((one) => one.id === settings.provider);
    toggle.checked = settings.enabled;
    details.hidden = !settings.enabled;
    if (!settings.enabled) return;

    const service = el('select', { id: 'pref-ai-provider', onchange: (event) => { fill(models); configure({ provider: event.target.value }); } },
      providers.map((one) => el('option', { value: one.id }, one.label)));
    service.value = settings.provider;

    const key = el('input', { id: 'pref-ai-key', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: saved[provider.id] ? 'A key is saved' : provider.keyHint, 'aria-label': provider.keyName });
    const saveKey = (event) => {
      event.preventDefault();
      if (!key.value.trim()) return;
      attempt(async () => {
        const after = await api.aiSetKey(provider.id, key.value);
        show(after);
        note.textContent = after.kept === false
          ? 'This computer has no safe place to store the key, so it’s kept only until the app closes.'
          : 'Key saved, encrypted by this computer.';
      });
    };

    const main = settings.models[provider.id] ?? '';
    const own = settings.byTask[provider.id] ?? {};
    const each = el('details', { id: 'pref-ai-tasks', class: 'pref-ai-tasks', open: tasksOpen, ontoggle: (event) => { tasksOpen = event.target.open; } },
      el('summary', {}, 'A different model for a task'),
      tasks.map((task) => el('label', { class: 'field' }, el('span', {}, TASK_NAMES[task]),
        modelBox(`pref-ai-model-${task}`, own[task] ?? '', `Model for ${TASK_NAMES[task]}`, (value) => configure({ byTask: { [provider.id]: { ...own, [task]: value } } })))),
      el('p', { class: 'quiet-note' }, 'Left empty, a task uses the model above.'));

    fill(details,
      el('label', { class: 'field' }, el('span', {}, 'Which AI'), service),
      el('p', { id: 'pref-ai-terms', class: 'quiet-note' }, provider.terms),
      provider.id === 'local' && el('label', { class: 'field' }, el('span', {}, 'Server address'),
        el('input', { id: 'pref-ai-url', type: 'text', value: settings.localUrl, spellcheck: 'false', onchange: (event) => configure({ localUrl: event.target.value }) })),
      el('form', { class: 'word-form', onsubmit: saveKey },
        key,
        el('button', { id: 'pref-ai-key-save', type: 'submit' }, 'Save key'),
        saved[provider.id] && el('button', { id: 'pref-ai-key-remove', type: 'button', onclick: () => attempt(async () => show(await api.aiRemoveKey(provider.id))) }, 'Remove key')),
      provider.keyUrl && el('p', { class: 'quiet-note' }, `Make a key at ${provider.keyUrl.replace('https://', '')}`),
      el('div', { class: 'word-form' },
        el('label', { class: 'field' }, el('span', {}, 'Model'), modelBox('pref-ai-model', main, 'Model', (value) => configure({ models: { [provider.id]: value } }))),
        el('button', {
          id: 'pref-ai-list',
          type: 'button',
          onclick: () => attempt(async () => {
            const found = await api.aiModels();
            fill(models, found.map((model) => el('option', { value: model.id }, model.label)));
            note.textContent = found.length ? `${found.length} models found. Click the Model box to pick one.` : 'The service listed no models.';
          }),
        }, 'Find models')),
      each);
  }

  const body = [
    el('h3', { class: 'prefs-subhead' }, 'AI writing help'),
    el('label', { class: 'check' }, toggle, 'Turn on AI writing help'),
    el('p', { class: 'quiet-note' }, 'Proofread, rewrite, shorten, translate or summarise words you select, then accept or reject what comes back. Nothing is sent until you turn this on and ask. Only the words you selected are sent.'),
    details,
    models,
    note,
  ];
  return { body: () => body, load: () => attempt(async () => show(await api.aiStatus())) };
}
