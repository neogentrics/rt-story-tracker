'use strict';
// Word and OpenDocument. Both use the book's print layout, so a Word file can go to a printer too.
const docx = require('docx');
const { strFromU8, strToU8, unzipSync, zipSync } = require('fflate');
const { onPaper } = require('../../shared/colour');
const { TRIM_SIZES } = require('../../shared/details');
const { PAGE_FONTS } = require('../../shared/themes');
const { picturesOf, sizeIn } = require('./pictures');
const { authorOf, copyrightLines, matterOf } = require('./model');
const { escapeXml } = require('./text-formats');

const hasMark = (node, type) => node.marks?.some((mark) => mark.type === type);
const TWIPS = 1440;
const familyOf = (layout) => PAGE_FONTS[layout.pageFont].stack.split(',')[0].replace(/'/g, '').trim();

const ALIGN = { left: docx.AlignmentType.LEFT, center: docx.AlignmentType.CENTER, right: docx.AlignmentType.RIGHT, justify: docx.AlignmentType.JUSTIFIED };

function runs(nodes = []) {
  return nodes.map((node) => {
    if (node.type === 'hardBreak') return new docx.TextRun({ break: 1 });
    // Word's highlighter has a fixed set of colours, and the library would write any other without complaint, which Word doesn't
    // allow. So a highlight in any other colour is written as shading.
    const { ink, fill, highlighter } = onPaper(node);
    return new docx.TextRun({
      color: ink ? ink.slice(1) : undefined,
      highlight: highlighter ?? undefined,
      shading: fill && !highlighter ? { type: docx.ShadingType.CLEAR, color: 'auto', fill: fill.slice(1) } : undefined,
      text: node.text ?? '',
      bold: hasMark(node, 'bold') || undefined,
      italics: hasMark(node, 'italic') || undefined,
      underline: hasMark(node, 'underline') ? {} : undefined,
      strike: hasMark(node, 'strike') || undefined,
      subScript: hasMark(node, 'subscript') || undefined,
      superScript: hasMark(node, 'superscript') || undefined,
    });
  });
}

// A chapter's headings sit under the part (Heading 1) and the chapter title (Heading 2), so a Heading 1 on the page is Word's
// Heading 3. The library names Word's first six. The last two are styles of our own, under Word's names for them.
const wordHeading = (level) => (level <= 4
  ? { heading: [docx.HeadingLevel.HEADING_3, docx.HeadingLevel.HEADING_4, docx.HeadingLevel.HEADING_5, docx.HeadingLevel.HEADING_6][level - 1] }
  : { style: `Heading${level + 2}` });
const QUOTE_INDENT = 720;

// A heading cell's words are bold.
const bolded = (block) => ({ ...block, content: (block.content ?? []).map((node) => (node.type === 'text' ? { ...node, marks: [...(node.marks ?? []), { type: 'bold' }] } : node)) });
const cellBlocks = (cell) => (cell.type === 'tableHeader' ? (cell.content ?? []).map(bolded) : cell.content ?? []);
const widest = (table) => Math.max(...table.content.map((row) => row.content.length));

// An empty paragraph follows, so two tables don't run together and a chapter never ends on one.
function wordTable(node) {
  return [
    new docx.Table({
      width: { size: 100, type: docx.WidthType.PERCENTAGE },
      rows: node.content.map((row) => new docx.TableRow({
        tableHeader: row.content.every((cell) => cell.type === 'tableHeader') || undefined,
        children: row.content.map((cell) => new docx.TableCell({
          children: cellBlocks(cell).map((block) => new docx.Paragraph({ alignment: ALIGN[block.attrs?.textAlign], indent: { firstLine: 0 }, children: runs(block.content) })),
        })),
      })),
    }),
    new docx.Paragraph({}),
  ];
}

function blocks(node, options = {}) {
  const align = ALIGN[node.attrs?.textAlign];
  switch (node.type) {
    case 'picture': {
      const { width, height } = sizeIn(node.file, options.widest ?? 4.3);
      return [new docx.Paragraph({
        alignment: docx.AlignmentType.CENTER,
        indent: { firstLine: 0 },
        children: [new docx.ImageRun({ type: node.file.extension === 'png' ? 'png' : 'jpg', data: node.file.data, transformation: { width: Math.round(width * 96), height: Math.round(height * 96) }, altText: { title: node.attrs.alt || node.file.name, description: node.attrs.alt || '', name: node.file.name } })],
      })];
    }
    case 'table':
      return wordTable(node);
    case 'heading':
      return [new docx.Paragraph({ ...wordHeading(node.attrs.level), alignment: align, children: runs(node.content) })];
    case 'bulletList':
      return node.content.flatMap((item) => item.content.flatMap((child) => blocks(child, { bullet: { level: 0 } })));
    case 'orderedList':
      return node.content.flatMap((item) => item.content.flatMap((child) => blocks(child, { numbering: { reference: 'numbers', level: 0 } })));
    case 'blockquote':
      // Word's own name for a quote, so Word shows it as one, and importing the file brings it back as one.
      return node.content.flatMap((child) => blocks(child, { style: 'Quote' }));
    case 'horizontalRule':
      return [new docx.Paragraph({ alignment: docx.AlignmentType.CENTER, children: [new docx.TextRun('* * *')] })];
    default:
      return [new docx.Paragraph({ alignment: align, children: runs(node.content), ...options })];
  }
}

const centred = (text, extra = {}) => new docx.Paragraph({ alignment: docx.AlignmentType.CENTER, ...extra, children: [new docx.TextRun({ text, ...extra.run })] });

function titlePages(book, year) {
  const pages = [
    centred(book.title, { spacing: { before: 2800, after: 240 }, run: { size: 56, bold: true } }),
  ];
  if (book.details.subtitle) pages.push(centred(book.details.subtitle, { run: { size: 30 } }));
  if (authorOf(book)) pages.push(centred(authorOf(book), { spacing: { before: 480 }, run: { size: 32 } }));
  if (book.details.publisher) pages.push(centred(book.details.publisher, { spacing: { before: 1800 } }));
  const isbn = book.details.isbnPrint ? [`ISBN ${book.details.isbnPrint}`] : [];
  [...copyrightLines(book, year), ...isbn].forEach((line, at) => {
    pages.push(centred(line, { pageBreakBefore: at === 0, spacing: at === 0 ? { before: 3600 } : undefined, run: { size: 20 } }));
  });
  const { dedication } = matterOf(book);
  dedication.forEach((line, at) => {
    pages.push(centred(line, { pageBreakBefore: at === 0, spacing: at === 0 ? { before: 3200 } : undefined, run: { italics: true } }));
  });
  return pages;
}

function backPages(book) {
  const matter = matterOf(book);
  const heading = (text) => new docx.Paragraph({ heading: docx.HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new docx.TextRun(text)] });
  const section = (title, lines) => (lines.length ? [heading(title), ...lines.map((line) => new docx.Paragraph({ children: [new docx.TextRun(line)] }))] : []);
  return [
    ...section('Acknowledgements', matter.acknowledgements),
    ...section('About the Author', matter.aboutAuthor),
    ...section(authorOf(book) ? `Also by ${authorOf(book)}` : 'Also by This Author', matter.alsoBy),
    ...section('Stay Connected', matter.connect),
  ];
}

