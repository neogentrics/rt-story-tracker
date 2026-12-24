import { PAGE_FONTS, THEMES, UI_FONTS, surfaceFor } from '../shared/themes.js';
import { applyToolbar } from './toolbar-dialog.js';
import { applyChoice } from './shared/theme/picker.js';
import { lists, pageStack } from './appearance.js';
import { shadeFor } from './colour-marks.js';

const dark = window.matchMedia('(prefers-color-scheme: dark)');
let current = null;
// The fonts the person added, once the window has them (app.js sets it before the first screen).
let added = null;
export const useAddedFonts = (fonts) => { added = fonts; };

function setColors(theme) {
  const style = document.documentElement.style;
  const set = (name, value) => style.setProperty(name, value);
  set('--bar-start', theme.barStart);
  set('--bar-end', theme.barEnd);
  set('--on-bar', theme.onBar);
  set('--accent', theme.accent);
  set('--on-accent', theme.onAccent);
  set('--link', theme.link);
  set('--desk', theme.desk);
  set('--desk-image', theme.deskStops ? `linear-gradient(135deg, ${theme.deskStops.join(', ')})` : 'none');
  set('--panel', theme.panel);
  set('--panel-end', theme.panelEnd);
  set('--panel-edge', theme.edge);
  set('--ink', theme.ink);
  set('--ink-soft', theme.inkSoft);
  set('--sheet-ink', theme.ink);
  set('--sheet-ink-soft', theme.inkSoft);
  set('--on-panel', theme.onPanel ?? theme.ink);
  set('--on-panel-soft', theme.onPanelSoft ?? theme.inkSoft);
  set('--sheet', theme.sheet);
  set('--danger', theme.danger);
  set('--on-danger-bg', theme.dangerBg);
  style.colorScheme = theme.tone;
  set('--page-scheme', theme.tone);
  set('--chrome-scheme', theme.chromeTone);
  document.documentElement.dataset.tone = theme.tone;
}

export function applyLook(settings) {
  current = settings;
  applyToolbar(settings.toolbar);
  const name = settings.theme === 'system' ? (dark.matches ? 'dark' : 'light') : settings.theme;
  // The shared theme puts on the page what it styles by (data-theme, data-tone, data-surface, data-crystal, data-font); the colours the
  // app's own styles use come from setColors.
  const look = surfaceFor(name, settings.surface);
  applyChoice(document.documentElement, { theme: name, look, crystal: settings.crystal, font: settings.font }, lists, added);
  setColors(THEMES[name]);
  shadeFor(name, look);
  const style = document.documentElement.style;
  style.setProperty('--page-font', pageStack(settings.font, PAGE_FONTS[settings.pageFont].stack));
  style.setProperty('--ui-font', UI_FONTS[settings.uiFont].stack);
  style.setProperty('--text-size', `${settings.textSize}px`);
  style.setProperty('--page-width', `${settings.pageWidth}rem`);
}

dark.addEventListener('change', () => {
  if (current?.theme === 'system') applyLook(current);
});
