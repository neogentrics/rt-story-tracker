// The records of one kind, as a table or as cards, with filters, a sort and saved views. A view is only a way of looking:
// it never changes a record, and it's kept with the kind, so it comes back next time.
import { BUILT_IN, FILTER_TESTS, NEEDS_VALUE, TEST_LABELS, applyView, fieldsFor, matches, showValue, withInside } from '../shared/records.js';
import { example } from '../shared/calendar.js';
import { el, fill } from './dom.js';
import { icon } from './icons.js';
import { openRecordPicker } from './record-picker.js';

const DEFAULT_COLUMNS = 5;
const CARD_FIELDS = 4;

// Places open as a tree, everything else as a table.
const plainDraft = (type) => ({ mode: type?.roles?.inside ? 'tree' : 'table', filters: [], sort: { field: '@name', direction: 'up' }, columns: [] });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = (value) => JSON.parse(JSON.stringify(value));

export class RecordBrowser {
  constructor(root, { api, onOpenRecord, onNewRecord, onEditType, onImport, onImportPages, onPrint, onError }) {
    this.api = api;
    this.onOpenRecord = onOpenRecord;
    this.onNewRecord = onNewRecord;
    this.onEditType = onEditType;
    this.onImport = onImport;
    this.onImportPages = onImportPages;
    this.onPrint = onPrint;
    this.onError = onError;
    this.data = null;
    this.viewId = null;
    this.draft = plainDraft();
    this.search = '';
    this.filtersOpen = false;
    this.names = {};
    // The places folded shut in the tree, and the one the keyboard is on.
    this.folded = new Set();
    this.treeAt = null;
    this.root = el('div', { class: 'record-browser' });
    root.replaceChildren(this.root);
  }

  get type() {
    return this.data.type;
  }

  titleOf = (id) => {
    const target = this.data?.targets[id];
    if (target) return target.trashed ? `${target.title} (in the Trash)` : target.title;
    return this.names[id] ?? '';
  };

  async show(typeId, { keepView = false } = {}) {
    const previous = this.data?.type.id;
    // A view with nothing unsaved in it follows what was saved since, as when Claude changes it.
    const untouched = previous === typeId && this.viewId !== null && same(this.draft, this.baseline());
    this.data = await this.api.listRecords(typeId);
    if (!keepView || previous !== typeId) {
      this.viewId = null;
      this.draft = plainDraft(this.data.type);
      this.search = '';
      this.filtersOpen = false;
    } else if (untouched && this.savedView()) {
      this.draft = copy(this.baseline());
    }
    this.render();
  }

  async refresh() {
    if (this.data) await this.show(this.data.type.id, { keepView: true });
  }

  savedView() {
    return this.type.views.find((view) => view.id === this.viewId) ?? null;
  }

  // What the draft is compared with, to know if it has changed.
  baseline() {
    const view = this.savedView();
    return view ? { mode: view.mode, filters: view.filters, sort: view.sort, columns: view.columns } : plainDraft(this.type);
  }

  chooseView(id) {
    this.viewId = id;
    const view = this.savedView();
    this.draft = view ? copy({ mode: view.mode, filters: view.filters, sort: view.sort, columns: view.columns }) : plainDraft(this.type);
    this.render();
  }

  visibleColumns() {
    const wanted = this.draft.columns.map((id) => this.type.fields.find((field) => field.id === id)).filter(Boolean);
    if (wanted.length) return wanted;
    // A list of sources shows who wrote each, when it was read and what it's about, not the long web address.
    if (this.type.purpose === 'research') {
      const useful = ['author', 'category', 'read', 'tags'].map((part) => this.type.fields.find((field) => field.id === this.type.parts[part])).filter(Boolean);
      if (useful.length) return useful;
    }
    return this.type.fields.filter((field) => field.kind !== 'longtext').slice(0, DEFAULT_COLUMNS);
  }

  shown() {
    const found = applyView(this.draft, [...this.data.records], this.type, this.titleOf, this.data.calendar);
    return found.filter((record) => matches(this.search, record, this.type, this.titleOf, this.data.calendar));
  }

