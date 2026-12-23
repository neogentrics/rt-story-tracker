'use strict';
// Connect Claude without a window: what Claude is allowed to see and do, how a change is made and put back, the channel its helper
// uses, the helper itself, and adding it to Claude's apps. Claude's apps are never touched: their settings are copies made here.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const test = require('node:test');
const { Claude } = require('../src/main/claude');
const { ClaudeAccess } = require('../src/main/claude/access');
const bridge = require('../src/main/claude/bridge');
const { Changes } = require('../src/main/claude/changes');
const { ConnectorServer, endpointFor } = require('../src/main/claude/server');
const setup = require('../src/main/claude/setup');
const { ToolError, applyChange, documentFrom, documentText } = require('../src/main/claude/text');
const { SAY, createTools } = require('../src/main/claude/tools');
const { Backups } = require('../src/main/backups');
const { Security } = require('../src/main/security');
const { Library } = require('../src/main/storage/library');
const { TrustedComputer } = require('../src/main/storage/trusted');
const { Workspace } = require('../src/main/workspace');
const { documentFromText, toDocument } = require('../src/shared/text');
const { cleanSettings } = require('../src/shared/themes');

const tempDirs = [];
const workspaces = [];
const servers = [];

test.after(() => {
  servers.forEach((server) => server.stop());
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function temporary() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-claude-test-'));
  tempDirs.push(dir);
  return dir;
}

const bodyOf = (...paragraphs) => JSON.stringify(documentFromText(paragraphs.join('\n')));

function setting() {
  const dir = temporary();
  const space = new Workspace(new Library(path.join(dir, 'library')));
  workspaces.push(space);
  const { id, outline } = space.createProject('The Salt Road');
  const bookId = outline.children[0].id;
  const chapterId = outline.children[0].children[0].id;
  space.saveChapter({ id: chapterId, title: 'Arrival', body: bodyOf('The cart came down the road at noon.', 'Nobody looked up.') });

  const access = new ClaudeAccess(path.join(dir, 'claude.json'));
  access.setOn(true);
  const changes = new Changes(() => space);
  const told = [];
  const held = [];
  const call = createTools({
    space: () => space,
    access,
    changes,
    hold: async (itemId) => {
      held.push(itemId);
      return (event) => told.push({ ...event, released: true });
    },
    tell: (event) => told.push(event),
  });
  const project = () => space.open();
  const words = (itemId = chapterId) => documentText(toDocument(project().getItem(itemId).body));
  return { dir, space, id, bookId, chapterId, access, changes, call, told, held, project, words };
}

// A kind that keeps versions, with a field for print and one for the author alone.
function characters(at) {
  const { records } = at.space;
  const type = records.createType({
    title: 'Character',
    versioning: true,
    fields: [
      { name: 'Role', kind: 'choice', options: ['Main', 'Minor'], audience: 'print' },
      { name: 'Secret', kind: 'text', audience: 'author' },
    ],
  });
  const field = (name) => type.fields.find((one) => one.name === name);
  const made = records.create({ typeId: type.id, title: 'Mara Quell', values: { [field('Role').id]: 'Main', [field('Secret').id]: 'zebra' } });
  records.save({ id: made.id, notes: bodyOf('Only the writer knows the ferryman is her brother.'), printNotes: bodyOf('Mara sells salt.') });
  return { type, field, recordId: made.id };
}

// Words

test('a change replaces only the words that differ, so the rest keeps its marks', () => {
  const document = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The ' }, { type: 'text', text: 'old', marks: [{ type: 'bold' }] }, { type: 'text', text: ' cart came.' }] }] };
  const changed = applyChange(document, 'old cart came.', 'old cart went.');
  assert.deepEqual(changed.content[0].content.map((node) => [node.text, node.marks?.[0]?.type ?? '']), [['The ', ''], ['old', 'bold'], [' cart went.', '']]);
  assert.equal(documentText(document), 'The old cart came.', 'the document passed in is left alone');
});

test('the old words have to be there exactly once, and a change can’t run across a list', () => {
  const document = toDocument(bodyOf('salt and salt', 'more'));
  assert.throws(() => applyChange(document, 'salt', 'sand'), /more than once/);
  assert.throws(() => applyChange(document, 'pepper', 'sand'), /isn’t there/);
  assert.throws(() => applyChange(document, '', 'sand'), /old_text is empty/);
  assert.throws(() => applyChange(document, 'more', 'more'), /the same/);
  assert.equal(documentText(applyChange(document, 'more', 'one\n\ntwo')), 'salt and salt\n\none\n\ntwo');
  assert.equal(documentText(applyChange(document, 'salt and salt\n\nmore', 'sand')), 'sand');
  const listed = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'inside' }] }] }] },
    ],
  };
  assert.throws(() => applyChange(listed, 'before\n\ninside', 'x'), /across a list/);
  assert.equal(documentText(applyChange(toDocument(JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })), '', 'A start.')), 'A start.');
  assert.equal(documentText(documentFrom('a\nb\n\nc')), 'a\nb\n\nc');
});

