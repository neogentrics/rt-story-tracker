// The check the Release workflow runs first (scripts/release-check.cjs): a run makes a new release, or it stops. And that the workflow
// really does run it before building anything.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { releasedOnGitHub, tagFor, taggedOnOrigin } = require('../scripts/release-check.cjs');
const { notesFor, read: readNotes } = require('../scripts/release-notes.cjs');

const run = (changes = {}, { out = [], tags = {} } = {}) => tagFor(
  { version: '3.12.0', lockVersions: ['3.12.0', '3.12.0'], refType: 'branch', refName: 'master', sha: 'abc', ...changes },
  { released: (tag) => out.includes(tag), taggedAt: (tag) => tags[tag] ?? null },
);

test('run by hand or by its tag, a new version gets a release of its own', () => {
  assert.equal(run({}, { out: ['v3.11.0'] }), 'v3.12.0');
  assert.equal(run({ refType: 'tag', refName: 'v3.12.0' }, { out: ['v3.11.0'], tags: { 'v3.12.0': 'abc' } }), 'v3.12.0');
  // After a run that failed before releasing, the tag is there already, on the same commit.
  assert.equal(run({}, { tags: { 'v3.12.0': 'abc' } }), 'v3.12.0');
});

test('a release that’s already out is never changed', () => {
  const old = { version: '3.11.0', lockVersions: ['3.11.0', '3.11.0'] };
  const there = { out: ['v3.11.0'], tags: { 'v3.11.0': 'abc' } };
  assert.throws(() => run(old, there), /v3\.11\.0 is already released/);
  assert.throws(() => run({ ...old, refType: 'tag', refName: 'v3.11.0' }, there), /already released/);
});

test('a tag and the version inside the builds have to agree', () => {
  assert.throws(() => run({ refType: 'tag', refName: 'v3.12.0', version: '3.11.0', lockVersions: ['3.11.0'] }), /this commit is version 3\.11\.0/);
  assert.throws(() => run({ refType: 'tag', refName: 'v3.13.0' }), /this commit is version 3\.12\.0/);
  assert.throws(() => run({ lockVersions: ['3.12.0', '3.11.0'] }), /package-lock\.json says 3\.12\.0 and 3\.11\.0/);
  assert.throws(() => run({ version: '3.12', lockVersions: ['3.12'] }), /no usable version/);
});

test('a tag already on another commit stops the run', () => {
  assert.throws(() => run({}, { tags: { 'v3.12.0': 'def' } }), /already on another commit \(def\)/);
});

test('only a clear “not found” counts as not released', () => {
  const answer = (status, stderr = '', stdout = '') => () => ({ status, stderr, stdout });
  assert.equal(releasedOnGitHub('o/r', 'v1.0.0', answer(0)), true);
  assert.equal(releasedOnGitHub('o/r', 'v1.0.0', answer(1, 'gh: Not Found (HTTP 404)')), false);
  for (const trouble of ['gh: Bad credentials (HTTP 401)', 'error connecting to api.github.com', 'gh: Server Error (HTTP 502)', '']) {
    assert.throws(() => releasedOnGitHub('o/r', 'v1.0.0', answer(1, trouble)), /Couldn't ask GitHub/);
  }
  assert.equal(taggedOnOrigin('v1.0.0', answer(0, '', '')), null);
  assert.equal(taggedOnOrigin('v1.0.0', answer(0, '', 'aaa\trefs/tags/v1.0.0\n')), 'aaa');
  assert.equal(taggedOnOrigin('v1.0.0', answer(0, '', 'aaa\trefs/tags/v1.0.0\nbbb\trefs/tags/v1.0.0^{}\n')), 'bbb');
  assert.throws(() => taggedOnOrigin('v1.0.0', answer(128, 'no network')), /Couldn't read the tags/);
});

test('a release’s notes are its own part of the changelog, fit to be read on its page', () => {
  const changelog = [
    '# Changelog', '', '## [2.0.0] - 2026-01-02', '', 'First words,', 'wrapped.', '', '### Changed', '- **One thing** that',
    '  wraps, with [a file](docs/a.md), [a part](#changed) and [a site](https://example.com/x).', '  - Inside it.', '- Two.', '',
    '## [1.0.0] - 2025-01-01', '', 'Old words.',
  ].join('\r\n');
  assert.equal(notesFor(changelog, '2.0.0', { repository: 'o/r', tag: 'v2.0.0' }), [
    'First words, wrapped.', '', '### Changed',
    '- **One thing** that wraps, with [a file](https://github.com/o/r/blob/v2.0.0/docs/a.md), [a part](#changed) and [a site](https://example.com/x).',
    '  - Inside it.', '- Two.', '',
  ].join('\n'));
  assert.throws(() => notesFor(changelog, '3.0.0', { repository: 'o/r', tag: 'v3.0.0' }), /no dated section for 3\.0\.0/);
  assert.throws(() => notesFor('## [Unreleased]\n- Something.', '2.0.0', { repository: 'o/r', tag: 'v2.0.0' }), /no dated section/);
});

test('this version has notes, and they open with who must update, and the warning about 3.11', () => {
  const notes = readNotes({});
  const [first, second] = notes.split('\n\n');
  if (require('../package.json').version === '3.12.1') {
    assert.match(first, /^\*\*On 3\.10\.0, 3\.11\.0 or 3\.12\.0\? Update:\*\* .*a password project could stay unlocked\.$/);
    assert.match(second, /Update every computer you use\./);
    assert.match(second, /Don't use 3\.11's Trash button/);
  }
});

test('the Release workflow checks before it builds, and publishes the tag that was checked', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'release.yml'), 'utf8').replace(/\r\n/g, '\n');
  const jobs = Object.fromEntries(workflow.split(/^jobs:\n/m)[1].split(/^ {2}(?=\S)/m).filter(Boolean).map((part) => [part.slice(0, part.indexOf(':')), part]));
  assert.deepEqual(Object.keys(jobs), ['check', 'build', 'publish']);
  assert.match(jobs.check, /run: node scripts\/release-check\.cjs/);
  assert.match(jobs.check, /GH_TOKEN: /);
  assert.match(jobs.build, /needs: check\n/);
  assert.match(jobs.publish, /needs: \[check, build\]\n/);
  assert.match(jobs.publish, /tag_name: \$\{\{ needs\.check\.outputs\.tag \}\}/);
  assert.match(jobs.publish, /node scripts\/release-notes\.cjs > release-notes\.md[\s\S]*body_path: release-notes\.md/);
  assert.ok(!/GITHUB_REF_NAME/.test(workflow), 'the tag comes from the check alone');
});
