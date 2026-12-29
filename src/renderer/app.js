import { resolveKeys, SHORTCUTS, showKeys } from '../shared/shortcuts.js';
import { openQuick } from './quick-dialog.js';
import { openToolbarDialog } from './toolbar-dialog.js';
import { IdleClock } from '../shared/idle.js';
import { LAST_SAVE_MS, LOCK_WAIT_MS, within } from '../shared/saver.js';
import { el } from './dom.js';
import { applyLook, useAddedFonts } from './look.js';
import { showThemeNote } from './theme-note.js';
import { createAddedFonts } from './appearance.js';
import { openAbout } from './about-dialog.js';
import { openCatalog } from './catalog-dialog.js';
import { openFolderImport } from './folder-import.js';
import { openReadingOrder } from './reading-order-dialog.js';
import { openWhatsLeft } from './whats-left-dialog.js';
import { openHelp } from './help-dialog.js';
import { askFirstStart, offerBookFolder } from './first-start-dialog.js';
import { offerLinkAll } from './link-all-dialog.js';
import { stopShortcutCapture } from './shortcuts-editor.js';
import { openPreferences, settingsChanged } from './prefs.js';
import { listenForVoiceDownload } from './reading-prefs.js';
import { renderFailure, renderHome } from './home.js';
import { renderLock } from './lock-screen.js';
import { askNewPassword, openSecurity } from './security-dialog.js';
import { createTour } from './tour.js';
import { openTrash } from './trash.js';
import { WritingRoom } from './writing-room.js';
import { createUpdateNotice } from '../main/core/update-notice/update-notice.js';
import '../main/core/whats-new/whats-new.js'; // sets window.RTWhatsNew
import { openBible } from './bible-dialog.js';
import { forms } from './forms.js';

const api = window.storyTracker;
const addedFonts = createAddedFonts(api);
const root = document.getElementById('app');
const LAST_PROJECT = 'lastProject';

const remember = {
  get: (key) => localStorage.getItem(key),
  set: (key, value) => localStorage.setItem(key, value),
};

const IDLE_CHECK_MS = 15000;
// A lock that has waited this long for saving says what it's doing.
const SAY_SAVING_MS = 1000;
const LOCK_AGAIN_MS = 500;
const LOCK_WAITING = 'This project will lock as soon as the app has finished what it’s doing.';
// What the lock screen says when the lock couldn't wait for saving. It names nothing in the project, because it's locked.
const SAVED_ANYWAY = 'Saving didn’t finish in time, so the project was locked. What was on the page was saved as it locked.';
const MAYBE_UNSAVED = 'Saving didn’t finish in time, so the project was locked anyway. Your latest changes may not be saved. When you open it, check what you were working on.';
const idle = new IdleClock();

let room = null;
let lockedOpen = false;

function ready() {
  document.body.dataset.state = 'ready';
}

// `practice` is the Tutorial's own book: the project the app opens next time stays the one it was, and nothing sent from another
// app is offered to it.
async function enterRoom(opened, { practice = false } = {}) {
  if (!practice) remember.set(LAST_PROJECT, opened.id);
  lockedOpen = Boolean(opened.locked);
  idle.used();
  room = new WritingRoom(root, opened, { api, onLibrary: leaveRoom, onPreferences: (section) => openPreferences(api, section ? { section } : {}, addedFonts), onSecurity: showSecurity, onReopen: reopenWith, remember, onUsed: () => idle.used() });
  // The dot for a waiting update moves to this screen's Preferences button.
  notice?.refresh();
  await room.start();
  ready();
  if (!practice) await room.showInbox();
  if (!practice) await offerKeep();
}

// A document from another app. With a project open it's offered now. If not, the library says so, and it's offered as soon
// as a project opens, which for a locked one is after its password.
async function documentsChanged() {
  if (room) await room.showInbox();
  else if (document.querySelector('.project-list, .start-form') && !document.querySelector('#lock-screen')) await showHome();
}