// What's allowed

test('every call is refused until Claude is on, a project is open and its level lets it in', async () => {
  const at = setting();
  const { call, access, space, chapterId } = at;
  access.setOn(false);
  await assert.rejects(call('get_project', {}), { message: SAY.off });
  access.setOn(true);
  await assert.rejects(call('get_project', {}), { message: SAY.none });
  access.setLevel(space, 'read');
  assert.equal((await call('get_project', {})).project, 'The Salt Road');
  assert.match((await call('read_chapter', { chapter_id: chapterId })).text, /cart came down/);
  const change = { chapter_id: chapterId, old_text: 'at noon', new_text: 'at dusk' };
  await assert.rejects(call('suggest_chapter_edit', change), /may only read/);
  access.setLevel(space, 'suggest');
  await assert.rejects(call('edit_chapter', change), /can’t change this project itself/);
  await assert.rejects(call('add_chapter', { book_id: at.bookId, title: 'No' }), /can’t change this project itself/);
  await assert.rejects(call('delete_chapter', {}), /Unknown tool/);
  await assert.rejects(call('toString', {}), /Unknown tool/);
  space.closeProject();
  await assert.rejects(call('get_project', {}), { message: SAY.closed });
});

test('Read and write lasts until the app closes, and a level is never kept in the project', () => {
  const at = setting();
  at.access.setLevel(at.space, 'write');
  assert.equal(at.access.level(at.space), 'write');
  assert.equal(new ClaudeAccess(path.join(at.dir, 'claude.json')).level(at.space), 'suggest');
  at.space.closeProject();
  for (const name of fs.readdirSync(at.dir, { recursive: true })) {
    const file = path.join(at.dir, name);
    if (file.endsWith('.rtstory')) assert.equal(fs.readFileSync(file).includes('levels'), false);
  }
  at.space.openProject(at.id);
  at.access.setLevel(at.space, 'off');
  assert.equal(new ClaudeAccess(path.join(at.dir, 'claude.json')).level(at.space), 'off');
});

test('a project with a password is never shared, and loses the level it had', async () => {
  const at = setting();
  at.access.setLevel(at.space, 'write');
  const vault = { available: () => false };
  const security = new Security({ workspace: at.space, trusted: new TrustedComputer(path.join(at.dir, 'library'), vault), backups: new Backups(at.space, { values: cleanSettings({}) }) });
  security.makeRecovery();
  await security.setPassword({ password: 'a long enough password' });
  assert.equal(at.space.locked, true);
  await assert.rejects(at.call('get_project', {}), { message: SAY.password });
  assert.throws(() => at.access.setLevel(at.space, 'read'), /never shared/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(at.dir, 'claude.json'), 'utf8')).levels, {});
});

test('what is for the author alone is never shown or searched', async () => {
  const at = setting();
  const { recordId } = characters(at);
  at.access.setLevel(at.space, 'write');
  const record = await at.call('get_record', { record_id: recordId });
  assert.deepEqual(record.fields.map((field) => field.name), ['Role']);
  assert.equal(record.notes, 'Mara sells salt.');
  const everything = JSON.stringify([record, await at.call('list_records', {}), await at.call('get_project', {})]);
  for (const hidden of ['Secret', 'zebra', 'ferryman']) assert.equal(everything.includes(hidden), false, hidden);
  for (const query of ['zebra', 'ferryman']) assert.deepEqual((await at.call('search', { query })).records, [], query);
  await assert.rejects(at.call('suggest_record_edit', { record_id: recordId, field: 'Secret', value: 'x' }), /no field called/);
});

test('what is in the Trash can’t be read or changed', async () => {
  const at = setting();
  const { recordId } = characters(at);
  at.access.setLevel(at.space, 'write');
  at.space.trashItem(at.chapterId);
  at.space.trashItem(recordId);
  await assert.rejects(at.call('read_chapter', { chapter_id: at.chapterId }), /no chapter with that id/);
  await assert.rejects(at.call('get_record', { record_id: recordId }), /no record with that id/);
  assert.deepEqual((await at.call('search', { query: 'cart' })).chapters, []);
});

