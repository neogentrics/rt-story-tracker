'use strict';
// The Word-like writing page (issue 65): underline, strikethrough, subscript, superscript, Heading 1 to 6 and block quotes, out to
// every format the app writes and back in from every one it can read. The print PDF needs the app's window, and so does the Styles
// menu: those are in test/e2e/word-like.e2e.cjs.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const docx = require('docx');
const { strFromU8, strToU8, unzipSync, zipSync } = require('fflate');
const { exportFile } = require('../src/main/export');
const { toMarkdown } = require('../src/main/export/text-formats');
const { fingerprint } = require('../src/main/folder/fingerprint');
const { readSource, sectionsOf } = require('../src/main/import');
const { htmlToBlocks } = require('../src/main/import/html');
const { parseRtf } = require('../src/main/import/rtf');
const { splitBlocks } = require('../src/main/import/split');
const { Library } = require('../src/main/storage/library');
const { Workspace } = require('../src/main/workspace');
const { blocksOfDocument } = require('../src/shared/reading');
const { checkKey } = require('../src/shared/shortcuts');
const { countWords, plainText } = require('../src/shared/text');

const tempDirs = [];
const workspaces = [];

test.after(() => {
  workspaces.forEach((space) => space.closeProject());
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
});

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-word-'));
  tempDirs.push(dir);
  return dir;
}

const run = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const heading = (level, ...content) => ({ type: 'heading', attrs: { level }, content });

// Each marked word is named for what's on it, and appears once.
const MARKED = [['lined', ['underline']], ['struck', ['strike']], ['lowered', ['subscript']], ['raised', ['superscript']], ['stacked', ['bold', 'italic', 'strike', 'superscript', 'underline']]];
const DOCUMENT = {
  type: 'doc',
  content: [
    para(run('Some '), run('lined', 'underline'), run(' and '), run('struck', 'strike'), run(' words, H'), run('lowered', 'subscript'), run('O and x'), run('raised', 'superscript'), run('.')),
    para(run('All at once: '), run('stacked', 'bold', 'italic', 'underline', 'strike', 'superscript'), run('.')),
    ...[1, 2, 3, 4, 5, 6].map((level) => heading(level, run(`Depth ${level} `), run(`under${level}`, 'underline'))),
    { type: 'blockquote', content: [para(run('Quoted first.')), para(run('Quoted second.'))] },
    para(run('The end.')),
  ],
};

function book(body = DOCUMENT) {
  const space = new Workspace(new Library(path.join(tempDir(), 'library')));
  workspaces.push(space);
  const { outline } = space.createProject('Word Book');
  const bookId = outline.children[0].id;
  const chapterId = outline.children[0].children[0].id;
  space.saveChapter({ id: chapterId, title: 'Styles', body: JSON.stringify(body) });
  return { space, bookId, chapterId };
}

async function exported(format, body) {
  const { space, bookId } = book(body);
  const file = path.join(tempDir(), `out.${format}`);
  await exportFile(space.project, { scope: 'book', id: bookId, format, file });
  return file;
}

const read = (file) => fs.readFileSync(file, 'utf8');
const entry = (file, name) => strFromU8(unzipSync(new Uint8Array(fs.readFileSync(file)))[name]);

// Every block there is, however deep, with the marks on each piece of its text.
function allBlocks(blocks, quoted = false, out = []) {
  for (const block of blocks) {
    if (block.type === 'paragraph' || block.type === 'heading') out.push({ block, quoted });
    else if (block.content) allBlocks(block.content, quoted || block.type === 'blockquote', out);
  }
  return out;
}
const words = (block) => (block.content ?? []).map((node) => node.text ?? '').join('');
const marksOn = (blocks, word) => {
  for (const { block } of allBlocks(blocks)) {
    const node = (block.content ?? []).find((item) => item.text?.trim() === word);
    if (node) return (node.marks ?? []).map((mark) => mark.type).sort();
  }
  throw new Error(`“${word}” didn’t come through as a piece of its own`);
};

