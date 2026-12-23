'use strict';
// The files the Windows helper (relay.ps1) needs, kept in the app's data folder: PowerShell can't read a script from inside the app's
// archive. They are written again whenever the connector starts or is added, so they're never older than the app.
const fs = require('node:fs');
const path = require('node:path');
const { NOT_RUNNING, PROTOCOLS, respond } = require('./bridge');

const SCRIPT = 'claude-helper.ps1';
const ANSWERS = 'claude-helper.json';

// What the helper says while the app is closed, each already written out as JSON so PowerShell only has to pass it on.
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
}

module.exports = { ANSWERS, SCRIPT, closedAnswers, writeHelper };
