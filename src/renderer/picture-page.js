// A picture book's page (4.8): the sheet takes the shape of the printed page, with the picture, the words and a note to the
// illustrator. The writer picks the layout for each page. The words are the chapter's own, in the same editor as anywhere.
import { TRIM_SIZES } from '../shared/details.js';
import { DEFAULT_PAGE, FITS, LAYOUTS, PANELS, PLACES, SAFE, SIDES, cleanPage } from '../shared/picture-book.js';
import { el, fill } from './dom.js';
import { icon } from './icons.js';

const NOTE_DELAY_MS = 500;

export class PicturePage {
  constructor({ api, sheet, host, onError, onLayout }) {
    this.api = api;
    this.sheet = sheet;
    this.host = host;
    this.onError = onError;
    // Told when a page takes one or two places in the book, so the list can number the pages again.
    this.onLayout = onLayout;
    this.id = null;
    this.page = { ...DEFAULT_PAGE };
    this.timer = null;
    this.waiting = null;

    const choice = (id, label, list, key) => {
      const select = el('select', { id, 'aria-label': label, onchange: () => this.change({ [key]: select.value }) },
        list.map((one) => el('option', { value: one.id }, one.label)));
      return select;
    };
    this.layout = choice('page-layout', 'Layout of this page', LAYOUTS, 'layout');
    this.side = choice('page-side', 'Which side', SIDES, 'side');
    this.place = choice('page-place', 'Where the words sit', PLACES, 'place');
    this.panel = choice('page-panel', 'Behind the words', PANELS, 'panel');
    this.fit = choice('page-fit', 'How the picture fits', FITS, 'fit');
    this.choose = el('button', { id: 'page-picture', type: 'button', onclick: () => this.choosePicture() }, icon('picture'), 'Choose a picture…');
    this.remove = el('button', { id: 'page-picture-remove', type: 'button', onclick: () => this.change({ picture: '', alt: '' }) }, 'Take the picture off');
    this.controls = el('div', { class: 'pb-controls', role: 'group', 'aria-label': 'Page layout' },
      this.layout, this.choose, this.remove, this.fit, this.side, this.place, this.panel);

    const slider = (id, label, key) => {
      const input = el('input', { id, type: 'range', min: '0', max: '100', 'aria-label': label, oninput: () => this.change({ [key]: Number(input.value) }) });
      return input;
    };
    this.across = slider('page-x', 'Keep in view, left to right', 'x');
    this.down = slider('page-y', 'Keep in view, top to bottom', 'y');
    this.keep = el('div', { class: 'pb-keep' }, el('label', {}, 'Keep in view: across', this.across), el('label', {}, 'down', this.down));

    this.image = el('img', { alt: '' });
    this.empty = el('button', { class: 'pb-empty', type: 'button', onclick: () => this.choosePicture() }, icon('picture'), 'Add a picture');
    this.art = el('div', { class: 'pb-art' }, this.image, this.empty);
    this.words = el('div', { class: 'pb-words' });
    this.frame = el('div', { class: 'pb-frame' }, this.art, this.words);
    this.warning = el('p', { class: 'pb-warning', role: 'status' });

    this.alt = el('input', { id: 'page-alt', type: 'text', maxlength: '500', oninput: () => this.later({ alt: this.alt.value }) });
    this.note = el('textarea', { id: 'page-note', rows: '3', maxlength: '4000', oninput: () => this.later({ note: this.note.value }) });
    this.notes = el('div', { class: 'pb-notes' },
      el('label', { class: 'field' }, el('span', {}, 'Describe the picture, for readers who can’t see it'), this.alt),
      el('label', { class: 'field' }, el('span', {}, 'Note to the illustrator (never printed)'), this.note));

    new ResizeObserver(() => this.size()).observe(this.frame);
    // The words grow as they're typed, so what fits is checked again each time.
    new MutationObserver(() => this.check()).observe(host, { childList: true, subtree: true, characterData: true });
  }

  // Shows a chapter as a page, or as an ordinary chapter when its book isn't a picture book.
  show(chapter) {
    const on = Boolean(chapter.page);
    this.id = on ? chapter.id : null;
    this.sheet.classList.toggle('picture-sheet', on);
    if (!on) {
      if (this.host.parentElement !== this.sheet) this.sheet.append(this.host);
      for (const part of [this.controls, this.keep, this.warning, this.frame, this.notes]) part.remove();
      return;
    }
    this.book = chapter.book;
    this.page = cleanPage(chapter.page);
    this.words.append(this.host);
    this.sheet.append(this.controls, this.keep, this.warning, this.frame, this.notes);
    this.alt.value = this.page.alt;
    this.note.value = this.page.note;
    this.picture = null;
    this.draw();
  }

