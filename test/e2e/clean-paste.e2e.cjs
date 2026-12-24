// Pasting, in the real app: a Word list arrives as a list, another program's colours stay behind, and Paste as Plain Text
// brings only the words.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-paste-'));
const marker = (text) => `<![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${text}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>`;
const item = (level, mark, words) => `<p class=MsoListParagraph style='text-indent:-.25in;mso-list:l0 level${level} lfo1'>${marker(mark)}${words}</p>`;
const WORD = `<html><body><p style='color:#ff0000'>Before the list.</p>${item(1, '·', 'First lamp')}${item(2, 'o', 'Its wick')}${item(1, '·', 'Second lamp')}<p>Between.</p>${item(1, '3.', 'Third tide')}${item(1, '4.', 'Fourth tide')}</body></html>`;

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForSelector('body[data-state="ready"]');
  await window.fill('#new-title', 'Paste test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');

  const copy = (data) => app.evaluate(({ clipboard, ClipboardItem }, value) => clipboard.write([new ClipboardItem({ 'text/html': value.html, 'text/plain': value.text })]), data);
  const web = (method) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents[name](), method);
  const shape = () => window.evaluate(() => [...document.querySelector('.ProseMirror').querySelectorAll('p')].map((p) => {
    const lists = [];
    for (let node = p.parentElement; !node.classList.contains('ProseMirror'); node = node.parentElement) if (/^(UL|OL)$/.test(node.tagName)) lists.unshift(node.tagName === 'OL' && node.getAttribute('start') ? `OL${node.getAttribute('start')}` : node.tagName);
    return `${lists.join('>')}:${p.textContent}`;
  }));

  await copy({ html: WORD, text: 'plain' });
  await web('paste');
  await window.getByText('Fourth tide').waitFor();
  assert.deepEqual((await shape()).filter((line) => line !== ':'), [
    ':Before the list.', 'UL:First lamp', 'UL>UL:Its wick', 'UL:Second lamp', ':Between.', 'OL3:Third tide', 'OL3:Fourth tide',
  ]);
  assert.equal(await window.locator('.ProseMirror [data-color]').count(), 0, 'another program’s colours stay behind');

  await window.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await window.keyboard.press('Delete');
  await copy({ html: '<p><strong>Bold</strong> words</p>', text: 'Bold words' });
  await web('pasteAndMatchStyle');
  await window.getByText('Bold words').waitFor();
  assert.equal(await window.locator('.ProseMirror strong').count(), 0);

  const send = (command) => app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', value), command);
  await send('bookmark-add');
  await window.locator('.comment-card').waitFor();
  assert.equal(await window.inputValue('.comment-text'), 'Bookmark');
  await send('bookmarks');
  await window.click('#bookmarks-dialog li button');
  await window.waitForSelector('#bookmarks-dialog', { state: 'detached' });
  assert.equal(await window.evaluate(() => window.getSelection().toString()), 'words');

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('clean paste e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
