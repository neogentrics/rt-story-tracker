'use strict';
// The look of the app as data, so a test can measure every colour pair. The themes and their colours are the Recon Towers apps'
// shared ones: theme-data.json is made from the shared theme's files (scripts/theme-data.mjs), so a theme added there appears here
// when it's taken in, with no change to this app. Every theme but High Contrast has panels that run from one colour to another,
// with a bar that contrasts with them. onPanel is the text on its panels.

const DATA = require('./theme-data.json');
const { cleanReadAloud, DEFAULT_READ_ALOUD } = require('./reading');
const { cleanToolbar } = require('./toolbar');
const { cleanShortcuts } = require('./shortcuts');
const { BOOK_SIZE, DEFAULT_BOOK, cleanDirection, cleanLayout, cleanPaper } = require('./book-layout');

// Warnings are the app's own colours: the shared themes have none for a warning's ground.
const LIGHT_ALERT = { danger: '#b3261e', dangerBg: '#fbe9e7' };
const DARK_ALERT = { danger: '#ffb4ab', dangerBg: '#4a1c18' };

const alertFor = ({ tone, flat, colours }) => {
  if (flat) return { danger: colours.accent, dangerBg: colours.sheet };
  return tone === 'dark' ? DARK_ALERT : LIGHT_ALERT;
};

// By id, in the order the picker lists them.
const THEMES = Object.fromEntries(DATA.themes.map((theme) => [
  theme.id,
  { label: theme.label, tone: theme.tone, group: theme.group, ...(theme.flat ? { flat: true } : {}), aliases: theme.aliases, ...(theme.replaces ? { replaces: theme.replaces } : {}), swatch: theme.swatch, ...theme.colours, ...alertFor(theme) },
]));
const THEME_GROUPS = DATA.groups;

// Saved names that meant something else before this app took the shared themes in (3.13): its own Evergreen is the shared
// Evergreen Soft. The names that mean one theme everywhere are the list's own aliases, which also hold the themes that a release
// of the shared themes took out (recon-theme 0.12.0).
const RENAMED = { evergreen: 'evergreen-soft' };
// Which set of theme names saved settings use. Settings with a lower one are written again once they've been read.
const THEME_NAMES = 3;
// Settings from before this set were saved before the shared themes.
const BEFORE_SHARED = 2;
// Light, dark, or what the computer is set to. The colours come in families with a theme for each.
const MODES = ['light', 'dark', 'auto'];

const themeNamed = (saved) => DATA.themes.find((theme) => theme.id === saved) ?? DATA.themes.find((theme) => theme.aliases.includes(saved));

// A saved theme as one of today's: itself, the one an older name meant, or the first if the name is unknown.
function resolveTheme(saved) {
  return themeNamed(saved)?.id ?? 'light';
}

// Settings saved before the shared themes: their theme's name is moved over, and someone who chose Aero, which used to be
// see-through by itself, keeps that by getting the Glass look. They can change it afterwards like any other.
function movedThemes(source) {
  if (source.themeNames >= BEFORE_SHARED || typeof source.theme !== 'string') return source;
  return { ...source, theme: RENAMED[source.theme] ?? source.theme, ...(source.theme === 'aero' ? { surface: 'glass' } : {}) };
}

// The theme, light or dark, and the old name of a theme that has been replaced, so the author can be told once. Settings from
// before there was a choice of light or dark keep the one their theme was; following the computer is now that choice.
function themeChoice(source) {
  const found = themeNamed(source.theme);
  const mode = MODES.includes(source.mode) ? source.mode : found?.tone ?? 'auto';
  const replaced = DATA.themes.some((theme) => theme.replaces?.includes(source.theme));
  const notice = replaced ? source.theme : typeof source.themeNotice === 'string' && /^[a-z-]{0,40}$/.test(source.themeNotice) ? source.themeNotice : '';
  return { theme: resolveTheme(source.theme), mode, themeNotice: notice };
}