  render() {
    const { type } = this.data;
    const records = this.shown();
    this.count = el('span', { class: 'browser-count', role: 'status' }, this.countText(records));
    fill(
      this.root,
      el(
        'header',
        { class: 'browser-head' },
        el('h2', {}, type.title),
        this.count,
        el(
          'div',
          { class: 'browser-actions' },
          this.onPrint ? el('button', { id: 'print-records-button', onclick: () => this.onPrint(type, this.shown().map((record) => record.id)) }, icon('print'), 'Print') : null,
          this.onImport ? el('button', { id: 'import-records', onclick: () => this.onImport(type) }, icon('import'), 'Bring in') : null,
          this.onImportPages && type.purpose === 'lore' ? el('button', { id: 'import-pages', onclick: () => this.onImportPages() }, icon('import'), 'Folder of pages') : null,
          el('button', { id: 'edit-type', onclick: () => this.onEditType(type) }, icon('pencil'), 'Edit type'),
          el('button', { id: 'new-record', class: 'primary', onclick: () => this.onNewRecord(type) }, icon('plus'), `New ${type.title.toLowerCase()}`),
        ),
      ),
      this.viewTabs(),
      this.controls(),
      this.filtersOpen ? this.filterPanel() : null,
      this.body(records),
    );
  }

  // A saved view can ask for a tree after the kind has stopped being places, so that falls back to the table.
  mode() {
    return this.draft.mode === 'tree' && !this.type.roles?.inside ? 'table' : this.draft.mode;
  }

  body(records) {
    const mode = this.mode();
    return mode === 'tree' ? this.tree(records) : mode === 'cards' ? this.cards(records) : this.table(records);
  }

  countText(records) {
    const total = this.data.records.length;
    return records.length === total ? `${total} ${total === 1 ? 'record' : 'records'}` : `${records.length} of ${total}`;
  }

  // Redraws only the records, so typing in the search box keeps the cursor where it is.
  drawRecords() {
    const records = this.shown();
    this.count.textContent = this.countText(records);
    this.root.querySelector('.record-table-wrap, .record-cards, .record-tree-wrap, .browser-empty')?.replaceWith(this.body(records));
  }