async function reimported(format) {
  const source = await readSource(await exported(format));
  return sectionsOf(source, null, source.title).flatMap((section) => section.blocks ?? []);
}

test('Markdown writes underline, subscript and superscript as tags, and says each heading as deep as it can', async () => {
  const text = read(await exported('md'));
  assert.match(text, /Some <u>lined<\/u> and ~~struck~~ words, H<sub>lowered<\/sub>O and x<sup>raised<\/sup>\./);
  assert.match(text, /All at once: <sup><u>\*\*\*~~stacked~~\*\*\*<\/u><\/sup>\./);
  // The book's title is #, the chapter's is ##, and Markdown stops at six.
  for (const [level, hashes] of [[1, '###'], [2, '####'], [3, '#####'], [4, '######'], [5, '######'], [6, '######']]) {
    assert.match(text, new RegExp(`^${hashes} Depth ${level} <u>under${level}</u>$`, 'm'));
  }
  assert.match(text, /^> Quoted first\.\n> \n> Quoted second\.$/m);
});

test('plain text keeps every word and none of the markup', async () => {
  const text = read(await exported('txt'));
  assert.match(text, /Some lined and struck words, HloweredO and xraised\./);
  for (let level = 1; level <= 6; level += 1) assert.match(text, new RegExp(`Depth ${level} under${level}`));
  assert.doesNotMatch(text, /<\/?(u|s|sub|sup)>|~~|#/);
});

test('a web page and an e-book mark every letter style and keep Heading 4, 5 and 6 apart', async () => {
  const epub = await exported('epub');
  const chapters = Object.entries(unzipSync(new Uint8Array(fs.readFileSync(epub)))).filter(([name]) => name.endsWith('.xhtml')).map(([, data]) => strFromU8(data)).join('\n');
  for (const [name, html] of [['web page', read(await exported('html'))], ['e-book', chapters]]) {
    for (const piece of ['<u>lined</u>', '<s>struck</s>', '<sub>lowered</sub>', '<sup>raised</sup>', '<strong><em><sup><u><s>stacked</s></u></sup></em></strong>']) assert.ok(html.includes(piece), `${name}: ${piece}`);
    for (const [level, open, tag] of [[1, '<h3>', 'h3'], [2, '<h4>', 'h4'], [3, '<h5>', 'h5'], [4, '<h6>', 'h6'], [5, '<h6 class="level-5">', 'h6'], [6, '<h6 class="level-6">', 'h6']]) {
      assert.ok(html.includes(`${open}Depth ${level} <u>under${level}</u></${tag}>`), `${name}: Heading ${level}`);
    }
    assert.doesNotMatch(html, /<\/?h[789][ >]/, `${name}: there's no such tag`);
    assert.ok(html.includes('<blockquote><p>Quoted first.</p><p>Quoted second.</p></blockquote>'), name);
  }
  assert.match(entry(epub, 'OEBPS/style.css'), /h6\.level-6 \{[^}]*\} sub, sup \{ line-height: 0; \}/);
});

test('a smaller heading keeps its alignment beside its class', async () => {
  const html = read(await exported('html', { type: 'doc', content: [{ type: 'heading', attrs: { level: 5, textAlign: 'center' }, content: [run('Middle')] }] }));
  assert.ok(html.includes('<h6 class="level-5 align-center">Middle</h6>'));
});

const java = spawnSync('java', ['-version']).status === 0;

test('the official EPUB validator passes an e-book with all of it', { skip: !java && 'Java is not installed' }, async () => {
  const file = await exported('epub');
  const output = path.join(tempDir(), 'report.json');
  const jar = fs.globSync('node_modules/epubchecker/vendors/*/epubcheck.jar')[0];
  spawnSync('java', ['-jar', jar, file, '--json', output], { encoding: 'utf8' });
  const report = JSON.parse(read(output));
  assert.deepEqual(report.messages.filter((message) => ['FATAL', 'ERROR', 'WARNING'].includes(message.severity)), []);
});

