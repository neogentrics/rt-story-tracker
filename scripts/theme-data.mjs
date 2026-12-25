// Makes src/shared/theme-data.json from the shared theme's own files: its list of themes (themes.json) and their colours (theme.css),
// put into the names this app's styles use. theme-sync.mjs runs it after taking a tag in, and test/theme.test.mjs fails if the file
// isn't what these make. Never edit theme-data.json.
//
//   node scripts/theme-data.mjs            write the file
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DATA = 'src/shared/theme-data.json';
const FROM = 'src/renderer/shared/theme';

// Every rule of a stylesheet with no at-rules or nesting, as [selector, { property: value }], in order.
function rulesOf(css) {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  if (/@(media|supports|layer|container)\b/.test(bare)) throw new Error('theme.css has an at-rule, which this doesn’t read. See scripts/theme-data.mjs.');
  return [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => {
    const declarations = {};
    for (const part of body.split(';')) {
      const colon = part.indexOf(':');
      if (colon > 0) declarations[part.slice(0, colon).trim()] = part.slice(colon + 1).trim().replace(/\s+/g, ' ');
    }
    return [selector.trim().replace(/\s+/g, ' '), declarations];
  });
}

// var(--name) and var(--name, otherwise), worked out against `tokens`.
function worked(value, tokens, seen = new Set()) {
  return String(value).replace(/var\((--[\w-]+)(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, name, otherwise) => {
    if (seen.has(name)) throw new Error(`${name} refers to itself`);
    const found = tokens[name] ?? otherwise;
    if (found === undefined) throw new Error(`theme.css gives no value for ${name}`);
    return worked(found, tokens, new Set([...seen, name]));
  });
}

const hex = (number) => Math.round(number).toString(16).padStart(2, '0');

// A colour as #rrggbb, or #rrggbbaa if it lets anything through.
function colourOf(text) {
  const value = String(text).trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(value)) return `#${[...value.slice(1)].map((digit) => digit + digit).join('')}`;
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(value)) return value;
  const parts = /^rgba?\(([^)]*)\)$/.exec(value)?.[1].split(/[,/\s]+/).filter(Boolean).map(Number);
  if (!parts || parts.length < 3 || parts.some(Number.isNaN)) throw new Error(`This isn’t a colour this reads: ${text}`);
  const [red, green, blue, solid = 1] = parts;
  return `#${hex(red)}${hex(green)}${hex(blue)}${solid < 1 ? hex(solid * 255) : ''}`;
}

// The colours named in a gradient, in order, or the one colour a flat fill is.
const coloursIn = (fill) => (fill.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? []).map(colourOf);

// A theme's tokens as the page has them, and as its bars and side panels have them. Rules apply as a browser would apply them to a
// root element with this theme and its tone: :root first, then the others that match, in the order they're written.
function tokensOf(rules, { id, tone }) {
  const matches = [':root', `:root[data-theme="${id}"]`, `:root[data-tone="${tone}"]`];
  const root = {};
  for (const first of [true, false]) {
    for (const [selector, declarations] of rules) if ((selector === ':root') === first && matches.includes(selector)) Object.assign(root, declarations);
  }
  const get = (name) => worked(root[name], root);
  const own = rules.filter(([selector]) => selector === `:root[data-theme="${id}"] :is(.toolbar, .tabstrip, .sidebar)`).map(([, declarations]) => declarations);
  const panel = Object.assign({}, root, ...own);
  return { get, panel: (name) => worked(panel[name], panel) };
}

// One theme in this app's names (src/shared/themes.js says what each is).
function coloursOfTheme(rules, theme) {
  const { get, panel } = tokensOf(rules, theme);
  // The fills are set on the root, and a flat theme has only plain colours for its bars.
  const bar = coloursIn(theme.flat ? panel('--chrome') : get('--toolbar-fill'));
  const side = coloursIn(theme.flat ? panel('--chrome') : get('--sidebar-fill'));
  const desk = coloursIn(get('--desk-fill'));
  return {
    // Whether the bars and side panels are dark or light, which isn't always what the page is. The shared buttons and Crystal go by it.
    chromeTone: panel('color-scheme'),
    barStart: bar[0],
    barEnd: bar.at(-1),
    onBar: colourOf(panel('--text')),
    accent: colourOf(get('--accent')),
    onAccent: colourOf(get('--on-accent')),
    // Two the shared looks use for themselves (Neon Glow's second tube, a button that deletes), which only theme.css would give them.
    accent2: colourOf(get('--accent-2')),
    delText: colourOf(get('--del-text')),
    link: colourOf(get('--link')),
    desk: colourOf(get('--desk')),
    ...(desk.length > 1 ? { deskStops: desk } : {}),
    panel: side[0],
    panelEnd: side.at(-1),
    edge: colourOf(panel('--chrome-border')),
    onPanel: colourOf(panel('--text')),
    onPanelSoft: colourOf(panel('--text-soft')),
    ink: colourOf(get('--text')),
    inkSoft: colourOf(get('--text-soft')),
    sheet: colourOf(get('--page')),
  };
}

// What theme-data.json should say, from the copies under src/renderer/shared/theme in the app at `root`.
export function themeData(root) {
  const read = (name) => fs.readFileSync(path.join(root, FROM, name), 'utf8');
  const list = JSON.parse(read('themes.json'));
  const rules = rulesOf(read('theme.css'));
  return {
    groups: list.groups,
    themes: list.themes.map(({ id, label, tone, group, flat, aliases, replaces, swatch }) => ({
      id, label, tone, group, flat, aliases, ...(replaces ? { replaces } : {}), swatch, colours: coloursOfTheme(rules, { id, tone, flat }),
    })),
  };
}

export const written = (data) => `${JSON.stringify(data, null, 1)}\n`;

export function write(root) {
  fs.writeFileSync(path.join(root, DATA), written(themeData(root)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  write(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  console.log(`Wrote ${DATA}`);
}
