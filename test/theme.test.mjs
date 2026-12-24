// The shared theme (recon-theme): the copies under src/renderer/shared are exactly what theme.lock says, and they are what
// the app really loads. Nothing here reaches for the other repository: it's private, and CI has no access.
// The copy-and-check logic itself is tested in core.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { THEME, sync, verify } from '../scripts/theme-sync.mjs';
import { DATA, themeData, written } from '../scripts/theme-data.mjs';
import themes from '../src/shared/themes.js';
import colour from '../src/shared/colour.js';

const { GLASS_PAGE } = colour;

const root = path.join(import.meta.dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, THEME.lock), 'utf8'));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('theme: the shared files here are exactly what theme.lock says, taken in at a tag', () => {
  assert.deepEqual(verify(root), []);
  assert.equal(lock.source, 'neogentrics/recon-theme');
  assert.match(lock.tag, /^v\d+\.\d+\.\d+$/);
  assert.match(lock.commit, /^[0-9a-f]{40}$/);
  const files = Object.keys(lock.pieces.theme.files);
  for (const name of ['backdrop.css', 'brand.js', 'buttons.css', 'carbon.css', 'crystal-colors.json', 'crystal.css', 'crystal.json', 'fonts-folder.mjs', 'fonts-user.js', 'fonts.css', 'fonts.json', 'glass.css', 'holographic.css', 'looks.json', 'matte.css', 'metallic.css', 'neon.css', 'picker.css', 'picker.js', 'retro.css', 'theme.css', 'themes.json', 'look-check.js', 'looks.css', 'preferences.js', 'ribbon.js', 'settings.css', 'shell-check.js', 'shell.css', 'shell.js', 'theme-button.js', 'tips.js']) assert.ok(files.includes(name), name);
  // The six families of font, each with its licence beside it.
  const families = ['atkinson-hyperlegible-next', 'inter', 'jetbrains-mono', 'lexend', 'literata', 'opendyslexic'];
  for (const family of families) {
    assert.ok(files.includes(`fonts/${family}/LICENSE.txt`), `${family} keeps its licence`);
    assert.ok(files.some((name) => name.startsWith(`fonts/${family}/`) && name.endsWith('.woff2')), family);
  }
  assert.equal(files.length, 32 + families.length * 4, 'the 32 files above and four for each family: nothing else came in');
});

test('theme: an edited, missing or added file is caught', () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-drift-'));
  fs.cpSync(path.join(root, THEME.into), path.join(copy, THEME.into), { recursive: true });
  for (const f of [THEME.lock, 'package.json']) fs.cpSync(path.join(root, f), path.join(copy, f));
  assert.deepEqual(verify(copy), [], 'the copy starts clean');
  const file = path.join(copy, THEME.into, 'theme', 'metallic.css');
  const original = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, original.replace('.14', '.15'));                       // one shade a little stronger
  assert.ok(verify(copy).some((p) => /metallic\.css was changed here: change it in neogentrics\/recon-theme/.test(p)));
  fs.rmSync(file);
  assert.ok(verify(copy).some((p) => /metallic\.css is missing/.test(p)));
  fs.writeFileSync(file, original);
  fs.writeFileSync(path.join(copy, THEME.into, 'theme', 'mine.css'), '.toolbar {}');
  assert.ok(verify(copy).some((p) => p.includes(`theme/mine.css isn’t in ${THEME.lock}`)));
});