test('Word gets its own underline, raised and lowered letters, Heading 3 to 8 and the Quote style', async () => {
  const file = await exported('docx');
  const body = entry(file, 'word/document.xml');
  const runOf = (word) => body.split('<w:r>').find((piece) => new RegExp(`<w:t[^>]*>${word}</w:t>`).test(piece));
  assert.match(runOf('lined'), /<w:u w:val="single"\/>/);
  assert.match(runOf('struck'), /<w:strike\/>/);
  assert.match(runOf('lowered'), /<w:vertAlign w:val="subscript"\/>/);
  assert.match(runOf('raised'), /<w:vertAlign w:val="superscript"\/>/);
  const styleOf = (word) => /<w:pStyle w:val="([^"]+)"\/>/.exec(body.split('<w:p>').find((piece) => piece.includes(`>${word}<`)) ?? '')?.[1];
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((level) => styleOf(`under${level}`)), ['Heading3', 'Heading4', 'Heading5', 'Heading6', 'Heading7', 'Heading8']);
  assert.equal(styleOf('Quoted first.'), 'Quote');
  assert.equal(styleOf('Quoted second.'), 'Quote');
  const styles = entry(file, 'word/styles.xml');
  for (const [id, name, level] of [['Heading7', 'heading 7', 6], ['Heading8', 'heading 8', 7]]) {
    assert.match(styles, new RegExp(`w:styleId="${id}"><w:name w:val="${name}"/>[\\s\\S]*?<w:outlineLvl w:val="${level}"/>`));
  }
  assert.match(styles, /w:styleId="Quote"><w:name w:val="Quote"\/>/);
});

test('OpenDocument says each heading’s depth, with a size of its own, and where raised letters sit', async () => {
  const file = await exported('odt');
  const content = entry(file, 'content.xml');
  for (let level = 1; level <= 6; level += 1) {
    assert.ok(content.includes(`<text:h text:style-name="Subhead${level}" text:outline-level="${level + 2}">Depth ${level} `), `Heading ${level}`);
    assert.match(entry(file, 'styles.xml'), new RegExp(`style:name="Subhead${level}" style:family="paragraph" style:parent-style-name="Subhead"><style:text-properties fo:font-size="[0-9.]+pt"`));
  }
  const lookOf = (word) => {
    const name = new RegExp(`<text:span text:style-name="([^"]+)">${word}</text:span>`).exec(content)[1];
    return new RegExp(`style:name="${name}" style:family="text"><style:text-properties ([^>]*)/>`).exec(content)[1];
  };
  assert.equal(lookOf('lined'), 'style:text-underline-style="solid"');
  assert.equal(lookOf('struck'), 'style:text-line-through-style="solid"');
  assert.equal(lookOf('lowered'), 'style:text-position="sub 58%"');
  assert.equal(lookOf('raised'), 'style:text-position="super 58%"');
  assert.ok(content.includes('<text:p text:style-name="Quote">Quoted first.</text:p><text:p text:style-name="Quote">Quoted second.</text:p>'));
});

test('rich text marks the letters, says each heading’s depth, and prints none too small to read', async () => {
  const text = read(await exported('rtf'));
  assert.match(text, /\{\\ul lined\}/);
  assert.match(text, /\{\\strike struck\}/);
  assert.match(text, /\{\\sub lowered\}/);
  assert.match(text, /\{\\super raised\}/);
  const lines = [1, 2, 3, 4, 5, 6].map((level) => new RegExp(`\\\\outlinelevel(\\d)\\\\sb240\\\\sa120\\\\b\\\\fs(\\d+) Depth ${level} `).exec(text));
  assert.deepEqual(lines.map((line) => Number(line[1])), [2, 3, 4, 5, 6, 7]);
  assert.deepEqual(lines.map((line) => Number(line[2])), [32, 28, 26, 24, 22, 20]);
});

