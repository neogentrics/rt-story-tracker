'use strict';
// The Look: Solid, Metallic, Glass or Crystal. It can be chosen in Preferences and in the View menu, it's remembered, it's left off wherever it
// should be, and the real text on it can be read in every theme.
//
// It measures for itself, from the pixels on screen (./measure.cjs says how and why).
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { THEMES } = require('../../src/shared/themes');
const THEME_LIST = require('../../src/renderer/shared/theme/themes.json');
const until = require('./until.cjs');
const { frames, measure } = require('./measure.cjs');
const pickTheme = require('./pick-theme.cjs');

// More than the bare rule, as the shared theme's notes ask: fonts and layout move words onto another part of a finish on another
// system, and what only just reads on one computer falls short there.
process.env.RTST_LOOKS_MARGIN ??= '0.2';

const root = path.join(__dirname, '..', '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-look-'));

// Colours at rest, not the middle of a fade.
const holdStill = (window) => window.evaluate(() => {
  const still = new CSSStyleSheet();
  still.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
});

const launch = async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(profile, 'shared'), RTST_FAKE_SPEECH: '1' },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('body[data-state="ready"]');
  await window.evaluate(() => {
    // Colours at rest, not the middle of a fade.
    const still = new CSSStyleSheet();
    still.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; }');
    document.adoptedStyleSheets = [still];
  });
  return { app, window, errors };
};

const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
// The size the page is laid out at, which doesn't depend on how big the test computer's screen is.
const resize = async (window, width, height) => {
  await window.setViewportSize({ width, height });
  await window.waitForFunction((wanted) => window.innerWidth === wanted, width);
  await frames(window);
};
// The View menu's Look items, as they stand.
const viewLook = (app) => app.evaluate(({ Menu }) => {
  const view = Menu.getApplicationMenu().items.find((item) => item.label === 'View');
  return view.submenu.items.find((item) => item.label === 'Look').submenu.items.map((item) => [item.label, item.type, item.checked, item.enabled]);
});
const surface = (window) => window.evaluate(() => document.documentElement.dataset.surface);

