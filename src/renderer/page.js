import { Editor, getSchema } from '@tiptap/core';
import { cleanPastedHTML } from './clean-paste.js';
import { canRead } from '../shared/readable.js';
import { Saver, pausesFor } from '../shared/saver.js';
import { countWords, documentFromText, plainText, toDocument } from '../shared/text.js';
import { ColourTools } from './colour-tools.js';
import { CommentsPanel } from './comments.js';
import { el, fill, formatCount, oneLine, words } from './dom.js';
import { FindBar } from './find-bar.js';
import { FindHighlight } from './find-plugin.js';
import { TOOLS, toolButton } from './format-tools.js';
import { tableTools } from './table-tools.js';
import { PicturePage } from './picture-page.js';
import { pictureTool } from './picture-tool.js';
import { icon } from './icons.js';
import { mentionSuggestions } from './mentions.js';
import { chapterContent } from './page-schema.js';
import { ProjectWords } from './spell-words.js';
import { ReadingMark } from './reading-mark.js';
import { StyleMenu } from './style-menu.js';

const COUNT_DELAY_MS = 250;

export const UNREAD_NOTE = 'This chapter has something in it that this version of the app can’t show, so it can’t be edited here. Nothing in it has been changed. Below are its words, without their formatting. A newer version of RT Story Tracker may open it.';

const STATUS = {
  unsaved: 'Editing',
  saving: 'Saving…',
  saved: 'Saved',
  failed: 'Couldn’t save. Trying again…',
};

export class Page {
  constructor(root, { api, onWords, onTitle, onError, onSaved, onClose, onNewChapter, onLookUp, onRead, onEditor, onLayout, onTranscribe, find }) {
    this.api = api;
    this.onWords = onWords;
    this.onTitle = onTitle;
    this.onError = onError;
    this.onSaved = onSaved;
    this.onLookUp = onLookUp;
    // Told when this page shows another chapter, or none.
    this.onEditor = onEditor;
    this.editor = null;
    this.chapterId = null;
    // True while the chapter on screen holds something this version can't. Then only its words are shown, and nothing is saved.
    this.unread = false;
    this.countTimer = null;
    this.buttons = [];
    this.colourTools = new ColourTools({ editor: () => this.editor });
    this.styleMenu = new StyleMenu({ editor: () => this.editor });

    this.saver = new Saver({
      ...pausesFor(navigator.platform),
      read: () => ({ id: this.chapterId, title: this.titleInput.value, body: JSON.stringify(this.editor.getJSON()) }),
      write: async (input) => {
        // What's on the page isn't all of the chapter, so it must never be written over it.
        if (!this.unread) this.onSaved(await this.api.saveChapter(input));
      },
      onState: (state, error) => this.showState(state, error),
    });

    this.toolbar = el(
      'div',
      { class: 'format-bar', role: 'toolbar', 'aria-label': 'Formatting' },
      this.buildTools({ styles: this.styleMenu.root, colours: this.colourTools.root }),
      onRead
        ? el(
          'div',
          { class: 'tool-group', dataset: { group: 'read' } },
          el('button', {
            class: 'tool read-aloud-button',
            type: 'button',
            title: 'Read aloud',
            'aria-label': 'Read aloud',
            onmousedown: (event) => event.preventDefault(),
            onclick: () => onRead(this),
          }, icon('speaker')),
        )
        : null,
      el(
        'div',
        { class: 'tool-group', dataset: { group: 'comment' } },
        el('button', {
          class: 'tool add-comment',
          type: 'button',
          title: 'Comment on the selected words',
          'aria-label': 'Comment',
          onmousedown: (event) => event.preventDefault(),
          onclick: () => this.comments.start(),
        }, icon('comment'), 'Comment'),
      ),
      onClose ? el('button', { class: 'tool close-pane', type: 'button', title: 'Close this side', 'aria-label': 'Close this side', onclick: onClose }, icon('close')) : null,
    );
    // A text area rather than a one-line input, so a long title wraps onto more lines. It still holds one line of text.
    this.titleInput = el('textarea', {
      id: 'chapter-title',
      class: 'chapter-title',
      rows: '1',
      'aria-label': 'Chapter title',
      maxlength: '500',
      oninput: () => {
        oneLine(this.titleInput);
        this.saver.touch();
        this.onTitle(this.chapterId, this.titleInput.value);
      },
      onkeydown: (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.focus();
      },
    });
    this.host = el('div', { class: 'editor-host' });
    this.unreadNote = el('p', { class: 'unread-note', role: 'alert', hidden: true }, UNREAD_NOTE);
    this.sheet = el('div', { class: 'sheet' }, this.unreadNote, this.titleInput, this.host);
    this.onTranscribe = onTranscribe;
    this.picturePage = new PicturePage({ api, sheet: this.sheet, host: this.host, onError, onLayout });
    this.scroller = el('div', { class: 'page-scroll' }, this.sheet);
    // The chapter's own recordings, to play while reading or checking it. Read aloud stays a separate thing.
    this.recordings = el('div', { class: 'recordings', role: 'group', 'aria-label': 'Recordings of this chapter', hidden: true });
    this.body = el('div', { class: 'page-body' }, this.scroller);
    this.counts = el('span', { class: 'word-count' });
    this.saveState = el('span', { class: 'save-state', role: 'status' });
    this.footer = el('footer', { class: 'page-footer' }, this.counts, this.saveState);
    this.empty = el(
      'div',
      { class: 'page-empty' },
      el('div', { class: 'empty-card' }, icon('book'), el('h2', {}, 'Nothing open yet'), el('p', {}, 'Pick a chapter from the list, or start a new one.'),
        onNewChapter ? el('button', { class: 'primary', onclick: onNewChapter }, icon('plus'), 'New chapter') : null),
    );
    root.append(this.toolbar);
    this.findBar = new FindBar(root, { ...find, api, page: this });
    root.append(this.recordings, this.body, this.footer, this.empty);
    this.comments = new CommentsPanel(this.body, { api, page: this, onError });
    this.showEditor(false);
  }