// Suggestions and changes

test('a suggestion changes nothing until the author accepts it, and can’t be accepted once it’s out of date', async () => {
  const at = setting();
  at.access.setLevel(at.space, 'suggest');
  const change = { chapter_id: at.chapterId, old_text: 'at noon', new_text: 'at dusk', reason: 'Evening reads better.' };
  const first = await at.call('suggest_chapter_edit', change);
  assert.equal(first.outcome, 'waiting');
  assert.equal((await at.call('suggest_chapter_edit', change)).suggestion, first.suggestion, 'the same one asked twice is kept once');
  assert.equal(at.changes.waiting(), 1);
  assert.match(at.words(), /at noon/);
  assert.deepEqual(at.held, [], 'nothing waits for the page, as nothing changes');

  await at.call('suggest_chapter_edit', { chapter_id: at.chapterId, old_text: 'Nobody looked up.', new_text: 'Nobody looked.' });
  at.changes.accept(first.suggestion);
  assert.match(at.words(), /at dusk/);
  assert.equal(at.changes.waiting(), 1);
  assert.equal(at.project().listVersions(at.chapterId)[0].reason, 'claude');
  const listed = at.changes.list();
  assert.equal(listed.changes[0].via, 'accepted');
  assert.deepEqual([listed.suggestions[0].stale, listed.suggestions[0].title], ['', 'Arrival']);

  at.space.saveChapter({ id: at.chapterId, title: 'Arrival', body: bodyOf('Something else entirely.') });
  const [waiting] = at.changes.list().suggestions;
  assert.match(waiting.stale, /isn’t there/);
  assert.throws(() => at.changes.accept(waiting.id), /isn’t there/);
  at.changes.reject(waiting.id);
  assert.equal(at.changes.waiting(), 0);
});

test('a change Claude makes waits for the page, keeps the chapter as it was, and can be put back', async () => {
  const at = setting();
  at.access.setLevel(at.space, 'write');
  await at.call('edit_chapter', { chapter_id: at.chapterId, old_text: 'at noon', new_text: 'at dusk' });
  assert.deepEqual(at.held, [at.chapterId]);
  assert.equal(at.told.at(-1).released, true);
  assert.equal(at.told.at(-1).itemId, at.chapterId);
  assert.match(at.words(), /at dusk/);

  const [change] = at.changes.list().changes;
  at.space.saveChapter({ id: at.chapterId, title: 'Arrival', body: bodyOf('The cart came down the road at dusk.', 'Everybody looked up.') });
  assert.deepEqual(at.changes.putBack(change.id), { confirm: 'changed', title: 'Arrival' });
  assert.match(at.words(), /Everybody/);
  at.changes.putBack(change.id, { anyway: true });
  assert.match(at.words(), /at noon.*\n\nNobody/);
  const kept = at.project().listVersions(at.chapterId).map((version) => documentText(toDocument(at.project().getVersion(version.id).body)));
  assert.ok(kept.some((text) => text.includes('Everybody')), 'what was replaced is kept');
  assert.throws(() => at.changes.putBack(change.id), /already been put back/);
});

test('a record Claude changes can be put back, and one under canon lock only gets a suggestion', async () => {
  const at = setting();
  const { recordId, field } = characters(at);
  at.access.setLevel(at.space, 'write');
  const role = () => at.space.records.get(recordId).record.values[field('Role').id];
  await assert.rejects(at.call('edit_record', { record_id: recordId, field: 'Role', value: 'Villain' }), /Role is one of: Main, Minor/);
  await at.call('edit_record', { record_id: recordId, field: 'role', value: 'minor' });
  assert.equal(role(), 'Minor');
  const [change] = at.changes.list().changes;
  assert.deepEqual([change.label, change.before, change.after], ['Role', 'Main', 'Minor']);
  at.changes.putBack(change.id);
  assert.equal(role(), 'Main');

  at.space.records.save({ id: recordId, locked: true });
  const answer = await at.call('edit_record', { record_id: recordId, field: 'name', value: 'Mara Quill' });
  assert.equal(answer.outcome, 'waiting');
  assert.equal(at.space.records.get(recordId).record.title, 'Mara Quell');
  assert.deepEqual(at.changes.accept(answer.suggestion), { confirm: 'locked', title: 'Mara Quell' });
  at.changes.accept(answer.suggestion, { confirmLocked: true });
  assert.equal(at.space.records.get(recordId).record.title, 'Mara Quill');
  assert.equal(at.space.records.get(recordId).record.locked, true, 'it stays locked');
});