// Another computer's copy has replaced the open book: leave this screen and show the book that is open now.
async function reopenWith(opened) {
  room?.leave();
  room = null;
  await enterRoom(opened);
}

function showSecurity() {
  if (!room) return null;
  return openSecurity({
    api,
    beforeChange: () => room?.flush(),
    onChanged: (opened) => { lockedOpen = Boolean(opened.locked); },
    onLock: () => lockProject(),
    onError: (text) => room?.showMessage(text),
  }).then(
    // When its window is closed, not while it is open.
    () => document.getElementById('security')?.addEventListener('close', () => { offerKeep(); }, { once: true }),
    (error) => room?.showMessage(error.message),
  );
}

// Once, after the first book has a password and the person said they hadn't used the app before or skipped the question: the offer of
// a book folder. A window that is open now keeps it for later, because asking uses it up.
async function offerKeep() {
  if (!room || document.querySelector('dialog[open], #lock-screen')) return;
  let said;
  try {
    said = await api.firstStartOffer();
  } catch {
    return;
  }
  if (said?.show) await offerBookFolder({ onOpen: () => room?.showBookFolder() });
}

let locking = null;
// A lock to be carried out as soon as it can be.
let insisted = false;

// One lock at a time, however many times it's asked for while one is under way. The lock after idle time (`unused`) is asked for
// again later if the app is still unused. Any other is kept until it's done.
function lockProject({ unused = false } = {}) {
  if (!unused) insisted = true;
  // Asked to lock, it stops reading aloud at once, without waiting for the saving or for a job to end.
  if (!unused && lockedOpen && room?.reading.playing) room.reading.pause();
  locking ??= saveThenLock().finally(() => {
    locking = null;
    insisted = false;
  });
  return locking;
}

// Unsaved words are saved first, and if saving fails, the project stays open. But a lock doesn't wait forever: when saving doesn't
// finish in time, every page tries once more, and the project locks whether or not that worked. Says whether to go on, and with
// what to tell the author on the lock screen.
async function saveForLock(held) {
  let said = false;
  const saying = setTimeout(() => {
    said = true;
    held.showInfo('Saving your latest changes before locking…');
  }, SAY_SAVING_MS);
  try {
    if ((await within(held.flush(), LOCK_WAIT_MS)).done) return { go: true, said, note: null };
    // However the last try goes wrong, the lock goes ahead.
    const saved = await within(held.saveNow(), LAST_SAVE_MS).then((last) => last.done && last.value, () => false);
    return { go: true, said, note: saved ? SAVED_ANYWAY : MAYBE_UNSAVED };
  } catch (error) {
    held.showMessage(`Stayed open, because your latest changes aren’t saved yet: ${error.message}`);
    return { go: false };
  } finally {
    clearTimeout(saying);
  }
}

// A lock the app can't carry out yet, because it's in the middle of something that uses the project, waits and asks again. Each
// time it saves again first, because the author may have typed since.
async function saveThenLock() {
  if (!room || !lockedOpen) return;
  const held = room;
  const { projectId } = held;
  let waiting = false;
  for (;;) {
    const saving = await saveForLock(held);
    if (!saving.go) return;
    // The project was left while this waited.
    if (room !== held) return;
    // Or its password was taken off, so there's nothing to lock.
    if (!lockedOpen) break;
    if (await api.lockNow()) {
      await putAway(held, projectId, saving.note);
      return;
    }
    if (!insisted) {
      if (saving.said) held.clearMessage();
      return;
    }
    if (!waiting || saving.said) held.showInfo(LOCK_WAITING);
    waiting = true;
    await new Promise((resolve) => { setTimeout(resolve, LOCK_AGAIN_MS); });
  }
  if (waiting) held.clearMessage();
}

// Whatever was open goes with the project.
async function putAway(held, projectId, note) {
  // A page that's still trying mustn't save later, over the project once it's open again.
  held.stopSaving();
  stopShortcutCapture();
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  held.leave();
  room = null;
  lockedOpen = false;
  await showLock({ id: projectId, stay: true, note });
}

