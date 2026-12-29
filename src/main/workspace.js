'use strict';
// What the window can ask for. Everything from the window is checked here, because the storage trusts its callers.
const path = require('node:path');
const fs = require('node:fs');
const { cleanDetails, parseDetails } = require('../shared/details');
const { findInDocument, replaceInDocument } = require('../shared/find');
const { findNode } = require('../shared/outline');
const { parseDocument, plainText, toDocument } = require('../shared/text');
const { Records } = require('./records');
const { Citations } = require('./citations');
const { Found } = require('./found');
const { parseType } = require('../shared/records');
const { PRACTICE_TITLE, SAMPLE_TITLE, fillSample } = require('./sample');

const { imageSize } = require('./import/formats');
const { EXTENSIONS: PICTURE_TYPES } = require('./export/pictures');
const MAX_PREVIEW = 30 * 1024 * 1024;
const PREVIEW_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

const MAX_TITLE = 500;
const MAX_BODY = 64 * 1024 * 1024;
const { cleanPage, parsePage } = require('../shared/picture-book');
const FIRST_CHAPTER = 'Chapter 1';
const MAX_GOAL = 10000000;
const MAX_RESULTS = 500;

function cleanTitle(title, fallback) {
  if (typeof title !== 'string') throw new Error('A title has to be text.');
  return title.trim().slice(0, MAX_TITLE) || fallback;
}

const FILE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg' };
const typeOf = (file) => FILE_TYPES[path.extname(file).toLowerCase()] ?? '';
const toImported = (blocks) => ({ type: 'doc', content: blocks.length ? blocks : [{ type: 'paragraph' }] });
const holds = (block, node) => block === node || (block.content ?? []).some((child) => holds(child, node));

function cleanComment(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('A comment needs some words.');
  return text.trim().slice(0, 20000);
}

function needId(id) {
  if (typeof id !== 'string' || !id) throw new Error('That item is missing.');
  return id;
}

class Workspace {
  constructor(library) {
    this.library = library;
    this.project = null;
    this.lastReplace = null;
    this.key = null;
    this.locked = false;
    this.passUntil = 0;
    this.mustReset = false;
    this.busy = 0;
    this.activity = { mode: 'write', chapterId: null };
    this.records = new Records(this);
    this.found = new Found(this);
    this.citations = new Citations(this);
  }

  listProjects() {
    return this.library
      .listProjects()
      .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
  }

  createProject(title, form) {
    const name = cleanTitle(title, 'Untitled project');
    const id = this.library.createProject(name);
    const opened = this.openProject(id);
    const book = this.project.addItem({ kind: 'book', parentId: id, title: name });
    if (form === 'short' || form === 'picture') this.project.putItem({ id: book.id, details: JSON.stringify(cleanDetails({ form })) });
    this.project.addItem({ kind: 'chapter', parentId: book.id, title: form === 'picture' ? 'Page' : form === 'short' ? 'The story' : FIRST_CHAPTER });
    return { ...opened, outline: this.project.outline() };
  }

  createSample() {
    return this.makeSample(SAMPLE_TITLE, { sample: true }, 'sample');
  }

  // The Tutorial's practice book: the sample story in a project of its own.
  createPractice() {
    return this.makeSample(PRACTICE_TITLE, { practice: true }, 'practice book');
  }

  makeSample(title, kind, called) {
    const id = this.library.createProject(title, kind);
    const opened = this.openProject(id);
    fillSample(this.project, this.records, { called });
    this.found.begin({ again: true });
    return { ...opened, outline: this.project.outline() };
  }

  // The key stays here for as long as the project is open, because adding a way in needs it, and goes when it closes.
  openProject(id, projectKey = null) {
    this.closeProject();
    const key = Buffer.from(projectKey ?? this.library.appKey(needId(id)));
    this.project = this.library.openProject(needId(id), key);
    this.project.onChange = () => this.onChange?.();
    this.key = key;
    this.locked = this.library.isLocked(id);
    this.lastReplace = null;
    this.project.tidy();
    try {
      this.records.takeInPronunciations();
    } catch {
      // The old list is left where it is, and tried again next time. A project always opens.
    }
    try {
      // What is written from here on is looked through for names and dates (issue 133).
      this.found.begin();
    } catch {
      // Tried again when Records or the Timeline is opened.
    }
    return { id, title: this.project.title(), outline: this.project.outline(), progress: this.progress(), locked: this.locked };
  }

