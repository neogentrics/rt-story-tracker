// The Styles button on the formatting bar. It names the style where the cursor is, and opens a menu of the others.
import { el } from './dom.js';
import { openMenu } from './popup-menu.js';
import { TEXT_STYLES, applyStyle, styleAt } from './text-styles.js';

export class StyleMenu {
  constructor({ editor }) {
    this.editor = editor;
    this.name = el('span', { class: 'style-name' });
    this.button = el('button', {
      class: 'tool style-tool',
      type: 'button',
      title: 'Styles',
      'aria-haspopup': 'menu',
      onmousedown: (event) => event.preventDefault(),
      onclick: () => this.open(),
    }, this.name, el('span', { class: 'style-caret', 'aria-hidden': 'true' }, '▾'));
    this.root = el('div', { class: 'tool-group' }, this.button);
    this.show(null);
  }

  // With more than one style selected there's no one name to give, so the button just says what it's for.
  show(id) {
    const style = TEXT_STYLES.find((item) => item.id === id);
    this.name.textContent = style ? style.name : 'Styles';
    this.button.setAttribute('aria-label', style ? `Styles: ${style.name}` : 'Styles');
    this.button.dataset.style = style?.id ?? '';
  }

  update() {
    const editor = this.editor();
    this.show(editor ? styleAt(editor.state) : null);
  }

  open() {
    const editor = this.editor();
    if (!editor) return;
    const now = styleAt(editor.state);
    const box = this.button.getBoundingClientRect();
    openMenu({
      label: 'Styles',
      returnTo: this.button,
      at: { x: box.left, y: box.bottom + 2 },
      items: TEXT_STYLES.map((style) => ({
        label: style.name,
        checked: style.id === now,
        run: () => applyStyle(this.editor(), style.id),
      })),
    });
  }
}