  viewTabs() {
    const dirty = !same(this.draft, this.baseline());
    const saved = this.savedView();
    const tab = (view) =>
      el(
        'button',
        { class: `view-tab${view.id === this.viewId ? ' active' : ''}`, 'aria-pressed': String(view.id === this.viewId), onclick: () => this.chooseView(view.id) },
        view.name,
      );
    const name = el('input', { type: 'text', class: 'view-name', placeholder: 'Name this view', maxlength: '200', 'aria-label': 'Name for the new view', hidden: true });
    const saveNew = el('button', { class: 'view-save-new', onclick: () => {
      if (name.hidden) {
        name.hidden = false;
        name.focus();
      } else {
        this.saveView(name.value, null);
      }
    } }, icon('plus'), 'Save as a view');
    name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.saveView(name.value, null);
      if (event.key === 'Escape') name.hidden = true;
    });
    return el(
      'div',
      { class: 'view-tabs', role: 'toolbar', 'aria-label': 'Views' },
      el('button', { class: `view-tab${this.viewId === null ? ' active' : ''}`, 'aria-pressed': String(this.viewId === null), onclick: () => this.chooseView(null) }, 'All'),
      this.type.views.map(tab),
      el('span', { class: 'view-spacer' }),
      dirty && saved ? el('button', { class: 'view-save', onclick: () => this.saveView(saved.name, saved.id) }, `Save changes to “${saved.name}”`) : null,
      dirty && saved ? el('button', { class: 'view-revert', onclick: () => this.chooseView(this.viewId) }, 'Undo changes') : null,
      dirty || !this.viewId ? name : null,
      dirty || !this.viewId ? saveNew : null,
      saved && !dirty ? el('button', { class: 'view-delete', onclick: () => this.deleteView(saved) }, icon('trash'), 'Delete this view') : null,
    );
  }

  controls() {
    const fields = fieldsFor(this.type);
    const sortField = el('select', { 'aria-label': 'Sort by' }, fields.filter((field) => field.id !== '@number' || this.type.numbering).map((field) => el('option', { value: field.id }, field.name)));
    sortField.value = this.draft.sort.field;
    sortField.addEventListener('change', () => this.setDraft({ sort: { ...this.draft.sort, field: sortField.value } }));
    const direction = el(
      'button',
      {
        class: 'sort-direction',
        title: this.draft.sort.direction === 'up' ? 'Smallest first' : 'Largest first',
        'aria-label': this.draft.sort.direction === 'up' ? 'Smallest first. Change to largest first.' : 'Largest first. Change to smallest first.',
        onclick: () => this.setDraft({ sort: { ...this.draft.sort, direction: this.draft.sort.direction === 'up' ? 'down' : 'up' } }),
      },
      this.draft.sort.direction === 'up' ? '↑' : '↓',
    );
    const search = el('input', { type: 'search', class: 'browser-search', placeholder: 'Search these records…', 'aria-label': 'Search these records', value: this.search });
    search.addEventListener('input', () => {
      this.search = search.value;
      this.drawRecords();
    });
    const columns = el(
      'details',
      { class: 'column-picker' },
      el('summary', {}, 'Columns'),
      el(
        'div',
        { class: 'column-menu' },
        this.type.fields.map((field) => {
          const box = el('input', { type: 'checkbox' });
          box.checked = this.visibleColumns().includes(field);
          box.addEventListener('change', () => {
            const current = this.visibleColumns().map((item) => item.id);
            const next = box.checked ? [...current, field.id] : current.filter((id) => id !== field.id);
            this.setDraft({ columns: this.type.fields.map((item) => item.id).filter((id) => next.includes(id)) }, { keepOpen: true });
          });
          return el('label', { class: 'check' }, box, field.name);
        }),
      ),
    );
    const mode = (name, label) =>
      el('button', { class: `mode-button${this.mode() === name ? ' active' : ''}`, 'aria-pressed': String(this.mode() === name), onclick: () => this.setDraft({ mode: name }) }, label);
    return el(
      'div',
      { class: 'browser-controls' },
      search,
      el('button', { class: `filter-toggle${this.draft.filters.length ? ' active' : ''}`, 'aria-expanded': String(this.filtersOpen), onclick: () => {
        this.filtersOpen = !this.filtersOpen;
        this.render();
      } }, 'Filter', this.draft.filters.length ? el('span', { class: 'badge' }, String(this.draft.filters.length)) : null),
      el('label', { class: 'sort-box' }, 'Sort ', sortField),
      direction,
      this.mode() === 'table' ? columns : null,
      el('span', { class: 'view-spacer' }),
      el('div', { class: 'mode-toggle', role: 'group', 'aria-label': 'Show as' }, this.type.roles?.inside ? mode('tree', 'Tree') : null, mode('table', 'Table'), mode('cards', 'Cards')),
    );
  }

  setDraft(changes) {
    this.draft = { ...this.draft, ...changes };
    this.render();
  }

  // Filters

  filterPanel() {
    const fields = fieldsFor(this.type).filter((field) => field.id !== '@number' || this.type.numbering);
    const rows = this.draft.filters.map((filter, at) => this.filterRow(filter, at, fields));
    return el(
      'div',
      { class: 'filter-panel', role: 'group', 'aria-label': 'Filters' },
      rows.length ? rows : el('p', { class: 'quiet-note' }, 'No filters. Every record is shown.'),
      el('button', {
        class: 'add-filter',
        onclick: () => {
          const first = fields[0];
          this.setDraft({ filters: [...this.draft.filters, { field: first.id, test: FILTER_TESTS[first.kind][0], value: '' }] });
        },
      }, icon('plus'), 'Add a filter'),
    );
  }

  filterRow(filter, at, fields) {
    const field = fields.find((item) => item.id === filter.field) ?? fields[0];
    const update = (changes, redraw = true) => {
      const filters = this.draft.filters.map((item, place) => (place === at ? { ...item, ...changes } : item));
      if (redraw) this.setDraft({ filters });
      else {
        this.draft = { ...this.draft, filters };
        this.drawRecords();
        this.refreshTabsOnly();
      }
    };
    const fieldPick = el('select', { 'aria-label': 'Field' }, fields.map((item) => el('option', { value: item.id }, item.name)));
    fieldPick.value = field.id;
    fieldPick.addEventListener('change', () => {
      const next = fields.find((item) => item.id === fieldPick.value);
      update({ field: next.id, test: FILTER_TESTS[next.kind][0], value: '' });
    });
    const testPick = el('select', { 'aria-label': 'Test' }, FILTER_TESTS[field.kind].map((test) => el('option', { value: test }, TEST_LABELS[test])));
    testPick.value = filter.test;
    testPick.addEventListener('change', () => update({ test: testPick.value }));
    return el(
      'div',
      { class: 'filter-row' },
      fieldPick,
      testPick,
      NEEDS_VALUE.has(filter.test) ? this.valueControl(field, filter, update) : null,
      el('button', { class: 'row-action shown', title: 'Remove this filter', 'aria-label': 'Remove this filter', onclick: () => this.setDraft({ filters: this.draft.filters.filter((_, place) => place !== at) }) }, icon('close')),
    );
  }

  valueControl(field, filter, update) {
    if (field.kind === 'choice') {
      const select = el('select', { 'aria-label': 'Value' }, el('option', { value: '' }, '—'), (field.options ?? []).map((option) => el('option', { value: option }, option)));
      select.value = filter.value ?? '';
      select.addEventListener('change', () => update({ value: select.value }, false));
      return select;
    }
    if (field.kind === 'series') {
      const select = el('select', { 'aria-label': 'Value' }, el('option', { value: '' }, '—'), Object.entries(this.data.targets).filter(([id]) => this.data.records.some((record) => record.values[field.id]?.includes(id))).map(([id, target]) => el('option', { value: id }, target.title)));
      select.value = filter.value ?? '';
      select.addEventListener('change', () => update({ value: select.value }, false));
      return select;
    }
    if (field.kind === 'link') {
      const button = el('button', { class: 'filter-record' }, filter.value ? this.nameFor(filter.value) : 'Choose a record…');
      button.addEventListener('click', () =>
        openRecordPicker({
          api: this.api,
          anchor: button,
          typeId: field.to ?? null,
          onError: this.onError,
          onPick: (entry) => {
            this.names[entry.id] = entry.title;
            update({ value: entry.id });
          },
        }));
      return button;
    }
    const input = el('input', { type: field.kind === 'number' ? 'number' : 'text', 'aria-label': 'Value', value: filter.value ?? '', placeholder: field.kind === 'storydate' ? example(this.data.calendar) : field.kind === 'date' ? '2019 or 2019-03-05' : null });
    input.addEventListener('input', () => update({ value: input.value }, false));
    return input;
  }

  nameFor(id) {
    const known = this.titleOf(id);
    if (known) return known;
    this.api.getRecord(id).then(({ record }) => {
      this.names[id] = record.title;
      if (this.filtersOpen) this.render();
    }).catch(() => {});
    return 'A record';
  }

  // The tabs say whether the draft has changed, which typing a filter value can change without a full redraw.
  refreshTabsOnly() {
    this.root.querySelector('.view-tabs')?.replaceWith(this.viewTabs());
  }

  async saveView(name, id) {
    try {
      const trimmed = name.trim();
      if (!trimmed) {
        this.onError('Give the view a name first.');
        return;
      }
      const view = { ...copy(this.draft), name: trimmed, ...(id ? { id } : {}) };
      const views = id ? this.type.views.map((item) => (item.id === id ? view : item)) : [...this.type.views, view];
      const saved = await this.api.saveRecordType({ id: this.type.id, views });
      this.data.type = saved;
      this.viewId = id ?? saved.views.at(-1).id;
      this.chooseView(this.viewId);
    } catch (error) {
      this.onError(error.message);
    }
  }

  async deleteView(view) {
    try {
      this.data.type = await this.api.saveRecordType({ id: this.type.id, views: this.type.views.filter((item) => item.id !== view.id) });
      this.chooseView(null);
    } catch (error) {
      this.onError(error.message);
    }
  }

  // Records

  empty() {
    const none = this.data.records.length === 0;
    return el(
      'div',
      { class: 'browser-empty' },
      el('p', {}, none ? `No ${this.type.title.toLowerCase()} records yet.` : 'Nothing matches.'),
      none ? el('button', { class: 'primary', onclick: () => this.onNewRecord(this.type) }, icon('plus'), `New ${this.type.title.toLowerCase()}`) : null,
    );
  }

  cell(field, record) {
    const raw = field.id === '@name' ? record.title : field.id === '@number' ? record.label : field.id === '@updated' ? record.updatedAt?.slice(0, 10) : record.values[field.id];
    if (field.kind === 'link' && Array.isArray(raw)) {
      return raw.map((id) => el('span', { class: 'chip small' }, this.titleOf(id) || '…'));
    }
    return field.id === '@number' ? raw : showValue(field, raw, this.titleOf, this.data.calendar);
  }

  // Places, each under the one it's inside. A search or a filter keeps the places above a match, so it can be found. A place
  // whose parent is in the Trash shows at the top.
  tree(records) {
    if (!records.length) return this.empty();
    const field = this.type.roles.inside;
    const all = new Map(this.data.records.map((record) => [record.id, record]));
    const above = (record) => all.get(record.values[field]?.[0]);
    const matched = new Set(records.map((record) => record.id));
    const wanted = new Set();
    for (const record of records) for (let at = record; at && !wanted.has(at.id); at = above(at)) wanted.add(at.id);
    const children = new Map();
    // In the order the sort chose: matches first as they came, then the ones only shown to hold them.
    const ordered = [...records, ...this.data.records.filter((record) => wanted.has(record.id) && !matched.has(record.id))];
    for (const record of ordered) {
      const parent = above(record)?.id ?? null;
      children.set(parent, [...(children.get(parent) ?? []), record]);
    }
    const searching = Boolean(this.search || this.draft.filters.length);
    const drawn = new Set();
    const branch = (record, level) => {
      if (drawn.has(record.id)) return null;
      drawn.add(record.id);
      const kids = children.get(record.id) ?? [];
      const open = searching || !this.folded.has(record.id);
      const parent = above(record);
      const move = el('button', { type: 'button', class: 'tree-move', 'aria-label': `Move ${record.title}`, onclick: (event) => {
        event.stopPropagation();
        this.pickPlace(record, move);
      } }, 'Move…');
      const row = el(
        'div',
        {
          class: `tree-row${matched.has(record.id) ? '' : ' only-above'}`,
          draggable: 'true',
          onclick: () => this.onOpenRecord(record.id),
          ondragstart: (event) => {
            event.dataTransfer.setData('text/rtst-place', record.id);
            event.dataTransfer.effectAllowed = 'move';
          },
          ondragover: (event) => {
            if (!event.dataTransfer.types.includes('text/rtst-place')) return;
            event.preventDefault();
            event.stopPropagation();
            row.classList.add('drop-here');
          },
          ondragleave: () => row.classList.remove('drop-here'),
          ondrop: (event) => {
            event.preventDefault();
            event.stopPropagation();
            row.classList.remove('drop-here');
            const id = event.dataTransfer.getData('text/rtst-place');
            if (id && id !== record.id) this.movePlace(id, record.id);
          },
        },
        kids.length
          ? el('button', { type: 'button', class: 'tree-fold', tabindex: '-1', 'aria-label': `${open ? 'Fold' : 'Unfold'} ${record.title}`, onclick: (event) => {
              event.stopPropagation();
              this.fold(record.id, open);
            } }, open ? '▾' : '▸')
          : el('span', { class: 'tree-fold', 'aria-hidden': 'true' }),
        el('span', { class: 'tree-name' }, record.title || 'Untitled'),
        record.unconfirmed ? el('span', { class: 'unconfirmed' }, 'Not confirmed') : null,
        el('span', { class: 'tree-note' }, this.visibleColumns().filter((one) => one.id !== field && one.kind !== 'longtext').slice(0, 2).map((one) => showValue(one, record.values[one.id], this.titleOf, this.data.calendar)).filter(Boolean).join(' · ')),
        move,
      );
      return el(
        'li',
        {
          role: 'treeitem',
          class: 'tree-item',
          tabindex: '-1',
          'aria-level': String(level),
          'aria-expanded': kids.length ? String(open) : null,
          'aria-label': record.title || 'Untitled',
          dataset: { id: record.id, parent: parent?.id ?? '' },
          onkeydown: (event) => this.treeKey(event, record, kids, open),
          onfocus: (event) => {
            event.stopPropagation();
            this.treeAt = record.id;
          },
        },
        row,
        kids.length && open ? el('ul', { role: 'group' }, kids.map((kid) => branch(kid, level + 1))) : null,
      );
    };
    const items = (children.get(null) ?? []).map((record) => branch(record, 1));
    // Anything in a loop (only possible in a damaged file) is still shown.
    for (const record of ordered) if (!drawn.has(record.id) && !this.isFoldedAway(record, above)) items.push(branch(record, 1));
    const list = el('ul', { class: 'record-tree', role: 'tree', 'aria-label': this.type.title }, items);
    const first = list.querySelector(`[data-id="${CSS.escape(this.treeAt ?? '')}"]`) ?? list.querySelector('[role="treeitem"]');
    if (first) first.tabIndex = 0;
    const wrap = el(
      'div',
      {
        class: 'record-tree-wrap',
        ondragover: (event) => {
          if (event.dataTransfer.types.includes('text/rtst-place')) event.preventDefault();
        },
        ondrop: (event) => {
          event.preventDefault();
          const id = event.dataTransfer.getData('text/rtst-place');
          if (id) this.movePlace(id, null);
        },
      },
      list,
      el('p', { class: 'quiet-note' }, `Drag a ${this.type.purpose === 'lore' ? 'page' : 'place'} onto another to put it inside, or onto the space below to bring it to the top. Move… does the same from the keyboard.`),
    );
    return wrap;
  }

  isFoldedAway(record, above) {
    const seen = new Set();
    for (let at = above(record); at && !seen.has(at.id); at = above(at)) {
      if (this.folded.has(at.id)) return true;
      seen.add(at.id);
    }
    return false;
  }

  fold(id, shut) {
    if (shut) this.folded.add(id);
    else this.folded.delete(id);
    this.treeAt = id;
    this.drawRecords();
    this.focusPlace(id);
  }

  focusPlace(id) {
    const items = [...this.root.querySelectorAll('.record-tree [role="treeitem"]')];
    const next = items.find((item) => item.dataset.id === id);
    if (!next) return;
    for (const item of items) item.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  }

  treeKey(event, record, kids, open) {
    // A key pressed on a button inside the row belongs to the button.
    if (event.target !== event.currentTarget) return;
    const items = [...this.root.querySelectorAll('.record-tree [role="treeitem"]')];
    const at = items.indexOf(event.currentTarget);
    const go = (item) => item && this.focusPlace(item.dataset.id);
    const keys = {
      ArrowDown: () => go(items[at + 1]),
      ArrowUp: () => go(items[at - 1]),
      Home: () => go(items[0]),
      End: () => go(items.at(-1)),
      ArrowRight: () => (kids.length && !open ? this.fold(record.id, false) : kids.length ? go(items[at + 1]) : null),
      ArrowLeft: () => (kids.length && open ? this.fold(record.id, true) : this.focusPlace(event.currentTarget.dataset.parent)),
      Enter: () => this.onOpenRecord(record.id),
    };
    if (!keys[event.key]) return;
    event.preventDefault();
    event.stopPropagation();
    keys[event.key]();
  }

  pickPlace(record, anchor) {
    const field = this.type.roles.inside;
    // A place can't go into itself or anything inside it, so those aren't offered.
    const within = withInside(record.id, this.data.records.map((one) => one.id), (id) => this.data.records.find((one) => one.id === id)?.values[field]?.[0]);
    openRecordPicker({
      api: this.api,
      anchor,
      typeId: this.type.id,
      typeTitle: this.type.title,
      exclude: [...within],
      none: record.values[field] ? 'At the top level' : '',
      onError: this.onError,
      onPick: (entry) => this.movePlace(record.id, entry?.id ?? null),
    });
  }

  async movePlace(id, inside, confirmLocked = false) {
    const record = this.data.records.find((one) => one.id === id);
    try {
      if (!record || (record.values[this.type.roles.inside]?.[0] ?? null) === inside) return;
      await this.api.movePlace({ id, inside, confirmLocked });
      if (inside) this.folded.delete(inside);
      this.treeAt = id;
      await this.refresh();
      this.focusPlace(id);
    } catch (error) {
      if (/^Canon lock/.test(error.message) && !confirmLocked) {
        if (window.confirm(`“${record.title}” is under canon lock. Move it anyway?`)) await this.movePlace(id, inside, true);
        return;
      }
      this.onError(error.message);
    }
  }

  table(records) {
    if (!records.length) return this.empty();
    const columns = this.visibleColumns();
    const heads = [
      ...(this.type.numbering ? [BUILT_IN[1]] : []),
      BUILT_IN[0],
      ...columns,
    ];
    const head = (field) => {
      const sorted = this.draft.sort.field === field.id;
      return el(
        'th',
        { scope: 'col', 'aria-sort': sorted ? (this.draft.sort.direction === 'up' ? 'ascending' : 'descending') : 'none' },
        el(
          'button',
          {
            class: 'sort-head',
            onclick: () => this.setDraft({ sort: { field: field.id, direction: sorted && this.draft.sort.direction === 'up' ? 'down' : 'up' } }),
          },
          field.name,
          sorted ? (this.draft.sort.direction === 'up' ? ' ↑' : ' ↓') : '',
        ),
      );
    };
    return el(
      'div',
      { class: 'record-table-wrap' },
      el(
        'table',
        { class: 'record-table' },
        el('thead', {}, el('tr', {}, heads.map(head))),
        el(
          'tbody',
          {},
          records.map((record) =>
            el(
              'tr',
              { class: 'record-row', tabindex: '0', dataset: { id: record.id }, onclick: () => this.onOpenRecord(record.id), onkeydown: (event) => {
                if (event.key === 'Enter') this.onOpenRecord(record.id);
              } },
              heads.map((field) => el('td', { class: field.id === '@name' ? 'name-cell' : '' }, this.cell(field, record), field.id === '@name' && record.unconfirmed ? el('span', { class: 'unconfirmed' }, 'Not confirmed') : null)),
            )),
        ),
      ),
    );
  }

  cards(records) {
    if (!records.length) return this.empty();
    const shown = this.visibleColumns().filter((field) => field.kind !== 'longtext').slice(0, CARD_FIELDS);
    return el(
      'div',
      { class: 'record-cards' },
      records.map((record) =>
        el(
          'button',
          { class: 'record-card', dataset: { id: record.id }, onclick: () => this.onOpenRecord(record.id) },
          el('span', { class: 'card-title' }, record.title || 'Untitled'),
          record.unconfirmed ? el('span', { class: 'unconfirmed' }, 'Not confirmed') : null,
          record.label ? el('span', { class: 'card-number' }, record.label) : null,
          el(
            'dl',
            {},
            shown.flatMap((field) => {
              const text = showValue(field, record.values[field.id], this.titleOf, this.data.calendar);
              return text ? [el('dt', {}, field.name), el('dd', {}, text)] : [];
            }),
          ),
        )),
    );
  }
}