  // For anything that has to let go of a project's words when it closes or locks.
  whenClosed(letGo) {
    (this.closers ??= []).push(letGo);
  }

  closeProject() {
    // While the project is still open: the book folder takes its last closed copy. Closing always goes on, whatever happens here.
    if (this.project) {
      try {
        this.willClose?.();
      } catch {
        // The copy is tried again the next time the project is open.
      }
    }
    // Anything else holding words from the project lets go of them.
    this.onClose?.();
    for (const letGo of this.closers ?? []) letGo();
    this.project?.close();
    this.project = null;
    this.key?.fill(0);
    this.key = null;
    this.locked = false;
    this.lastReplace = null;
    this.passUntil = 0;
    this.mustReset = false;
    this.activity = { mode: 'write', chapterId: null };
  }

  // What the author is looking at, for the line a linked app can ask for. Only what's checked here is kept.
  setActivity({ mode, chapterId }) {
    if (!['write', 'records', 'timeline'].includes(mode)) throw new Error('That isn’t somewhere in the app.');
    const chapter = typeof chapterId === 'string' && this.project ? this.project.getItem(chapterId) : null;
    this.activity = { mode, chapterId: chapter?.kind === 'chapter' ? chapter.id : null };
  }

  removeSample(id) {
    if (this.project?.id === id) this.closeProject();
    this.library.removeSample(needId(id));
  }

  removePractice(id) {
    if (this.project?.id === id) this.closeProject();
    this.library.removePractice(needId(id));
  }

  // A book's details. Author and publisher are kept on the project too, so the next book starts with them filled in.
  getDetails(id) {
    const item = this.need(id);
    const defaults = parseDetails(this.project.getItem(this.project.id).details);
    const cover = this.project.cover(id);
    return {
      title: item.title,
      details: { ...defaults, ...parseDetails(item.details) },
      cover: cover ? { width: cover.width, height: cover.height, url: `data:${cover.type};base64,${Buffer.from(cover.data).toString('base64')}` } : null,
    };
  }

  saveDetails({ id, details }) {
    const item = this.need(id);
    if (item.kind !== 'book') throw new Error('Details belong to a book.');
    const clean = cleanDetails(details);
    this.project.putItem({ id, details: JSON.stringify(clean) });
    const { author, publisher } = clean;
    const project = this.project.getItem(this.project.id);
    const defaults = { ...parseDetails(project.details), ...(author ? { author } : {}), ...(publisher ? { publisher } : {}) };
    this.project.putItem({ id: this.project.id, details: JSON.stringify(defaults) });
    return clean;
  }

  setCover(id, picture) {
    if (this.need(id).kind !== 'book') throw new Error('A cover belongs to a book.');
    this.project.setCover(id, picture);
  }

  removeCover(id) {
    this.open().removeCover(needId(id));
  }

  // The book that imported chapters go into. A brand new book's empty first chapter makes way for them.
  importTarget(target, title, details) {
    if (target?.kind === 'book') {
      const book = this.need(target.id);
      if (book.kind !== 'book') throw new Error('Choose a book to import into.');
      const merged = cleanDetails({ ...details, ...parseDetails(book.details) });
      this.project.putItem({ id: book.id, details: JSON.stringify(merged) });
      return book.id;
    }
    const parent = target?.parentId ?? this.open().id;
    const book = this.project.addItem({ kind: 'book', parentId: parent, title: cleanTitle(target?.title ?? '', title || 'Imported book') });
    const clean = cleanDetails(details);
    if (Object.keys(clean).length) this.project.putItem({ id: book.id, details: JSON.stringify(clean) });
    return book.id;
  }

