// The book layout's page (docs/design/reading-mode.md, "Book layout"): the chapter's words set in columns and shown two at a time, as an
// open book, and turned instead of scrolled. It has the same face as ReadingSheet (an editor that can't be typed in, a title, a footer
// the reading bar goes above), so read aloud reads from it as it does from the big page. The sums are in ../shared/book-layout.js.
//
// It is ONE copy of the words, in a tall strip of CSS columns. A column is a page's text, a spread is two of them, and turning is moving
// the strip sideways by whole pages. The turn animation uses static copies of the pages, made for it and thrown away after.
import { Editor } from '@tiptap/core';
import {
  clampSpread, curlFrame, edgeStep, fitSpread, keyStep, pageAt, paperFor, pileOf, sidePages, spreadCount, spreadOfPage, stepSpread, swipeStep, turnPlan,
} from '../shared/book-layout.js';
import { startAt } from '../shared/reading.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { ReadingMark } from './reading-mark.js';

// How long a page turn takes, in milliseconds, and how many moments of the curl are worked out for it.
const TURN_MS = 700;
const CURL_STEPS = 30;
const easeInOut = (at) => (at < 0.5 ? 2 * at * at : 1 - 2 * (1 - at) * (1 - at));
const polygon = (points) => `polygon(${points.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(', ')})`;
const EDGE_NAMES = { next: 'Next page', prev: 'Previous page' };

const queryMedia = (query) => window.matchMedia?.(query)?.matches === true;
export const wantsLessMotion = () => queryMedia('(prefers-reduced-motion: reduce)');