test('the app’s own XML names every letter style and gives each heading’s level', async () => {
  const text = read(await exported('xml'));
  for (const [word, marks] of MARKED) {
    const style = new RegExp(`<span style="([^"]+)">${word}</span>`).exec(text)[1].split(' ').sort();
    assert.deepEqual(style, marks, word);
  }
  for (let level = 1; level <= 6; level += 1) assert.match(text, new RegExp(`<heading level="${level}">Depth ${level} `));
});

// Files put the book's and the chapter's titles above a chapter's headings, so what's read back from one of ours is two levels down:
// Heading 1 comes back as Heading 3, and Heading 4 to 6 as Heading 6.
for (const format of ['md', 'html', 'docx', 'epub', 'odt', 'rtf']) {
  test(`importing ${format} brings back every letter style, the headings as headings, and (except from rich text) the quote`, async () => {
    const blocks = await reimported(format);
    for (const [word, marks] of MARKED) assert.deepEqual(marksOn(blocks, word), marks, word);
    for (let level = 1; level <= 6; level += 1) {
      const found = allBlocks(blocks).find(({ block }) => words(block).startsWith(`Depth ${level} `));
      assert.equal(found.block.type, 'heading', `Heading ${level} is still a heading`);
      assert.equal(found.block.attrs.level, Math.min(6, level + 2), `Heading ${level}`);
      assert.deepEqual(marksOn([found.block], `under${level}`), ['underline'], `the underline in Heading ${level}`);
    }
    // The app's rich text reader doesn't read indents, so a quote comes back from it as ordinary paragraphs, as it did before.
    for (const line of ['Quoted first.', 'Quoted second.']) {
      assert.equal(allBlocks(blocks).find(({ block }) => words(block) === line).quoted, format !== 'rtf', line);
    }
    if (format !== 'rtf') assert.equal(blocks.filter((block) => block.type === 'blockquote').length, 1, 'one quote, not two');
  });
}

test('a Word file’s own six headings come in as Heading 1 to 6, and anything deeper as Heading 6', async () => {
  const file = path.join(tempDir(), 'theirs.docx');
  const document = new docx.Document({
    styles: { paragraphStyles: [{ id: 'Heading7', name: 'heading 7', basedOn: 'Normal', paragraph: { outlineLevel: 6 } }] },
    sections: [{
      children: [
        ...[1, 2, 3, 4, 5, 6].map((level) => new docx.Paragraph({ heading: docx.HeadingLevel[`HEADING_${level}`], children: [new docx.TextRun(`Word ${level}`)] })),
        new docx.Paragraph({ style: 'Heading7', children: [new docx.TextRun('Word 7')] }),
      ],
    }],
  });
  fs.writeFileSync(file, await docx.Packer.toBuffer(document));
  const source = await readSource(file);
  const [section] = splitBlocks(source.blocks, 'none', 'Theirs');
  // Kept as one chapter, the first heading is its title.
  assert.equal(section.title, 'Word 1');
  assert.deepEqual(section.blocks.map((block) => [words(block), block.attrs.level]), [['Word 2', 2], ['Word 3', 3], ['Word 4', 4], ['Word 5', 5], ['Word 6', 6], ['Word 7', 6]]);
});

test('a heading inside a quote or a list line keeps its words, as a paragraph', async () => {
  const { blocks } = htmlToBlocks('<blockquote><h4 style="text-align: center">Quoted heading</h4><p>After it.</p></blockquote><ul><li><h2>Listed heading</h2></li></ul>');
  assert.deepEqual(blocks[0].content.map((block) => [block.type, words(block)]), [['paragraph', 'Quoted heading'], ['paragraph', 'After it.']]);
  assert.equal(blocks[0].content[0].attrs.textAlign, 'center');
  assert.deepEqual(blocks[1].content[0].content.map((block) => [block.type, words(block)]), [['paragraph', 'Listed heading']]);

  const file = path.join(tempDir(), 'listed.odt');
  const xml = '<office:document-content xmlns:office="o" xmlns:text="t" xmlns:style="s" xmlns:fo="f"><office:body><office:text><text:list><text:list-item><text:h text:outline-level="2">Listed in OpenDocument</text:h></text:list-item></text:list></office:text></office:body></office:document-content>';
  fs.writeFileSync(file, Buffer.from(zipSync({ 'content.xml': strToU8(xml) })));
  const source = await readSource(file);
  assert.deepEqual(source.blocks[0].content[0].content.map((block) => [block.type, words(block)]), [['paragraph', 'Listed in OpenDocument']]);
});