test('Claude may add a chapter or a record, and putting that back moves it to the Trash', async () => {
  const at = setting();
  const { type } = characters(at);
  at.access.setLevel(at.space, 'write');
  const chapter = await at.call('add_chapter', { book_id: at.bookId, title: 'The Ferry', text: 'Water.\n\nMore water.' });
  const record = await at.call('add_record', { kind_id: type.id, name: 'Tobin', fields: { Role: 'Minor' }, notes: 'A ferryman.' });
  assert.equal(at.words(chapter.id), 'Water.\n\nMore water.');
  assert.equal((await at.call('get_record', { record_id: record.id })).notes, 'A ferryman.');
  assert.equal(documentText(toDocument(at.space.records.get(record.id).notes)), '', 'its notes are the ones for print');
  await assert.rejects(at.call('add_record', { kind_id: type.id, name: 'No', fields: { Secret: 'x' } }), /no field called/);
  for (const change of at.changes.list().changes) {
    assert.equal(at.changes.putBack(change.id).removed, true);
  }
  assert.equal(at.project().isHidden(chapter.id), true);
  assert.equal(at.project().isHidden(record.id), true);
});

test('a fault in the app is never described to Claude', async () => {
  const at = setting();
  at.access.setLevel(at.space, 'read');
  at.project().outline = () => { throw new TypeError('a path or something private'); };
  await assert.rejects(at.call('get_project', {}), { message: 'RT Story Tracker couldn’t do that.' });
});

// The channel and the helper

const ask = (dir, method, params = {}) => bridge.askApp(dir, method, params);

test('the channel answers only with this start’s key, and is gone once stopped', async () => {
  const dir = temporary();
  const server = new ConnectorServer({ dir, handle: async (method) => {
    if (method === 'boom') throw new TypeError('private');
    if (method === 'no') throw new ToolError('Not allowed.');
    return { method };
  } });
  servers.push(server);
  await server.start();
  assert.deepEqual(await ask(dir, 'hello'), { method: 'hello' });
  await assert.rejects(ask(dir, 'no'), { message: 'Not allowed.' });
  await assert.rejects(ask(dir, 'boom'), { message: 'RT Story Tracker couldn’t do that.' });
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'connector.json'), 'utf8'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'connector.json')).mode & 0o777, 0o600);
  const wrong = await new Promise((resolve) => {
    let got = '';
    const socket = net.connect(info.endpoint, () => socket.write(`${JSON.stringify({ token: 'f'.repeat(64), id: 1, method: 'hello' })}\n`));
    socket.on('data', (chunk) => { got += chunk; });
    socket.on('error', () => {});
    socket.on('close', () => resolve(got));
  });
  assert.equal(wrong, '');
  server.stop();
  assert.equal(fs.existsSync(path.join(dir, 'connector.json')), false);
  await assert.rejects(ask(dir, 'hello'), { message: bridge.NOT_RUNNING });
  await server.start();
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(dir, 'connector.json'), 'utf8')).token, info.token);
  server.stop();
});

test('a socket path that would be too long goes in a folder of its own, and Windows uses a named pipe', () => {
  const long = path.join(os.tmpdir(), 'a'.repeat(120));
  assert.equal(endpointFor(long, { platform: 'linux', temporary: () => '/tmp/x' }), path.join('/tmp/x', 'connector.sock'));
  assert.match(endpointFor('C:\\Users\\someone\\AppData', { platform: 'win32' }), /^\\\\\.\\pipe\\rt-story-tracker-[0-9a-f]{16}$/);
});

