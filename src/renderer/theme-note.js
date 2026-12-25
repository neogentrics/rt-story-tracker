// Said once, when a release of the shared themes replaced the theme that was chosen (recon-theme’s docs/adopting.md).
import { el } from './dom.js';
import { lists } from './appearance.js';
import { replacedTheme } from './shared/theme/picker.js';

const named = (id) => id.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');

export async function showThemeNote(api) {
  const { themeNotice } = await api.settings();
  if (!themeNotice) return;
  const gone = replacedTheme(themeNotice, lists.themes);
  if (!gone) return;
  const card = el(
    'aside',
    { id: 'theme-note', class: 'theme-note popover', role: 'status' },
    el('p', {}, `${named(gone.from)} is now ${gone.family.label}. You can change it in Preferences, under Appearance.`),
    el('button', {
      onclick: async () => {
        card.remove();
        await api.saveSettings({ themeNotice: '' });
      },
    }, 'OK'),
  );
  document.body.append(card);
}
