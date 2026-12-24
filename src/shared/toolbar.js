'use strict';
// The formatting bar as the writer wants it: the order of its groups, the buttons left off, smaller buttons and names beside the
// icons. Kept in the settings; turned into a few style rules, so every page's bar follows it at once.

const TOOLBAR_GROUPS = [
  { id: 'history', name: 'Undo and redo' },
  { id: 'styles', name: 'Styles' },
  { id: 'letters', name: 'Letters' },
  { id: 'colours', name: 'Colours' },
  { id: 'lists', name: 'Lists' },
  { id: 'insert', name: 'Table and picture' },
  { id: 'align', name: 'Alignment' },
  { id: 'read', name: 'Read aloud' },
  { id: 'comment', name: 'Comment' },
];

const IDS = TOOLBAR_GROUPS.map((group) => group.id);

// A button is known by the words on it, which go into a style rule, so anything that could end the rule's quotes is refused.
const isLabel = (label) => typeof label === 'string' && label.length > 0 && label.length <= 60 && !/["\\\n\r\f]/.test(label);

function cleanToolbar(value) {
  const source = value && typeof value === 'object' ? value : {};
  const given = Array.isArray(source.order) ? source.order.filter((id, at, all) => IDS.includes(id) && all.indexOf(id) === at) : [];
  // A group that isn't in the kept order, such as one a newer version added, keeps its usual place after the ones before it.
  const order = [...given];
  IDS.forEach((id, at) => {
    if (order.includes(id)) return;
    const before = IDS.slice(0, at).reverse().find((other) => order.includes(other));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  });
  return {
    order,
    hidden: Array.isArray(source.hidden) ? [...new Set(source.hidden.filter(isLabel))].slice(0, 60) : [],
    small: source.small === true,
    names: source.names === true,
  };
}

// The Tutorial points at buttons, so nothing is left off while its card is up.
const NOT_TOURING = 'body:not(:has(#tour-card:not([hidden])))';

function toolbarCss(value) {
  const { order, hidden, small, names } = cleanToolbar(value);
  const rules = [];
  if (order.some((id, at) => id !== IDS[at])) {
    order.forEach((id, at) => rules.push(`.format-bar [data-group="${id}"] { order: ${at + 1}; }`));
    rules.push('.format-bar .close-pane { order: 99; }');
  }
  // "Styles: Normal text" changes with the cursor, so it's known by its start.
  for (const label of hidden) rules.push(`${NOT_TOURING} .format-bar button[aria-label${label === 'Styles' ? '^' : ''}="${label}"] { display: none; }`);
  if (small) rules.push('.format-bar button.tool { min-width: 1.6rem; min-height: 1.6rem; padding: 0.1rem 0.25rem; }');
  if (names) rules.push('.format-bar button.tool[aria-label]:not(.close-pane)::after { content: attr(aria-label); margin-left: 0.3rem; font-size: 0.75rem; }', '.format-bar button.tool { width: auto; }');
  return rules.join('\n');
}

module.exports = { TOOLBAR_GROUPS, cleanToolbar, toolbarCss };
