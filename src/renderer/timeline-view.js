// The timeline: the project's events as a line, with a row for each series, or as a table, with the clashes among them. It draws
// what the app hands it and keeps nothing of its own but how the author likes to look: that's remembered on this computer.
import { formatDate } from '../shared/calendar.js';
import { clashesFor, filterEvents, lanes, lineColumns, orderEvents } from '../shared/timeline.js';
import { openCalendarDialog } from './calendar-dialog.js';
import { el, fill } from './dom.js';
import { icon } from './icons.js';
import { RecordPage } from './record-page.js';

// How wide a date's column is, at each step of zoom.
const ZOOMS = [64, 96, 144, 216];
const REDRAW_MS = 600;
const settingsKey = (projectId) => `timeline:${projectId}`;

function remembered(text) {
  try {
    const saved = JSON.parse(text) ?? {};
    return {
      mode: saved.mode === 'table' ? 'table' : 'line',
      zoom: Number.isInteger(saved.zoom) && ZOOMS[saved.zoom] ? saved.zoom : 2,
      filters: { series: '', place: '', who: '', ...saved.filters },
      sort: { by: 'date', down: false, ...saved.sort },
    };
  } catch {
    return remembered('{}');
  }
}

export class TimelineView {
  constructor(root, { api, remember, projectId, onError, onOpenChapter, onOpenInRecords }) {
    this.api = api;
    this.remember = remember;
    this.projectId = projectId;
    this.onError = onError;
    this.onOpenChapter = onOpenChapter;
    this.onOpenInRecords = onOpenInRecords;
    this.settings = remembered(remember.get(settingsKey(projectId)));
    this.data = null;
    this.page = null;
    this.clashesOpen = false;
    this.focused = null;
    this.timer = null;

    this.head = el('header', { class: 'timeline-head' });
    this.clashBox = el('section', { class: 'timeline-clashes', 'aria-label': 'Clashes', hidden: true });
    this.main = el('div', { class: 'timeline-main' });
    this.side = el('aside', { class: 'timeline-side', 'aria-label': 'The event you chose', hidden: true });
    this.root = el('div', { class: 'timeline' }, this.head, this.clashBox, el('div', { class: 'timeline-body' }, this.main, this.side));
    root.replaceChildren(this.root);
  }

  save(changes) {
    this.settings = { ...this.settings, ...changes };
    this.remember.set(settingsKey(this.projectId), JSON.stringify(this.settings));
  }

  async show() {
    await this.load();
    // Writing or Records may have changed what's open here.
    if (this.page?.id) await this.page.refresh().catch(() => this.closeRecord());
  }

  async load() {
    this.data = await this.api.recordTimeline();
    this.clashes = clashesFor(this.data);
    this.draw();
  }

  async refresh() {
    if (this.data) await this.show();
  }

  async flush() {
    await this.page?.flush();
  }

  async forget(id) {
    if (this.page?.id === id) this.closeRecord();
    await this.load();
  }

  destroy() {
    clearTimeout(this.timer);
    this.page?.destroy();
    this.page = null;
  }

  // The filters that still name something. One that doesn't, such as a series since deleted, is let go.
  filters() {
    const { series, place, who } = this.settings.filters;
    const { data } = this;
    return {
      series: data.series.some((item) => item.id === series) ? series : '',
      place: data.places.some((item) => item.id === place) ? place : '',
      who: data.events.some((event) => event.who.includes(who)) ? who : '',
    };
  }

  draw() {
    const { data } = this;
    if (!data.calendar || !data.kinds.length) {
      this.head.replaceChildren(el('h2', {}, 'Timeline'));
      this.clashBox.hidden = true;
      this.main.replaceChildren(this.setUp());
      return;
    }
    const events = filterEvents(data, this.filters());
    this.drawHead(events);
    this.drawClashes();
    this.drawMain(events);
  }