function watchForIdle() {
  const active = () => idle.used();
  for (const event of ['keydown', 'pointerdown', 'pointermove', 'wheel']) document.addEventListener(event, active, { passive: true, capture: true });
  setInterval(async () => {
    if (!room || !lockedOpen) return;
    const { lockAfter } = await api.settings();
    // Reading aloud and audio being made count as using the app (../shared/idle.js).
    if (room && idle.due(lockAfter, room.inUse())) await lockProject({ unused: true });
  }, IDLE_CHECK_MS);
}

async function opened(result) {
  await enterRoom(result);
  if (result.mustReset) {
    document.getElementById('inbox')?.remove();
    await askNewPassword(api);
    await room.showInbox();
  }
}

// stay is for a project that has just been locked: opening it again straight away would undo that.
async function showLock({ id, title, stay = false, note = null }) {
  const info = await api.lockInfo(id);
  if (!stay && info.computer.quick && !info.computer.code) {
    try {
      await opened(await api.unlock({ id, how: 'computer' }));
      return;
    } catch {
      // This computer's way in didn't work, so the screen below offers the others.
    }
  }
  renderLock(root, {
    title: title ?? (info.label || 'Locked project'),
    computer: info.computer,
    note,
    open: async (request) => opened(await api.unlock({ id, ...request })),
    onBack: () => run(showLibrary),
  });
  ready();
}

function showFileLock({ file, label }) {
  renderLock(root, {
    title: label || 'Locked project',
    computer: { on: false, code: false, quick: false },
    open: async (request) => {
      const result = await api.importLocked({ file, ...request });
      if (result) await opened(result);
      else await showHome();
    },
    onBack: () => run(showLibrary),
  });
  ready();
}

async function showHome() {
  const [projects, waiting] = await Promise.all([api.listProjects(), api.inboxList()]);
  renderHome(root, {
    api,
    onPreferences: () => openPreferences(api, {}, addedFonts),
    projects,
    waiting,
    onOpen: (id) => run(async () => enterRoom(await api.openProject(id))),
    onUnlock: (project) => run(() => showLock(project)),
    onCreate: (title, kind) => run(async () => enterRoom(await api.createProject(title, kind))),
    onSample: () => run(async () => enterRoom(await api.createSample())),
    onOpenFile: () => openProjectFile(),
    onFindFiles: () => run(async () => {
      const folder = await api.chooseFolder();
      if (!folder) return;
      let made = null;
      await openFolderImport({
        api,
        chosen: folder,
        makeProject: async () => { made = await api.createProject(folder.name); },
        onDone: async (outline) => {
          await enterRoom(await api.openProject(made.id));
          if (outline) await room.afterFolderImport(outline);
        },
        onError: (text) => (room ? room.showMessage(text) : window.alert(text)),
      });
    }),
    onTrashProject: (project) => {
      if (window.confirm(`Move “${project.title}” to the Trash? It waits there for 30 days.`)) {
        run(async () => {
          await api.trashProject(project.id);
          await showHome();
        });
      }
    },
    onShowTrash: () => showProjectTrash(),
    onCatalog: () => showCatalog(),
    onWhatsLeft: () => showWhatsLeft(),
    onRemoveSample: (id) => {
      const sure = window.confirm('Remove the sample? Anything you wrote in it goes with it.');
      if (sure) run(async () => {
        await api.removeSample(id);
        await showHome();
      });
    },
    onRemovePractice: (id) => {
      const sure = window.confirm('Remove the practice book? Anything you wrote in it goes with it.');
      if (sure) run(async () => {
        await api.removePractice(id);
        if (remember.get(LAST_PROJECT) === id) localStorage.removeItem(LAST_PROJECT);
        await showHome();
      });
    },
  });
  notice?.refresh();
  ready();
}

