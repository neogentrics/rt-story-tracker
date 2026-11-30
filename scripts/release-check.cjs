'use strict';
// Run by the Release workflow before anything is built. Publishing a tag that already has a release changes that release, and replaces
// any download with the same name. So this stops a run that would change a release that's already out, or put builds of one version
// under another's tag. Anything it can't find out stops the run too.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { read: readNotes } = require('./release-notes.cjs');

const VERSION = /^\d+\.\d+\.\d+$/;

// The tag this run may publish. `released(tag)` says whether that tag has a published release, and `taggedAt(tag)` which commit the
// tag is on, or null where there's no such tag.
function tagFor({ version, lockVersions, refType, refName, sha }, { released, taggedAt }) {
  if (!VERSION.test(version ?? '')) throw new Error(`package.json has no usable version (“${version}”).`);
  if (lockVersions.some((other) => other !== version)) {
    throw new Error(`package-lock.json says ${[...new Set(lockVersions)].join(' and ')}, but package.json says ${version}.`);
  }
  const tag = `v${version}`;
  if (refType === 'tag' && refName !== tag) {
    throw new Error(`The tag pushed is ${refName}, but this commit is version ${version}. Tag the commit that has the version, as ${tag} here.`);
  }
  if (released(tag)) {
    throw new Error(`${tag} is already released, and this run would change that release. Raise the version in package.json and package-lock.json first.`);
  }
  const at = taggedAt(tag);
  if (at && at !== sha) throw new Error(`The tag ${tag} is already on another commit (${at}). This run is on ${sha}.`);
  return tag;
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

function releasedOnGitHub(repository, tag, call = run) {
  // This only ever finds published releases. A draft left by a run that failed doesn't count.
  const result = call('gh', ['api', `repos/${repository}/releases/tags/${tag}`, '--silent']);
  if (result.status === 0) return true;
  if (/HTTP 404/.test(result.stderr)) return false;
  throw new Error(`Couldn't ask GitHub whether ${tag} is released: ${result.stderr.trim()}`);
}

function taggedOnOrigin(tag, call = run) {
  const result = call('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
  if (result.status !== 0) throw new Error(`Couldn't read the tags: ${result.stderr.trim()}`);
  const lines = result.stdout.split('\n').filter(Boolean).map((line) => line.split('\t'));
  // A tag with a message of its own points at that message, and the line ending ^{} at the commit.
  const found = lines.find(([, name]) => name.endsWith('^{}')) ?? lines[0];
  return found ? found[0] : null;
}

function main(env = process.env) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'));
  const { version } = read('package.json');
  const lock = read('package-lock.json');
  const tag = tagFor(
    { version, lockVersions: [lock.version, lock.packages[''].version], refType: env.GITHUB_REF_TYPE, refName: env.GITHUB_REF_NAME, sha: env.GITHUB_SHA },
    { released: (wanted) => releasedOnGitHub(env.GITHUB_REPOSITORY, wanted), taggedAt: (wanted) => taggedOnOrigin(wanted) },
  );
  // Found out now, and not after half an hour of building.
  readNotes(env);
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `tag=${tag}\n`);
  console.log(`This run will make a new release, ${tag}.`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}

module.exports = { releasedOnGitHub, tagFor, taggedOnOrigin };