function bookBody(book, year, layout, single) {
  const children = single ? [] : titlePages(book, year);
  if (!single && layout.contents) {
    children.push(new docx.Paragraph({ pageBreakBefore: true, alignment: docx.AlignmentType.CENTER, children: [new docx.TextRun({ text: 'Contents', bold: true, size: 32 })] }));
    children.push(new docx.TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-2' }));
  }
  for (const section of book.sections) {
    if (section.type === 'part') {
      children.push(new docx.Paragraph({ heading: docx.HeadingLevel.HEADING_1, pageBreakBefore: true, alignment: docx.AlignmentType.CENTER, spacing: { before: 2800 }, children: [new docx.TextRun(section.title)] }));
    } else {
      children.push(new docx.Paragraph({ heading: docx.HeadingLevel.HEADING_2, pageBreakBefore: !single || children.length > 0, alignment: docx.AlignmentType.CENTER, spacing: { before: 1200, after: 480 }, children: [new docx.TextRun(section.title)] }));
      children.push(...(section.document.content ?? []).flatMap((block) => blocks(block)));
    }
  }
  if (!single) children.push(...backPages(book));
  return children;
}

function pageFooter(layout) {
  if (!layout.pageNumbers) return {};
  const number = new docx.Footer({ children: [new docx.Paragraph({ alignment: docx.AlignmentType.CENTER, children: [new docx.TextRun({ children: [docx.PageNumber.CURRENT] })] })] });
  return { footers: { default: number, even: number } };
}

function pageHeaders(book, layout) {
  if (!layout.runningHeaders) return {};
  const line = (text) => new docx.Header({ children: [new docx.Paragraph({ alignment: docx.AlignmentType.CENTER, children: [new docx.TextRun({ text, size: 18 })] })] });
  return { headers: { default: line(book.title), even: line(authorOf(book) || book.title) } };
}

function gutterFor(pages) {
  if (pages <= 150) return 0.375;
  if (pages <= 300) return 0.5;
  if (pages <= 500) return 0.625;
  if (pages <= 700) return 0.75;
  return 0.875;
}

// Word has a switch for facing pages that the library doesn't write, so it's set in the finished file.
function withMirroredMargins(buffer) {
  const files = unzipSync(new Uint8Array(buffer));
  const settings = strFromU8(files['word/settings.xml']);
  files['word/settings.xml'] = strToU8(settings.replace(/(<w:settings[^>]*>)/, '$1<w:mirrorMargins/>'));
  return Buffer.from(zipSync(files));
}

async function toDocx(model, layout) {
  const trim = TRIM_SIZES[layout.trim];
  // One chapter on its own gets no title page, and the list of sources it cites doesn't make it more.
  const single = model.books.length === 1 && model.books[0].sections.filter((section) => !section.references).length === 1;
  const sections = model.books.map((book) => ({
    properties: {
      titlePage: !single,
      page: {
        size: { width: trim.width * TWIPS, height: trim.height * TWIPS },
        margin: { top: 0.9 * TWIPS, bottom: 0.9 * TWIPS, left: 0.6 * TWIPS, right: 0.6 * TWIPS, gutter: gutterFor(300) * TWIPS, header: 0.4 * TWIPS, footer: 0.4 * TWIPS },
      },
    },
    ...pageFooter(layout),
    ...pageHeaders(book, layout),
    children: bookBody(book, model.year, layout, single),
  }));
  const [first] = model.books;
  const document = new docx.Document({
    title: first.title,
    creator: authorOf(first) || 'RT Story Tracker',
    description: first.details.description,
    evenAndOddHeaderAndFooters: true,
    features: { updateFields: !single && layout.contents },
    numbering: { config: [{ reference: 'numbers', levels: [{ level: 0, format: docx.LevelFormat.DECIMAL, text: '%1.', alignment: docx.AlignmentType.START }] }] },
    styles: {
      default: {
        document: { run: { font: familyOf(layout), size: layout.fontSize * 2 }, paragraph: { spacing: { line: Math.round(layout.lineHeight * 240), after: 120 } } },
        heading1: { run: { font: familyOf(layout), size: 40, bold: true }, paragraph: { spacing: { after: 240 } } },
        heading2: { run: { font: familyOf(layout), size: 34, bold: true } },
        heading3: { run: { font: familyOf(layout), size: 28, bold: true } },
        heading4: { run: { font: familyOf(layout), size: 26, bold: true } },
        heading5: { run: { font: familyOf(layout), size: 24, bold: true } },
        heading6: { run: { font: familyOf(layout), size: 22, bold: true } },
      },
      paragraphStyles: [
        ...[[7, { italics: true, bold: true }], [8, { italics: true }]].map(([number, look]) => ({
          id: `Heading${number}`,
          name: `heading ${number}`,
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          paragraph: { outlineLevel: number - 1 },
          run: { font: familyOf(layout), size: 22, ...look },
        })),
        { id: 'Quote', name: 'Quote', basedOn: 'Normal', next: 'Normal', quickFormat: true, paragraph: { indent: { left: QUOTE_INDENT, right: QUOTE_INDENT } } },
      ],
    },
    sections,
  });
  return withMirroredMargins(await docx.Packer.toBuffer(document));
}

// OpenDocument

const ODT_ALIGNED = { center: 'Centre', right: 'Right', justify: 'Justify' };
const odtStyle = (node) => ({ center: 'Centre', right: 'Right', justify: 'Justify' }[node.attrs?.textAlign] ?? 'Body');

// Each mix of bold, italic, colour and the rest that's used gets a style of its own, named for what's in it.
function spanStyle(node) {
  const letters = [['bold', 'B'], ['italic', 'I'], ['underline', 'U'], ['strike', 'S'], ['subscript', 'D'], ['superscript', 'P']].filter(([type]) => hasMark(node, type)).map(([, letter]) => letter).join('');
  const { ink, fill } = onPaper(node);
  // Highlighted words with no colour of their own are black, whatever the page is shown on.
  const color = ink ?? (fill ? '#000000' : null);
  if (!letters && !color) return null;
  const name = `T${letters}${color ? `-c${color.slice(1)}` : ''}${fill ? `-h${fill.slice(1)}` : ''}`;
  const properties = [
    letters.includes('B') ? 'fo:font-weight="bold"' : '',
    letters.includes('I') ? 'fo:font-style="italic"' : '',
    letters.includes('U') ? 'style:text-underline-style="solid"' : '',
    letters.includes('S') ? 'style:text-line-through-style="solid"' : '',
    letters.includes('D') ? 'style:text-position="sub 58%"' : '',
    letters.includes('P') ? 'style:text-position="super 58%"' : '',
    color ? `fo:color="${color}"` : '',
    fill ? `fo:background-color="${fill}"` : '',
  ].filter(Boolean).join(' ');
  return { name, properties };
}

function odtInline(nodes = [], styles) {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '<text:line-break/>';
      const style = spanStyle(node);
      const text = escapeXml(node.text ?? '');
      if (!style) return text;
      styles.set(style.name, style.properties);
      return `<text:span text:style-name="${style.name}">${text}</text:span>`;
    })
    .join('');
}

