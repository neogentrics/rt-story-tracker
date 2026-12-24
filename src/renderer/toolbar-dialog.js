// Customize Toolbar: which buttons the formatting bar shows, the order of its groups, and how big they are.
import { cleanToolbar, TOOLBAR_GROUPS, toolbarCss } from '../shared/toolbar.js';
import { el } from './dom.js';

let sheet = null;

export function applyToolbar(toolbar) {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  sheet.replaceSync(toolbarCss(toolbar));
}

// The buttons each group has, read from a bar on the screen.
function buttonsIn(bar, id) {
  return [...bar.querySelectorAll(`[data-group="${id}"] button[aria-label]`)]
    .map((button) => button.getAttribute('aria-label'))
    .map((label) => (label.startsWith('Styles:') ? 'Styles' : label));
}

export function openToolbarDialog({ api, toolbar, bar, onError }) {
  if (document.querySelector('dialog[open]')) return;
  let chosen = cleanToolbar(toolbar);
  const list = el('ul', { class: 'toolbar-groups' });
  const keep = (next) => {
    chosen = cleanToolbar(next);
    applyToolbar(chosen);
    api.saveSettings({ toolbar: chosen }).catch(onError);
    draw();
  };
  const move = (id, by) => {
    const order = [...chosen.order];
    const at = order.indexOf(id);
    order.splice(at, 1);
    order.splice(at + by, 0, id);
    keep({ ...chosen, order });
    list.querySelector(`[data-row="${id}"] [data-by="${by}"]`)?.focus();
  };
  const tick = (label, checked, onChange) =>
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: checked ? true : null, onchange: (event) => onChange(event.target.checked) }), ` ${label}`);
  const draw = () => {
    list.replaceChildren(...chosen.order.map((id, at) => {
      const group = TOOLBAR_GROUPS.find((one) => one.id === id);
      const up = el('button', { type: 'button', dataset: { by: '-1' }, 'aria-label': `Move ${group.name} earlier`, disabled: at === 0 ? true : null, onclick: () => move(id, -1) }, '↑');
      const down = el('button', { type: 'button', dataset: { by: '1' }, 'aria-label': `Move ${group.name} later`, disabled: at === chosen.order.length - 1 ? true : null, onclick: () => move(id, 1) }, '↓');
      return el('li', { dataset: { row: id } },
        el('div', { class: 'toolbar-group-head' }, el('strong', {}, group.name), up, down),
        el('div', { class: 'toolbar-group-buttons' }, buttonsIn(bar, id).map((label) =>
          tick(label, !chosen.hidden.includes(label), (on) => keep({ ...chosen, hidden: on ? chosen.hidden.filter((one) => one !== label) : [...chosen.hidden, label] })))));
    }));
    small.checked = chosen.small;
    names.checked = chosen.names;
  };
  const small = el('input', { type: 'checkbox', id: 'toolbar-small', onchange: (event) => keep({ ...chosen, small: event.target.checked }) });
  const names = el('input', { type: 'checkbox', id: 'toolbar-names', onchange: (event) => keep({ ...chosen, names: event.target.checked }) });
  const dialog = el(
    'dialog',
    { id: 'toolbar-dialog', class: 'dialog', 'aria-label': 'Customize Toolbar' },
    el('h2', {}, 'Customize Toolbar'),
    el('p', { class: 'quiet-note' }, 'Untick a button to leave it off the bar. Everything stays in the menus.'),
    el('label', { class: 'check' }, small, ' Smaller buttons'),
    el('label', { class: 'check' }, names, ' Names beside the icons'),
    list,
    el('div', { class: 'dialog-actions' },
      el('button', { type: 'button', id: 'toolbar-reset', onclick: () => keep({}) }, 'Reset Toolbar'),
      el('button', { type: 'button', id: 'toolbar-done', class: 'primary', onclick: () => dialog.close() }, 'Done')),
  );
  dialog.addEventListener('close', () => dialog.remove());
  draw();
  document.body.append(dialog);
  dialog.showModal();
}