  dropEmptyStart(bookId) {
    const chapters = this.project.listChildren(bookId).filter((item) => item.kind !== 'attachment');
    if (chapters.length === 1 && chapters[0].kind === 'chapter' && !plainText(chapters[0].body).trim()) {
      this.project.removeItem(chapters[0].id);
    }
  }

  // Everything lands in one step, so a failure partway leaves the project as it was.
  importSections({ target, title, details, cover, sections, comments = {}, marks = {} }) {
    const project = this.open();
    let bookId;
    let first = null;
    let chapters = 0;
    let made = [];
    project.db.transaction(() => {
      bookId = this.importTarget(target, title, details);
      this.dropEmptyStart(bookId);
      if (cover && !project.cover(bookId)) project.setCover(bookId, cover);
      const toSave = [];
      let parentId = target?.partId ?? bookId;
      for (const section of sections) {
        if (section.type === 'part') {
          parentId = project.addItem({ kind: 'part', parentId: bookId, title: section.title }).id;
          continue;
        }
        const chapter = project.addItem({ kind: 'chapter', parentId, title: cleanTitle(section.title, 'Untitled chapter') });
        toSave.push({ chapter, section });
        first ??= chapter.id;
        chapters += 1;
      }
      // Each comment marks the words it was on, so its new ID goes on those words before the chapter is saved.
      for (const [number, text] of Object.entries(comments)) {
        const words = marks[number];
        if (!words?.length || !text) continue;
        const owner = toSave.find(({ section }) => section.blocks.some((block) => holds(block, words[0])));
        if (!owner) continue;
        const note = project.addItem({ kind: 'comment', parentId: owner.chapter.id, title: cleanComment(text) });
        for (const node of words) (node.marks ??= []).push({ type: 'comment', attrs: { id: note.id } });
      }
      for (const { chapter, section } of toSave) {
        project.putItem({ id: chapter.id, body: JSON.stringify(toImported(section.blocks)) });
      }
      made = toSave.map(({ chapter }) => chapter);
    })();
    return { bookId, first, chapters, made, outline: this.outline() };
  }

  // A new project starts with an empty book, which is only in the way once real books have come in.
  dropEmptyBooks() {
    const books = this.outline().children.filter((node) => node.kind === 'book');
    if (books.length + this.outline().children.filter((node) => node.kind === 'series').length < 2) return;
    for (const book of books) {
      const only = book.children.length === 1 ? this.project.getItem(book.children[0].id) : null;
      const empty = book.children.length === 0 || (only?.kind === 'chapter' && !plainText(only.body).trim());
      if (empty && this.project.listChildren(book.id).every((item) => item.kind !== 'attachment')) this.project.removeItem(book.id);
    }
  }

  async addAttachments({ parentId, files }) {
    if (this.need(parentId).kind === 'record' && !this.records.holdsFiles(parentId)) throw new Error('Only a research source keeps files of its own.');
    const added = [];
    for (const file of files) added.push(await this.project.addAttachment(parentId, { name: path.basename(file), source: file, type: typeOf(file) }));
    return added.length;
  }

  // A chapter's own pictures: PNG and JPEG only, which every export can hold. Every file is checked before any is kept.
  async addPictures({ parentId, files }) {
    if (this.need(parentId).kind !== 'chapter') throw new Error('Pictures go in a chapter.');
    for (const file of files) {
      const type = typeOf(file);
      const size = PICTURE_TYPES[type] && fs.statSync(file).size;
      const data = size && size <= MAX_PREVIEW ? fs.readFileSync(file) : null;
      if (!data || !imageSize(data) || (data[0] === 0x89) !== (type === 'image/png')) throw new Error(`“${path.basename(file)}” isn’t a PNG or JPEG picture that can go on the page. The largest it can be is 30 MB.`);
    }
    const added = [];
    for (const file of files) {
      const item = await this.project.addAttachment(parentId, { name: path.basename(file), source: file, type: typeOf(file) });
      added.push({ id: item.id, name: path.basename(file) });
    }
    return added;
  }

  listAttachments(id) {
    return this.open().listAttachments(needId(id));
  }

