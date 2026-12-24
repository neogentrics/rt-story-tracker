'use strict';
// Pictures on a chapter's page. The page holds only which attachment each one is, so an export reads the files as it goes.
const { imageSize } = require('../import/formats');

// What every format here can hold.
const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg' };

// Gives each picture on a page its bytes and size. `held` is shared across a book, so a picture used twice has one name.
function withPictures(project, chapter, node, held = new Map()) {
  if (node.type === 'picture') {
    let file = held.get(node.attrs.attachment);
    if (!file) {
      let attached;
      let data;
      try {
        attached = project.attachment(node.attrs.attachment);
        data = project.attachments.readSync(attached.file);
      } catch {
        throw new Error(`A picture in “${chapter}” is no longer among the project’s files. Take it off the page, then export again.`);
      }
      const size = imageSize(data);
      if (!EXTENSIONS[attached.type] || !size) throw new Error(`A picture in “${chapter}” can’t be read. Take it off the page, then export again.`);
      const extension = EXTENSIONS[attached.type];
      file = { data, type: attached.type, extension, width: size.width, height: size.height, name: attached.name, href: `picture-${held.size + 1}.${extension}` };
      held.set(node.attrs.attachment, file);
    }
    return { ...node, file };
  }
  return node.content ? { ...node, content: node.content.map((child) => withPictures(project, chapter, child, held)) } : node;
}

// A picture keeps its own size unless the page is narrower or shorter, in inches, at 96 dots to the inch.
function sizeIn(file, widest, tallest = 7) {
  const scale = Math.min(1, widest / (file.width / 96), tallest / (file.height / 96));
  return { width: (file.width / 96) * scale, height: (file.height / 96) * scale };
}

const dataUrl = (file) => `data:${file.type};base64,${file.data.toString('base64')}`;

// The pictures of a book, once each.
function picturesOf(book) {
  const found = new Map();
  const walk = (node) => {
    if (node.file) found.set(node.file.href, node.file);
    node.content?.forEach(walk);
  };
  for (const section of book.sections) if (section.document) walk(section.document);
  return [...found.values()];
}

module.exports = { EXTENSIONS, dataUrl, picturesOf, sizeIn, withPictures };
