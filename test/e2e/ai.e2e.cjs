// AI writing help in the real app, with a stand-in for the AI service and made-up words: nothing is sent until it is turned on,
// only the selected words are sent, nothing changes until it is accepted, and formatting survives an accepted change.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-ai-'));
const home = path.join(work, 'home');
fs.mkdirSync(home, { recursive: true });
const KEY = `sk-${'q'.repeat(30)}`;

let doing = 'starting';
setTimeout(() => {
  console.error(`AI writing help: no end after five minutes, while ${doing}`);
  process.exit(1);
}, 300000).unref();

// The stand-in: puts "teh" right and turns noon to dusk in whatever it is sent.
const asked = [];
let cutOff = false;
let unfinished = false;
const service = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    if (req.url === '/v1/models') {
      asked.push({ url: req.url, key: req.headers.authorization });
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'stand-in-model' }, { id: 'other-model' }] }));
    }
    const sent = JSON.parse(body);
    const content = sent.messages[1].content;
    const text = /<text>\n([\s\S]*?)\n<\/text>/.exec(content)[1];
    asked.push({ url: req.url, key: req.headers.authorization, model: sent.model, content, text });
    const answer = content.includes('Summarise') ? 'A cart arrives.' : text.replaceAll('teh', 'the').replaceAll('noon', 'dusk');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: answer } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: unfinished ? null : cutOff ? 'length' : 'stop' }] })}\n\ndata: [DONE]\n\n`);
    return undefined;
  });
});

async function close(app) {
  const stuck = setTimeout(() => app.process().kill('SIGKILL'), 20000);
  await app.close().catch(() => {});
  clearTimeout(stuck);
}

(async () => {
  await new Promise((done) => service.listen(0, '127.0.0.1', done));
  const env = {
    ...process.env,
    ...(process.platform === 'linux' ? { HOME: home } : {}),
    RTST_USER_DATA: path.join(work, 'profile'),
    NMR_LINK_DIR: path.join(work, 'shared'),
    RTST_AI_URL: `http://127.0.0.1:${service.address().port}`,
  };
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  try {
    const window = await app.firstWindow();
    const errors = [];
    window.on('pageerror', (error) => errors.push(error.message));
    await window.waitForSelector('body[data-state="ready"]');
    await window.setViewportSize({ width: 1200, height: 800 });
    // The editor takes a moment to hear of a selection made by key; a person choosing from a menu is far slower than that.
    const menu = async (command) => {
      await window.waitForTimeout(300);
      await app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
    };
    const page = '.page-column .ProseMirror';
    const pageText = () => window.evaluate(() => document.querySelector('.page-column .ProseMirror').innerText);
    // By keyboard alone: two quick clicks in one place are a double click.
    const selectAll = async () => {
      await window.focus(page);
      await window.keyboard.press('ControlOrMeta+a');
    };
    const toEnd = async () => {
      await selectAll();
      await window.keyboard.press('ArrowRight');
      await window.waitForTimeout(300);
    };
    const gone = () => window.waitForSelector('.ai-dialog', { state: 'detached' });

    await window.fill('#new-title', 'The Salt Road');
    await window.click('#start-project');
    await window.waitForSelector(page);
    await window.click(page);
    await window.keyboard.type('The ');
    await window.keyboard.press('ControlOrMeta+b');
    await window.keyboard.type('cart');
    await window.keyboard.press('ControlOrMeta+b');
    await window.keyboard.type(' came down teh road at noon.');
    await until(window, () => document.querySelector('.save-state').dataset.state === 'saved');
    const first = 'The cart came down teh road at noon.';

    doing = 'finding it off';
    await selectAll();
    await menu('ai-proofread');
    await window.waitForSelector('#preferences[open] #pref-ai-on');
    assert.equal(await window.isChecked('#pref-ai-on'), false, 'off until turned on');
    assert.equal(asked.length, 0, 'nothing is sent while it is off');

    doing = 'turning it on';
    await window.check('#pref-ai-on');
    assert.equal(await window.locator('#pref-ai-provider option[value="local"]').count(), 0, 'no local models for now');
    await window.selectOption('#pref-ai-provider', 'openai');
    await until(window, () => document.querySelector('#pref-ai-terms')?.textContent.includes('OpenAI'));
    await window.fill('#pref-ai-key', KEY);
    await window.click('#pref-ai-key-save');
    await window.waitForSelector('#pref-ai-key-remove');
    assert.equal(await window.inputValue('#pref-ai-key'), '', 'the key is not shown again');
    assert.equal(await window.evaluate((key) => JSON.stringify(document.body.innerHTML).includes(key), KEY), false);
    await window.click('#pref-ai-list');
    await until(window, () => /2 models found/.test(document.querySelector('#pref-ai-note').textContent));
    await window.fill('#pref-ai-model', 'stand-in-model');
    await window.press('#pref-ai-model', 'Tab');
    await until(window, async () => (await window.storyTracker.aiStatus()).settings.models.openai === 'stand-in-model');
    for (const file of fs.readdirSync(path.join(work, 'profile'), { withFileTypes: true })) {
      if (file.isFile()) assert.equal(fs.readFileSync(path.join(work, 'profile', file.name)).includes(KEY), false, `${file.name} holds the key`);
    }
    await window.click('#pref-close');
    await window.waitForSelector('#preferences', { state: 'detached' });

    doing = 'proofreading and rejecting';
    asked.length = 0;
    await selectAll();
    await menu('ai-proofread');
    await window.waitForSelector('#ai-accept');
    assert.match(await window.textContent('#ai-goes'), /8 selected words go to ChatGPT \(OpenAI\), model stand-in-model/);
    assert.equal(asked.length, 1);
    assert.equal(asked[0].text, first);
    assert.equal(asked[0].key, `Bearer ${KEY}`);
    assert.match(await window.textContent('#ai-view del'), /teh/);
    assert.match(await window.textContent('#ai-view ins'), /the/);
    await window.click('#ai-reject');
    await gone();
    assert.equal((await pageText()).trim(), first, 'rejecting changes nothing');

    doing = 'accepting';
    await selectAll();
    await menu('ai-proofread');
    await window.click('#ai-accept');
    await gone();
    assert.equal((await pageText()).trim(), 'The cart came down the road at dusk.');
    assert.equal(await window.textContent(`${page} strong`), 'cart', 'the formatting stays');
    await window.keyboard.press('ControlOrMeta+z');
    assert.equal((await pageText()).trim(), first, 'one Undo puts it back');
    const chapterId = await window.getAttribute('#chapter-list .row', 'data-id');
    const versions = await window.evaluate((id) => window.storyTracker.listVersions?.(id), chapterId);
    if (versions) assert.ok(versions.some((version) => version.reason === 'ai'), 'the chapter as it was is kept');

    doing = 'sending only the selected word';
    asked.length = 0;
    await toEnd();
    await window.keyboard.press('ArrowLeft');
    for (let i = 0; i < 4; i += 1) await window.keyboard.press('Shift+ArrowLeft');
    await menu('ai-rewrite');
    await window.click('#ai-accept');
    await gone();
    assert.equal(asked[0].text, 'noon');
    assert.equal(asked[0].content.includes('cart'), false, 'only the selected words go');
    assert.equal((await pageText()).trim(), 'The cart came down teh road at dusk.');

    doing = 'two paragraphs';
    asked.length = 0;
    await toEnd();
    await window.keyboard.press('Enter');
    await window.keyboard.type('Then teh rain came.');
    await selectAll();
    await menu('ai-proofread');
    await window.click('#ai-accept');
    await gone();
    assert.equal(asked[0].text, 'The cart came down teh road at dusk.\n\nThen teh rain came.');
    assert.equal(await window.locator(`${page} p`).count(), 2);
    assert.equal(await window.textContent(`${page} p:last-child`), 'Then the rain came.');

    doing = 'an answer that was cut off';
    cutOff = true;
    await selectAll();
    await menu('ai-shorten');
    await window.waitForSelector('#ai-again');
    assert.match(await window.textContent('#ai-note'), /cut off/);
    assert.equal(await window.locator('#ai-accept').count(), 0, 'a cut-off answer can’t replace the words');
    await window.click('#ai-reject');
    await gone();
    cutOff = false;

    doing = 'an answer never called finished';
    unfinished = true;
    await toEnd();
    await window.keyboard.type(' Then noon.');
    await selectAll();
    await menu('ai-proofread');
    await window.waitForSelector('#ai-accept');
    assert.match(await window.textContent('#ai-note'), /may be incomplete/);
    assert.match(await window.textContent('#ai-view ins'), /dusk/);
    await window.click('#ai-reject');
    await gone();
    unfinished = false;

    doing = 'summarising and translating';
    await selectAll();
    await menu('ai-summarize');
    await window.waitForSelector('#ai-copy');
    assert.equal(await window.textContent('#ai-view'), 'A cart arrives.');
    await window.click('#ai-close');
    await gone();
    asked.length = 0;
    await selectAll();
    await menu('ai-translate');
    await window.fill('#ai-language', 'French');
    assert.equal(asked.length, 0, 'nothing goes before the language is chosen');
    await window.click('#ai-send');
    await window.waitForSelector('#ai-again');
    assert.match(asked[0].content, /into French/);
    await window.keyboard.press('Escape');
    await gone();

    assert.deepEqual(errors, []);
    console.log('AI writing help: all passed');
  } finally {
    await close(app);
    service.close();
  }
})().catch((error) => {
  console.error(`AI writing help failed while ${doing}:`, error);
  process.exit(1);
});