// A page of a picture book: the choices above it, the page itself, and the boxes under it.
const PICTURE_PAGE = {
  'page layout lists': '.pb-controls select',
  'page picture buttons': '.pb-controls button:not(:disabled)',
  'page words': '.pb-frame .ProseMirror p',
  'page box labels': '.pb-notes .field > span',
  'page boxes': '.pb-notes input, .pb-notes textarea',
  'add a picture button': '.pb-empty',
  'page warning': '.pb-warning',
  'page keep labels': '.pb-keep label',
};
// Turning a recording into text: the models to choose from, and what was heard.
const SPEECH = {
  'speech headings': '#transcribe-title, .speech-name, .speech-models legend, .speech-model strong',
  'speech notes': '#transcribe .quiet-note, .speech-model small',
  'speech buttons': '#transcribe button:not(:disabled)',
  'speech result': '#heard-text, #heard-book',
};
// Names and dates found in the writing: the line above Records, and the window to keep or remove them.
const FOUND_LINE = { 'found line': '.found-message, .found-on', 'found line buttons': '.found-strip button:not([hidden]):not(:disabled)', 'found mark': '.records-room .unconfirmed' };
const FOUND_WINDOW = { 'found headings': '#found-title', 'found notes': '#found .quiet-note, .found-sort-word', 'found sentences': '.found-sentence', 'found fields': '.found-name, .found-sort', 'found buttons': '#found button' };
// Each place the finish shows, with the text on it. `needs` are the groups that have to be found there, or the test is looking at nothing.
const LIBRARY = { 'library bar': '.library-bar-name', 'library bar button': '.library-bar .bar-primary', 'library heading': '.home-card .brand', 'library text': '.home-card .lead, .project-title, .project-note', 'library links': '.home-links button', 'library field': '#new-title', 'library main button': '#start-project' };
const ROOM = {
  'title': '.room-header .bar-title h1, .room-subtitle',
  'counts': '.bar-words > span',
  'bar buttons': '.room-header .bar-right > .bar-button, .bar-side > button',
  'view switch': '.room-header .mode-tab',
  'list headings': '.column-head h2',
  'fold tools': '.fold-tool',
  'rows': '.row-title',
  'row counts': '.row-words',
  'list buttons': '.column-actions button',
  'filter': '#chapter-filter',
  'formatting': '.format-bar .tool',
  'footer': '.page-footer > *',
};
const FIND = { 'find fields': '.page-find input:not([type="checkbox"]), .page-find select', 'find buttons': '.page-find button', 'find words': '.page-find label, .find-count', 'comment heading': '.comments h2', 'comment parts': '.comment-quote, .comment-text, .comment-remove' };
const MENU = { 'menu items': '.popup-menu [role="menuitem"] span:first-child' };
const PREFS = { 'preferences title': '#prefs-title', 'preferences sections': '.prefs-nav button', 'preferences labels': '.prefs-pane:not([hidden]) .field > span', 'preferences boxes': '.prefs-pane:not([hidden]) select', 'preferences foot': '.prefs-foot button' };
const MORE = { 'more items': '.more-menu [role="menuitem"] .bar-label' };
// The quiet notes sit where the finish is brightest. On Windows and Mac one of the shared theme's fell short in Forest with Glass.
// The quiet notes of Preferences are measured here, in every section that has one, as the shared picker fills Appearance and has none.
const NOTES = { 'notes in preferences': '.prefs-pane:not([hidden]) .quiet-note' };
const LOCKED = { 'lock title': '.home-card h1, .home-card .brand', 'lock words': '.home-card .lead, .home-card .quiet-note, .home-card p', 'lock boxes': '.home-card input', 'lock buttons': '.home-card button' };
// Windows with words of their own kind in them: the Help window's tabs, and buttons that read as links.
const WINDOWS = [
  ['help-center', { 'help tabs': '.help-head .mode-tab' }],
  ['export-book', { 'export window links': 'dialog[open] .link' }],
  ['about', { 'about buttons': 'dialog[open] .link', 'about links': 'dialog[open] a' }],
];
const SMALL = [{ width: 640, height: 480 }, { width: 800, height: 600 }];
// Reading mode, while it reads: its top bar, the words, the marked paragraph and the reading bar.
const READING = {
  'reading mode top bar': '.reading-header button:not(:disabled)',
  'reading mode title': '.reading-page .reading-title',
  'reading mode words': '.reading-page .page-text p:not(.reading-paragraph)',
  'the paragraph being read': '.reading-page .page-text p.reading-paragraph',
  'reading bar words': '.reading-room .speak-status',
  'reading bar lists': '.reading-room .speak-bar select',
};
// A voice that says nothing and finishes when asked, so the mark stays where it's put.
const voiceStandIn = (window) => window.evaluate(() => {
  window.readAloudStandIn = {
    Utterance: class {
      constructor(text) {
        this.text = text;
      }
    },
    synth: {
      getVoices: () => [{ name: 'Desk Voice', lang: 'en-GB', localService: true, default: true }],
      speak(utterance) {
        window.endSaying = () => utterance.onend?.();
      },
      cancel() {},
    },
  };
});
const PASSWORD = 'nine quiet lanterns';

