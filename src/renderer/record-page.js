// One record, as a page: its name and number, its fields, its notes, and everything that links to it. It saves by
// itself, the same way a chapter does. The same page is used beside the writing, so a record can be looked at without
// leaving the chapter.
import { cleanPastedHTML } from './clean-paste.js';
import { Editor, getSchema } from '@tiptap/core';
import { canRead } from '../shared/readable.js';
import { Saver, pausesFor } from '../shared/saver.js';
import { isLooseDate, readNumber } from '../shared/records.js';
import { documentFromText, plainText, toDocument } from '../shared/text.js';
import { el, fill, oneLine } from './dom.js';
import { icon } from './icons.js';
import { mentionSuggestions, selectMention } from './mentions.js';
import { FindHighlight, setFind, stepFind } from './find-plugin.js';
import { matchesIn } from '../shared/find.js';
import { notesBar } from './format-tools.js';
import { notesContent, printNotesContent } from './page-schema.js';
import { openRecordPicker } from './record-picker.js';
import { openCalendarDialog } from './calendar-dialog.js';
import { dateField } from './date-field.js';
import { openFreeze, openPrintRecords } from './record-versions.js';
import { openHistory } from './history.js';
import { ProjectWords, refreshProjectWords } from './spell-words.js';
import { SourceFiles } from './source-files.js';

const STATE = { unsaved: 'Editing', saving: 'Saving…', saved: 'Saved', refused: 'Not saved', failed: 'Couldn’t save. Trying again…' };
const UNREAD_NOTES = 'These notes have something in them that this version of the app can’t show, so they can’t be edited here. Nothing in them has been changed. Below are their words, without formatting. A newer version of RT Story Tracker may open them.';

// What an editor for saved notes starts with. Notes this version can't hold in full are shown as words only, and can't be edited.
function notesToShow(content, body) {
  const saved = toDocument(body);
  const unread = !canRead(getSchema(content), saved);
  return { unread, document: unread ? documentFromText(plainText(saved)) : saved };
}

export class RecordPage {
  constructor(root, { api, onError, onOpenRecord, onOpenChapter, onOpenVersion, onSaved, onTrashed, onClashes, onBook, compact = false }) {
    this.api = api;
    this.onError = onError;
    this.onOpenRecord = onOpenRecord;
    this.onOpenChapter = onOpenChapter;
    this.onOpenVersion = onOpenVersion;
    this.onSaved = onSaved;
    this.onTrashed = onTrashed;
    this.onClashes = onClashes;
    this.onBook = onBook;
    this.compact = compact;
    this.data = null;
    this.editor = null;
    this.printEditor = null;
    this.notesTouched = false;
    this.printTouched = false;
    this.notesUnread = false;
    this.printUnread = false;
    this.confirmedLock = false;
    // True after the app refused a save because the record is under canon lock, until a save goes through.
    this.refused = false;

    this.saver = new Saver({
      ...pausesFor(navigator.platform),
      read: () => this.snapshot(),
      write: (input) => this.write(input),
      onState: (state, error) => this.showState(state, error),
    });
    this.root = el('div', { class: `record-page${compact ? ' compact' : ''}` });
    root.replaceChildren(this.root);
  }

  get id() {
    return this.data?.record.id ?? null;
  }

  snapshot() {
    return {
      id: this.data.record.id,
      title: this.title,
      number: this.number,
      values: structuredClone(this.values),
      // Notes that are only being shown are never sent to be saved, whatever happened on the page.
      ...(this.notesTouched && !this.notesUnread ? { notes: JSON.stringify(this.editor.getJSON()) } : {}),
      ...(this.printTouched && !this.printUnread ? { printNotes: JSON.stringify(this.printEditor.getJSON()) } : {}),
      // Only once the author has said yes to changing a record that's under canon lock.
      ...(this.data.record.locked && this.confirmedLock ? { confirmLocked: true } : {}),
    };
  }

  async write(input) {
    try {
      const saved = await this.api.saveRecord(input);
      this.refused = false;
      if (input.notes !== undefined && this.snapshotNotesStillCurrent(input.notes)) this.notesTouched = false;
      if (input.printNotes !== undefined && JSON.stringify(this.printEditor.getJSON()) === input.printNotes) this.printTouched = false;
      Object.assign(this.data.record, { updatedAt: saved.updatedAt, number: saved.number, label: saved.label });
      this.onSaved?.(saved);
      this.checkClashes();
      if (this.data?.type.purpose === 'word') refreshProjectWords(this.api).catch((error) => this.onError(error.message));
      return true;
    } catch (error) {
      // Canon lock, and a number someone else has, are the author's to settle. Trying again would only say the same thing every few seconds.
      if (/^Canon lock/.test(error.message)) {
        this.onError(error.message);
        // The page didn't know: the record was locked somewhere else, such as beside the writing. So it locks too.
        this.refused = true;
        this.data.record.locked = true;
        this.confirmedLock = false;
        const box = this.root.querySelector('#canon-lock');
        if (box) box.checked = true;
        this.applyLock();
        return false;
      }
      if (!/already used/.test(error.message)) throw error;
      this.onError(error.message);
      this.number = this.data.record.number;
      this.numberInput.value = this.data.record.label;
      return false;
    }
  }

