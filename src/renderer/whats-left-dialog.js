// What's left: every book in the library with how far its chapters have come, what is next, and its to-dos. It is built from the
// real books each time it opens and after each change, so it can't go stale. A chapter is done when the author ticks it. To-dos
// belong to a book, or to the whole project.
import { groupBooks, whatsLeft } from '../shared/catalog.js';
import { el, fill, formatCount, words } from './dom.js';

const MAX_TODOS = 200;

function newId() {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random().toString(36).slice(2)}`;
  return random.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
}

function today() {
  const now = new Date();
  const part = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`;
}

const plural = (count, one, many) => `${formatCount(count)} ${count === 1 ? one : many}`;

export async function openWhatsLeft({ api, onError }) {
  if (document.getElementById('whats-left')) return;
  let projects = await api.listCatalog();
  if (document.getElementById('whats-left')) return;
  // The rows the author has opened, so a change that redraws the list doesn't close them.
  const open = new Set();

  const dialog = el('dialog', { id: 'whats-left', class: 'dialog wide catalog-window whats-left-window', 'aria-labelledby': 'whats-left-heading' });
  dialog.addEventListener('close', () => dialog.remove());
  const problem = el('p', { id: 'whats-left-error', class: 'dialog-error', role: 'alert', hidden: true });

  const act = async (action, focus) => {
    problem.hidden = true;
    try {
      await action();
      projects = await api.listCatalog();
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
      return;
    }
    render();
    if (focus) dialog.querySelector(focus)?.focus();
  };

  // The to-dos of one book or of the project: tick, remove, add. `save` writes the whole new list.
  function todoBlock(key, todos, save) {
    const add = el('input', { type: 'text', class: 'todo-add', 'data-add': key, maxlength: '500', 'aria-label': 'A new to-do', placeholder: 'A new to-do' });
    const change = (next, focus) => act(() => save(next), focus);
    const list = todos.length
      ? el(
        'ul',
        { class: 'todo-list' },
        todos.map((todo) => el(
          'li',
          { class: `todo${todo.done ? ' done' : ''}`, 'data-todo': todo.id },
          el(
            'label',
            {},
            el('input', {
              type: 'checkbox',
              checked: todo.done,
              onchange: (event) => change(todos.map((one) => (one.id === todo.id ? { ...one, done: event.target.checked } : one)), `[data-todo="${todo.id}"] input`),
            }),
            el('span', {}, todo.text),
          ),
          el('button', { type: 'button', class: 'quiet todo-remove', 'aria-label': `Remove the to-do: ${todo.text}`, onclick: () => change(todos.filter((one) => one.id !== todo.id), `[data-add="${key}"]`) }, 'Remove'),
        )),
      )
      : el('p', { class: 'quiet-note' }, 'No to-dos yet.');
    const form = el(
      'form',
      {
        class: 'todo-form',
        onsubmit: (event) => {
          event.preventDefault();
          const text = add.value.replace(/\s+/g, ' ').trim();
          if (!text) return;
          if (todos.length >= MAX_TODOS) {
            problem.textContent = `A list holds up to ${MAX_TODOS} to-dos. Tick some off and remove them first.`;
            problem.hidden = false;
            return;
          }
          change([...todos, { id: newId(), text, done: false, day: today() }], `[data-add="${key}"]`);
        },
      },
      add,
      el('button', { type: 'submit', class: 'todo-add-button' }, 'Add'),
    );
    return el('div', { class: 'todo-block' }, list, form);
  }

  function bookRow(book) {
    const left = whatsLeft(book);
    const state = left.chapters === 0
      ? 'No chapters yet'
      : `${left.done} of ${plural(left.chapters, 'chapter', 'chapters')} done`;
    const next = left.chapters === 0 ? '' : left.complete ? 'Every chapter is done' : `Next: ${left.next || 'a chapter'}`;
    const todo = left.todos ? `${left.openTodos} open to-do${left.openTodos === 1 ? '' : 's'}` : '';
    const details = el(
      'details',
      { class: `catalog-book whats-left-book${left.complete ? ' complete' : ''}`, 'data-book': book.id, open: open.has(book.id) },
      el(
        'summary',
        {},
        el('span', { class: 'catalog-title' }, book.title),
        el('span', { class: 'whats-left-state' }, state),
        left.chapters ? el('progress', { max: String(left.chapters), value: String(left.done), 'aria-label': `${book.title}: ${state}` }) : null,
        el('small', {}, [words(left.words), next, todo].filter(Boolean).join(' · ')),
      ),
      left.chapters
        ? el(
          'ul',
          { class: 'whats-left-chapters' },
          book.chapters.map((chapter) => el(
            'li',
            { 'data-chapter': chapter.id, class: chapter.done ? 'done' : '' },
            el(
              'label',
              {},
              el('input', {
                type: 'checkbox',
                checked: chapter.done,
                onchange: (event) => act(() => api.setChapterDone({ projectId: book.projectId, chapterId: chapter.id, done: event.target.checked }), `[data-chapter="${chapter.id}"] input`),
              }),
              el('span', {}, chapter.title || 'Untitled chapter'),
            ),
            el('small', {}, words(chapter.words)),
            chapter.notes?.length ? el('ul', { class: 'whats-left-notes', 'aria-label': `To-dos in the notes on ${chapter.title || 'this chapter'}` }, chapter.notes.map((note) => el('li', { 'data-note': note.id }, note.text))) : null,
          )),
        )
        : null,
      book.sent?.length
        ? el('div', { class: 'whats-left-sent' }, el('h4', {}, 'Where this was sent'), el('ul', {}, book.sent.map((entry) => el('li', {}, `${entry.to}, ${entry.day}`))))
        : null,
      el('h4', {}, 'To-dos for this book'),
      todoBlock(`book-${book.id}`, book.todos, (todos) => api.saveTodos({ projectId: book.projectId, bookId: book.id, todos })),
    );
    details.addEventListener('toggle', () => (details.open ? open.add(book.id) : open.delete(book.id)));
    return el('li', {}, details);
  }

  function projectRow(project) {
    const id = `project-${project.id}`;
    const left = project.todos.filter((todo) => !todo.done).length;
    const details = el(
      'details',
      { class: 'catalog-book whats-left-project', 'data-project': project.id, open: open.has(id) },
      el(
        'summary',
        {},
        el('span', { class: 'catalog-title' }, `To-dos for the whole project, ${project.title || 'untitled'}`),
        el('small', {}, project.todos.length ? `${left} open of ${project.todos.length}` : 'None yet'),
      ),
      todoBlock(id, project.todos, (todos) => api.saveTodos({ projectId: project.id, todos })),
    );
    details.addEventListener('toggle', () => (details.open ? open.add(id) : open.delete(id)));
    return el('li', {}, details);
  }

  function render() {
    const ready = projects.filter((project) => project.state === 'ready');
    const closed = projects.filter((project) => project.state !== 'ready');
    const groups = groupBooks(ready);
    const books = groups.flatMap((group) => group.books);
    const totals = books.map(whatsLeft);
    const chaptersLeft = totals.reduce((sum, one) => sum + one.left, 0);
    const todosOpen = totals.reduce((sum, one) => sum + one.openTodos, 0) + ready.reduce((sum, project) => sum + project.todos.filter((todo) => !todo.done).length, 0);
    fill(
      dialog,
      el('h2', { id: 'whats-left-heading' }, 'What’s left'),
      books.length
        ? el('p', { id: 'whats-left-summary', class: 'quiet-note' }, `${plural(books.length, 'book', 'books')}, ${plural(chaptersLeft, 'chapter', 'chapters')} left to finish, ${plural(todosOpen, 'to-do', 'to-dos')} open.`)
        : null,
      groups.map((group) => el(
        'section',
        { class: 'catalog-group' },
        el('h3', {}, group.name || 'Not in a series'),
        el('ul', { class: 'catalog-books' }, group.books.map(bookRow)),
      )),
      books.length ? null : el('p', { id: 'whats-left-empty', class: 'quiet-note' }, 'Books appear here once you’ve started a project.'),
      ready.length ? el('section', { class: 'catalog-group' }, el('h3', {}, 'Projects'), el('ul', { class: 'catalog-books' }, ready.map(projectRow))) : null,
      closed.length
        ? el(
          'section',
          { id: 'whats-left-closed', class: 'catalog-group' },
          el('h3', {}, 'Not shown'),
          el('ul', {}, closed.map((project) => el('li', {}, project.state === 'locked'
            ? `${project.title}: this project has a password. Open it, and its books are listed here.`
            : `${project.title || 'A project'}: this project didn’t open.`))),
        )
        : null,
      problem,
      el('div', { class: 'dialog-actions' }, el('button', { id: 'whats-left-close', type: 'button', onclick: () => dialog.close() }, 'Close')),
    );
  }

  try {
    render();
    document.body.append(dialog);
    dialog.showModal();
  } catch (error) {
    dialog.remove();
    onError(error.message);
  }
}
