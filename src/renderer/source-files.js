// The pictures and PDFs of a research source, on its page. A PDF is shown as its words, with Save a copy to see its pages.
import { el, fill, formatCount } from './dom.js';
import { icon } from './icons.js';
import { sizeOf } from './files-dialog.js';
import { saveCopy, showPdfWords } from './search-dialog.js';

const isPdf = (file) => /\.pdf$/i.test(file.name);

// A picture, a sound or a document's words, in a window of its own.
async function look(api, file) {
  const body = el('div', { class: 'source-look-body' }, el('p', { class: 'quiet-note' }, 'Opening…'));
  const dialog = el(
    'dialog',
    { id: 'source-look', class: 'dialog wide', 'aria-label': file.name },
    el('h2', {}, file.name),
    body,
    el('div', { class: 'dialog-actions' }, el('button', { id: 'source-look-close', type: 'button', onclick: () => dialog.close() }, 'Close')),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  const seen = await api.previewFile(file.id);
  fill(body, {
    picture: () => el('img', { class: 'file-picture', src: seen.url, alt: file.name }),
    sound: () => el('audio', { class: 'file-sound', controls: true, src: seen.url, 'aria-label': `Play ${file.name}` }),
    text: () => el('pre', { class: 'file-text', tabindex: '0' }, seen.text || 'There are no words in it.'),
    none: () => el('p', { class: 'quiet-note' }, seen.why),
  }[seen.kind]());
}

export class SourceFiles {
  constructor({ api, recordId, onError }) {
    this.api = api;
    this.recordId = recordId;
    this.onError = onError;
    this.locked = false;
    this.files = [];
    this.list = el('ul', { class: 'source-file-list' });
    this.status = el('p', { class: 'quiet-note source-file-status', role: 'status' });
    this.add = el('button', { type: 'button', class: 'source-add', onclick: () => this.attempt(async () => {
      if (await this.api.addAttachments(this.recordId)) await this.load();
    }) }, icon('plus'), 'Add pictures or PDFs…');
    this.root = el(
      'section',
      { class: 'source-files', 'aria-label': 'Pictures and files' },
      el('h3', {}, 'Pictures and files'),
      el('p', { class: 'quiet-note' }, 'Kept encrypted with the project. A PDF shows its words here. Save a copy to see its pages.'),
      this.list,
      this.add,
      this.status,
    );
    this.load().catch((error) => this.onError(error.message));
  }

  async attempt(work) {
    try {
      this.status.textContent = '';
      await work();
    } catch (error) {
      this.onError(error.message);
    }
  }

  // Under canon lock nothing is added or taken away. Looking and saving a copy still work.
  setLocked(locked) {
    this.locked = locked;
    this.add.disabled = locked;
    for (const button of this.list.querySelectorAll('.source-remove')) button.disabled = locked;
  }

  async load() {
    this.files = await this.api.sourceFiles(this.recordId);
    fill(this.list, this.files.map((file) => this.row(file)));
    this.setLocked(this.locked);
  }

  row(file) {
    const picture = file.look === 'picture';
    const thumb = el(picture ? 'img' : 'span', { class: 'attachment-thumb', ...(picture ? { alt: '' } : { 'aria-hidden': 'true' }) }, picture ? null : icon('page'));
    if (picture) this.api.previewFile(file.id).then((seen) => { if (seen.kind === 'picture') thumb.src = seen.url; }).catch(() => {});
    const open = isPdf(file)
      ? el('button', { type: 'button', class: 'source-words', 'aria-label': `Read the words of ${file.name}`, onclick: () => showPdfWords({ api: this.api, id: file.id, title: file.name, back: 'Close' }) }, 'Read words')
      : file.look
        ? el('button', { type: 'button', class: 'source-look', 'aria-label': `Look at ${file.name}`, onclick: () => this.attempt(() => look(this.api, file)) }, file.look === 'sound' ? 'Play' : 'Look')
        : null;
    return el(
      'li',
      { class: 'attachment-row', dataset: { id: file.id } },
      thumb,
      el('div', { class: 'attachment-name' }, el('span', { title: file.name }, file.name), el('small', {}, sizeOf(file.size))),
      open,
      el('button', { type: 'button', class: 'source-save', 'aria-label': `Save a copy of ${file.name}`, onclick: () => this.attempt(() => saveCopy(this.api, file.id)) }, 'Save a copy'),
      el('button', { type: 'button', class: 'row-action source-remove', title: 'Move to Trash', 'aria-label': `Move ${file.name} to Trash`, onclick: () => this.attempt(async () => {
        await this.api.trashFiles([file.id]);
        await this.load();
        this.status.textContent = `“${file.name}” is in the Trash, where it waits ${formatCount(30)} days.`;
      }) }, icon('trash')),
    );
  }
}