  draw() {
    // The page is paper, so coloured letters are shaded as for print, except on a dark panel.
    this.frame.classList.toggle('on-paper', !(this.page?.panel === 'dark' && ['words-on-picture', 'spread'].includes(this.page.layout)));
    const { page } = this;
    this.frame.dataset.layout = page.layout;
    this.frame.dataset.side = page.side;
    this.frame.dataset.place = page.place;
    this.frame.dataset.panel = page.panel;
    for (const [control, key] of [[this.layout, 'layout'], [this.side, 'side'], [this.place, 'place'], [this.panel, 'panel'], [this.fit, 'fit']]) control.value = page[key];
    this.across.value = String(page.x);
    this.down.value = String(page.y);
    const art = page.layout !== 'words-only';
    const over = page.layout === 'words-on-picture' || page.layout === 'spread';
    this.art.hidden = !art;
    this.words.hidden = page.layout === 'picture-only';
    this.choose.hidden = !art;
    this.fit.hidden = !art;
    this.remove.hidden = !art || !page.picture;
    this.keep.hidden = !art || !page.picture || page.fit !== 'fill';
    this.side.hidden = !(page.layout === 'words-around' || page.layout === 'spread');
    this.place.hidden = !over;
    this.panel.hidden = !over;
    // Words go round a picture only when the picture sits among them.
    if (page.layout === 'words-around') this.words.prepend(this.art);
    else this.frame.insertBefore(this.art, this.words);
    this.image.style.objectFit = page.fit === 'whole' ? 'contain' : 'cover';
    this.image.style.objectPosition = `${page.x}% ${page.y}%`;
    this.image.alt = page.alt;
    this.load();
    this.size();
  }

  async load() {
    const { picture } = this.page;
    this.empty.hidden = Boolean(picture);
    this.image.hidden = !picture;
    if (picture === this.picture) return;
    this.picture = picture;
    this.image.removeAttribute('src');
    if (!picture) return;
    try {
      const url = await this.api.previewAttachment(picture);
      if (this.page.picture !== picture) return;
      if (url) this.image.src = url;
      else this.onError('That picture is too big to show here. It is still on the page, and still exports.');
    } catch {
      this.onError('The picture on this page is no longer among the project’s files.');
    }
  }

  // The words are sized as they will print: points against the width of the printed page.
  size() {
    if (!this.id) return;
    const trim = TRIM_SIZES[this.book.trim];
    const wide = this.page.layout === 'spread' ? trim.width * 2 : trim.width;
    this.frame.style.aspectRatio = `${wide} / ${trim.height}`;
    // The whole page stays in view: no wider than the window's height allows.
    this.frame.style.maxWidth = `max(280px, calc((100vh - 420px) * ${wide / trim.height}))`;
    const inch = this.frame.clientWidth / wide;
    if (!inch) return;
    this.frame.style.setProperty('--pb-inch', `${inch}px`);
    this.frame.style.setProperty('--pb-safe', `${inch * SAFE}px`);
    this.frame.style.setProperty('--pb-font', `${(this.book.textSize / 72) * inch}px`);
    this.check();
  }

  check() {
    if (!this.id) return;
    const hidden = this.page.layout === 'picture-only';
    const text = this.host.textContent.trim();
    let warning = '';
    if (hidden && text) warning = 'This layout prints no words. The words on this page are kept.';
    else if (!hidden && this.words.scrollHeight > this.words.clientHeight + 2) warning = 'These words don’t fit on the page at this size. Use fewer words, another layout, or smaller text in Book Details.';
    this.warning.textContent = warning;
    this.warning.hidden = !warning;
  }

  async choosePicture() {
    const { id } = this;
    try {
      const [added] = await this.api.addPictures(id);
      if (added && this.id === id) await this.change({ picture: added.id, alt: this.page.alt || added.name.replace(/\.[^.]+$/, '') });
      this.alt.value = this.page.alt;
    } catch (error) {
      this.onError(error.message);
    }
  }

  async change(changes) {
    const before = this.page.layout;
    this.page = cleanPage({ ...this.page, ...changes });
    this.draw();
    await this.save();
    if ((before === 'spread') !== (this.page.layout === 'spread')) this.onLayout?.();
  }

  // Typing in a note saves after a pause.
  later(changes) {
    this.page = cleanPage({ ...this.page, ...changes });
    this.image.alt = this.page.alt;
    clearTimeout(this.timer);
    this.waiting = { id: this.id, page: this.page };
    this.timer = setTimeout(() => this.flush(), NOTE_DELAY_MS);
  }

  save() {
    clearTimeout(this.timer);
    this.waiting = null;
    return this.api.savePage({ id: this.id, page: this.page }).catch((error) => this.onError(error.message));
  }

  // Before another page is shown, or the app closes.
  async flush() {
    clearTimeout(this.timer);
    const { waiting } = this;
    this.waiting = null;
    if (waiting) await this.api.savePage(waiting).catch((error) => this.onError(error.message));
  }
}
