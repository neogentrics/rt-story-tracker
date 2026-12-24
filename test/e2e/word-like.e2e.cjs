// The Word-like writing page (issue 65), in the real app: the letter buttons and Ctrl+U, the Styles menu by mouse and keyboard,
// Heading 4 to 6 on the page and read aloud, the colour buttons beside them, small windows, a restart, and the print PDF. What the
// other exports and the imports do is in test/word-like.test.cjs.
'use strict';
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { THEMES } = require('../../src/shared/themes');
const { frames, measure } = require('./measure.cjs');
const tool = require('./tool.cjs');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-word-'));
const profile = path.join(work, 'profile');
const SMALL = [{ width: 640, height: 480 }, { width: 800, height: 600 }];
const LETTERS = [['Bold', 'strong', 'bold'], ['Italic', 'em', 'italic'], ['Underline', 'u', 'underline'], ['Strikethrough', 's', 'strike'], ['Subscript', 'sub', 'subscript'], ['Superscript', 'sup', 'superscript']];
const STYLES = ['Normal text', 'Heading 1', 'Heading 2', 'Heading 3', 'Heading 4', 'Heading 5', 'Heading 6', 'Block quote', 'In-story document'];
const BAR = ['Undo', 'Redo', 'Styles: Normal text', ...LETTERS.map(([name]) => name), 'Highlight colour', 'Text colour', 'Bulleted list', 'Numbered list', 'Table', 'Insert picture', 'Align left', 'Align center', 'Align right', 'Justify', 'Read aloud', 'Comment'];

// What stands in for the sound card and the computer's own voice. `window.heard` is each thing the voice was given.
function standIn() {
  window.heard = [];
  window.readAloudStandIn = {
    Utterance: class {
      constructor(text) {
        this.text = text;
      }
    },
    synth: {
      getVoices: () => [{ name: 'Desk Voice', lang: 'en-GB', localService: true, default: true }],
      speak(utterance) {
        window.heard.push(utterance.text);
        window.endSaying = () => utterance.onend?.();
      },
      cancel() {},
    },
    play: () => ({ ended: new Promise(() => {}), stop() {} }),
  };
}

const launch = async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, RTST_USER_DATA: profile, RTST_FAKE_VOICES: '1', NMR_LINK_DIR: path.join(work, 'shared') },
  });
  const window = await app.firstWindow();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  window.on('dialog', (dialog) => dialog.accept());
  await window.waitForSelector('body[data-state="ready"]');
  await window.evaluate(standIn);
  await window.evaluate(() => {
    const still = new CSSStyleSheet();
    still.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
  });
  return { app, window, errors };
};

const resize = async (window, size) => {
  await window.setViewportSize(size);
  await window.waitForFunction((wanted) => window.innerWidth === wanted, size.width);
  await frames(window);
};

// What the editor itself has selected, which is what its keys and buttons act on. The page's own selection gets there a moment later.
const editorSelection = (window) => window.evaluate(() => {
  const { editor } = document.querySelector('.ProseMirror');
  const { from, to } = editor.state.selection;
  return editor.state.doc.textBetween(from, to);
});

// Selects some words on the page, as dragging over them would, and waits for the editor to hear of it.
async function select(window, text) {
  await window.evaluate((wanted) => {
    const walk = document.createTreeWalker(document.querySelector('.ProseMirror'), NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const at = node.textContent.indexOf(wanted);
      if (at < 0) continue;
      document.querySelector('.ProseMirror').focus();
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + wanted.length);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      return;
    }
    throw new Error(`“${wanted}” isn’t on the page in one piece`);
  }, text);
  await window.waitForFunction((wanted) => {
    const { editor } = document.querySelector('.ProseMirror');
    const { from, to } = editor.state.selection;
    return editor.state.doc.textBetween(from, to) === wanted;
  }, text);
}

const bar = (name) => `.format-bar [aria-label="${name}"]`;
const pressed = (window, name) => window.getAttribute(bar(name), 'aria-pressed');
const styleName = (window) => window.textContent('.format-bar .style-tool .style-name');
// The page's blocks as "tag:words", with what's inside a quote or a list shown in brackets.
const blocks = (window) => window.evaluate(() => {
  const show = (node) => (['BLOCKQUOTE', 'UL', 'OL', 'LI'].includes(node.tagName)
    ? `${node.tagName.toLowerCase()}[${[...node.children].map(show).join(' ')}]`
    : `${node.tagName.toLowerCase()}:${node.textContent}`);
  return [...document.querySelector('.ProseMirror').children].map(show);
});
const wrapped = (window, tag) => window.$$eval(`.ProseMirror ${tag}`, (nodes) => nodes.map((node) => node.textContent));

