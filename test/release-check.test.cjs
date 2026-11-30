// The check the Release workflow runs first (scripts/release-check.cjs): a run makes a new release, or it stops. And that the workflow
// really does run it before building anything.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { releasedOnGitHub, tagFor, taggedOnOrigin } = require('../scripts/release-check.cjs');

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

test('the Release workflow checks before it builds, and publishes the tag that was checked', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'release.yml'), 'utf8').replace(/\r\n/g, '\n');
  const jobs = Object.fromEntries(workflow.split(/^jobs:\n/m)[1].split(/^ {2}(?=\S)/m).filter(Boolean).map((part) => [part.slice(0, part.indexOf(':')), part]));
  assert.deepEqual(Object.keys(jobs), ['check', 'build', 'publish']);
  assert.match(jobs.check, /run: node scripts\/release-check\.cjs/);
  assert.match(jobs.check, /GH_TOKEN: /);
  assert.match(jobs.build, /needs: check\n/);
  assert.match(jobs.publish, /needs: \[check, build\]\n/);
  assert.match(jobs.publish, /tag_name: \$\{\{ needs\.check\.outputs\.tag \}\}/);
  assert.ok(!/GITHUB_REF_NAME/.test(workflow), 'the tag comes from the check alone');
});
