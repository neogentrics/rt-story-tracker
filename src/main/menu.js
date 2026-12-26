'use strict';
const { Menu } = require('electron');
const { AI_TASKS } = require('./context-menu');
const { HELP_MENU } = require('../shared/family');
const { resolveKeys } = require('../shared/shortcuts');
const { LOOKS, THEMES, surfaceFor } = require('../shared/themes');

// There's no Reload here on purpose: it would throw away whatever hasn't saved yet.
// The Help menu is RT Markdown Reader's: Help Center, Tutorial, Keyboard Shortcuts, Check for Updates and About with the version in
// its label. Its Find a Command isn't here yet.
// `settings` are the author's, for what's ticked under View, Look, and `setLook` changes it.
// `keys` is the key each command has now, by its name in ../shared/shortcuts.js: the author's own where they've changed one. A command
// with no key has none shown and none taken.
function buildMenu({ send, checkForUpdates, about, version, updateReady = null, keys = resolveKeys({}, process.platform), settings = {}, setLook = () => {} }) {
  const isMac = process.platform === 'darwin';
  // High Contrast is drawn only one way, so with it the other looks can't be chosen. With the theme that follows the
  // computer, either of the two it can be takes any look.
  const theme = THEMES[settings.theme] ?? THEMES.light;
  const shown = surfaceFor(settings.theme, settings.surface);
  const looks = Object.entries(LOOKS).map(([id, look]) => ({
    id: `look-${id}`, label: look.label, type: 'radio', checked: shown === id, enabled: !theme.flat || shown === id, click: () => setLook(id),
  }));
  const key = (id) => keys[id] || undefined;
  const aboutLabel = HELP_MENU.about(version);
  const help = [
    { label: HELP_MENU.center.label, accelerator: key('helpCenter'), click: () => send('help-center') },
    { label: HELP_MENU.tutorial.label, accelerator: key('tutorial'), click: () => send('tutorial') },
    { label: HELP_MENU.firstStart.label, accelerator: key('firstStart'), click: () => send('first-start') },
    { label: HELP_MENU.shortcuts.label, accelerator: key('shortcuts'), click: () => send('shortcuts') },
    { label: HELP_MENU.whatsNew.label, click: () => send('whats-new') },
    { type: 'separator' },
    updateReady
      ? { label: HELP_MENU.restart(updateReady), click: () => send('restart-to-update') }
      : { label: HELP_MENU.update.label, click: checkForUpdates },
    ...(isMac ? [] : [{ type: 'separator' }, { label: aboutLabel, click: about }]),
  ];
  return Menu.buildFromTemplate([
    ...(isMac
      ? [{
          label: 'RT Story Tracker',
          submenu: [
            { label: aboutLabel, click: about },
            { type: 'separator' },
            { label: 'Preferences…', accelerator: key('preferences'), click: () => send('preferences') },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        }]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Chapter', accelerator: key('newChapter'), click: () => send('new-chapter') },
        { label: 'New Book', accelerator: key('newBook'), click: () => send('new-book') },
        { label: 'Jot an Idea…', accelerator: key('jotIdea'), click: () => send('jot-idea') },
        { type: 'separator' },
        { label: 'Open…', accelerator: key('openFile'), click: () => send('open-file') },
        { label: 'Save a Copy…', accelerator: key('saveCopy'), click: () => send('export') },
        { type: 'separator' },
        // As in RT Markdown Reader: the commands for the project that's open go in one submenu, and Export and Print stay at the top level.
        {
          label: 'This Project',
          submenu: [
            { label: 'Import…', accelerator: key('import'), click: () => send('import') },
            { label: 'Export as Audio…', accelerator: key('exportAudio'), click: () => send('export-audio') },
            { label: 'Export for RT Press…', accelerator: key('exportRtbook'), click: () => send('export-rtbook') },
            { label: 'Send to RT Press…', accelerator: key('sendToPress'), click: () => send('send-to-press') },
            { label: 'Book Folder…', accelerator: key('bookFolder'), click: () => send('book-folder') },
            { type: 'separator' },
            { label: 'Find My Files…', accelerator: key('findFiles'), click: () => send('find-files') },
            { label: 'Check Folder for Changes…', accelerator: key('folderChanges'), click: () => send('folder-changes') },
            { label: 'Files…', accelerator: key('attachments'), click: () => send('attachments') },
            { label: 'Book Details…', accelerator: key('details'), click: () => send('details') },
            { label: 'Earlier Versions of This Chapter…', accelerator: key('history'), click: () => send('history') },
            { label: 'Check Links…', accelerator: key('checkLinks'), click: () => send('check-links') },
            { label: 'Bring In a Notion Export…', accelerator: key('notionImport'), click: () => send('notion-import') },
            { label: 'Universe Bible…', accelerator: key('bible'), click: () => send('bible') },
            { label: 'Sources and Citations…', accelerator: key('sources'), click: () => send('sources') },
            { label: 'Trash', accelerator: key('trash'), click: () => send('trash') },
            { type: 'separator' },
            { label: 'Documents Sent Here…', accelerator: key('inbox'), click: () => send('inbox') },
            { label: 'Claude…', accelerator: key('claude'), click: () => send('claude') },
            { label: 'Edit Chapter in RT Markdown Reader', accelerator: key('readerEdit'), click: () => send('reader-edit') },
            { label: 'Open Chapter in RT Markdown Reader', accelerator: key('readerChapter'), click: () => send('reader-chapter') },
            { label: 'Open Book in RT Markdown Reader', accelerator: key('readerBook'), click: () => send('reader-book') },
            { label: 'Publish Chapter with RT Markdown Reader…', accelerator: key('readerPublish'), click: () => send('reader-publish') },
            { type: 'separator' },
            { label: 'Password and Lock…', accelerator: key('security'), click: () => send('security') },
            { label: 'Lock Project', accelerator: key('lock'), click: () => send('lock') },
          ],
        },
        { label: 'Export…', accelerator: key('exportBook'), click: () => send('export-book') },
        { label: 'Print…', accelerator: key('print'), click: () => send('print') },
        { type: 'separator' },
        { label: 'Library', accelerator: key('library'), click: () => send('library') },
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit', label: 'Exit' }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle', label: 'Paste as Plain Text' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find…', accelerator: key('find'), click: () => send('find') },
        { label: 'Search Everything…', accelerator: key('searchAll'), click: () => send('search-all') },
        { label: 'Replace…', accelerator: key('replace'), click: () => send('replace') },
        { label: 'Find Next', accelerator: key('findNext'), click: () => send('find-next') },
        { label: 'Find Previous', accelerator: key('findPrevious'), click: () => send('find-previous') },
        { type: 'separator' },
        { label: 'Add Bookmark', accelerator: key('addBookmark'), click: () => send('bookmark-add') },
        { label: 'Bookmarks…', accelerator: key('bookmarks'), click: () => send('bookmarks') },
        { label: 'Insert Citation…', accelerator: key('insertCitation'), click: () => send('insert-citation') },
        {
          label: 'AI Writing Help',
          submenu: [
            ...AI_TASKS.map(([task, label]) => ({ label, accelerator: key(`ai${task[0].toUpperCase()}${task.slice(1)}`), click: () => send(`ai-${task}`) })),
            { type: 'separator' },
            { label: 'AI Writing Help Settings…', accelerator: key('aiSettings'), click: () => send('ai-settings') },
          ],
        },
        // Preferences ends the Edit menu, as in RT Markdown Reader. On a Mac it's in the app menu.
        ...(isMac ? [] : [{ type: 'separator' }, { label: 'Preferences…', accelerator: key('preferences'), click: () => send('preferences') }]),
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Write', accelerator: key('showWrite'), click: () => send('show-write') },
        { label: 'Records', accelerator: key('showRecords'), click: () => send('show-records') },
        { label: 'Timeline', accelerator: key('showTimeline'), click: () => send('show-timeline') },
        { label: 'Quick Open…', accelerator: key('quickOpen'), click: () => send('quick-open') },
        { label: 'Command Palette…', accelerator: key('palette'), click: () => send('palette') },
        { label: 'Look Up a Record', accelerator: key('lookup'), click: () => send('lookup') },
        { label: 'Book Catalog…', accelerator: key('catalog'), click: () => send('catalog') },
        { label: 'What’s Left…', accelerator: key('whatsLeft'), click: () => send('whats-left') },
        { label: 'Reading Order…', accelerator: key('readingOrder'), click: () => send('reading-order') },
        { type: 'separator' },
        { label: 'Reading Mode', accelerator: key('readingMode'), click: () => send('reading-mode') },
        { label: 'Reading Mode, Book Layout', accelerator: key('readingBook'), click: () => send('reading-book') },
        { label: 'Focus Mode', accelerator: key('focus'), click: () => send('focus') },
        { label: 'Read Aloud', accelerator: key('readAloud'), click: () => send('read-aloud') },
        { type: 'separator' },
        { label: 'Look', submenu: looks },
        { label: 'Customize Toolbar…', accelerator: key('customizeToolbar'), click: () => send('customize-toolbar') },
        { label: 'Zoom', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { label: 'Help', submenu: help },
  ]);
}

module.exports = { buildMenu };