  setUp() {
    const { data } = this;
    return el(
      'div',
      { class: 'timeline-empty' },
      el('h2', {}, 'Put the story in order'),
      el('p', {}, 'The timeline shows your events as a line or a table, on your own calendar, and warns you when the story contradicts itself.'),
      data.calendar
        ? null
        : el('div', {}, el('p', {}, 'First, the calendar your dates are on: normal dates, or eras and months of your own.'), el('button', { type: 'button', id: 'timeline-calendar', class: 'primary', onclick: () => this.calendar() }, 'Set up the calendar…')),
      data.kinds.length
        ? null
        : el(
            'div',
            {},
            el('p', {}, data.hasPlaces ? 'Then a kind of record for events. Your places are used as they are.' : 'Then a kind of record for events, and one for the places they happen. A kind you already call Place or Location is used.'),
            el('button', { type: 'button', id: 'timeline-setup', class: data.calendar ? 'primary' : '', onclick: () => this.makeKinds() }, icon('plus'), 'Make them'),
            el('p', { class: 'quiet-note' }, 'Or, in Records, edit a kind you already have and say its records are events on the timeline.'),
          ),
    );
  }

  calendar() {
    openCalendarDialog({
      api: this.api,
      onError: this.onError,
      onSaved: async () => {
        await this.load();
        if (this.page?.id) await this.page.refresh();
      },
    });
  }

  async makeKinds() {
    try {
      await this.api.setUpTimeline();
      await this.load();
    } catch (error) {
      this.onError(error.message);
    }
  }

  drawHead(events) {
    const { data } = this;
    const filters = this.filters();
    const select = (id, label, key, options) => {
      const node = el('select', { id, 'aria-label': label }, el('option', { value: '' }, label), options);
      node.value = filters[key];
      node.addEventListener('change', () => {
        this.save({ filters: { ...this.filters(), [key]: node.value } });
        this.draw();
        this.head.querySelector(`#${id}`)?.focus();
      });
      return node;
    };
    const indent = (depth, text) => `${' '.repeat(depth)}${text}`;
    const series = data.series.map((item) => el('option', { value: item.id }, indent(item.seriesId ? 1 : 0, item.title || 'Untitled')));
    const children = new Map();
    const known = new Set(data.places.map((place) => place.id));
    for (const place of [...data.places].sort((a, b) => a.title.localeCompare(b.title))) {
      const above = known.has(place.inside) ? place.inside : null;
      children.set(above, [...(children.get(above) ?? []), place]);
    }
    const places = [];
    const seen = new Set();
    const walk = (above, depth) => {
      for (const place of children.get(above) ?? []) {
        if (seen.has(place.id)) continue;
        seen.add(place.id);
        places.push(el('option', { value: place.id }, indent(depth, place.title)));
        walk(place.id, depth + 1);
      }
    };
    walk(null, 0);
    const who = [...new Set(data.events.flatMap((event) => event.who))].sort((a, b) => data.names[a].localeCompare(data.names[b])).map((id) => el('option', { value: id }, data.names[id]));
    const mode = (name, label) =>
      el('button', { type: 'button', id: `timeline-${name}`, class: `mode-button${this.settings.mode === name ? ' active' : ''}`, 'aria-pressed': String(this.settings.mode === name), onclick: () => {
        this.save({ mode: name });
        this.draw();
        this.head.querySelector(`#timeline-${name}`)?.focus();
      } }, label);
    const count = this.clashes.open.length;
    const kind = data.kinds.length > 1 ? el('select', { id: 'new-event-kind', 'aria-label': 'Kind of the new event' }, data.kinds.map((item) => el('option', { value: item.id }, item.title))) : null;
    const total = data.events.length;
    fill(
      this.head,
      el('h2', {}, 'Timeline'),
      el('span', { class: 'browser-count', role: 'status' }, events.length === total ? `${total} ${total === 1 ? 'event' : 'events'}` : `${events.length} of ${total}`),
      el(
        'div',
        { class: 'timeline-filters', role: 'group', 'aria-label': 'Show only' },
        select('timeline-series', 'Every series', 'series', series),
        places.length ? select('timeline-place', 'Everywhere', 'place', places) : null,
        who.length ? select('timeline-who', 'Everyone', 'who', who) : null,
      ),
      el('div', { class: 'mode-toggle', role: 'group', 'aria-label': 'Show as' }, mode('line', 'Line'), mode('table', 'Table')),
      this.settings.mode === 'line'
        ? el(
            'div',
            { class: 'timeline-zoom', role: 'group', 'aria-label': 'Zoom' },
            el('button', { type: 'button', id: 'zoom-out', title: 'Zoom out', 'aria-label': 'Zoom out', disabled: this.settings.zoom === 0, onclick: () => this.zoom(-1) }, '−'),
            el('button', { type: 'button', id: 'zoom-in', title: 'Zoom in', 'aria-label': 'Zoom in', disabled: this.settings.zoom === ZOOMS.length - 1, onclick: () => this.zoom(1) }, '+'),
          )
        : null,
      el(
        'div',
        { class: 'timeline-actions' },
        el('button', { type: 'button', id: 'clashes-button', class: count ? 'has-clashes' : '', 'aria-expanded': String(this.clashesOpen), onclick: () => {
          this.clashesOpen = !this.clashesOpen;
          this.draw();
          this.head.querySelector('#clashes-button')?.focus();
        } }, count ? `⚠ ${count} ${count === 1 ? 'clash' : 'clashes'}` : 'No clashes'),
        el('button', { type: 'button', id: 'calendar-button', onclick: () => this.calendar() }, 'Calendar…'),
        kind,
        el('button', { type: 'button', id: 'new-event', class: 'primary', onclick: () => this.newEvent(kind?.value ?? data.kinds[0].id) }, icon('plus'), 'New event'),
      ),
    );
  }

