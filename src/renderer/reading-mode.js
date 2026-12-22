// Reading mode (docs/design/reading-mode.md): the chapter or record you're on, big and quiet, to read by eye or by ear. It hides the
// app as Focus mode does, and shows the words on a page of its own that can't be typed in.
import { getSchema } from '@tiptap/core';
import { BOOK_SIZE, DIRECTIONS, DIRECTION_LABELS, PAPERS, PAPER_ORDER, bookIsRtl } from '../shared/book-layout.js';
import { canRead } from '../shared/readable.js';
import { recordDocument } from '../shared/reading-record.js';
import { documentFromText, plainText, toDocument } from '../shared/text.js';
import { LIMITS } from '../shared/themes.js';
import { BookSheet, wantsLessMotion } from './book-sheet.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { chapterContent, notesContent, printNotesContent } from './page-schema.js';
import { ReadingSheet } from './reading-sheet.js';

const SIZE_STEP = 2;
const UNREAD_WORDS = 'Something here can’t be shown by this version of the app, so these are the words without their formatting. Nothing has been changed.';

// A saved document as it can be shown: whole, or its words alone if this version can't hold all of it.
function toShow(extensions, body) {
  const saved = toDocument(body);
  const unread = !canRead(getSchema(extensions), saved);
  return { unread, document: unread ? documentFromText(plainText(saved)) : saved };
}

export class ReadingMode {
  // `room` is the writing room, and `reading` its read aloud.
  constructor({ api, room, reading }) {
    this.api = api;
    this.room = room;
    this.reading = reading;
    this.open = false;
    this.sheet = null;
    // What's shown, { id, kind }, and the chapter that was open when Reading mode began.
    this.shown = null;
    this.from = null;
    this.size = 0;
    // 'page' (the big page) or 'book' (two pages, turned), what the settings say, and the language of what's shown.
    this.layout = 'page';
    this.settings = null;
    this.language = '';
    // Goes up whenever what was being waited for no longer matters.
    this.turn = 0;
    this.gone = false;

    const button = (name, label, onclick, ...face) => el('button', { type: 'button', class: `bar-primary reading-${name}`, title: label, 'aria-label': label, onclick }, ...face);
    this.smaller = button('smaller', 'Smaller text', () => this.resize(-SIZE_STEP), 'A−');
    this.larger = button('larger', 'Larger text', () => this.resize(SIZE_STEP), 'A+');
    this.previous = button('previous', 'Previous chapter', () => this.step(-1), el('span', { class: 'reading-back', 'aria-hidden': 'true' }, icon('chevron')), el('span', { class: 'reading-words' }, 'Previous'));
    this.next = button('next', 'Next chapter', () => this.step(1), el('span', { class: 'reading-words' }, 'Next'), icon('chevron'));
    this.exit = button('leave', 'Leave reading mode', () => this.leave(), icon('close'), el('span', {}, 'Leave reading mode'));
    // Which layout, and in the book layout: the direction the pages turn, the paper and ink, and the page-turn effect.
    this.layoutButton = button('layout', 'Book layout', () => this.setLayout(this.book ? 'page' : 'book'), icon('book'), el('span', { class: 'reading-words', dataset: { words: 'Book layout' } }));
    this.direction = el('select', { id: 'reading-direction', class: 'reading-select', 'aria-label': 'Page direction', onchange: () => this.chooseDirection(this.direction.value) },
      DIRECTIONS.map((value) => el('option', { value }, DIRECTION_LABELS[value])));
    this.paper = el('select', { id: 'reading-paper', class: 'reading-select', 'aria-label': 'Paper and ink', onchange: () => this.choosePaper(this.paper.value) },
      PAPER_ORDER.map((value) => el('option', { value }, PAPERS[value].label)));
    this.effect = el('button', { type: 'button', id: 'reading-effect', class: 'bar-primary reading-effect', 'aria-pressed': 'true', onclick: () => this.chooseFlip(this.effect.getAttribute('aria-pressed') !== 'true') },
      el('span', { class: 'reading-effect-label' }, 'Page-turn effect'), el('span', { class: 'reading-effect-state' }, 'On'));
    this.bookTools = el('div', { class: 'bar-side reading-book-tools', role: 'group', 'aria-label': 'Book layout', hidden: true }, this.direction, this.paper, this.effect);
    this.body = el('div', { class: 'reading-body' });
    this.root = el(
      'div',
      { class: 'reading-room', hidden: true },
      el(
        'header',
        { class: 'room-header reading-header', 'aria-label': 'Reading mode' },
        el('div', { class: 'bar-side reading-sizes', role: 'group', 'aria-label': 'Text size' }, this.smaller, this.larger),
        el('div', { class: 'bar-side reading-turns' }, this.previous, this.next),
        this.bookTools,
        el('div', { class: 'bar-side reading-way-out' }, this.layoutButton, this.exit),
      ),
      this.body,
    );
    this.keys = (event) => this.onKey(event);
  }

