// The formatting buttons the chapter page and a record’s notes are made from, so both work the same way.
import { el } from './dom.js';
import { icon } from './icons.js';

const alignIcon = (lines) => {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  lines.forEach(([x1, x2], at) => {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    const y = 3 + at * 3.3;
    Object.entries({ x1, x2, y1: y, y2: y }).forEach(([name, value]) => line.setAttribute(name, value));
    icon.append(line);
  });
  return icon;
};

// A letter with a small one raised or lowered beside it.
const scriptFace = (tag) => () => el('span', { 'aria-hidden': 'true' }, 'x', el(tag, {}, '2'));

const letters = (label, mark, face, style) => ({
  label,
  face,
  class: style,
  run: (chain) => chain.toggleMark(mark),
  active: (editor) => editor.isActive(mark),
});

const align = (value, label, lines) => ({
  label,
  face: () => alignIcon(lines),
  run: (chain) => chain.setTextAlign(value),
  active: (editor) => editor.isActive({ textAlign: value }),
});

export const TOOLS = [
  [
    { label: 'Undo', face: () => icon('undo'), run: (chain) => chain.undo(), active: () => false },
    { label: 'Redo', face: () => icon('redo'), run: (chain) => chain.redo(), active: () => false },
  ],
  [
    letters('Bold', 'bold', 'B', 'face-bold'),
    letters('Italic', 'italic', 'I', 'face-italic'),
    letters('Underline', 'underline', 'U', 'face-underline'),
    letters('Strikethrough', 'strike', 'S', 'face-strike'),
    letters('Subscript', 'subscript', scriptFace('sub'), 'face-script'),
    letters('Superscript', 'superscript', scriptFace('sup'), 'face-script'),
  ],
  [
    { label: 'Bulleted list', face: () => icon('bullets'), run: (chain) => chain.toggleBulletList(), active: (editor) => editor.isActive('bulletList') },
    { label: 'Numbered list', face: () => icon('numbers'), run: (chain) => chain.toggleOrderedList(), active: (editor) => editor.isActive('orderedList') },
  ],
  [
    align('left', 'Align left', [[2, 14], [2, 10], [2, 14], [2, 9]]),
    align('center', 'Align center', [[2, 14], [4, 12], [2, 14], [5, 11]]),
    align('right', 'Align right', [[2, 14], [6, 14], [2, 14], [7, 14]]),
    align('justify', 'Justify', [[2, 14], [2, 14], [2, 14], [2, 14]]),
  ],
];

// One tool's button. `editor` gives the editor it acts on at the time, and a page that can't be typed in is left alone.
export function toolButton(tool, editor) {
  return el(
    'button',
    {
      class: `tool ${tool.class ?? ''}`,
      type: 'button',
      title: tool.label,
      'aria-label': tool.label,
      'aria-pressed': 'false',
      onmousedown: (event) => event.preventDefault(),
      onclick: () => {
        const now = editor();
        if (now?.isEditable) tool.run(now.chain().focus()).run();
      },
    },
    typeof tool.face === 'function' ? tool.face() : tool.face,
  );
}

// A record’s notes get the letters, the lists and the alignment.
export function notesBar(editor, label) {
  const [, marks, lists, aligns] = TOOLS;
  const buttons = [];
  const root = el(
    'div',
    { class: 'notes-bar', role: 'toolbar', 'aria-label': `Formatting: ${label}` },
    [marks.filter((tool) => tool.label === 'Bold' || tool.label === 'Italic'), lists, aligns].map((group) =>
      el('div', { class: 'tool-group' }, group.map((tool) => {
        const button = toolButton(tool, () => editor);
        buttons.push({ button, tool });
        return button;
      }))),
  );
  const update = () => {
    for (const { button, tool } of buttons) {
      button.setAttribute('aria-pressed', String(tool.active(editor)));
      button.disabled = !editor.isEditable;
    }
  };
  editor.on('transaction', update);
  update();
  return { root, update };
}