(async () => {
  let { app, window, errors } = await launch();
  await resize(window, 1200, 800);

  const set = async (changes) => {
    await window.evaluate((wanted) => window.storyTracker.saveSettings(wanted), changes);
    await menu(app, 'settings-changed');
    await until(window, async () => {
      const saved = await window.storyTracker.settings();
      return saved.mode === 'auto' || document.documentElement.dataset.theme === saved.theme;
    });
    await frames(window);
  };

  // How long each part takes, so a slow one can be seen in CI.
  let since = Date.now();
  const took = (what) => {
    console.log(`  ${what}: ${Math.round((Date.now() - since) / 1000)}s`);
    since = Date.now();
  };

  const bad = [];
  const seen = {};
  // What falls short is looked at a second time, and counts if it falls short again, as words that really can't be read do.
  // On Windows' test computer, the reading bar in Aero once read far short on one run and not on later ones. The cause isn't
  // known. So the first reading is always printed, to be seen if it happens again. If the second look doesn't find the same
  // things, the first stands.
  const confirmed = async (where, groups) => {
    const first = await measure(window, groups);
    if (!first.failures.length) return first;
    console.log(`  looking again ${where}: ${first.failures.map((one) => `${one.name} ${one.who} ${one.worst} on ${one.behind}`).join('; ')}`);
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
    const second = await measure(window, groups);
    const same = Object.entries(first.counts).every(([name, count]) => second.counts[name] === count);
    const failures = same ? first.failures.filter((one) => second.failures.some((other) => other.name === one.name && other.who === one.who)) : first.failures;
    console.log(`  looked again ${where}: ${failures.length ? `${failures.length} still can’t be read` : 'all readable the second time'}`);
    return { failures, counts: first.counts };
  };
  const check = async (where, groups, optional = []) => {
    const { failures, counts } = await confirmed(where, groups);
    for (const [name, count] of Object.entries(counts)) if (!optional.includes(name)) assert.ok(count > 0, `nothing to measure for “${name}” (${groups[name]}) ${where}`);
    for (const name of Object.keys(counts)) seen[name] = (seen[name] ?? 0) + counts[name];
    bad.push(...failures.map((one) => ({ where, ...one })));
    return failures;
  };

  // Which looks each theme is measured with: all three, except Aero, which is only ever Glass, and High Contrast, only ever Solid.
  // Every theme is measured in Solid. The other looks are measured on the themes their finishes are hardest on, which keeps a run
  // within CI's time: fourteen colours light and dark in nine looks is 236. RTST_LOOKS=light,red:metallic picks from all of them.
  const HARDEST = new Set(['light', 'dark', 'red', 'yellow', 'blue', 'mist', 'cyber', 'forest-light']);
  const combos = Object.entries(THEMES).flatMap(([id, theme]) => (theme.flat ? [[id, 'solid']] : theme.glass ? [[id, 'glass']] : [[id, 'solid'], [id, 'metallic'], [id, 'glass'], [id, 'crystal'], [id, 'neon'], [id, 'matte'], [id, 'retro'], [id, 'holographic'], [id, 'carbon']]));
  const only = process.env.RTST_LOOKS?.split(',');
  combos.splice(0, combos.length, ...combos.filter(([id, look]) => (only ? only.includes(`${id}:${look}`) || only.includes(look) || only.includes(id) : look === 'solid' || THEMES[id].glass || HARDEST.has(id))));

  // The library, before there's a project.
  for (const [theme, look] of combos) {
    await set({ theme, surface: look });
    assert.equal(await surface(window), look);
    await check(`in the library, ${theme} ${look}`, LIBRARY, ['library text']);
  }
  await set({ theme: 'system', surface: 'solid' });

  took('the library');

  // A book with a series, a part, comments and something to find.
  await window.fill('#new-title', 'The Lighthouse Keeper');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  await window.keyboard.type('The keeper climbed the stairs every night.');
  await window.click('#add-series');
  await window.fill('.rename', 'A Series');
  await window.keyboard.press('Enter');
  await window.click('#add-part');
  await window.fill('.rename', 'Part One');
  await window.keyboard.press('Enter');
  await window.click('.ProseMirror');
  await window.keyboard.press('ControlOrMeta+a');
  await window.click('.tool.add-comment');
  await window.fill('.comment-box', 'Look at this again.');
  await window.click('.comment-save');
  await window.waitForSelector('.comment-card');
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });

  // The choice: Preferences has it under Theme, and the View menu has it too. Each follows the other.
  await menu(app, 'preferences');
  await window.waitForSelector('#preferences[open]');
  await window.click('#prefs-tab-appearance');
  // The shared picker (recon-theme v0.7.0): colours, look and typeface, each a group of radio buttons.
  const colour = (id) => `#pref-picker [data-sec="colours"] .rt-opt[data-value="${id}"]`;
  const lookOpt = (id) => `#pref-picker [data-sec="looks"] .rt-opt[data-value="${id}"]`;
  assert.deepEqual(await window.$$eval('#pref-picker [data-sec]', (nodes) => nodes.map((node) => node.dataset.sec)), ['mode', 'colours', 'looks', 'fonts']);
  assert.deepEqual(await window.$$eval('#pref-picker [data-sec="looks"] .rt-opt', (nodes) => nodes.map((node) => [node.dataset.value, node.querySelector('.rt-name').textContent])), [['solid', 'Solid'], ['metallic', 'Metallic'], ['glass', 'Glass'], ['crystal', 'Crystal'], ['neon', 'Neon Glow'], ['matte', 'Matte'], ['retro', 'Retro CRT'], ['holographic', 'Holographic'], ['carbon', 'Carbon']]);
  // The colour families as the shared list has them, each in its group; light, dark or auto is its own choice above them.
  const shownFamilies = await window.$$eval('#pref-picker [data-sec="colours"] .rt-opt', (nodes) => nodes.map((node) => node.dataset.value));
  assert.deepEqual(shownFamilies, THEME_LIST.groups.flatMap((group) => THEME_LIST.families.filter((family) => family.group === group.id).map((family) => family.id)));
  // On each theme, a small picture of its desk, page and accent.
  assert.match(await window.$eval(colour('plum') + ' .rt-chip', (node) => node.style.background), /linear-gradient/);
  await pickTheme(window, 'plum');
  assert.equal(await window.getAttribute(colour('plum'), 'aria-checked'), 'true');
  await pickTheme(window, 'light');
  await window.click(lookOpt('metallic'));
  await window.waitForFunction(() => document.documentElement.dataset.surface === 'metallic');
  assert.equal(await window.evaluate(() => window.storyTracker.settings().then((saved) => saved.surface)), 'metallic');
  assert.deepEqual(await viewLook(app), [['Solid', 'radio', false, true], ['Metallic', 'radio', true, true], ['Glass', 'radio', false, true], ['Crystal', 'radio', false, true], ['Neon Glow', 'radio', false, true], ['Matte', 'radio', false, true], ['Retro CRT', 'radio', false, true], ['Holographic', 'radio', false, true], ['Carbon', 'radio', false, true]]);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('look-glass').click());
  await window.waitForFunction(() => document.documentElement.dataset.surface === 'glass' && document.querySelector('#pref-picker [data-sec="looks"] .rt-opt[data-value="glass"]').getAttribute('aria-checked') === 'true');
  // High Contrast is drawn one way only. The picker says so, and the choice comes back with another theme.
  for (const [theme, shown] of [['contrast', 'solid']]) {
    await window.click(lookOpt('metallic'));
    await pickTheme(window, theme);
    await window.waitForFunction((wanted) => document.documentElement.dataset.surface === wanted, shown);
    // The page and the View menu are flat; the picker keeps the look that was chosen, so it comes back with another theme.
    assert.equal(await window.getAttribute(lookOpt('metallic'), 'aria-checked'), 'true');
    assert.equal(await window.evaluate(() => document.documentElement.dataset.surface), shown);
    assert.match(await window.textContent('#pref-picker .rt-flat'), /always flat/);
    assert.deepEqual((await viewLook(app)).map((item) => [item[2], item[3]]), ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon'].map((id) => [id === shown, id === shown]), `${theme} in the View menu`);
    await pickTheme(window, 'light');
    await window.waitForFunction(() => document.documentElement.dataset.surface === 'metallic');
  }
  await window.click('#pref-close');
  await window.waitForSelector('#preferences', { state: 'detached' });

  // It's remembered.
  await app.close();
  ({ app, window, errors } = await launch());
  await resize(window, 1200, 800);
  await window.waitForSelector('.ProseMirror');
  assert.equal(await surface(window), 'metallic');
  assert.equal((await viewLook(app))[1][2], true);

  // Where a look is left off, everything is drawn just as Solid draws it.
  const PARTS = ['body', '.room-header', '.column', '.format-bar', '.page-footer', '.sheet', '#add-chapter', '#add-book', '#chapter-filter', '.room-header .bar-button', '.mode-tabs', '.comments'];
  const drawn = () => window.evaluate((parts) => parts.map((selector) => {
    const style = getComputedStyle(document.querySelector(selector));
    return `${selector}: ${style.backgroundImage} | ${style.backgroundColor} | ${style.boxShadow} | ${style.backdropFilter}`;
  }), PARTS);
  const cdp = await window.context().newCDPSession(window);
  const media = (features, kind = '') => cdp.send('Emulation.setEmulatedMedia', { media: kind, features: Object.entries(features).map(([name, value]) => ({ name, value })) });
  const NORMAL = { 'prefers-contrast': 'no-preference', 'prefers-reduced-transparency': 'no-preference', 'forced-colors': 'none' };
  await media(NORMAL);
  await set({ theme: 'light', surface: 'solid' });
  const plain = await drawn();
  for (const look of ['metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']) {
    await set({ theme: 'light', surface: look });
    assert.notDeepEqual(await drawn(), plain, `${look} is on to start with`);
  }
  const OFF = [
    ['forced colours', { ...NORMAL, 'forced-colors': 'active' }, '', ['metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']],
    ['a request for more contrast', { ...NORMAL, 'prefers-contrast': 'more' }, '', ['metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']],
    ['printing', NORMAL, 'print', ['metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']],
    ['a request for less transparency', { ...NORMAL, 'prefers-reduced-transparency': 'reduce' }, '', ['glass']],
  ];
  for (const [what, features, kind, looks] of OFF) {
    for (const look of looks) {
      await media(features, kind);
      await set({ theme: 'light', surface: 'solid' });
      const without = await drawn();
      await set({ theme: 'light', surface: look });
      assert.deepEqual(await drawn(), without, `${look} is off for ${what}`);
    }
  }
  await media(NORMAL);
  await set({ theme: 'contrast', surface: 'solid' });
  const flat = await drawn();
  for (const look of ['metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']) {
    await set({ theme: 'contrast', surface: look });
    assert.deepEqual(await drawn(), flat, `${look} is off for High Contrast`);
  }
  // The page being written is the only thing that takes the look's quiet texture (recon-theme v0.7.0, backdrop.css, at under half the strength, and
  // only ever away from the ink). Its shadow, its title and its words are drawn as in Solid.
  await set({ theme: 'light', surface: 'metallic' });
  const flatOnPage = () => window.$$eval('.sheet, .sheet *', (nodes) => nodes.map((node) => `${node.className || node.tagName}: ${node.matches('.sheet') ? 'the page' : getComputedStyle(node).backgroundImage} | ${getComputedStyle(node).boxShadow} | ${getComputedStyle(node).borderTopColor}`));
  const metal = await flatOnPage();
  await set({ theme: 'light', surface: 'solid' });
  assert.deepEqual(metal, await flatOnPage(), 'the page keeps its shadow, and its title and words are drawn as in Solid');

  // The measuring has to catch what it's for: dark panels under a look's dark words, and frosting that lets too much through.
  // Metallic's bars are pale in every theme (recon-theme 0.12.0), so a black panel under its words is the fault.
  await set({ theme: 'dark', surface: 'metallic' });
  await window.evaluate(() => {
    const worse = new CSSStyleSheet();
    worse.replaceSync('html[data-surface="metallic"] :is(.column.column, .room-header.room-header) { background: #000 !important; }');
    window.worse = worse;
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, worse];
  });
  assert.ok((await measure(window, { rows: '.row-title', title: '.bar-title h1' })).failures.length > 0, 'black panels under Metallic’s dark words must show as unreadable');
  // Looking twice must not let a real fault through.
  assert.ok((await confirmed('with a fault made on purpose', { rows: '.row-title' })).failures.length > 0, 'a real fault is still there the second time');
  await window.evaluate(() => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== window.worse); });
  await set({ theme: 'dark', surface: 'glass' });
  await window.evaluate(() => {
    const worse = new CSSStyleSheet();
    worse.replaceSync('html[data-surface="glass"] .column.column { background: #fff !important; }');
    window.worse = worse;
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, worse];
  });
  assert.ok((await measure(window, { rows: '.row-title' })).failures.length > 0, 'light panels under light text must show as unreadable');
  await window.evaluate(() => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== window.worse); });

  // Every theme, with each look it can have.
  for (const [theme, look] of combos) {
    const at = `${theme} ${look}`;
    await set({ theme, surface: look });
    await window.mouse.move(600, 600);
    await check(`in the writing room, ${at}`, ROOM, ['row counts']);
    if (process.env.RTST_SHOTS) await window.screenshot({ path: path.join(process.env.RTST_SHOTS, `look-${theme}-${look}.png`) });

    await menu(app, 'find');
    await window.waitForSelector('.page-find:not([hidden])');
    await window.fill('.find-query', 'keeper');
    await check(`with find and the comments, ${at}`, FIND, ['find words']);
    await window.keyboard.press('Escape');
    await window.waitForFunction(() => document.activeElement?.closest('.ProseMirror'));

    await window.locator('#chapter-list .row-main').first().click({ button: 'right' });
    await window.waitForSelector('.popup-menu');
    await window.mouse.move(900, 700);
    await check(`with a menu open, ${at}`, MENU);
    await window.keyboard.press('Escape');

    await menu(app, 'preferences');
    await window.waitForSelector('#preferences[open]');
    await window.click('#prefs-tab-appearance');
    await window.mouse.move(5, 5);
    await check(`in Preferences, ${at}`, PREFS, ['preferences labels', 'preferences boxes']);
    // The shared picker fills the top of Appearance, so the labels of the boxes under it are measured after the pane is scrolled to its end.
    await window.evaluate(() => { const panes = document.querySelector('.prefs-panes'); if (panes) panes.scrollTop = panes.scrollHeight; });
    await window.mouse.move(5, 5);
    await check(`in Preferences, scrolled down, ${at}`, { 'preferences labels': PREFS['preferences labels'], 'preferences boxes': PREFS['preferences boxes'] }, ['preferences labels', 'preferences boxes']);
    if (process.env.RTST_SHOTS) await window.screenshot({ path: path.join(process.env.RTST_SHOTS, `prefs-${theme}-${look}.png`) });
    await window.keyboard.press('Escape');
    await window.waitForSelector('#preferences', { state: 'detached' });
  }

  took('the writing room');

  // A wide window, where the Reading mode button has its words on it.
  await resize(window, 1600, 900);
  await window.waitForSelector('.room-header .reading-button.named .bar-name');
  for (const [theme, look] of combos) {
    await set({ theme, surface: look });
    await window.mouse.move(600, 600);
    await check(`on the named button in a wide window, ${theme} ${look}`, { 'reading mode button with its words': '.room-header .reading-button.named' });
  }
  await resize(window, 1200, 800);
  await window.waitForFunction(() => !document.querySelector('.reading-button .bar-name'));

  took('the wide window');

  // Reading mode, reading the paragraph under the title, with a second one that isn't being read.
  await window.click('.page-column .ProseMirror');
  await window.keyboard.press('ControlOrMeta+End');
  await window.keyboard.press('Enter');
  await window.keyboard.type('The lamp had burned low by morning.');
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });
  await voiceStandIn(window);
  await menu(app, 'reading-mode');
  await window.waitForSelector('.reading-room:not([hidden]) .speak-bar');
  await window.click('.reading-room [data-read="play"]');
  await window.waitForSelector('.reading-title.reading-sentence');
  await window.evaluate(() => window.endSaying());
  await window.waitForSelector('.reading-page .page-text p.reading-paragraph');
  for (const size of [{ width: 1200, height: 800 }, SMALL[0]]) {
    await resize(window, size.width, size.height);
    for (const [theme, look] of combos) {
      await set({ theme, surface: look });
      await window.mouse.move(size.width - 5, size.height / 2);
      assert.equal(await window.$eval('.reading-room .speak-bar', (bar) => getComputedStyle(bar).backdropFilter), 'none', `the reading bar blurs nothing, ${theme} ${look}`);
      const unreadable = await check(`in Reading mode, ${theme} ${look}, ${size.width}x${size.height}`, READING);
      // On Windows' test computer the reading bar in Aero has sometimes been left unpainted: styled right, with only the page
      // behind it to be seen. If it, or any bar, reads short again, this says how it's styled and what it looks like.
      if (unreadable.length) {
        const saw = await window.evaluate(() => {
          const drawn = (node) => {
            const style = getComputedStyle(node);
            return [style.backgroundImage.slice(0, 400), style.backgroundColor, style.color, style.backdropFilter];
          };
          const bar = document.querySelector('.reading-room .speak-bar');
          const at = bar.getBoundingClientRect();
          return { bar: drawn(bar), list: drawn(bar.querySelector('.speak-voice')), at: [at.x, at.y, at.width, at.height].map(Math.round), inner: [window.innerWidth, window.innerHeight] };
        });
        console.log(`DIAG reading bar ${theme} ${look} ${size.width}: ${JSON.stringify(saw)}`);
        const top = Math.max(0, saw.at[1] - 40);
        console.log(`DIAG-PICTURE ${(await window.screenshot({ type: 'jpeg', quality: 60, clip: { x: 0, y: top, width: saw.inner[0], height: saw.inner[1] - top } })).toString('base64')}`);
      }
      if (process.env.RTST_SHOTS) await window.screenshot({ path: path.join(process.env.RTST_SHOTS, `reading-${theme}-${look}-${size.width}.png`) });
    }
  }
  await resize(window, 1200, 800);
  await menu(app, 'reading-mode');
  await window.waitForFunction(() => !document.querySelector('.room').classList.contains('reading'));

  took('Reading mode');

  // The More menu, which a narrow window has.
  await resize(window, 700, 600);
  for (const [theme, look] of combos) {
    await set({ theme, surface: look });
    await window.click('.more-button');
    await window.mouse.move(5, 590);
    // Every item is on top. A bar that blurs what's behind it makes a layer of its own, which its menu must not be stuck under.
    const covered = await window.$$eval('.more-menu [role="menuitem"]', (items) => items.filter((item) => item.offsetParent).filter((item) => {
      const box = item.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return !(hit && item.contains(hit));
    }).map((item) => item.getAttribute('aria-label')));
    assert.deepEqual(covered, [], `the More menu is covered, ${theme} ${look}`);
    // It can't blur what's behind it from inside the bar, so it has to be all but solid. Measuring the words can't show this,
    // since that hides the letters behind the menu along with its own.
    const solid = await window.$eval('.more-menu', (menu) => {
      const pixel = new OffscreenCanvas(1, 1).getContext('2d');
      pixel.fillStyle = getComputedStyle(menu).backgroundColor;
      pixel.fillRect(0, 0, 1, 1);
      return pixel.getImageData(0, 0, 1, 1).data[3] / 255;
    });
    assert.ok(solid >= 0.95, `the More menu is only ${Math.round(solid * 100)}% solid, ${theme} ${look}`);
    await check(`in More, ${theme} ${look}`, MORE);
    await window.keyboard.press('Escape');
  }

  took('the More menu');

  // Small windows, where words land on other parts of each finish. What a window is too small to show isn't asked for.
  for (const { width, height } of SMALL) {
    await resize(window, width, height);
    for (const [theme, look] of combos) {
      const at = `${theme} ${look}, ${width}x${height}`;
      await set({ theme, surface: look });
      await window.mouse.move(width - 5, height - 5);
      await check(`in a small writing room, ${at}`, ROOM, Object.keys(ROOM));
      await menu(app, 'find');
      await window.waitForSelector('.page-find:not([hidden])');
      await window.fill('.find-query', 'keeper');
      await check(`with find in a small window, ${at}`, FIND, Object.keys(FIND));
      await window.keyboard.press('Escape');
      await window.waitForFunction(() => document.activeElement?.closest('.ProseMirror'));
      await window.click('.more-button');
      await window.mouse.move(5, height - 5);
      await check(`in More in a small window, ${at}`, MORE);
      await window.keyboard.press('Escape');
    }
  }
  await resize(window, 1200, 800);

  took('small windows');

  // The quiet notes in every section of Preferences that has one, in the looks that put a finish behind them.
  await menu(app, 'preferences');
  await window.waitForSelector('#preferences[open]');
  const noted = [];
  for (const tab of await window.$$eval('.prefs-nav [role="tab"]', (tabs) => tabs.map((one) => one.id))) {
    await window.click(`#${tab}`);
    // Some sections fill themselves in a moment after they're shown.
    const shown = await window.waitForSelector('.prefs-pane:not([hidden]) .quiet-note', { timeout: 1500 }).then(() => true, () => false);
    if (shown) noted.push(tab);
  }
  assert.ok(noted.length >= 3, `sections of Preferences with a quiet note: ${noted}`);
  for (const [theme, look] of combos.filter(([, surfaceName]) => surfaceName !== 'solid')) {
    await set({ theme, surface: look });
    for (const tab of noted) {
      await window.click(`#${tab}`);
      await window.mouse.move(5, 5);
      await check(`in ${tab}, ${theme} ${look}`, NOTES, ['notes in preferences']);
    }
  }
  await window.keyboard.press('Escape');
  await window.waitForSelector('#preferences', { state: 'detached' });

  took('preferences');

  for (const [command, groups] of WINDOWS) {
    await menu(app, command);
    await window.waitForSelector('dialog[open]');
    for (const [theme, look] of combos) {
      await set({ theme, surface: look });
      await window.mouse.move(3, 3);
      await check(`in ${command}, ${theme} ${look}`, groups);
    }
    // Taken off the page, as closing it would.
    await window.evaluate(() => document.querySelectorAll('dialog[open]').forEach((one) => { one.close(); one.remove(); }));
  }

  took('other windows');

  // The lock screen: a card with quiet notes, and the bar over it.
  await window.evaluate(async (password) => {
    await window.storyTracker.makeRecovery();
    await window.storyTracker.setPassword({ password });
    await window.storyTracker.closeProject();
  }, PASSWORD);
  await window.reload();
  await window.waitForSelector('body[data-state="ready"]');
  await window.waitForSelector('#lock-password');
  await holdStill(window);
  for (const [theme, look] of combos) {
    await set({ theme, surface: look });
    await window.mouse.move(5, 5);
    await check(`on the lock screen, ${theme} ${look}`, LOCKED, ['lock words']);
    await window.click('#lock-forgot');
    await window.waitForSelector('.home-card .quiet-note');
    await window.mouse.move(5, 5);
    await check(`on the lock screen with a forgotten password, ${theme} ${look}`, LOCKED, ['lock boxes']);
    await window.click('#lock-back-password');
    await window.waitForSelector('#lock-password');
  }

  took('the lock screen');

  // A page of a picture book: without its picture, then with words on it, on a light panel and on a dark one.
  await window.getByRole('button', { name: 'Back to the library' }).click();
  await window.waitForSelector('#new-title');
  await window.fill('#new-title', 'The Red Kite');
  await window.selectOption('#new-kind', 'picture');
  await window.click('#start-project');
  await window.waitForSelector('.pb-frame .ProseMirror');
  await holdStill(window);
  await window.focus('.pb-frame .ProseMirror');
  await window.keyboard.type('A red kite went up.');
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });
  const kite = path.join(profile, 'kite.png');
  fs.writeFileSync(kite, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNoaGgAAAMEAYFL09IQAAAAAElFTkSuQmCC', 'base64'));
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, kite);
  // A tall window, so the whole page and the boxes under it are on screen at once and each pair is measured once.
  await resize(window, 1200, 1400);
  const pages = async (state, needs) => {
    for (const [theme, look] of combos) {
      await set({ theme, surface: look });
      await window.mouse.move(1195, 5);
      await check(`on a picture book page ${state}, ${theme} ${look}`, PICTURE_PAGE, Object.keys(PICTURE_PAGE));
    }
    for (const name of needs) assert.ok(seen[name] > 0, `nothing to measure for “${name}” ${state}`);
  };
  // A layout that prints no words says so, so the warning is on screen too.
  await window.selectOption('#page-layout', 'picture-only');
  await pages('with no picture', ['page warning', 'page layout lists', 'page picture buttons', 'add a picture button', 'page box labels', 'page boxes']);
  await window.click('#page-picture');
  await window.waitForSelector('.pb-art img[src]');
  await window.selectOption('#page-layout', 'words-on-picture');
  await pages('with words on its picture', ['page words', 'page keep labels']);
  await resize(window, 1200, 800);

  took('picture book pages');

  // The window that turns a recording into text, with one model on this computer, one not, and words heard.
  const tone = Buffer.alloc(44 + 8000 * 2);
  tone.write('RIFF', 0);
  tone.writeUInt32LE(36 + 16000, 4);
  tone.write('WAVEfmt ', 8);
  tone.writeUInt32LE(16, 16);
  tone.writeUInt16LE(1, 20);
  tone.writeUInt16LE(1, 22);
  tone.writeUInt32LE(8000, 24);
  tone.writeUInt32LE(16000, 28);
  tone.writeUInt16LE(2, 32);
  tone.writeUInt16LE(16, 34);
  tone.write('data', 36);
  tone.writeUInt32LE(16000, 40);
  for (let at = 0; at < 8000; at += 1) tone.writeInt16LE(Math.round(Math.sin(at / 4) * 12000), 44 + at * 2);
  const spoken = path.join(profile, 'A walk.wav');
  fs.writeFileSync(spoken, tone);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    dialog.showMessageBox = async () => ({ response: 0 });
  }, spoken);
  await menu(app, 'attachments');
  await window.click('#attachment-add');
  await window.locator('.file-more').filter({ has: window.locator('option[value="text"]') }).first().selectOption('text');
  await window.locator('#transcribe .speech-download').first().click();
  await window.waitForSelector('#transcribe .speech-remove');
  await window.click('#speech-start');
  await window.waitForSelector('#heard-text');
  for (const [theme, look] of combos) {
    await set({ theme, surface: look });
    await window.mouse.move(1195, 5);
    await check(`turning a recording into text, ${theme} ${look}`, SPEECH, Object.keys(SPEECH));
  }
  for (const name of Object.keys(SPEECH)) assert.ok(seen[name] > 0, `nothing to measure for “${name}”`);
  await window.click('#transcribe-close');
  await window.click('#discard-typed-yes');
  await window.waitForSelector('#transcribe', { state: 'detached' });

  took('turning a recording into text');

  // What was found in the writing.
  await window.keyboard.press('Escape');
  await window.waitForSelector('#attachments', { state: 'detached' });
  await window.click('#mode-write');
  await window.waitForSelector('.pb-frame .ProseMirror');
  await window.click('.pb-frame .ProseMirror');
  await window.keyboard.press('Control+End');
  await window.keyboard.insertText(' On 3 May 1804 Marit Vale saw the kite over Tollmere. "Look," said Orrin. Marit Vale ran to Tollmere with Orrin. Orrin said nothing in Tollmere.');
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });
  await window.click('#mode-records');
  await window.waitForSelector('#found-review:not([hidden])');
  await window.waitForSelector('.records-room .unconfirmed');
  for (const [theme, look] of combos) {
    await set({ theme, surface: look });
    await window.mouse.move(1195, 5);
    await check(`names found in the writing, ${theme} ${look}`, FOUND_LINE, Object.keys(FOUND_LINE));
  }
  await window.click('#found-review');
  await window.waitForSelector('.found-row');
  for (const [theme, look] of combos) {
    await set({ theme, surface: look });
    await window.mouse.move(1195, 5);
    await check(`keeping or removing what was found, ${theme} ${look}`, FOUND_WINDOW, Object.keys(FOUND_WINDOW));
  }
  for (const name of Object.keys({ ...FOUND_LINE, ...FOUND_WINDOW })) assert.ok(seen[name] > 0, `nothing to measure for “${name}”`);
  await window.click('#found-close');

  took('names found in the writing');

  if (!only) assert.deepEqual(Object.entries(seen).filter(([, count]) => count === 0).map(([name]) => name), [], 'every kind of control was measured somewhere');
  const report = bad.map((one) => `${one.where}: ${one.name} ${one.who} ${one.worst} of ${one.need} (text ${one.colour} on ${one.behind})`);
  assert.deepEqual(report, [], `text that can't be read well:\n  ${report.join('\n  ')}`);
  assert.deepEqual(errors, []);
  await app.close();
  console.log(`look e2e passed (${combos.length} theme and look pairs)`);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
