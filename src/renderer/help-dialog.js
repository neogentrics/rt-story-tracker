// Help Center and Keyboard Shortcuts: two pages in the app, one dialog. The Help Center is the numbered guides in the help folder,
// with a search over them, and the Keyboard Shortcuts page is the same editor Preferences has (./shortcuts-editor.js).
import { searchGuides } from '../shared/help-search.js';
import { el } from './dom.js';
import { createShortcutsEditor, stopShortcutCapture } from './shortcuts-editor.js';

function inline(parts, jump) {
  return parts.map((part) => {
    if (part.bold) return el('strong', {}, part.text);
    if (part.italic) return el('em', {}, part.text);
    if (part.action) return el('button', { type: 'button', class: 'help-link', dataset: { do: part.action }, onclick: () => document.dispatchEvent(new CustomEvent('help-do', { detail: part.action })) }, part.text);
    if (part.guide) return el('button', { type: 'button', class: 'help-link', onclick: () => jump(part.guide) }, part.text);
    return part.text;
  });
}

function guideSection(guide, jump) {
  return el(
    'section',
    { class: 'help-topic', id: `help-${guide.id}`, tabindex: '-1' },
    el('h3', {}, `${guide.number}. ${guide.title}`),
    guide.blocks.map((block) => {
      if (block.type === 'heading') return el('h4', {}, inline(block.parts, jump));
      if (block.type === 'list') return el('ul', {}, block.items.map((item) => el('li', {}, inline(item, jump))));
      return el('p', {}, inline(block.parts, jump));
    }),
  );
}

function centerPage(api) {
  const search = el('input', { id: 'help-search', type: 'search', placeholder: 'Search the guides', 'aria-label': 'Search the guides' });
  const count = el('p', { class: 'quiet-note', role: 'status' });
  const contents = el('ol', { class: 'help-contents', 'aria-label': 'Guides' });
  const pages = el('div', {});
  let guides = [];
  const jump = (id) => {
    const section = pages.querySelector(`#help-${id}`);
    if (!section) return;
    section.scrollIntoView({ block: 'start' });
    section.focus({ preventScroll: true });
  };
  const show = () => {
    const found = searchGuides(guides, search.value);
    count.textContent = !search.value.trim() ? '' : found.length ? `${found.length} ${found.length === 1 ? 'guide' : 'guides'} found.` : 'No guide has all of those words.';
    contents.replaceChildren(...found.map((guide) => el('li', { value: String(guide.number) }, el('button', { type: 'button', class: 'help-link', onclick: () => jump(guide.id) }, guide.title))));
    pages.replaceChildren(...found.map((guide) => guideSection(guide, (id) => {
      search.value = '';
      show();
      jump(id);
    })));
  };
  search.addEventListener('input', show);
  api.helpGuides().then((all) => {
    guides = all;
    show();
  }).catch((error) => {
    count.textContent = error.message;
  });
  return el('div', { id: 'help-page' }, search, count, contents, pages);
}

// `page` is 'center' or 'shortcuts'. The other is one click away.
export function openHelp({ page = 'center', api } = {}) {
  stopShortcutCapture();
  document.getElementById('help-dialog')?.remove();
  document.getElementById('preferences')?.remove();
  const body = el('div', { class: 'help-body' });
  const tabs = {
    center: el('button', { id: 'help-tab-center', class: 'mode-tab', onclick: () => show('center') }, 'Help Center'),
    shortcuts: el('button', { id: 'help-tab-shortcuts', class: 'mode-tab', onclick: () => show('shortcuts') }, 'Keyboard Shortcuts'),
  };
  const show = (which) => {
    body.querySelector('#shortcuts-page')?.stopListening();
    body.replaceChildren(which === 'shortcuts' ? createShortcutsEditor(api, dialog) : centerPage(api));
    for (const [name, tab] of Object.entries(tabs)) {
      tab.classList.toggle('active', name === which);
      tab.setAttribute('aria-pressed', String(name === which));
    }
    body.scrollTop = 0;
  };
  const dialog = el(
    'dialog',
    { id: 'help-dialog', class: 'dialog help-dialog rt-window', 'aria-label': 'Help' },
    el('div', { class: 'help-head' }, el('div', { class: 'mode-tabs', role: 'group', 'aria-label': 'Help' }, tabs.center, tabs.shortcuts)),
    body,
    el('div', { class: 'dialog-actions' }, el('button', { id: 'help-done', class: 'primary', onclick: () => dialog.close() }, 'Done')),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  show(page);
  dialog.showModal();
}
