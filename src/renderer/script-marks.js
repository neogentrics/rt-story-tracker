// Superscript and subscript. Words are one or the other, never both, so putting one on takes the other off.
import { Mark } from '@tiptap/core';

const script = (name, tag, place) => Mark.create({
  name,
  excludes: 'superscript subscript',
  parseHTML: () => [{ tag }, { style: 'vertical-align', getAttrs: (value) => (value === place ? null : false) }],
  renderHTML: () => [tag, 0],
});

export const Superscript = script('superscript', 'sup', 'super');
export const Subscript = script('subscript', 'sub', 'sub');
