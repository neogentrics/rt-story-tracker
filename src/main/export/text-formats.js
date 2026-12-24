'use strict';
// The text-based formats: Markdown, plain text, HTML, XML and RTF. Each one walks the same saved document.
const { dataUrl, sizeIn } = require('./pictures');
const { onPaper, readableOn } = require('../../shared/colour');
const { plainText } = require('../../shared/text');
const { authorOf, copyrightLines, matterOf } = require('./model');

const FORMAT_VERSION = 1;
const hasMark = (node, type) => node.marks?.some((mark) => mark.type === type);

const escapeXml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A chapter's headings sit under the book's title and the chapter's, so a Heading 1 on the page is the third level in a file. Markdown
// and web pages stop at six, so Heading 4, 5 and 6 are all at the sixth there.
const outlineLevel = (node) => Math.min(6, node.attrs.level + 2);

// Markdown

const HTML_ONLY = [['underline', 'u'], ['subscript', 'sub'], ['superscript', 'sup']];

const escapeMarkdown = (text) => text.replace(/([\\`*_[\]])/g, '\\$1').replace(/^(\s*)([#>+-])(\s)/, '$1\\$2$3').replace(/^(\d+)\.(\s)/, '$1\\.$2');

function inlineMarkdown(nodes = []) {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '  \n';
      let text = escapeMarkdown(node.text ?? '');
      const lead = text.match(/^\s*/)[0];
      const tail = text.match(/\s*$/)[0];
      text = text.trim();
      if (!text) return lead;
      if (hasMark(node, 'strike')) text = `~~${text}~~`;
      if (hasMark(node, 'italic')) text = `*${text}*`;
      if (hasMark(node, 'bold')) text = `**${text}**`;
      // Markdown has no marks of its own for these, so they're written as the HTML tags it allows. They go round the rest, because
      // Markdown's own marks don't work right against a tag in the middle of a word.
      for (const [type, tag] of HTML_ONLY) if (hasMark(node, type)) text = `<${tag}>${text}</${tag}>`;
      return `${lead}${text}${tail}`;
    })
    .join('');
}

// A cell's paragraphs share its one line, and a bar in the words mustn't end the cell.
const cellMarkdown = (cell) => (cell.content ?? []).map((block) => inlineMarkdown(block.content).replace(/(?: {2}|\\)?\n/g, '<br>')).join('<br>').replace(/(?<!\\)\|/g, '\\|');

function tableMarkdown(node) {
  const rows = node.content.map((row) => row.content);
  const width = Math.max(...rows.map((cells) => cells.length));
  const line = (cells) => `| ${Array.from({ length: width }, (_, at) => cells[at] ?? '').join(' | ')} |`;
  // Markdown's tables always have a heading row. One with none here gets an empty one, which is dropped on the way back.
  const headed = rows[0].every((cell) => cell.type === 'tableHeader');
  return [line(headed ? rows[0].map(cellMarkdown) : []), line(Array(width).fill('---')), ...rows.slice(headed ? 1 : 0).map((cells) => line(cells.map(cellMarkdown)))].join('\n');
}

// In an export the picture itself goes in the line. Without its file, on the way to the Reader, the line says which one it is,
// so that it comes back to its place.
const pictureMarkdown = (node) => `![${escapeMarkdown(node.attrs.alt ?? '')}](${node.file ? dataUrl(node.file) : `rtst-picture:${node.attrs.attachment}`})`;
// A file beside the page where there is one, as in an e-book, and in the page otherwise.
const pictureHtml = (node) => `<figure class="picture"><img src="${node.file.beside ? node.file.href : dataUrl(node.file)}" alt="${escapeXml(node.attrs.alt ?? '')}"/></figure>`;
const pictureWords = (node) => `[Picture${node.attrs.alt ? `: ${node.attrs.alt}` : ''}]`;

function blockMarkdown(node, level = 0) {
  const indent = '  '.repeat(level);
  switch (node.type) {
    case 'picture':
      return pictureMarkdown(node);
    case 'table':
      return tableMarkdown(node);
    case 'heading':
      return `${'#'.repeat(outlineLevel(node))} ${inlineMarkdown(node.content)}`;
    case 'bulletList':
      return node.content.map((item) => `${indent}- ${itemMarkdown(item, level)}`).join('\n');
    case 'orderedList':
      return node.content.map((item, at) => `${indent}${at + 1}. ${itemMarkdown(item, level)}`).join('\n');
    case 'blockquote':
      return node.content.map((child) => blockMarkdown(child)).join('\n\n').replace(/^/gm, '> ');
    case 'horizontalRule':
      return '***';
    default:
      return inlineMarkdown(node.content);
  }
}

function itemMarkdown(item, level) {
  return item.content.map((child) => blockMarkdown(child, level + 1)).join('\n');
}

const documentMarkdown = (document) => (document.content ?? []).map((block) => blockMarkdown(block)).filter(Boolean).join('\n\n');

function frontMatter(book) {
  const value = (text) => `"${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const lines = [`title: ${value(book.title)}`];
  if (book.details.subtitle) lines.push(`subtitle: ${value(book.details.subtitle)}`);
  if (authorOf(book)) lines.push(`author: ${value(authorOf(book))}`);
  if (book.details.publisher) lines.push(`publisher: ${value(book.details.publisher)}`);
  if (book.details.language) lines.push(`language: ${value(book.details.language)}`);
  return `---\n${lines.join('\n')}\n---`;
}

function chapterMarkdown(section) {
  return `## ${escapeMarkdown(section.title)}\n\n${documentMarkdown(section.document)}`.trimEnd();
}

function toMarkdown(model) {
  return `${model.books
    .map((book) => {
      const parts = [frontMatter(book), `# ${escapeMarkdown(book.title)}`];
      for (const section of book.sections) {
        parts.push(section.type === 'part' ? `---\n\n# ${escapeMarkdown(section.title)}` : chapterMarkdown(section));
      }
      return parts.join('\n\n');
    })
    .join('\n\n')}\n`;
}

// Plain text

// A table's row is one line, with a tab between cells.
const blockText = (block) => (block.type === 'table'
  ? block.content.map((row) => row.content.map((cell) => plainText(cell).replace(/\n/g, ' ')).join('\t')).join('\n')
  : block.type === 'picture' ? pictureWords(block) : plainText(block).split('\n').join('\n\n'));

function toText(model) {
  const chunks = [];
  for (const book of model.books) {
    chunks.push(book.title.toUpperCase());
    if (authorOf(book)) chunks.push(`by ${authorOf(book)}`);
    for (const section of book.sections) {
      if (section.type === 'part') chunks.push(section.title.toUpperCase());
      else chunks.push(`${section.title}\n\n${(section.document.content ?? []).map(blockText).join('\n\n')}`);
    }
  }
  return `${chunks.join('\n\n\n')}\n`;
}

// HTML. The same writer feeds the web page, the EPUB and the print PDF, so it always writes tidy XHTML.

function inlineHtml(nodes = []) {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '<br/>';
      let html = escapeXml(node.text ?? '');
      if (hasMark(node, 'strike')) html = `<s>${html}</s>`;
      if (hasMark(node, 'underline')) html = `<u>${html}</u>`;
      if (hasMark(node, 'subscript')) html = `<sub>${html}</sub>`;
      if (hasMark(node, 'superscript')) html = `<sup>${html}</sup>`;
      if (hasMark(node, 'italic')) html = `<em>${html}</em>`;
      if (hasMark(node, 'bold')) html = `<strong>${html}</strong>`;
      // Colour goes on the outside, so an underline or a line through takes it too. Highlighted words are given black letters of their
      // own, so they can still be read where a reader shows the rest of the page dark.
      const { ink, fill } = onPaper(node);
      if (ink) html = `<span class="${fill ? 'ink on-highlight' : 'ink'}" style="color:${ink}">${html}</span>`;
      if (fill) html = `<span class="highlight" style="background-color:${fill};color:#000000">${html}</span>`;
      return html;
    })
    .join('');
}

const classes = (...names) => (names.some(Boolean) ? ` class="${names.filter(Boolean).join(' ')}"` : '');
const alignName = (node) => {
  const align = node.attrs?.textAlign;
  return align ? `align-${escapeXml(align)}` : '';
};
const alignClass = (node) => classes(alignName(node));

// Where the levels run out, a class still tells Heading 5 and 6 from Heading 4, so each can look its own.
function headingHtml(node) {
  const tag = `h${outlineLevel(node)}`;
  const beyond = node.attrs.level > 4 ? `level-${Number(node.attrs.level)}` : '';
  return `<${tag}${classes(beyond, alignName(node))}>${inlineHtml(node.content)}</${tag}>`;
}

// How a web page, an e-book and a print PDF tell the smaller headings apart.
const TABLE_STYLE = '.picture { margin: 1em 0; text-align: center; } .picture img { max-width: 100%; max-height: 85vh; height: auto; } table { width: 100%; border-collapse: collapse; margin: 1em 0; } th, td { border: 1px solid currentColor; padding: .3em .5em; text-align: left; vertical-align: top; } th p, td p { text-indent: 0 !important; margin: 0 !important; } .chapter td p, .chapter th p { text-align: left; }';
const SMALL_HEADINGS = 'h6.level-5 { font-style: italic; } h6.level-6 { font-weight: normal; font-style: italic; } sub, sup { line-height: 0; }';

const cellHtml = (cell) => {
  const tag = cell.type === 'tableHeader' ? 'th' : 'td';
  return `<${tag}>${(cell.content ?? []).map(blockHtml).join('')}</${tag}>`;
};

function blockHtml(node) {
  switch (node.type) {
    case 'picture':
      return pictureHtml(node);
    case 'table':
      return `<table>${node.content.map((row) => `<tr>${row.content.map(cellHtml).join('')}</tr>`).join('')}</table>`;
    case 'heading':
      return headingHtml(node);
    case 'bulletList':
      return `<ul>${node.content.map(itemHtml).join('')}</ul>`;
    case 'orderedList':
      return `<ol>${node.content.map(itemHtml).join('')}</ol>`;
    case 'blockquote':
      return `<blockquote>${node.content.map(blockHtml).join('')}</blockquote>`;
    case 'horizontalRule':
      return '<hr/>';
    default:
      return node.content?.length ? `<p${alignClass(node)}>${inlineHtml(node.content)}</p>` : `<p${alignClass(node)}> </p>`;
  }
}

function itemHtml(item) {
  return `<li>${item.content.map(blockHtml).join('')}</li>`;
}

const documentHtml = (document) => (document.content ?? []).map(blockHtml).join('\n');

const WEB_STYLE = `
  body { max-width: 40rem; margin: 3rem auto; padding: 0 1.25rem; font: 1.1rem/1.65 Georgia, serif; color: #222; }
  h1, h2 { line-height: 1.25; } h1 { font-size: 2.2rem; } nav ol { padding-left: 1.2rem; }
  h3 { font-size: 1.3em; } h4 { font-size: 1.15em; } h5 { font-size: 1.05em; } h6 { font-size: 1em; }
  ${SMALL_HEADINGS}
  ${TABLE_STYLE}
  section { margin-top: 3.5rem; } .align-center { text-align: center; } .align-right { text-align: right; } .align-justify { text-align: justify; }
  hr { width: 30%; margin: 2rem auto; border: 0; border-top: 1px solid #999; }
  @media (prefers-color-scheme: dark) { body { background: #1b1a20; color: #e9e6ef; } a { color: #b7a8ff; } }`;
const WEB_DARK_PAGE = '#1b1a20';

// The web page turns dark where the reader's device is. Letter colours chosen to be read on white are lightened for that. Highlighted
// words are black on their highlight either way.
function darkInks(body) {
  const inks = new Set([...body.matchAll(/<span class="ink" style="color:(#[0-9a-f]{6})">/g)].map((found) => found[1]));
  const rules = [...inks].map((ink) => `.ink:not(.on-highlight)[style="color:${ink}"] { color: ${readableOn(ink, [WEB_DARK_PAGE], 4.5)} !important; }`);
  return rules.length ? `\n  @media (prefers-color-scheme: dark) { ${rules.join(' ')} }` : '';
}

function toHtml(model) {
  let chapter = 0;
  const contents = [];
  const body = [];
  for (const book of model.books) {
    const matter = matterOf(book);
    body.push(`<header><h1>${escapeXml(book.title)}</h1>`);
    if (book.details.subtitle) body.push(`<p>${escapeXml(book.details.subtitle)}</p>`);
    if (authorOf(book)) body.push(`<p>${escapeXml(authorOf(book))}</p>`);
    body.push('</header>');
    for (const section of book.sections) {
      if (section.type === 'part') {
        body.push(`<h1>${escapeXml(section.title)}</h1>`);
        contents.push(`<li><b>${escapeXml(section.title)}</b></li>`);
      } else {
        chapter += 1;
        contents.push(`<li><a href="#chapter-${chapter}">${escapeXml(section.title)}</a></li>`);
        body.push(`<section id="chapter-${chapter}"><h2>${escapeXml(section.title)}</h2>\n${documentHtml(section.document)}</section>`);
      }
    }
    if (matter.aboutAuthor.length) {
      body.push(`<section><h2>About the Author</h2>${matter.aboutAuthor.map((line) => `<p>${escapeXml(line)}</p>`).join('')}</section>`);
    }
  }
  const nav = chapter > 1 ? `<nav aria-label="Contents"><h2>Contents</h2><ol>${contents.join('')}</ol></nav>` : '';
  return `<!DOCTYPE html>
<html lang="${escapeXml(model.books[0].language)}">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeXml(model.title)}</title><style>${WEB_STYLE}${darkInks(body.join('\n'))}</style></head>
<body>
${nav}
${body.join('\n')}
</body></html>
`;
}

// XML, in our own documented layout. See docs/design/file-types.md.

function inlineXml(nodes = []) {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '<br/>';
      const names = ['bold', 'italic', 'underline', 'strike', 'subscript', 'superscript'].filter((type) => hasMark(node, type));
      const text = escapeXml(node.text ?? '');
      const { ink, fill } = onPaper(node);
      const attributes = [
        names.length ? `style="${names.join(' ')}"` : '',
        ink ? `color="${ink}"` : '',
        fill ? `highlight="${fill}"` : '',
      ].filter(Boolean).join(' ');
      return attributes ? `<span ${attributes}>${text}</span>` : text;
    })
    .join('');
}

function blockXml(node) {
  const align = node.attrs?.textAlign && node.attrs.textAlign !== 'left' ? ` align="${escapeXml(node.attrs.textAlign)}"` : '';
  switch (node.type) {
    case 'picture':
      return `<picture name="${escapeXml(node.file?.name ?? '')}" description="${escapeXml(node.attrs.alt ?? '')}"/>`;
    case 'table':
      return `<table>${node.content
        .map((row) => `<row>${row.content.map((cell) => `<cell${cell.type === 'tableHeader' ? ' header="true"' : ''}>${(cell.content ?? []).map(blockXml).join('')}</cell>`).join('')}</row>`)
        .join('')}</table>`;
    case 'heading':
      return `<heading level="${node.attrs.level}"${align}>${inlineXml(node.content)}</heading>`;
    case 'bulletList':
    case 'orderedList':
      return `<list type="${node.type === 'orderedList' ? 'numbered' : 'bulleted'}">${node.content
        .map((item) => `<item>${item.content.map(blockXml).join('')}</item>`)
        .join('')}</list>`;
    case 'blockquote':
      return `<quote>${node.content.map(blockXml).join('')}</quote>`;
    case 'horizontalRule':
      return '<break/>';
    default:
      return `<p${align}>${inlineXml(node.content)}</p>`;
  }
}

function toXml(model) {
  const books = model.books.map((book) => {
    const details = Object.entries(book.details).map(([name, value]) => `    <detail name="${name}">${escapeXml(value)}</detail>`);
    const sections = [];
    let inPart = false;
    for (const section of book.sections) {
      if (section.type === 'part') {
        if (inPart) sections.push('    </part>');
        sections.push(`    <part id="${section.id}" title="${escapeXml(section.title)}">`);
        inPart = true;
      } else {
        const blocks = (section.document.content ?? []).map((block) => `      ${blockXml(block)}`);
        sections.push(`    <chapter id="${section.id}" title="${escapeXml(section.title)}">`, ...blocks, '    </chapter>');
      }
    }
    if (inPart) sections.push('    </part>');
    return [`  <book id="${book.id}" title="${escapeXml(book.title)}">`, ...details, ...sections, '  </book>'].join('\n');
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rtstory version="${FORMAT_VERSION}">\n${books.join('\n')}\n</rtstory>\n`;
}

// RTF

function escapeRtf(text) {
  let out = '';
  for (const character of text) {
    const code = character.codePointAt(0);
    if (character === '\\' || character === '{' || character === '}') out += `\\${character}`;
    else if (code < 128) out += character;
    else if (code < 0x10000) out += `\\u${code > 32767 ? code - 65536 : code}?`;
    else {
      const offset = code - 0x10000;
      for (const unit of [0xd800 + (offset >> 10), 0xdc00 + (offset & 1023)]) out += `\\u${unit - 65536}?`;
    }
  }
  return out;
}

// Headings 1 to 6 in half-points, none smaller than 10 pt.
const RTF_HEADING_SIZES = [32, 28, 26, 24, 22, 20];

// Rich text keeps its colours in a table at the top, and the words point at them by number. The first, empty one means "as usual".
const colourNumber = (palette, hex) => {
  if (!palette.includes(hex)) palette.push(hex);
  return palette.indexOf(hex) + 1;
};
const colourTable = (palette) => (palette.length
  ? `{\\colortbl;${palette.map((hex) => `\\red${parseInt(hex.slice(1, 3), 16)}\\green${parseInt(hex.slice(3, 5), 16)}\\blue${parseInt(hex.slice(5, 7), 16)};`).join('')}}`
  : '');

function inlineRtf(nodes = [], palette) {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '\\line ';
      let codes = '';
      if (hasMark(node, 'bold')) codes += '\\b';
      if (hasMark(node, 'italic')) codes += '\\i';
      if (hasMark(node, 'underline')) codes += '\\ul';
      if (hasMark(node, 'strike')) codes += '\\strike';
      if (hasMark(node, 'subscript')) codes += '\\sub';
      if (hasMark(node, 'superscript')) codes += '\\super';
      const { ink, fill } = onPaper(node);
      if (ink) codes += `\\cf${colourNumber(palette, ink)}`;
      else if (fill) codes += `\\cf${colourNumber(palette, '#000000')}`;
      // Shading rather than \\highlight, which in Word only has the highlighter's own colours.
      if (fill) codes += `\\chshdng0\\chcbpat${colourNumber(palette, fill)}\\cb${colourNumber(palette, fill)}`;
      const text = escapeRtf(node.text ?? '');
      return codes ? `{${codes} ${text}}` : text;
    })
    .join('');
}

// The picture's own bytes in hexadecimal, sized in twentieths of a point, no wider than about the text.
function pictureRtf(node) {
  const { file } = node;
  const { width, height } = sizeIn(file, 6);
  const kind = file.type === 'image/png' ? 'pngblip' : 'jpegblip';
  return `{\\pard\\qc {\\pict\\${kind}\\picw${file.width}\\pich${file.height}\\picwgoal${Math.round(width * 1440)}\\pichgoal${Math.round(height * 1440)}\n${file.data.toString('hex').replace(/.{128}/g, '$&\n')}}\\par}`;
}

// Ruled cells of one width across the page. 9000 is about the width of the text, in twentieths of a point.
function tableRtf(node, palette) {
  const width = Math.floor(9000 / Math.max(...node.content.map((row) => row.content.length)));
  const rule = '\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs';
  const rows = node.content.map((row) => {
    const edges = row.content.map((_, at) => `${rule}\\cellx${width * (at + 1)}`).join('');
    const cells = row.content.map((cell) => {
      const text = (cell.content ?? []).map((block) => inlineRtf(block.content, palette)).join('\\line ');
      return `\\pard\\intbl ${cell.type === 'tableHeader' ? `{\\b ${text}}` : text}\\cell`;
    });
    return `\\trowd\\trgaph108${edges}\n${cells.join('\n')}\n\\row`;
  });
  return `${rows.join('\n')}\n{\\pard\\par}`;
}

function blockRtf(node, palette, prefix = '') {
  const align = { center: '\\qc', right: '\\qr', justify: '\\qj' }[node.attrs?.textAlign] ?? '';
  switch (node.type) {
    case 'picture':
      return pictureRtf(node);
    case 'table':
      return tableRtf(node, palette);
    case 'heading':
      // The outline level is what says it's a heading, and how deep. It counts from nought, under the book's and the chapter's.
      return `{\\pard${align}\\outlinelevel${node.attrs.level + 1}\\sb240\\sa120\\b\\fs${RTF_HEADING_SIZES[node.attrs.level - 1]} ${inlineRtf(node.content, palette)}\\par}`;
    case 'bulletList':
      return node.content.map((item) => item.content.map((child) => blockRtf(child, palette, '\\bullet\\tab ')).join('\n')).join('\n');
    case 'orderedList':
      return node.content.map((item, at) => item.content.map((child) => blockRtf(child, palette, `${at + 1}.\\tab `)).join('\n')).join('\n');
    case 'blockquote':
      return node.content.map((child) => `{\\li720\\ri720 ${blockRtf(child, palette)}}`).join('\n');
    case 'horizontalRule':
      return '{\\pard\\qc * * *\\par}';
    default:
      return `{\\pard${align}\\sa160 ${prefix}${inlineRtf(node.content, palette)}\\par}`;
  }
}

function toRtf(model) {
  const body = [];
  const palette = [];
  for (const book of model.books) {
    body.push(`{\\pard\\qc\\sb2400\\b\\fs56 ${escapeRtf(book.title)}\\par}`);
    if (authorOf(book)) body.push(`{\\pard\\qc\\sb240\\fs32 ${escapeRtf(authorOf(book))}\\par}`);
    for (const line of copyrightLines(book, model.year)) body.push(`{\\pard\\qc\\fs20 ${escapeRtf(line)}\\par}`);
    for (const section of book.sections) {
      if (section.type === 'part') {
        body.push(`{\\pard\\page\\qc\\sb2400\\b\\fs44 ${escapeRtf(section.title)}\\par}`);
      } else {
        body.push(`{\\pard\\page\\qc\\sa480\\b\\fs40 ${escapeRtf(section.title)}\\par}`);
        body.push(...(section.document.content ?? []).map((block) => blockRtf(block, palette)));
      }
    }
  }
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\froman Georgia;}}${colourTable(palette)}\\uc1\\f0\\fs24\n${body.join('\n')}\n}\n`;
}

module.exports = { blockMarkdown, SMALL_HEADINGS, TABLE_STYLE, blockHtml, documentHtml, documentMarkdown, escapeXml, inlineHtml, toHtml, toMarkdown, toRtf, toText, toXml };