function odtBlock(node, styles) {
  const inside = (child) => odtBlock(child, styles);
  switch (node.type) {
    case 'picture': {
      const { width, height } = sizeIn(node.file, 4.3);
      return `<text:p text:style-name="Centre"><draw:frame text:anchor-type="as-char" svg:width="${width.toFixed(3)}in" svg:height="${height.toFixed(3)}in"><draw:image xlink:href="Pictures/${node.file.href}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/><svg:title>${escapeXml(node.attrs.alt || node.file.name)}</svg:title></draw:frame></text:p>`;
    }
    case 'table':
      return `<table:table><table:table-column table:number-columns-repeated="${widest(node)}"/>${node.content
        .map((row) => `<table:table-row>${row.content
          .map((cell) => `<table:table-cell table:style-name="Cell" office:value-type="string">${cellBlocks(cell).map(inside).join('').replaceAll('text:style-name="Body"', 'text:style-name="CellText"')}</table:table-cell>`)
          .join('')}</table:table-row>`)
        .join('')}</table:table><text:p text:style-name="Body"/>`;
    case 'heading':
      return `<text:h text:style-name="Subhead${Number(node.attrs.level)}${ODT_ALIGNED[node.attrs.textAlign] ?? ''}" text:outline-level="${node.attrs.level + 2}">${odtInline(node.content, styles)}</text:h>`;
    case 'bulletList':
    case 'orderedList':
      return `<text:list text:style-name="${node.type === 'orderedList' ? 'Numbers' : 'Bullets'}">${node.content
        .map((item) => `<text:list-item>${item.content.map(inside).join('')}</text:list-item>`)
        .join('')}</text:list>`;
    case 'blockquote':
      return node.content.map(inside).join('').replaceAll('text:style-name="Body"', 'text:style-name="Quote"');
    case 'horizontalRule':
      return '<text:p text:style-name="Centre">* * *</text:p>';
    default:
      return `<text:p text:style-name="${odtStyle(node)}">${odtInline(node.content, styles)}</text:p>`;
  }
}

