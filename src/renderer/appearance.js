// The look of the window as the shared theme draws it: the lists the picker is built from, and the fonts a person has added.
// (recon-theme v0.7.0: picker.js, fonts-user.js. Their copies under ./shared are never edited here.)
import { createUserFonts } from './shared/theme/fonts-user.js';
import fonts from './shared/theme/fonts.json';
import looks from './shared/theme/looks.json';
import themes from './shared/theme/themes.json';

export const lists = { themes, looks };
export { fonts };

// The fonts a person added are kept in this app's data folder by the main process. The window asks, and never names a path.
export function createAddedFonts(api) {
  return createUserFonts({
    storage: {
      list: () => api.fontsList(),
      read: async (id) => new Uint8Array(await api.fontsRead(id)),
      write: (meta, bytes) => api.fontsWrite(meta, bytes),
      remove: (id) => api.fontsRemove(id),
    },
  });
}

// What the page is set in. The theme's own choice means the Page font in Preferences, which is what the app always had.
export function pageStack(font, pageStack) {
  if (!font || font === 'theme') return pageStack;
  if (font === 'sans' || font === 'serif' || font === 'mono') return `var(--font-${font})`;
  if (font.startsWith('user:')) return 'var(--font-reading)';
  return `var(--font-${font})`;
}