const PAGE_FONTS = {
  georgia: { label: 'Georgia', stack: "Georgia, Gelasio, 'DejaVu Serif', serif" },
  times: { label: 'Times New Roman', stack: "'Times New Roman', Times, 'Liberation Serif', serif" },
  century: { label: 'Century Schoolbook', stack: "'Century Schoolbook', Century, C059, 'TeX Gyre Schola', Georgia, serif" },
  palatino: { label: 'Palatino', stack: "'Palatino Linotype', Palatino, 'Book Antiqua', P052, serif" },
  cambria: { label: 'Cambria', stack: 'Cambria, Caladea, Georgia, serif' },
  literata: { label: 'Literata', stack: "'Literata', Georgia, serif" },
  lora: { label: 'Lora', stack: "'Lora', Georgia, serif" },
  garamond: { label: 'EB Garamond', stack: "'EB Garamond', Garamond, Georgia, serif" },
  atkinson: { label: 'Atkinson Hyperlegible (easier to read)', stack: "'Atkinson Hyperlegible', Verdana, sans-serif" },
  courier: { label: 'Courier Prime (typewriter)', stack: "'Courier Prime', 'Courier New', monospace" },
  courierNew: { label: 'Courier New', stack: "'Courier New', Courier, 'Liberation Mono', monospace" },
  arial: { label: 'Arial', stack: "Arial, Helvetica, 'Liberation Sans', sans-serif" },
  calibri: { label: 'Calibri', stack: "Calibri, Carlito, 'Segoe UI', sans-serif" },
  verdana: { label: 'Verdana', stack: "Verdana, 'DejaVu Sans', Geneva, sans-serif" },
  tahoma: { label: 'Tahoma', stack: "Tahoma, Geneva, 'DejaVu Sans', sans-serif" },
  gothic: { label: 'Century Gothic', stack: "'Century Gothic', 'URW Gothic', Futura, sans-serif" },
  trebuchet: { label: 'Trebuchet MS', stack: "'Trebuchet MS', 'Fira Sans', sans-serif" },
};

const UI_FONTS = {
  inter: { label: 'Inter', stack: "'Inter', 'Segoe UI', system-ui, sans-serif" },
  system: { label: 'System', stack: "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif" },
  atkinson: { label: 'Atkinson Hyperlegible', stack: "'Atkinson Hyperlegible', Verdana, sans-serif" },
  arial: PAGE_FONTS.arial,
  calibri: PAGE_FONTS.calibri,
  verdana: PAGE_FONTS.verdana,
  tahoma: PAGE_FONTS.tahoma,
  trebuchet: PAGE_FONTS.trebuchet,
};

const DEFAULT_SETTINGS = {
  theme: 'light',
  mode: 'auto',
  // The old name of a theme that a release replaced, until the author has been told.
  themeNotice: '',
  themeNames: THEME_NAMES,
  pageFont: 'georgia',
  uiFont: 'inter',
  textSize: 18,
  // Reading mode's own, apart from the writing page's.
  readingSize: 24,
  // The book layout in Reading mode (docs/design/reading-mode.md): which layout, the direction the pages turn ('auto' follows the book's
  // language), the page-turn effect, the paper look, and the layout's own text size.
  readingLayout: DEFAULT_BOOK.layout,
  bookDirection: DEFAULT_BOOK.direction,
  bookFlip: DEFAULT_BOOK.flip,
  bookPaper: DEFAULT_BOOK.paper,
  bookSize: DEFAULT_BOOK.size,
  pageWidth: 46,
  spellcheck: true,
  surface: 'solid',
  // The blue version of Crystal, and the typeface for the page: 'theme' (the Page font below it), a family from the shared list, or 'user:' and an added font's file.
  crystal: false,
  font: 'theme',
  backupFolder: '',
  backupEvery: 'off',
  backupKeep: 10,
  lockAfter: 15,
  appLink: false,
  linkAll: '',
  firstStart: '',
  bookFolderOffer: '',
  shortcuts: {},
  seenVersion: '',
  reopenLast: true,
  toolbar: cleanToolbar(),
  readAloud: DEFAULT_READ_ALOUD,
};

// A finish for the app's own panels, on top of any theme. The names and the setting, `surface`, are RT Markdown Reader's.
const LOOKS = { solid: { label: 'Solid' }, metallic: { label: 'Metallic' }, glass: { label: 'Glass' }, crystal: { label: 'Crystal' }, neon: { label: 'Neon Glow' }, matte: { label: 'Matte' }, retro: { label: 'Retro CRT' }, holographic: { label: 'Holographic' }, carbon: { label: 'Carbon' } };

// The look a theme is really drawn with. A flat theme, High Contrast, is always Solid, whatever was chosen. The choice is kept,
// and comes back with another theme.
function surfaceFor(themeName, chosen) {
  const theme = THEMES[themeName] ?? THEMES.light;
  if (theme.flat) return 'solid';
  return Object.hasOwn(LOOKS, chosen) ? chosen : DEFAULT_SETTINGS.surface;
}