function odtContent(model) {
  const body = [];
  const styles = new Map();
  for (const book of model.books) {
    const line = (text, style) => `<text:p text:style-name="${style}">${escapeXml(text)}</text:p>`;
    body.push(line(book.title, 'BookTitle'));
    if (book.details.subtitle) body.push(line(book.details.subtitle, 'Centre'));
    if (authorOf(book)) body.push(line(authorOf(book), 'Centre'));
    copyrightLines(book, model.year).forEach((text, at) => body.push(line(text, at === 0 ? 'CentreBreak' : 'Centre')));
    for (const section of book.sections) {
      if (section.type === 'part') {
        body.push(`<text:h text:style-name="PartHead" text:outline-level="1">${escapeXml(section.title)}</text:h>`);
      } else {
        body.push(`<text:h text:style-name="ChapterHead" text:outline-level="2">${escapeXml(section.title)}</text:h>`);
        body.push(...(section.document.content ?? []).map((block) => odtBlock(block, styles)));
      }
    }
    const matter = matterOf(book);
    if (matter.aboutAuthor.length) {
      body.push('<text:h text:style-name="ChapterHead" text:outline-level="2">About the Author</text:h>');
      body.push(...matter.aboutAuthor.map((text) => line(text, 'Body')));
    }
  }
  const spans = [...styles]
    .map(([name, properties]) => `<style:style style:name="${name}" style:family="text"><style:text-properties ${properties}/></style:style>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3">
<office:automatic-styles>${spans}
<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #000000" fo:padding="0.04in"/></style:style>
<text:list-style style:name="Bullets"><text:list-level-style-bullet text:level="1" text:bullet-char="•"><style:list-level-properties text:space-before="0.25in" text:min-label-width="0.25in"/></text:list-level-style-bullet></text:list-style>
<text:list-style style:name="Numbers"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."><style:list-level-properties text:space-before="0.25in" text:min-label-width="0.25in"/></text:list-level-style-number></text:list-style>
</office:automatic-styles>
<office:body><office:text>${body.join('\n')}</office:text></office:body>
</office:document-content>
`;
}

// How big each of Heading 1 to 6 is beside the words round it, and whether it leans.
const ODT_HEADINGS = [[1.5], [1.3], [1.15], [1.05], [1, true], [0.95, true]];

function odtStyles(layout) {
  const trim = TRIM_SIZES[layout.trim];
  const font = escapeXml(familyOf(layout));
  const paragraph = (name, properties, text = '') =>
    `<style:style style:name="${name}" style:family="paragraph"><style:paragraph-properties ${properties}/><style:text-properties ${text}/></style:style>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3">
<office:styles>
<style:style style:name="CellText" style:family="paragraph" style:parent-style-name="Body"><style:paragraph-properties fo:text-indent="0in" fo:text-align="start"/></style:style>
<style:default-style style:family="paragraph"><style:paragraph-properties fo:line-height="${Math.round(layout.lineHeight * 100)}%"/><style:text-properties fo:font-family="${font}" fo:font-size="${layout.fontSize}pt"/></style:default-style>
${paragraph('Body', 'fo:margin-bottom="0.08in"')}
${paragraph('Centre', 'fo:text-align="center"')}
${paragraph('CentreBreak', 'fo:text-align="center" fo:break-before="page" fo:margin-top="2in"')}
${paragraph('Right', 'fo:text-align="end"')}
${paragraph('Justify', 'fo:text-align="justify"')}
${paragraph('Quote', 'fo:margin-left="0.4in" fo:margin-right="0.4in"')}
${paragraph('BookTitle', 'fo:text-align="center" fo:margin-top="2in"', 'fo:font-size="28pt" fo:font-weight="bold"')}
${paragraph('PartHead', 'fo:text-align="center" fo:break-before="page" fo:margin-top="2in"', 'fo:font-size="22pt" fo:font-weight="bold"')}
${paragraph('ChapterHead', 'fo:text-align="center" fo:break-before="page" fo:margin-bottom="0.3in"', 'fo:font-size="18pt" fo:font-weight="bold"')}
${paragraph('Subhead', 'fo:margin-top="0.15in" fo:margin-bottom="0.08in"', 'fo:font-weight="bold"')}
${ODT_HEADINGS.map(([size, italic], at) => `<style:style style:name="Subhead${at + 1}" style:family="paragraph" style:parent-style-name="Subhead"><style:text-properties fo:font-size="${Math.round(layout.fontSize * size * 10) / 10}pt"${italic ? ' fo:font-style="italic"' : ''}/></style:style>`).join('\n')}
${ODT_HEADINGS.flatMap((_, at) => [['Centre', 'center'], ['Right', 'end'], ['Justify', 'justify']].map(([name, value]) => `<style:style style:name="Subhead${at + 1}${name}" style:family="paragraph" style:parent-style-name="Subhead${at + 1}"><style:paragraph-properties fo:text-align="${value}"/></style:style>`)).join('\n')}
</office:styles>
<office:automatic-styles><style:page-layout style:name="Page"><style:page-layout-properties fo:page-width="${trim.width}in" fo:page-height="${trim.height}in" fo:margin-top="0.9in" fo:margin-bottom="0.9in" fo:margin-left="0.9in" fo:margin-right="0.7in"/></style:page-layout></office:automatic-styles>
<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="Page"/></office:master-styles>
</office:document-styles>
`;
}

function odtMeta(model) {
  const [book] = model.books;
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.3">
<office:meta><dc:title>${escapeXml(book.title)}</dc:title><dc:creator>${escapeXml(authorOf(book))}</dc:creator><dc:date>${model.generated.toISOString()}</dc:date><meta:generator>RT Story Tracker</meta:generator></office:meta>
</office:document-meta>
`;
}

const ODT_MANIFEST = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>
<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
</manifest:manifest>
`;

function toOdt(model, layout) {
  const pictures = model.books.flatMap(picturesOf);
  const listed = pictures.map((picture) => `<manifest:file-entry manifest:full-path="Pictures/${picture.href}" manifest:media-type="${picture.type}"/>\n`).join('');
  return Buffer.from(
    zipSync(
      {
        mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
        'content.xml': strToU8(odtContent(model)),
        'styles.xml': strToU8(odtStyles(layout)),
        'meta.xml': strToU8(odtMeta(model)),
        'META-INF/manifest.xml': strToU8(ODT_MANIFEST.replace('</manifest:manifest>', `${listed}</manifest:manifest>`)),
        ...Object.fromEntries(pictures.map((picture) => [`Pictures/${picture.href}`, [new Uint8Array(picture.data), { level: 0 }]])),
      },
      { level: 6, mtime: model.generated },
    ),
  );
}

module.exports = { gutterFor, toDocx, toOdt };