  drawClashes() {
    this.clashBox.hidden = !this.clashesOpen;
    if (!this.clashesOpen) return;
    const { open, meant } = this.clashes;
    const { names } = this.data;
    const title = (id) => this.data.events.find((event) => event.id === id)?.title ?? names[id] ?? 'Event';
    const row = (clash, isMeant) =>
      el(
        'li',
        { class: 'clash', dataset: { rule: clash.rule } },
        el('p', {}, clash.text),
        el(
          'div',
          { class: 'clash-actions' },
          clash.events.slice(0, 6).map((id) => el('button', { type: 'button', class: 'clash-open', onclick: () => this.openRecord(id) }, title(id))),
          el('button', { type: 'button', class: 'clash-meant', onclick: () => this.mean(clash.key, !isMeant) }, isMeant ? 'Warn me again' : 'This is meant'),
        ),
      );
    fill(
      this.clashBox,
      open.length ? el('ul', {}, open.map((clash) => row(clash, false))) : el('p', { class: 'quiet-note' }, 'Nothing contradicts itself. Only certain clashes are shown: a missing or rough date is never one.'),
      meant.length ? el('details', { class: 'clashes-meant' }, el('summary', {}, `${meant.length} marked as meant`), el('ul', {}, meant.map((clash) => row(clash, true)))) : null,
    );
  }

  async mean(key, meant, confirmLocked = false) {
    try {
      await this.flush();
      await this.api.meanClash({ key, meant, confirmLocked });
      await this.show();
    } catch (error) {
      if (/^Canon lock/.test(error.message) && !confirmLocked) {
        if (window.confirm('That event is under canon lock. Change it anyway?')) await this.mean(key, meant, true);
        return;
      }
      this.onError(error.message);
    }
  }

  clashing() {
    return new Set(this.clashes.open.flatMap((clash) => clash.events));
  }

  drawMain(events) {
    const scrolled = this.main.querySelector('.timeline-scroll');
    const at = scrolled ? { left: scrolled.scrollLeft, top: scrolled.scrollTop } : null;
    if (!events.length) {
      this.main.replaceChildren(el('div', { class: 'timeline-empty' }, el('p', {}, this.data.events.length ? 'No events match.' : 'No events yet. New event makes one, and a date puts it on the line.')));
      return;
    }
    const ordered = orderEvents(this.data.calendar, events);
    if (this.settings.mode === 'table') this.main.replaceChildren(this.table(ordered));
    else this.main.replaceChildren(...this.line(ordered));
    const next = this.main.querySelector('.timeline-scroll');
    if (next && at) {
      next.scrollLeft = at.left;
      next.scrollTop = at.top;
    }
  }

  eventButton(event, clashing, label) {
    const warned = clashing.has(event.id);
    return el(
      'button',
      {
        type: 'button',
        class: `timeline-event${warned ? ' clashing' : ''}${this.page?.id === event.id ? ' chosen' : ''}`,
        title: label,
        'aria-label': warned ? `${label}. Has a clash.` : label,
        dataset: { id: event.id },
        onclick: () => this.openRecord(event.id),
      },
      warned ? el('span', { class: 'clash-mark', 'aria-hidden': 'true' }, '⚠') : null,
      event.title,
      event.unconfirmed ? el('span', { class: 'unconfirmed' }, 'Not confirmed') : null,
    );
  }

