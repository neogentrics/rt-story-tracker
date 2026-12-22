// Reading mode's page: a copy to read from, apart from the writing page. Nothing can be typed in it and nothing here saves, so
// reading can't change a word. Read aloud reads from it as it does from a writing page.
import { Editor } from '@tiptap/core';
import { startAt } from '../shared/reading.js';
import { el } from './dom.js';
import { ReadingMark } from './reading-mark.js';

export class ReadingSheet {
  constructor(root) {
    this.editor = null;
    this.chapterId = null;
    // Read aloud's bar is here before anything is read.
    this.keepBar = true;
    // Where the reader last clicked, if they have since this was shown or last read from.
    this.clicked = null;
    // A heading, with the same words kept in `value`, which is where read aloud looks for a title.
    this.titleInput = el('h1', { class: 'chapter-title reading-title' });
    this.note = el('p', { class: 'unread-note', hidden: true });
    this.host = el('div', { class: 'editor-host' });
    this.sheet = el('article', { class: 'sheet reading-page' }, this.note, this.titleInput, this.host);
    // It takes the focus, so the keys that scroll work without a click.
    this.scroller = el('div', { class: 'page-scroll reading-scroll', tabindex: '0', role: 'region', 'aria-label': 'The page' }, this.sheet);
    // The reading bar goes just above this, under the page.
    this.footer = el('div', { class: 'reading-foot' });
    this.host.addEventListener('click', (event) => {
      // Dragging to select words isn't choosing where to start.
      if (!window.getSelection()?.isCollapsed) return;
      this.clicked = this.editor?.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? null;
    });
    this.titleInput.addEventListener('click', () => {
      if (window.getSelection()?.isCollapsed) this.clicked = 'title';
    });
    this.scroller.addEventListener('blur', () => this.scroller.classList.remove('given-focus'));
    root.replaceChildren(this.scroller, this.footer);
  }

  // Gives the page the keyboard without a ring round it: the ring is for someone who has moved there by key.
  focus() {
    this.scroller.classList.add('given-focus');
    this.scroller.focus();
  }

  // `id` is the chapter's or the record's. `extensions` is what the saved words are made of, and `note` is said above them.
  show({ id, title, document: content, extensions, note = '' }) {
    this.editor?.destroy();
    this.chapterId = id;
    this.clicked = null;
    this.titleInput.value = title;
    this.titleInput.textContent = title;
    this.note.textContent = note;
    this.note.hidden = !note;
    this.editor = new Editor({
      element: this.host,
      injectCSS: false,
      extensions: [...extensions, ReadingMark],
      content,
      editable: false,
      editorProps: { attributes: { class: 'page-text', role: 'document', 'aria-label': 'Words to read', spellcheck: 'false' } },
    });
    this.scroller.scrollTop = 0;
  }

  // Which sentence reading starts from: where the reader clicked, or the first one in view.
  startIndex(items) {
    const { clicked } = this;
    this.clicked = null;
    if (clicked === 'title') return 0;
    if (clicked !== null) return startAt(items, clicked);
    if (this.scroller.scrollTop < 8) return 0;
    const top = this.scroller.getBoundingClientRect().top + 8;
    const first = items.findIndex((item) => item.from !== null && this.editor.view.coordsAtPos(item.to).bottom > top);
    return Math.max(first, 0);
  }

  // Where the reader is, to come back to after the words are read in again.
  place() {
    return this.scroller.scrollTop;
  }

  restore(top) {
    this.scroller.scrollTop = top;
  }

  destroy() {
    this.editor?.destroy();
    this.editor = null;
    this.chapterId = null;
  }
}
