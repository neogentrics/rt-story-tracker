// Picks a theme in the Preferences picker as a person would: light or dark, then the colour family.
const list = require('../../src/renderer/shared/theme/themes.json');

module.exports = async function pickTheme(window, id) {
  const theme = list.themes.find((one) => one.id === id);
  await window.click(`#pref-picker [data-sec='mode'] .rt-opt[data-value='${theme.tone}']`);
  await window.click(`#pref-picker [data-sec='colours'] .rt-opt[data-value='${theme.family}']`);
  await window.waitForFunction((wanted) => document.documentElement.dataset.theme === wanted, id);
};
