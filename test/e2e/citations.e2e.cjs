'use strict';
// 3.15.3 in the real app: sources brought in from a file and from Zotero (a stand-in on this computer), a citation put in a chapter
// from the Insert Citation window, the style changed, and a planted citation checked in every export format the app writes, through
// its own export window. Everything is made up.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { strFromU8, unzipSync } = require('fflate');
const until = require('./until.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-cite-'));
const profile = path.join(work, 'profile');
const shots = process.env.RTST_SHOTS;

const BIB = `@article{marsh2019,
  author  = {Marsh, Ines and Okoye, Tobias},
  title   = {Sluice gates in tidal harbours},
  journal = {Journal of Harbour Works},
  year    = {2019}, volume = {12}, number = {3}, pages = {45--67},
  doi     = {10.1000/jhw.2019.12}
}
@book{vale2021,
  author    = {Vale, Marit},
  title     = {The Long Frost},
  publisher = {Harbour Press},
  address   = {Port Anselm},
  year      = {2021}
}`;

const ZOTERO_ITEMS = [{ key: 'AAA', version: 1, data: { itemType: 'journalArticle', title: 'Ferries and the falling tide', creators: [{ creatorType: 'author', firstName: 'Alder', lastName: 'Rook' }], date: '2020-06-01', publicationTitle: 'Estuary Letters', volume: '4', pages: '10-19' } }];