test('the helper speaks MCP over its input and output, and reaches the running app', async () => {
  const at = setting();
  at.access.setLevel(at.space, 'read');
  const server = new ConnectorServer({ dir: at.dir, handle: at.call });
  servers.push(server);
  await server.start();
  const child = spawn(process.execPath, [require.resolve('../src/main/claude/bridge'), '--dir', at.dir], { stdio: ['pipe', 'pipe', 'inherit'] });
  const answers = new Map();
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const reply = JSON.parse(line);
    answers.set(reply.id, reply);
  });
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  send({ method: 'notifications/initialized' });
  send({ id: 2, method: 'tools/list' });
  send({ id: 3, method: 'tools/call', params: { name: 'get_project' } });
  send({ id: 4, method: 'tools/call', params: { name: 'delete_everything' } });
  send({ id: 5, method: 'resources/list' });
  child.stdin.end();
  const code = await new Promise((resolve) => child.on('close', resolve));
  server.stop();
  assert.equal(code, 0);
  assert.equal(answers.get(1).result.protocolVersion, '2025-06-18');
  assert.equal(answers.get(1).result.serverInfo.version, require('../package.json').version);
  assert.deepEqual(answers.get(2).result.tools.map((tool) => tool.name), bridge.TOOLS.map((tool) => tool.name));
  assert.equal(answers.get(2).result.tools.some((tool) => /delete|remove|move|rename/.test(tool.name)), false);
  assert.match(answers.get(3).result.content[0].text, /The Salt Road/);
  assert.equal(answers.get(4).result.isError, true);
  assert.equal(answers.get(5).error.code, -32601);
  assert.equal(answers.size, 5, 'a notification gets no answer');
});

test('every tool the helper offers is one the app answers', async () => {
  const at = setting();
  at.access.setLevel(at.space, 'write');
  for (const tool of bridge.TOOLS) {
    await at.call(tool.name, {}).catch((error) => assert.notEqual(error.message, 'Unknown tool.', tool.name));
  }
});

// The window's side

test('a change waits for the window, gives up in time, and says why', async () => {
  const at = setting();
  const sent = [];
  const claude = new Claude({ dir: at.dir, workspace: () => at.space, send: (channel, data) => { sent.push([channel, data]); return true; }, holdMs: 40 });
  await assert.rejects(claude.hold(at.chapterId), /didn’t answer in time/);
  assert.equal(sent.at(-1)[0], 'claude:changed');
  assert.equal(sent.at(-1)[1].release, 1, 'the window is told to let go all the same');

  claude.holdMs = 5000;
  const refused = claude.hold(at.chapterId);
  claude.held({ token: 2, ok: false, why: 'typing' });
  await assert.rejects(refused, /is typing there/);

  const given = claude.hold(at.chapterId);
  claude.held({ token: 3, ok: true });
  const release = await given;
  release({ itemId: at.chapterId });
  assert.deepEqual([sent.at(-1)[1].release, sent.at(-1)[1].itemId], [3, at.chapterId]);

  const dropped = claude.hold(at.chapterId);
  at.space.closeProject();
  await assert.rejects(dropped, /project was closed/);
});

// Claude's apps

const entry = setup.serverEntry({ exe: '/opt/App/app', bridge: '/opt/App/bridge.js', dir: '/home/x/data', platform: 'linux' });

test('adding to Claude Desktop keeps everything else in its settings, and a copy of the file as it was', () => {
  const dir = temporary();
  const file = path.join(dir, 'claude_desktop_config.json');
  const before = `${JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' } } })}\n`;
  fs.writeFileSync(file, before);
  setup.addToDesktop([file], entry);
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(after.theme, 'dark');
  assert.deepEqual(after.mcpServers.other, { command: 'x' });
  assert.deepEqual(after.mcpServers['rt-story-tracker'], { command: '/opt/App/app', args: ['/opt/App/bridge.js', '--dir', '/home/x/data'], env: { ELECTRON_RUN_AS_NODE: '1' } });
  assert.equal(fs.readFileSync(`${file}${setup.BACKUP}`, 'utf8'), before);
  assert.equal(setup.inDesktop([file]), true);
  setup.addToDesktop([file], entry);
  assert.equal(fs.readFileSync(`${file}${setup.BACKUP}`, 'utf8'), before, 'adding the same again changes nothing');
  setup.removeFromDesktop([file]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), JSON.parse(before));
  assert.equal(setup.inDesktop([file]), false);
});

test('a settings file that can’t be read is left alone, and so are the others', () => {
  const dir = temporary();
  const good = path.join(dir, 'good.json');
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(good, '{}');
  fs.writeFileSync(bad, '{ not json');
  assert.throws(() => setup.addToDesktop([good, bad], entry), /left alone/);
  assert.deepEqual([fs.readFileSync(good, 'utf8'), fs.readFileSync(bad, 'utf8')], ['{}', '{ not json']);
  assert.throws(() => setup.addToDesktop([], entry), /doesn’t seem to be installed/);
  const fresh = path.join(dir, 'new.json');
  setup.addToDesktop([fresh], entry);
  assert.equal(setup.inDesktop([fresh]), true);
  assert.equal(fs.existsSync(`${fresh}${setup.BACKUP}`), false);
});

