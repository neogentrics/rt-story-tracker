// Notes on a selection. The mark in the text only holds an ID, and the note itself is saved beside the chapter, so a
// comment never counts as words and never reaches anything exported from the book.
import { Mark, mergeAttributes } from '@tiptap/core';
import { el } from './dom.js';
import { pausesFor } from '../shared/saver.js';

export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '',
  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (node) => node.getAttribute('data-comment'),
        renderHTML: (attributes) => ({ 'data-comment': attributes.id }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-comment]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'comment-mark' }), 0];
  },
});

function rangesOf(editor, id) {
  const ranges = [];
  editor.state.doc.descendants((node, position) => {
    if (node.isText && node.marks.some((mark) => mark.type.name === 'comment' && mark.attrs.id === id)) {
      ranges.push({ from: position, to: position + node.nodeSize, text: node.text });
    }
  });
  return ranges;
}

export class CommentsPanel {
  constructor(root, { api, page, onError }) {
    this.api = api;
    this.page = page;
    this.onError = onError;
    this.comments = [];
    this.list = el('ul', { class: 'comment-list' });
    this.box = el('textarea', { class: 'comment-box', rows: '3', placeholder: 'Your note', 'aria-label': 'New comment' });
    this.form = el(
      'form',
      { class: 'comment-form', hidden: true, onsubmit: (event) => this.save(event) },
      this.box,
      el(
        'div',
        { class: 'dialog-actions' },
        el('button', { type: 'button', onclick: () => this.cancel() }, 'Cancel'),
        el('button', { class: 'primary comment-save', type: 'submit' }, 'Add comment'),
      ),
    );
    this.root = el('aside', { class: 'comments', 'aria-label': 'Comments', hidden: true }, el('h2', {}, 'Comments'), this.form, this.list);
    root.append(this.root);
  }

  async load(chapterId) {
    // A chapter that can't be shown in full has no marks to hang its comments on, and removing one would change it.
    this.comments = this.page.unread ? [] : await this.api.listComments(chapterId);
    this.form.hidden = true;
    this.pending = null;
    this.render();
  }

  render() {
    this.root.hidden = this.comments.length === 0 && this.form.hidden;
    this.list.replaceChildren(...this.comments.map((comment) => this.card(comment)));
  }

  card(comment) {
    const ranges = rangesOf(this.page.editor, comment.id);
    const quote = ranges.map((range) => range.text).join(' ');
    const text = el('textarea', { class: 'comment-text', rows: '3', 'aria-label': 'Comment' });
    text.value = comment.text;
    text.addEventListener('change', () => this.edit(comment, text));
    // On Linux, where signing out gives no warning, a note is also saved at each pause, not only on leaving the box.
    const { quietMs } = pausesFor(navigator.platform);
    let pause = null;
    if (quietMs) {
      text.addEventListener('input', () => {
        clearTimeout(pause);
        // Not while it's empty: that would put the old note back in the middle of rewriting it.
        pause = setTimeout(() => { if (text.value.trim() && text.value !== comment.text) this.edit(comment, text).catch(() => {}); }, quietMs);
      });
    }
    text.comment = comment;
    return el(
      'li',
      { class: 'comment-card' },
      el(
        'button',
        { class: 'comment-quote', type: 'button', onclick: () => this.show(comment) },
        quote || 'The words this was on are gone',
      ),
      text,
      el('button', { class: 'quiet comment-remove', type: 'button', onclick: () => this.remove(comment) }, 'Remove'),
    );
  }

  // The selection is held here until the note is saved, because typing in the box moves focus off the page.
  start() {
    const { editor } = this.page;
    if (!editor || this.page.unread) return;
    const { from, to, empty } = editor.state.selection;
    if (empty) {
      this.warned = true;
      this.onError('Select some words first, then add a comment.');
      return;
    }
    // That warning has been answered, so it goes.
    if (this.warned) this.onError('');
    this.warned = false;
    this.pending = { from, to };
    this.form.hidden = false;
    this.root.hidden = false;
    this.box.value = '';
    this.box.focus();
  }

  cancel() {
    this.pending = null;
    this.form.hidden = true;
    this.render();
  }

  async save(event) {
    event.preventDefault();
    if (!this.pending || !this.box.value.trim()) return;
    const { from, to } = this.pending;
    await this.attach(from, to, this.box.value);
  }

  async attach(from, to, text) {
    const comment = await this.api.addComment({ chapterId: this.page.chapterId, text });
    const { editor } = this.page;
    editor.view.dispatch(editor.state.tr.addMark(from, to, editor.schema.marks.comment.create({ id: comment.id })));
    this.comments.push(comment);
    this.pending = null;
    this.form.hidden = true;
    this.render();
    this.page.focus();
  }

  // Marks the selection, or the word the cursor is in or beside, as a place to come back to.
  async bookmark() {
    const { editor } = this.page;
    if (!editor || this.page.unread) return;
    let { from, to, empty, $from } = editor.state.selection;
    if (empty) {
      // One character for everything in the paragraph, so places in the string are places on the page.
      const text = $from.parent.textBetween(0, $from.parent.content.size, undefined, ' ');
      let at = $from.parentOffset;
      if (!/\S/.test(text[at] ?? '') && !/\S/.test(text[at - 1] ?? '')) {
        const next = text.slice(at).search(/\S/);
        at = next >= 0 ? at + next : text.trimEnd().length;
      }
      let start = at;
      let end = at;
      while (start > 0 && /\S/.test(text[start - 1])) start -= 1;
      while (end < text.length && /\S/.test(text[end])) end += 1;
      if (start === end) {
        this.onError('Put the cursor in some words first, then add the bookmark.');
        return;
      }
      from = $from.start() + start;
      to = $from.start() + end;
    }
    await this.attach(from, to, 'Bookmark');
  }

  // For a close: a note still being changed, or a new one not yet added, is saved as it stands.
  async keep() {
    for (const box of this.list.querySelectorAll('.comment-text')) {
      if (box.value !== box.comment.text) await this.edit(box.comment, box);
    }
    if (!this.form.hidden) await this.save({ preventDefault() {} });
  }

  async edit(comment, input) {
    if (!input.value.trim()) {
      input.value = comment.text;
      return;
    }
    await this.api.editComment({ id: comment.id, text: input.value });
    comment.text = input.value;
  }

  show(comment) {
    const [first] = rangesOf(this.page.editor, comment.id);
    if (first) this.page.editor.chain().focus().setTextSelection({ from: first.from, to: first.to }).scrollIntoView().run();
  }

  async remove(comment) {
    if (!window.confirm('Remove this comment?')) return;
    await this.api.removeComment(comment.id);
    const { editor } = this.page;
    const mark = editor.schema.marks.comment.create({ id: comment.id });
    const { tr } = editor.state;
    for (const range of rangesOf(editor, comment.id)) tr.removeMark(range.from, range.to, mark);
    editor.view.dispatch(tr);
    this.comments = this.comments.filter((item) => item.id !== comment.id);
    this.render();
  }
}
