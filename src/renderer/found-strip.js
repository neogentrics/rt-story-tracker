// What was found in the writing (issue 133): a line above Records and the Timeline that says what is waiting, and a window to keep
// or remove each one, with the sentence it came from.
import { el, fill } from './dom.js';
import { forms } from './forms.js';

const SORTS = [['character', 'Character'], ['place', 'Place'], ['object', 'Object'], ['group', 'Group']];
const things = (count) => `${count} ${count === 1 ? 'thing' : 'things'}`;

export class FoundStrip {
  constructor({ api, bookId, onError, onChanged, onOpenRecord }) {
    this.api = api;
    this.bookId = bookId;
    this.onError = onError;
    this.onChanged = onChanged;
    this.onOpenRecord = onOpenRecord;
    this.data = { on: true, waiting: [] };
    this.message = el('p', { class: 'found-message', role: 'status' });
    this.review = el('button', { type: 'button', id: 'found-review', class: 'primary', hidden: true, onclick: () => this.open() }, 'Keep or remove…');
    this.all = el('button', { type: 'button', id: 'found-keep-all', hidden: true, onclick: () => this.act(() => this.api.foundKeep({ ids: 'all' })) }, 'Keep all');
    this.watch = el('input', { type: 'checkbox', id: 'found-on', 'data-no-guard': true, onchange: () => this.act(() => this.api.foundSetOn(this.watch.checked)) });
    this.scan = el('button', { type: 'button', id: 'scan-book', title: 'Look through the whole of this book for names and dates', onclick: () => this.scanBook() }, 'Scan this book');
    this.element = el(
      'div',
      { class: 'found-strip', hidden: true },
      this.message,
      this.review,
      this.all,
      el('span', { class: 'found-space' }),
      el('label', { class: 'found-on', for: 'found-on' }, this.watch, 'Add names and dates from new writing'),
      this.scan,
    );
  }

  // Looks through what has changed, then says where things stand.
  async refresh() {
    try {
      this.show(await this.api.foundRun({}));
    } catch (error) {
      this.onError(error.message);
    }
  }

  show(data, said = '') {
    this.data = data;
    const count = data.waiting.length;
    this.watch.checked = data.on;
    this.message.textContent = [said, count ? `${things(count)} found in your writing ${count === 1 ? 'is' : 'are'} not confirmed yet. Keep ${count === 1 ? 'it' : 'them'}?` : ''].filter(Boolean).join(' ');
    this.review.hidden = !count;
    this.all.hidden = !count;
    this.element.classList.toggle('waiting', count > 0);
    this.redraw?.();
  }

  async act(work) {
    try {
      this.show(await work());
      await this.onChanged();
    } catch (error) {
      this.onError(error.message);
    }
  }

  async scanBook() {
    this.scan.disabled = true;
    try {
      const data = await this.api.foundRun({ bookId: this.bookId() });
      this.show(data, data.added ? `Added ${things(data.added)}.` : 'Nothing new was found in this book.');
      if (data.added) await this.onChanged();
    } catch (error) {
      this.onError(error.message);
    } finally {
      this.scan.disabled = false;
    }
  }

  open() {
    const list = el('ul', { class: 'found-list' });
    const problem = el('p', { class: 'dialog-error', role: 'alert', hidden: true });
    // What is typed or picked here and not yet kept, by record.
    const changes = new Map();
    const note = (id, part, value) => changes.set(id, { ...changes.get(id), [part]: value });
    const answer = async (work) => {
      problem.hidden = true;
      try {
        this.show(await work());
        await this.onChanged();
        if (!this.data.waiting.length) {
          changes.clear();
          dialog.close();
        }
      } catch (error) {
        problem.textContent = error.message;
        problem.hidden = false;
      }
    };
    const keep = (ids) => answer(async () => {
      const data = await this.api.foundKeep({ ids, changes: Object.fromEntries(changes) });
      for (const id of ids === 'all' ? [...changes.keys()] : ids) changes.delete(id);
      return data;
    });
    const remove = (ids) => answer(async () => {
      const data = await this.api.foundRemove({ ids });
      for (const id of ids === 'all' ? [...changes.keys()] : ids) changes.delete(id);
      return data;
    });
    const row = (one) => {
      const typed = changes.get(one.id) ?? {};
      const name = el('input', { type: 'text', class: 'found-name', maxlength: '300', 'aria-label': one.sort === 'event' ? 'Name of the event' : 'Name', oninput: () => note(one.id, 'title', name.value) });
      name.value = typed.title ?? one.title;
      let sort = null;
      if (one.sort !== 'event') {
        sort = el('select', { class: 'found-sort', 'aria-label': `What “${one.title}” is`, onchange: () => note(one.id, 'sort', sort.value) }, SORTS.map(([value, label]) => el('option', { value }, label)));
        sort.value = typed.sort ?? one.sort;
      }
      return el(
        'li',
        { class: 'found-row', dataset: { id: one.id } },
        el('div', { class: 'found-what' }, name, sort ?? el('span', { class: 'found-sort-word' }, `Event · ${one.written}`)),
        el('blockquote', { class: 'found-sentence' }, one.sentence),
        one.chapter ? el('p', { class: 'quiet-note' }, `From “${one.chapter}”`) : null,
        el(
          'div',
          { class: 'found-actions' },
          el('button', { type: 'button', class: 'found-keep primary', 'aria-label': `Keep ${one.title}`, onclick: () => keep([one.id]) }, 'Keep'),
          el('button', { type: 'button', class: 'found-remove', 'aria-label': `Remove ${one.title}`, onclick: () => remove([one.id]) }, 'Remove'),
          el('button', { type: 'button', class: 'found-open', 'aria-label': `Open ${one.title}`, onclick: () => {
            dialog.close();
            this.onOpenRecord(one.id);
          } }, 'Open'),
        ),
      );
    };
    const dialog = el(
      'dialog',
      { id: 'found', class: 'dialog wide', 'aria-labelledby': 'found-title' },
      el('h2', { id: 'found-title' }, 'Found in your writing'),
      el('p', { class: 'quiet-note' }, 'These were picked out by rules, so some will be wrong. Keep the right ones. Removed ones go to the Trash and aren’t added again.'),
      problem,
      list,
      el(
        'div',
        { class: 'dialog-actions' },
        el('button', { type: 'button', id: 'found-close', 'data-dismiss': true, onclick: () => dialog.close() }, 'Close'),
        el('button', { type: 'button', id: 'found-remove-all', onclick: () => remove('all') }, 'Remove all'),
        el('button', { type: 'button', id: 'found-keep-rest', class: 'primary', onclick: () => keep('all') }, 'Keep all'),
      ),
    );
    this.redraw = () => fill(list, this.data.waiting.map(row));
    dialog.addEventListener('close', () => {
      this.redraw = null;
      dialog.remove();
    });
    this.redraw();
    document.body.append(dialog);
    forms.add(dialog, { changed: () => changes.size > 0 });
    dialog.showModal();
  }
}