test('raised and lowered letters said in a style are read, and words are never both', () => {
  const { blocks } = htmlToBlocks('<p><span style="vertical-align: super">up</span> <span style="vertical-align:sub">down</span> <sup><sub>inner</sub></sup> <span style="vertical-align: baseline">level</span></p>');
  assert.deepEqual(marksOn(blocks, 'up'), ['superscript']);
  assert.deepEqual(marksOn(blocks, 'down'), ['subscript']);
  assert.deepEqual(marksOn(blocks, 'inner'), ['subscript']);
  assert.ok(!(blocks[0].content.find((node) => node.text.includes('level')).marks), 'words on the line have no mark');
});

test('rich text from another program: raised letters end where it says, and a heading is known by its outline level', () => {
  const source = '{\\rtf1\\ansi{\\stylesheet{\\outlinelevel0 heading 1;}}{\\pard\\outlinelevel3\\b\\fs22 A fourth\\par}\\pard x{\\super 2} y\\sub 3\\nosupersub  z\\par\\pard\\outlinelevel9 Body words\\par}';
  const { blocks } = parseRtf(Buffer.from(source, 'latin1'));
  assert.deepEqual(blocks.map((block) => [block.type, block.attrs?.level ?? null, words(block)]), [['heading', 4, 'A fourth'], ['paragraph', null, 'x2 y3 z'], ['paragraph', null, 'Body words']]);
  assert.deepEqual(marksOn(blocks, '2'), ['superscript']);
  assert.deepEqual(marksOn(blocks, '3'), ['subscript']);
});

test('read aloud reads Heading 4 to 6 as headings, and the marks change no words or counts', () => {
  const blocks = blocksOfDocument(DOCUMENT);
  for (let level = 1; level <= 6; level += 1) assert.equal(blocks.find((block) => block.text === `Depth ${level} under${level}`).heading, true, `Heading ${level}`);
  assert.equal(blocks.find((block) => block.text === 'Quoted first.').heading, false);
  const plain = JSON.parse(JSON.stringify(DOCUMENT), (key, value) => (key === 'marks' ? undefined : value));
  assert.equal(plainText(DOCUMENT), plainText(plain));
  assert.equal(countWords(plainText(DOCUMENT)), countWords(plainText(plain)));
});

test('a new mark or a deeper heading counts as a change, so checking a folder never writes over it without asking', () => {
  const one = (...content) => ({ type: 'doc', content });
  assert.notEqual(fingerprint(one(para(run('a', 'underline')))), fingerprint(one(para(run('a')))));
  assert.notEqual(fingerprint(one(para(run('a', 'superscript')))), fingerprint(one(para(run('a', 'subscript')))));
  assert.notEqual(fingerprint(one(heading(4, run('a')))), fingerprint(one(heading(3, run('a')))));
});

test('a record’s printed notes and Markdown carry the new letter styles', () => {
  const model = { books: [{ title: 'B', details: {}, sections: [{ type: 'chapter', title: 'C', document: { type: 'doc', content: [para(run('n', 'superscript'))] } }] }] };
  assert.match(toMarkdown(model), /<sup>n<\/sup>/);
});

test('the keys the page now uses for Heading 4 to 6 can’t be given to a command', () => {
  for (const level of [4, 5, 6]) {
    const result = checkKey(`CmdOrCtrl+Alt+${level}`, 'trash', {}, 'linux');
    assert.equal(result.ok, false);
    assert.match(result.reason, /is for headings/);
  }
});
