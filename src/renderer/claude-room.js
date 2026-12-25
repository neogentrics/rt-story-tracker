// Connect Claude, as the writing screen sees it: the button on the bar, waiting for a pause in the typing before Claude changes
// something there, and reading again whatever was changed.
import { findNode } from '../shared/outline.js';
import { openClaude } from './claude-dialog.js';
import { el } from './dom.js';
import { icon } from './icons.js';

// A page counts as not being typed on this long after its last change, and a change waits this long for that.
const QUIET_MS = 2500;
const LONGEST_WAIT_MS = 30000;
const LOOK_AGAIN_MS = 250;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const chaptersOf = (node) => (node.kind === 'chapter' ? [node] : node.children.flatMap(chaptersOf));
const waiting = (count) => `${count} ${count === 1 ? 'suggestion' : 'suggestions'} waiting`;

export class ClaudeInRoom {
  constructor(room, { api, preferences }) {
    this.room = room;
    this.api = api;
    this.preferences = preferences;
    this.state = null;
    // The pages being kept still, by the number the app gave each wait.
    this.holds = new Map();
    this.dialog = null;
    this.badge = el('span', { class: 'claude-count', 'aria-hidden': 'true', hidden: true });
    // It's on the bar only where there's something behind it: Connect Claude on, or suggestions waiting.
    this.button = el('button', { class: 'bar-button claude-button', title: 'Claude', 'aria-label': 'Claude', hidden: true, onclick: () => this.open() }, icon('claude'), this.badge);
  }

  async start() {
    this.show(await this.api.claudeState());
  }

  show(state) {
    if (!state || this.room.left) return;
    this.state = state;
    const label = state.waiting ? `Claude: ${waiting(state.waiting)}` : 'Claude';
    this.button.title = label;
    this.button.setAttribute('aria-label', label);
    this.badge.textContent = state.waiting > 99 ? '99+' : String(state.waiting);
    this.badge.hidden = !state.waiting;
    const hidden = !state.on && !state.waiting;
    if (this.button.hidden !== hidden) {
      this.button.hidden = hidden;
      this.room.barFit?.fit();
    }
  }

  open() {
    return this.room.attempt(async () => {
      if (this.room.readingMode.open) await this.room.readingMode.leave();
      await this.room.flush();
      this.dialog = await openClaude({
        api: this.api,
        before: () => this.room.flush(),
        apply: (result) => this.apply(result),
        goTo: (entry) => this.goTo(entry),
        preferences: this.preferences,
        onClosed: (dialog) => {
          if (this.dialog === dialog) this.dialog = null;
        },
      });
    });
  }

  goTo({ itemId, kind }) {
    return this.room.attempt(async () => {
      if (kind === 'chapter') {
        await this.room.openChapterFromRecords(itemId);
        return;
      }
      await this.room.showMode('records');
      await this.room.records.openRecord(itemId);
    });
  }

  // '*' is every page with something on it, for a change that can reach more than one chapter.
  pagesShowing(itemId) {
    return this.room.savingPages().filter((page) => (itemId === '*' ? Boolean(page.chapterId ?? page.id) : (page.chapterId ?? page.id) === itemId));
  }

  typingIn(pages) {
    if (!pages.length) return false;
    // A list to pick from, after an @ or for a link, is part of typing.
    if (document.querySelector('.mention-pop, .record-picker')) return true;
    return pages.some((page) => Date.now() - page.saver.touchedAt < QUIET_MS || [page.editor, page.printEditor].some((editor) => editor?.view.composing));
  }

