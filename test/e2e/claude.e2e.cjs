// Connect Claude in the real app (docs/design/connect-claude.md). The helper is started exactly as Claude Desktop would start it, from
// the settings the app writes, and talked to as Claude would. Claude's own apps are never touched: their settings file is a copy in a
// temporary folder, Claude Code is a stand-in that writes down what it was told, and the home folder is a temporary one.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const tool = require('./tool.cjs');
const until = require('./until.cjs');
// A kind's list in the records view.
const openKind = (window, name) => window.locator('#type-list .row-main', { hasText: name }).click();

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-claude-'));
const home = path.join(work, 'home');
const profile = path.join(work, 'profile');
const desktopFile = path.join(work, 'claude_desktop_config.json');
const codeLog = path.join(work, 'claude-code.log');
const codeBin = path.join(work, process.platform === 'win32' ? 'claude.cmd' : 'claude');
fs.mkdirSync(home, { recursive: true });
const BEFORE = `${JSON.stringify({ mcpServers: { other: { command: 'other' } } }, null, 2)}\n`;
fs.writeFileSync(desktopFile, BEFORE);
if (process.platform === 'win32') fs.writeFileSync(codeBin, `@echo off\r\necho %* >> "${codeLog}"\r\n`);
else fs.writeFileSync(codeBin, `#!/bin/sh\necho "$@" >> "${codeLog}"\n`, { mode: 0o755 });

