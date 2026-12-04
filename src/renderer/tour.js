// The Tutorial (docs/design/tutorial.md): a card that says one thing, a ring round the part of the window it means, and a step
// that moves on when you've done it. It's tried on a practice book. Where someone has got to is kept on this computer
// (../main/tutorial.js).
import { el, fill } from './dom.js';
import { icon } from './icons.js';

const POLL_MS = 250;
const MOVE_ON_MS = 800;
const MARGIN = 8;
const PRACTICE_CHAPTER = 'Your Turn';
const PUT_AWAY = 'The tour is put away. Help → Tutorial picks it up where you left off.';

const chaptersIn = (node) => (node.kind === 'chapter' ? [node] : node.children.flatMap(chaptersIn));

function countIn(page, matches) {
  let found = 0;
  page.editor?.state.doc.descendants((node) => {
    if (matches(node)) found += 1;
  });
  return found;
}

const lettersOn = (page) => page.editor?.state.doc.textContent.length ?? 0;
const headingsOn = (page) => countIn(page, (node) => node.type.name === 'heading');
const linksOn = (page) => countIn(page, (node) => node.marks.some((mark) => mark.type.name === 'mention'));

// Whether something on the chapter being written has grown since it was first looked at. Another chapter starts the count again.
function grew(room, memo, measure, by = 1) {
  const page = room.activePage;
  if (!page.editor || !page.chapterId) return false;
  if (memo.chapter !== page.chapterId) {
    memo.chapter = page.chapterId;
    memo.from = measure(page);
    return false;
  }
  return measure(page) >= memo.from + by;
}

// Whether something has been opened and then closed again while the step was up.
function cameAndWent(memo, there) {
  memo.seen ||= there;
  return memo.seen && !there;
}

// `target` is what the ring goes round. `write` and `chapter` are what has to be on screen for the step, which Show me arranges.
// A step without `done` is only read.
const STEPS = [
  {
    title: 'Your practice book',
    target: '#project-title',
    text: () => ['This is a copy of the sample story, made for the tour. Try anything: your own writing isn’t touched.', 'Press Next when you’re ready.'],
  },
  {
    title: 'Writing saves itself',
    target: '.page-column .page-footer',
    write: true,
    chapter: true,
    text: () => ['Click on the page and type a few words.', 'There’s no Save button. The bottom of the page says Saved when they’re safe.'],
    done: (room, memo) => grew(room, memo, lettersOn, 3) && room.activePage.saveState.dataset.state === 'saved',
  },
  {
    title: 'Chapters and books',
    target: '#add-chapter',
    write: true,
    lists: true,
    text: () => ['Press + Chapter to add one.', 'Books and parts are added the same way, and you can drag them into any order.'],
    done: (room, memo) => {
      const now = chaptersIn(room.outline).length;
      memo.from ??= now;
      return now > memo.from;
    },
  },
  {
    title: 'Headings and letters',
    target: '.page-column .style-tool',
    write: true,
    chapter: true,
    text: () => ['Type a line, then open Styles above the page and choose a heading.', 'The buttons beside it make letters bold, italic or coloured.'],
    done: (room, memo) => grew(room, memo, headingsOn),
  },
  {
    title: 'Records',
    target: '#mode-records',
    text: () => ['Records keep everything about your people, places and things.', 'Open Records at the top, then click Marit or the mule.'],
    done: (room) => room.mode === 'records' && Boolean(room.records?.page?.id),
  },
  {
    title: 'Linking a name',
    target: (room) => (room.mode === 'write' ? '#chapter-title' : '#mode-write'),
    write: true,
    chapter: true,
    text: () => ['Back in Write, click on the page, type @ and the start of a name, such as @Mar, then press Enter.', 'The name is now linked. Hold Ctrl (Cmd on a Mac) and click it to look it up beside the page.'],
    done: (room, memo) => grew(room, memo, linksOn) && !document.querySelector('.mention-pop'),
  },
  {
    title: 'Reading and listening',
    target: (room) => (room.readingMode.open ? '.reading-leave' : '.reading-button'),
    chapter: true,
    text: () => ['Open Reading mode for a big, quiet page. You can have it read to you there, too.', 'Then leave Reading mode to go on.'],
    done: (room, memo) => cameAndWent(memo, room.readingMode.open),
  },
  {
    title: 'Nothing is lost',
    target: '.history-button',
    write: true,
    chapter: true,
    text: () => ['Earlier versions of a chapter are kept as you write. Open this button to see them, then close the window.', 'What you delete waits in the Trash for 30 days.'],
    done: (room, memo) => cameAndWent(memo, Boolean(document.querySelector('#history[open], #trash[open]'))),
  },
  {
    title: 'Getting it out, and keeping it safe',
    target: '.export-button',
    text: (api) => [
      'Export makes a Word document, a print-ready PDF, an e-book and more.',
      'The app backs up your projects by itself: see Preferences → Backups. To give a project a password, choose File → This Project → Password and Lock.',
      api.claudeState ? 'Preferences → AI and Claude connects Claude, only as far as you allow in each project.' : null,
      'There’s nothing to do here. Press Next.',
    ],
  },
];

