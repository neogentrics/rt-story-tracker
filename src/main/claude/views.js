'use strict';
// The saved views of a list of records, and record numbers, for Claude (issue 152). A view can be made and changed, never taken away. A
// field that's for the writer alone is never named, and a view that sorts or filters by one is left to them, because the list it gives
// would say what's in it.
const { BUILT_IN, FILTER_TESTS, applyView, formatNumber, parseRecord, parseType } = require('../../shared/records');
const { ToolError } = require('./text');

const SHOWS = ['table', 'cards', 'tree'];
const VALUELESS = ['filled', 'empty', 'yes', 'no'];
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

function createViews({ gate, tell, titleOf, kindOf, partsOf, live, forClaude, seriesAndBooks, calendarOf, most }) {
  const usable = (type) => [...BUILT_IN, ...type.fields.filter((field) => forClaude(type, field))];
  // Whether a view leans on a field Claude may not see.
  const theirs = (type, view) => [view.sort?.field, ...view.filters.map((filter) => filter.field)]
    .some((id) => type.fields.some((field) => field.id === id && !forClaude(type, field)));
  const nameOf = (project) => (id) => live(project, id)?.title ?? '';

  function shownView(project, type, view) {
    const fields = usable(type);
    const fieldFor = (id) => fields.find((field) => field.id === id);
    const value = (field, given) => (field.kind === 'link' || field.kind === 'series' ? { value: nameOf(project)(given), value_id: given } : { value: given });
    return {
      name: view.name,
      shows_as: view.mode,
      filters: view.filters.filter((filter) => fieldFor(filter.field)).map((filter) => {
        const field = fieldFor(filter.field);
        return { field: field.name, test: filter.test, ...(filter.value === undefined ? {} : value(field, filter.value)) };
      }),
      sort: { field: fieldFor(view.sort.field)?.name ?? 'Name', direction: view.sort.direction },
      columns: view.columns.map((id) => fieldFor(id)?.name).filter(Boolean),
      ...(theirs(type, view) ? { the_writers: 'It sorts or filters by something that’s for the writer alone, so its records aren’t listed and it’s theirs to change.' } : {}),
    };
  }

  function fieldCalled(type, wanted) {
    const fields = usable(type);
    const found = fields.find((field) => field.id === wanted || same(field.name, wanted));
    if (!found) throw new ToolError(`There’s no field called “${wanted}”. A view can use: ${fields.map((field) => field.name).join(', ')}.`);
    return found;
  }

  function filterFrom(project, type, given) {
    const field = fieldCalled(type, given?.field);
    const tests = FILTER_TESTS[field.kind];
    if (!tests.includes(given.test)) throw new ToolError(`“${field.name}” can be tested with: ${tests.join(', ')}.`);
    if (VALUELESS.includes(given.test)) return { field: field.id, test: given.test };
    if (given.value === undefined || given.value === null || given.value === '') throw new ToolError(`“${field.name} ${given.test}” needs a value.`);
    let value = String(given.value).trim();
    if (field.kind === 'choice') {
      const option = field.options.find((one) => same(one, value));
      if (!option) throw new ToolError(`${field.name} is one of: ${field.options.join(', ')}.`);
      value = option;
    }
    if (field.kind === 'series') {
      const known = seriesAndBooks(project);
      const found = known.find((node) => node.id === value || same(node.title, value));
      if (!found) throw new ToolError(`${field.name} is one of the project’s series and books: ${known.map((node) => node.title).join(', ')}.`);
      value = found.id;
    }
    if (field.kind === 'link' && !live(project, value, 'record')) throw new ToolError(`${field.name} links to records. Give a record’s id.`);
    if (field.kind === 'number' && !Number.isFinite(Number(value))) throw new ToolError(`${field.name} is a number.`);
    return { field: field.id, test: given.test, value };
  }

  const reading = {
    get_views({ kind_id: kindId, view: wanted }) {
      const { project } = gate();
      const item = kindOf(project, kindId);
      const type = parseType(item.details);
      if (wanted === undefined) return { kind: item.title, views: type.views.map((view) => shownView(project, type, view)) };
      const view = type.views.find((one) => same(one.name, wanted));
      if (!view) throw new ToolError(`“${item.title}” has no view called “${wanted}”. get_views without a view lists them.`);
      if (theirs(type, view)) return { kind: item.title, view: shownView(project, type, view) };
      const rows = project.recordRows(item.id).map((row) => ({ id: row.id, title: row.title, updatedAt: row.updatedAt, ...parseRecord(row.details) }));
      const found = applyView(view, rows, type, nameOf(project), calendarOf(project));
      return {
        kind: item.title,
        view: shownView(project, type, view),
        records: found.slice(0, most).map((record) => {
          const number = formatNumber(type.numbering, record.number);
          return { id: record.id, name: record.title, ...(number ? { number } : {}) };
        }),
        ...(found.length > most ? { not_listed: found.length - most } : {}),
      };
    },
  };

  const writing = {
    save_view({ kind_id: kindId, name, new_name: renamed, shows_as: mode, filters, sort, columns }) {
      const { project, workspace } = gate('write');
      const item = kindOf(project, kindId);
      const type = parseType(item.details);
      const had = type.views.find((view) => same(view.name, name));
      if (had && theirs(type, had)) throw new ToolError('That view sorts or filters by something that’s for the writer alone, so it’s theirs to change.');
      const called = titleOf(renamed ?? had?.name ?? name, 'name');
      if (type.views.some((view) => view !== had && same(view.name, called))) throw new ToolError(`There’s already a view called “${called}”.`);
      if (mode !== undefined && !SHOWS.includes(mode)) throw new ToolError(`shows_as is one of: ${SHOWS.join(', ')}.`);
      if (mode === 'tree' && !type.roles?.inside) throw new ToolError('Only a kind whose records sit inside one another, such as places, can show as a tree.');
      for (const [what, given] of [['filters', filters], ['columns', columns]]) if (given !== undefined && !Array.isArray(given)) throw new ToolError(`${what} is a list.`);
      const view = { ...(had ?? { mode: 'table', filters: [], sort: { field: '@name', direction: 'up' }, columns: [] }), name: called };
      if (mode !== undefined) view.mode = mode;
      if (filters !== undefined) view.filters = filters.map((filter) => filterFrom(project, type, filter));
      if (sort !== undefined) view.sort = { field: fieldCalled(type, sort?.field).id, direction: sort.direction === 'down' ? 'down' : 'up' };
      if (columns !== undefined) {
        const hidden = view.columns.filter((id) => type.fields.some((field) => field.id === id && !forClaude(type, field)));
        view.columns = [...columns.map((wanted) => fieldCalled(type, wanted)).filter((field) => !field.id.startsWith('@')).map((field) => field.id), ...hidden];
      }
      const saved = workspace.records.saveType({ id: item.id, views: had ? type.views.map((one) => (one.id === had.id ? view : one)) : [...type.views, view] });
      tell({ records: true, outline: project.outline(), notice: `Claude saved the view “${called}” of ${saved.title}.` });
      return { outcome: had ? 'changed' : 'added', view: shownView(project, type, saved.views.find((one) => one.name === called)) };
    },

    number_record({ record_id: id, range, number }) {
      const { project, workspace } = gate('write');
      const { item, type, typeItem, kept } = partsOf(project, id);
      if (kept.locked) throw new ToolError('That record is under canon lock, so its number is the writer’s to change.');
      if ((range === undefined) === (number === undefined)) throw new ToolError('Give either a range’s name or a number.');
      let wanted = number;
      if (range !== undefined) {
        const found = type.numbering?.ranges.find((one) => same(one.name, range));
        if (!found) throw new ToolError(`“${typeItem.title}” has no number range called “${range}”. change_kind sets ranges up.`);
        if (kept.number !== null && kept.number >= found.from && kept.number <= found.to) throw new ToolError(`It already has a number in that range: ${formatNumber(type.numbering, kept.number)}.`);
        wanted = workspace.records.nextNumber({ typeId: typeItem.id, rangeId: found.id }).number;
        if (wanted === null) throw new ToolError(`Every number in “${found.name}” is taken.`);
      }
      if (!Number.isInteger(wanted) || wanted < 0) throw new ToolError('A number is a whole number.');
      if (!type.numbering) throw new ToolError(`“${typeItem.title}” records aren’t numbered. change_kind turns numbers on.`);
      workspace.records.save({ id: item.id, number: wanted });
      tell({ itemId: item.id, records: true, notice: `Claude numbered the record “${item.title}”.` });
      return { outcome: 'numbered', before: formatNumber(type.numbering, kept.number) || null, after: formatNumber(type.numbering, wanted) };
    },
  };

  return { reading, writing };
}

module.exports = { createViews };