  snapshotNotesStillCurrent(saved) {
    return JSON.stringify(this.editor.getJSON()) === saved;
  }

  showState(state, error) {
    if (!this.stateLabel) return;
    const shown = state === 'saved' && this.refused ? 'refused' : state;
    this.stateLabel.textContent = STATE[shown];
    this.stateLabel.dataset.state = shown;
    if (state === 'failed') this.onError(error.message);
  }

  async open(id, { fresh = false } = {}) {
    await this.flush();
    this.data = await this.api.getRecord(id);
    const { record } = this.data;
    this.title = record.title;
    this.number = record.number;
    this.values = structuredClone(record.values);
    this.notesTouched = false;
    this.printTouched = false;
    this.confirmedLock = false;
    this.refused = false;
    this.render();
    if (fresh) {
      this.titleInput.focus();
      this.titleInput.select();
    }
  }

  // For a change made behind the page's back, such as by Claude: the record is read again, in the same place on the page.
  async refresh() {
    if (!this.data) return;
    const places = [this.root, this.root.parentElement].filter(Boolean).map((node) => [node, node.scrollTop]);
    await this.open(this.id);
    for (const [node, top] of places) node.scrollTop = top;
  }

  async flush() {
    if (this.data) await this.saver.flush();
  }

  // Goes to the place a search or Check links found: the name, a field, or somewhere in the notes. `find` is the words searched
  // for, and `mention` the record an @ points at.
  reveal({ part, fieldId }, { find = null, mention = null } = {}) {
    if (!this.data) return;
    const selectIn = (input) => {
      const [match] = find ? matchesIn(input.value ?? '', find.query, find) : [];
      input.focus();
      if (match && input.setSelectionRange && /^(text|search|textarea)$/.test(input.type)) input.setSelectionRange(match.start, match.end);
    };
    if (part === 'name') selectIn(this.titleInput);
    if (part === 'field') {
      const folded = this.root.querySelector('.lore-details');
      if (folded) folded.open = true;
      const row = this.root.querySelector(`.record-field[data-field="${CSS.escape(fieldId)}"]`);
      if (!row) return;
      row.classList.add('search-hit');
      row.scrollIntoView({ block: 'center' });
      const input = row.querySelector('input:not([type="checkbox"]), textarea, select, button');
      if (input) selectIn(input);
    }
    const editor = part === 'printNotes' ? this.printEditor : part === 'notes' ? this.editor : null;
    if (!editor) return;
    if (mention && selectMention(editor, mention)) return;
    if (!find) return;
    editor.commands.focus();
    setFind(editor, find.query, find);
    stepFind(editor, 1);
    editor.view.dom.querySelector('.find-current')?.scrollIntoView({ block: 'center' });
    // The marks are only to show the place, so they go at the next click or key.
    const clear = () => {
      editor.view.dom.removeEventListener('keydown', clear);
      editor.view.dom.removeEventListener('pointerdown', clear);
      if (!editor.isDestroyed) setFind(editor, '', {});
    };
    editor.view.dom.addEventListener('keydown', clear);
    editor.view.dom.addEventListener('pointerdown', clear);
  }

  // For a lock that can't wait for flush(). True when what's on the page was saved. A change canon lock refused hasn't been.
  async saveNow() {
    if (!this.data) return true;
    return (await this.saver.saveNow()) && !this.refused;
  }

  stopSaving() {
    this.saver.stop();
  }

  destroy() {
    this.editor?.destroy();
    this.printEditor?.destroy();
    this.printEditor = null;
    this.editor = null;
    this.data = null;
    this.root.replaceChildren();
  }

