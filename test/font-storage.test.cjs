'use strict';
// The fonts a person adds (recon-theme v0.7.0): the four calls the window can make, over the folder the theme's own storage keeps.
// Only a font file that ships with the theme is used here, and nothing of anyone's own.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { build } = require('esbuild');
const { registerFonts } = require('../src/main/font-storage');

const root = path.join(__dirname, '..');
const sample = path.join(root, 'src/renderer/shared/theme/fonts/lexend/lexend-latin-wght-normal.woff2');

let work;
let handlers;
test.before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-fonts-'));
  // The same bundle the app ships, built here the way scripts/build-renderer.mjs builds it.
  await build({ entryPoints: [path.join(root, 'src/renderer/shared/theme/fonts-folder.mjs')], outfile: path.join(work, 'app', 'dist', 'fonts-folder.cjs'), bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
  handlers = new Map();
  registerFonts({ handle: (channel, fn) => handlers.set(channel, fn), dir: path.join(work, 'data', 'fonts'), appPath: path.join(work, 'app') });
});
test.after(() => fs.rmSync(work, { recursive: true, force: true }));

const call = (channel, ...args) => handlers.get(channel)(...args);

test('fonts: the window can ask for four things and nothing else', () => {
  assert.deepEqual([...handlers.keys()].sort(), ['fonts:list', 'fonts:read', 'fonts:remove', 'fonts:write']);
});

test('fonts: adding, listing, reading and removing a font', async () => {
  assert.deepEqual(await call('fonts:list'), []);
  const bytes = fs.readFileSync(sample);
  await call('fonts:write', { id: 'Made Up.woff2' }, bytes);
  const listed = await call('fonts:list');
  assert.deepEqual(listed.map((item) => [item.id, item.family, item.format]), [['Made Up.woff2', 'Made Up', 'woff2']]);
  assert.deepEqual(Buffer.from(await call('fonts:read', 'Made Up.woff2')), bytes);
  await call('fonts:remove', 'Made Up.woff2');
  assert.deepEqual(await call('fonts:list'), []);
});

test('fonts: a name that is a path, or a file that is not a font, is refused', async () => {
  const bytes = fs.readFileSync(sample);
  for (const id of ['../escape.woff2', '/etc/passwd', 'sub/dir.woff2', '.hidden.woff2', 'plain.txt', '']) {
    await assert.rejects(() => call('fonts:write', { id }, bytes), undefined, `writing ${JSON.stringify(id)}`);
    await assert.rejects(() => call('fonts:read', id), undefined, `reading ${JSON.stringify(id)}`);
  }
  await assert.rejects(() => call('fonts:write', { id: 'Not A Font.woff2' }, Buffer.from('this is only some text')));
  assert.deepEqual(await call('fonts:list'), []);
  assert.deepEqual(fs.readdirSync(path.join(work)).filter((name) => name.endsWith('.woff2')), [], 'nothing was written outside the fonts folder');
});
