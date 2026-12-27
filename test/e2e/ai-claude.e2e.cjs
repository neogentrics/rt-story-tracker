// AI writing help and Connect Claude side by side (reported in RT Markdown Reader, issue 127): switching services and turning
// the connector on and off leave each other alone, and a saved choice of a model on this computer turns the help off, said once.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-aiclaude-'));
const home = path.join(work, 'home');
const profile = path.join(work, 'profile');
const desktopFile = path.join(work, 'claude_desktop_config.json');
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(desktopFile, '{}\n');
// A saved choice of a model on this computer, as a test build could have left it.
fs.writeFileSync(path.join(profile, 'ai-help.json'), JSON.stringify({ enabled: true, provider: 'local', models: { local: 'm' } }));

const env = {
  ...process.env,
  ...(process.platform === 'linux' ? { HOME: home } : {}),
  RTST_USER_DATA: profile,
  NMR_LINK_DIR: path.join(work, 'shared'),
  RTST_CLAUDE_FROM_SOURCE: '1',
  RTST_CLAUDE_DESKTOP_CONFIG: desktopFile,
  RTST_EXPORT_DIR: path.join(work, 'exports'),
};

let doing = 'starting';
setTimeout(() => {
  console.error(`AI settings and Connect Claude: no end after five minutes, while ${doing}`);
  process.exit(1);
}, 300000).unref();

async function close(app) {
  const stuck = setTimeout(() => app.process().kill('SIGKILL'), 20000);
  await app.close().catch(() => {});
  clearTimeout(stuck);
}

// The helper, started from the entry written into Claude's settings, and asked things as Claude asks them.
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
  return {
    child,
    request,
    use: async (name, args = {}) => {
      const { result } = await request('tools/call', { name, arguments: args });
      assert.ok(!result.isError, `${name}: ${result.content[0].text}`);
      return JSON.parse(result.content[0].text);
    },
  };
}

(async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  let helper = null;
  try {
    const window = await app.firstWindow();
    const errors = [];
    window.on('pageerror', (error) => errors.push(String(error)));
    await window.waitForSelector('body[data-state="ready"]');
    await window.setViewportSize({ width: 1200, height: 800 });
    const menu = (command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
    const openSettings = async () => {
      await menu('preferences');
      await window.click('#prefs-tab-ai');
      await window.waitForSelector('#preferences[open] #pref-claude-on');
    };
    const closeSettings = async () => {
      await window.click('#pref-close');
      await window.waitForSelector('#preferences', { state: 'detached' });
      if (await window.locator('#claude-dialog').count()) {
        await window.click('#claude-close');
        await window.waitForSelector('#claude-dialog', { state: 'detached' });
      }
    };
    const connector = async (on) => {
      await window.setChecked('#pref-claude-on', on);
      await until(window, (wanted) => document.querySelector('#pref-claude-on').checked === wanted, on);
    };
    const service = async (id) => {
      await window.selectOption('#pref-ai-provider', id);
      await until(window, async (wanted) => (await window.storyTracker.aiStatus()).settings.provider === wanted, id);
    };

    await window.fill('#new-title', 'The Salt Road');
    await window.click('#start-project');
    await window.waitForSelector('.page-column .ProseMirror');
    const chapterId = await window.getAttribute('#chapter-list .row', 'data-id');

    doing = 'the old local choice';
    await openSettings();
    await until(window, () => /switched off for now/.test(document.querySelector('#pref-ai-note').textContent));
    assert.equal(await window.isChecked('#pref-ai-on'), false, 'off, and not moved to an online service by itself');
    assert.equal(await window.locator('#pref-ai-url').count(), 0);
    assert.equal(await window.isChecked('#pref-claude-on'), false);

    doing = 'switching services with the connector on and off';
    await window.check('#pref-ai-on');
    await window.waitForSelector('#pref-ai-provider');
    await connector(true);
    await service('openai');
    await window.click('#pref-claude-desktop');
    await window.waitForSelector('.claude-app[data-app="desktop"][data-added="true"]');
    const entry = JSON.parse(fs.readFileSync(desktopFile, 'utf8')).mcpServers['rt-story-tracker'];
    await connector(false);
    await service('gemini');
    await connector(true);
    await service('anthropic');
    assert.equal(await window.isChecked('#pref-claude-on'), true, 'choosing a service leaves the connector as it was');
    await closeSettings();
    await openSettings();
    assert.equal(await window.textContent('#pref-ai-note'), '', 'said once');
    assert.equal(await window.inputValue('#pref-ai-provider'), 'anthropic');
    await closeSettings();

    doing = 'Claude’s tools afterwards';
    helper = startHelper(entry);
    await helper.request('initialize', { protocolVersion: '2025-06-18' });
    await window.evaluate(() => window.storyTracker.setClaudeLevel('read'));
    assert.equal((await helper.use('get_project')).project, 'The Salt Road');
    for (const on of [false, true]) {
      await window.evaluate((value) => window.storyTracker.aiConfigure({ enabled: value }), on);
      assert.equal((await helper.use('read_chapter', { chapter_id: chapterId })).id, chapterId);
    }
    assert.equal(await window.locator('#preferences').count(), 0, 'nothing opened on the writer’s screen');
    assert.deepEqual(errors, []);
    console.log('AI settings and Connect Claude: all passed');
  } finally {
    helper?.child.kill();
    await close(app);
  }
})().catch((error) => {
  console.error(`AI settings and Connect Claude failed while ${doing}:`, error);
  process.exit(1);
});
