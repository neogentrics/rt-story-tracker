'use strict';
// The files the helpers (relay.ps1 on Windows, relay.pl elsewhere) need, kept in the app's data folder: neither PowerShell nor Perl
// can read a script from inside the app's archive. They are written again whenever the connector starts or is added, so they're never older than the app.
const fs = require('node:fs');
const path = require('node:path');
const { NOT_RUNNING, PROTOCOLS, respond } = require('./bridge');

const SCRIPT = 'claude-helper.ps1';
const ANSWERS = 'claude-helper.json';
const PERL_SCRIPT = 'claude-helper.pl';
// The same answers a line each, for Perl, which may have nothing to read JSON with.
const PERL_ANSWERS = 'claude-helper.txt';

// What the helper says while the app is closed, each already written out as JSON so it only has to be passed on.
async function closedAnswers() {
  const result = async (method, params) => JSON.stringify((await respond({ id: 0, method, params }, null)).result);
  return {
    initialize: await result('initialize', { protocolVersion: PROTOCOLS[1] }),
    tools: await result('tools/list', {}),
    closed: JSON.stringify({ content: [{ type: 'text', text: NOT_RUNNING }], isError: true }),
  };
}

async function writeHelper(dir) {
  const answers = await closedAnswers();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ANSWERS), JSON.stringify(answers));
  fs.writeFileSync(path.join(dir, SCRIPT), fs.readFileSync(path.join(__dirname, 'relay.ps1')));
  fs.writeFileSync(path.join(dir, PERL_ANSWERS), `${answers.initialize}\n${answers.tools}\n${answers.closed}\n`);
  fs.writeFileSync(path.join(dir, PERL_SCRIPT), fs.readFileSync(path.join(__dirname, 'relay.pl')));
}

module.exports = { ANSWERS, PERL_ANSWERS, PERL_SCRIPT, SCRIPT, closedAnswers, writeHelper };