// A typeface choice: the theme's own, one of the shared families by id, or a font the author added, by its file name (fonts-folder.mjs).
const FONT_CHOICE = /^(?:[a-z][a-z0-9-]{0,40}|user:[\p{L}\p{N}][\p{L}\p{N} .]{0,78}\.(?:woff2|woff|ttf|otf))$/u;

const LIMITS = { textSize: [14, 28], readingSize: [18, 40], bookSize: BOOK_SIZE, pageWidth: [32, 64], backupKeep: [1, 100] };
const LOCK_AFTER = { 0: { label: 'Never' }, 5: { label: 'After 5 minutes' }, 15: { label: 'After 15 minutes' }, 30: { label: 'After 30 minutes' }, 60: { label: 'After an hour' } };
const BACKUP_EVERY = { off: { label: 'Off' }, hour: { label: 'Every hour' }, day: { label: 'Every day' }, week: { label: 'Every week' } };

// Anything unknown falls back to the default, so a damaged settings file can't stop the app opening.
function cleanSettings(input) {
  const source = movedThemes(input && typeof input === 'object' ? input : {});
  const within = (name) => {
    const value = Number(source[name]);
    const [low, high] = LIMITS[name];
    return Number.isFinite(value) && value >= low && value <= high ? value : DEFAULT_SETTINGS[name];
  };
  const known = (value, table, name) => (Object.hasOwn(table, value) ? value : DEFAULT_SETTINGS[name]);
  return {
    ...themeChoice(source),
    themeNames: THEME_NAMES,
    pageFont: known(source.pageFont, PAGE_FONTS, 'pageFont'),
    uiFont: known(source.uiFont, UI_FONTS, 'uiFont'),
    textSize: within('textSize'),
    readingSize: within('readingSize'),
    readingLayout: cleanLayout(source.readingLayout),
    bookDirection: cleanDirection(source.bookDirection),
    bookFlip: source.bookFlip !== false,
    bookPaper: cleanPaper(source.bookPaper),
    bookSize: Math.round(within('bookSize')),
    pageWidth: within('pageWidth'),
    spellcheck: source.spellcheck !== false,
    // Up to 3.10 there was only a Glass tick box, kept as `glass`. Ticked is now the Glass look, and anything else Solid.
    surface: Object.hasOwn(LOOKS, source.surface) ? source.surface : source.glass === true ? 'glass' : DEFAULT_SETTINGS.surface,
    crystal: source.crystal === true,
    font: typeof source.font === 'string' && FONT_CHOICE.test(source.font) ? source.font : DEFAULT_SETTINGS.font,
    backupFolder: typeof source.backupFolder === 'string' ? source.backupFolder : '',
    backupEvery: known(source.backupEvery, BACKUP_EVERY, 'backupEvery'),
    backupKeep: Math.round(within('backupKeep')),
    lockAfter: Object.hasOwn(LOCK_AFTER, source.lockAfter) ? Number(source.lockAfter) : DEFAULT_SETTINGS.lockAfter,
    appLink: source.appLink === true,
    // Whether Link all was answered, and how: 'yes', 'no', or '' for never. It's only asked at start-up while this is ''.
    linkAll: source.linkAll === 'yes' || source.linkAll === 'no' ? source.linkAll : '',
    // The first-start question, asked once on a new computer: '' for never asked, else the answer ('yes', 'no', 'skip', or 'existing' for
    // someone who was already using the app). And whether the one-time offer of a book folder is 'waiting' to be shown, or 'done'.
    firstStart: ['yes', 'no', 'skip', 'existing'].includes(source.firstStart) ? source.firstStart : '',
    bookFolderOffer: source.bookFolderOffer === 'waiting' || source.bookFolderOffer === 'done' ? source.bookFolderOffer : '',
    shortcuts: cleanShortcuts(source.shortcuts),
    toolbar: cleanToolbar(source.toolbar),
    // The last version whose “What’s new” this computer has had the chance to see. Only the app writes it.
    seenVersion: typeof source.seenVersion === 'string' && /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(source.seenVersion) ? source.seenVersion : DEFAULT_SETTINGS.seenVersion,
    reopenLast: source.reopenLast !== false,
    readAloud: cleanReadAloud(source.readAloud),
  };
}

module.exports = { BACKUP_EVERY, DEFAULT_SETTINGS, LIMITS, LOCK_AFTER, LOOKS, PAGE_FONTS, THEMES, THEME_GROUPS, UI_FONTS, cleanSettings, resolveTheme, surfaceFor };
