// A story date as boxes: the era, the year, the month and day if known, and "about". It reports a date only once there's a
// year and the parts fit the calendar. Until then it says what's wrong and leaves the record as it was.
import { cleanDate, isDate } from '../shared/calendar.js';
import { el, fill } from './dom.js';

export function dateField({ calendar, value, id, label, onChange, onSetUp }) {
  const wrap = el('div', { class: 'date-field', role: 'group', 'aria-label': label });
  if (!calendar) {
    fill(
      wrap,
      value ? el('span', { class: 'quiet-note' }, String(value)) : null,
      el('button', { type: 'button', class: 'set-calendar', id, onclick: () => onSetUp() }, 'Set up the calendar…'),
    );
    return wrap;
  }
  const dated = isDate(calendar, value);
  const date = dated ? { ...value } : {};
  const problem = el('p', { class: 'date-problem', role: 'alert', hidden: true });
  // Words left from before this field held dates stay until a date is chosen in their place.
  const words = !dated && typeof value === 'string' && value ? el('p', { class: 'quiet-note date-words' }, `Written as “${value}”.`) : null;

  const latest = calendar.eras.at(-1);
  const era = calendar.eras.length > 1
    ? el('select', { class: 'date-era', 'aria-label': `${label}: era` }, calendar.eras.map((item) => el('option', { value: item.id }, item.short || item.name)))
    : null;
  if (era) era.value = date.era ?? latest.id;
  const year = el('input', { id, class: 'date-year', type: 'number', step: '1', 'aria-label': `${label}: year`, placeholder: 'Year', value: dated ? String(date.year) : '' });
  const month = calendar.months.length
    ? el('select', { class: 'date-month', 'aria-label': `${label}: month` }, el('option', { value: '' }, 'Month —'), calendar.months.map((item) => el('option', { value: item.id }, item.name)))
    : null;
  if (month) month.value = date.month ?? '';
  const day = calendar.months.length ? el('input', { class: 'date-day', type: 'number', min: '1', step: '1', 'aria-label': `${label}: day`, placeholder: 'Day', value: date.day ?? '' }) : null;
  const about = el('input', { type: 'checkbox', class: 'date-about' });
  about.checked = date.about === true;

  const read = () => {
    problem.hidden = true;
    if (day) day.disabled = !month.value;
    if (year.value === '' && !year.validity.badInput) {
      // Emptied on purpose. Words that were never a date aren't thrown away by touching another box.
      if (dated) onChange(undefined);
      return;
    }
    try {
      const next = cleanDate(calendar, {
        era: era ? era.value : latest.id,
        year: year.value === '' ? NaN : Number(year.value),
        month: month?.value || undefined,
        day: month?.value && day.value !== '' ? Number(day.value) : undefined,
        about: about.checked,
      }, label);
      words?.remove();
      onChange(next);
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
  };
  if (day) day.disabled = !month.value;
  year.addEventListener('input', read);
  day?.addEventListener('input', read);
  era?.addEventListener('change', read);
  month?.addEventListener('change', () => {
    if (!month.value) day.value = '';
    read();
  });
  about.addEventListener('change', read);

  fill(wrap, el('div', { class: 'date-boxes' }, era, year, month, day, el('label', { class: 'check' }, about, 'About')), words, problem);
  return wrap;
}