// The library, where the Tutorial is offered if it hasn't been yet in this run.
async function showLibrary() {
  await showHome();
  await askFirstStartQuestion();
  // Link all is asked next, once, and the Tutorial waits for the answer.
  await offerLinkAll(api);
  tour.offer();
}

// "Have you used RT Story Tracker before?", before anything else on a new computer. Gives true if it was asked. A yes can bring a copy of
// the book in from the book folder, the way File, Open does.
async function askFirstStartQuestion({ again = false } = {}) {
  let state;
  try {
    state = again ? await api.firstStartAgain() : await api.firstStartStatus();
  } catch {
    return false;
  }
  if (!state?.ask || document.querySelector('#lock-screen, dialog[open]')) return false;
  const { brought } = await askFirstStart({ api, state });
  if (brought) await openProjectFile(null, () => api.firstStartBring(brought));
  return true;
}

// Help, Start over with the first-start question. Whatever was answered before, it is asked again.
async function startOver() {
  for (const id of ['preferences', 'help-dialog', 'about-dialog', 'tour-welcome']) document.getElementById(id)?.remove();
  if (document.querySelector('dialog[open]')) return;
  if (await askFirstStartQuestion({ again: true })) tour.offer();
}

// Failures on the home screen are shown there, and never leave the author at an empty window.
async function run(work) {
  try {
    await work();
  } catch (error) {
    renderFailure(root, error.message);
    document.body.dataset.state = 'failed';
  }
}

// View, Book Catalog, or the link in the Library. What's being written is saved first, so the word counts are today's. Not over the
// lock screen, and not on top of another window.
async function showCatalog() {
  const held = room;
  const fail = (text) => (room ? room.showMessage(text) : window.alert(text));
  try {
    await held?.flush();
    if (room !== held || document.querySelector('#lock-screen, dialog[open]')) return;
    const open = held?.projectId;
    await openCatalog({ api, onError: fail, canSend: (book) => Boolean(open) && book.projectId === open, onSend: (book) => held.showSendToPress(book.id, { onBack: () => { if (room === held) showCatalog(); } }) });
  } catch (error) {
    if (!held?.stopped) fail(error.message);
  }
}

// View, What's Left, or the link in the Library. The same care as the catalog: what's being written is saved first.
async function showWhatsLeft() {
  const held = room;
  const fail = (text) => (room ? room.showMessage(text) : window.alert(text));
  try {
    await held?.flush();
    if (room !== held || document.querySelector('#lock-screen, dialog[open]')) return;
    await openWhatsLeft({ api, onError: fail });
  } catch (error) {
    if (!held?.stopped) fail(error.message);
  }
}

// View, Reading Order: the open project's books in publication order and in story order.
async function showReadingOrder() {
  const held = room;
  const fail = (text) => (room ? room.showMessage(text) : window.alert(text));
  try {
    await held?.flush();
    if (room !== held || document.querySelector('#lock-screen, dialog[open]')) return;
    await openReadingOrder({ api, onError: fail });
  } catch (error) {
    if (!held?.stopped) fail(error.message);
  }
}

function showProjectTrash() {
  return run(() =>
    openTrash({
      title: 'Projects in the Trash',
      load: () => api.listProjectTrash(),
      restore: async (id) => {
        await api.restoreProject(id);
        if (!room) await showHome();
      },
      onError: (text) => window.alert(text),
    }));
}

// A project file from the menu, a double-click, or a backup. If it replaces the open project, that closes first.
async function openProjectFile(file, bring = () => api.importProject(file)) {
  const held = room;
  try {
    await held?.flush();
    if (room !== held) return;
    const id = await bring();
    if (!id) return;
    if (id.locked) {
      room?.leave();
      room = null;
      await api.closeProject();
      showFileLock(id);
      return;
    }
    room?.leave();
    room = null;
    await enterRoom(await api.openProject(id));
  } catch (error) {
    // The project locked while this waited for saving. What it was waiting to do is dropped, with nothing to say about it.
    if (held?.stopped) return;
    if (room) room.showMessage(error.message);
    else window.alert(error.message);
  }
}