  get book() {
    return this.layout === 'book';
  }

  toggle() {
    return this.open ? this.leave() : this.enter();
  }

  // The menu item and the button above the page: into the book layout. In the big page it swaps to the book, and in the book it leaves.
  toggleBook() {
    if (!this.open) return this.enter({ layout: 'book' });
    return this.book ? this.leave() : this.setLayout('book');
  }

  // What Reading mode would show: the record that's open in Records or beside the timeline, or the chapter on the page last used.
  target() {
    const { room } = this;
    if (room.mode !== 'write') {
      const id = (room.mode === 'records' ? room.records : room.timeline)?.page?.id;
      return id ? { kind: 'record', id } : null;
    }
    const id = room.activePage.chapterId;
    return id ? { kind: 'chapter', id } : null;
  }

  async enter({ layout = null } = {}) {
    if (this.open || this.entering) return;
    this.entering = true;
    const mine = (this.turn += 1);
    try {
      await this.room.attempt(async () => {
        const target = this.target();
        if (!target) {
          this.room.showInfo(this.room.mode === 'write' ? 'Open a chapter to read it.' : 'Open a record to read it.');
          return;
        }
        // What's read is what's saved.
        await this.room.flush();
        let settings = await this.api.settings();
        // The layout last used, or the one asked for, which is then the one remembered.
        this.layout = layout ?? settings.readingLayout;
        if (layout && layout !== settings.readingLayout) settings = await this.api.saveSettings({ readingLayout: layout });
        this.settings = settings;
        const loaded = await this.load(target);
        if (mine !== this.turn || this.gone || this.room.left) return;

        const was = this.reading.reading && !this.reading.fresh && this.reading.page === this.room.activePage
          ? { index: this.reading.index, playing: this.reading.playing }
          : null;
        this.reading.stop();
        this.open = true;
        this.from = target.kind === 'chapter' ? target.id : null;
        const { classList } = this.room.room;
        this.wasFocus = classList.contains('focus');
        classList.add('focus', 'reading');
        this.root.hidden = false;
        this.makeSheet();
        this.chrome();
        this.fill(loaded);
        document.addEventListener('keydown', this.keys, true);
        this.api.setReadingWindow(true).catch(() => {});
        this.sheet.focus();
        await this.reading.ready(this.sheet);
        if (was && this.open) this.reading.pickUp(was);
      });
    } finally {
      this.entering = false;
    }
  }

  async load({ kind, id }) {
    if (kind === 'record') return this.loadRecord(id);
    const chapter = await this.api.loadChapter(id);
    const extensions = chapterContent();
    const { unread, document: content } = toShow(extensions, chapter.body);
    return { kind, id, title: chapter.title, document: content, extensions, note: unread ? UNREAD_WORDS : '', language: await this.languageOf(id) };
  }

  // The language the book says it is written in, which a right-to-left one's pages turn by. Nothing said is left to right.
  async languageOf(chapterId) {
    try {
      const book = this.room.bookOf(chapterId)?.id;
      return book ? (await this.api.getDetails(book)).details.language ?? '' : '';
    } catch {
      return '';
    }
  }

  async loadRecord(id) {
    const { type, record, notes, printNotes, targets, calendar } = await this.api.getRecord(id);
    const mine = toShow(notesContent(), notes);
    // A kind that keeps versions has notes for print apart from the author's own. Both are on the record page, so both are here.
    const print = type.versioning ? toShow(printNotesContent(), printNotes) : null;
    const sections = print
      ? [{ heading: 'Notes for print', document: print.document }, { heading: 'Author-only notes', document: mine.document }]
      : [{ heading: 'Notes', document: mine.document }];
    const content = recordDocument({ fields: type.fields, values: record.values, label: record.label, sections }, (other) => targets[other]?.title ?? '', calendar);
    return { kind: 'record', id, title: record.title, document: content, extensions: notesContent(), note: mine.unread || print?.unread ? UNREAD_WORDS : '', language: '' };
  }