  selectedText() {
    if (!this.editor) return '';
    const { from, to } = this.editor.state.selection;
    return this.editor.state.doc.textBetween(from, to, '\n');
  }

  // In Word's order: styles go before the letters, and the colours right after them.
  buildTools({ styles, colours }) {
    const groups = TOOLS.map((group, at) =>
      el(
        'div',
        { class: 'tool-group', dataset: { group: ['history', 'letters', 'lists', 'align'][at] ?? 'align' } },
        group.map((tool) => {
          const button = toolButton(tool, () => this.editor);
          this.buttons.push({ button, tool });
          return button;
        }),
      ),
    );
    const [history, marks, lists, ...rest] = groups;
    this.tableTools = tableTools(() => this.editor);
    const picture = pictureTool({ editor: () => this.editor, chapterId: () => this.chapterId, failed: (error) => this.onError(error.message) });
    this.tableTools.root.append(...picture.root.childNodes);
    styles.dataset.group = 'styles';
    colours.dataset.group = 'colours';
    this.tableTools.root.dataset.group = 'insert';
    return [history, styles, marks, colours, lists, this.tableTools.root, ...rest];
  }

  showEditor(visible) {
    this.toolbar.hidden = !visible;
    this.body.hidden = !visible;
    this.footer.hidden = !visible;
    this.empty.hidden = visible;
  }

  showState(state, error) {
    this.saveState.textContent = STATUS[state];
    this.saveState.dataset.state = state;
    if (state === 'failed') this.onError(error.message);
  }

  updateTools() {
    for (const { button, tool } of this.buttons) {
      button.setAttribute('aria-pressed', String(tool.active(this.editor)));
    }
    this.colourTools.update();
    this.styleMenu.update();
    this.tableTools.update();
  }

  scheduleCount() {
    clearTimeout(this.countTimer);
    this.countTimer = setTimeout(() => this.count(), COUNT_DELAY_MS);
  }

  count() {
    if (!this.editor) return;
    this.onWords(this.chapterId, countWords(plainText(this.editor.getJSON())));
  }

  showCounts(chapterWords, bookWords) {
    const chapter = this.goal
      ? `${formatCount(chapterWords)} of ${words(this.goal)} in this chapter`
      : `${words(chapterWords)} in this chapter`;
    this.counts.textContent = `${chapter} · ${words(bookWords)} in this book`;
  }

  // A new editor for each chapter keeps Undo inside that chapter, so it can never bring back another chapter's text.
  buildEditor(chapter) {
    this.editor?.destroy();
    const content = chapterContent({ onOpenRecord: (id) => this.onLookUp?.(id) });
    const saved = toDocument(chapter.body);
    this.unread = !canRead(getSchema(content), saved);
    this.unreadNote.hidden = !this.unread;
    this.titleInput.readOnly = this.unread;
    this.toolbar.classList.toggle('unread', this.unread);
    this.editor = new Editor({
      element: this.host,
      injectCSS: false,
      extensions: [...content, mentionSuggestions({ api: this.api, onError: this.onError }), FindHighlight, ReadingMark, ProjectWords],
      content: this.unread ? documentFromText(plainText(saved)) : saved,
      editable: !this.unread,
      editorProps: {
        transformPastedHTML: cleanPastedHTML,
        attributes: { class: 'page-text', role: 'textbox', 'aria-multiline': 'true', 'aria-readonly': String(this.unread), 'aria-label': 'Chapter text', spellcheck: 'true' },
      },
      onUpdate: () => {
        if (this.unread) return;
        this.saver.touch();
        this.scheduleCount();
      },
      onTransaction: () => this.updateTools(),
    });
    this.updateTools();
  }