  async previewAttachment(id) {
    const { file, size, type } = this.open().attachment(needId(id));
    if (!PREVIEW_TYPES.has(type) || size > MAX_PREVIEW) return null;
    return `data:${type};base64,${(await this.project.attachments.read(file)).toString('base64')}`;
  }

  saveAttachment(id, destination) {
    const { file } = this.open().attachment(needId(id));
    return this.project.attachments.saveTo(file, destination);
  }

  listProjectTrash() {
    return this.library.trashedProjects();
  }

  open() {
    if (!this.project) throw new Error('No project is open.');
    return this.project;
  }

  need(id) {
    const item = this.open().getItem(needId(id));
    if (!item) throw new Error("That item isn't in this project.");
    return item;
  }

  outline() {
    return this.open().outline();
  }

  addItem({ kind, parentId, title, form }) {
    const item = this.open().addItem({ kind, parentId: needId(parentId), title: cleanTitle(title, `New ${kind}`) });
    if (kind === 'book' && form) this.project.putItem({ id: item.id, details: JSON.stringify(cleanDetails({ form })) });
    return { item: { id: item.id, kind: item.kind }, outline: this.outline() };
  }

  rename({ id, title }) {
    const item = this.need(id);
    this.project.putItem({ id, title: cleanTitle(title, item.title) });
    return this.outline();
  }

  move({ id, parentId, beforeId }) {
    this.need(id);
    this.project.moveItem(id, { parentId: needId(parentId), beforeId: beforeId ?? null });
    return this.outline();
  }