export class BookSheet {
  // `root` is where it goes. `options`: rtl, flip (the turn effect), paper (a key of PAPERS), size (pixels), and `onTurn({from, to, by})`
  // for when the spread changes ('hand' for a person's key, edge or swipe, 'reading' for read aloud).
  constructor(root, { rtl = false, flip = true, paper = 'screen', size = 18, onTurn = null } = {}) {
    this.editor = null;
    this.chapterId = null;
    // Read aloud's bar is here before anything is read, and its paragraph is marked.
    this.keepBar = true;
    this.clicked = null;
    this.rtl = Boolean(rtl);
    this.flip = flip !== false;
    this.paperChoice = paper;
    this.size = size;
    this.onTurn = onTurn;
    this.spread = 0;
    // The words the pages are being cut again around, until the reader turns a page.
    this.held = null;
    this.pages = 1;
    this.fit = null;
    this.running = null;
    this.swipe = null;

    this.titleInput = el('h1', { class: 'chapter-title reading-title' });
    this.note = el('p', { class: 'unread-note', hidden: true });
    this.host = el('div', { class: 'editor-host' });
    this.strip = el('div', { class: 'book-strip' }, this.note, this.titleInput, this.host);
    this.view = el('div', { class: 'book-view reading-page' }, this.strip);
    this.folioLeft = el('span', { class: 'book-folio', 'aria-hidden': 'true' });
    this.folioRight = el('span', { class: 'book-folio', 'aria-hidden': 'true' });
    this.leafLeft = el('div', { class: 'sheet book-leaf book-leaf-left', 'aria-hidden': 'true' }, this.folioLeft);
    this.leafRight = el('div', { class: 'sheet book-leaf book-leaf-right', 'aria-hidden': 'true' }, this.folioRight);
    this.fold = el('div', { class: 'book-fold', 'aria-hidden': 'true' });
    this.edgeLeft = this.edgeButton('left');
    this.edgeRight = this.edgeButton('right');
    this.spreadEl = el('div', { class: 'book-spread' }, this.leafLeft, this.leafRight, this.fold, this.view, this.edgeLeft, this.edgeRight);
    this.status = el('p', { class: 'book-status', role: 'status' });
    // It takes the focus, so the keys work without a click.
    this.stage = el('div', { class: 'book-stage', tabindex: '0', role: 'region', 'aria-label': 'The book' }, this.spreadEl, this.status);
    // The scroller of ReadingSheet's face: here the thing that has the focus and is measured.
    this.scroller = this.stage;
    this.footer = el('div', { class: 'reading-foot' });
    root.replaceChildren(this.stage, this.footer);

    this.host.addEventListener('click', (event) => {
      // Dragging to select words isn't choosing where to start.
      if (!window.getSelection()?.isCollapsed) return;
      this.clicked = this.editor?.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? null;
    });
    this.titleInput.addEventListener('click', () => {
      if (window.getSelection()?.isCollapsed) this.clicked = 'title';
    });
    this.stage.addEventListener('blur', () => this.stage.classList.remove('given-focus'));
    // Focus moving to something in the strip (a link, say) must not scroll the clipped columns: the strip is moved by whole pages only.
    this.view.addEventListener('scroll', () => {
      this.view.scrollLeft = 0;
      this.view.scrollTop = 0;
    });
    this.spreadEl.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse') return;
      this.swipe = { x: event.clientX, y: event.clientY, id: event.pointerId };
    });
    this.spreadEl.addEventListener('pointerup', (event) => {
      const start = this.swipe;
      this.swipe = null;
      if (!start || start.id !== event.pointerId) return;
      const step = swipeStep(event.clientX - start.x, event.clientY - start.y, this.rtl);
      if (step) this.turn(step);
    });
    this.spreadEl.addEventListener('pointercancel', () => { this.swipe = null; });

    this.waiting = 0;
    this.watchSize = new ResizeObserver(() => {
      cancelAnimationFrame(this.waiting);
      this.waiting = requestAnimationFrame(() => this.relayout());
    });
    this.watchSize.observe(this.stage);
    // A theme or look chosen while the book is open, or the computer asking for more contrast, changes whether paper is drawn.
    this.watchTheme = new MutationObserver(() => this.applyPaper());
    this.watchTheme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-tone'] });
    this.queries = ['(forced-colors: active)', '(prefers-contrast: more)'].map((query) => window.matchMedia?.(query)).filter(Boolean);
    this.queries.forEach((query) => query.addEventListener('change', () => this.applyPaper()));
    this.applyPaper();
    this.setDirection(this.rtl);
  }

  edgeButton(side) {
    const button = el('button', { type: 'button', class: `book-edge book-edge-${side}`, 'aria-disabled': 'false', onclick: () => this.turn(edgeStep(side, this.rtl)) }, el('span', { class: 'book-edge-chevron', 'aria-hidden': 'true' }, icon('chevron')));
    return button;
  }

  // Gives the book the keyboard without a ring round it: the ring is for someone who has moved there by key.
  focus() {
    this.stage.classList.add('given-focus');
    this.stage.focus();
  }

  get spreads() {
    return spreadCount(this.pages, this.fit?.perSpread ?? 1);
  }

  // ---- The words ----

  // `id` is the chapter's or the record's. `extensions` is what the saved words are made of, and `note` is said above them.
  show({ id, title, document: content, extensions, note = '' }) {
    this.settle();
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
    // A link in the strip would take the keyboard to a column that is out of sight.
    this.host.querySelectorAll('a').forEach((link) => link.setAttribute('tabindex', '-1'));
    this.spread = 0;
    this.held = null;
    this.relayout({ keep: false });
  }

  // ---- Where things are ----

  // The page a rectangle on the screen is on, from where the strip is drawn. The same sum for either direction.
  pageOfRect(rect) {
    const strip = this.strip.getBoundingClientRect();
    const x = (rect.left + rect.right) / 2;
    return pageAt(this.rtl ? strip.right - x : x - strip.left, this.fit.stride);
  }

  pageOfPos(position) {
    if (!this.editor || this.editor.isDestroyed) return 0;
    const size = this.editor.state.doc.content.size;
    try {
      return this.pageOfRect(this.editor.view.coordsAtPos(Math.min(Math.max(position, 0), size)));
    } catch {
      return 0;
    }
  }

  countPages() {
    if (!this.editor || this.editor.isDestroyed) return 1;
    return this.pageOfPos(Math.max(this.editor.state.doc.content.size - 1, 0)) + 1;
  }

  // The first place on the spread being shown, as a position in the words, so the same words stay in sight when the pages are cut again.
  anchor() {
    if (!this.editor || this.editor.isDestroyed || !this.fit || this.spread === 0) return null;
    // Found by which page each position is on, not by pointing at the corner of the screen, which can land in a gap.
    const first = this.spread * this.fit.perSpread;
    let low = 0;
    let high = this.editor.state.doc.content.size;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (this.pageOfPos(middle) >= first) high = middle;
      else low = middle + 1;
    }
    return low;
  }

  // Cuts the pages again for the room there is. It stays on the words that were in sight.
  relayout({ keep = true } = {}) {
    const box = this.stage.getBoundingClientRect();
    if (!box.width || !box.height) return;
    // The same words are held through one change after another: taken afresh each time, the place would creep back a page or so
    // with every change of size.
    const anchor = keep ? this.held ?? this.anchor() : null;
    this.held = anchor;
    const before = this.spread;
    this.settle();
    const fit = fitSpread({ width: box.width, height: box.height, size: this.size });
    this.fit = fit;
    const set = (name, value) => this.spreadEl.style.setProperty(name, `${value}px`);
    set('--book-size', fit.fontSize);
    set('--book-line', fit.line);
    set('--page-w', fit.pageWidth);
    set('--page-h', fit.pageHeight);
    set('--text-w', fit.textWidth);
    set('--text-h', fit.textHeight);
    set('--pad-x', fit.padX);
    set('--pad-y', fit.padY);
    set('--edge-w', fit.edge);
    set('--spread-w', fit.spreadWidth);
    set('--view-w', (fit.perSpread - 1) * fit.stride + fit.textWidth);
    set('--spread-x', Math.round((box.width - fit.spreadWidth) / 2));
    set('--spread-y', Math.round((box.height - fit.pageHeight) / 2));
    this.spreadEl.dataset.pages = String(fit.perSpread);
    // Forces the columns to be laid out, so where a position is can be asked.
    this.pages = this.countPages();
    let spread = before;
    if (anchor !== null) spread = spreadOfPage(this.pageOfPos(anchor), fit.perSpread);
    this.paint(clampSpread(spread, this.spreads), true);
  }

  // ---- Direction, paper, the turn effect, size ----

  setDirection(rtl) {
    this.rtl = Boolean(rtl);
    this.spreadEl.dataset.dir = this.rtl ? 'rtl' : 'ltr';
    if (this.fit) this.relayout();
  }

  setFlip(on) {
    this.flip = on !== false;
    if (!this.flip) this.settle();
  }

  setPaper(choice) {
    this.paperChoice = choice;
    this.applyPaper();
  }

  setSize(size) {
    this.size = size;
    if (this.fit) this.relayout();
  }

  // The paper that is drawn: the one chosen, or the theme's page where the computer asks for flat, strong colours.
  applyPaper() {
    const root = document.documentElement;
    const paper = paperFor(this.paperChoice, { theme: root.dataset.theme, forcedColours: queryMedia('(forced-colors: active)'), moreContrast: queryMedia('(prefers-contrast: more)') });
    const set = this.spreadEl;
    set.dataset.paper = paper.id;
    set.dataset.mode = paper.mode;
    set.dataset.coarse = paper.coarse ? 'yes' : 'no';
    for (const [name, value] of [['--paper', paper.paper], ['--paper-ink', paper.ink], ['--grain', paper.grain], ['--sat', paper.sat], ['--sheen', paper.sheen]]) {
      if (value === undefined) set.style.removeProperty(name);
      else set.style.setProperty(name, String(value));
    }
    // Highlighting and letter colours are shaded for a light page on black ink paper, as they are in an export.
    this.stage.classList.toggle('on-paper', paper.mode === 'grey');
    this.paperInUse = paper;
  }

  // ---- Showing a spread ----

  // Puts the strip at a spread, and everything that goes with it: the numbers, the pile of pages, the arrows, what is said aloud.
  paint(spread, quiet = false) {
    const { fit } = this;
    this.spread = clampSpread(spread, this.spreads);
    const travel = this.spread * fit.perSpread * fit.stride;
    this.strip.style.transform = `translateX(${this.rtl ? travel : -travel}px)`;
    const shown = sidePages(this.spread, { perSpread: fit.perSpread, pages: this.pages, rtl: this.rtl });
    const number = (page) => (page === null ? '' : String(page + 1));
    this.folioLeft.textContent = number(fit.perSpread === 1 ? null : shown.left);
    this.folioRight.textContent = number(fit.perSpread === 1 ? shown.only : shown.right);
    const pile = pileOf({ spread: this.spread, spreads: this.spreads, rtl: this.rtl });
    this.leafLeft.style.boxShadow = pileShadow(pile.left, -1);
    this.leafRight.style.boxShadow = pileShadow(pile.right, 1);
    for (const side of ['left', 'right']) {
      const button = side === 'left' ? this.edgeLeft : this.edgeRight;
      const step = edgeStep(side, this.rtl);
      const goes = stepSpread(this.spread, step, this.spreads) !== this.spread;
      button.setAttribute('aria-label', EDGE_NAMES[step]);
      button.setAttribute('title', EDGE_NAMES[step]);
      button.setAttribute('aria-disabled', String(!goes));
      button.dataset.step = step;
    }
    const first = this.spread * fit.perSpread;
    const last = Math.min(first + fit.perSpread, this.pages) - 1;
    this.status.textContent = last > first ? `Pages ${first + 1} and ${last + 1} of ${this.pages}` : `Page ${first + 1} of ${this.pages}`;
    this.stage.dataset.spread = String(this.spread);
    this.stage.dataset.spreads = String(this.spreads);
    this.spreadEl.dataset.first = number(first);
    if (!quiet) this.stage.dispatchEvent(new CustomEvent('book:spread', { detail: { spread: this.spread } }));
  }

  // ---- Turning ----

  // 'next', 'prev', 'first' or 'last'. True if the pages moved.
  turn(step, by = 'hand') {
    return this.goTo(stepSpread(this.spread, step, this.spreads), by);
  }

  // Which key turns, and how: for the room to ask. Null for a key that isn't the book's.
  keyTurn(key) {
    return keyStep(key, this.rtl);
  }

  goTo(spread, by = 'hand') {
    if (!this.fit) return false;
    const to = clampSpread(spread, this.spreads);
    if (to === this.spread) return false;
    // A turn that is still going is finished first, so quick turning never queues.
    this.settle();
    this.held = null;
    const from = this.spread;
    const move = this.flip && !wantsLessMotion() && this.editor && !this.editor.isDestroyed && typeof this.view.animate === 'function';
    this.paint(to, true);
    if (move) this.play(from, to);
    this.stage.dispatchEvent(new CustomEvent('book:spread', { detail: { spread: to, from, by } }));
    this.onTurn?.({ from, to, by });
    return true;
  }

  // A static copy of one page, for the turn: its paper, its words and its number. A page that isn't there is blank paper.
  copyOfPage(page, side) {
    const { fit } = this;
    const leaf = el('div', { class: `sheet book-leaf book-copy book-copy-${side}`, 'aria-hidden': 'true' });
    leaf.style.left = side === 'right' && fit.perSpread === 2 ? `${fit.pageWidth}px` : '0px';
    if (page !== null) {
      const strip = this.strip.cloneNode(true);
      strip.querySelectorAll('[contenteditable], [id], [tabindex]').forEach((node) => {
        node.removeAttribute('contenteditable');
        node.removeAttribute('id');
        node.removeAttribute('tabindex');
      });
      strip.classList.add('book-strip-copy');
      const travel = page * fit.stride;
      strip.style.transform = `translateX(${this.rtl ? travel : -travel}px)`;
      leaf.append(el('div', { class: 'book-view book-clip reading-page' }, strip), el('span', { class: 'book-folio', 'aria-hidden': 'true' }, String(page + 1)));
    }
    return leaf;
  }

  // The turn: the leaf curls over from its lower outer corner, showing the next page on its back, with a shadow that travels with the
  // fold. The words are already at the new spread underneath, so reading never waits for this.
  play(from, to) {
    const { fit } = this;
    const { pageWidth: width, pageHeight: height, perSpread } = fit;
    const plan = turnPlan({ from, to, rtl: this.rtl, perSpread });
    const old = sidePages(from, { perSpread, pages: this.pages, rtl: this.rtl });
    const next = sidePages(to, { perSpread, pages: this.pages, rtl: this.rtl });
    const single = perSpread === 1;
    // The side of the spine the leaf lies on before it curls. With one page, it is bound at the pivot's edge.
    const side = single ? (plan.pivot === 'left' ? 'right' : 'left') : plan.lift;
    const other = side === 'left' ? 'right' : 'left';
    const spine = single ? (side === 'right' ? 0 : width) : width;
    const layer = el('div', { class: 'book-layer', 'aria-hidden': 'true' });
    // Going back on one page, the page returning uncurls onto the one there: the same curl, run the other way.
    const reverse = plan.mode === 'in';
    const moments = Array.from({ length: CURL_STEPS + 1 }, (_, n) => {
      const at = easeInOut(n / CURL_STEPS);
      const progress = reverse ? 1 - at : at;
      return { progress, ...curlFrame(progress, { width, height, side }) };
    });

    const under = single ? (reverse ? this.copyOfPage(old.only, 'right') : null) : this.copyOfPage(old[other], other);
    const leaf = single ? this.copyOfPage(reverse ? next.only : old.only, 'right') : this.copyOfPage(old[side], side);
    const face = single ? this.copyOfPage(null, 'right') : this.copyOfPage(next[other], other);

    // The shadow the lifted leaf throws past the fold, kept to the page it is thrown on.
    const thrown = el('div', { class: `book-thrown book-thrown-${side}` });
    const ground = el('div', { class: 'book-ground' }, thrown);
    ground.style.left = `${side === 'right' ? spine : spine - width}px`;
    thrown.style.left = `${side === 'right' ? 0 : width}px`;
    // The light and shade on the back of the leaf, along the fold.
    const sheen = el('div', { class: `book-sheen book-sheen-${side}` });
    face.classList.add('book-flap');
    face.style.left = `${spine}px`;
    face.append(sheen);
    const lifted = el('div', { class: 'book-lifted' }, face);
    layer.append(...[under, leaf, ground, lifted].filter(Boolean));

    const timing = { duration: TURN_MS, easing: 'linear', fill: 'both' };
    const animate = (node, frame) => node.animate(moments.map(frame), timing);
    // Strongest in the middle of the turn, gone when the leaf is flat at either end.
    const strength = (progress) => Math.min(1, Math.sin(Math.PI * progress) * 1.6);
    const band = (x, y, turn, towards) => `translate(${x.toFixed(2)}px, ${y}px) rotate(${turn.toFixed(2)}deg) translate(${towards}, -50%)`;
    const animations = [
      animate(leaf, ({ keep }) => ({ clipPath: polygon(keep) })),
      animate(face, ({ flap }) => ({ clipPath: polygon(flap.points), transform: `matrix(${flap.matrix.map((n) => n.toFixed(5)).join(',')})` })),
      animate(thrown, ({ progress, fold }) => ({ opacity: strength(progress), transform: band(fold.x, height / 2, fold.lean, side === 'right' ? '0%' : '-100%') })),
      animate(sheen, ({ progress, fold }) => {
        // The fold, as seen from the other face's own page.
        const x = side === 'right' ? width - fold.x : -fold.x;
        return { opacity: strength(progress), transform: band(x, height / 2, -fold.lean, side === 'right' ? '-100%' : '0%') };
      }),
    ];
    this.spreadEl.append(layer);
    this.running = { layer, animations };
    const done = Promise.all(animations.map((one) => one.finished)).catch(() => {});
    done.then(() => {
      if (this.running?.layer === layer) this.settle();
    });
  }

  // Finishes a turn at once, if there is one going.
  settle() {
    const { running } = this;
    if (!running) return;
    this.running = null;
    running.animations.forEach((one) => { try { one.cancel(); } catch { /* it had finished */ } });
    running.layer.remove();
  }

  // ---- For read aloud ----

  // Read aloud has got to a sentence: show the spread it is on, turning the page if it has to.
  reveal(item) {
    if (!this.fit) return;
    const page = item.from === null ? 0 : this.pageOfPos(item.from);
    const spread = spreadOfPage(page, this.fit.perSpread);
    if (spread !== this.spread) this.goTo(spread, 'reading');
  }

  // The first sentence that begins on a spread (or after it, if none does).
  firstItemOn(items, spread = this.spread) {
    const first = spread * (this.fit?.perSpread ?? 1);
    if (!items.length || first === 0) return 0;
    const pageOfItem = (index) => (items[index].from === null ? 0 : this.pageOfPos(items[index].from));
    let low = 0;
    let high = items.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (pageOfItem(middle) >= first) high = middle;
      else low = middle + 1;
    }
    return low;
  }

  // Which sentence reading starts from: where the reader clicked, or the first one on the spread in front of them.
  startIndex(items) {
    const { clicked } = this;
    this.clicked = null;
    if (clicked === 'title') return 0;
    if (clicked !== null) return startAt(items, clicked);
    return this.firstItemOn(items);
  }

  // ---- For the room ----

  // Where the reader is, to come back to after the words are read in again.
  place() {
    return this.anchor();
  }

  restore(anchor) {
    if (anchor === null || anchor === undefined || !this.fit) return;
    this.pages = this.countPages();
    this.paint(spreadOfPage(this.pageOfPos(anchor), this.fit.perSpread), true);
  }

  destroy() {
    cancelAnimationFrame(this.waiting);
    this.watchSize.disconnect();
    this.watchTheme.disconnect();
    this.settle();
    this.editor?.destroy();
    this.editor = null;
    this.chapterId = null;
  }
}

// The pile of pages down an outer edge, drawn as thin steps of shadow: a light line and a dark one, as the edges of sheets show.
function pileShadow(count, direction) {
  const steps = [];
  for (let at = 1; at <= count; at += 1) steps.push(`${direction * at}px ${Math.round(at / 2)}px 0 0 var(--edge-${at % 2 ? 'a' : 'b'})`);
  return steps.join(', ') || 'none';
}
