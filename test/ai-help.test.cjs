'use strict';
// AI writing help's main part: off until turned on, and a project with a password sends nothing off this computer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { AiHelp } = require('../src/main/ai-help');
const { createKeyStore } = require('../src/main/ai-keys');

const safeStorage = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (text) => Buffer.from(Buffer.from(text).toString('base64').split('').reverse().join('')),
  decryptString: (data) => Buffer.from(data.toString().split('').reverse().join(''), 'base64').toString(),
};
const KEY = `sk-ant-${'t'.repeat(30)}`;

function make(t, { locked = false, localModels } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-aih-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sent = [];
  const fetch = async (url, options) => {
    sent.push({ url, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({ type: 'message', model: 'm', stop_reason: 'end_turn', content: [{ type: 'text', text: 'The road.' }] }), { headers: { 'content-type': 'application/json' } });
  };
  const space = { locked };
  return { help: new AiHelp({ root, safeStorage, fetch, workspace: () => space, localModels }), sent, root, fetch, space };
}

test('nothing is sent until it is turned on and has a key', async (t) => {
  const { help, sent } = make(t);
  assert.equal(help.enabled, false);
  await assert.rejects(help.run({ id: 'a', task: 'proofread', text: 'Teh road.' }, () => {}), /off/);
  await assert.rejects(help.models(), /Turn on/);
  help.configure({ enabled: true });
  await assert.rejects(help.run({ id: 'a', task: 'proofread', text: 'Teh road.' }, () => {}), /API key/);
  assert.equal(sent.length, 0);
});

test('the answer comes back, the settings are kept, and the key is in no settings file', async (t) => {
  const { help, sent, root, fetch, space } = make(t);
  help.configure({ enabled: true });
  help.setKey('anthropic', ` ${KEY} `);
  const answer = await help.run({ id: 'a', task: 'proofread', text: 'Teh road.' }, () => {});
  assert.equal(answer.text, 'The road.');
  assert.equal(answer.label, 'Claude (Anthropic)');
  assert.equal(sent.length, 1);
  assert.match(sent[0].body.messages[0].content, /<text>\nTeh road\.\n<\/text>/);
  assert.equal(fs.readFileSync(path.join(root, 'ai-help.json'), 'utf8').includes(KEY), false);
  assert.equal(fs.readFileSync(path.join(root, 'ai-help-keys')).includes(KEY), false);
  assert.equal(JSON.stringify(help.status()).includes(KEY), false);
  const again = new AiHelp({ root, safeStorage, fetch, workspace: () => space });
  assert.equal(again.enabled, true);
  assert.deepEqual(again.status().saved, { anthropic: true });
});

test('models on this computer are not offered for now, and a saved choice of one turns the help off', async (t) => {
  const { help, sent, root, fetch, space } = make(t);
  assert.equal(help.status().providers.some((one) => one.id === 'local'), false);
  help.configure({ enabled: true, provider: 'local', models: { local: 'm' } });
  assert.equal(help.enabled, false);
  fs.writeFileSync(path.join(root, 'ai-help.json'), JSON.stringify({ enabled: true, provider: 'local', models: { local: 'm' } }));
  const again = new AiHelp({ root, safeStorage, fetch, workspace: () => space });
  assert.equal(again.enabled, false);
  await assert.rejects(again.run({ id: 'a', task: 'proofread', text: 'Teh road.' }, () => {}), /off/);
  assert.equal(sent.length, 0);
});

test('a project with a password sends nothing anywhere', async (t) => {
  const { help, sent } = make(t, { locked: true });
  help.configure({ enabled: true });
  help.setKey('anthropic', KEY);
  await assert.rejects(help.run({ id: 'a', task: 'proofread', text: 'Teh road.' }, () => {}), /password/);
  assert.doesNotMatch(help.describe('proofread').problem, /model/);
  assert.equal(sent.length, 0);
});

test('with models on this computer switched back on, a password project can use only those', async (t) => {
  const { help, sent } = make(t, { locked: true, localModels: true });
  help.configure({ enabled: true });
  help.setKey('anthropic', KEY);
  await assert.rejects(help.run({ id: 'a', task: 'proofread', text: 'Teh road.' }, () => {}), /password/);
  help.configure({ provider: 'local', localUrl: 'http://192.168.1.5:11434/v1', models: { local: 'm' } });
  assert.match(help.describe('proofread').problem, /password/, 'another computer on the network is not this one');
  help.configure({ localUrl: 'http://localhost:11434/v1' });
  assert.equal(help.describe('proofread').problem, '');
  help.configure({ byTask: { local: { translate: 'glm-4.6:cloud' } } });
  assert.match(help.describe('translate').problem, /password/, 'Ollama sends a cloud model’s words on to its own servers');
  assert.equal(help.describe('translate').here, false);
  await assert.rejects(help.run({ id: 'c', task: 'translate', text: 'Teh road.', language: 'French' }, () => {}), /password/);
  assert.equal(help.describe('proofread').problem, '');
  assert.equal(sent.length, 0);
});

test('keys are saved encrypted, listed without their value, and never saved as plain text', (t) => {
  const { root } = make(t);
  const file = path.join(root, 'keys');
  const store = createKeyStore({ safeStorage, file, platform: 'linux' });
  assert.match(store.set('anthropic', 'nope').error, /sk-ant-/);
  assert.deepEqual(store.set('anthropic', KEY), { kept: true });
  assert.equal(fs.readFileSync(file).includes(KEY), false);
  const again = createKeyStore({ safeStorage, file, platform: 'linux' });
  assert.deepEqual(again.saved(), { anthropic: true });
  assert.equal(again.get('anthropic'), KEY);
  again.remove('anthropic');
  assert.equal(fs.existsSync(file), false);

  const weak = createKeyStore({ safeStorage: { ...safeStorage, getSelectedStorageBackend: () => 'basic_text' }, file, platform: 'linux' });
  assert.deepEqual(weak.set('openai', 'o'.repeat(40)), { kept: false });
  assert.equal(fs.existsSync(file), false);
  assert.equal(weak.has('openai'), true);
});
