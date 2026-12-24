// Quick Open and the command palette: type a few letters, move with the arrows, press Enter. One box serves both.
import { rank } from '../shared/quick-match.js';
import { el } from './dom.js';

const MOST = 50;

// `entries` answers with what there is to pick from: { name, detail, run }. `extra` answers with more for what was typed.
export function openQuick({ label, entries, extra = null, failed }) {
  if (document.querySelector('dialog[open]')) return;
  const input = el('input', { class: 'quick-input', type: 'text', role: 'combobox', 'aria-label': label, 'aria-expanded': 'true', 'aria-controls': 'quick-list', autocomplete: 'off', spellcheck: 'false', placeholder: label });
  const list = el('ul', { id: 'quick-list', class: 'quick-list', role: 'listbox', 'aria-label': label });
  const dialog = el('dialog', { class: 'dialog quick-dialog', 'aria-label': label }, input, list);
  const back = document.activeElement;
  let shown = [];
  let at = 0;
  let asked = 0;

  const choose = (index) => {
    const entry = shown[index];
    if (!entry) return;
    dialog.close();
    entry.run();
  };
  const select = (next) => {
    at = shown.length ? (next + shown.length) % shown.length : 0;
    [...list.children].forEach((row, index) => row.setAttribute('aria-selected', String(index === at)));
    list.children[at]?.scrollIntoView({ block: 'nearest' });
    if (shown.length) input.setAttribute('aria-activedescendant', `quick-${at}`);
    else input.removeAttribute('aria-activedescendant');
  };
  const show = (found) => {
    shown = found.slice(0, MOST);
    list.replaceChildren(
      ...(shown.length
        ? shown.map((entry, index) =>
          el('li', { id: `quick-${index}`, role: 'option', class: 'quick-row', onmousedown: (event) => event.preventDefault(), onclick: () => choose(index) },
            el('span', { class: 'quick-name' }, entry.name), entry.detail ? el('span', { class: 'quick-detail' }, entry.detail) : null))
        : [el('li', { class: 'quick-none', role: 'presentation' }, 'Nothing by that name.')]),
    );
    select(0);
  };
  const look = async () => {
    const mine = ++asked;
    const query = input.value.trim();
    try {
      const found = rank(await entries(), query);
      const more = extra && query ? await extra(query) : [];
      // Something newer was typed while this was looked up.
      if (mine === asked) show([...found, ...more]);
    } catch (error) {
      failed(error);
    }
  };

  input.addEventListener('input', look);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') select(at + 1);
    else if (event.key === 'ArrowUp') select(at - 1);
    else if (event.key === 'Enter') choose(at);
    else return;
    event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (back?.isConnected) back.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  input.focus();
  look();
}
