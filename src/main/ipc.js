'use strict';
const { BrowserWindow, app, dialog, ipcMain, nativeImage, net, session, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeFileSafely } = require('./storage/keys');
const { loadGuides } = require('./help');
const { EXPORT_FORMATS } = require('../shared/details');
const { busyWhile, whileChoosing } = require('./busy');
const { listCatalog, readingOrderOf, saveCatalogEntry, saveTodos, setChapterDone } = require('./catalog');
const { checkLinks, fixLink } = require('./check-links');
const { readPdfWords, searchProject } = require('./search');
const { importLore } = require('./lore-import');
const notionWhole = require('./notion-whole');
const { filedClips, moveClips, sourceFiles } = require('./research');
const { MAX_FILE_BYTES } = require('./citations');
const { ZOTERO_URL } = require('./core/citations/bibliography');
const { checkExport, exportEverything, exportFile, safeName } = require('./export');
const { Calendars, fileText: calendarText, readFile: readCalendarFile } = require('./calendars');
const { adoptIds } = require('../shared/calendar');
const { checkFilePassword, checkRtbook, pressQuestions, rtbookFile, sealRtbook, writeWhole } = require('./export/rtbook');
const { sendToPress } = require('./send-to-press');
const { FolderImport } = require('./folder');
const { FolderCheck } = require('./folder/recheck');
const { IMPORT_EXTENSIONS, Importer } = require('./import');
const { RecordImporter } = require('./records-import');
const { Files } = require('./files');
const { registerBookFolder } = require('./book-folder-ipc');
const { registerFirstStart } = require('./first-start-ipc');
const { registerFonts } = require('./font-storage');
const { WORDS } = require('../shared/book-folder-words');
const { registerReadAloud } = require('./read-aloud/ipc');
const { keepHeard } = require('./transcribe');
const { registerTranscribe } = require('./transcribe-ipc');

const MAX_COVER = 50 * 1024 * 1024;
const importer = new Importer();
const previews = new Set();
const folderImport = new FolderImport();
const folderCheck = new FolderCheck();
const recordImporter = new RecordImporter();
let chosenFolder = null;

// The window can only ask to scan the folder the author just picked, never a path of its own.
async function chooseFolder(window) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window(), { title: 'Where are your files?', properties: ['openDirectory'] });
  if (canceled) return null;
  [chosenFolder] = filePaths;
  return { name: path.basename(chosenFolder) };
}

async function saveFolderReport(window) {
  const { canceled, filePath } = await dialog.showSaveDialog(window(), {
    title: 'Save the report',
    defaultPath: 'Find my files report.txt',
    filters: [{ name: 'Text', extensions: ['txt'] }],
  });
  return canceled ? null : filePath;
}

// Which files come in is chosen here, in the system's own dialog, and never named by the window.
async function chooseRecordFiles(window) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
    title: 'Bring in records',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Spreadsheets and Markdown files', extensions: ['csv', 'tsv', 'md', 'markdown', 'txt'] }],
  });
  return canceled ? null : recordImporter.load(filePaths);
}

async function chooseRecordFolder(window) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window(), { title: 'Choose a folder of records', properties: ['openDirectory'] });
  return canceled ? null : recordImporter.loadFolder(filePaths[0]);
}

async function addAttachments(workspace, window, parentId) {
  const { canceled, filePaths } = await whileChoosing(workspace(), () => dialog.showOpenDialog(window(), { title: 'Add attachments', properties: ['openFile', 'multiSelections'] }));
  return canceled ? 0 : workspace().addAttachments({ parentId, files: filePaths });
}

async function addPictures(workspace, window, chapterId) {
  const { canceled, filePaths } = await whileChoosing(workspace(), () =>
    dialog.showOpenDialog(window(), { title: 'Insert picture', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pictures (PNG, JPEG)', extensions: ['png', 'jpg', 'jpeg'] }] }));
  return canceled ? [] : workspace().addPictures({ parentId: chapterId, files: filePaths });
}

async function saveAttachment(workspace, window, id) {
  const { name } = workspace().open().attachment(id);
  const { canceled, filePath } = await whileChoosing(workspace(), () => dialog.showSaveDialog(window(), { title: 'Save a copy', defaultPath: name }));
  if (canceled || !filePath) return null;
  await workspace().saveAttachment(id, filePath);
  return filePath;
}

async function chooseImport(window) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
    title: 'Import a file',
    properties: ['openFile'],
    filters: [{ name: 'Writing', extensions: IMPORT_EXTENSIONS }],
  });
  if (canceled) return null;
  return importer.inspect(filePaths[0]);
}

// Sources from a file of BibTeX or CSL JSON. The file is chosen here, in the system's own dialog, and never named by the window.
async function bringInSources(workspace, window) {
  const { canceled, filePaths } = await whileChoosing(workspace(), () => dialog.showOpenDialog(window(), {
    title: 'Bring in sources',
    properties: ['openFile'],
    filters: [{ name: 'BibTeX or CSL JSON', extensions: ['bib', 'bibtex', 'json'] }],
  }));
  if (canceled || !filePaths[0]) return null;
  const [file] = filePaths;
  if (fs.statSync(file).size > MAX_FILE_BYTES) throw new Error('That file is too big to be a list of sources.');
  return workspace().citations.bringInFile(path.basename(file), fs.readFileSync(file, 'utf8'));
}

