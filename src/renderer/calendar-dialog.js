// The project's calendar: normal dates, or your own eras and months. Dates hold on to eras and months by ID, so renaming and
// reordering them here changes how dates read and nothing else.
import { NORMAL, cleanCalendar, formatDate, readCalendar } from '../shared/calendar.js';
import { el, fill } from './dom.js';
import { icon } from './icons.js';
import { forms } from './forms.js';

const newId = (prefix) => `${prefix}${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
const newEra = () => ({ id: newId('e'), name: '', short: '', down: false, last: null });

export async function openCalendarDialog({ api, onSaved, onError }) {
  document.getElementById('calendar-dialog')?.remove();
  let current = null;
  try {
    current = (await api.recordCalendar()).calendar;
  } catch (error) {
    onError(error.message);
    return null;
  }
  const own = current?.preset === 'own' ? current : null;
  const draft = {
    preset: current?.preset ?? 'normal',
    eras: own ? own.eras.map((era) => ({ ...era })) : [newEra()],
    months: own ? own.months.map((month) => ({ ...month })) : [],
  };

  const body = el('div', { class: 'calendar-body' });
  const message = el('p', { class: 'dialog-error', role: 'alert', hidden: true });
  const sample = el('p', { class: 'quiet-note calendar-sample', role: 'status' });

  const showSample = () => {
    let calendar = NORMAL;
    if (draft.preset === 'own') {
      try {
        calendar = readCalendar(cleanCalendar(draft));
      } catch {
        // Half filled in. Saving says what's missing.
        sample.textContent = '';
        return;
      }
    }
    const era = calendar.eras.at(-1);
    const month = calendar.months[0];
    sample.textContent = `A date will read like “${formatDate(calendar, { era: era.id, year: draft.preset === 'normal' ? 2026 : 212, ...(month ? { month: month.id, day: 1 } : {}) })}”.`;
  };

  const move = (list, at, step) => {
    const to = at + step;
    if (to < 0 || to >= list.length) return;
    [list[at], list[to]] = [list[to], list[at]];
    draw();
  };
  const small = (label, symbol, onclick, disabled = false) => el('button', { type: 'button', class: 'row-action shown', title: label, 'aria-label': label, disabled, onclick }, symbol);

  const text = (item, key, label, extra = {}) => {
    const input = el('input', { type: 'text', value: item[key] ?? '', 'aria-label': label, placeholder: label, ...extra });
    input.addEventListener('input', () => {
      item[key] = input.value;
      showSample();
    });
    return input;
  };

  const eraRow = (era, at) => {
    const way = el('select', { 'aria-label': 'Which way the years count' }, el('option', { value: 'up' }, 'Counts up'), el('option', { value: 'down' }, 'Counts down, like BC'));
    way.value = era.down ? 'down' : 'up';
    const last = el('input', { type: 'number', step: '1', 'aria-label': 'Last year, if you know it', placeholder: 'Last year', value: era.last ?? '' });
    last.disabled = Boolean(era.down);
    last.addEventListener('input', () => {
      era.last = last.value === '' ? null : Number(last.value);
    });
    way.addEventListener('change', () => {
      era.down = way.value === 'down';
      last.disabled = era.down;
      showSample();
    });
    return el(
      'li',
      { class: 'era-line' },
      text(era, 'name', 'Name of the era', { maxlength: '60' }),
      text(era, 'short', 'Short form', { maxlength: '20' }),
      way,
      last,
      small('Move up', '↑', () => move(draft.eras, at, -1), at === 0),
      small('Move down', '↓', () => move(draft.eras, at, 1), at === draft.eras.length - 1),
      small('Remove this era', icon('close'), () => {
        draft.eras.splice(at, 1);
        draw();
      }, draft.eras.length === 1),
    );
  };

  const monthRow = (month, at) => {
    const days = el('input', { type: 'number', min: '1', max: '400', step: '1', 'aria-label': 'Days', value: String(month.days) });
    days.addEventListener('input', () => {
      month.days = Number(days.value);
    });
    return el(
      'li',
      { class: 'month-line' },
      text(month, 'name', 'Name of the month', { maxlength: '60' }),
      days,
      small('Move up', '↑', () => move(draft.months, at, -1), at === 0),
      small('Move down', '↓', () => move(draft.months, at, 1), at === draft.months.length - 1),
      small('Remove this month', icon('close'), () => {
        draft.months.splice(at, 1);
        draw();
      }),
    );
  };

  const preset = (value, label, note) => {
    const input = el('input', { type: 'radio', name: 'calendar-preset', value, id: `calendar-${value}` });
    input.checked = draft.preset === value;
    input.addEventListener('change', () => {
      draft.preset = value;
      draw();
    });
    return el('label', { class: 'calendar-choice', for: `calendar-${value}` }, input, el('span', {}, el('strong', {}, label), el('small', {}, note)));
  };

  const draw = () => {
    fill(
      body,
      el(
        'div',
        { class: 'calendar-choices', role: 'radiogroup', 'aria-label': 'Which calendar' },
        preset('normal', 'Normal dates', 'BC and AD, the usual months and leap years.'),
        preset('own', 'My own', 'Your own eras, and your own months if you want them.'),
      ),
      draft.preset === 'own'
        ? [
            el('h3', {}, 'Eras, oldest first'),
            el('p', { class: 'quiet-note' }, 'One era is a single count of years, which can go below zero. Two or more need names. A last year helps the timeline show how far apart two eras are.'),
            el('ol', { class: 'calendar-list', id: 'era-list', 'aria-label': 'Eras' }, draft.eras.map(eraRow)),
            el('button', { type: 'button', id: 'add-era', onclick: () => {
              draft.eras.push(newEra());
              draw();
              body.querySelector('#era-list li:last-child input')?.focus();
            } }, icon('plus'), 'Add an era'),
            el('h3', {}, 'Months'),
            el('p', { class: 'quiet-note' }, 'Leave these out if years are enough. A date can still be just a year when there are months.'),
            el('ol', { class: 'calendar-list', id: 'month-list', 'aria-label': 'Months' }, draft.months.map(monthRow)),
            el('button', { type: 'button', id: 'add-month', onclick: () => {
              draft.months.push({ id: newId('m'), name: '', days: 30 });
              draw();
              body.querySelector('#month-list li:last-child input')?.focus();
            } }, icon('plus'), 'Add a month'),
          ]
        : null,
      sample,
    );
    showSample();
  };

  const save = async () => {
    message.hidden = true;
    try {
      const { calendar } = await api.saveCalendar(draft.preset === 'normal' ? { preset: 'normal' } : draft);
      dialog.close();
      await onSaved?.(calendar);
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    }
  };

  const dialog = el(
    'dialog',
    { id: 'calendar-dialog', class: 'dialog wide' },
    el('h2', {}, 'Calendar'),
    el('p', { class: 'quiet-note' }, 'One calendar for the whole project. Story dates and the timeline use it.'),
    body,
    message,
    el(
      'div',
      { class: 'dialog-actions' },
      el('button', { 'data-dismiss': true, type: 'button', onclick: () => dialog.close() }, 'Cancel'),
      el('button', { type: 'button', id: 'calendar-save', class: 'primary', onclick: () => save() }, 'Save'),
    ),
  );
  dialog.addEventListener('close', () => dialog.remove());
  draw();
  document.body.append(dialog);
  forms.add(dialog);
  dialog.showModal();
  return dialog;
}