  fill(loaded) {
    this.language = loaded.language ?? '';
    if (this.book) this.sheet.setDirection(bookIsRtl(this.language, this.settings.bookDirection));
    this.sheet.show(loaded);
    this.shown = { kind: loaded.kind, id: loaded.id };
    const chapter = loaded.kind === 'chapter';
    this.previous.hidden = !chapter;
    this.next.hidden = !chapter;
    this.previous.disabled = !chapter || !this.room.chapterBefore(loaded.id);
    this.next.disabled = !chapter || !this.room.chapterAfter(loaded.id);
  }

  async show(id) {
    const mine = (this.turn += 1);
    const loaded = await this.load({ kind: 'chapter', id });
    if (mine !== this.turn || !this.open) return false;
    this.fill(loaded);
    return true;
  }

  // For a change made to what's being read: it's read in again, from the same place on the page.
  async reload() {
    if (!this.open) return;
    const mine = (this.turn += 1);
    const loaded = await this.load(this.shown);
    if (mine !== this.turn || !this.open) return;
    const place = this.sheet.place();
    this.reading.stop();
    this.fill(loaded);
    this.sheet.restore(place);
    await this.reading.ready(this.sheet);
  }

  // The chapter before or after. If it was reading, it reads on from the top of that one.
  step(direction) {
    if (!this.open || this.shown.kind !== 'chapter') return null;
    const id = direction > 0 ? this.room.chapterAfter(this.shown.id) : this.room.chapterBefore(this.shown.id);
    if (!id) return null;
    return this.room.attempt(async () => {
      const going = this.reading.playing;
      this.reading.stop();
      if (!(await this.show(id))) return;
      await this.reading.ready(this.sheet);
      if (going && this.open) await this.reading.toggle();
    });
  }

  // For read aloud carrying on into the next chapter.
  async openToRead(id) {
    if (!(await this.show(id))) throw new Error('The next chapter couldn’t be opened, so reading stopped.');
  }

  // The text size is each layout's own: the big page's, from 18 to 40, and the book's, from 14 to 32.
  setSize(size) {
    const [low, high] = this.book ? BOOK_SIZE : LIMITS.readingSize;
    this.size = Math.min(Math.max(size, low), high);
    if (this.book) this.sheet.setSize(this.size);
    else this.root.style.setProperty('--reading-size', `${this.size}px`);
    this.smaller.disabled = this.size <= low;
    this.larger.disabled = this.size >= high;
  }

  resize(by) {
    const had = document.activeElement;
    if (this.book) this.setSize(this.size + by);
    else {
      const { scroller } = this.sheet;
      // The place stays about where it was as the words change size.
      const place = scroller.scrollTop / Math.max(scroller.scrollHeight, 1);
      this.setSize(this.size + by);
      scroller.scrollTop = place * scroller.scrollHeight;
    }
    // A button that has just reached its limit can't keep the focus.
    if (had?.disabled) this.sheet.focus();
    this.save(this.book ? { bookSize: this.size } : { readingSize: this.size });
  }

  save(changes) {
    this.settings = { ...this.settings, ...changes };
    this.api.saveSettings(changes).catch((error) => this.room.showMessage(error.message));
  }

  // The page the layout is drawn on.
  makeSheet() {
    const { settings } = this;
    this.sheet = this.book
      ? new BookSheet(this.body, { rtl: false, flip: settings.bookFlip, paper: settings.bookPaper, size: settings.bookSize, onTurn: (turned) => this.turned(turned) })
      : new ReadingSheet(this.body);
  }

  // What the header and the room show for the layout: the book's own controls, the size, and the name of the layout button.
  chrome() {
    const { settings } = this;
    this.root.dataset.layout = this.book ? 'book' : 'page';
    this.bookTools.hidden = !this.book;
    this.direction.value = settings.bookDirection;
    this.paper.value = settings.bookPaper;
    this.showEffect(settings.bookFlip);
    const label = this.book ? 'Single page' : 'Book layout';
    this.layoutButton.setAttribute('aria-label', this.book ? 'Back to the single page' : 'Book layout, two pages');
    this.layoutButton.title = this.layoutButton.getAttribute('aria-label');
    this.layoutButton.querySelector('.reading-words').dataset.words = label;
    this.setSize(this.book ? settings.bookSize : settings.readingSize);
  }