  // Answers when `itemId` can be changed: nobody has typed there for a moment, what's there is saved, and those pages are kept
  // still until letGo(token).
  async hold(token, itemId) {
    const { room } = this;
    const until = Date.now() + LONGEST_WAIT_MS;
    for (;;) {
      if (room.left || room.stopped) return { ok: false, why: 'closed' };
      const read = room.reading.page?.chapterId;
      if (room.reading.playing && (itemId === '*' ? Boolean(read) : read === itemId)) return { ok: false, why: 'reading' };
      if (!this.typingIn(this.pagesShowing(itemId))) break;
      if (Date.now() >= until) return { ok: false, why: 'typing' };
      await sleep(LOOK_AGAIN_MS);
    }
    const pages = this.pagesShowing(itemId);
    this.keepStill(token, pages);
    try {
      for (const page of pages) {
        await page.flush();
        // A change canon lock refused is still only on the page.
        if (page.refused) throw new Error('Not saved.');
      }
    } catch {
      this.letGo(token);
      return { ok: false, why: 'unsaved' };
    }
    return { ok: true };
  }

  paneOf(page) {
    const { room } = this;
    if (page === room.page) return room.pageRoot;
    if (page === room.secondPage) return room.secondRoot;
    if (page === room.lookup.page) return room.lookup.root;
    if (page === room.timeline?.page) return room.timeline.side;
    return room.records.pane;
  }

  keepStill(token, pages) {
    const panes = pages.map((page) => this.paneOf(page));
    const focused = document.activeElement;
    const at = panes.findIndex((pane) => pane.contains(focused));
    panes.forEach((pane) => { pane.inert = true; });
    this.holds.set(token, { panes, focused: at < 0 ? null : focused, page: pages[at] });
  }

  letGo(token) {
    const held = this.holds.get(token);
    if (!held) return;
    this.holds.delete(token);
    held.panes.forEach((pane) => { pane.inert = false; });
    const { focused, page } = held;
    // The keyboard goes back where it was, unless it has gone somewhere else since. At once: the editor's own focus command
    // waits for the next frame, and a letter typed before then would go nowhere.
    if (!focused || (document.activeElement && document.activeElement !== document.body)) return;
    if (focused.isConnected) focused.focus({ preventScroll: true });
    else if (page.chapterId) page.editor?.view.focus();
    else if (focused.id) document.getElementById(focused.id)?.focus({ preventScroll: true });
  }

  // Something happened on the app's side. Where it says `release`, the pages kept still for it are let go.
  async changed(event) {
    const { room } = this;
    if (room.left) return;
    this.show(event.state);
    try {
      if (!room.stopped) await this.apply(event);
    } catch (error) {
      room.showMessage(error.message);
    } finally {
      if (event.release) this.letGo(event.release);
    }
    // A notice never covers a message about something that went wrong.
    const wrong = !room.message.hidden && !room.message.classList.contains('info');
    if (event.notice && !room.left && !wrong) room.showInfo(event.notice, { label: 'See', run: () => this.open() });
    await this.dialog?.refresh();
  }

  // Reads again what was changed, added or taken away.
  async apply({ outline, itemId, removed, records, state }) {
    const { room } = this;
    this.show(state);
    if (outline) room.outline = outline;
    if (itemId) {
      if (removed) await this.takeAway(itemId);
      else await this.readAgain(itemId);
    }
    if (outline) room.renderListsWhenFree();
    if (itemId || records) {
      await room.records?.refresh();
      if (room.mode === 'timeline') await room.timeline.refresh();
    }
  }

  async readAgain(itemId) {
    for (const page of this.pagesShowing(itemId)) await page.refresh();
    const { readingMode, reading } = this.room;
    if (readingMode.open && (itemId === '*' ? Boolean(readingMode.shown) : readingMode.shown?.id === itemId) && !reading.playing) await readingMode.reload();
  }

  async takeAway(itemId) {
    const { room } = this;
    if (room.readingMode.open && room.readingMode.shown?.id === itemId) room.readingMode.close();
    if (room.secondPage?.chapterId === itemId) await room.closeBeside();
    if (room.page.chapterId === itemId) {
      await room.page.clear();
      room.chapterId = null;
      const book = room.bookId && findNode(room.outline, room.bookId);
      const next = book && chaptersOf(book)[0];
      if (next) await room.openChapter(next.id);
    }
    room.lookup.forget(itemId);
    await room.records?.forget(itemId);
    await room.timeline?.forget(itemId);
  }

  destroy() {
    for (const token of [...this.holds.keys()]) this.letGo(token);
    this.dialog?.close();
  }
}