  // The line: eras across the top, then the dates, then a row for each series. Events with no date wait underneath.
  line({ dated, undated }) {
    const { calendar, series } = this.data;
    const width = ZOOMS[this.settings.zoom];
    const clashing = this.clashing();
    const layout = lineColumns(calendar, dated);
    const rows = lanes(series, dated);
    const place = (node, x, span = 1) => {
      node.style.left = `${x * width}px`;
      node.style.width = `${span * width}px`;
      return node;
    };
    const track = (...children) => {
      const node = el('div', { class: 'line-track' }, ...children);
      node.style.width = `${layout.width * width}px`;
      return node;
    };
    const headRow = (className, name, children) => el('div', { class: `line-row ${className}` }, el('span', { class: 'lane-name' }, name), track(...children));
    const byId = new Map(dated.map((event) => [event.id, event]));
    const lane = (row) => {
      const mine = new Set(row.events.map((event) => event.id));
      let end = 0;
      const cells = layout.columns.map((column, at) => {
        const cell = el(
          'div',
          { class: `line-cell${column.broken ? ' after-break' : ''}`, dataset: { column: String(at) } },
          column.events.filter((id) => mine.has(id)).map((id) => this.eventButton(byId.get(id), clashing, `${byId.get(id).title}, ${formatDate(calendar, byId.get(id).when)}${rows.length > 1 ? `, ${row.title}` : ''}`)),
        );
        cell.style.width = `${width}px`;
        cell.style.marginLeft = `${(column.x - end) * width}px`;
        end = column.x + 1;
        return cell;
      });
      return el('div', { class: 'line-row lane', dataset: { lane: row.id } }, el('span', { class: 'lane-name' }, row.title), track(...cells));
    };
    const scroll = el(
      'div',
      {
        class: 'timeline-scroll',
        role: 'group',
        'aria-label': 'Timeline as a line. The arrow keys move between events, and the table lists the same ones.',
        onkeydown: (event) => this.lineKey(event),
        onwheel: (event) => {
          if (!event.ctrlKey) return;
          event.preventDefault();
          this.zoom(event.deltaY < 0 ? 1 : -1);
        },
        onpointerdown: (event) => this.pan(event),
        onfocusin: (event) => {
          if (event.target.classList.contains('timeline-event')) this.rove(event.target);
        },
      },
      headRow('eras', '', layout.eras.map((era) => place(el('span', { class: 'era-band', title: era.name }, el('span', {}, era.name)), era.from, era.to - era.from))),
      headRow('dates', '', [
        ...layout.columns.map((column) => place(el('span', { class: 'date-tick' }, formatDate(calendar, column.date)), column.x)),
        ...layout.columns.filter((column) => column.broken).map((column) => place(el('span', { class: 'break-mark', title: 'How long passed here isn’t known', 'aria-label': 'A gap of unknown length' }, '≈'), column.x - 0.6, 0.6)),
      ]),
      rows.map(lane),
    );
    scroll.style.setProperty('--column', `${width}px`);
    const buttons = [...scroll.querySelectorAll('.timeline-event')];
    const start = buttons.find((button) => button.dataset.id === this.focused) ?? buttons[0];
    for (const button of buttons) button.tabIndex = button === start ? 0 : -1;
    const waiting = undated.length
      ? el(
          'section',
          { class: 'timeline-undated', 'aria-label': 'Events with no date' },
          el('h3', {}, `Undated (${undated.length})`),
          el('div', {}, undated.map((event) => this.eventButton(event, clashing, event.title))),
        )
      : null;
    return [dated.length ? scroll : el('div', { class: 'timeline-empty' }, el('p', {}, 'None of these has a date yet.')), waiting].filter(Boolean);
  }

  rove(button) {
    for (const other of button.closest('.timeline-scroll').querySelectorAll('.timeline-event')) other.tabIndex = -1;
    button.tabIndex = 0;
    this.focused = button.dataset.id;
  }

