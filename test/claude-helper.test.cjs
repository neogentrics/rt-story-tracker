'use strict';
// The helper Claude starts (claude/relay.ps1 on Windows, claude/relay.pl elsewhere): with the app open it passes each message on and
// writes back the answer; with the app closed it still starts, offers the tools and says the app can't be reached. Each system's CI
// runs its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { NOT_RUNNING, TOOLS } = require('../src/main/claude/bridge');
const { writeHelper } = require('../src/main/claude/helper');
const { ConnectorServer } = require('../src/main/claude/server');
const setup = require('../src/main/claude/setup');
const { ToolError } = require('../src/main/claude/text');

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-helper-'));

test('on Windows Claude is given PowerShell, not this app’s program, and an old entry is told apart', () => {
  const made = setup.serverEntry({ exe: 'C:\\App\\app.exe', bridge: 'C:\\App\\bridge.js', dir: 'C:\\data', platform: 'win32', env: { SystemRoot: 'C:\\Windows' } });
  assert.equal(made.command, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.deepEqual(made.args.slice(-4), ['-File', 'C:\\data\\claude-helper.ps1', '-Dir', 'C:\\data']);
  assert.ok(!JSON.stringify(made).includes('app.exe'));
  assert.equal(setup.isOldEntry(made), false);
  assert.equal(setup.isOldEntry(setup.serverEntry({ exe: '/a', bridge: '/a/bridge.js', dir: '/d', platform: 'linux' })), true);
});

test('elsewhere Claude is given Perl where there is one, and this app’s program only where there isn’t', () => {
  const given = { exe: '/opt/app', bridge: '/opt/bridge.js', dir: '/home/a/data', platform: 'linux' };
  const made = setup.serverEntry({ ...given, perl: '/usr/bin/perl' });
  assert.deepEqual(made, { command: '/usr/bin/perl', args: ['/home/a/data/claude-helper.pl', '/home/a/data'], env: {} });
  assert.equal(setup.isOldEntry(made), false);
  assert.equal(setup.serverEntry(given).command, '/opt/app');
  assert.equal(setup.findPerl({ platform: 'win32' }), '');
  assert.equal(setup.findPerl({ platform: 'linux', spawnSync: () => ({ status: 2 }) }), '');
  assert.equal(setup.findPerl({ platform: 'darwin', spawnSync: () => ({ status: 0 }) }), '/usr/bin/perl');
});

test('the helper answers with the app closed, and passes messages to it when open', async () => {
  const perl = setup.findPerl();
  if (process.platform !== 'win32') assert.ok(perl, 'Perl is on every Linux and Mac the app is tested on');
  const dir = folder();
  await writeHelper(dir);
  const { command, args } = setup.serverEntry({ exe: 'unused', bridge: 'unused', dir, perl });
  const talk = async (messages) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let said = '';
    let wrong = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { said += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { wrong += chunk; });
    child.stdin.end(messages.map((message) => `${typeof message === 'string' ? message : JSON.stringify(message)}\n`).join(''));
    const code = await new Promise((resolve) => child.on('close', resolve));
    assert.equal(code, 0, wrong);
    return said.split('\n').filter(Boolean).map((line) => JSON.parse(line.replace(/\r$/, '')));
  };
  const hello = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } };
  const note = { jsonrpc: '2.0', method: 'notifications/initialized' };
  const list = { jsonrpc: '2.0', id: 'two', method: 'tools/list' };
  const call = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search', arguments: { query: 'café “Æ” 雪' } } };

  const closed = await talk([hello, note, list, call, 'not json']);
  assert.deepEqual(closed.map((reply) => reply.id), [1, 'two', 3, null]);
  assert.equal(closed[0].result.serverInfo.name, 'rt-story-tracker');
  assert.equal(closed[1].result.tools.length, TOOLS.length);
  assert.deepEqual(closed[2].result, { content: [{ type: 'text', text: NOT_RUNNING }], isError: true });
  assert.equal(closed[3].error.code, -32700);

  // A whole chapter's worth of words, with everything JSON has to mark, is read through to the end.
  const long = { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'search', arguments: { query: 'a "quoted" \\ line\n'.repeat(20000), list: [1, -2.5e3, true, null, {}, []] } } };
  const [answered] = await talk([long]);
  assert.equal(answered.id, 9);
  assert.equal(answered.result.isError, true);

  const asked = [];
  const server = new ConnectorServer({
    dir,
    handle: async (name, input) => {
      asked.push([name, input]);
      if (name === 'get_project') throw new ToolError('Not for Claude.');
      return { found: input.query };
    },
  });
  await server.start();
  try {
    const open = await talk([hello, note, call, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_project', arguments: {} } }]);
    assert.deepEqual(open.map((reply) => reply.id), [1, 3, 4]);
    assert.deepEqual(JSON.parse(open[1].result.content[0].text), { found: 'café “Æ” 雪' });
    assert.equal(open[2].result.content[0].text, 'Not for Claude.');
    assert.deepEqual(asked.map(([name]) => name), ['search', 'get_project']);
  } finally {
    server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