  render() {
    const { type, record } = this.data;
    this.editor?.destroy();
    this.printEditor?.destroy();
    this.printEditor = null;
    // A text area, so a long name wraps. It still holds one line of text.
    this.titleInput = el('textarea', {
      class: 'record-title',
      rows: '1',
      maxlength: '500',
      'aria-label': 'Name',
      oninput: () => {
        oneLine(this.titleInput);
        this.title = this.titleInput.value;
        this.saver.touch();
      },
      onkeydown: (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          this.root.querySelector('.record-fields :is(input, select, textarea)')?.focus();
        }
      },
    });
    this.titleInput.value = record.title;
    this.stateLabel = el('span', { class: 'save-state', role: 'status', dataset: { state: 'saved' } }, STATE.saved);
    const head = el(
      'header',
      { class: 'record-head' },
      el('span', { class: 'type-chip' }, type.title),
      record.unconfirmed ? el('span', { class: 'unconfirmed', title: 'Found in your writing. Keep or remove it from the line above.' }, 'Not confirmed') : null,
      this.titleInput,
      type.numbering ? this.numberControl(type) : null,
      this.lockControl(),
      this.stateLabel,
      type.purpose === 'lore' ? el('button', { class: 'row-action page-history', title: 'Earlier versions of this page', 'aria-label': 'Earlier versions of this page', onclick: () => this.history() }, icon('history')) : null,
      el('button', { class: 'row-action print-record', title: 'Print this record', 'aria-label': `Print ${record.title}`, onclick: () => this.print() }, icon('print')),
      el('button', { class: 'row-action', title: 'Move to Trash', 'aria-label': `Move ${record.title} to Trash`, onclick: () => this.trash() }, icon('trash')),
    );
    this.fieldsBox = el('div', { class: 'record-fields' }, type.fields.map((field) => this.fieldRow(field)));
    this.notesHost = el('div', { class: 'record-notes-host' });
    this.printHost = el('div', { class: 'record-notes-host print-notes-host' });
    this.lockBanner = el('div', { class: 'lock-banner', role: 'status', hidden: true });
    this.backlinksBox = el('section', { class: 'record-backlinks', 'aria-label': 'Linked from' });
    this.clashBox = el('div', { class: 'record-clashes', role: 'status' });
    this.renderClashes();
    // fill, not replaceChildren: a part that isn't there would be written as the word "null".
    fill(
      this.root,
      head,
      this.placePath(),
      this.lockBanner,
      this.clashBox,
      this.versionStrip(),
      el(
        'div',
        { class: 'record-body' },
        this.ideaActions(),
        this.sourceActions(),
        this.fieldsPart(),
        this.filesPart(),
        this.placeParts(),
        type.versioning
          ? [
              el('section', { class: 'record-notes' }, el('h3', {}, 'Notes for print'), el('p', { class: 'quiet-note' }, 'These can be printed and exported.'), this.printHost),
              el('section', { class: 'record-notes author-notes' }, el('h3', {}, 'Author-only notes'), el('p', { class: 'quiet-note' }, 'Never printed, exported or shown to another app.'), this.notesHost),
            ]
          : el('section', { class: 'record-notes' }, el('h3', {}, type.purpose === 'lore' ? 'Page' : 'Notes'), this.notesHost),
        this.backlinksBox,
      ),
    );
    this.buildNotes();
    this.renderBacklinks();
    this.applyLock();
  }

  // On a lore page the writing is the thing, so its fields are folded away above it.
  fieldsPart() {
    const { type } = this.data;
    if (!type.fields.length) return el('p', { class: 'quiet-note' }, 'This kind of record has no fields yet. Add some with Edit type.');
    if (type.purpose !== 'lore') return this.fieldsBox;
    return el('details', { class: 'lore-details' }, el('summary', {}, 'Details'), this.fieldsBox);
  }

  // A research source's web address can be copied, to open wherever the author likes. The app never visits it.
  sourceActions() {
    this.copyAddress = null;
    const { type } = this.data;
    const field = type.purpose === 'research' ? type.fields.find((one) => one.id === type.parts.address) : null;
    if (!field) return null;
    const said = el('span', { class: 'quiet-note', role: 'status' });
    this.copyAddress = el('button', { type: 'button', class: 'copy-address', onclick: async () => {
      try {
        await navigator.clipboard.writeText(this.values[field.id]);
        said.textContent = 'Copied.';
      } catch {
        said.textContent = 'It couldn’t be copied. Select it in the box and copy it by hand.';
      }
    } }, 'Copy web address');
    this.copyAddress.disabled = !this.values[field.id];
    return el('div', { class: 'source-actions' }, this.copyAddress, said);
  }

  filesPart() {
    this.sourceFiles = this.data.type.purpose === 'research' ? new SourceFiles({ api: this.api, recordId: this.data.record.id, onError: this.onError }) : null;
    return this.sourceFiles?.root ?? null;
  }

  ideaActions() {
    if (this.data.type.purpose !== 'idea' || this.compact || !this.onBook) return null;
    return el(
      'div',
      { class: 'idea-actions' },
      el('button', { type: 'button', id: 'idea-book', onclick: () => this.makeBook() }, icon('plus'), 'Make a book from this'),
    );
  }

  async makeBook() {
    try {
      await this.flush();
      const { record } = this.data;
      let confirmLocked = false;
      if (record.locked) {
        if (!window.confirm(`“${this.title}” is under canon lock. Mark it used anyway?`)) return;
        confirmLocked = true;
      }
      const made = await this.api.bookFromIdea({ id: record.id, confirmLocked });
      const title = this.title;
      await this.open(record.id);
      this.onBook(made, title);
    } catch (error) {
      this.onError(error.message);
    }
  }

  async history() {
    const id = this.id;
    await openHistory({
      api: this.api,
      what: 'page',
      page: { chapterId: id, editor: this.editor, flush: () => this.flush() },
      onRestored: () => this.open(id),
      onError: this.onError,
    }).catch((error) => this.onError(error.message));
  }

  // Where this record is in a clash on the timeline. A warning, never a block.
  renderClashes() {
    const clashes = this.data.clashes ?? [];
    this.clashBox.hidden = !clashes.length;
    this.clashBox.replaceChildren(
      ...clashes.map((clash) =>
        el(
          'div',
          { class: `record-clash${clash.meant ? ' meant' : ''}`, dataset: { rule: clash.rule } },
          el('span', { 'aria-hidden': 'true' }, clash.meant ? '' : '⚠'),
          el('span', {}, clash.meant ? `Marked as meant: ${clash.text}` : clash.text),
          el('button', { type: 'button', class: 'clash-meant', onclick: () => this.mean(clash.key, !clash.meant) }, clash.meant ? 'Warn me again' : 'This is meant'),
        )),
    );
  }

  // After a save, only the warnings are read again, so the page stays as it is.
  async checkClashes() {
    const id = this.id;
    try {
      const { clashes } = await this.api.getRecord(id);
      if (this.id !== id) return;
      this.data.clashes = clashes;
      this.renderClashes();
    } catch {
      // The record has just gone. There's nothing to warn about.
    }
  }

  async mean(key, meant, confirmLocked = false) {
    try {
      await this.flush();
      await this.api.meanClash({ key, meant, confirmLocked: confirmLocked || this.confirmedLock });
      await this.checkClashes();
      this.onClashes?.();
    } catch (error) {
      if (/^Canon lock/.test(error.message) && !confirmLocked) {
        if (window.confirm('That event is under canon lock. Change it anyway?')) await this.mean(key, meant, true);
        return;
      }
      this.onError(error.message);
    }
  }

  // A place says where it is: the places it's inside, outermost first.
  placePath() {
    const { place, record } = this.data;
    if (!place?.path.length) return null;
    return el(
      'nav',
      { class: 'place-path', 'aria-label': 'Where this is' },
      place.path.flatMap((above) => [el('button', { type: 'button', class: 'place-step', onclick: () => this.onOpenRecord(above.id) }, above.title || 'Untitled'), el('span', { 'aria-hidden': 'true' }, '›')]),
      el('span', { class: 'place-here' }, record.title || 'Untitled'),
    );
  }

  // What's inside a place, and what happens there or further in.
  placeParts() {
    const { place } = this.data;
    if (!place) return null;
    const open = (id, ...parts) => el('li', {}, el('button', { type: 'button', class: 'backlink', onclick: () => this.onOpenRecord(id) }, ...parts));
    const heading = this.data.type.purpose === 'lore' ? 'Pages inside this one' : 'Inside this place';
    return [
      place.children.length
        ? el('section', { class: 'place-inside', 'aria-label': heading }, el('h3', {}, heading), el('ul', { class: 'backlink-list' }, place.children.map((child) => open(child.id, el('span', { class: 'backlink-title' }, child.title || 'Untitled')))))
        : null,
      place.events.length
        ? el(
            'section',
            { class: 'place-events', 'aria-label': 'Events here' },
            el('h3', {}, 'Events here'),
            el('ul', { class: 'backlink-list' }, place.events.map((event) =>
              open(event.id, el('span', { class: 'backlink-title' }, event.title || 'Untitled'), el('span', { class: 'backlink-note' }, [event.when || 'No date', event.whereId === this.data.record.id ? '' : event.where].filter(Boolean).join(' · '))))),
          )
        : null,
    ];
  }

  // Versions: the frozen ones, and the one being edited, which is the next.
  versionStrip() {
    const { type, versions, revision } = this.data;
    if (!type.versioning || this.compact) return null;
    return el(
      'div',
      { class: 'version-strip', role: 'group', 'aria-label': 'Versions' },
      versions.map((version) =>
        el('button', { class: 'version-chip frozen', dataset: { version: version.id }, onclick: () => this.onOpenVersion?.(version.id) }, `Revision ${version.number}`, el('small', {}, ` · ${version.bookTitle} · frozen`))),
      el('span', { class: 'version-chip current' }, `Revision ${revision}`, el('small', {}, ' · draft, being edited')),
      this.data.corrections.length ? el('span', { class: 'quiet-note correction-count' }, `${this.data.corrections.length} ${this.data.corrections.length === 1 ? 'correction' : 'corrections'} waiting for this revision`) : null,
      el('button', { id: 'freeze-record', class: 'freeze-button', onclick: () => this.freeze() }, icon('lock'), 'Freeze…'),
    );
  }

  async freeze() {
    try {
      await this.flush();
      const { record, revision } = this.data;
      await openFreeze({
        api: this.api,
        record: { ...record, title: this.title },
        revision,
        covered: this.data.versions.map((version) => version.bookId),
        onError: this.onError,
        onDone: async () => {
          await this.open(record.id);
        },
      });
    } catch (error) {
      this.onError(error.message);
    }
  }

  print() {
    return this.flush().then(() => openPrintRecords({ api: this.api, type: this.data.type, ids: [this.data.record.id], onError: this.onError })).catch((error) => this.onError(error.message));
  }

  // Canon lock: a locked record can be read, and changes only after the author has said yes.
  lockControl() {
    const box = el('input', { type: 'checkbox', id: 'canon-lock' });
    box.checked = this.data.record.locked;
    box.addEventListener('change', async () => {
      const wanted = box.checked;
      try {
        if (!wanted && !this.confirmedLock && !window.confirm(`“${this.title}” is under canon lock. Take the lock off?`)) {
          box.checked = true;
          return;
        }
        await this.flush();
        const saved = await this.api.saveRecord({ id: this.data.record.id, locked: wanted, ...(this.data.record.locked ? { confirmLocked: true } : {}) });
        this.data.record.locked = saved.locked;
        this.confirmedLock = false;
        this.applyLock();
        // Taking the lock off is a yes too.
        if (this.refused && !saved.locked) this.saver.touch();
      } catch (error) {
        box.checked = !wanted;
        this.onError(error.message);
      }
    });
    return el('label', { class: 'check canon-lock', title: 'A locked record asks before it changes' }, box, 'Canon lock');
  }

  // While it's locked the page can't be typed in. “Edit anyway” asks once, and then it can until the page is closed.
  applyLock() {
    const locked = this.data.record.locked && !this.confirmedLock;
    this.root.classList.toggle('canon-locked', locked);
    for (const node of this.root.querySelectorAll('.record-title, .record-number, .next-number, .range-pick, .record-fields :is(input, select, textarea, button)')) node.disabled = locked;
    // A day needs its month first, locked or not.
    for (const node of this.root.querySelectorAll('.date-day')) node.disabled = locked || !node.parentElement.querySelector('.date-month')?.value;
    // The second argument stops the editor reporting this as a change. Nothing has been typed, and a report saves the record: on
    // opening it, and under canon lock over and over, because each refused save came back here.
    this.editor?.setEditable(!locked && !this.notesUnread, false);
    this.printEditor?.setEditable(!locked && !this.printUnread, false);
    for (const bar of this.notesBars ?? []) bar.update();
    this.sourceFiles?.setLocked(locked);
    this.lockBanner.hidden = !this.data.record.locked;
    if (!this.data.record.locked) return;
    fill(
      this.lockBanner,
      icon('lock'),
      el('span', {}, locked ? `“${this.title}” is under canon lock. It’s settled, so it asks before it changes.` : 'You’ve chosen to change a locked record. It stays locked.'),
      locked ? el('button', { id: 'edit-anyway', onclick: () => {
        if (!window.confirm(`“${this.title}” is under canon lock. Change it anyway?`)) return;
        this.confirmedLock = true;
        this.applyLock();
        // What was refused is still on the page, so now it's saved.
        if (this.refused) this.saver.touch();
      } }, 'Edit anyway') : null,
    );
  }

  numberControl(type) {
    const { numbering } = type;
    this.numberInput = el('input', {
      class: 'record-number',
      type: 'text',
      'aria-label': 'Number',
      placeholder: `${numbering.prefix}${'0'.repeat(Math.max(numbering.digits - 1, 0))}1`,
      value: this.data.record.label,
      onchange: () => this.typedNumber(),
    });
    const range = numbering.ranges.length
      ? el('select', { class: 'range-pick', 'aria-label': 'Number range' }, el('option', { value: '' }, 'Any range'), numbering.ranges.map((item) => el('option', { value: item.id }, `${item.name} (${item.from}–${item.to})`)))
      : null;
    this.rangePick = range;
    return el(
      'div',
      { class: 'record-number-box' },
      this.numberInput,
      range,
      el('button', { type: 'button', class: 'next-number', title: 'Give this the next free number', onclick: () => this.nextNumber() }, 'Next free'),
    );
  }

  typedNumber() {
    const typed = this.numberInput.value.trim();
    const number = readNumber(this.data.type.numbering, typed);
    if (typed && number === null) {
      this.onError(`“${typed}” isn’t a number here. Numbers look like ${this.data.type.numbering.prefix}001.`);
      this.numberInput.value = this.data.record.label;
      return;
    }
    this.number = number;
    this.saver.touch();
  }

  async nextNumber() {
    try {
      const { number, label } = await this.api.nextRecordNumber({ typeId: this.data.type.id, rangeId: this.rangePick?.value || null });
      if (number === null) {
        this.onError('That range is full.');
        return;
      }
      this.number = number;
      this.numberInput.value = label;
      this.saver.touch();
    } catch (error) {
      this.onError(error.message);
    }
  }

  changed() {
    if (this.copyAddress) this.copyAddress.disabled = !this.values[this.data.type.parts.address];
    this.saver.touch();
  }

  fieldRow(field) {
    const id = `field-${field.id}`;
    const control = this.control(field, id);
    const plain = ['yesno', 'link', 'series', 'storydate'].includes(field.kind) || (field.kind === 'choice' && field.many);
    const first = plain ? el('span', { class: 'field-label' }, field.name) : el('label', { for: id }, field.name);
    // In a kind that keeps versions, a field that isn't for print says so, since it will never be printed or exported.
    if (this.data.type.versioning && (field.audience ?? 'author') === 'author') first.append(el('small', { class: 'author-tag' }, ' author only'));
    return el('div', { class: `record-field kind-${field.kind}`, dataset: { field: field.id } }, first, control);
  }

  control(field, id) {
    const value = this.values[field.id];
    const set = (next) => {
      if (next === undefined || next === '' || (Array.isArray(next) && !next.length)) delete this.values[field.id];
      else this.values[field.id] = next;
      this.changed();
    };
    switch (field.kind) {
      case 'longtext': {
        const area = el('textarea', { id, rows: '3', class: 'grow' });
        area.value = value ?? '';
        const fit = () => {
          if (!area.scrollHeight) return;
          area.style.height = 'auto';
          area.style.height = `${Math.min(area.scrollHeight + 2, 480)}px`;
        };
        area.addEventListener('input', () => {
          set(area.value);
          fit();
        });
        queueMicrotask(fit);
        return area;
      }
      case 'number': {
        const input = el('input', { id, type: 'number', step: 'any' });
        input.value = value ?? '';
        input.addEventListener('input', () => set(input.value === '' ? undefined : Number(input.value)));
        return input;
      }
      // A whole date, a month or a year by itself (3.15.3), so it's typed. A date that isn't one yet isn't saved, and says why.
      case 'date': {
        const hint = el('small', { id: `${id}-hint`, class: 'date-hint', role: 'alert', hidden: true }, 'Write a date as 2019-03-05, a month as 2019-03, or just a year as 2019.');
        const input = el('input', { id, type: 'text', class: 'loose-date', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Year, or 2019-03-05', 'aria-describedby': `${id}-hint` });
        input.value = value ?? '';
        input.addEventListener('input', () => {
          const text = input.value.trim();
          const fine = text === '' || isLooseDate(text);
          input.setAttribute('aria-invalid', String(!fine));
          hint.hidden = fine;
          if (fine) set(text === '' ? undefined : text);
        });
        return el('div', { class: 'date-loose' }, input, hint);
      }
      case 'storydate':
        return dateField({ calendar: this.data.calendar, value, id, label: field.name, onChange: set, onSetUp: () => this.setUpCalendar() });
      case 'series':
        return this.seriesControl(field, set);
      case 'yesno': {
        const box = el('input', { id, type: 'checkbox' });
        box.checked = value === true;
        box.addEventListener('change', () => set(box.checked ? true : undefined));
        return el('label', { class: 'check', for: id }, box, 'Yes');
      }
      case 'choice':
        return field.many ? this.manyChoices(field, set) : this.oneChoice(field, id, set);
      case 'link':
        return this.linkControl(field, set);
      default: {
        const input = el('input', { id, type: 'text', maxlength: '2000' });
        input.value = value ?? '';
        input.addEventListener('input', () => set(input.value));
        return input;
      }
    }
  }

  oneChoice(field, id, set) {
    const current = this.values[field.id];
    const known = field.options.includes(current) || current === undefined ? field.options : [...field.options, current];
    const select = el('select', { id }, el('option', { value: '' }, '—'), known.map((option) => el('option', { value: option }, option)));
    select.value = current ?? '';
    select.addEventListener('change', () => set(select.value || undefined));
    return select;
  }

  manyChoices(field, set) {
    const current = this.values[field.id] ?? [];
    const options = [...field.options, ...current.filter((item) => !field.options.includes(item))];
    if (!options.length && !field.open) return el('span', { class: 'quiet-note' }, 'No choices yet. Add some with Edit type.');
    const boxes = options.map((option) => {
      const box = el('input', { type: 'checkbox' });
      box.checked = current.includes(option);
      box.addEventListener('change', () => set(boxes.filter((item) => item.box.checked).map((item) => item.option)));
      return { option, box };
    });
    const list = el('div', { class: 'choice-list' }, boxes.map(({ option, box }) => el('label', { class: 'check' }, box, option)));
    if (!field.open) return list;
    // A new one is typed here, ticked at once, and offered on every record from then on.
    const input = el('input', { type: 'text', class: 'new-choice', maxlength: '200', placeholder: 'New, then Enter', 'aria-label': `New in ${field.name}` });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const typed = input.value.trim();
      input.value = '';
      if (!typed) return;
      const there = boxes.find((item) => item.option.toLowerCase() === typed.toLowerCase());
      if (there) there.box.checked = true;
      else {
        const box = el('input', { type: 'checkbox' });
        box.checked = true;
        box.addEventListener('change', () => set(boxes.filter((item) => item.box.checked).map((item) => item.option)));
        boxes.push({ option: typed, box });
        list.append(el('label', { class: 'check' }, box, typed));
      }
      set(boxes.filter((item) => item.box.checked).map((item) => item.option));
    });
    list.append(input);
    return list;
  }

  async setUpCalendar() {
    try {
      await this.flush();
      await openCalendarDialog({ api: this.api, onError: this.onError, onSaved: () => this.refresh() });
    } catch (error) {
      this.onError(error.message);
    }
  }

  // The project's series and books, with a book in a series set in from it.
  seriesControl(field, set) {
    const current = this.values[field.id] ?? [];
    if (!this.data.series.length) return el('span', { class: 'quiet-note' }, 'No series or books yet.');
    const boxes = this.data.series.map((item) => {
      const box = el('input', { type: 'checkbox', dataset: { id: item.id } });
      box.checked = current.includes(item.id);
      return { item, box };
    });
    // Anything kept that isn't in the list, such as a book in the Trash, stays as it is.
    const unlisted = () => current.filter((id) => !this.data.series.some((item) => item.id === id));
    for (const { box } of boxes) box.addEventListener('change', () => set([...boxes.filter((one) => one.box.checked).map((one) => one.item.id), ...unlisted()]));
    return el(
      'div',
      { class: 'series-list', role: 'group', 'aria-label': field.name },
      boxes.map(({ item, box }) => el('label', { class: `check${item.seriesId ? ' in-series' : ''}${item.kind === 'series' ? ' series-name' : ''}` }, box, item.title || 'Untitled')),
    );
  }

  linkControl(field, set) {
    const wrap = el('div', { class: 'link-list' });
    const draw = () => {
      const ids = this.values[field.id] ?? [];
      const chips = ids.map((id) => {
        const target = this.data.targets[id];
        return el(
          'span',
          { class: `chip${target?.trashed ? ' trashed' : ''}`, dataset: { id } },
          el('button', { type: 'button', class: 'chip-open', title: 'Open', onclick: () => this.follow(id) }, target?.title ?? 'Unknown', target?.trashed ? el('small', {}, ' (in the Trash)') : null),
          el('button', {
            type: 'button',
            class: 'chip-remove',
            title: 'Remove this link',
            'aria-label': `Remove link to ${target?.title ?? 'record'}`,
            onclick: () => {
              set(ids.filter((other) => other !== id));
              draw();
            },
          }, icon('close')),
        );
      });
      const toType = field.to ? this.data.knownTypes?.find((type) => type.id === field.to) : null;
      const add = el('button', { type: 'button', class: 'chip-add', onclick: () => this.pick(field, add, set, draw) }, icon('plus'), ids.length && !field.many ? 'Change' : 'Link');
      add.dataset.to = toType?.title ?? '';
      wrap.replaceChildren(...chips, add);
    };
    draw();
    return wrap;
  }

  async pick(field, anchor, set, draw) {
    const types = this.data.knownTypes ?? (this.data.knownTypes = (await this.api.recordsOverview()).types);
    const target = field.to ? types.find((type) => type.id === field.to) : null;
    openRecordPicker({
      api: this.api,
      anchor,
      typeId: target?.id ?? null,
      typeTitle: target?.title ?? '',
      exclude: [this.data.record.id, ...(this.values[field.id] ?? [])],
      onError: this.onError,
      onPick: async (entry) => {
        this.data.targets[entry.id] = { title: entry.title, typeId: entry.typeId, typeTitle: entry.typeTitle, trashed: false };
        const current = this.values[field.id] ?? [];
        set(field.many ? [...current, entry.id] : [entry.id]);
        draw();
      },
    });
  }

  follow(id) {
    this.onOpenRecord(id);
  }

  buildNotes() {
    const versioning = this.data.type.versioning;
    const content = notesContent({ onOpenRecord: (id) => this.onOpenRecord(id) });
    const notes = notesToShow(content, this.data.notes);
    this.notesUnread = notes.unread;
    this.printUnread = false;
    if (notes.unread) this.notesHost.append(el('p', { class: 'unread-note', role: 'alert' }, UNREAD_NOTES));
    this.editor = new Editor({
      element: this.notesHost,
      injectCSS: false,
      extensions: [...content, mentionSuggestions({ api: this.api, onError: this.onError, selfId: () => this.id }), FindHighlight, ProjectWords],
      content: notes.document,
      editable: !notes.unread,
      editorProps: { transformPastedHTML: cleanPastedHTML, attributes: { class: 'record-notes-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': versioning ? 'Author-only notes' : 'Notes', spellcheck: 'true' } },
      onUpdate: () => {
        if (this.notesUnread) return;
        this.notesTouched = true;
        this.saver.touch();
      },
    });
    this.notesBars = [notesBar(this.editor, versioning ? 'Author-only notes' : 'Notes')];
    this.notesHost.before(this.notesBars[0].root);
    if (!versioning) return;
    const printContent = printNotesContent();
    const print = notesToShow(printContent, this.data.printNotes);
    this.printUnread = print.unread;
    if (print.unread) this.printHost.append(el('p', { class: 'unread-note', role: 'alert' }, UNREAD_NOTES));
    this.printEditor = new Editor({
      element: this.printHost,
      injectCSS: false,
      extensions: [...printContent, FindHighlight, ProjectWords],
      content: print.document,
      editable: !print.unread,
      editorProps: { transformPastedHTML: cleanPastedHTML, attributes: { class: 'record-notes-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Notes for print', spellcheck: 'true' } },
      onUpdate: () => {
        if (this.printUnread) return;
        this.printTouched = true;
        this.saver.touch();
      },
    });
    this.notesBars.push(notesBar(this.printEditor, 'Notes for print'));
    this.printHost.before(this.notesBars[1].root);
  }

  renderBacklinks() {
    const { backlinks } = this.data;
    if (!backlinks.length) {
      this.backlinksBox.replaceChildren(el('h3', {}, 'Linked from'), el('p', { class: 'quiet-note' }, 'Nothing links here yet. A link from another record, or an @ in a chapter, shows up here.'));
      return;
    }
    const records = backlinks.filter((item) => item.kind === 'record');
    const chapters = backlinks.filter((item) => item.kind === 'chapter');
    const row = (item) =>
      el(
        'li',
        {},
        el(
          'button',
          { class: 'backlink', onclick: () => (item.kind === 'record' ? this.onOpenRecord(item.id) : this.onOpenChapter?.(item.id)) },
          el('span', { class: 'backlink-title' }, item.title || 'Untitled'),
          el('span', { class: 'backlink-note' }, item.kind === 'record' ? [item.context, item.via].filter(Boolean).join(' · ') : item.context),
        ),
      );
    fill(
      this.backlinksBox,
      el('h3', {}, 'Linked from'),
      records.length ? el('ul', { class: 'backlink-list', 'aria-label': 'Records that link here' }, records.map(row)) : null,
      chapters.length ? el('h4', {}, 'Mentioned in chapters') : null,
      chapters.length ? el('ul', { class: 'backlink-list', 'aria-label': 'Chapters that mention this' }, chapters.map(row)) : null,
    );
  }

  async trash() {
    try {
      await this.flush();
      const { record } = this.data;
      await this.api.trashItem(record.id);
      this.onTrashed?.(record);
    } catch (error) {
      this.onError(error.message);
    }
  }
}