  // Several chapters moved together, in the order given, to one place.
  moveMany({ ids, parentId, beforeId }) {
    const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(needId))];
    if (wanted.length === 0 || wanted.some((id) => this.need(id).kind !== 'chapter')) throw new Error('Only chapters can be moved together.');
    const project = this.open();
    const to = needId(parentId);
    project.db.transaction(() => {
      // The place is "before this row", and that row may be one of those moving. Then it's the first one after it that stays.
      let before = beforeId ?? null;
      if (wanted.includes(before)) {
        const rows = project.listChildren(to);
        before = rows.slice(rows.findIndex((row) => row.id === before)).find((row) => !wanted.includes(row.id))?.id ?? null;
      }
      for (const id of wanted) project.moveItem(id, { parentId: to, beforeId: before });
    })();
    return this.outline();
  }

  // A new part that starts at a chapter: that chapter and those after it, up to the next part.
  startPart(id) {
    const chapter = this.need(id);
    if (chapter.kind !== 'chapter' || chapter.trashedAt) throw new Error('A part starts at a chapter.');
    const project = this.open();
    let part;
    project.db.transaction(() => {
      const parent = project.getItem(chapter.parentId);
      const book = parent.kind === 'part' ? project.getItem(parent.parentId) : parent;
      const rows = project.listChildren(parent.id).filter((row) => !row.trashedAt);
      const rest = rows.slice(rows.findIndex((row) => row.id === chapter.id));
      const end = rest.findIndex((row) => row.kind === 'part');
      const moving = rest.slice(0, end < 0 ? rest.length : end).filter((row) => row.kind === 'chapter');
      // In a part, the new one goes after it. Straight in the book, it takes the first chapter's place.
      const shelf = project.listChildren(book.id);
      const before = parent.kind === 'part' ? shelf[shelf.findIndex((row) => row.id === parent.id) + 1]?.id ?? null : chapter.id;
      part = project.addItem({ kind: 'part', parentId: book.id, title: 'New part' });
      project.moveItem(part.id, { parentId: book.id, beforeId: before });
      for (const row of moving) project.moveItem(row.id, { parentId: part.id, beforeId: null });
    })();
    return { id: part.id, outline: this.outline() };
  }

  // A copy of a book or a chapter, put straight after it. The writing, parts, goals and comments are copied, and a book's details and
  // cover. Its files and earlier versions aren't, and the number of files left behind is given back, so the window can say so.
  duplicate(id) {
    const item = this.need(id);
    if (item.kind !== 'book' && item.kind !== 'chapter') throw new Error('Only a book or a chapter can be duplicated.');
    if (item.trashedAt) throw new Error('That’s in the Trash. Bring it back first.');
    const project = this.open();
    let copy;
    let filesLeft = 0;
    project.db.transaction(() => {
      const copyOf = (source, parentId, title) => {
        const made = project.addItem({ kind: source.kind, parentId, title });
        const children = project.listChildren(source.id).filter((child) => !child.trashedAt);
        // A comment marks words in the writing by its id, so each copy of a comment takes its id's place in the copied writing.
        let body = source.body;
        for (const comment of children.filter((child) => child.kind === 'comment')) {
          const twin = project.addItem({ kind: 'comment', parentId: made.id, title: comment.title });
          body = body.replaceAll(comment.id, twin.id);
        }
        project.putItem({ id: made.id, body, details: source.details, goal: source.goal });
        const cover = project.cover(source.id);
        if (cover) project.setCover(made.id, cover);
        filesLeft += children.filter((child) => child.kind === 'attachment').length;
        for (const child of children) if (child.kind === 'part' || child.kind === 'chapter') copyOf(child, made.id, child.title);
        return made;
      };
      copy = copyOf(item, item.parentId, cleanTitle(`${item.title} (copy)`, 'Copy'));
      const siblings = project.listChildren(item.parentId).filter((sibling) => sibling.id !== copy.id);
      const next = siblings[siblings.findIndex((sibling) => sibling.id === item.id) + 1];
      project.moveItem(copy.id, { parentId: item.parentId, beforeId: next?.id ?? null });
    })();
    return { id: copy.id, filesLeft, outline: this.outline() };
  }

  trashItem(id) {
    const item = this.need(id);
    if (item.kind === 'project' || item.kind === 'comment' || item.kind === 'calendar') throw new Error("That can't go to the Trash here.");
    if (item.kind === 'recordversion') throw new Error('A frozen version stays with its record. It can’t be thrown away on its own.');
    this.project.trashItem(id);
    return this.outline();
  }

  listTrash() {
    return this.open().trashed();
  }

  restoreItem(id) {
    this.need(id);
    this.project.restoreItem(id);
    return this.outline();
  }

  trashProject(id) {
    if (this.project?.id === id) this.closeProject();
    this.library.trashProject(needId(id));
  }

  restoreProject(id) {
    this.library.restoreProject(needId(id));
  }

  // Chapters keep earlier versions, and so do lore pages.
  listVersions(chapterId) {
    const item = this.need(chapterId);
    const lore = item.kind === 'record' && parseType(this.project.getItem(item.parentId).details).purpose === 'lore';
    if (item.kind !== 'chapter' && !lore) throw new Error("That isn't a chapter.");
    return this.project.listVersions(chapterId);
  }

  // A new book with the idea's name. The idea stays, marked used and linked to it.
  bookFromIdea({ id, confirmLocked }) {
    const idea = this.records.recordItem(id);
    const project = this.project;
    const bookId = project.db.transaction(() => {
      const book = project.addItem({ kind: 'book', parentId: project.id, title: cleanTitle(idea.title, 'New book') });
      project.addItem({ kind: 'chapter', parentId: book.id, title: FIRST_CHAPTER });
      this.records.ideaUsed({ id, bookId: book.id, confirmLocked });
      return book.id;
    })();
    return { bookId, outline: this.outline() };
  }

  // Both sides of a comparison, as the window shows them.
  getVersion({ chapterId, versionId }) {
    const version = this.open().getVersion(versionId);
    if (!version || version.item_id !== chapterId) throw new Error("That version isn't part of this chapter.");
    return { title: version.title, body: version.body, words: version.words, at: version.at };
  }

  // What's on the page now is kept first, so restoring can never lose anything.
  restoreVersion({ chapterId, versionId }) {
    const version = this.getVersion({ chapterId, versionId });
    const current = this.need(chapterId);
    this.project.db.transaction(() => {
      this.project.keepVersion(current, 'restore');
      // A record is saved the way its page saves it, so canon lock holds and its links are worked out again.
      if (current.kind === 'record') this.records.save({ id: chapterId, title: version.title, notes: version.body });
      else this.project.putItem({ id: chapterId, title: version.title, body: version.body });
    })();
    return { outline: this.outline() };
  }

  packProject(id, file, options) {
    this.library.packProject(id, file, this.project?.id === id ? this.project : null, options);
  }

  packProjectLater(id, file) {
    return this.library.packProjectLater(id, file, this.open());
  }

  importProject(file, { replace = false, projectKey = null } = {}) {
    if (replace) this.closeProject();
    return this.library.importProject(file, { replace, projectKey });
  }

  loadChapter(id) {
    const item = this.need(id);
    if (item.kind !== 'chapter') throw new Error("That isn't a chapter.");
    const chapter = { id: item.id, title: item.title, body: item.body, words: item.words, goal: item.goal };
    const book = this.bookAround(item);
    const details = book ? parseDetails(book.details) : {};
    if (details.form !== 'picture') return chapter;
    return { ...chapter, page: parsePage(item.details), book: { id: book.id, trim: details.trim, textSize: Number(details.textSize) } };
  }

  // The book a chapter is in, through its part.
  bookAround(item) {
    let at = item;
    for (let step = 0; at && step < 4; step += 1) {
      if (at.kind === 'book') return at;
      at = at.parentId ? this.project.getItem(at.parentId) : null;
    }
    return null;
  }

  // A picture book page's layout, picture and note. The words are saved as any chapter's are.
  savePage({ id, page }) {
    const item = this.need(id);
    if (item.kind !== 'chapter') throw new Error("That isn't a page.");
    const clean = cleanPage(page);
    this.project.putItem({ id, details: JSON.stringify({ page: clean }) });
    return clean;
  }

  saveChapter({ id, title, body }) {
    const item = this.need(id);
    if (item.kind !== 'chapter') throw new Error("That isn't a chapter.");
    if (typeof body !== 'string' || body.length > MAX_BODY) throw new Error("That chapter can't be saved.");
    if (body && !parseDocument(body)) throw new Error("That chapter can't be saved.");
    if (body !== item.body) this.project.versionIfDue(item);
    const saved = this.project.putItem({ id, title: cleanTitle(title, item.title), body });
    this.project.addDayWords(saved.words - item.words);
    return { words: saved.words, progress: this.progress() };
  }

  progress() {
    const project = this.open();
    return { today: project.wordsToday(), dailyGoal: project.getItem(project.id)?.goal ?? 0 };
  }

  // A daily goal lives on the project, and a chapter's goal on that chapter.
  setGoal({ id, goal }) {
    const item = this.need(id);
    if (item.kind !== 'project' && item.kind !== 'chapter') throw new Error("That can't have a goal.");
    if (!Number.isInteger(goal) || goal < 0 || goal > MAX_GOAL) throw new Error('A goal has to be a whole number.');
    this.project.putItem({ id, goal });
    return this.progress();
  }

  // Comments live beside the chapter, so they stay out of its text, its word count and anything exported from it.
  listComments(chapterId) {
    const chapter = this.need(chapterId);
    if (chapter.kind !== 'chapter') throw new Error("That isn't a chapter.");
    return this.project
      .listChildren(chapterId)
      .filter((item) => item.kind === 'comment')
      .map((item) => ({ id: item.id, text: item.title, createdAt: item.createdAt }));
  }

  // A bookmark is a comment that begins with the word, so it never goes into the book and older versions simply show it.
  bookmarks() {
    const mark = /^bookmark(?![\p{L}\p{N}])\s*:?\s*/iu;
    return this.inReadingOrder(this.open().chapters()).flatMap((chapter) => {
      const found = this.listComments(chapter.id).filter((comment) => mark.test(comment.text));
      if (!found.length) return [];
      const near = new Map();
      const walk = (node) => {
        const words = (node.content ?? []).filter((child) => child.type === 'text');
        for (const one of words.flatMap((child) => child.marks ?? []).filter((item) => item.type === 'comment')) {
          if (!near.has(one.attrs.id)) near.set(one.attrs.id, words.map((child) => child.text).join('').slice(0, 80));
        }
        (node.content ?? []).forEach(walk);
      };
      walk(toDocument(chapter.body));
      return found.map((comment) => ({ id: comment.id, chapterId: chapter.id, chapter: chapter.title, name: comment.text.replace(mark, ''), near: near.get(comment.id) ?? '' }));
    });
  }

  addComment({ chapterId, text }) {
    const comment = this.open().addItem({ kind: 'comment', parentId: needId(chapterId), title: cleanComment(text) });
    return { id: comment.id, text: comment.title, createdAt: comment.createdAt };
  }

  editComment({ id, text }) {
    if (this.need(id).kind !== 'comment') throw new Error("That isn't a comment.");
    this.project.putItem({ id, title: cleanComment(text) });
  }

  removeComment(id) {
    if (this.need(id).kind !== 'comment') throw new Error("That isn't a comment.");
    this.project.removeItem(id);
  }

  chaptersIn({ scope, bookId }) {
    const project = this.open();
    const all = project.chapters();
    if (scope === 'project') return this.inReadingOrder(all);
    if (scope !== 'book') throw new Error('Search this book or this project.');
    const book = findNode(this.outline(), needId(bookId));
    if (!book) throw new Error("That book isn't in this project.");
    return this.inReadingOrder(all, book);
  }

  inReadingOrder(chapters, root = this.outline()) {
    const byId = new Map(chapters.map((chapter) => [chapter.id, chapter]));
    const walk = (node) => (node.kind === 'chapter' ? [byId.get(node.id)] : node.children.flatMap(walk));
    return walk(root).filter(Boolean);
  }

  search({ scope, bookId, query, matchCase, wholeWord }) {
    if (typeof query !== 'string' || !query) return { results: [], total: 0 };
    const options = { matchCase: Boolean(matchCase), wholeWord: Boolean(wholeWord) };
    const results = [];
    let total = 0;
    for (const chapter of this.chaptersIn({ scope, bookId })) {
      const found = findInDocument(toDocument(chapter.body), query, options);
      if (found.length === 0) continue;
      total += found.length;
      if (results.length < MAX_RESULTS) {
        results.push({ chapterId: chapter.id, title: chapter.title, count: found.length, first: found[0] });
      }
    }
    return { results, total };
  }

  // A copy of the whole project is kept first, and the old chapters stay in memory so one click can put them back.
  replaceAll({ scope, bookId, query, replacement, matchCase, wholeWord }) {
    if (typeof query !== 'string' || !query || typeof replacement !== 'string') throw new Error('Type what to find.');
    const options = { matchCase: Boolean(matchCase), wholeWord: Boolean(wholeWord) };
    const project = this.open();
    const chapters = this.chaptersIn({ scope, bookId });
    project.backupTo(path.join(path.dirname(project.file), 'backups', 'before-replace.db'));
    const old = [];
    let count = 0;
    project.db.transaction(() => {
      for (const chapter of chapters) {
        const changed = replaceInDocument(toDocument(chapter.body), query, replacement, options);
        if (changed.count === 0) continue;
        const after = JSON.stringify(changed.document);
        old.push({ id: chapter.id, body: chapter.body, after });
        project.keepVersion(chapter, 'replace');
        count += changed.count;
        project.putItem({ id: chapter.id, body: after });
      }
    })();
    this.lastReplace = old.length ? old : null;
    return { count, chapters: old.length, outline: this.outline() };
  }

  undoReplace() {
    if (!this.lastReplace) throw new Error('There is nothing to put back.');
    const project = this.open();
    project.db.transaction(() => {
      for (const { id, body, after } of this.lastReplace) {
        // A chapter that has changed since the replace, by typing or by Claude, is kept as it is now before it's put back.
        const now = project.getItem(id);
        if (now && now.body !== after) project.keepVersion(now, 'restore');
        project.putItem({ id, body });
      }
    })();
    this.lastReplace = null;
    return { outline: this.outline() };
  }
}

module.exports = { Workspace, cleanTitle, toImported };