test('only a copy that stays put can be connected', () => {
  const base = { packaged: true, execPath: '/Applications/App.app/x', platform: 'darwin' };
  assert.equal(setup.installable(base).ok, true);
  assert.match(setup.installable({ ...base, packaged: false }).why, /from its source/);
  assert.match(setup.installable({ ...base, platform: 'win32', portable: true }).why, /portable/);
  assert.match(setup.installable({ ...base, platform: 'linux', appImage: true }).why, /AppImage/);
  assert.match(setup.installable({ ...base, execPath: '/Volumes/App/App.app/x' }).why, /Applications folder/);
});

test('Claude Desktop and Claude Code are looked for where they’re installed', () => {
  const found = (platform, env, there) => setup.desktopFiles({ platform, env, home: '/home/x', exists: (folder) => there.some((part) => folder.includes(part)) });
  assert.equal(found('linux', {}, ['.config']).length, 1);
  assert.equal(found('darwin', {}, ['Application Support']).length, 1);
  assert.equal(found('win32', { APPDATA: 'C:\\r', LOCALAPPDATA: 'C:\\l' }, ['C:']).length, 2);
  assert.equal(found('linux', {}, []).length, 0);
  assert.equal(setup.findClaudeCode({ platform: 'linux', env: { PATH: '/a:/b' }, home: '/home/x', exists: (file) => file === '/b/claude' }), '/b/claude');
  assert.equal(setup.findClaudeCode({ platform: 'linux', env: {}, home: '/home/x', exists: () => false }), null);
});

test('adding to Claude Code goes through its own command, and says what it said if it fails', async () => {
  const runs = [];
  const fake = (code, said = '') => (bin, args, options) => {
    runs.push({ bin, args, options });
    const child = new EventEmitter();
    child.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
    setImmediate(() => {
      if (said) child.stderr.emit('data', said);
      child.emit('close', code);
    });
    return child;
  };
  await setup.addToCode({ spawn: fake(0), bin: '/bin/claude', entry });
  assert.deepEqual(runs.map((run) => run.args.slice(0, 2)), [['mcp', 'remove'], ['mcp', 'add']]);
  assert.deepEqual(runs[1].args, ['mcp', 'add', '--scope', 'user', 'rt-story-tracker', '-e', 'ELECTRON_RUN_AS_NODE=1', '--', '/opt/App/app', '/opt/App/bridge.js', '--dir', '/home/x/data']);
  assert.equal('CLAUDECODE' in runs[1].options.env, false);
  await assert.rejects(setup.addToCode({ spawn: fake(1, 'it broke'), bin: '/bin/claude', entry }), /it broke/);
  await setup.removeFromCode({ spawn: fake(1, 'No MCP server found with name: rt-story-tracker'), bin: '/bin/claude' });
  await assert.rejects(setup.removeFromCode({ spawn: fake(0), bin: null }), /wasn’t found/);
});

test('Claude reads story dates and series in words, and a date it sets goes through the same reader', async () => {
  const at = setting();
  at.access.setLevel(at.space, 'write');
  at.space.records.saveCalendar({ preset: 'own', eras: [{ id: 'bf', name: 'Before', short: 'BF', down: true }, { id: 'af', name: 'After', short: 'AF' }] });
  const type = at.space.records.createType({ title: 'Event', fields: [{ name: 'When', kind: 'storydate' }, { name: 'In', kind: 'series' }] });
  const book = at.project().getItem(at.bookId).title;
  const made = await at.call('add_record', { kind_id: type.id, name: 'The fair', fields: { When: '212 AF', In: [book] } });
  const record = await at.call('get_record', { record_id: made.id });
  assert.deepEqual(record.fields.map((field) => field.value), ['212 AF', [book]]);
  assert.equal(record.fields[0].written_like, '212 AF');
  await at.call('edit_record', { record_id: made.id, field: 'When', value: '40 BF' });
  assert.equal((await at.call('get_record', { record_id: made.id })).fields[0].value, '40 BF');
  assert.match((await at.call('search', { query: '40 BF' })).records[0].found_in[0].where, /When/);
  await assert.rejects(at.call('edit_record', { record_id: made.id, field: 'When', value: '40' }), /say which era/);
  await assert.rejects(at.call('edit_record', { record_id: made.id, field: 'When', value: 'one spring' }), /takes one date/);
  await assert.rejects(at.call('edit_record', { record_id: made.id, field: 'In', value: ['Nowhere'] }), /series and books/);
});