async function exportProject() {
  const held = room;
  if (!held) return;
  try {
    await held.flush();
    const file = await api.exportProject();
    if (file) room.showInfo(`Saved a copy to ${file}`);
  } catch (error) {
    if (room === held) held.showMessage(error.message);
  }
}

async function leaveRoom() {
  const held = room;
  try {
    await held?.flush();
  } catch (error) {
    // If the project locked while this waited, it has been left, and what's on screen now is something else.
    if (room === held) room?.showMessage(`Stayed here, because your latest changes aren’t saved yet: ${error.message}`);
    return;
  }
  if (room !== held) return;
  room?.leave();
  room = null;
  localStorage.removeItem(LAST_PROJECT);
  await run(async () => {
    await api.closeProject();
    await showLibrary();
  });
}

// The Tutorial's practice book, in place of whatever is open, once that has been saved. Gives { room, fresh }, or null.
async function enterPractice() {
  const held = room;
  try {
    await held?.flush();
  } catch (error) {
    if (room === held) held?.showMessage(`Stayed here, because your latest changes aren’t saved yet: ${error.message}`);
    return null;
  }
  if (room !== held) return null;
  held?.leave();
  room = null;
  let entered = null;
  await run(async () => {
    if (held) await api.closeProject();
    const { opened, fresh } = await api.openPractice();
    await enterRoom(opened, { practice: true });
    entered = { room, fresh };
  });
  return entered;
}

// From the Tutorial's last card, with the practice book open. It's going, so nothing on its pages needs saving.
async function removeOpenPractice() {
  const held = room;
  if (!held) return;
  held.stopSaving();
  held.leave();
  room = null;
  await run(async () => {
    const { practice } = await api.tutorialStatus();
    await api.removePractice(practice);
    if (remember.get(LAST_PROJECT) === practice) localStorage.removeItem(LAST_PROJECT);
    await showHome();
  });
}

const tour = createTour({
  api,
  room: () => room,
  openPractice: enterPractice,
  removePractice: removeOpenPractice,
  fail: (text) => (room ? room.showMessage(text) : window.alert(text)),
});

// Help, Tutorial. Preferences, Help and About make way for it. Any other window is finished with first.
function startTutorial() {
  for (const id of ['preferences', 'help-dialog', 'about-dialog', 'tour-welcome']) document.getElementById(id)?.remove();
  if (!document.querySelector('dialog[open]')) tour.start();
}

// The update card, the same in every Recon Towers app (recon-core's update-notice). This app has no Help button, so after Later
// the dot sits on Preferences.
let notice = null;
let updateUrl = '';

// Why the app can't be restarted this moment, or nothing.
const cantRestart = () => (document.getElementById('audio-export') ? 'Finish or close Export as audio first.' : '');

// Before the window closes, or the app restarts to update.
// What the app's own process is told when a close is waiting on a question, not on a failed save.
const STILL_TYPING = 'still-typing';

async function saveForClose() {
  // A box that saves when it's left, such as a name being changed, is left first.
  document.activeElement?.blur?.();
  await room?.saveForClose();
}

// What's being typed is saved before the app is closed to update.
async function restartToUpdate() {
  if (cantRestart()) throw new Error(cantRestart());
  if (!(await forms.confirmAll())) return;
  await saveForClose();
  await api.installUpdate();
}

// In a narrow window Preferences moves into the More menu, so the dot goes on More instead.
function preferencesButton() {
  const button = document.querySelector('.prefs-button, #library-prefs');
  return button?.closest('.more-menu') ? button.closest('.more-wrap').querySelector('.more-button') : button;
}
// The bar fits itself first.
window.addEventListener('resize', () => requestAnimationFrame(() => requestAnimationFrame(() => notice?.refresh())));