// Zotero is only ever asked on this computer. A test can point it at its own stand-in with RT_ZOTERO_URL, and even then only
// at an address on this computer.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
function zoteroAddress(env = process.env) {
  const wanted = env.RT_ZOTERO_URL;
  if (!wanted) return ZOTERO_URL;
  try {
    return LOCAL_HOSTS.has(new URL(wanted).hostname) ? wanted : ZOTERO_URL;
  } catch {
    return ZOTERO_URL;
  }
}

async function readZotero(workspace) {
  const here = (url, options) => {
    if (!LOCAL_HOSTS.has(new URL(url).hostname)) throw new Error('Only Zotero on this computer is asked.');
    return net.fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
  };
  return workspace().citations.bringInZotero(here, zoteroAddress());
}

// Errors come back as plain results, so the window can show the app's own words and not Electron's wrapper around them.
function handle(channel, work) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { ok: true, value: await work(...args) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
}

// Where each project's last copy was saved, on this computer, so the next one is offered the same folder.
function copyFolders(space) {
  const file = path.join(space.library.root, 'save-copy.json');
  let folders = {};
  try {
    folders = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // None saved yet, or the file can't be read: the dialog opens where the system likes.
  }
  return {
    get: (id) => (typeof folders[id] === 'string' && fs.existsSync(folders[id]) ? folders[id] : null),
    set: (id, folder) => writeFileSafely(file, `${JSON.stringify({ ...folders, [id]: folder }, null, 2)}\n`),
  };
}

// Asking comes first and the file is only touched after that. A cancelled dialog is a plain "no", not an error.
async function exportProject(workspace, window, bookFolder) {
  const space = workspace();
  const { id } = space.open();
  const suggested = `${(space.locked ? space.library.describe(id).title : space.open().title()).replace(/[<>:"/\\|?*]/g, ' ').trim() || 'Project'}.rtstory`;
  const folders = copyFolders(space);
  const { canceled, filePath } = await whileChoosing(space, () => dialog.showSaveDialog(window(), {
    title: 'Save a copy of this project',
    defaultPath: folders.get(id) ? path.join(folders.get(id), suggested) : suggested,
    filters: [{ name: 'RT Story Tracker project', extensions: ['rtstory'] }],
  }));
  if (canceled || !filePath) return null;
  // A copy kept outside this book's folder can't be tracked by the apps that share it, so that is said first, in the owner's words.
  const outside = bookFolder?.outside(filePath);
  if (outside) {
    const { response } = await whileChoosing(space, async () => ({
      ...(await dialog.showMessageBox(window(), { type: 'warning', buttons: [WORDS.outsideSave, 'Cancel'], defaultId: 1, cancelId: 1, title: WORDS.outsideTitle, message: outside })),
      filePaths: [],
    }));
    if (response !== 0) return null;
  }
  await space.packProjectLater(id, filePath);
  folders.set(id, path.dirname(filePath));
  return filePath;
}

async function pickProjectFile(window) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
    title: 'Open a project file',
    properties: ['openFile'],
    filters: [{ name: 'RT Story Tracker project', extensions: ['rtstory'] }],
  });
  return canceled ? null : filePaths[0];
}

// Comes back as a project's ID, or for a locked file, what the lock screen needs.
async function importProject(workspace, window, given, projectKey = null) {
  const file = given ?? (await pickProjectFile(window));
  if (!file) return null;
  try {
    return workspace().importProject(file, { projectKey });
  } catch (error) {
    if (error.code === 'LOCKED') return { locked: true, file, label: error.label };
    if (error.code !== 'EXISTS') throw error;
    const { response } = await dialog.showMessageBox(window(), {
      type: 'question',
      buttons: ['Replace it', 'Cancel'],
      cancelId: 1,
      message: `You already have “${error.title}”.`,
      detail: 'Replacing it opens this file instead. The project you have now goes to the Trash for 30 days, so you can get it back.',
    });
    return response === 0 ? workspace().importProject(file, { replace: true, projectKey }) : null;
  }
}

async function chooseCover(workspace, window, bookId) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
    title: 'Choose a cover picture',
    properties: ['openFile'],
    filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png'] }],
  });
  if (canceled) return null;
  const [file] = filePaths;
  const data = fs.readFileSync(file);
  if (data.length > MAX_COVER) throw new Error('That picture is too large. Stores ask for under 50 MB.');
  const { width, height } = nativeImage.createFromBuffer(data).getSize();
  if (!width) throw new Error("That picture couldn't be read. Use a JPEG or PNG.");
  const type = path.extname(file).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
  workspace().setCover(bookId, { type, data, width, height });
  return { width, height, url: `data:${type};base64,${data.toString('base64')}` };
}

function exportName(project, input) {
  const item = input.scope === 'project' ? project.getItem(project.id) : project.getItem(input.id);
  return `${safeName(item?.title)}.${EXPORT_FORMATS[input.format].extension}`;
}