// Where the focus was elsewhere, as after a menu or a button pressed from the keyboard, the editor takes it back and puts its selection
// back a frame later. A selection made before then would be undone.
async function backOnThePage(window) {
  await window.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
  await frames(window);
  await frames(window);
}

async function choose(window, name) {
  await window.click('.format-bar .style-tool');
  await window.locator('.popup-menu [role="menuitemradio"]', { hasText: name }).click();
  await window.waitForFunction(() => !document.querySelector('.popup-menu'));
  await backOnThePage(window);
}

async function saved(window) {
  await window.waitForSelector('.save-state[data-state="saved"]', { timeout: 15000 });
  const body = await window.evaluate(async () => (await window.storyTracker.loadChapter(document.querySelector('#chapter-list .row').dataset.id)).body);
  return JSON.parse(body);
}

const LINES = ['Marked: lined struck lowered raised end.', 'Depth one.', 'Depth two.', 'Depth three.', 'Depth four.', 'Depth five.', 'Depth six.', 'A line to quote.', 'The last line.'];

(async () => {
  let { app, window, errors } = await launch();
  await resize(window, { width: 1280, height: 800 });
  await window.fill('#new-title', 'Word Book');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  for (const [at, line] of LINES.entries()) {
    if (at) await window.keyboard.press('Enter');
    await window.keyboard.type(line);
  }

  // The bar: Styles in place of the three heading buttons, then the six letter buttons in a row, then the colours.
  const names = await window.$$eval('.format-bar button', (buttons) => buttons.map((button) => button.getAttribute('aria-label')).filter(Boolean));
  assert.deepEqual(names.filter((name) => name !== 'Close this side'), BAR);

  // Ctrl+U underlines and takes it off again, and the button follows. No menu command has the key, which would take it first.
  const taken = await app.evaluate(({ Menu }) => {
    const found = [];
    const walk = (menu) => menu.items.forEach((item) => {
      if (item.accelerator && /^(CmdOrCtrl|CommandOrControl|Ctrl|Control|Cmd|Command)\+U$/i.test(item.accelerator)) found.push(item.label);
      if (item.submenu) walk(item.submenu);
    });
    walk(Menu.getApplicationMenu());
    return found;
  });
  assert.deepEqual(taken, []);
  await select(window, 'lined');
  // Kept so a failure on a system that can't be tried by hand says what happened: whether the key arrived, and whether the editor took it.
  await window.evaluate(() => {
    window.keysSeen = [];
    window.addEventListener('keydown', (event) => window.keysSeen.push(event), true);
  });
  await window.keyboard.press('ControlOrMeta+u');
  await window.waitForSelector('.ProseMirror u', { timeout: 10000 }).catch(async (error) => {
    const seen = await window.evaluate(() => window.keysSeen.map(({ key, code, metaKey, ctrlKey, defaultPrevented }) => ({ key, code, metaKey, ctrlKey, defaultPrevented })));
    throw new Error(`${error.message}\nkeys: ${JSON.stringify(seen)}\nselected in the editor: “${await editorSelection(window)}”\n${await window.innerHTML('.ProseMirror p')}`);
  });
  assert.deepEqual(await wrapped(window, 'u'), ['lined']);
  assert.equal(await pressed(window, 'Underline'), 'true');
  await window.keyboard.press('ControlOrMeta+u');
  await window.waitForFunction(() => !document.querySelector('.ProseMirror u'));
  assert.equal(await pressed(window, 'Underline'), 'false');

  // Each letter button, by mouse: on, off and on again.
  for (const [name, tag] of LETTERS) {
    await select(window, 'struck');
    await window.click(bar(name));
    assert.deepEqual(await wrapped(window, tag), ['struck'], name);
    assert.equal(await pressed(window, name), 'true', name);
    await window.click(bar(name));
    assert.deepEqual(await wrapped(window, tag), [], `${name} comes off`);
  }
  // And by keyboard: the button has the focus, and Enter presses it.
  await select(window, 'lined');
  await window.focus(bar('Underline'));
  await window.keyboard.press('Enter');
  assert.deepEqual(await wrapped(window, 'u'), ['lined']);
  await backOnThePage(window);
  await select(window, 'struck');
  await window.click(bar('Strikethrough'));

  // Subscript and superscript: putting one on takes the other off.
  await select(window, 'lowered');
  await window.click(bar('Superscript'));
  await window.click(bar('Subscript'));
  assert.deepEqual([await wrapped(window, 'sub'), await wrapped(window, 'sup')], [['lowered'], []]);
  assert.equal(await pressed(window, 'Superscript'), 'false');
  await select(window, 'raised');
  await window.click(bar('Superscript'));
  // Neither pushes the lines apart: the paragraph is as tall as one with plain words.
  const heights = await window.$$eval('.ProseMirror p', (lines) => [lines[0], lines.at(-1)].map((line) => Math.round(line.getBoundingClientRect().height)));
  assert.equal(heights[0], heights[1], 'raised and lowered letters keep the line height');

  // The Styles menu names its choices and ticks the one where the cursor is.
  await select(window, 'Depth one');
  await window.click('.format-bar .style-tool');
  assert.deepEqual(await window.$$eval('.popup-menu [role="menuitemradio"]', (items) => items.map((item) => item.textContent.replace('✓', ''))), STYLES);
  assert.deepEqual(await window.$$eval('.popup-menu [aria-checked="true"]', (items) => items.map((item) => item.textContent.replace('✓', ''))), ['Normal text']);
  // Escape closes it and gives the focus back to the button.
  await window.keyboard.press('Escape');
  assert.equal(await window.evaluate(() => document.activeElement.classList.contains('style-tool')), true);

  const numbers = ['one', 'two', 'three', 'four', 'five', 'six'];
  for (let level = 1; level <= 6; level += 1) {
    await select(window, `Depth ${numbers[level - 1]}`);
    await choose(window, `Heading ${level}`);
    assert.equal(await styleName(window), `Heading ${level}`);
    assert.equal(await window.getAttribute('.format-bar .style-tool', 'aria-label'), `Styles: Heading ${level}`);
  }
  assert.deepEqual((await blocks(window)).slice(1, 7), numbers.map((number, at) => `h${at + 1}:Depth ${number}.`));
  // All six look different from each other and from the words round them.
  const looks = await window.$$eval('.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6, .ProseMirror p:last-child', (nodes) => nodes.map((node) => {
    const style = getComputedStyle(node);
    return [style.fontSize, style.fontWeight, style.fontStyle, style.textTransform].join(' ');
  }));
  assert.equal(new Set(looks).size, 7, looks.join(' | '));

  // By keyboard alone: open the menu, walk to Block quote (the last but one), and choose it.
  await select(window, 'A line to quote');
  await window.focus('.format-bar .style-tool');
  await window.keyboard.press('Enter');
  await window.waitForSelector('.popup-menu');
  await window.keyboard.press('End');
  await window.keyboard.press('ArrowUp');
  await window.keyboard.press('Enter');
  await window.waitForFunction(() => document.querySelector('.ProseMirror blockquote'));
  await backOnThePage(window);
  assert.equal((await blocks(window))[7], 'blockquote[p:A line to quote.]');
  assert.equal(await styleName(window), 'Block quote');
  // Typing carries straight on in the page.
  assert.equal(await window.evaluate(() => document.activeElement.classList.contains('ProseMirror')), true);

  // One Undo takes a change of style back, and Redo brings it again.
  await window.click(bar('Undo'));
  assert.equal((await blocks(window))[7], 'p:A line to quote.');
  await window.click(bar('Redo'));
  assert.equal((await blocks(window))[7], 'blockquote[p:A line to quote.]');

  // An in-story document is the same block with a kind, shown in a box. It changes to a quote and back without moving.
  await choose(window, 'In-story document');
  assert.equal((await blocks(window))[7], 'blockquote[p:A line to quote.]');
  assert.equal(await styleName(window), 'In-story document');
  assert.equal(await window.getAttribute('.ProseMirror blockquote', 'data-kind'), 'document');
  assert.equal(await window.$eval('.ProseMirror blockquote', (node) => getComputedStyle(node).borderTopWidth), '1px');
  await choose(window, 'Block quote');
  assert.equal(await styleName(window), 'Block quote');
  assert.equal(await window.getAttribute('.ProseMirror blockquote', 'data-kind'), null);

  // A list line made a heading leaves the list.
  await select(window, 'The last line');
  await window.click(bar('Bulleted list'));
  assert.equal((await blocks(window))[8], 'ul[li[p:The last line.]]');
  await choose(window, 'Heading 4');
  assert.equal((await blocks(window))[8], 'h4:The last line.');
  await choose(window, 'Normal text');
  assert.equal((await blocks(window))[8], 'p:The last line.');

  // With two styles selected there's no one name, and choosing one gives it to both.
  await window.evaluate(() => {
    const editor = document.querySelector('.ProseMirror');
    editor.focus();
    const range = document.createRange();
    range.setStart(editor.querySelector('h5').firstChild, 0);
    range.setEnd(editor.querySelector('h6').firstChild, 5);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await window.waitForFunction(() => document.querySelector('.format-bar .style-name').textContent === 'Styles', null, { timeout: 5000 }).catch(async (error) => {
    throw new Error(`${error.message}: ${await styleName(window)}, selected “${await window.evaluate(() => String(getSelection()))}”, focus on ${await window.evaluate(() => document.activeElement.className)}`);
  });
  await window.click('.format-bar .style-tool');
  assert.equal(await window.locator('.popup-menu [aria-checked="true"]').count(), 0);
  await window.keyboard.press('Escape');

  // Headings 4 to 6 keep their alignment, and the colour buttons work on them beside the new ones.
  await select(window, 'Depth four');
  await window.click(bar('Align center'));
  await choose(window, 'Heading 5');
  await choose(window, 'Heading 4');
  assert.equal(await window.$eval('.ProseMirror h4', (node) => node.style.textAlign), 'center');
  await window.click(bar('Underline'));
  await window.click(bar('Highlight colour'));
  await window.locator('.popup-menu [role="menuitemradio"]', { hasText: 'Yellow' }).click();
  await window.click(bar('Text colour'));
  await window.locator('.popup-menu [role="menuitemradio"]', { hasText: 'Blue' }).click();
  assert.deepEqual(await window.$eval('.ProseMirror h4', (node) => [Boolean(node.querySelector('u')), node.querySelector('[data-highlight]')?.dataset.highlight, node.querySelector('[data-color]')?.dataset.color]), [true, '#ffff00', '#1f4e9e']);

  const document1 = await saved(window);
  const levels = document1.content.filter((node) => node.type === 'heading').map((node) => node.attrs.level);
  assert.deepEqual(levels, [1, 2, 3, 4, 5, 6]);
  const marksSaved = Object.fromEntries(document1.content[0].content.filter((node) => node.marks).map((node) => [node.text, node.marks.map((mark) => mark.type)]));
  assert.deepEqual(marksSaved, { lined: ['underline'], struck: ['strike'], lowered: ['subscript'], raised: ['superscript'] });

  // Read aloud reads Heading 4 to 6 in turn, each marked as it's read.
  await select(window, 'Depth four');
  await window.click('.read-aloud-button');
  await window.waitForSelector('.speak-bar');
  for (const [at, number] of ['four', 'five', 'six'].entries()) {
    await window.waitForFunction((count) => window.heard.length >= count, at + 1);
    assert.equal(await window.evaluate((index) => window.heard[index], at), `Depth ${number}.`);
    await window.waitForFunction((tag) => document.querySelector(`.ProseMirror ${tag} .reading-sentence`), `h${at + 4}`);
    await window.evaluate(() => window.endSaying());
  }
  await window.click('.speak-bar [data-read="stop"]');
  await window.waitForFunction(() => !document.querySelector('.speak-bar'));

  // A small window: the formatting bar wraps onto more rows, nothing goes past its sides, every button can be reached, and the
  // Styles menu stays inside the window. In every theme and Look, the new buttons' words can be read.
  const inside = () => window.$$eval('.format-bar', (bars) => bars.filter((one) => !one.hidden && one.offsetParent).map((one) => {
    const frame = one.getBoundingClientRect();
    const out = [...one.querySelectorAll('button')].filter((button) => {
      const box = button.getBoundingClientRect();
      return box.width === 0 || box.left < frame.left - 1 || box.right > frame.right + 1 || box.top < frame.top - 1 || box.bottom > frame.bottom + 1 || box.right > window.innerWidth + 1;
    }).map((button) => button.getAttribute('aria-label'));
    return { out, wider: one.scrollWidth > one.clientWidth + 1, height: Math.round(frame.height), width: Math.round(frame.width) };
  }));
  const LOOKS = ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon'];
  const wear = async (look) => {
    await window.evaluate((surface) => Object.assign(document.documentElement.dataset, { theme: 'light', surface }), look);
    await frames(window);
  };
  // The bar in each Look: nothing past its sides or cut off, and every pane still with a page to write on.
  const fits = async (where) => {
    for (const look of LOOKS) {
      await wear(look);
      const bars = await inside();
      for (const one of bars) assert.deepEqual([one.out, one.wider], [[], false], `${where}, ${look}: ${JSON.stringify(one)}`);
      const pages = await window.$$eval('.page-scroll', (nodes) => nodes.filter((node) => node.offsetParent).map((node) => node.clientHeight));
      assert.ok(pages.length === bars.length && pages.every((height) => height >= 100), `${where}, ${look}: there's still a page to write on (${pages})`);
      console.log(`  formatting bar, ${where}, ${look}: ${bars.map((one) => `${one.width} wide, ${one.height} tall, ${pages[bars.indexOf(one)]} left for the page`).join('; ')}`);
    }
  };
  for (const size of SMALL) {
    await resize(window, size);
    await fits(`${size.width}x${size.height}`);
    for (const look of LOOKS) {
      await wear(look);
      await select(window, 'The last line');
      await window.click('.format-bar .style-tool');
      const menu = await window.$eval('.popup-menu', (node) => {
        const box = node.getBoundingClientRect();
        return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
      });
      assert.ok(menu, `${size.width}x${size.height}, ${look}: the Styles menu is inside the window`);
      // The last choice is reached by keyboard even where the menu has to scroll.
      await window.keyboard.press('End');
      assert.equal(await window.evaluate(() => document.activeElement.textContent), 'In-story document');
      await window.keyboard.press('Escape');
    }

    // With the cursor in underlined words, one button is measured held down as well.
    await select(window, 'Depth four');
    assert.equal(await pressed(window, 'Underline'), 'true');
    let measured = 0;
    for (const theme of Object.keys(THEMES)) {
      for (const look of ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']) {
        await window.evaluate(([name, surface]) => {
          Object.assign(document.documentElement.dataset, { theme: name, surface });
        }, [theme, look]);
        await frames(window);
        // The button that's on can be told from one that's off by more than a shade: a ring from the shared buttons, and a line round it
        // too in the finishes. High Contrast is always Solid.
        const [on, off] = await window.evaluate(() => ['true', 'false'].map((state) => {
          const style = getComputedStyle(document.querySelector(`.format-bar .tool[aria-pressed="${state}"]`));
          return { line: style.outlineStyle, ring: style.boxShadow, fill: style.backgroundColor };
        }));
        // High Contrast keeps its own marks.
        if (!theme.startsWith('contrast')) assert.notEqual(on.ring, off.ring, `${theme}, ${look}: on is ringed or pressed in`);
        // Neon Glow and Retro CRT draw a ring round every button, so there the one that is on is filled another way.
        if (look !== 'solid' && !theme.startsWith('contrast')) assert.ok(on.line === 'solid' && (off.line === 'none' || on.fill !== off.fill), `${theme}, ${look}: on has a line round it or its own fill ${JSON.stringify([on, off])}`);
        const result = await measure(window, { 'style button': '.format-bar .style-tool', 'letter buttons': '.format-bar .tool.face-bold, .format-bar .tool.face-italic, .format-bar .tool.face-underline, .format-bar .tool.face-strike, .format-bar .tool.face-script' });
        assert.deepEqual(result.failures, [], `${theme}, ${look}, ${size.width}x${size.height}`);
        assert.deepEqual(result.counts, { 'style button': 1, 'letter buttons': 6 }, `${theme}, ${look}, ${size.width}x${size.height}: all were measured`);
        measured += 7;
      }
    }
    console.log(`  ${size.width}x${size.height}: ${measured} buttons measured over ${Object.keys(THEMES).length} themes in four Looks`);
  }
  await window.evaluate(() => Object.assign(document.documentElement.dataset, { theme: 'light', surface: 'solid' }));

  // Side by side, each page's own Styles button names its own line.
  await resize(window, { width: 1280, height: 800 });
  await window.click('#add-chapter');
  await window.waitForFunction(() => document.querySelector('#chapter-title').value === 'Chapter 2' && !document.querySelector('.ProseMirror').textContent);
  await window.click('.ProseMirror');
  await window.keyboard.type('Second page.');
  await window.locator('#chapter-list .row-main', { hasText: 'Chapter 1' }).click();
  await window.waitForSelector('.ProseMirror h6');
  await window.locator('#chapter-list .row', { hasText: 'Chapter 2' }).hover();
  await window.click('[aria-label="Open Chapter 2 beside"]');
  await window.waitForFunction(() => document.querySelectorAll('.ProseMirror').length === 2);
  await window.locator('.ProseMirror').first().locator('h6').click();
  await window.locator('.ProseMirror').nth(1).locator('p').click();
  await window.waitForFunction(() => [...document.querySelectorAll('.format-bar .style-name')].map((node) => node.textContent).join('|') === 'Heading 6|Normal text');
  for (const size of [{ width: 800, height: 600 }, { width: 1024, height: 768 }, { width: 1280, height: 800 }]) {
    await resize(window, size);
    await fits(`side by side at ${size.width}x${size.height}`);
  }
  await wear('solid');

  // Record notes know superscript, so notes that have it open with their words and keep it.
  const record = await window.evaluate(async () => {
    const api = window.storyTracker;
    await api.applyRecordTemplate('series');
    const [type] = (await api.recordsOverview()).types;
    const made = await api.createRecord({ typeId: type.id, title: 'Noted' });
    await api.saveRecord({ id: made.id, notes: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Area in m' }, { type: 'text', text: '2', marks: [{ type: 'superscript' }] }] }] }) });
    return made.id;
  });
  await window.click('#mode-records');
  await window.waitForSelector('.record-browser');
  await window.locator('.record-row', { hasText: 'Noted' }).click();
  await window.waitForSelector('.record-notes-text sup');
  assert.equal(await window.textContent('.record-notes-text'), 'Area in m2', record);
  await window.click('#mode-write');

  // It's all there after a restart.
  assert.deepEqual(errors, []);
  await app.close();
  ({ app, window, errors } = await launch());
  await window.waitForSelector('#library-list .library-open, .ProseMirror');
  if (await window.locator('#library-list .library-open').count()) await window.locator('#library-list .library-open').first().click();
  await window.waitForSelector('.ProseMirror');
  await window.locator('#chapter-list .row-main', { hasText: 'Chapter 1' }).click();
  await window.waitForSelector('.ProseMirror h6');
  assert.deepEqual(await wrapped(window, 'sup'), ['raised']);
  assert.deepEqual(await wrapped(window, 'sub'), ['lowered']);
  assert.deepEqual(await wrapped(window, 'h4 u'), ['Depth four']);
  assert.equal((await blocks(window))[7], 'blockquote[p:A line to quote.]');

  // The print PDF the app writes: every heading's words, and raised and lowered letters small, above and below the line.
  const file = path.join(work, 'book.pdf');
  await app.evaluate(({ dialog }, value) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: value });
  }, file);
  await resize(window, { width: 1280, height: 800 });
  await tool(window, '.export-button');
  await window.waitForSelector('#export[open]');
  await window.selectOption('#export-format', 'pdf');
  await window.click('#export-go');
  await window.waitForSelector('#export-reveal', { timeout: 90000 });
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: false, disableFontFace: true, verbosity: 0 }).promise;
  const items = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const { items: found } = await (await pdf.getPage(number)).getTextContent();
    items.push(...found.filter((item) => item.str.trim()).map((item) => ({ text: item.str.trim(), page: number, y: item.transform[5], size: Math.abs(item.transform[3]) })));
  }
  // Compared without spaces: a font that joins letters, as "fi" in an italic, splits the word they're in into pieces.
  const all = items.map((item) => item.text).join('').replace(/\s+/g, '');
  for (const number of numbers) assert.ok(all.includes(`Depth${number}.`), `the PDF has “Depth ${number}.”`);
  const body = items.find((item) => item.text.startsWith('Marked'));
  for (const [word, way] of [['raised', 1], ['lowered', -1]]) {
    const piece = items.find((item) => item.text === word && item.page === body.page);
    assert.ok(piece, `“${word}” is a piece of its own in the PDF`);
    assert.ok(piece.size < body.size * 0.95, `“${word}” is smaller (${piece.size} beside ${body.size})`);
    assert.ok((piece.y - body.y) * way > 0.5, `“${word}” is ${way > 0 ? 'above' : 'below'} the line (${piece.y} beside ${body.y})`);
  }
  await pdf.destroy?.();

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('word-like e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