function showUpdate(status) {
  notice ??= createUpdateNotice({
    onRestart: () => restartToUpdate().catch((error) => room?.showMessage(error.message)),
    onDownload: () => window.open(updateUrl, '_blank', 'noreferrer'),
    canRestart: cantRestart,
    dotTarget: preferencesButton,
  });
  updateUrl = status?.url ?? '';
  updateReady = status?.state === 'ready';
  notice.update(status ?? {});
}
let updateReady = false;

// What can be done without leaving Reading mode. Anything else needs the rest of the app, so Reading mode is left for it first.
const KEEPS_READING = new Set([
  'reading-mode', 'reading-book', 'read-aloud', 'print', 'export-book', 'export', 'open-file', 'library', 'preferences', 'settings-changed',
  'help-center', 'shortcuts', 'about', 'security', 'lock', 'auto-lock', 'restart-to-update', 'dictionary-changed',
]);

// RT Press started this app to ask for a book ("Import from RT Story Tracker"). Nothing is sent by this: the questions and the last Yes
// are the ones Send to RT Press always asks. It waits for the app to be ready, since it may have been started just for this.
async function pressImport() {
  for (let waited = 0; document.body.dataset.state !== 'ready' && waited < 300; waited += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  if (room?.bookId) {
    room.showInfo('RT Press wants to import a book. Answer the questions to send the book that’s open.');
    await room.showSendToPress();
    return;
  }
  const words = 'RT Press wants to import a book. Open the project that has it, open the book, then choose File, This Project, Send to RT Press.';
  if (room) room.showMessage(words);
  else window.alert(words);
}

async function showBible() {
  const held = room;
  const fail = (text) => (room ? room.showMessage(text) : window.alert(text));
  if (!held) return window.alert('Open a project first.');
  try {
    await held.flush();
    if (room !== held || document.querySelector('#lock-screen, dialog[open]')) return;
    await openBible({ api, onError: fail });
  } catch (error) {
    fail(error.message);
  }
}

let whatsNew = null;
let whatsNewDialog = null;

/** What changed: once after an update (`onStart`), and from Help whenever it's asked for. Done when the window is closed. */
async function showWhatsNew(onStart = false) {
  const notes = await api.whatsNew(onStart);
  if (!notes && onStart) return;
  whatsNew ??= window.RTWhatsNew.create({ openOnline: () => api.openLink('notes'), onBuilt: (dialog) => { whatsNewDialog = dialog; } });
  const { version } = await api.status();
  whatsNew.show({ heading: `What’s new in RT Story Tracker ${version}`, entries: notes?.entries ?? [] });
  await new Promise((closed) => whatsNewDialog.addEventListener('close', closed, { once: true }));
}

// Every command that the menus have, by name, with its key. Choosing one does what the menu would.
async function showPalette() {
  const { shortcuts } = await api.settings();
  const platform = /mac/i.test(navigator.platform) ? 'darwin' : 'win32';
  const keys = resolveKeys(shortcuts, platform);
  const entries = SHORTCUTS.flatMap((group) => group.items)
    .filter((item) => item.command !== 'palette')
    .map((item) => ({ name: item.does, detail: keys[item.id] ? showKeys(keys[item.id], platform) : '', run: () => onMenu(item.command) }));
  openQuick({ label: 'Type a command', entries: async () => entries, failed: (error) => room?.showMessage(error.message) });
}

// A link in a Help Center guide: a setting to open, or something to start.
document.addEventListener('help-do', ({ detail }) => {
  const [what, section] = detail.split(':');
  document.getElementById('help-dialog')?.close();
  if (what === 'preferences') openPreferences(api, { section }, addedFonts);
  else onMenu(what);
});

function onMenu(command) {
  stopShortcutCapture();
  if (room?.readingMode.open && !KEEPS_READING.has(command)) {
    room.readingMode.leave().then(() => onMenu(command));
    return;
  }
  if (command === 'reading-mode') room?.readingMode.toggle();
  if (command === 'reading-book') room?.readingMode.toggleBook();
  if (command === 'library') leaveRoom();
  if (command === 'whats-new') run(() => showWhatsNew());
  if (command === 'bible') showBible();
  if (command === 'notion-import') room?.notionImport();
  if (command === 'catalog') showCatalog();
  if (command === 'whats-left') showWhatsLeft();
  if (command === 'press-import') pressImport();
  if (command === 'reading-order') showReadingOrder();
  if (command === 'new-chapter') room?.newChapterFromMenu();
  if (command === 'new-book') room?.newBookFromMenu();
  if (command === 'preferences') openPreferences(api, {}, addedFonts);
  if (command === 'settings-changed') {
    api.settings().then((saved) => {
      applyLook(saved);
      settingsChanged(saved);
    });
  }
  if (command === 'find') room?.find();
  if (command === 'search-all') room?.searchAll();
  if (command === 'check-links') room?.showCheckLinks();
  if (command === 'insert-citation') room?.insertCitation();
  if (command === 'sources') room?.showSources();
  if (command === 'replace') room?.find({ replacing: true });
  if (command === 'context-comment') room?.commentOnSelection();
  if (command === 'ai-settings') openPreferences(api, { section: 'ai' }, addedFonts);
  else if (command.startsWith('ai-')) room?.aiHelp(command.slice(3));
  if (command === 'bookmark-add') room?.addBookmark();
  if (command === 'bookmarks') room?.bookmarks();
  if (command === 'find-next') room?.findStep(1);
  if (command === 'find-previous') room?.findStep(-1);
  if (command === 'restart-to-update' && updateReady) restartToUpdate().catch((error) => room?.showMessage(error.message));
  if (command === 'jot-idea') room?.jotIdea();
  if (command === 'dictionary-changed') room?.wordsChanged().catch((error) => room?.showMessage(error.message));
  if (command === 'about') openAbout(api);
  if (command === 'tutorial') startTutorial();
  if (command === 'first-start') startOver();
  if (command === 'help-center') openHelp({ page: 'center', api });
  if (command === 'shortcuts') openHelp({ page: 'shortcuts', api });
  if (command === 'focus') room?.toggleFocus();
  if (command === 'show-write') room?.showMode('write');
  if (command === 'show-records') room?.showMode('records');
  if (command === 'show-timeline') room?.showMode('timeline');
  if (command === 'lookup') room?.toggleLookup();
  if (command === 'quick-open') room?.quickOpen();
  if (command === 'palette') showPalette();
  if (command === 'customize-toolbar') {
    const bar = document.querySelector('.format-bar');
    if (bar) api.settings().then(({ toolbar }) => openToolbarDialog({ api, toolbar, bar, onError: (error) => room?.showMessage(error.message) }));
  }
  if (command === 'history') room?.showHistory();
  if (command === 'trash') {
    if (room) room.showTrash();
    else showProjectTrash();
  }
  if (command === 'export') exportProject();
  if (command === 'export-book') room?.showExport();
  if (command === 'export-audio') room?.showAudioExport();
  if (command === 'export-rtbook') room?.showRtbookExport();
  if (command === 'send-to-press') room?.showSendToPress();
  if (command === 'book-folder') room?.showBookFolder();
  if (command === 'read-aloud') room?.readAloud();
  if (command === 'import') room?.showImport();
  if (command === 'find-files') room?.findFiles();
  if (command === 'folder-changes') room?.checkFolder();
  if (command === 'attachments') room?.showAttachments();
  if (command === 'print') room?.showExport({ format: 'pdf', preview: true });
  if (command === 'details') room?.showDetails();
  if (command === 'open-file') openProjectFile();
  if (command === 'security') showSecurity();
  if (command === 'reader-edit') room?.editInReader();
  if (command === 'reader-chapter') room?.openInReader('chapter');
  if (command === 'reader-book') room?.openInReader('book');
  if (command === 'reader-publish') room?.openInReader('chapter', { publish: true });
  if (command === 'inbox') room?.showInbox();
  if (command === 'claude') {
    if (room) room.claude.open();
    else openPreferences(api, { section: 'ai' }, addedFonts);
  }
  if (command === 'lock') {
    if (lockedOpen) lockProject();
    else showSecurity();
  }
  if (command === 'auto-lock') lockProject();
}

// Something the writer asked Claude for that happens in the window: a page shown or read aloud, or another project opened.
async function claudeDoes({ do: what, id, kind, title, as, bookId }) {
  if (what === 'open') {
    if (room) await leaveRoom();
    // Unsaved words keep the window where it is.
    if (room) return;
    await run(async () => enterRoom(await api.openProject(id)));
    return;
  }
  if (what === 'create') {
    if (room) await leaveRoom();
    if (room) return;
    await run(async () => enterRoom(await api.createProject(title)));
    return;
  }
  if (!room) return;
  if (what === 'transcribe') await room.attempt(() => room.transcribe({ id, name: title }, { keepAs: as, bookId: bookId ?? room.bookId }));
  else if (what === 'stop') room.reading.stop();
  else if (kind === 'record') await room.attempt(async () => {
    await room.showMode('records');
    await room.records.openRecord(id);
  });
  else {
    if (what === 'read') room.reading.stop();
    await room.attempt(() => room.openChapterFromRecords(id));
    if (what === 'read') await room.readAloud();
  }
}

async function start() {
  api.onFlush(async () => {
    // Something typed in a dialog is asked about. That can take longer than a close waits, so this close is called off,
    // and asked for again once the answer is to throw it away.
    if (forms.holding()) {
      forms.confirmAll().then((discard) => api.closeAgain(discard));
      throw new Error(STILL_TYPING);
    }
    await saveForClose();
  });
  // Before Claude changes something, the app asks the window to save what's there and keep it still.
  api.onClaudeHold(({ token, itemId }) => {
    const answer = room ? room.claude.hold(token, itemId) : Promise.resolve({ ok: true });
    answer.catch(() => ({ ok: false, why: 'unsaved' })).then((said) => api.claudeHeld({ token, ...said }));
  });
  api.onClaudeDo((request) => claudeDoes(request));
  api.onClaudeChanged((event) => room?.claude.changed(event).catch((error) => room?.showMessage(error.message)));
  api.onUpdate(showUpdate);
  api.onMenu(onMenu);
  api.onOpenFile((file) => openProjectFile(file));
  api.onInbox(() => documentsChanged());
  api.onTripReturned((chapterId) => room?.reviewTrip(chapterId));
  api.onPressReturned((bookId) => room?.reviewPress(bookId));
  listenForVoiceDownload(api);
  watchForIdle();
  let openedWithFile = false;
  await run(async () => {
    // The fonts a person added come back first, so the very first screen is already set in the one they chose.
    await addedFonts.loadAll().catch(() => {});
    useAddedFonts(addedFonts);
    const settings = await api.settings();
    applyLook(settings);
    const status = await api.status();
    showUpdate(status.update);
    const file = await api.takeFile();
    if (file) {
      openedWithFile = true;
      await showHome();
      await openProjectFile(file);
      return;
    }
    const last = settings.reopenLast ? remember.get(LAST_PROJECT) : null;
    if (last) {
      const projects = await api.listProjects();
      const project = projects.find((item) => item.id === last);
      if (project?.state === 'ready') {
        await enterRoom(await api.openProject(last));
        return;
      }
      if (project?.state === 'locked') {
        await showLock(project);
        return;
      }
    }
    await showHome();
  });
  // Not when the app was opened to show a file.
  if (!openedWithFile && document.body.dataset.state === 'ready') {
    // After an update, what changed comes first; the other questions wait until it's closed.
    await showWhatsNew(true).catch(() => {});
    await showThemeNote(api).catch(() => {});
    await askFirstStartQuestion();
    // Link all is asked next, once, and the Tutorial waits for the answer.
    await offerLinkAll(api);
    tour.offer();
  }
}

start();