  lineKey(event) {
    if (event.key === '+' || event.key === '=') return this.zoom(1);
    if (event.key === '-') return this.zoom(-1);
    const from = event.target.closest('.timeline-event');
    if (!from) return null;
    const rows = [...event.currentTarget.querySelectorAll('.line-row.lane')];
    const row = from.closest('.line-row');
    const here = [...row.querySelectorAll('.timeline-event')];
    const at = here.indexOf(from);
    const column = Number(from.parentElement.dataset.column);
    // Up and down go to the nearest date in the row above or below.
    const nearest = (step) => {
      const other = rows[rows.indexOf(row) + step];
      if (!other) return null;
      const away = (button) => Math.abs(Number(button.parentElement.dataset.column) - column);
      return [...other.querySelectorAll('.timeline-event')].sort((a, b) => away(a) - away(b))[0];
    };
    const keys = { ArrowLeft: () => here[at - 1], ArrowRight: () => here[at + 1], Home: () => here[0], End: () => here.at(-1), ArrowUp: () => nearest(-1), ArrowDown: () => nearest(1) };
    if (!keys[event.key]) return null;
    event.preventDefault();
    keys[event.key]()?.focus();
    return null;
  }

  // Dragging the empty line moves along it.
  pan(event) {
    if (event.button !== 0 || event.pointerType !== 'mouse' || event.target.closest('button')) return;
    const scroll = event.currentTarget;
    const from = { x: event.clientX, y: event.clientY, left: scroll.scrollLeft, top: scroll.scrollTop };
    const move = (next) => {
      scroll.scrollLeft = from.left - (next.clientX - from.x);
      scroll.scrollTop = from.top - (next.clientY - from.y);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      scroll.classList.remove('panning');
    };
    scroll.classList.add('panning');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    event.preventDefault();
  }

  // Zooming keeps the middle of what was in view where it was.
  zoom(step) {
    const next = Math.max(0, Math.min(ZOOMS.length - 1, this.settings.zoom + step));
    if (next === this.settings.zoom) return;
    const scroll = this.main.querySelector('.timeline-scroll');
    const middle = scroll ? (scroll.scrollLeft + scroll.clientWidth / 2) / ZOOMS[this.settings.zoom] : 0;
    const active = document.activeElement;
    const keyboard = active?.classList.contains('timeline-event') ? active.dataset.id : null;
    this.save({ zoom: next });
    this.draw();
    const after = this.main.querySelector('.timeline-scroll');
    if (!after) return;
    after.scrollLeft = middle * ZOOMS[next] - after.clientWidth / 2;
    if (keyboard) after.querySelector(`[data-id="${CSS.escape(keyboard)}"]`)?.focus();
    else if (active?.id) this.head.querySelector(`#${active.id}`)?.focus();
  }

  table({ dated, undated }) {
    const { calendar, names, series } = this.data;
    const clashing = this.clashing();
    const seriesName = new Map(series.map((item) => [item.id, item.title || 'Untitled']));
    const text = {
      date: (event) => formatDate(calendar, event.when),
      name: (event) => event.title,
      series: (event) => event.series.map((id) => seriesName.get(id)).filter(Boolean).join(', '),
      where: (event) => event.where.map((id) => names[id]).join(', '),
      who: (event) => event.who.map((id) => names[id]).join(', '),
    };
    const { by, down } = this.settings.sort;
    let rows = [...dated, ...undated];
    if (by !== 'date' && text[by]) rows.sort((a, b) => text[by](a).localeCompare(text[by](b), undefined, { numeric: true }));
    // Backwards in time still leaves the undated at the end.
    if (down) rows = by === 'date' ? [...[...dated].reverse(), ...undated] : rows.reverse();
    const head = (id, label) =>
      el(
        'th',
        { scope: 'col', 'aria-sort': by === id ? (down ? 'descending' : 'ascending') : 'none' },
        el('button', { type: 'button', class: 'sort-head', dataset: { sort: id }, onclick: () => {
          this.save({ sort: { by: id, down: by === id && !down } });
          this.draw();
          this.main.querySelector(`[data-sort="${id}"]`)?.focus();
        } }, label, by === id ? (down ? ' ↓' : ' ↑') : ''),
      );
    return el(
      'div',
      { class: 'timeline-scroll record-table-wrap' },
      el(
        'table',
        { class: 'record-table timeline-table' },
        el('thead', {}, el('tr', {}, head('date', 'Date'), head('name', 'Name'), head('series', 'Series'), head('where', 'Where'), head('who', 'Who'))),
        el(
          'tbody',
          {},
          rows.map((event) =>
            el(
              'tr',
              { class: `record-row${clashing.has(event.id) ? ' clashing' : ''}`, tabindex: '0', dataset: { id: event.id }, onclick: () => this.openRecord(event.id), onkeydown: (key) => {
                if (key.key === 'Enter') this.openRecord(event.id);
              } },
              el('td', {}, event.until ? `${text.date(event) || 'Undated'} to ${formatDate(calendar, event.until)}` : text.date(event) || 'Undated'),
              el('td', { class: 'name-cell' }, clashing.has(event.id) ? el('span', { class: 'clash-mark', title: 'Has a clash', 'aria-label': 'Has a clash' }, '⚠') : null, event.title, event.unconfirmed ? el('span', { class: 'unconfirmed' }, 'Not confirmed') : null),
              el('td', {}, text.series(event)),
              el('td', {}, text.where(event)),
              el('td', {}, text.who(event)),
            )),
        ),
      ),
    );
  }