const menu = (app, command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', name), command);
const answer = (app, key, file) => app.evaluate(({ dialog }, [name, value]) => {
  dialog[name] = async () => (name === 'showSaveDialog' ? { canceled: false, filePath: value } : { canceled: false, filePaths: [value] });
}, [key, file]);

(async () => {
  const bib = path.join(work, 'harbour.bib');
  fs.writeFileSync(bib, BIB);

  // Zotero, played by this test on this computer.
  const asked = [];
  const zotero = http.createServer((request, response) => {
    asked.push(request.url);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(new URL(request.url, 'http://x').searchParams.get('start') === '0' ? ZOTERO_ITEMS : []));
  });
  await new Promise((resolve) => { zotero.listen(0, '127.0.0.1', resolve); });

  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, NMR_LINK_DIR: path.join(work, 'shared'), RT_ZOTERO_URL: `http://127.0.0.1:${zotero.address().port}/api/users/0/items` },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.setViewportSize({ width: 1200, height: 900 });
  await window.fill('#new-title', 'Citation Test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');

  // Sources from a file of BibTeX, and from Zotero.
  await menu(app, 'sources');
  await window.waitForSelector('#sources-dialog[open]');
  assert.match(await window.textContent('#sources-summary'), /No sources yet/);
  await answer(app, 'showOpenDialog', bib);
  await window.click('#sources-file');
  await window.waitForFunction(() => /2 sources added/.test(document.querySelector('#sources-result').textContent));
  assert.deepEqual(await window.$$eval('#sources-list .source-line', (nodes) => nodes.map((node) => node.textContent)), [
    'Marsh, I., & Okoye, T. (2019). Sluice gates in tidal harbours. Journal of Harbour Works, 12(3), 45–67. https://doi.org/10.1000/jhw.2019.12',
    'Vale, M. (2021). The Long Frost. Harbour Press.',
  ]);
  await window.click('#sources-file');
  await window.waitForFunction(() => /0 sources added, 2 already here/.test(document.querySelector('#sources-result').textContent));
  await window.click('#sources-zotero');
  await window.waitForFunction(() => /1 source added/.test(document.querySelector('#sources-result').textContent));
  assert.ok(asked.length >= 1 && asked.every((url) => url.startsWith('/api/users/0/items')), 'Zotero was asked, and only on this computer');
  assert.equal(await window.locator('#sources-list li').count(), 3);
  assert.match(await window.textContent('#sources-summary'), /3 sources, listed as APA/);
  if (shots) await window.screenshot({ path: path.join(shots, 'citations-sources.png') });
  await window.click('#sources-close');
  await window.waitForFunction(() => !document.querySelector('#sources-dialog'));

  // A citation in a chapter, from the Insert Citation window, with a page.
  await window.click('.ProseMirror');
  await window.keyboard.type('The sluice was rebuilt ');
  await menu(app, 'insert-citation');
  await window.waitForSelector('#cite-dialog[open]');
  await window.waitForSelector('#cite-list input[type="radio"]');
  await window.fill('#cite-query', 'okoye');
  await window.waitForFunction(() => document.querySelectorAll('#cite-list input[type="radio"]').length === 1);
  await window.check('#cite-list input[type="radio"]');
  await window.fill('#cite-locator', 'p. 9');
  if (shots) await window.screenshot({ path: path.join(shots, 'citations-insert.png') });
  await window.click('#cite-insert');
  await window.waitForFunction(() => !document.querySelector('#cite-dialog'));
  await window.keyboard.type(' after the frost.');
  await window.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('(Marsh & Okoye, 2019, p. 9) after the frost.'));
  assert.equal(await window.locator('.ProseMirror .cite-mark').count(), 1);
  assert.equal(await window.textContent('.ProseMirror .cite-mark'), '(Marsh & Okoye, 2019, p. 9)');

  // The mark is saved, and the words are the citation.
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });
  const saved = await window.evaluate(async () => (await window.storyTracker.loadChapter(document.querySelector('#chapter-list .row').dataset.id)).body);
  assert.match(saved, /"type":"citation"/);
  assert.match(saved, /\(Marsh & Okoye, 2019, p. 9\)/);

  // Every format, through the real export window: the words, the list of sources, and nothing of the mark.
  const exportAs = async (format) => {
    const file = path.join(work, `book.${format}`);
    await answer(app, 'showSaveDialog', file);
    await window.selectOption('#export-format', format);
    await window.click('#export-go');
    await window.waitForSelector('#export-result .export-file', { timeout: 60000 });
    await window.evaluate(() => document.querySelector('#export-result').replaceChildren());
    return file;
  };
  const textOf = (file, format) => (['docx', 'odt', 'epub'].includes(format)
    ? Object.entries(unzipSync(new Uint8Array(fs.readFileSync(file)))).filter(([name]) => /\.(x?html|xml)$/.test(name)).map(([, data]) => strFromU8(data)).join('\n')
    : fs.readFileSync(file, 'utf8'));
  const unescaped = (text) => text.replace(/&amp;|&#38;|&#x26;|\\\{?&\}?/g, '&');
  await menu(app, 'export-book');
  await window.waitForSelector('#export[open]');
  for (const format of ['md', 'txt', 'html', 'xml', 'rtf', 'epub', 'docx', 'odt']) {
    const text = unescaped(textOf(await exportAs(format), format));
    assert.ok(text.includes('Marsh & Okoye, 2019, p. 9'), `${format} has the citation`);
    assert.ok(text.includes('References'), `${format} has the list of sources`);
    assert.ok(text.includes('Sluice gates in tidal harbours'), `${format} lists the source`);
    assert.ok(text.includes('Journal of Harbour Works'), `${format} lists where it appeared`);
    assert.ok(text.includes('10.1000/jhw.2019.12'), `${format} lists the DOI`);
    assert.ok(!text.includes('The Long Frost'), `${format} lists only what was cited`);
    assert.ok(!/"citation"|cite-mark|data-cite/.test(text), `${format} carries no trace of the mark`);
  }
  // The PDF is made by the app's own window, so its words are read back from the file.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const opened = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(await exportAs('pdf'))), verbosity: 0 }).promise;
  let printed = '';
  for (let at = 1; at <= opened.numPages; at += 1) printed += `${(await (await opened.getPage(at)).getTextContent()).items.map((one) => one.str).join(' ')} `;
  const flat = printed.replace(/\s+/g, ' ');
  assert.ok(flat.includes('Marsh & Okoye, 2019, p. 9'), 'pdf has the citation');
  assert.ok(flat.includes('References') && flat.includes('Sluice gates in tidal harbours') && flat.includes('Journal of Harbour Works'), 'pdf has the list of sources');
  await window.keyboard.press('Escape');

  // Another style: the chapter's words change, the mark stays, and so does the export.
  await menu(app, 'sources');
  await window.waitForSelector('#sources-dialog[open]');
  await window.selectOption('#sources-style', 'ieee');
  await window.waitForFunction(() => /1 chapter updated/.test(document.querySelector('#sources-result').textContent));
  await window.click('#sources-close');

  await window.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('rebuilt [1, p. 9] after the frost.'));
  assert.equal(await window.locator('.ProseMirror .cite-mark').count(), 1);
  await menu(app, 'export-book');
  await window.waitForSelector('#export[open]');
  const numbered = textOf(await exportAs('txt'), 'txt');
  assert.match(numbered, /rebuilt \[1, p\. 9\] after the frost\./);
  assert.match(numbered, /\[1\] I\. Marsh and T\. Okoye, “Sluice gates in tidal harbours,” Journal of Harbour Works, vol\. 12, no\. 3, pp\. 45–67, 2019, doi: 10\.1000\/jhw\.2019\.12\./);
  await window.keyboard.press('Escape');

  // A source's page takes a bare year in its Date field.
  await menu(app, 'sources');
  await window.waitForSelector('#sources-dialog[open]');
  await window.click('#sources-research');
  await window.waitForSelector('#sources-dialog', { state: 'detached' });
  await window.waitForSelector('.record-row');
  await window.locator('.record-row').first().click();
  await window.waitForSelector('.record-page input.loose-date');
  const date = window.getByLabel('Date', { exact: true });
  await date.fill('2018-13');
  assert.equal(await date.getAttribute('aria-invalid'), 'true');
  assert.equal(await window.locator('.record-page .date-hint').first().isVisible(), true);
  await date.fill('2018');
  assert.equal(await date.getAttribute('aria-invalid'), 'false');
  await until(window, async () => (await window.storyTracker.citationOverview()).sources.some((one) => one.year === '2018'), undefined, { timeout: 20000 });
  if (shots) await window.screenshot({ path: path.join(shots, 'citations-source-page.png') });

  assert.deepEqual(errors, []);
  await app.close();
  await new Promise((resolve) => { zotero.close(resolve); });
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('citations: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