  showEffect(on) {
    const reduced = wantsLessMotion();
    this.effect.setAttribute('aria-pressed', String(on));
    this.effect.querySelector('.reading-effect-state').textContent = on ? (reduced ? 'On, but this computer asks for less motion' : 'On') : 'Off';
    this.effect.title = reduced ? 'This computer asks for less motion, so the pages change without a turn.' : 'The pages turn like paper';
  }

  // Swaps between the big page and the book, staying on the same chapter or record. Reading stops, and starts from the top.
  async setLayout(layout) {
    if (!this.open || layout === this.layout) return;
    const mine = (this.turn += 1);
    this.reading.stop();
    const loaded = await this.load(this.shown);
    if (mine !== this.turn || !this.open) return;
    this.sheet.destroy();
    this.body.replaceChildren();
    this.layout = layout;
    this.save({ readingLayout: layout });
    this.makeSheet();
    this.chrome();
    this.fill(loaded);
    this.sheet.focus();
    await this.reading.ready(this.sheet);
  }

  chooseDirection(value) {
    this.save({ bookDirection: value });
    if (this.book) this.sheet.setDirection(bookIsRtl(this.language, value));
  }

  choosePaper(value) {
    this.save({ bookPaper: value });
    if (this.book) this.sheet.setPaper(value);
  }

  chooseFlip(on) {
    this.save({ bookFlip: on });
    this.showEffect(on);
    if (this.book) this.sheet.setFlip(on);
  }

  // The pages were turned. If it was by hand while it reads, reading goes on from what is in front of the reader.
  turned({ by }) {
    if (by !== 'hand' || !this.reading.reading || this.reading.fresh || !this.reading.items?.length) return;
    this.reading.jump(this.sheet.firstItemOn(this.reading.items));
  }

  onKey(event) {
    // A window, a menu or a list that's open has its keys to itself.
    if (document.querySelector('dialog[open], .popup-menu, .mention-pop')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.leave();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const on = event.target.closest?.('button, select, input, textarea, a[href]');
    const typing = on && on.tagName !== 'BUTTON';
    let act = null;
    const step = this.book && !typing ? this.sheet.keyTurn(event.key) : null;
    // On a button or a list, Space does what it always does there.
    if (event.key === ' ' && !on) act = () => this.room.readAloud();
    // In the book the arrows, Page Up and Page Down, Home and End turn the pages. The reading bar's own buttons step by sentence.
    else if (step) act = () => this.sheet.turn(step);
    else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !typing && this.reading.reading && !this.reading.fresh) {
      act = () => this.reading.jump(this.reading.index + (event.key === 'ArrowLeft' ? -1 : 1));
    } else if ((event.key === '+' || event.key === '=') && !typing) act = () => this.resize(SIZE_STEP);
    else if ((event.key === '-' || event.key === '_') && !typing) act = () => this.resize(-SIZE_STEP);
    if (!act) return;
    event.preventDefault();
    event.stopPropagation();
    act();
  }

  // Puts the app back. Reading aloud stops.
  async leave() {
    if (!this.open) return;
    const { shown, from } = this;
    this.close();
    if (shown.kind === 'chapter' && shown.id !== from) {
      // The writing page goes on to the chapter that was being read.
      await this.room.openChapter(shown.id, { focus: true });
    } else if (this.room.mode === 'write') this.room.activePage.focus();
  }

  close() {
    this.turn += 1;
    this.open = false;
    document.removeEventListener('keydown', this.keys, true);
    this.reading.stop();
    this.sheet.destroy();
    this.sheet = null;
    this.shown = null;
    this.body.replaceChildren();
    this.root.hidden = true;
    const { classList } = this.room.room;
    classList.remove('reading');
    if (!this.wasFocus) classList.remove('focus');
    this.api.setReadingWindow(false).catch(() => {});
  }

  // The project is closing or locking: the words go, and the window goes back.
  destroy() {
    this.gone = true;
    this.turn += 1;
    if (this.open) this.close();
  }
}