const env = {
  ...process.env,
  // An empty home folder on Linux. Not on a Mac, which keeps its keychain there: with none, setting a password never ends. The
  // settings file and the stand-in are named outright either way.
  ...(process.platform === 'linux' ? { HOME: home } : {}),
  RTST_USER_DATA: profile,
  NMR_LINK_DIR: path.join(work, 'shared'),
  RTST_CLAUDE_FROM_SOURCE: '1',
  RTST_CLAUDE_DESKTOP_CONFIG: desktopFile,
  RTST_CLAUDE_BIN: codeBin,
  RTST_EXPORT_DIR: path.join(work, 'exports'),
};
const SIZE = /^(\d+)x(\d+)$/.exec(process.env.RTST_WINDOW_SIZE ?? '');
const USUAL = SIZE ? { width: Number(SIZE[1]), height: Number(SIZE[2]) } : { width: 1200, height: 800 };
const breathe = (milliseconds = 400) => new Promise((done) => { setTimeout(done, milliseconds); });
const CURSOR_END = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';
// What the stand-in for Claude Code was told. On Windows each word arrives in quotes.
const told = () => fs.readFileSync(codeLog, 'utf8').replace(/"/g, '');

// Never left waiting: a check in the window has no time limit of its own, and a CI run would wait an hour for it.
let doing = 'starting';
setTimeout(() => {
  console.error(`Connect Claude: no end after five minutes, while ${doing}`);
  process.exit(1);
}, 300000).unref();

async function close(app) {
  const stuck = setTimeout(() => app.process().kill('SIGKILL'), 20000);
  await app.close().catch(() => {});
  clearTimeout(stuck);
}

// The helper, started from an entry in Claude's settings, and asked things as Claude asks them.
function startHelper(entry) {
  const child = spawn(entry.command, entry.args, { env: { ...env, ...entry.env }, stdio: ['pipe', 'pipe', 'inherit'] });
  const owed = new Map();
  let next = 0;
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const reply = JSON.parse(line);
    owed.get(reply.id)?.(reply);
    owed.delete(reply.id);
  });
  const request = (method, params) => new Promise((resolve, reject) => {
    next += 1;
    const timer = setTimeout(() => reject(new Error(`no answer to ${method} ${params?.name ?? ''}`)), 60000);
    owed.set(next, (reply) => {
      clearTimeout(timer);
      resolve(reply);
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: next, method, params })}\n`);
  });
  const answer = async (name, args = {}) => (await request('tools/call', { name, arguments: args })).result;
  return {
    child,
    request,
    // What a tool gave, which has to have worked.
    use: async (name, args) => {
      const result = await answer(name, args);
      assert.ok(!result.isError, `${name}: ${result.content[0].text}`);
      return JSON.parse(result.content[0].text);
    },
    // What a tool said when it wouldn't.
    refused: async (name, args) => {
      const result = await answer(name, args);
      assert.equal(result.isError, true, `${name} should have refused`);
      return result.content[0].text;
    },
  };
}

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  const asked = [];
  window.on('dialog', (dialog) => {
    asked.push(dialog.message());
    dialog.accept();
  });
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize(USUAL);
  const menu = (command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
  let helper = null;

  const pageText = () => window.evaluate(() => document.querySelector('.page-column .ProseMirror').innerText);
  const pageSays = (words) => until(window, (wanted) => document.querySelector('.page-column .ProseMirror').innerText.includes(wanted), words);
  const buttonSays = (label) => until(window, (wanted) => document.querySelector('.claude-button').getAttribute('aria-label') === wanted, label);
  const saved = (id) => window.evaluate(async (chapterId) => (await window.storyTracker.loadChapter(chapterId)).body, id);
  const openClaude = async () => {
    await tool(window, '.claude-button');
    await window.waitForSelector('#claude-dialog[open] #claude-suggestions');
  };
  const closeClaude = async () => {
    await window.click('#claude-close');
    await window.waitForSelector('#claude-dialog', { state: 'detached' });
  };
  const fits = () => window.evaluate(() => {
    const dialog = document.querySelector('#claude-dialog');
    const box = dialog.getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1 && dialog.scrollWidth <= dialog.clientWidth + 1;
  });

  try {
    await window.fill('#new-title', 'The Salt Road');
    await window.click('#start-project');
    await window.waitForSelector('.page-column .ProseMirror');
    const chapterId = await window.getAttribute('#chapter-list .row', 'data-id');
    await window.click('.page-column .ProseMirror');
    await window.keyboard.type('The cart came down the road at noon.');
    await until(window, () => document.querySelector('.save-state').dataset.state === 'saved');

    // Off to begin with: no button, and nothing for a helper to reach.
    assert.equal(await window.isVisible('.claude-button'), false, 'no button until Claude is connected');
    assert.equal(fs.existsSync(path.join(profile, 'connector.json')), false);

    doing = 'adding Claude in Preferences';
    // Preferences, AI and Claude.
    await menu('claude');
    await window.waitForSelector('#claude-dialog[open]');
    assert.match(await window.textContent('#claude-dialog'), /Connect Claude is off/);
    await window.click('#claude-preferences');
    await window.waitForSelector('#preferences[open] #pref-claude-on');
    assert.equal(await window.isChecked('#pref-claude-on'), false);
    assert.match(await window.textContent('#prefs-pane-ai'), /goes to Anthropic/);
    await window.check('#pref-claude-on');
    await until(window, () => document.querySelector('#pref-claude-on').checked && !document.querySelector('#pref-claude-desktop').disabled);
    const started = Date.now();
    while (!fs.existsSync(path.join(profile, 'connector.json')) && Date.now() - started < 10000) await breathe(100);
    assert.ok(fs.existsSync(path.join(profile, 'connector.json')), 'the channel is there once Claude is on');

    await window.click('#pref-claude-desktop');
    await window.waitForSelector('.claude-app[data-app="desktop"][data-added="true"]');
    const settings = JSON.parse(fs.readFileSync(desktopFile, 'utf8'));
    assert.deepEqual(settings.mcpServers.other, { command: 'other' });
    assert.equal(fs.readFileSync(`${desktopFile}.before-rt-story-tracker`, 'utf8'), BEFORE);
    const entry = settings.mcpServers['rt-story-tracker'];
    // On Windows Claude gets a PowerShell helper, so none of this app's program is left running once it's closed.
    if (process.platform === 'win32') assert.match(entry.command, /powershell\.exe$/i);
    else {
      // Perl runs the helper, so nothing of the app is running while the app is closed.
      assert.equal(entry.command, '/usr/bin/perl');
      assert.match(entry.args[0], /claude-helper\.pl$/);
      assert.deepEqual(entry.env, {});
    }

    await window.click('#pref-claude-code');
    await window.waitForSelector('.claude-app[data-app="code"][data-added="true"]', { timeout: 30000 });
    assert.match(told(), process.platform === 'win32' ? /mcp add --scope user rt-story-tracker -- .*powershell\.exe -NoProfile/i : /mcp add --scope user rt-story-tracker -- \/usr\/bin\/perl .*claude-helper\.pl/);
    assert.equal(await window.inputValue('#pref-claude-level'), 'off');
    await window.click('#pref-close');
    await window.waitForSelector('#preferences', { state: 'detached' });
    await window.waitForSelector('.claude-button', { state: 'attached' });
    await until(window, () => !document.querySelector('.claude-button').hidden);

    helper = startHelper(entry);
    const hello = await helper.request('initialize', { protocolVersion: '2025-06-18' });
    assert.equal(hello.result.serverInfo.name, 'rt-story-tracker');
    assert.match(await helper.refused('get_project'), /hasn’t let Claude into/);

    doing = 'reading and suggesting';
    // Read only, chosen in the project's own window.
    await openClaude();
    await window.selectOption('#claude-level', 'read');
    await until(window, async () => (await window.storyTracker.claudeState()).level === 'read');
    assert.ok(await fits(), 'the window fits');
    await closeClaude();
    const project = await helper.use('get_project');
    assert.equal(project.project, 'The Salt Road');
    assert.equal((await helper.use('read_chapter', { chapter_id: chapterId })).text, 'The cart came down the road at noon.');
    assert.match(await helper.refused('suggest_chapter_edit', { chapter_id: chapterId, old_text: 'noon', new_text: 'dusk' }), /may only read/);

    // Suggest: it waits in the list, the button counts it, and nothing changes until it's accepted.
    await window.evaluate(() => window.storyTracker.setClaudeLevel('suggest'));
    await helper.use('suggest_chapter_edit', { chapter_id: chapterId, old_text: 'at noon', new_text: 'at dusk', reason: 'Evening reads better.' });
    await buttonSays('Claude: 1 suggestion waiting');
    assert.match(await window.textContent('#room-message'), /Claude suggested a change/);
    assert.match(await pageText(), /at noon/);
    await window.click('#message-action');
    await window.waitForSelector('#claude-suggestions .claude-card');
    const card = await window.textContent('#claude-suggestions .claude-card');
    assert.match(card, /Evening reads better\./);
    assert.equal(await window.textContent('#claude-suggestions ins'), 'dusk');
    assert.equal(await window.textContent('#claude-suggestions del'), 'noon');
    await window.click('#claude-suggestions [data-does="accept"]');
    await window.waitForSelector('#claude-changes .claude-card');
    await pageSays('at dusk');
    assert.match(await window.textContent('#claude-changes .claude-card'), /A suggestion you accepted/);
    await buttonSays('Claude');
    await window.click('#claude-changes [data-does="put-back"]');
    await pageSays('at noon');
    assert.match(await window.textContent('#claude-changes .claude-card'), /Put back/);
    await closeClaude();

    // A second suggestion, rejected.
    await helper.use('suggest_chapter_edit', { chapter_id: chapterId, old_text: 'cart', new_text: 'wagon' });
    await openClaude();
    await window.click('#claude-suggestions [data-does="reject"]');
    await until(window, () => !document.querySelector('#claude-suggestions .claude-card'));
    assert.match(await pageText(), /cart/);

    doing = 'changing the project';
    // Read and write. A change waits for the typing to pause, and nothing typed meanwhile is lost.
    await window.selectOption('#claude-level', 'write');
    await until(window, async () => (await window.storyTracker.claudeState()).level === 'write');
    await closeClaude();
    await window.click('.page-column .ProseMirror');
    await window.keyboard.press(CURSOR_END);
    await window.keyboard.type(' Nobody');
    let done = null;
    const asking = Date.now();
    const editing = helper.use('edit_chapter', { chapter_id: chapterId, old_text: 'cart came', new_text: 'wagon came' }).then((result) => {
      done = Date.now();
      return result;
    });
    for (const letter of ' looked up.') {
      await window.keyboard.type(letter);
      await breathe(250);
    }
    const typedFor = Date.now() - asking;
    assert.equal(done, null, 'nothing changes while the writer is typing');
    assert.equal((await editing).outcome, 'changed');
    assert.ok(done - asking > typedFor + 1500, 'it waited for a pause after the last letter');
    await pageSays('The wagon came down the road at noon. Nobody looked up.');
    assert.match(await saved(chapterId), /wagon came.*Nobody looked up\./);
    // The keyboard is where it was, and typing carries on at the end. The new words show a moment before the page is let go.
    await until(window, () => document.activeElement === document.querySelector('.page-column .ProseMirror'));
    await window.keyboard.type(' Then');
    await pageSays('Nobody looked up. Then');
    assert.match(await window.textContent('#room-message'), /Claude changed/);
    const versions = await window.evaluate((id) => window.storyTracker.listVersions(id), chapterId);
    assert.ok(versions.some((version) => version.reason === 'claude'), 'the chapter as it was is kept');

    // Changed since: putting it back asks first, and keeps what was there.
    await until(window, () => document.querySelector('.save-state').dataset.state === 'saved');
    await openClaude();
    const questions = asked.length;
    await window.locator('#claude-changes [data-does="put-back"]').first().click();
    await pageSays('The cart came down the road at noon.');
    assert.equal(asked.length, questions + 1);
    assert.match(asked.at(-1), /has been changed since/);
    await closeClaude();

    // A new chapter shows in the list, and putting that back takes it away, even while it's open.
    const bookId = project.books[0].id;
    const added = await helper.use('add_chapter', { book_id: bookId, title: 'The Ferry', text: 'The water was high.' });
    await window.waitForSelector(`#chapter-list .row[data-id="${added.id}"]`);
    await window.click(`#chapter-list .row[data-id="${added.id}"] .row-main`);
    await pageSays('The water was high.');
    await openClaude();
    await window.locator('#claude-changes [data-does="put-back"]').first().click();
    await window.waitForSelector(`#chapter-list .row[data-id="${added.id}"]`, { state: 'detached' });
    await closeClaude();
    await pageSays('The cart came down');

    doing = 'checking Reading mode and records';
    // Reading mode shows a change to what's being read.
    await menu('reading-mode');
    await window.waitForSelector('.reading-room:not([hidden]) .reading-page .ProseMirror');
    await helper.use('edit_chapter', { chapter_id: chapterId, old_text: 'at noon', new_text: 'at night' });
    await until(window, () => document.querySelector('.reading-page .ProseMirror').innerText.includes('at night'));
    await window.click('.reading-leave');
    await window.waitForSelector('.reading-room', { state: 'hidden' });
    await pageSays('at night');

    // A record that's open shows what Claude changed in it, and what's for the author alone is never sent.
    const recordId = await window.evaluate(async () => {
      const api = window.storyTracker;
      const type = await api.createRecordType({ title: 'Character', versioning: true, fields: [{ name: 'Role', kind: 'text', audience: 'print' }, { name: 'Secret', kind: 'text', audience: 'author' }] });
      const record = await api.createRecord({ typeId: type.id, title: 'Marit' });
      await api.saveRecord({
        id: record.id,
        values: { [type.fields[1].id]: 'zebra' },
        notes: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The ferryman is her brother.' }] }] }),
      });
      return record.id;
    });
    await menu('show-records');
    await window.locator('#type-list .row-main', { hasText: 'Character' }).click();
    await window.locator('.records-pane').getByText('Marit', { exact: true }).first().click();
    await window.waitForSelector('.records-pane .record-title');
    const record = await helper.use('get_record', { record_id: recordId });
    assert.equal(JSON.stringify(record).includes('zebra') || JSON.stringify(record).includes('ferryman'), false);
    await helper.use('edit_record', { record_id: recordId, field: 'Role', value: 'Keeper of the lantern' });
    await until(window, () => [...document.querySelectorAll('.records-pane .record-fields input')].some((input) => input.value === 'Keeper of the lantern'));
    await helper.use('edit_record', { record_id: recordId, field: 'name', value: 'Marit Vell' });
    await until(window, () => document.querySelector('.records-pane .record-title').value === 'Marit Vell');
    const extra = await helper.use('add_record', { kind_id: record.kind ? (await helper.use('list_records')).kinds[0].id : '', name: 'Tobin' });
    await openClaude();
    await window.locator('#claude-changes [data-does="go"]').first().click();
    await until(window, () => document.querySelector('.records-pane .record-title')?.value === 'Tobin');
    await openClaude();
    await window.locator('#claude-changes [data-does="put-back"]').first().click();
    await until(window, () => !document.querySelector('.records-pane .record-title'));
    await closeClaude();
    assert.match(await helper.refused('get_record', { record_id: extra.id }), /no record with that id/);
    await menu('show-write');

    // Small windows.
    await window.setViewportSize({ width: 640, height: 400 });
    await openClaude();
    assert.ok(await fits(), 'the window fits at 640 by 400');
    await closeClaude();
    await window.setViewportSize(USUAL);

    // What the writer could do by hand (claude/actions.js). RT Press is only said to be installed, and nothing is sent to it.
    doing = 'doing what the writer can';
    fs.mkdirSync(path.join(work, 'shared', 'installed'), { recursive: true });
    fs.writeFileSync(path.join(work, 'shared', 'installed', 'rt-press.json'), JSON.stringify({ id: 'rt-press', name: 'RT Press', version: '2.16.0', launch: process.execPath, protocol: 1 }));
    await window.evaluate(() => window.storyTracker.setClaudeLevel('write'));
    const question = await helper.use('send_to_press', { book_id: bookId });
    assert.equal(question.ask, 'Have you finished the book, and is it ready to be sent?');
    await helper.use('rename', { id: chapterId, title: 'The Market Road' });
    await until(window, () => [...document.querySelectorAll('.row-title')].some((row) => row.textContent === 'The Market Road'));
    const printed = await helper.use('export_book', { id: bookId, format: 'pdf' });
    assert.equal(fs.readFileSync(path.join(printed.folder, printed.file)).subarray(0, 4).toString(), '%PDF');
    // With a voice the read-aloud bar comes up, and with none the window says why.
    await helper.use('read_aloud', { chapter_id: chapterId });
    await until(window, () => Boolean(document.querySelector('.speak-bar')) || /voice/i.test(document.querySelector('#message')?.textContent ?? document.body.innerText));
    await helper.use('stop_reading_aloud');
    // Opening a project leaves the room and comes back in, on whatever it opens.
    const { projects } = await helper.use('list_projects');
    await window.evaluate(() => document.querySelector('#message')?.setAttribute('data-old', '1'));
    await helper.use('open_project', { project_id: projects[0].id });
    await until(window, () => document.body.dataset.state === 'ready' && Boolean(document.querySelector('.ProseMirror')));
    assert.equal((await helper.use('get_project')).project, projects[0].title);

    // A calendar, the Timeline, a source cited on the open page, and a new project (claude/story.js).
    await helper.use('set_calendar', { preset: 'normal' });
    await helper.use('set_up_timeline');
    const listed = await helper.use('list_records');
    const eventKind = listed.kinds.find((kind) => /event/i.test(kind.name));
    await menu('show-timeline');
    await helper.use('add_record', { kind_id: eventKind.id, name: 'The lamp goes out', fields: { When: '1900-05-02' } });
    await until(window, () => document.body.innerText.includes('The lamp goes out'));
    // A view Claude saves shows up in the open list, and one that's open follows a later change (claude/views.js).
    await window.click('#mode-records');
    await openKind(window, eventKind.name);
    await helper.use('save_view', { kind_id: eventKind.id, name: 'Dated', filters: [{ field: 'When', test: 'filled' }] });
    await window.locator('.view-tab', { hasText: 'Dated' }).click();
    await window.waitForSelector('.record-table-wrap');
    await helper.use('save_view', { kind_id: eventKind.id, name: 'Dated', shows_as: 'cards' });
    await until(window, () => Boolean(document.querySelector('.record-cards')) && !document.querySelector('.view-save'));
    assert.equal((await helper.use('get_views', { kind_id: eventKind.id, view: 'Dated' })).records.length, 1);
    await menu('show-write');
    await helper.use('show', { id: chapterId });
    await window.waitForSelector('.page-column .ProseMirror');
    const source = await helper.use('add_source', { type: 'book', title: 'A History of Lamps', authors: 'Smith, Ann', year: '2019' });
    const words = (await helper.use('read_chapter', { chapter_id: chapterId })).text.split('\n')[0].slice(-12);
    await helper.use('cite_source', { chapter_id: chapterId, source_id: source.id, after_text: words });
    await until(window, () => /Smith/.test(document.querySelector('.page-column .ProseMirror .cite-mark')?.textContent ?? ''));
    await helper.use('set_citation_style', { style: (await helper.use('list_sources')).styles.at(-1).name });
    // A chapter open beside is read again too. It was once left as it was, and the next words typed there undid Claude's change.
    const beside = await helper.use('add_chapter', { book_id: bookId, title: 'The Drawer', text: 'Kept in the drawer.' });
    await window.waitForSelector('[aria-label="Open The Drawer beside"]', { state: 'attached' });
    await window.evaluate(() => document.querySelector('[aria-label="Open The Drawer beside"]').click());
    await until(window, () => document.querySelectorAll('.ProseMirror').length > 1 && document.querySelectorAll('.ProseMirror')[1].innerText.includes('drawer'));
    await helper.use('cite_source', { chapter_id: beside.id, source_id: source.id, after_text: 'the drawer.' });
    await until(window, () => Boolean(document.querySelectorAll('.ProseMirror')[1].querySelector('.cite-mark')));
    const marks = () => window.evaluate(() => [...document.querySelectorAll('.ProseMirror .cite-mark')].map((mark) => mark.textContent));
    const before = await marks();
    await helper.use('set_citation_style', { style: 'IEEE' });
    await until(window, (old) => {
      const now = [...document.querySelectorAll('.ProseMirror .cite-mark')].map((mark) => mark.textContent);
      return now.length === old.length && now.every((text, index) => text !== old[index]);
    }, before);
    await helper.use('create_project', { title: 'Another Made Up Story' });
    await until(window, () => document.body.innerText.includes('Another Made Up Story') && Boolean(document.querySelector('.ProseMirror')));
    assert.match(await helper.refused('get_project'), /Claude/);

    doing = 'removing the connection';
    // The Apps panel shows the connection, and takes it out of Claude's apps.
    await tool(window, '.apps-button');
    await window.waitForSelector('#apps-dialog #claude-app:not([hidden])');
    assert.match(await window.textContent('#claude-app'), /added to Claude Desktop and Claude Code/);
    await window.click('#claude-app button.quiet');
    await until(window, () => /not added/.test(document.querySelector('#claude-app').textContent));
    assert.deepEqual(JSON.parse(fs.readFileSync(desktopFile, 'utf8')), JSON.parse(BEFORE));
    assert.match(told(), /mcp remove --scope user[\s\S]*mcp remove --scope user/);
    await window.click('#apps-close');

    doing = 'setting a password';
    // A project with a password is never shared.
    await window.evaluate(async () => {
      await window.storyTracker.makeRecovery();
      await window.storyTracker.setPassword({ password: 'nine quiet lanterns' });
    });
    assert.match(await helper.refused('get_project'), /has a password/);
    await openClaude();
    assert.match(await window.textContent('#claude-dialog'), /has a password, so Claude can never reach it/);
    assert.equal(await window.locator('#claude-level').count(), 0);
    await closeClaude();
    await window.evaluate(() => window.storyTracker.lockNow());

    // Turned off, the channel is gone at once.
    await window.evaluate(() => window.storyTracker.setClaude(false));
    assert.equal(fs.existsSync(path.join(profile, 'connector.json')), false);
    assert.match(await helper.refused('get_project'), /isn’t reachable/);
    await window.evaluate(() => window.storyTracker.setClaude(true));

    assert.deepEqual(errors, []);
  } catch (error) {
    // Said at once, because an app that's stuck can keep the end from being reached.
    console.error(error);
    throw error;
  } finally {
    doing = 'closing';
    helper?.child.kill();
    await close(app);
  }
  assert.equal(fs.existsSync(path.join(profile, 'connector.json')), false, 'closing the app takes the channel away');
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('Connect Claude: all passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