  // Saves the chapter on screen before anything else happens. If that fails, it stays on screen.
  async flush() {
    clearTimeout(this.countTimer);
    this.count();
    await this.saver.flush();
    await this.picturePage.flush();
  }

  // For a lock that can't wait for flush(). True when what's on the page was saved.
  saveNow() {
    this.picturePage.flush();
    return this.saver.saveNow();
  }

  stopSaving() {
    clearTimeout(this.countTimer);
    this.saver.stop();
  }

  async open(chapterId) {
    await this.flush();
    const chapter = await this.api.loadChapter(chapterId);
    this.show(chapter);
    return chapter;
  }

  show(chapter) {
    this.chapterId = chapter.id;
    this.goal = chapter.goal;
    this.titleInput.value = chapter.title;
    this.buildEditor(chapter);
    this.picturePage.show(chapter);
    this.onEditor?.(this);
    this.showEditor(true);
    this.saveState.textContent = this.unread ? 'Not edited' : STATUS.saved;
    this.saveState.dataset.state = 'saved';
    this.scroller.scrollTop = 0;
    this.comments.load(chapter.id).catch((error) => this.onError(error.message));
    this.findBar.refresh();
    this.showRecordings().catch((error) => this.onError(error.message));
  }

  async showRecordings() {
    const id = this.chapterId;
    const found = id ? await this.api.recordingsFor(id) : [];
    if (id !== this.chapterId) return;
    // A recording that's playing carries on when the same chapter is read again.
    const key = `${id} ${found.map((file) => file.id).join()}`;
    if (key === this.recordingsKey) return;
    this.recordingsKey = key;
    this.recordings.hidden = found.length === 0;
    fill(this.recordings, found.map((file) => {
      const row = el('div', { class: 'recording' }, icon('attach'), el('span', { class: 'recording-name', title: file.name }, file.name));
      const play = el('button', {
        type: 'button',
        class: 'recording-play',
        'aria-label': `Play the recording ${file.name}`,
        onclick: async () => {
          play.disabled = true;
          try {
            const seen = await this.api.previewFile(file.id);
            if (seen.kind !== 'sound') throw new Error(seen.why);
            const player = el('audio', { controls: true, autoplay: true, src: seen.url, 'aria-label': `Recording ${file.name}` });
            play.replaceWith(player);
            player.focus();
          } catch (error) {
            play.disabled = false;
            this.onError(error.message);
          }
        },
      }, 'Play recording');
      row.append(play);
      if (this.onTranscribe) {
        row.append(el('button', { type: 'button', class: 'recording-text', 'aria-label': `Turn the recording ${file.name} into text`, onclick: () => this.onTranscribe(file) }, 'Turn into text…'));
      }
      return row;
    }));
  }

  // For after a replace across the project: what's on disk is newer than what's on screen.
  async reload() {
    if (!this.chapterId) return;
    this.show(await this.api.loadChapter(this.chapterId));
  }

  // For a change made behind the page's back, such as by Claude: the chapter is read again, and the place, the selection and the
  // keyboard stay as near as they can to where they were.
  async refresh() {
    if (!this.editor) return;
    const chapter = await this.api.loadChapter(this.chapterId);
    const { scrollTop } = this.scroller;
    const before = this.editor.state;
    const { from, to } = before.selection;
    const upTo = before.doc.textBetween(0, from, '\n');
    const hadFocus = this.editor.isFocused;
    this.show(chapter);
    const after = this.editor.state.doc;
    const last = after.content.size;
    // If the words before the cursor changed, the cursor keeps its distance from the end instead.
    const shift = from <= last && after.textBetween(0, from, '\n') === upTo ? 0 : last - before.doc.content.size;
    const within = (at) => Math.min(Math.max(at + shift, 0), last);
    this.editor.commands.setTextSelection({ from: within(from), to: within(to) });
    this.scroller.scrollTop = scrollTop;
    if (hadFocus) this.editor.view.focus();
  }

  async clear() {
    await this.flush();
    this.editor?.destroy();
    this.editor = null;
    this.onEditor?.(this);
    this.chapterId = null;
    this.showEditor(false);
    await this.showRecordings();
  }

  setTitle(title) {
    this.titleInput.value = title;
  }

  focus() {
    this.editor?.commands.focus();
  }
}