test('theme: the app loads the shared looks after its own styles, and has no other copy beside them', () => {
  const loaded = [...read('src/renderer/page-styles.css').matchAll(/@import '([^']+)';/g)].map((m) => m[1]);
  assert.deepEqual(loaded, ['./style.css', './shared/theme/glass.css', './shared/theme/metallic.css', './shared/theme/crystal.css', './shared/theme/neon.css', './shared/theme/matte.css', './shared/theme/retro.css', './shared/theme/holographic.css', './shared/theme/carbon.css', './looks-fit.css', '../main/core/update-notice/update-notice.css', '../main/core/whats-new/whats-new.css', './shared/theme/backdrop.css', './shared/theme/fonts.css', './shared/theme/picker.css', './shared/theme/buttons.css'], 'the app’s own styles, the looks, what its themes need on top, the backdrop, the fonts, the picker, and the shared buttons last');
  assert.match(read('scripts/build-renderer.mjs'), /style: join\(root, 'src\/renderer\/page-styles\.css'\)/, 'and that is what the window is built with');
  // Without this on the root, the looks leave every part of this app unstyled.
  assert.match(read('src/renderer/index.html'), /<html lang="en" data-app="story-tracker">/);
  // This app's styles have their own names, so theme.css and brand.js aren't loaded as they are: the colours reach the window
  // through theme-data.json.
  const sources = fs.readdirSync(path.join(root, 'src'), { recursive: true }).map((f) => `src/${String(f).split(path.sep).join('/')}`)
    .filter((f) => !f.startsWith(`${THEME.into}/`));
  for (const file of sources.filter((f) => /\.(js|css|html)$/.test(f))) assert.doesNotMatch(read(file), /(?:from|import|href=|require\()\s*['"(][^'")]*shared\/theme\/(theme\.css|brand\.js)/, file);
  // A new file under an old name would be loaded by nobody the lock checks.
  assert.deepEqual(sources.filter((f) => /\/(theme\.css|glass\.css|metallic\.css|crystal\.css|neon\.css|matte\.css|retro\.css|holographic\.css|carbon\.css|buttons\.css|brand\.js)$/.test(f)), []);
});

test('theme: the app’s table of themes is what the shared files make, and has every theme on the shared list', () => {
  assert.equal(read(DATA).replaceAll('\r\n', '\n'), written(themeData(root)), `${DATA} is out of date: run node scripts/theme-data.mjs`);
  const list = JSON.parse(read(`${THEME.into}/theme/themes.json`));
  assert.deepEqual(Object.keys(themes.THEMES), list.themes.map((theme) => theme.id));
  assert.deepEqual(themes.THEME_GROUPS, list.groups);
  for (const theme of list.themes) {
    const ours = themes.THEMES[theme.id];
    assert.deepEqual([ours.label, ours.tone, ours.group, Boolean(ours.flat)], [theme.label, theme.tone, theme.group, theme.flat], theme.id);
    assert.ok(list.groups.some((group) => group.id === theme.group), theme.id);
    // The list's own small picture of the theme agrees with the colours worked out from the stylesheet.
    assert.deepEqual([ours.desk, ours.sheet.slice(0, 7), ours.accent], [theme.swatch.desk, theme.swatch.page, theme.swatch.accent].map((colour) => colour.toLowerCase()), theme.id);
  }
});

test('theme: this app’s parts go by the names the shared looks style', () => {
  const [glass, metallic, crystal, buttons] = ['glass', 'metallic', 'crystal', 'buttons'].map((name) => read(`${THEME.into}/theme/${name}.css`));
  const ours = ['room-header', 'library-bar', 'format-bar', 'page-footer', 'column', 'comments', 'page-find', 'dialog', 'home-card', 'popup-menu', 'more-menu', 'column-menu', 'mention-pop', 'record-picker', 'sheet'];
  const code = fs.globSync('src/renderer/*.js', { cwd: root }).map(read).join('\n');
  for (const name of ours) {
    for (const [look, css] of [['glass', glass], ['metallic', metallic], ['crystal', crystal]]) if (!(name === 'sheet' && look !== 'glass')) assert.match(css, new RegExp(`\\.${name}(?![\\w-])`), `${look}.css styles .${name}`);
    assert.match(code, new RegExp(`(?<![\\w-])${name}(?![\\w-])`), `the window has a .${name}`);
  }
  // The names of this app's rows of buttons, which the shared buttons colour.
  for (const name of ['room-header', 'library-bar', 'column-actions', 'format-bar', 'page-find', 'dialog-actions', 'prefs-foot', 'bar-button', 'bar-primary', 'mode-tab', 'tb-btn']) assert.match(buttons, new RegExp(`\\.${name}(?![\\w-])`), `buttons.css colours .${name}`);
  // Two names the shared files use for other things. Ours were renamed.
  assert.doesNotMatch(code, /class: '(?:[^']* )?(?:toolbar|find-bar)(?: [^']*)?'/);
});

test('theme: highlight and letter colours are shaded for the page as the shared Glass draws it', () => {
  const page = /\.page \{\s*background: color-mix\(in srgb, var\(--page\) (\d+)%, transparent\);/.exec(read(`${THEME.into}/theme/glass.css`));
  assert.ok(page, 'glass.css still says how solid the page is');
  assert.equal(GLASS_PAGE, Number(page[1]) / 100);
});

test('theme: theme-sync copies a tag into its own folder and writes theme.lock, leaving the shared code alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-script-'));
  const repo = path.join(dir, 'recon-theme');
  const app = path.join(dir, 'app');
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { stdio: 'pipe' });
  fs.mkdirSync(path.join(repo, 'theme'), { recursive: true });
  // The folder is one piece here, made of the groups modules.json names (the looks, the fonts, a group for each family).
  const families = ['atkinson-hyperlegible-next', 'lexend', 'opendyslexic', 'inter', 'literata', 'jetbrains-mono'];
  const modules = { theme: { files: ['theme.css'] }, fonts: { files: ['fonts.json'] }, ...Object.fromEntries(families.map((id) => [`font-${id}`, { files: [`fonts/${id}/font.css`] }])) };
  fs.writeFileSync(path.join(repo, 'modules.json'), JSON.stringify(modules));
  fs.writeFileSync(path.join(repo, 'theme', 'theme.css'), ':root {}\n');
  fs.writeFileSync(path.join(repo, 'theme', 'fonts.json'), '{}\n');
  for (const id of families) {
    fs.mkdirSync(path.join(repo, 'theme', 'fonts', id), { recursive: true });
    fs.writeFileSync(path.join(repo, 'theme', 'fonts', id, 'font.css'), `/* ${id} */\n`);
  }
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  git('tag', 'v1.0.0');
  fs.mkdirSync(path.join(app, 'src/main/core'), { recursive: true });
  fs.writeFileSync(path.join(app, 'src/main/core', 'keep.js'), 'x');
  fs.writeFileSync(path.join(app, 'package.json'), '{}');

  assert.deepEqual(sync({ root: app, tag: 'v1.0.0', source: repo }).problems, []);
  assert.equal(fs.readFileSync(path.join(app, 'src/renderer/shared/theme/theme.css'), 'utf8'), ':root {}\n');
  assert.equal(fs.readFileSync(path.join(app, 'src/renderer/shared/theme/fonts/lexend/font.css'), 'utf8'), '/* lexend */\n');
  assert.equal(JSON.parse(fs.readFileSync(path.join(app, 'theme.lock'), 'utf8')).source, 'neogentrics/recon-theme');
  assert.equal(fs.existsSync(path.join(app, 'core.lock')), false);
  assert.equal(fs.readFileSync(path.join(app, 'src/main/core', 'keep.js'), 'utf8'), 'x');
});
