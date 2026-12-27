// AI writing help on the words selected on a page. The window says which AI they go to, shows what comes back beside what
// was there, and nothing changes unless the writer accepts it. An accepted change is one step for Undo, keeps the
// formatting of the words it leaves alone, and the chapter as it was is kept in its versions.
import { diffWordsWithSpace } from 'diff';
import textChange from '../main/claude/text.js';
import { el, fill } from './dom.js';

const { applyChange, documentText } = textChange;
export const AI_TASKS = { proofread: 'Proofread', rewrite: 'Rewrite', shorten: 'Shorten', translate: 'Translate', summarize: 'Summarise' };
const plain = (error) => error.message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
const count = (text) => (text.match(/[\p{L}\p{N}’'-]+/gu) ?? []).length;

// The selected words, and the whole paragraphs around them, which are what gets written back.
export function selectedWords(editor) {
  const { doc, selection } = editor.state;
  const { from, to, $from, $to } = selection;
  if (selection.empty) return null;
  // Select All starts and ends between the paragraphs, not inside one.
  const start = $from.depth ? $from.before(1) : from;
  const end = $to.depth ? $to.after(1) : to;
  const textOf = (a, b) => (a < b ? documentText(doc.cut(a, b).toJSON()) : '');
  const whole = textOf(start, end);
  const before = textOf(start, from);
  const words = textOf(from, to);
  const after = textOf(to, end);
  // A selection that starts or ends between paragraphs joins up with a break the pieces don't carry.
  for (const first of ['', '\n\n']) {
    for (const last of ['', '\n\n']) {
      const head = before ? before + first : '';
      const tail = after ? last + after : '';
      if (words.trim() && head + words + tail === whole) return { start, end, whole, head, words, tail };
    }
  }
  return null;
}

function compare(old, next) {
  return diffWordsWithSpace(old, next).map((part) => {
    if (part.added) return el('ins', {}, part.value);
    if (part.removed) return el('del', {}, part.value);
    return part.value;
  });
}

export async function openAiHelp({ api, page, task, onPreferences, onMessage }) {
  if (document.querySelector('dialog[open]')) return;
  const { editor } = page;
  if (!editor?.isEditable) return onMessage('This page can’t be edited.');
  const chosen = selectedWords(editor);
  if (!chosen) return onMessage('Select the words first, then choose AI Writing Help again.');
  const about = await api.aiDescribe(task);
  if (!about.enabled) return onPreferences();

  const chapterId = page.chapterId;
  const heading = el('h2', { id: 'ai-title' }, AI_TASKS[task]);
  const goes = el('p', { id: 'ai-goes', class: 'quiet-note' });
  const view = el('div', { id: 'ai-view', class: 'ai-view', tabindex: '0', 'aria-live': 'polite' });
  const note = el('p', { id: 'ai-note', class: 'quiet-note', role: 'status' });
  const buttons = el('div', { class: 'buttons' });
  const dialog = el('dialog', { class: 'shortcuts ai-dialog', 'aria-labelledby': 'ai-title' }, heading, goes, view, note, buttons);
  let request = null;
  let language = '';

  const close = () => dialog.close();
  const button = (id, label, onclick, extra = {}) => el('button', { id, type: 'button', onclick, ...extra }, label);
  dialog.addEventListener('close', () => {
    if (request) api.aiCancel(request);
    stopListening();
    dialog.remove();
    editor.commands.focus();
  });
  const stopListening = api.onAiText(({ id, text }) => {
    if (id !== request) return;
    view.append(text);
  });

  async function accept(revised) {
    try {
      // The words must still be the ones that were sent.
      if (page.chapterId !== chapterId || documentText(editor.state.doc.cut(chosen.start, chosen.end).toJSON()) !== chosen.whole) {
        note.textContent = 'The text has changed since this was sent. Close this and try again.';
        return;
      }
      await page.flush();
      await api.aiKeepVersion(chapterId);
      const sent = editor.state.doc.cut(chosen.start, chosen.end).toJSON();
      const made = applyChange(sent, chosen.whole, chosen.head + revised + chosen.tail);
      const nodes = made.content.map((node) => editor.schema.nodeFromJSON(node));
      editor.view.dispatch(editor.state.tr.replaceWith(chosen.start, chosen.end, nodes).scrollIntoView());
      close();
      onMessage('Changed. Undo puts it back.');
    } catch (error) {
      note.textContent = plain(error);
    }
  }

  function show(answer) {
    const same = answer.text === chosen.words;
    if (task === 'summarize') {
      fill(view, answer.text);
      note.textContent = answer.note;
      fill(buttons,
        button('ai-copy', 'Copy', async () => { await navigator.clipboard.writeText(answer.text); note.textContent = 'Copied.'; }, { class: 'primary' }),
        button('ai-close', 'Close', close));
      return;
    }
    // An answer that was cut off or declined, or an empty one, must never replace the words: the rest of them would be lost.
    // One the service never called finished (some local servers never do) can be accepted, with that in plain sight.
    const unusable = !answer.text.trim() || Boolean(answer.note && !answer.mayBeIncomplete);
    const marks = 'Struck-through words are taken out, underlined words are put in.';
    fill(view, unusable ? answer.text : compare(chosen.words, answer.text));
    if (unusable) note.textContent = answer.note || 'The answer was empty.';
    else note.textContent = [answer.note, same ? 'No changes suggested.' : marks].filter(Boolean).join(' ');
    const offered = !unusable && !same;
    fill(buttons,
      offered && button('ai-accept', 'Accept', () => accept(answer.text), answer.note ? {} : { class: 'primary' }),
      button('ai-reject', offered ? 'Reject' : 'Close', close),
      button('ai-again', 'Try again', send));
  }

  async function send() {
    const info = await api.aiDescribe(task);
    goes.textContent = `${count(chosen.words)} selected words go to ${info.label}${info.model ? `, model ${info.model}` : ''}${info.here ? ', on this computer' : ''}.`;
    if (info.problem) {
      note.textContent = info.problem;
      fill(buttons, button('ai-settings', 'Preferences…', () => { close(); onPreferences(); }), button('ai-close', 'Close', close));
      return;
    }
    fill(view);
    note.textContent = 'Waiting for the answer…';
    fill(buttons, button('ai-stop', 'Stop', close));
    const mine = crypto.randomUUID();
    request = mine;
    try {
      const answer = await api.aiRun({ id: mine, task, text: chosen.words, language });
      if (request === mine && dialog.open) show(answer);
    } catch (error) {
      if (!dialog.open) return;
      note.textContent = plain(error);
      fill(buttons, button('ai-again', 'Try again', send), button('ai-close', 'Close', close));
    } finally {
      if (request === mine) request = null;
    }
  }

  document.body.append(dialog);
  dialog.showModal();
  if (task !== 'translate') return send();
  const into = el('input', { id: 'ai-language', type: 'text', placeholder: 'Spanish, French, Japanese…', 'aria-label': 'Translate into' });
  goes.textContent = `${count(chosen.words)} selected words will go to ${about.label}${about.here ? ', on this computer' : ''}.`;
  const go = (event) => {
    event.preventDefault();
    if (!into.value.trim()) return into.focus();
    language = into.value.trim();
    heading.textContent = `Translate into ${language}`;
    return send();
  };
  fill(view, el('form', { class: 'word-form', onsubmit: go }, el('label', { for: 'ai-language' }, 'Translate into'), into, el('button', { id: 'ai-send', type: 'submit' }, 'Send')));
  fill(buttons, button('ai-close', 'Cancel', close));
  into.focus();
  return undefined;
}
