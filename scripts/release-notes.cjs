'use strict';
// The notes on a release's page: this version's own part of CHANGELOG.md, so warnings such as the one about older versions reach
// people there. GitHub's list of what was merged goes after it. Run on its own, it prints the notes for the version in package.json.
const fs = require('node:fs');
const path = require('node:path');

// A line that begins something of its own. Any other line carries on from the one before.
const STARTS = /^(#{1,6} |\s*[-*] |\s*\d+\. |>|\|)/;

function notesFor(changelog, version, { repository, tag }) {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const heading = lines.findIndex((line) => line.startsWith(`## [${version}] - `));
  if (heading < 0) throw new Error(`CHANGELOG.md has no dated section for ${version}.`);
  const next = lines.findIndex((line, at) => at > heading && line.startsWith('## '));
  const out = [];
  for (const line of lines.slice(heading + 1, next < 0 ? lines.length : next)) {
    // A release page breaks lines where the text does, so the changelog's wrapped lines are joined up again.
    const last = out.at(-1);
    if (line.trim() && !STARTS.test(line) && last?.trim() && !last.startsWith('#')) out[out.length - 1] = `${last} ${line.trim()}`;
    else out.push(line);
  }
  const text = out.join('\n').trim();
  if (!text) throw new Error(`CHANGELOG.md says nothing about ${version}.`);
  // A link to a file in the repository only works there, so it points at that file as it was in this release.
  return `${text.replace(/\]\((?![a-z]+:|#)([^)]+)\)/g, `](https://github.com/${repository}/blob/${tag}/$1)`)}\n`;
}

function read(env = process.env) {
  const file = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
  const { version } = JSON.parse(file('package.json'));
  return notesFor(file('CHANGELOG.md'), version, { repository: env.GITHUB_REPOSITORY || 'neogentrics/rt-story-tracker', tag: `v${version}` });
}

if (require.main === module) {
  try {
    process.stdout.write(read());
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}

module.exports = { notesFor, read };