const visible = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';

// `room` is the writing room that's open, if one is. `openPractice` opens the practice book in place of whatever is open, and gives
// { room, fresh }, or null if it couldn't. `removePractice` takes the practice book away.
export function createTour({ api, room: roomNow, openPractice, removePractice, fail }) {
  // The tour that's up: { room, index, memo, armed, moving, placed, before }.
  let on = null;
  let starting = false;
  let offered = false;
  let poll = 0;

  const count = el('p', { id: 'tour-count', class: 'tour-count' });
  const title = el('h2', { id: 'tour-title' });
  const text = el('div', { id: 'tour-text' });
  const ticked = el('p', { class: 'tour-ticked', 'aria-hidden': 'true' }, icon('check'), 'Done');
  const button = (id, label, onclick, kind = '') => el('button', { id, type: 'button', class: kind, onclick }, label);
  const later = button('tour-later', 'Finish later', () => finishLater(), 'quiet');
  const back = button('tour-back', 'Back', () => show(on.index - 1));
  const showMe = button('tour-show', 'Show me', () => bringIntoView().catch((error) => fail(error.message)));
  const next = button('tour-next', 'Next', () => show(on.index + 1), 'primary');
  const remove = button('tour-remove', 'Remove it', () => takeAway());
  const keep = button('tour-keep', 'Keep it', () => stop(), 'primary');
  const card = el(
    'section',
    { id: 'tour-card', class: 'tour-card', role: 'region', 'aria-label': 'Tutorial', hidden: true },
    count,
    title,
    text,
    ticked,
    el('div', { class: 'tour-buttons' }, later, el('span', { class: 'tour-turns' }, back, showMe, next, remove, keep)),
  );
  const ring = el('div', { id: 'tour-ring', class: 'tour-ring', 'aria-hidden': 'true', hidden: true });
  // Each step is read out as it comes up.
  const said = el('p', { id: 'tour-said', class: 'tour-said', role: 'status', 'aria-live': 'polite' });
  document.body.append(ring, card, said);

  // What the ring goes round. A button that has moved into the More menu is pointed to there.
  function target() {
    const step = on && STEPS[on.index];
    if (!step) return null;
    const selector = typeof step.target === 'function' ? step.target(on.room) : step.target;
    for (const node of document.querySelectorAll(selector)) {
      if (visible(node)) return node;
      if (node.closest('.more-menu')) {
        const more = document.querySelector('.room .more-button');
        if (more && visible(more)) return more;
      }
    }
    return null;
  }

  function needsShowing(step, found) {
    if (!step) return false;
    return !found || Boolean(step.write && on.room.mode !== 'write') || Boolean(step.chapter && !on.room.activePage.chapterId);
  }

  // The card goes in a corner that leaves what it points at uncovered. Where that runs along the bottom, the card sits just above
  // it. A corner at the top is below the bar, whose buttons stay in reach. Where nowhere is free, the card is made short enough to
  // fit above or below, and scrolls.
  function settle(rect) {
    const key = [on.index, innerWidth, innerHeight, card.offsetHeight, rect && [rect.left, rect.top, rect.width, rect.height].map(Math.round)].join();
    if (key === on.placed) return;
    const scrolled = card.scrollTop;
    card.style.maxHeight = '';
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const right = innerWidth - width - MARGIN;
    const bottom = innerHeight - height - MARGIN;
    const header = document.querySelector('.room .room-header');
    const top = header && visible(header) ? header.getBoundingClientRect().bottom + MARGIN : MARGIN;
    const covers = ([x, y]) => Boolean(rect) && x < rect.right + MARGIN && x + width > rect.left - MARGIN && y < rect.bottom + MARGIN && y + height > rect.top - MARGIN;
    const fits = ([, y]) => y >= top && y + height <= innerHeight - MARGIN;
    const above = rect ? rect.top - height - 2 * MARGIN : 0;
    const free = [[right, bottom], [MARGIN, bottom]].find((spot) => !covers(spot))
      ?? [[MARGIN, above], [right, above], [right, top], [MARGIN, top]].find((spot) => fits(spot) && !covers(spot));
    let [x, y] = free ?? [right, bottom];
    if (covers([x, y])) {
      const below = innerHeight - rect.bottom - 2 * MARGIN;
      const over = rect.top - 2 * MARGIN;
      card.style.maxHeight = `${Math.round(Math.max(below, over))}px`;
      y = below >= over ? rect.bottom + MARGIN : MARGIN;
    }
    Object.assign(card.style, { left: `${Math.round(Math.max(x, MARGIN))}px`, top: `${Math.round(Math.max(y, MARGIN))}px` });
    card.scrollTop = scrolled;
    on.placed = [on.index, innerWidth, innerHeight, card.offsetHeight, rect && [rect.left, rect.top, rect.width, rect.height].map(Math.round)].join();
  }

  function place() {
    const found = target();
    const rect = found?.getBoundingClientRect() ?? null;
    ring.hidden = !rect;
    if (rect) Object.assign(ring.style, { left: `${rect.left - 4}px`, top: `${rect.top - 4}px`, width: `${rect.width + 8}px`, height: `${rect.height + 8}px` });
    const step = STEPS[on.index];
    const wanted = needsShowing(step, found);
    if (showMe.hidden === wanted) {
      if (!wanted && document.activeElement === showMe) next.focus();
      showMe.hidden = !wanted;
    }
    settle(rect);
  }

  async function openPracticeChapter(room) {
    const chapters = chaptersIn(room.outline);
    const chapter = chapters.find((one) => one.title === PRACTICE_CHAPTER) ?? chapters[0];
    if (!chapter) return;
    await room.openChapter(chapter.id);
    room.reveal(chapter.id);
  }

  async function bringIntoView() {
    const { room, index } = on;
    const step = STEPS[index];
    if (room.readingMode.open) await room.readingMode.leave();
    if (room.room.classList.contains('focus')) room.toggleFocus();
    if (step.write) await room.showMode('write');
    if (step.lists && room.room.classList.contains('lists-hidden')) {
      room.room.classList.remove('lists-hidden');
      room.splitters.apply();
    }
    if (step.chapter && room.mode === 'write' && !room.activePage.chapterId) await openPracticeChapter(room);
    if (on?.room !== room) return;
    place();
    target()?.scrollIntoView({ block: 'nearest' });
  }

  function say(...words) {
    said.textContent = words.filter(Boolean).join(' ');
  }

  function fillCard({ heading, step, lines }) {
    count.textContent = step;
    title.textContent = heading;
    fill(text, lines.filter(Boolean).map((line) => el('p', {}, line)));
    card.scrollTop = 0;
    say(step && `${step}.`, `${heading}.`, ...lines);
  }

  function show(index) {
    clearTimeout(on.moving);
    Object.assign(on, { index, moving: 0, memo: {}, placed: '' });
    card.classList.remove('tour-done');
    if (index >= STEPS.length) {
      lastCard();
      return;
    }
    const step = STEPS[index];
    // A step that's done already, as when going Back, waits to be undone and done again, or for Next.
    on.armed = !step.done?.(on.room, on.memo);
    for (const one of [later, next]) one.hidden = false;
    for (const one of [remove, keep]) one.hidden = true;
    if (index === 0 && document.activeElement === back) next.focus();
    back.hidden = index === 0;
    fillCard({ heading: step.title, step: `Step ${index + 1} of ${STEPS.length}`, lines: step.text(api) });
    place();
    api.setTutorial({ state: 'todo', step: index }).catch((error) => fail(error.message));
  }

  function lastCard() {
    const had = card.contains(document.activeElement);
    for (const one of [later, back, showMe, next]) one.hidden = true;
    for (const one of [remove, keep]) one.hidden = false;
    fillCard({
      heading: 'That’s the tour',
      step: '',
      lines: ['Help → Tutorial takes it again, and Help → Help Center explains the rest.', 'Do you want to keep the practice book to play in? If you remove it, anything you wrote in it goes too.'],
    });
    ring.hidden = true;
    settle(null);
    if (had) keep.focus();
    api.setTutorial({ state: 'done', step: 0 }).catch((error) => fail(error.message));
  }

  function tick() {
    if (!on) return;
    // Locking, or going anywhere else, puts the tour away. Where it had got to is saved already.
    if (gone()) {
      stop();
      return;
    }
    if (on.index >= STEPS.length) {
      settle(null);
      return;
    }
    place();
    const step = STEPS[on.index];
    if (!step.done || on.moving) return;
    if (!step.done(on.room, on.memo)) {
      on.armed = true;
      return;
    }
    if (!on.armed) return;
    card.classList.add('tour-done');
    say('Done.');
    on.moving = setTimeout(() => show(on.index + 1), MOVE_ON_MS);
  }

  function stop() {
    if (!on) return;
    const had = card.contains(document.activeElement);
    const { room } = on;
    clearInterval(poll);
    clearTimeout(on.moving);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', tick);
    on = null;
    card.hidden = true;
    ring.hidden = true;
    said.textContent = '';
    if (had && !room.left) room.activePage.focus();
  }

  function finishLater() {
    const { room } = on;
    stop();
    if (!room.left) room.showInfo(PUT_AWAY);
  }

  async function takeAway() {
    stop();
    try {
      await removePractice();
    } catch (error) {
      fail(error.message);
    }
  }

  // Esc puts the tour away, unless something else is waiting for it: a window, a menu, a list, a box being typed in, Reading mode,
  // Focus mode or reading aloud.
  function escapeIsOurs(event) {
    if (document.querySelector('dialog[open], .popup-menu, .mention-pop, .record-picker, .more-menu:not([hidden])')) return false;
    if (card.contains(event.target)) return true;
    const { room } = on;
    if (room.readingMode.open || room.room.classList.contains('focus') || room.reading.bar) return false;
    return !event.target.closest?.('input, select, textarea:not(.chapter-title), .page-find');
  }

  function onKey(event) {
    if (event.key === 'F6' && !document.querySelector('dialog[open]')) {
      // F6 goes to the card and back again.
      event.preventDefault();
      event.stopPropagation();
      if (card.contains(document.activeElement)) {
        if (on.before?.isConnected) on.before.focus();
        else on.room.activePage.focus();
      } else {
        on.before = document.activeElement;
        (on.index >= STEPS.length ? keep : next).focus();
      }
      return;
    }
    if (event.key !== 'Escape' || !escapeIsOurs(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (on.index >= STEPS.length) stop();
    else finishLater();
  }

  // Whether the room the tour was in has gone.
  const gone = () => roomNow() !== on.room || on.room.left;

  async function start() {
    if (on && gone()) stop();
    if (on) {
      (on.index >= STEPS.length ? keep : next).focus();
      return;
    }
    if (starting) return;
    starting = true;
    try {
      const status = await api.tutorialStatus();
      const entered = await openPractice();
      if (!entered) return;
      const { room, fresh } = entered;
      const index = !fresh && status.state === 'todo' && status.step < STEPS.length ? status.step : 0;
      if (index === 0) await openPracticeChapter(room);
      if (roomNow() !== room) return;
      on = { room, index, memo: {}, moving: 0, placed: '' };
      card.hidden = false;
      show(index);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', tick);
      poll = setInterval(tick, POLL_MS);
      next.focus();
    } catch (error) {
      fail(error.message);
    } finally {
      starting = false;
    }
  }

  function welcome(status) {
    const resume = status.state === 'todo' && Boolean(status.practice);
    const close = () => {
      dialog.close();
      dialog.remove();
    };
    const go = button('tour-start', resume ? 'Carry on' : 'Start', () => {
      close();
      start();
    }, 'primary');
    const dialog = el(
      'dialog',
      { id: 'tour-welcome', class: 'dialog tour-welcome', 'aria-labelledby': 'tour-welcome-title', onclose: () => dialog.remove() },
      el('h2', { id: 'tour-welcome-title' }, resume ? 'Pick up the tour where you left off?' : 'Would you like a hands-on tour?'),
      el('p', {}, resume ? `You were on step ${status.step + 1} of ${STEPS.length}, in the practice book.` : 'It uses a practice book, so your own writing isn’t touched. It takes a few minutes.'),
      el('p', { class: 'quiet-note' }, 'Help → Tutorial starts it at any time.'),
      el(
        'div',
        { class: 'dialog-actions' },
        button('tour-never', 'Don’t ask again', () => {
          close();
          api.setTutorial({ state: 'never' }).catch((error) => fail(error.message));
        }, 'quiet'),
        button('tour-not-now', 'Not now', close),
        go,
      ),
    );
    document.body.append(dialog);
    dialog.showModal();
    go.focus();
  }

  // Offers the tour, if it's due: once in a run of the app, and never over a lock screen or a window that's open.
  async function offer() {
    const busy = () => offered || on || starting || document.querySelector('dialog[open], #lock-screen');
    if (busy()) return;
    try {
      const status = await api.tutorialStatus();
      if (!status.offer || busy()) return;
      offered = true;
      await api.tutorialOffered();
      welcome(status);
    } catch {
      // An offer that can't be made is no reason to interrupt anyone. Help → Tutorial says what's wrong.
    }
  }

  return { start, offer };
}