async function runExport(workspace, window, input) {
  const project = workspace().open();
  const format = EXPORT_FORMATS[input.format];
  if (!format) throw new Error("That format isn't known.");
  const suggested = exportName(project, input);
  const { canceled, filePath } = await whileChoosing(workspace(), () => dialog.showSaveDialog(window(), {
    title: 'Export',
    defaultPath: suggested,
    filters: [{ name: format.label, extensions: [format.extension] }],
  }));
  if (canceled || !filePath) return null;
  return exportFile(project, { ...input, file: filePath });
}

// One book as a .rtbook file for RT Press, plain or sealed with a password the author typed for the file. A project with a password is
// refused first, and so is a book that can't be sent and a password that can't be used, before any file is chosen. The file is
// written only after that. The password is read here and nowhere else: not logged, not saved, not in a name or an error.
async function runRtbook(workspace, window, input) {
  const space = workspace();
  const protect = input?.protect === true;
  if (protect) checkFilePassword(input.password);
  const { data, title } = rtbookFile(space, input?.id);
  const { canceled, filePath } = await whileChoosing(space, () => dialog.showSaveDialog(window(), {
    title: 'Export for RT Press',
    defaultPath: `${safeName(title)}.rtbook`,
    filters: [{ name: 'RT Press book (.rtbook)', extensions: ['rtbook'] }],
  }));
  if (canceled || !filePath) return null;
  if (!protect) {
    fs.writeFileSync(filePath, data);
    return { file: filePath, size: data.length, protected: false };
  }
  const sealed = await sealRtbook(data, input.password);
  writeWhole(filePath, sealed);
  return { file: filePath, size: sealed.length, protected: true };
}

async function everything(workspace, window) {
  const { canceled, filePaths } = await whileChoosing(workspace(), () => dialog.showOpenDialog(window(), {
    title: 'Choose a folder for the whole project',
    properties: ['openDirectory', 'createDirectory'],
  }));
  if (canceled) return null;
  return exportEverything(workspace().open(), filePaths[0]);
}

// Chromium's own PDF viewer, which also has the print button. The file goes when the window does.
async function preview(workspace, input) {
  const file = path.join(os.tmpdir(), `rtst-preview-${process.pid}-${Date.now()}.pdf`);
  await exportFile(workspace().open(), { ...input, format: 'pdf', file });
  await showPdf(file);
}

// The Universe Bible: everything that is canon, in one file the author picks.
async function saveBible(workspace, window, input) {
  const space = workspace();
  const { universeBible } = require('./export/bible');
  const title = space.open().title();
  const made = universeBible({ project: space.open(), records: space.records, title, when: new Date().toLocaleDateString('en-CA') }, input ?? {});
  const { canceled, filePath } = await whileChoosing(space, () => dialog.showSaveDialog(window(), {
    title: 'Save the Universe Bible',
    defaultPath: `${safeName(title)} - Universe Bible.md`,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  }));
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, made.markdown);
  return { file: filePath, records: made.records, skipped: made.skipped, events: made.events };
}