  // A new event starts with what's being looked at: the series, the place and the person chosen.
  async newEvent(typeId) {
    try {
      await this.flush();
      const types = (await this.api.recordsOverview()).types;
      const type = types.find((item) => item.id === typeId);
      const filters = this.filters();
      const values = {};
      for (const [role, id] of [['series', filters.series], ['where', filters.place], ['who', filters.who]]) {
        if (id && type.roles[role]) values[type.roles[role]] = [id];
      }
      const record = await this.api.createRecord({ typeId, title: 'Untitled', values });
      await this.load();
      await this.openRecord(record.id, { fresh: true });
    } catch (error) {
      this.onError(error.message);
    }
  }

  // An event, or anything it links to, opens beside the timeline.
  async openRecord(id, { fresh = false } = {}) {
    try {
      await this.flush();
      if (!this.page) {
        const host = el('div', { class: 'timeline-record' });
        this.side.replaceChildren(
          el(
            'div',
            { class: 'timeline-side-head' },
            el('button', { type: 'button', id: 'timeline-open-records', onclick: () => this.openInRecords() }, 'Open in Records'),
            el('button', { type: 'button', id: 'timeline-close', class: 'row-action shown', title: 'Close', 'aria-label': 'Close the event', onclick: () => this.close() }, icon('close')),
          ),
          host,
        );
        this.page = new RecordPage(host, {
          api: this.api,
          compact: true,
          onError: this.onError,
          onOpenRecord: (next) => this.openRecord(next),
          onOpenChapter: (chapterId) => this.onOpenChapter(chapterId),
          onSaved: () => this.redrawSoon(),
          onTrashed: () => {
            this.closeRecord();
            this.load().catch((error) => this.onError(error.message));
          },
          onClashes: () => this.redrawSoon(),
        });
      }
      this.side.hidden = false;
      await this.page.open(id, { fresh });
      for (const node of this.main.querySelectorAll('[data-id]')) node.classList.toggle('chosen', node.dataset.id === id);
      // The panel takes room from the line, so what was chosen is brought back into sight.
      this.main.querySelector('.chosen')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch (error) {
      this.onError(error.message);
    }
  }

  // The line is drawn again a moment after typing stops, so it follows a changed date without jumping about.
  redrawSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load().catch((error) => this.onError(error.message)), REDRAW_MS);
  }

  async close() {
    try {
      await this.flush();
      const id = this.page?.id;
      this.closeRecord();
      await this.load();
      this.main.querySelector(`[data-id="${CSS.escape(id ?? '')}"]`)?.focus();
    } catch (error) {
      this.onError(error.message);
    }
  }

  closeRecord() {
    this.page?.destroy();
    this.page = null;
    this.side.replaceChildren();
    this.side.hidden = true;
  }

  async openInRecords() {
    const id = this.page?.id;
    if (!id) return;
    await this.close();
    await this.onOpenInRecords(id);
  }
}
