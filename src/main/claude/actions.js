'use strict';
// What the writer can do in the app that Claude can do for them (issue 152): send a book to RT Press, export, rename, move, keep the
// catalog, and show or read a page aloud. The same gate as the rest of the tools, so nothing here works on a project with a password
// or one Claude wasn't let into. Nothing here deletes: not to the Trash, not a comment, a bookmark, a to-do or a suggestion.
//
// Read only looks and shows. Suggest also sends and exports, which leave the story as it is, so asking by voice still works after a
// restart (Read and write falls back to Suggest when the app closes). Read and write changes things.
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { STATUSES, cleanTodos, parseCatalog, parseDone, parseTodos } = require('../../shared/catalog');
const { EXPORT_FORMATS, SECTIONS, cleanDetails, parseDetails } = require('../../shared/details');
const { canHold, findNode } = require('../../shared/outline');
const { toDocument } = require('../../shared/text');
const { replaceInDocument } = require('../../shared/find');
const { listCatalog, readingOrderOf, saveCatalogEntry, saveTodos, setChapterDone } = require('../catalog');
const { exportEverything, exportFile, safeName } = require('../export');
const { universeBible } = require('../export/bible');
const { pressQuestions } = require('../export/rtbook');
const { live } = require('./changes');
const { createStoryActions } = require('./story');
const { ToolError } = require('./text');
const { Files, abilities } = require('../files');

// How long a send is waited on before Claude is told it's on its way. RT Press doesn't answer until someone says whether to open the
// book, and that someone may be Claude, so waiting here would leave both sides stuck.
const SEND_WAIT_MS = 2000;
// Details of a book that Claude may set.
const { FITS, LAYOUTS, PANELS, PLACES, SIDES, cleanPage } = require('../../shared/picture-book');
const PAGE_CHOICES = { layout: LAYOUTS, side: SIDES, place: PLACES, panel: PANELS, fit: FITS };
const BOOK_DETAILS = [...SECTIONS.flatMap((section) => section.fields.map((field) => field.name)), 'form', 'trim', 'textSize', 'frontPages'];
const PAGE_SETTINGS = ['layout', 'side', 'place', 'panel', 'fit', 'note', 'alt'];
const MOVABLE = ['series', 'book', 'part', 'chapter'];
const NAMED = ['project', 'series', 'book', 'part', 'chapter', 'recordtype'];

// A name in the exports folder that nothing has yet, so an export never writes over an earlier one.
function freeName(folder, name, extension = '') {
  const tail = extension ? `.${extension}` : '';
  for (let number = 1; ; number += 1) {
    const file = path.join(folder, `${name}${number > 1 ? ` (${number})` : ''}${tail}`);
    if (!fs.existsSync(file)) return file;
  }
}

// Every recording in the project, except those kept with something that is locked away.
function recordingsIn(project, workspace) {
  const files = new Files(workspace);
  const targets = files.targets();
  return project.listAttachments(project.id)
    .filter((file) => abilities(file.name).look === 'sound' && !project.isHidden(file.parentId ?? file.ownerId))
    .map((file) => ({ file, about: files.aboutOf(file, targets) }));
}

