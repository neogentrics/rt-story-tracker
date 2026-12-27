// Send to RT Press. It asks first whether the book is finished and ready: Yes sends it, No goes back to the screen before. What
// goes can be looked at and changed first, one question at a time, each already answered: the order of the chapters (and which stay behind, and which is a
// prologue or an epilogue), whether each part has a page of its own, which pages go before the story and which after, and the size and
// paper, which by default RT Press decides. Then one line to confirm. Nothing is sent before the last Yes, and Cancel or Escape at any
// point sends nothing. The app checks every answer again.
import { PAGE_NAMES, PAPERS, TRIMS } from '../shared/bundle.js';
import { el, fill, formatCount, words } from './dom.js';

const ROLE_NAMES = { '': 'Chapter', prologue: 'Prologue', epilogue: 'Epilogue' };
const DEFAULT_LAYOUT = { edition: 'paperback', trim: '5.5x8.5', paper: 'black-cream', bleed: false, chaptersStart: 'right', sceneBreak: '* * *', titlePage: true, contents: true };
const WAYS = {
  link: 'RT Press is open and linked, so it asked first, and then opened the book.',
  start: 'RT Press was started with the book. It will ask whether to open it.',
};

// Resolves with what the app answered ({ sent: true, how }), or null when the author cancelled or nothing was sent. `onBack` puts
// back the screen this was opened from, when nothing was sent and nothing else was chosen.
export function openSendToPress({ api, book, onSaveFile, onBack }) {
  document.getElementById('send-press')?.remove();
  return new Promise((resolve) => {
    const dialog = el('dialog', { id: 'send-press', class: 'dialog wide', 'aria-labelledby': 'send-press-title' });
    let result = null;
    let working = false;
    let facts = null;
    let answers = null;
    let step = 0;
    let leaving = false;
    dialog.addEventListener('cancel', (event) => { if (working) event.preventDefault(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
      if (!result && !leaving) onBack?.();
    });
    const problem = el('p', { id: 'send-press-error', class: 'lock-error', role: 'alert', hidden: true });
    const showProblem = (text) => { problem.textContent = text; problem.hidden = !text; };
    const cancel = el('button', { id: 'send-press-cancel', type: 'button', onclick: () => dialog.close() }, 'Cancel');

    const included = () => answers.sections.filter((one) => one.include);
    const chapters = () => answers.sections.filter((one) => one.include && facts.sections.find((section) => section.id === one.id)?.type === 'chapter');
    const titleOf = (id) => facts.sections.find((section) => section.id === id)?.title || 'Untitled';
    const wordsOf = (id) => facts.sections.find((section) => section.id === id)?.words ?? 0;

    // The steps that are asked. A book with no parts isn't asked about part pages, and one with no pages with words isn't asked about them.
    const steps = () => [
      'ready',
      'chapters',
      ...(facts.hasParts ? ['parts'] : []),
      ...(facts.pages.length ? ['pages'] : []),
      'layout',
      'confirm',
    ];

    function nav({ back, next, nextLabel = 'Continue', nextId = 'send-press-next' }) {
      return el(
        'div',
        { class: 'dialog-actions' },
        back ? el('button', { id: 'send-press-back', type: 'button', onclick: back }, 'Back') : null,
        cancel,
        el('button', { id: nextId, type: 'button', class: 'primary', onclick: next }, nextLabel),
      );
    }

    const go = (by) => { step = Math.max(0, Math.min(steps().length - 1, step + by)); draw(); };

    function move(id, by) {
      const at = answers.sections.findIndex((one) => one.id === id);
      const to = at + by;
      if (at < 0 || to < 0 || to >= answers.sections.length) return;
      [answers.sections[at], answers.sections[to]] = [answers.sections[to], answers.sections[at]];
      draw(`[data-section="${id}"] .move-${by < 0 ? 'up' : 'down'}`);
    }

    function chaptersStep() {
      const rows = answers.sections.map((one, at) => {
        const section = facts.sections.find((item) => item.id === one.id);
        const part = section.type === 'part';
        return el(
          'li',
          { 'data-section': one.id, class: part ? 'send-press-part' : '' },
          el(
            'label',
            {},
            el('input', { type: 'checkbox', checked: one.include, onchange: (event) => { one.include = event.target.checked; draw(); } }),
            el('span', {}, section.title || 'Untitled'),
          ),
          part ? el('small', {}, 'Part') : el('small', {}, words(section.words)),
          part ? null : el(
            'select',
            { 'aria-label': `What “${section.title || 'Untitled'}” is`, onchange: (event) => { one.role = event.target.value; } },
            Object.entries(ROLE_NAMES).map(([value, label]) => el('option', { value, selected: one.role === value }, label)),
          ),
          el('button', { type: 'button', class: 'quiet move-up', 'aria-label': `Move “${section.title || 'Untitled'}” up`, disabled: at === 0, onclick: () => move(one.id, -1) }, 'Up'),
          el('button', { type: 'button', class: 'quiet move-down', 'aria-label': `Move “${section.title || 'Untitled'}” down`, disabled: at === answers.sections.length - 1, onclick: () => move(one.id, 1) }, 'Down'),
        );
      });
      return [
        el('h2', { id: 'send-press-title' }, 'Is this the order of the book?'),
        el('p', { class: 'quiet-note' }, 'Untick anything that stays behind. A prologue or an epilogue is set like a chapter, with no number.'),
        el('ul', { id: 'send-press-sections', class: 'send-press-list' }, rows),
        problem,
        nav({ back: () => go(-1), next: () => (chapters().length ? go(1) : showProblem('Keep at least one chapter.')) }),
      ];
    }

    function partsStep() {
      return [
        el('h2', { id: 'send-press-title' }, 'Give each part its own title page?'),
        el('label', { class: 'check' }, el('input', { id: 'send-press-partpages', type: 'checkbox', checked: answers.partPages, onchange: (event) => { answers.partPages = event.target.checked; } }), 'Yes, each part has a page of its own'),
        nav({ back: () => go(-1), next: () => go(1) }),
      ];
    }

    function pagesStep() {
      const placeOf = (page) => (answers.front.includes(page) ? 'front' : answers.back.includes(page) ? 'back' : 'none');
      const place = (page, to) => {
        answers.front = answers.front.filter((one) => one !== page);
        answers.back = answers.back.filter((one) => one !== page);
        if (to === 'front') answers.front.push(page);
        if (to === 'back') answers.back.push(page);
      };
      return [
        el('h2', { id: 'send-press-title' }, 'Which pages go before the story, and which after?'),
        el('p', { class: 'quiet-note' }, 'These are the pages you have written in Book Details. A page with no words isn’t made.'),
        el(
          'ul',
          { id: 'send-press-pages', class: 'send-press-list' },
          facts.pages.map((page) => el(
            'li',
            { 'data-page': page },
            el('span', {}, PAGE_NAMES[page]),
            el(
              'select',
              { 'aria-label': `Where the ${PAGE_NAMES[page].toLowerCase()} goes`, onchange: (event) => place(page, event.target.value) },
              [['front', 'Before the story'], ['back', 'After the story'], ['none', 'Leave out']].map(([value, label]) => el('option', { value, selected: placeOf(page) === value }, label)),
            ),
          )),
        ),
        nav({ back: () => go(-1), next: () => go(1) }),
      ];
    }

    function layoutStep() {
      const choose = answers.layout !== null;
      const layout = answers.layout ?? DEFAULT_LAYOUT;
      const set = (name, value) => { answers.layout = { ...(answers.layout ?? DEFAULT_LAYOUT), [name]: value }; };
      const select = (id, label, name, options) => el(
        'label',
        { class: 'field' },
        el('span', {}, label),
        el('select', { id, onchange: (event) => set(name, event.target.value) }, options.map(([value, text]) => el('option', { value, selected: layout[name] === value }, text))),
      );
      return [
        el('h2', { id: 'send-press-title' }, 'What size is the book, on what paper, in which design?'),
        el(
          'label',
          { class: 'check' },
          el('input', { id: 'send-press-decide', type: 'radio', name: 'send-press-layout', checked: !choose, onchange: () => { answers.layout = null; draw('#send-press-decide'); } }),
          'Decide in RT Press (recommended)',
        ),
        el(
          'label',
          { class: 'check' },
          el('input', { id: 'send-press-choose', type: 'radio', name: 'send-press-layout', checked: choose, onchange: () => { answers.layout = { ...DEFAULT_LAYOUT }; draw('#send-press-choose'); } }),
          'Choose here',
        ),
        choose
          ? el(
            'div',
            { id: 'send-press-layout', class: 'send-press-layout' },
            select('send-press-edition', 'Edition', 'edition', [['paperback', 'Paperback'], ['hardcover', 'Hardcover']]),
            select('send-press-trim', 'Size', 'trim', TRIMS.map((one) => [one.id, one.name])),
            select('send-press-paper', 'Paper', 'paper', PAPERS.map((one) => [one.id, one.name])),
            select('send-press-starts', 'Chapters start', 'chaptersStart', [['right', 'On right-hand pages'], ['next', 'On the next page']]),
            el(
              'label',
              { class: 'field' },
              el('span', {}, 'Scene break'),
              el('input', { id: 'send-press-break', type: 'text', maxlength: '20', value: layout.sceneBreak, onchange: (event) => set('sceneBreak', event.target.value) }),
            ),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: layout.titlePage, onchange: (event) => set('titlePage', event.target.checked) }), 'A title page'),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: layout.contents, onchange: (event) => set('contents', event.target.checked) }), 'A contents page'),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: layout.bleed, onchange: (event) => set('bleed', event.target.checked) }), 'Bleed'),
          )
          : el('p', { class: 'quiet-note' }, 'RT Press keeps its own size, paper and design, and you choose them there.'),
        problem,
        nav({ back: () => go(-1), next: () => go(1) }),
      ];
    }

    // Picture books and short books need the RT Press that reads them.
    const needs = () => (facts.newer ? el('p', { id: 'send-press-needs', class: 'quiet-note' }, 'This kind of book needs RT Press 2.20.0 or later.') : null);

    function summary() {
      if (facts.picture) return `“${facts.title}”: ${facts.pageCount} ${facts.pageCount === 1 ? 'page' : 'pages'}, ${formatCount(facts.words)} ${facts.words === 1 ? 'word' : 'words'}, ${facts.hasCover ? 'with its cover' : 'no cover'}.`;
      const chosen = chapters();
      const total = chosen.reduce((sum, one) => sum + wordsOf(one.id), 0);
      return `“${facts.title}”: ${chosen.length} ${chosen.length === 1 ? 'chapter' : 'chapters'}, ${formatCount(total)} ${total === 1 ? 'word' : 'words'}, ${facts.hasCover ? 'with its cover' : 'no cover'}.`;
    }

    async function send() {
      showProblem('');
      working = true;
      draw();
      try {
        const answer = await api.pressSend({ id: book.id, send: answers });
        working = false;
        if (answer.sent) {
          result = answer;
          dialog.close();
          return;
        }
        outcome(answer);
      } catch (error) {
        working = false;
        draw();
        showProblem(error.message);
      }
    }

    // The first thing asked. Yes sends what's already filled in, which the line under the question names.
    function readyStep() {
      return [
        el('h2', { id: 'send-press-title' }, 'Have you finished the book, and is it ready to be sent?'),
        el('p', { id: 'send-press-summary' }, summary()),
        el('p', { class: 'quiet-note' }, 'It goes to RT Press on this computer, and RT Press asks you before it opens it. Nothing leaves this computer.'),
        needs(),
        problem,
        el(
          'div',
          { class: 'dialog-actions' },
          el('button', { id: 'send-press-no', type: 'button', onclick: () => dialog.close(), disabled: working }, 'No'),
          facts.picture ? null : el('button', { id: 'send-press-choose-first', type: 'button', onclick: () => go(1), disabled: working }, 'Choose what goes'),
          el('button', { id: 'send-press-yes', type: 'button', class: 'primary', onclick: send, disabled: working }, working ? 'Sending…' : 'Yes, send it'),
        ),
      ];
    }

    function confirmStep() {
      return [
        el('h2', { id: 'send-press-title' }, 'Is this ready to send to RT Press?'),
        el('p', { id: 'send-press-summary' }, summary()),
        el('p', { class: 'quiet-note' }, 'The book goes to RT Press on this computer, and RT Press asks you before it opens it. Nothing leaves this computer.'),
        problem,
        el(
          'div',
          { class: 'dialog-actions' },
          el('button', { id: 'send-press-back', type: 'button', onclick: () => go(-1), disabled: working }, 'Back'),
          el('button', { id: 'send-press-cancel', type: 'button', onclick: () => dialog.close(), disabled: working }, 'Cancel'),
          el('button', { id: 'send-press-yes', type: 'button', class: 'primary', onclick: send, disabled: working }, working ? 'Sending…' : 'Yes, send it'),
        ),
      ];
    }

    // RT Press isn't here, or isn't open and can't be reached, or the person said Not now: say so, and offer what can be done.
    function outcome(answer) {
      const missing = answer.reason === 'not_installed';
      fill(
        dialog,
        el('h2', { id: 'send-press-title' }, missing ? 'RT Press isn’t on this computer' : 'The book wasn’t sent'),
        el('p', { id: 'send-press-outcome' }, answer.message),
        el(
          'div',
          { class: 'dialog-actions' },
          missing ? el('button', { id: 'send-press-get', type: 'button', onclick: () => api.pressGet().catch((error) => showProblem(error.message)) }, 'Get RT Press') : null,
          el('button', { id: 'send-press-save', type: 'button', onclick: () => { leaving = true; dialog.close(); onSaveFile?.(); } }, 'Save as a .rtbook file instead'),
          el('button', { id: 'send-press-close', type: 'button', class: 'primary', onclick: () => dialog.close() }, 'Close'),
        ),
        problem,
      );
    }

    function draw(focus = null) {
      const name = steps()[step];
      const body = { ready: readyStep, chapters: chaptersStep, parts: partsStep, pages: pagesStep, layout: layoutStep, confirm: confirmStep }[name]();
      fill(dialog, body);
      dialog.querySelector(focus ?? '#send-press-title')?.focus?.();
    }

    (async () => {
      try {
        facts = await api.pressPrepare({ id: book.id });
        answers = JSON.parse(JSON.stringify(facts.answers));
        document.body.append(dialog);
        draw();
        dialog.showModal();
      } catch (error) {
        dialog.remove();
        resolve(null);
        window.alert(error.message);
      }
    })();
  });
}

export { WAYS };
