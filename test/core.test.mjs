// The shared code module (recon-core): the copies under src/main/core are exactly what core.lock says, and the script
// that takes them in only takes a tag. Nothing here reaches for the other repository: it's private, and CI has no access.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { INTO, LOCK, sync, verify } from '../scripts/core-sync.mjs';

const root = path.join(import.meta.dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, LOCK), 'utf8'));

test('core: the shared code here is exactly what core.lock says, taken in at a tag', () => {
  assert.deepEqual(verify(root), []);
  assert.match(lock.tag, /^v\d+\.\d+\.\d+$/);
  assert.match(lock.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(lock.pieces.ai.files), ['providers.js', 'request.js', 'writing.js']);
  assert.deepEqual(Object.keys(lock.pieces['read-aloud'].files), ['supertonic.js', 'voice-text.js', 'voice-tone.js', 'voice-worker.js', 'voices.js']);
  assert.deepEqual(Object.keys(lock.pieces['update-notice'].files), ['update-notice.css', 'update-notice.js']);
  assert.deepEqual(Object.keys(lock.pieces['link-all'].files), ['link-all.js']);
  // The encrypted .rtbook, and the book folder from the same tag. Neither needs a package.
  assert.deepEqual(Object.keys(lock.pieces['book-file'].files), ['book-file.js']);
  assert.deepEqual(Object.keys(lock.pieces['book-file'].dependencies), []);
  assert.deepEqual(Object.keys(lock.pieces['book-folder'].files), ['device-files.js', 'finder.js', 'first-start.js', 'marker.js', 'safe-write.js', 'settled-read.js']);
  assert.deepEqual(Object.keys(lock.pieces['book-folder'].dependencies), []);
  assert.deepEqual(Object.keys(lock.pieces['system-check'].files), ['system-check.js', 'system-check.nsh']);
  assert.deepEqual(Object.keys(lock.pieces['close-guard'].files), ['close-guard.js', 'drafts.js', 'forms.js', 'save-all.js']);
  assert.deepEqual(Object.keys(lock.pieces['speech-to-text'].files), ['listen-worker.js', 'onnx-outputs.js', 'recording.js', 'resample.js', 'speech-store.js', 'whisper.js', 'word-times.js']);
  assert.equal(lock.tag, 'v0.13.0');
});

test('core: an edited, missing or added file is caught, and so is a package that doesn’t match', () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'core-drift-'));
  fs.cpSync(path.join(root, INTO), path.join(copy, INTO), { recursive: true });
  for (const f of [LOCK, 'package.json']) fs.cpSync(path.join(root, f), path.join(copy, f));
  assert.deepEqual(verify(copy), [], 'the copy starts clean');

  const file = path.join(copy, INTO, 'read-aloud', 'voice-tone.js');
  const original = fs.readFileSync(file);
  fs.writeFileSync(file, Buffer.concat([original, Buffer.from(' ')]));          // one space more
  assert.ok(verify(copy).some((p) => /voice-tone\.js was changed here/.test(p)));

  fs.rmSync(file);
  assert.ok(verify(copy).some((p) => /voice-tone\.js is missing/.test(p)));
  fs.writeFileSync(file, original);

  for (const extra of ['read-aloud/mine.js', '.hidden', 'another/piece.js']) {
    const added = path.join(copy, INTO, extra);
    fs.mkdirSync(path.dirname(added), { recursive: true });
    fs.writeFileSync(added, 'x');
    assert.ok(verify(copy).some((p) => p.includes(`${extra} isn’t in ${LOCK}`)), extra);
    fs.rmSync(added);
  }
  assert.deepEqual(verify(copy), []);

  fs.writeFileSync(path.join(copy, LOCK), JSON.stringify({ ...lock, hash: '0'.repeat(64) }));
  assert.ok(verify(copy).some((p) => /hash .* doesn’t match/.test(p)));
  fs.cpSync(path.join(root, LOCK), path.join(copy, LOCK));

  const pkg = JSON.parse(fs.readFileSync(path.join(copy, 'package.json'), 'utf8'));
  for (const list of [pkg.dependencies, pkg.devDependencies]) delete list?.['onnxruntime-web'];
  fs.writeFileSync(path.join(copy, 'package.json'), JSON.stringify(pkg));
  assert.ok(verify(copy).some((p) => /needs onnxruntime-web/.test(p)));
});