// A set of records. Only the printable part of each is ever in the pages, and a record that has none to print is counted, not
// guessed at. It goes to a file the author picks, or to the viewer.
async function printRecords(workspace, window, input) {
  const { pages, skipped, title } = workspace().records.printPages(input);
  if (!pages.length) throw new Error(skipped ? `None of these have a frozen version yet, so there is nothing to print. ${skipped} skipped.` : 'There is nothing to print.');
  const { recordsPdf } = require('./export/records-pdf');
  const bytes = await recordsPdf(pages, title);
  if (input.save === true) {
    const { canceled, filePath } = await whileChoosing(workspace(), () => dialog.showSaveDialog(window(), { title: 'Save as PDF', defaultPath: `${safeName(title)}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] }));
    if (canceled || !filePath) return null;
    fs.writeFileSync(filePath, bytes);
    return { file: filePath, pages: pages.length, skipped };
  }
  const file = path.join(os.tmpdir(), `rtst-preview-${process.pid}-${Date.now()}.pdf`);
  fs.writeFileSync(file, bytes);
  await showPdf(file);
  return { pages: pages.length, skipped };
}

async function showPdf(file) {
  const viewer = new BrowserWindow({
    width: 900,
    height: 900,
    title: 'Print preview',
    webPreferences: { plugins: true, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  viewer.setMenuBarVisibility(false);
  previews.add(viewer);
  viewer.on('closed', () => {
    previews.delete(viewer);
    fs.rmSync(file, { force: true });
  });
  await viewer.loadFile(file);
}

// A preview is a readable copy of the writing, so it goes when the project does.
function closePreviews() {
  for (const viewer of previews) viewer.close();
}

// Left behind if the app stopped while printing or previewing. Only this app's own names, and only plain copies.
function sweepTemporaryFiles() {
  for (const name of fs.readdirSync(os.tmpdir())) {
    if (/^rtst-(preview|print)-\d+-\d+\.(pdf|html)$/.test(name)) fs.rmSync(path.join(os.tmpdir(), name), { force: true });
  }
}

async function saveRecovery(window, text, label) {
  const { canceled, filePath } = await dialog.showSaveDialog(window(), {
    title: 'Save your recovery key',
    defaultPath: 'RT Story Tracker recovery key.txt',
    filters: [{ name: 'Text', extensions: ['txt'] }],
  });
  if (canceled || !filePath) return null;
  const lines = ['RT Story Tracker recovery key', ...(label ? [`Project: ${label}`] : []), '', text, '', 'Keep this somewhere safe. It opens the project without the password.', ''];
  fs.writeFileSync(filePath, lines.join('\n'));
  return filePath;
}

// Its own small window, so the system's print dialog shows only the key.
async function printRecovery(text) {
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const html = `<!doctype html><meta charset="utf-8"><title>Recovery key</title><body style="font-family:sans-serif"><h2>RT Story Tracker recovery key</h2><p style="font:20px monospace">${text}</p><p>Keep this somewhere safe. It opens the project without the password.</p>`;
  await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((resolve) => { page.webContents.print({}, () => resolve()); });
  page.close();
}

// Connect Claude. The window asks, and claude/ decides, as with everything else from the window.
function registerClaude({ claude, busy }) {
  handle('claude:state', () => claude().state());
  handle('claude:status', () => claude().status());
  handle('claude:set', (on) => claude().setOn(on === true));
  handle('claude:level', (level) => claude().setLevel(String(level)));
  handle('claude:add', (target) => claude().add(String(target)));
  handle('claude:remove', () => claude().remove());
  handle('claude:held', (answer) => claude().held(answer ?? {}));
  handle('claude:list', () => claude().list());
  handle('claude:accept', busy((id, options) => claude().accept(String(id), options)));
  handle('claude:reject', (id) => claude().reject(String(id)));
  handle('claude:putBack', busy((id, options) => claude().putBack(String(id), options)));
}

function registerSecurity({ security, workspace, window, claude }) {
  handle('security:status', () => security().status());
  handle('security:lockInfo', (id) => security().lockInfo(String(id)));
  handle('security:unlock', (input) => security().unlock(input));
  handle('security:confirm', (secret) => security().confirm(secret));
  handle('security:makeRecovery', () => security().makeRecovery());
  handle('security:saveRecovery', ({ text, label }) => saveRecovery(window, String(text), String(label ?? '')));
  handle('security:printRecovery', (text) => printRecovery(String(text).replace(/[^0-9A-Z-]/g, '')));
  handle('security:setPassword', busyWhile(workspace, async (input) => {
    const result = await security().setPassword(input);
    // A project with a password is never Claude's, and taking the password off later doesn't let it back in by itself.
    claude().forget(workspace().project?.id);
    return result;
  }));
  handle('security:dropEarlier', () => security().dropEarlier());
  handle('security:removeLock', busyWhile(workspace, () => security().removeLock()));
  handle('security:changePassword', busyWhile(workspace, (password) => security().changePassword(password)));
  handle('security:replaceRecovery', () => security().replaceRecovery());
  handle('security:rename', (label) => security().rename(label));
  handle('security:trust', () => security().trust());
  handle('security:untrust', () => security().untrust());
  handle('security:setQuick', (quick) => security().setQuick(quick));
  handle('security:beginAuthenticator', () => security().beginAuthenticator());
  handle('security:confirmAuthenticator', (code) => security().confirmAuthenticator(code));
  handle('security:removeAuthenticator', () => security().removeAuthenticator());
  handle('security:lockNow', () => {
    const locked = security().lockNow();
    if (locked) closePreviews();
    return locked;
  });
}

function registerLinking({ linking, inbox, workspace }) {
  handle('link:status', (options) => linking().status(options));
  handle('link:set', (on) => linking().setOn(on));
  handle('link:pair', (id) => linking().pair(id));
  handle('link:open', (id) => linking().openApp(id));
  handle('link:get', (id) => linking().getApp(id));
  handle('activity:set', (input) => workspace().setActivity(input ?? {}));
  handle('link:unlink', (id) => linking().unlink(id));
  handle('link:allOffer', () => linking().linkAllOffer());
  handle('link:allAnswer', (answer) => linking().answerLinkAll(answer));
  handle('link:allStart', () => linking().linkAll());
  handle('link:allStop', () => linking().stopLinkAll());
  handle('press:prepare', (input) => pressQuestions(workspace(), String(input?.id ?? '')));
  handle('press:send', busyWhile(workspace, (input) => sendToPress(workspace(), linking(), input ?? {})));
  handle('press:get', () => linking().getApp('rt-press'));
  handle('link:openInReader', busyWhile(workspace, (input) => linking().openInReader(input)));
  handle('trip:edit', busyWhile(workspace, (id) => linking().editInReader(id)));
  handle('trip:waiting', () => linking().trips.waiting());
  handle('trip:review', (id) => linking().trips.review(id));
  handle('trip:finish', (input) => linking().trips.finish(input ?? {}));
  handle('press:waiting', () => linking().pressReturns.waiting());
  handle('press:review', (id) => linking().pressReturns.review(id));
  handle('press:finish', (input) => linking().pressReturns.finish(input ?? {}));
  handle('inbox:list', () => inbox().list());
  handle('inbox:add', busyWhile(workspace, (input) => inbox().add(workspace(), input)));
  handle('inbox:drop', (id) => inbox().drop(id));
}

function registerIpc({ status, checkForUpdates, aboutApp, menuKeys, setReadingWindow, tutorial, folderLinks, readAloud, transcriber, smart, audioFiles, workspace, updater, settings, backups, bookFolder, firstStart, security, linking, inbox, claude, aiHelp, window, takeFile }) {
  const busy = (work) => busyWhile(workspace, work);
  const unlocked = (work) => (...args) => {
    security().needExportPass();
    return work(...args);
  };
  registerSecurity({ security, workspace, window, claude });
  registerClaude({ claude, busy });
  // A project that arrives from a file starts with Claude kept out, even where it takes the place of one that had let Claude in.
  const arrived = async (id) => {
    if (typeof id === 'string') claude().forget(id);
    return id;
  };
  registerLinking({ linking, inbox, workspace });
  sweepTemporaryFiles();
  handle('app:status', status);
  handle('update:ask', () => checkForUpdates());
  handle('shortcuts:pause', (paused) => menuKeys.pause(paused === true));
  handle('window:reading', (on) => setReadingWindow(on === true));
  handle('app:about', () => aboutApp.info());
  handle('app:openLink', (id) => aboutApp.open(id));
  handle('app:copyDetails', () => aboutApp.copy());
  handle('app:helpGuides', () => loadGuides());
  handle('app:whatsNew', (onStart) => aboutApp.whatsNew(onStart === true));
  handle('library:list', () => workspace().listProjects());
  handle('library:removeSample', (id) => workspace().removeSample(id));
  handle('project:create', (title, form) => workspace().createProject(title, form));
  handle('project:createSample', () => workspace().createSample());
  handle('tutorial:status', () => tutorial().status());
  handle('tutorial:offered', () => tutorial().offered());
  handle('tutorial:set', (input) => tutorial().set(input));
  handle('tutorial:open', () => tutorial().open());
  handle('tutorial:remove', (id) => tutorial().remove(id));
  handle('project:open', (id) => workspace().openProject(id));
  handle('project:close', () => {
    closePreviews();
    security().close();
  });
  handle('item:add', (input) => workspace().addItem(input));
  handle('item:rename', (input) => workspace().rename(input));
  handle('item:move', (input) => workspace().move(input));
  handle('item:move-many', (input) => workspace().moveMany(input));
  handle('item:start-part', (id) => workspace().startPart(id));
  handle('item:trash', (id) => workspace().trashItem(id));
  handle('item:duplicate', (id) => workspace().duplicate(id));
  handle('item:restore', (id) => workspace().restoreItem(id));
  handle('trash:list', () => workspace().listTrash());
  handle('library:trashProject', (id) => workspace().trashProject(id));
  handle('library:restoreProject', (id) => workspace().restoreProject(id));
  handle('library:trashList', () => workspace().listProjectTrash());
  handle('version:list', (id) => workspace().listVersions(id));
  handle('version:get', (input) => workspace().getVersion(input));
  handle('version:restore', (input) => workspace().restoreVersion(input));
  handle('project:export', busy(() => exportProject(workspace, window, bookFolder?.())));
  handle('project:import', (file) => importProject(workspace, window, file).then(arrived));
  handle('project:importLocked', async (input) => {
    const key = await security().keyFromFile(input);
    const id = await importProject(workspace, window, input.file, key).then(arrived);
    return id ? workspace().openProject(id, key) : null;
  });
  handle('app:takeFile', () => takeFile());
  handle('backup:chooseFolder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
      title: 'Choose a folder for backups',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled) return settings().values;
    return settings().save({ backupFolder: filePaths[0] });
  });
  handle('backup:now', () => backups().runNow());
  handle('ai:status', () => aiHelp().status());
  handle('ai:configure', (changes) => aiHelp().configure(changes));
  handle('ai:setKey', (provider, key) => aiHelp().setKey(provider, key));
  handle('ai:removeKey', (provider) => aiHelp().removeKey(provider));
  handle('ai:models', () => aiHelp().models());
  handle('ai:describe', (task) => aiHelp().describe(task));
  handle('ai:run', (input) => aiHelp().run(input, (text) => window()?.webContents.send('ai:text', { id: input.id, text })));
  handle('ai:cancel', (id) => aiHelp().cancel(id));
  // The chapter as it was, kept before an accepted change goes into it.
  handle('ai:keepVersion', (chapterId) => {
    const project = workspace().open();
    const item = project.getItem(chapterId);
    if (item?.kind !== 'chapter') throw new Error('That chapter is gone.');
    project.keepVersion(item, 'ai');
  });
  handle('backup:status', () => backups().status(workspace().project?.id));
  // The open project's own backup folder, or back to the shared one.
  handle('backup:chooseProjectFolder', async () => {
    const id = workspace().open().id;
    const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
      title: 'Choose a backup folder for this project',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!canceled) backups().setFolder(id, filePaths[0]);
  });
  handle('backup:useSharedFolder', () => backups().setFolder(workspace().open().id, ''));
  handle('chapter:load', (id) => workspace().loadChapter(id));
  handle('chapter:save', (input) => workspace().saveChapter(input));
  handle('page:save', (input) => workspace().savePage(input));
  handle('outline:get', () => workspace().outline());
  handle('item:setGoal', (input) => workspace().setGoal(input));
  handle('comment:list', (id) => workspace().listComments(id));
  handle('bookmarks:list', unlocked(() => workspace().bookmarks()));
  handle('comment:add', (input) => workspace().addComment(input));
  handle('comment:edit', (input) => workspace().editComment(input));
  handle('comment:remove', (id) => workspace().removeComment(id));
  handle('find:search', (input) => workspace().search(input));
  handle('find:replaceAll', (input) => workspace().replaceAll(input));
  handle('find:undo', () => workspace().undoReplace());
  // Not counted as busy: a search only reads, so a lock doesn't wait for it.
  handle('search:all', (input) => searchProject(workspace(), input ?? {}));
  handle('search:pdf', (input) => readPdfWords(workspace(), input ?? {}));
  // Smart search. Cancel is the button chosen by Enter and Escape, so nothing is downloaded, or agreed to, by accident. Reading the
  // project and searching it need an open project: a locked one has none, and locking ends the process.
  const chooseSmart = async (box, safe) => (await dialog.showMessageBox(window(), { noLink: true, defaultId: safe, cancelId: safe, ...box })).response;
  handle('smart:status', () => smart().status());
  handle('smart:install', () => smart().install({
    ask: (terms) => chooseSmart({ type: 'question', ...terms }, terms.buttons.length - 1),
    openLicence: (url) => shell.openExternal(url),
  }));
  handle('smart:cancelDownload', () => smart().cancelDownload());
  handle('smart:remove', async () => ((await chooseSmart({
    type: 'question',
    title: 'Smart search',
    message: 'Remove the smart search model?',
    detail: 'This frees the space it uses. Smart search stops working in every project until you download it again. The lists kept inside your projects stay, and work again then. Turn it off in a project to take its list out.',
    buttons: ['Remove', 'Cancel'],
  }, 1)) === 0 ? smart().remove() : smart().status()));
  handle('smart:enable', () => smart().enable());
  handle('smart:disable', async () => ((await chooseSmart({
    type: 'question',
    title: 'Smart search',
    message: 'Turn off smart search in this project?',
    detail: 'The list it made of what your pages mean is taken out of the project. Your writing isn’t touched. You can turn it on again, and it reads the project again.',
    buttons: ['Turn Off', 'Cancel'],
  }, 1)) === 0 ? smart().disable() : smart().status()));
  // Not counted as busy: a search only reads, so a lock doesn't wait for it, and locking drops it.
  handle('smart:search', (query) => smart().search(query));
  handle('links:check', () => checkLinks(workspace()));
  handle('links:fix', (input) => fixLink(workspace(), input ?? {}));
  handle('settings:get', () => settings().values);
  handle('settings:save', (changes) => {
    const menuShows = ({ shortcuts, theme, surface }) => JSON.stringify([shortcuts, theme, surface]);
    const before = menuShows(settings().values);
    const saved = settings().save(changes);
    // The menu shows the shortcuts and which look is ticked, so it's built again when either changes.
    if (menuShows(saved) !== before) menuKeys.changed();
    session.defaultSession.setSpellCheckerEnabled(saved.spellcheck);
    return saved;
  });
  handle('dictionary:list', async () => {
    const words = await session.defaultSession.listWordsInSpellCheckerDictionary();
    return words.sort((a, b) => a.localeCompare(b));
  });
  handle('dictionary:add', (word) => session.defaultSession.addWordToSpellCheckerDictionary(String(word)));
  handle('dictionary:remove', (word) => session.defaultSession.removeWordFromSpellCheckerDictionary(String(word)));
  handle('details:get', (id) => workspace().getDetails(id));
  handle('details:save', (input) => workspace().saveDetails(input));
  handle('catalog:list', () => listCatalog(workspace()));
  handle('catalog:save', busy((input) => saveCatalogEntry(workspace(), input ?? {})));
  handle('catalog:reading-order', () => readingOrderOf(workspace()));
  handle('catalog:todos', busy((input) => saveTodos(workspace(), input ?? {})));
  handle('catalog:chapter-done', busy((input) => setChapterDone(workspace(), input ?? {})));
  handle('cover:choose', (id) => chooseCover(workspace, window, id));
  handle('cover:remove', (id) => workspace().removeCover(id));
  handle('export:check', (input) => checkExport(workspace().open(), input));
  handle('export:run', busy(unlocked((input) => runExport(workspace, window, input))));
  handle('export:everything', busy(unlocked(() => everything(workspace, window))));
  // Not `unlocked`: a project with a password is refused outright, not asked for its password.
  handle('export:rtbook', busy((input) => runRtbook(workspace, window, input)));
  handle('export:rtbook-check', (input) => checkRtbook(workspace(), input?.id));
  registerBookFolder({ handle, bookFolder, workspace, window, dialog });
  registerFonts({ handle, dir: path.join(app.getPath('userData'), 'fonts'), appPath: app.getAppPath() });
  registerFirstStart({
    handle,
    firstStart,
    window,
    dialog,
    // A copy from the book folder comes in the way File, Open does: it asks for a password if it has one, and asks by name before
    // anything it would replace.
    bring: (file) => importProject(workspace, window, file).then(arrived),
  });
  handle('export:preview', busy(unlocked((input) => preview(workspace, input))));
  handle('export:reveal', (file) => shell.showItemInFolder(String(file)));
  registerReadAloud({ handle, unlocked, readAloud, audioFiles, workspace, dialog, shell, window, safeName });
  const folderProgress = (data) => window()?.webContents.send('folder:progress', data);
  handle('folder:choose', () => chooseFolder(window));
  handle('folder:scan', () => {
    if (!chosenFolder) throw new Error('Choose a folder first.');
    return folderImport.scan(workspace(), chosenFolder, folderProgress);
  });
  handle('folder:edit', (change) => folderImport.edit(workspace(), change));
  // A folder chosen on this computer is remembered as chosen here, so it can be checked for changes. One that a project only names,
  // as when an import is picked up again on another computer, isn't.
  handle('folder:run', busy(() => {
    const { state } = folderImport;
    if (state && state.root === chosenFolder) folderLinks().add(workspace().open().id, state.id, state.root);
    return folderImport.run(workspace(), folderProgress);
  }));
  // Checking those folders again. Whatever was read from one is forgotten when the project closes or locks.
  const checking = () => {
    workspace().onClose = () => folderCheck.forget();
    return workspace();
  };
  handle('folderCheck:folders', () => folderCheck.folders(checking(), folderLinks()));
  handle('folderCheck:run', () => folderCheck.check(checking(), folderLinks()));
  handle('folderCheck:compare', (key) => folderCheck.compare(checking(), String(key)));
  handle('folderCheck:apply', busy((choices) => folderCheck.apply(checking(), Array.isArray(choices) ? choices : [])));
  handle('folderCheck:locate', async (importId) => {
    // The window opens where the system chooses, never at the path the project names.
    const { canceled, filePaths } = await dialog.showOpenDialog(window(), { title: 'Where is the folder now?', properties: ['openDirectory'] });
    if (canceled) return false;
    await folderCheck.locate(checking(), folderLinks(), String(importId), filePaths[0]);
    return true;
  });
  handle('folder:stop', () => folderImport.stop());
  handle('folder:pending', () => folderImport.pending(workspace(), folderLinks()));
  handle('folder:locatePending', async () => {
    // As above: the window never opens at the path the project names.
    const { canceled, filePaths } = await dialog.showOpenDialog(window(), { title: 'Choose the folder it was reading', properties: ['openDirectory'] });
    if (canceled) return false;
    await folderImport.locate(workspace(), folderLinks(), filePaths[0]);
    return true;
  });
  handle('folder:resume', busy(() => folderImport.resume(workspace(), folderLinks(), folderProgress)));
  handle('folder:discard', () => folderImport.discard(workspace()));
  handle('folder:saveReport', async (report) => {
    const file = await saveFolderReport(window);
    if (file) fs.writeFileSync(file, folderImport.reportText(report));
    return file;
  });
  handle('records:overview', () => workspace().records.overview());
  handle('records:calendar', () => ({ calendar: workspace().records.calendar() }));
  handle('records:saveCalendar', (input) => ({ calendar: workspace().records.saveCalendar(input) }));
  const calendars = new Calendars(path.join(app.getPath('userData'), 'calendars.json'));
  handle('calendar:saved', () => calendars.list());
  handle('calendar:keep', (input) => calendars.keep(input));
  handle('calendar:forget', (name) => calendars.forget(name));
  handle('calendar:export', async (input) => {
    const text = calendarText(input);
    const name = safeName(JSON.parse(text).name);
    const { canceled, filePath } = await whileChoosing(workspace(), () => dialog.showSaveDialog(window(), { title: 'Save the calendar', defaultPath: `${name}.calendar.json`, filters: [{ name: 'Calendar', extensions: ['json'] }] }));
    if (canceled || !filePath) return null;
    fs.writeFileSync(filePath, text);
    return filePath;
  });
  // A calendar file the writer brings in counts as approved: the project uses it from then on, without asking again.
  handle('calendar:import', busy(async () => {
    const { canceled, filePaths } = await whileChoosing(workspace(), () => dialog.showOpenDialog(window(), { title: 'Bring in a calendar', properties: ['openFile'], filters: [{ name: 'Calendar', extensions: ['json'] }] }));
    if (canceled) return null;
    const records = workspace().records;
    const calendar = records.saveCalendar(adoptIds(records.calendar(), readCalendarFile(filePaths[0])));
    calendars.keep({ name: path.basename(filePaths[0]).replace(/(\.calendar)?\.json$/i, ''), ...calendar });
    return { calendar };
  }));
  handle('records:list', (typeId) => workspace().records.list(typeId));
  handle('records:get', (id) => workspace().records.get(id));
  handle('records:create', (input) => workspace().records.create(input));
  handle('records:save', (input) => workspace().records.save(input));
  handle('records:movePlace', (input) => workspace().records.movePlace(input));
  handle('records:timeline', () => workspace().records.timeline());
  handle('records:meanClash', (input) => workspace().records.meanClash(input));
  handle('records:nextNumber', (input) => workspace().records.nextNumber(input));
  handle('records:find', (input) => workspace().records.find(input));
  handle('dictionary:words', () => (workspace().project ? workspace().records.words() : []));
  handle('records:jotIdea', (input) => workspace().records.jotIdea(input ?? {}));
  handle('records:bookFromIdea', (input) => workspace().bookFromIdea(input ?? {}));
  handle('lore:import', busy(async () => {
    const { canceled, filePaths } = await whileChoosing(workspace(), () => dialog.showOpenDialog(window(), { title: 'Choose a folder of pages', properties: ['openDirectory'] }));
    return canceled ? null : importLore(workspace().records, filePaths[0]);
  }));
  // The folder is chosen here and kept here: the window never names a path.
  let notionFolder = null;
  handle('notion:choose', unlocked(async () => {
    const { canceled, filePaths } = await whileChoosing(workspace(), () => dialog.showOpenDialog(window(), { title: 'Where is the unzipped Notion export?', properties: ['openDirectory'] }));
    if (canceled) return null;
    const { databases, pages, loose, others } = notionWhole.survey(filePaths[0]);
    notionFolder = filePaths[0];
    return { databases, pages, loose, others };
  }));
  handle('notion:bringIn', busy(unlocked((input) => {
    if (!notionFolder) throw new Error('Choose the folder again.');
    return notionWhole.bringIn(workspace().records, notionFolder, input ?? {});
  })));
  handle('records:backlinks', (id) => workspace().records.backlinks(id));
  handle('records:createType', (input) => workspace().records.createType(input));
  handle('records:saveType', (input) => workspace().records.saveType(input));
  handle('records:templates', () => workspace().records.templates());
  handle('records:setUpTimeline', () => workspace().records.setUpTimeline());
  handle('records:applyTemplate', (id) => workspace().records.applyTemplate(id));
  handle('records:books', () => workspace().records.books());
  // Records and events made from the words of the chapters (issue 133).
  handle('found:run', (input) => workspace().found.run(input ?? {}));
  handle('found:keep', (input) => workspace().found.keep(input ?? {}));
  handle('found:remove', (input) => workspace().found.remove(input ?? {}));
  handle('found:setOn', (on) => workspace().found.setOn(on));
  handle('research:files', (id) => sourceFiles(workspace(), id));
  handle('research:filed', () => filedClips(workspace()));
  handle('research:move', busy((ids) => moveClips(workspace(), ids)));
  handle('citations:overview', () => workspace().citations.overview());
  handle('citations:find', (query) => workspace().citations.find(query));
  handle('citations:text', (input) => workspace().citations.text(input ?? {}));
  handle('citations:bringInFile', busy(() => bringInSources(workspace, window)));
  handle('citations:zotero', busy(() => readZotero(workspace)));
  handle('citations:setStyle', busy((style) => workspace().citations.setStyle(String(style))));
  handle('citations:refresh', busy(() => workspace().citations.refresh()));
  handle('records:freeze', (input) => workspace().records.freeze(input));
  handle('records:getVersion', (id) => workspace().records.getVersion(id));
  handle('records:correct', (input) => workspace().records.correct(input));
  handle('records:print', busy(unlocked((input) => printRecords(workspace, window, input))));
  handle('bible:choices', unlocked(() => require('./export/bible').bibleChoices(workspace().open())));
  handle('bible:save', busy(unlocked((input) => saveBible(workspace, window, input))));
  handle('records:importFiles', () => chooseRecordFiles(window));
  handle('records:importFolder', () => chooseRecordFolder(window));
  handle('records:importDatabase', (index) => recordImporter.loadDatabase(index));
  handle('records:importPreview', ({ typeId, sort }) => recordImporter.preview(typeId ? workspace().records.typeItem(typeId) : null, { records: workspace().records, sort }));
  handle('records:importRun', busy((input) => recordImporter.run(workspace().records, input)));
  handle('attachments:list', (id) => workspace().listAttachments(id));
  // The Files view. Ids arrive as a list, so many can be changed in one go.
  const idsOf = (ids) => {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100000) throw new Error('Choose some files first.');
    return ids.map(String);
  };
  const files = () => new Files(workspace());
  handle('files:list', (id) => files().list(id));
  handle('files:recordings', (id) => files().recordings(id));
  registerTranscribe({ handle, transcriber, keep: busy((input) => keepHeard(workspace(), files(), input)), dialog, shell, window });
  handle('files:attach', busy(({ id, itemId }) => files().attachTo(id, itemId)));
  handle('files:preview', (id) => files().preview(id));
  handle('files:section', busy(({ ids, section }) => files().setSection(idsOf(ids), section)));
  handle('files:move', busy(({ ids, parentId }) => files().move(idsOf(ids), parentId)));
  handle('files:trash', busy((ids) => files().trash(idsOf(ids))));
  handle('files:cover', busy((id) => files().useAsCover(id)));
  handle('files:chapter', busy(({ id, bookId }) => files().makeChapter(id, bookId)));
  handle('files:record', busy(({ id, typeId }) => files().makeRecord(id, typeId)));
  handle('attachments:add', busy((parentId) => addAttachments(workspace, window, parentId)));
  handle('pictures:add', busy((chapterId) => addPictures(workspace, window, chapterId)));
  handle('attachments:preview', (id) => workspace().previewAttachment(id));
  handle('attachments:save', busy(unlocked((id) => saveAttachment(workspace, window, id))));
  handle('import:choose', () => chooseImport(window));
  handle('import:preview', (input) => importer.preview(input));
  handle('import:commit', busy((input) => importer.commit(workspace(), input)));
  handle('update:install', () => updater.installNow());
}

module.exports = { readZotero, registerIpc };
