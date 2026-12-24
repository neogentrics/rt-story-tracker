// A picture in a chapter. The page keeps which of the project's files it is, never the picture itself, so it stays encrypted
// with the rest and a chapter stays small.
import { Node, mergeAttributes } from '@tiptap/core';
import { el } from './dom.js';

export const Picture = Node.create({
  name: 'picture',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      attachment: { default: null, parseHTML: (element) => element.getAttribute('data-attachment'), renderHTML: (attributes) => ({ 'data-attachment': attributes.attachment }) },
      alt: { default: '' },
    };
  },
  // Only a picture copied from a page of this app. One from a web page has no file here to stand for it.
  parseHTML() {
    return [{ tag: 'img[data-attachment]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes)];
  },
  addNodeView() {
    return ({ node }) => {
      const image = el('img', { alt: node.attrs.alt });
      const root = el('figure', { class: 'picture' }, image);
      window.storyTracker
        .previewAttachment(node.attrs.attachment)
        .then((url) => {
          if (url) image.src = url;
          else root.replaceChildren(el('p', { class: 'picture-gone' }, node.attrs.alt ? `A picture too big to show: ${node.attrs.alt}` : 'A picture too big to show'));
        })
        .catch(() => root.replaceChildren(el('p', { class: 'picture-gone' }, 'This picture is no longer among the project’s files.')));
      return { dom: root };
    };
  },
});