test('core: the script copies a tag and writes the lock, and refuses a branch, a moved tag and a path that climbs out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-script-'));
  const repo = path.join(dir, 'recon-core');
  const app = path.join(dir, 'app');
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { stdio: 'pipe' });
  const put = (name, text) => { fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true }); fs.writeFileSync(path.join(repo, name), text); };
  const commit = (message) => { git('add', '-A'); git('commit', '-q', '-m', message); };

  fs.mkdirSync(repo, { recursive: true });
  git('init', '-q', '-b', 'main');
  put('modules.json', JSON.stringify({ ai: { files: ['i.js'] }, 'read-aloud': { files: ['a.js'], dependencies: { thing: '^1.0.0' } }, 'update-notice': { files: ['n.js'] }, citations: { files: ['c.js'] }, 'smart-search': { files: ['s.js'] }, 'link-all': { files: ['l.js'] }, 'book-file': { files: ['b.js'] }, 'book-folder': { files: ['f.js'] }, 'system-check': { files: ['y.js'] }, 'close-guard': { files: ['g.js'] }, 'whats-new': { files: ['w.js'] }, 'whats-new-notes': { files: ['o.js'] }, 'speech-to-text': { files: ['p.js'] } }));
  put('speech-to-text/p.js', 'speech\n');
  put('ai/i.js', 'ai\n');
  put('whats-new/w.js', 'window\n');
  put('whats-new-notes/o.js', 'notes\n');
  put('close-guard/g.js', 'guard\n');
  put('system-check/y.js', 'system\n');
  put('update-notice/n.js', 'card\n');
  put('citations/c.js', 'cite\n');
  put('smart-search/s.js', 'smart\n');
  put('link-all/l.js', 'link\n');
  put('book-file/b.js', 'book\n');
  put('book-folder/f.js', 'folder\n');
  put('read-aloud/a.js', 'one\n');
  put('read-aloud/not-listed.js', 'stays behind\n');
  commit('first');
  git('tag', 'v1.0.0');
  fs.mkdirSync(path.join(app, INTO, 'read-aloud'), { recursive: true });
  fs.writeFileSync(path.join(app, INTO, 'read-aloud', 'old.js'), 'from before\n');
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ dependencies: { thing: '^1.0.0' } }));

  const first = sync({ root: app, tag: 'v1.0.0', source: repo });
  assert.deepEqual(first.problems, []);
  assert.deepEqual(fs.readdirSync(path.join(app, INTO, 'read-aloud')), ['a.js'], 'only the listed files, and nothing left from before');
  assert.equal(fs.readFileSync(path.join(app, INTO, 'read-aloud', 'a.js'), 'utf8'), 'one\n');
  assert.deepEqual(sync({ root: app, tag: 'v1.0.0', source: repo, check: true }).problems, []);

  fs.writeFileSync(path.join(app, INTO, 'read-aloud', 'a.js'), 'edited in the app\n');
  assert.ok(sync({ root: app, tag: 'v1.0.0', source: repo, check: true }).problems.some((p) => /was changed here/.test(p)));
  assert.equal(fs.readFileSync(path.join(app, INTO, 'read-aloud', 'a.js'), 'utf8'), 'edited in the app\n', '--check writes nothing');

  assert.throws(() => sync({ root: app, tag: 'main', source: repo }), /isn’t a tag like/);
  put('read-aloud/a.js', 'two\n');
  commit('second');
  git('branch', 'v2.0.0');                                  // a branch that only looks like a tag
  assert.throws(() => sync({ root: app, tag: 'v2.0.0', source: repo }), /isn’t a tag in/);
  git('tag', '-f', 'v1.0.0');
  assert.throws(() => sync({ root: app, tag: 'v1.0.0', source: repo }), /has moved/);

  put('modules.json', JSON.stringify({ 'read-aloud': { files: ['../modules.json'] } }));
  commit('third');
  git('tag', 'v3.0.0');
  assert.throws(() => sync({ root: app, tag: 'v3.0.0', source: repo }), /isn’t a plain file name/);
});

// recon-theme keeps its looks, its fonts and each family of font as groups of one folder, and a font sits in its family's folder.
test('core: groups of one folder can be taken as one piece, with files in folders, and a name that climbs out is still refused', () => {
  const run = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'core-merge-repo-'));
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'core-merge-app-'));
  const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), text);
  };
  run('init', '--quiet');
  run('config', 'user.name', 'test');
  run('config', 'user.email', 'test@example.com');
  put('modules.json', JSON.stringify({ main: { files: ['a.css'] }, fonts: { files: ['fonts.json'] }, 'font-x': { files: ['fonts/x/font.css', 'fonts/x/LICENSE.txt'] } }));
  for (const name of ['a.css', 'fonts.json', 'fonts/x/font.css', 'fonts/x/LICENSE.txt']) put(`main/${name}`, `${name}\n`);
  run('add', '-A');
  run('commit', '--quiet', '-m', 'one');
  run('tag', 'v1.0.0');
  const module = { repository: 'example/shared', pieces: ['main'], merge: { main: ['main', 'fonts', 'font-x'] }, into: 'shared', lock: 'shared.lock', script: 'x.mjs' };
  fs.writeFileSync(path.join(app, 'package.json'), '{}');
  const { lock: made, problems } = sync({ root: app, tag: 'v1.0.0', source: repo, module });
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(made.pieces.main.files), ['LICENSE.txt'].length ? ['a.css', 'fonts.json', 'fonts/x/LICENSE.txt', 'fonts/x/font.css'] : []);
  assert.equal(fs.readFileSync(path.join(app, 'shared', 'main', 'fonts', 'x', 'font.css'), 'utf8'), 'fonts/x/font.css\n');
  fs.writeFileSync(path.join(app, 'shared', 'main', 'fonts', 'x', 'font.css'), 'edited');
  assert.ok(verify(app, module).some((p) => /fonts\/x\/font\.css was changed here/.test(p)));

  for (const bad of ['fonts/../../modules.json', 'fonts//x.css', '/etc/passwd', 'fonts/.hidden/x.css']) {
    put('modules.json', JSON.stringify({ main: { files: [bad] }, fonts: { files: ['fonts.json'] } }));
    run('add', '-A');
    run('commit', '--quiet', '-m', bad);
    run('tag', `v${2 + ['fonts/../../modules.json', 'fonts//x.css', '/etc/passwd', 'fonts/.hidden/x.css'].indexOf(bad)}.0.0`);
  }
  for (let major = 2; major <= 5; major += 1) assert.throws(() => sync({ root: app, tag: `v${major}.0.0`, source: repo, module }), /isn’t a plain file name/, `v${major}`);
});