function createActions({ gate, access, space, changes, holding, tell, app, string, titleOf, reasonOf, waitMs = SEND_WAIT_MS }) {
  // The send last asked for, so Claude can say what came of it.
  let sending = null;

  const found = (project, id, kinds, what) => {
    const item = live(project, id);
    if (!item || (kinds && !kinds.includes(item.kind))) throw new ToolError(`There’s no ${what} with that id in the open project. get_project lists them.`);
    return item;
  };
  const bookOf = (project, id) => found(project, id, ['book'], 'book');
  const has = (what) => {
    if (!app?.[what]) throw new ToolError('This copy of RT Story Tracker can’t do that.');
    return app[what];
  };
  // Asks the window to do something: show a page, read it aloud. Without a window there's nothing to do it in.
  const inWindow = (request) => {
    if (!has('window')(request)) throw new ToolError('RT Story Tracker’s window isn’t open.');
  };
  const refreshed = (project, notice) => tell({ outline: project.outline(), notice });

  const exportsFolder = () => {
    const folder = has('exportFolder')();
    fs.mkdirSync(folder, { recursive: true });
    return folder;
  };
  const saved = (file) => ({ outcome: 'saved', file: path.basename(file), folder: path.dirname(file), note: 'Tell the writer the file’s name and folder.' });

  const openProject = () => space()?.project ?? null;
  const thisCatalog = (workspace) => listCatalog(workspace).find((entry) => entry.id === workspace.project.id);

  const reading = {
    get_catalog() {
      const { workspace } = gate();
      const { books, todos } = thisCatalog(workspace);
      return { books, todos };
    },

    get_book_details({ book_id: id }) {
      const { project, workspace } = gate();
      const book = bookOf(project, id);
      const { details } = workspace.getDetails(book.id);
      return { id: book.id, title: book.title, details };
    },

    get_reading_order() {
      return readingOrderOf(gate().workspace);
    },

    list_comments({ chapter_id: id }) {
      const { project, workspace } = gate();
      return { comments: workspace.listComments(found(project, id, ['chapter'], 'chapter').id) };
    },

    list_bookmarks() {
      return { bookmarks: gate().workspace.bookmarks() };
    },

    list_recordings() {
      const { project, workspace } = gate();
      return { recordings: recordingsIn(project, workspace).map(({ file, about }) => ({ id: file.id, name: file.name, recording_of: about || null })) };
    },

    list_found() {
      const { workspace } = gate();
      const { on, waiting } = workspace.found.list();
      return { looking_at_new_writing: on, waiting: waiting.map((one) => ({ id: one.id, name: one.title, what: one.sort, sentence: one.sentence, chapter: one.chapter || null })) };
    },

    list_kind_templates() {
      return { templates: gate().workspace.records.templates() };
    },

    async press_status() {
      gate();
      const press = await has('pressApp')();
      return {
        rt_press: press?.running ? 'open' : press?.installed ? 'installed, not open' : 'not on this computer',
        linked: Boolean(press?.linked),
        ...(sending ? { last_send: { book: sending.title, state: sending.state, ...(sending.message ? { message: sending.message } : {}) } } : {}),
      };
    },

    // The projects Claude was let into, whether or not one is open. No others are named.
    list_projects() {
      if (!access.on) throw new ToolError('Connect Claude is turned off in RT Story Tracker.');
      const workspace = space();
      const projects = (workspace?.listProjects() ?? []).filter((entry) => entry.state === 'ready' && access.levelOf(entry.id) !== 'off');
      return { projects: projects.map((entry) => ({ id: entry.id, title: entry.title, level: access.levelOf(entry.id), open: entry.id === openProject()?.id })) };
    },

    open_project({ project_id: id }) {
      const wanted = reading.list_projects().projects.find((entry) => entry.id === id);
      if (!wanted) throw new ToolError('That isn’t a project the writer has let Claude into. list_projects gives them.');
      if (wanted.open) return { outcome: 'already open' };
      inWindow({ do: 'open', id: wanted.id });
      return { outcome: 'opening', note: 'Call get_project in a moment.' };
    },

    show({ id }) {
      const { project } = gate();
      const item = found(project, id, ['chapter', 'record'], 'chapter or record');
      inWindow({ do: 'show', id: item.id, kind: item.kind });
      return { outcome: 'shown', title: item.title };
    },

    read_aloud({ chapter_id: id }) {
      const { project } = gate();
      const chapter = found(project, id, ['chapter'], 'chapter');
      inWindow({ do: 'read', id: chapter.id });
      return { outcome: 'asked the app to read it', title: chapter.title, note: 'If the writer hears nothing, the app is saying why on screen: there may be no voice on this computer yet.' };
    },

    stop_reading_aloud() {
      gate();
      inWindow({ do: 'stop' });
      return { outcome: 'stopped' };
    },
  };

  // Out of the project, or a note beside it: the story stays as it is.
  const sends = {
    transcribe_recording({ recording_id: id, keep_as: as, book_id: bookId }) {
      const { project, workspace } = gate('write');
      const wanted = recordingsIn(project, workspace).find(({ file }) => file.id === id);
      if (!wanted) throw new ToolError('That isn’t a recording in this project. list_recordings gives them.');
      const book = bookId ? bookOf(project, bookId) : null;
      inWindow({ do: 'transcribe', id: wanted.file.id, title: wanted.file.name, as: as === 'chapter' ? 'chapter' : 'note', bookId: book?.id ?? null });
      return {
        outcome: 'asked the app to turn it into text',
        note: 'It is listened to on this computer, which can take about as long as the recording. The new chapter or research note appears when it is done. If the writer has not downloaded a speech model, the app asks them to; only they can.',
      };
    },

    async send_to_press({ book_id: id, confirmed }) {
      const { project, workspace } = gate('suggest');
      const book = bookOf(project, id);
      const press = await has('pressApp')();
      if (!press?.installed && !press?.running) throw new ToolError('RT Press isn’t on this computer.');
      const questions = pressQuestions(workspace, book.id);
      if (confirmed !== true) {
        return {
          outcome: 'not sent yet',
          ask: 'Have you finished the book, and is it ready to be sent?',
          book: questions.title,
          author: questions.author,
          chapters: questions.chapters,
          words: questions.words,
          has_cover: questions.hasCover,
          ...(questions.picture ? { picture_book: true, note_pages: 'chapters counts its pages.' } : {}),
          ...(questions.newer ? { needs: 'RT Press 2.20.0 or later' } : {}),
          note: 'Ask the writer this, telling them the book, its chapters, its words and whether it has a cover. Call send_to_press again with confirmed true only after they say yes.',
        };
      }
      if (sending?.state === 'waiting') throw new ToolError(`“${sending.title}” is still waiting for RT Press to answer.`);
      const send = { title: questions.title, state: 'waiting', message: '' };
      sending = send;
      const done = Promise.resolve(has('sendToPress')({ id: book.id })).then(
        (result) => {
          send.state = result.sent ? (result.how === 'link' ? 'opened in RT Press' : 'RT Press was started with it') : 'not sent';
          send.message = result.message ?? '';
        },
        (error) => {
          send.state = 'failed';
          send.message = error.message;
        },
      ).then(() => tell({ notice: send.state === 'failed' || send.state === 'not sent' ? `“${send.title}” wasn’t sent to RT Press.` : `“${send.title}” is in RT Press.` }));
      let timer;
      await Promise.race([done, new Promise((resolve) => { timer = setTimeout(resolve, waitMs); })]);
      clearTimeout(timer);
      if (send.state === 'failed' || send.state === 'not sent') throw new ToolError(send.message || 'The book wasn’t sent.');
      return {
        outcome: send.state === 'waiting' ? 'sent, and RT Press is asking whether to open it' : send.state,
        book: send.title,
        note: 'If RT Press asks whether to open the book and you’re connected to it (rt-press), use its get_app to see the question and answer_question with yes true. If you aren’t connected to RT Press, tell the writer to click Open there. press_status says how it went.',
      };
    },

    async export_book({ id, format }) {
      const { project } = gate('suggest');
      if (!Object.hasOwn(EXPORT_FORMATS, format)) throw new ToolError(`format is one of: ${Object.keys(EXPORT_FORMATS).join(', ')}.`);
      const item = id === project.id ? project.getItem(project.id) : found(project, id, ['book', 'chapter'], 'book or chapter');
      const scope = item.kind === 'project' ? 'project' : item.kind;
      const file = freeName(exportsFolder(), safeName(item.title), EXPORT_FORMATS[format].extension);
      await exportFile(project, { scope, id: item.id, format, file });
      tell({ notice: `Claude exported “${item.title}”.` });
      return saved(file);
    },

    export_universe_bible() {
      const { project, workspace } = gate('suggest');
      const title = project.title();
      const made = universeBible({ project, records: workspace.records, title, when: new Date().toLocaleDateString('en-CA') }, {});
      const file = freeName(exportsFolder(), `${safeName(title)} - Universe Bible`, 'md');
      fs.writeFileSync(file, made.markdown);
      tell({ notice: 'Claude saved the Universe Bible.' });
      return saved(file);
    },

    async export_everything() {
      const { project } = gate('suggest');
      const folder = freeName(exportsFolder(), `${safeName(project.title())} - everything ${new Date().toLocaleDateString('en-CA')}`);
      fs.mkdirSync(folder, { recursive: true });
      await exportEverything(project, folder);
      tell({ notice: 'Claude exported the whole project.' });
      return { outcome: 'saved', folder, note: 'Tell the writer the folder.' };
    },

    async open_in_reader({ id }) {
      const { project } = gate('suggest');
      const item = found(project, id, ['book', 'chapter'], 'book or chapter');
      await has('openInReader')({ scope: item.kind, id: item.id });
      return { outcome: 'sent to RT Markdown Reader', title: item.title };
    },

    backup_now() {
      gate('suggest');
      has('backupNow')();
      return { outcome: 'backed up' };
    },

    add_comment({ chapter_id: id, text }) {
      const { project, workspace } = gate('suggest');
      const chapter = found(project, id, ['chapter'], 'chapter');
      const comment = workspace.addComment({ chapterId: chapter.id, text: string(text, 'text', 2000) });
      tell({ itemId: chapter.id, notice: `Claude added a comment to “${chapter.title}”.` });
      return { outcome: 'added', id: comment.id };
    },
  };

  const addItem = (kind, parentId, title, reason) => {
    const { project, workspace } = gate('write');
    const made = workspace.addItem({ kind, parentId, title: titleOf(title, 'title') });
    changes.added('added-item', made.item.id, reasonOf({ reason }));
    refreshed(project, `Claude added the ${kind} “${project.getItem(made.item.id).title}”.`);
    return { outcome: 'added', id: made.item.id };
  };

  const writes = {
    rename({ id, title, reason }) {
      const { project } = gate('write');
      const item = found(project, id, NAMED, 'project, series, book, part, chapter or kind of record');
      const after = titleOf(title, 'title');
      if (after === item.title) throw new ToolError('That’s already its name.');
      return holding(project, item.id, 'write', () => {
        const before = project.getItem(item.id).title;
        changes.renamed(item.id, before, after, reasonOf({ reason }));
        return { result: { outcome: 'renamed', from: before, to: after }, happened: { itemId: item.id, outline: project.outline(), notice: `Claude renamed “${before}” to “${after}”.` } };
      });
    },

    move({ id, into_id: into, before_id: before, reason }) {
      const { project } = gate('write');
      const item = found(project, id, MOVABLE, 'series, book, part or chapter');
      const parent = found(project, into, null, 'place');
      if (!canHold(parent.kind, item.kind)) throw new ToolError(`A ${item.kind} can’t go into a ${parent.kind}. A chapter goes into a book or a part, a part into a book, a book into a series or the project.`);
      if (before && found(project, before, null, 'item').parentId !== parent.id) throw new ToolError('before_id has to be something already in that place.');
      return holding(project, item.id, 'write', () => {
        changes.moved(item.id, parent.id, before ?? null, reasonOf({ reason }));
        return { result: { outcome: 'moved', title: item.title, into: parent.title }, happened: { outline: project.outline(), notice: `Claude moved “${item.title}”.` } };
      });
    },

    add_series({ title, reason }) {
      return addItem('series', gate('write').project.id, title, reason);
    },

    add_book({ title, series_id: series, reason }) {
      const { project } = gate('write');
      return addItem('book', series ? found(project, series, ['series'], 'series').id : project.id, title, reason);
    },

    add_part({ book_id: id, title, reason }) {
      return addItem('part', bookOf(gate('write').project, id).id, title, reason);
    },

    duplicate({ id, reason }) {
      const { project, workspace } = gate('write');
      const item = found(project, id, ['book', 'chapter'], 'book or chapter');
      return holding(project, item.id, 'write', () => {
        const made = workspace.duplicate(item.id);
        changes.added('added-item', made.id, reasonOf({ reason }));
        return { result: { outcome: 'copied', id: made.id, files_not_copied: made.filesLeft }, happened: { outline: project.outline(), notice: `Claude copied “${item.title}”.` } };
      });
    },

    mark_chapter_done({ chapter_id: id, done }) {
      const { project, workspace } = gate('write');
      const chapter = found(project, id, ['chapter'], 'chapter');
      setChapterDone(workspace, { projectId: project.id, chapterId: chapter.id, done: done !== false });
      refreshed(project, `Claude marked “${chapter.title}” ${done === false ? 'not done' : 'done'}.`);
      return { outcome: done === false ? 'not done' : 'done', title: chapter.title };
    },

    set_page({ chapter_id: id, ...wanted }) {
      const { project, workspace } = gate('write');
      const chapter = found(project, id, ['chapter'], 'chapter');
      const now = workspace.loadChapter(chapter.id).page;
      if (!now) throw new ToolError('That isn’t a page of a picture book. set_book_details with form “picture” makes a book one.');
      const changes_ = Object.fromEntries(Object.entries(wanted).filter(([key]) => PAGE_SETTINGS.includes(key)));
      for (const [key, list] of Object.entries(PAGE_CHOICES)) {
        if (key in changes_ && !list.some((one) => one.id === changes_[key])) throw new ToolError(`${key} is one of: ${list.map((one) => one.id).join(', ')}.`);
      }
      const after = cleanPage({ ...now, ...changes_ });
      if (JSON.stringify(after) === JSON.stringify(now)) throw new ToolError('Nothing there is different from what the page already has.');
      workspace.savePage({ id: chapter.id, page: after });
      refreshed(project, `Claude changed how “${chapter.title}” is laid out.`);
      return { outcome: 'saved', before: Object.fromEntries(Object.keys(changes_).map((key) => [key, now[key]])) };
    },

    set_book_status({ book_id: id, status }) {
      const { project, workspace } = gate('write');
      const book = bookOf(project, id);
      const wanted = STATUSES.find((one) => one.id === status || one.label.toLowerCase() === String(status).trim().toLowerCase());
      if (!wanted) throw new ToolError(`status is one of: ${STATUSES.map((one) => one.label).join(', ')}.`);
      const { editions } = parseCatalog(book.catalog);
      const { seriesName, seriesNumber } = parseDetails(book.details);
      saveCatalogEntry(workspace, { projectId: project.id, bookId: book.id, status: wanted.id, editions, seriesName, seriesNumber });
      refreshed(project, `Claude marked “${book.title}” as ${wanted.label}.`);
      return { outcome: 'saved', title: book.title, status: wanted.label };
    },

    set_book_details({ book_id: id, details }) {
      const { project, workspace } = gate('write');
      const book = bookOf(project, id);
      if (!details || typeof details !== 'object' || Array.isArray(details)) throw new ToolError('details is a list of names with their values.');
      const unknown = Object.keys(details).filter((key) => !BOOK_DETAILS.includes(key));
      if (unknown.length) throw new ToolError(`There’s no detail called ${unknown.join(', ')}. There is: ${BOOK_DETAILS.join(', ')}.`);
      const current = parseDetails(book.details);
      const after = cleanDetails({ ...current, ...details });
      if (JSON.stringify(after) === JSON.stringify(cleanDetails(current))) throw new ToolError('Nothing there is different from what the book already has.');
      workspace.saveDetails({ id: book.id, details: after });
      refreshed(project, `Claude changed the details of “${book.title}”.`);
      return { outcome: 'saved', before: Object.fromEntries(Object.keys(details).map((key) => [key, current[key] ?? ''])) };
    },

    set_word_goal({ id, words }) {
      const { project, workspace } = gate('write');
      const item = id === project.id ? project.getItem(project.id) : found(project, id, ['chapter'], 'chapter');
      workspace.setGoal({ id: item.id, goal: words });
      refreshed(project, `Claude set a word goal for “${item.title}”.`);
      return { outcome: 'saved' };
    },

    add_todo({ text, book_id: id }) {
      const { project, workspace } = gate('write');
      const holder = id ? bookOf(project, id) : project.getItem(project.id);
      const todos = parseTodos(holder.catalog);
      const next = cleanTodos([...todos, { id: randomUUID(), text: string(text, 'text', 500), done: false, day: new Date().toLocaleDateString('en-CA') }]);
      if (next.length === todos.length) throw new ToolError('That to-do couldn’t be added. The list may be full.');
      saveTodos(workspace, { projectId: project.id, bookId: id ? holder.id : '', todos: next });
      refreshed(project, 'Claude added a to-do.');
      return { outcome: 'added', id: next.at(-1).id };
    },

    tick_todo({ todo_id: todo, book_id: id, done }) {
      const { project, workspace } = gate('write');
      const holder = id ? bookOf(project, id) : project.getItem(project.id);
      const todos = parseTodos(holder.catalog);
      const one = todos.find((entry) => entry.id === todo);
      if (!one) throw new ToolError('There’s no to-do with that id there. get_catalog lists them.');
      saveTodos(workspace, { projectId: project.id, bookId: id ? holder.id : '', todos: todos.map((entry) => (entry === one ? { ...entry, done: done !== false } : entry)) });
      refreshed(project, 'Claude ticked a to-do.');
      return { outcome: done === false ? 'unticked' : 'ticked', text: one.text };
    },

    jot_idea({ title, text }) {
      const { workspace } = gate('write');
      const made = workspace.records.jotIdea({ title: string(title ?? '', 'title', 500), text: string(text ?? '', 'text', 20_000) });
      const id = made.id ?? made.record?.id;
      if (id) changes.added('added-record', id, '');
      tell({ records: true, notice: 'Claude jotted down an idea.' });
      return { outcome: 'added', id };
    },

    scan_for_names({ book_id: id }) {
      const { project, workspace } = gate('write');
      const book = bookOf(project, id);
      const { added, waiting } = workspace.found.run({ bookId: book.id });
      tell({ records: true, outline: project.outline(), notice: added ? `Claude scanned “${book.title}” and found ${added}.` : `Claude scanned “${book.title}”. Nothing new was found.` });
      return { added, waiting: waiting.length, note: 'What was found is not confirmed yet. list_found gives it.' };
    },

    keep_found({ ids, name, what }) {
      const { project, workspace } = gate('write');
      const wanted = ids === undefined ? 'all' : ids;
      if (wanted !== 'all' && !Array.isArray(wanted)) throw new ToolError('ids is a list, as list_found gives them. Leave it out to keep all.');
      if ((name !== undefined || what !== undefined) && (wanted === 'all' || wanted.length !== 1)) throw new ToolError('A new name or sort is for one at a time.');
      const before = workspace.found.list().waiting.length;
      const changes = name !== undefined || what !== undefined ? { [wanted[0]]: { title: name, sort: what } } : {};
      const { waiting } = workspace.found.keep({ ids: wanted, changes });
      const kept = before - waiting.length;
      tell({ records: true, outline: project.outline(), notice: `Claude kept ${kept} found in the writing.` });
      return { kept, still_waiting: waiting.length };
    },

    add_record_kind({ template_id: template }) {
      const { project, workspace } = gate('write');
      const { made, skipped } = workspace.records.applyTemplate(string(template, 'template_id', 100));
      tell({ records: true, outline: project.outline(), notice: made.length ? `Claude added ${made.join(', ')}.` : 'Those kinds of record were already there.' });
      return { added: made, already_there: skipped };
    },

    freeze_record({ record_id: id, book_id: book }) {
      const { project, workspace } = gate('write');
      const record = found(project, id, ['record'], 'record');
      workspace.records.freeze({ id: record.id, bookId: bookOf(project, book).id });
      tell({ itemId: record.id, notice: `Claude kept a version of “${record.title}”.` });
      return { outcome: 'kept', title: record.title };
    },

    async replace_all({ find, replace_with: replacement, book_id: id, match_case: matchCase, whole_word: wholeWord, reason }) {
      const { project, workspace } = gate('write');
      const query = string(find, 'find', 500);
      const next = string(replacement, 'replace_with', 500);
      if (!query) throw new ToolError('Say what to find.');
      const scope = id ? { scope: 'book', bookId: bookOf(project, id).id } : { scope: 'project' };
      const options = { matchCase: Boolean(matchCase), wholeWord: Boolean(wholeWord) };
      let count = 0;
      const done = [];
      for (const chapter of workspace.chaptersIn(scope)) {
        if (!replaceInDocument(toDocument(chapter.body), query, next, options).count) continue;
        await holding(project, chapter.id, 'write', () => {
          // Read again: the page may have been saved while this waited.
          const item = project.getItem(chapter.id);
          const changed = replaceInDocument(toDocument(item.body), query, next, options);
          if (changed.count) {
            changes.rewrite(item.id, JSON.stringify(changed.document), { old: query, new: next, reason: reasonOf({ reason }) });
            count += changed.count;
            done.push(item.title);
          }
          return { result: null, happened: { itemId: item.id, outline: project.outline() } };
        });
      }
      if (count) tell({ notice: `Claude replaced “${query}” in ${done.length} ${done.length === 1 ? 'chapter' : 'chapters'}.` });
      return { outcome: count ? 'replaced' : 'nothing found', places: count, chapters: done };
    },

    list_changes() {
      gate('write');
      const { changes: made, suggestions } = changes.list();
      return {
        changes: made.filter((entry) => !entry.undone).slice(0, 30).map(({ id, what, title, label, before, after, at }) => ({ id, what, title, label, before, after, at })),
        suggestions: suggestions.map(({ id, title, label, before, after, reason, stale }) => ({ id, title, label, before, after, reason, ...(stale ? { stale } : {}) })),
      };
    },

    // Puts back one of Claude's own changes. Never an addition: putting that back would move it to the Trash.
    undo_change({ change_id: id }) {
      const { project } = gate('write');
      const entry = changes.list().changes.find((one) => one.id === id);
      if (!entry) throw new ToolError('There’s no change with that id. list_changes gives them.');
      if (entry.what.startsWith('added')) throw new ToolError('Taking that away would move it to the Trash, which only the writer does.');
      // What's on the page is saved and kept still first, so words just typed aren't written back over this.
      return holding(project, entry.itemId, 'write', () => {
        const result = changes.putBack(id);
        if (result.confirm) throw new ToolError(result.confirm === 'locked' ? 'That record is under canon lock, so only the writer can put it back.' : 'It has changed since, so only the writer can put it back, in the app.');
        return { result: { outcome: 'put back' }, happened: { itemId: result.itemId, outline: project.outline(), notice: 'Claude put a change back.' } };
      });
    },

    accept_suggestion({ suggestion_id: id }) {
      const { project } = gate('write');
      const suggestion = changes.suggestion(string(id, 'suggestion_id', 100));
      return holding(project, suggestion.itemId, 'write', () => {
        const result = changes.accept(suggestion.id);
        if (result.confirm) throw new ToolError('That record is under canon lock, so only the writer can accept it.');
        return { result: { outcome: 'accepted' }, happened: { itemId: result.itemId, outline: project.outline(), notice: 'Claude accepted a suggestion.' } };
      });
    },
  };

  // The calendar, kinds of record, the Timeline, sources, RT Press’s changes and a new project (story.js).
  const story = createStoryActions({ gate, changes, holding, tell, app, string, titleOf, reasonOf, found, bookOf, has, inWindow });

  // `now` answers at once. `inTurn` waits for the change before it to finish.
  return { now: { ...reading, ...story.now }, inTurn: { ...sends, ...writes, ...story.inTurn } };
}

module.exports = { BOOK_DETAILS, createActions, freeName };
