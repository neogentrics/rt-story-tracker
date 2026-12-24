'use strict';
// Bringing records in from files. A spreadsheet (CSV) gives one record per row. A Markdown file gives one record, with
// its name from the title and any “Label: value” lines going to the fields they're named for. Nothing is written until
// the author has seen what goes where, and it all lands in one step, so a failure leaves the project as it was.
const fs = require('node:fs');
const path = require('node:path');
const { formatNumber, isDate, likelyField, parseRecord, parseType, readNumber, writeRecord, ROLES } = require('../shared/records');
const { formatDate, parseDate } = require('../shared/calendar');
const { clashesFor } = require('../shared/timeline');
const { markdownToBlocks } = require('./import/formats');
const { databases, filesUnder, pagesFor, pairPages, parseRelation, readPage } = require('./notion-export');

const MAX_FILES = 2000;
const MAX_ROWS = 3000;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_LABELS = 60;
const MAX_PROBLEMS = 200;
// The report that can be copied lists everything, up to this.
const MAX_REPORT = 20000;
const EXTENSIONS = { '.csv': 'csv', '.tsv': 'csv', '.md': 'markdown', '.markdown': 'markdown', '.txt': 'markdown' };

const SKIP = '@skip';
const NAME = '@name';
const NUMBER = '@number';
const NEW = '@new';
// "@new:storydate" and the like say what sort of field to make. Plain "@new" goes by what's in the column.
const NEW_KINDS = ['storydate', 'series', 'link'];
const isNew = (target) => target === NEW || NEW_KINDS.some((kind) => target === `${NEW}:${kind}`);

// What a new kind's records can be to the timeline, and the parts its columns can fill for each.
const SORT_ROLES = {
  none: [],
  events: ['when', 'until', 'after', 'where', 'who', 'series'],
  places: ['inside', 'founded', 'destroyed'],
  lives: ['born', 'died'],
};

function decode(bytes) {
  const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start));
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// A spreadsheet, as rows of cells. Quotes can hold commas and line breaks, and a doubled quote is one quote.
function parseCsv(text, delimiter) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (quoted) {
      if (char === '"' && text[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[at + 1] === '\n') at += 1;
      row.push(cell);
      cell = '';
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== '')) rows.push(row);
  return rows;
}

function guessDelimiter(text) {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const counts = [',', ';', '\t'].map((mark) => [mark, first.split(mark).length]);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

// Markdown

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const BOLD_LABEL = /^\s*(?:[-*+]\s+)?(?:\*\*|__)([^*_:\n]{1,40}?):?(?:\*\*|__):?[ \t]*(.*)$/;
const PLAIN_LABEL = /^\s*(?:[-*+]\s+)?([A-Za-z][^:\n|#*_[\]]{0,39}):[ \t]+(.+)$/;
const TABLE_LABEL = /^\|\s*([^|\n]{1,40}?)\s*\|\s*([^|\n]+?)\s*\|\s*$/;

function frontMatter(text) {
  const match = FRONT_MATTER.exec(text);
  if (!match) return { labels: [], body: text };
  const labels = [];
  const lines = match[1].split(/\r?\n/);
  for (let at = 0; at < lines.length; at += 1) {
    const pair = /^([A-Za-z][\w .-]{0,39}):\s*(.*)$/.exec(lines[at]);
    if (!pair) continue;
    let value = pair[2].trim();
    if (!value) {
      const items = [];
      while (/^\s+-\s+/.test(lines[at + 1] ?? '')) items.push(lines[(at += 1)].replace(/^\s+-\s+/, '').trim());
      value = items.join('; ');
    }
    value = value.replace(/^\[(.*)\]$/, '$1').replace(/^["']|["']$/g, '');
    if (value) labels.push({ label: pair[1].trim(), value, line: -1 });
  }
  return { labels, body: text.slice(match[0].length) };
}

// The “Label: value” lines of a Markdown file, with where they are, so that the ones that go to fields can be taken out
// of the notes and the rest left alone.
function readMarkdown(text, file) {
  const { labels: head, body } = frontMatter(text);
  const lines = body.split(/\r?\n/);
  const labels = [...head];
  let fenced = false;
  let title = null;
  let titleLine = -1;
  lines.forEach((line, at) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return;
    if (title === null && /^#\s+\S/.test(line)) {
      title = line.replace(/^#\s+/, '').replace(/\s*#*\s*$/, '').trim();
      titleLine = at;
      return;
    }
    if (/^\|[\s:|-]+\|?\s*$/.test(line)) return;
    const found = BOLD_LABEL.exec(line) ?? TABLE_LABEL.exec(line) ?? PLAIN_LABEL.exec(line);
    if (found && found[2].trim()) labels.push({ label: found[1].trim().replace(/\s+/g, ' '), value: found[2].trim().replace(/\s*(\*\*|__)\s*$/, ''), line: at });
  });
  const fromTitle = head.find((item) => /^(title|name)$/i.test(item.label))?.value;
  return { name: fromTitle || title || path.basename(file, path.extname(file)).replace(/[_-]+/g, ' ').trim(), labels, lines, titleLine, source: path.basename(file) };
}

// The notes are what's left once the lines that went to fields are out, as the editor's own document.
function notesOf(row, taken) {
  const kept = row.lines.filter((_, at) => at !== row.titleLine && !taken.has(at));
  const text = kept.join('\n').trim();
  if (!text) return '';
  const { blocks } = markdownToBlocks(text);
  const fixed = blocks.map((block) => (block.type === 'heading' ? { ...block, attrs: { ...block.attrs, level: block.attrs?.level === 1 ? 2 : Math.min(block.attrs?.level ?? 2, 3) } } : block));
  return fixed.length ? JSON.stringify({ type: 'doc', content: fixed }) : '';
}

// Turning words into values

const YES = /^(yes|y|true|1|✓|x)$/i;
const NO = /^(no|n|false|0)$/i;

function cleanLinkName(text) {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s*\(https?:\/\/[^)]*\)/g, '')
    .replace(/^\[\[|\]\]$/g, '')
    .trim();
}

function toDate(text) {
  if (isDate(text)) return text;
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (slash && Number(slash[1]) > 12) return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
  const parsed = new Date(`${text} UTC`);
  if (Number.isNaN(parsed.getTime())) return null;
  const made = `${parsed.getUTCFullYear()}-${String(parsed.getUTCMonth() + 1).padStart(2, '0')}-${String(parsed.getUTCDate()).padStart(2, '0')}`;
  return isDate(made) && parsed.getUTCFullYear() > 999 ? made : null;
}

function splitList(text) {
  return text.split(/\s*[;|]\s*|\s*,\s+(?=[A-Z0-9“"'‘])|\s*,\s*$/).map((part) => part.trim()).filter(Boolean);
}

// Names written together, such as "Pim, Wren". A name that has a comma in it is found by trying the whole of it first, then
// the longest run of parts that is a name.
function splitNames(text, known) {
  if (known(text)) return [text];
  const names = [];
  for (const segment of text.split(/\s*[;|]\s*/)) {
    const parts = segment.split(/\s*,\s+(?=[A-Z0-9“"'‘])|\s*,\s*$/).map((part) => part.trim()).filter(Boolean);
    for (let at = 0; at < parts.length; ) {
      let end = parts.length;
      while (end > at + 1 && !known(parts.slice(at, end).join(', '))) end -= 1;
      names.push(parts.slice(at, end).join(', '));
      at = end;
    }
  }
  return names;
}

const roleNamed = (label, role) => [ROLES[role].name, ...ROLES[role].also].some((word) => word.toLowerCase() === label.trim().toLowerCase());
const DATE_NAME = /\b(date|when|born|birth|died|death|founded|built|destroyed|until|year)\b/i;

// The kind a new field should have, going by its column's name too: story dates, series and links are only made where that's
// plainly what the column holds.
function fieldKind(column, { calendar = null, series = [], sort = 'none' } = {}) {
  const filled = column.values.filter((value) => value !== '');
  const role = SORT_ROLES[sort]?.find((one) => roleNamed(column.label, one));
  if (role) return ROLES[role].kind;
  if (filled.some((value) => parseRelation(value))) return 'link';
  if (calendar && DATE_NAME.test(column.label) && filled.length) {
    const read = filled.filter((value) => parseDate(calendar, value).problem !== 'unread');
    if (read.length * 2 > filled.length) return 'storydate';
  }
  if (series.length && /^(series|books?|series or books?)$/i.test(column.label.trim())) {
    const titles = new Set(series.map((item) => item.title.toLowerCase()));
    if (filled.some((value) => splitNames(value, (name) => titles.has(name.toLowerCase())).some((name) => titles.has(name.toLowerCase())))) return 'series';
  }
  return guessKind(column.values);
}

// The kind a new type most likely is, from its columns' names.
function guessSort(columns) {
  const has = (role) => columns.some((column) => roleNamed(column.label, role));
  if (has('born') || has('died')) return 'lives';
  if (has('when')) return 'events';
  if (has('inside')) return 'places';
  return 'none';
}

// The kind a new field should have, judged from what's in its column. Anything doubtful stays plain text.
function guessKind(values) {
  const filled = values.filter((value) => value !== '');
  if (!filled.length) return 'text';
  if (filled.every((value) => /^-?\d+(\.\d+)?$/.test(value))) return 'number';
  if (filled.every((value) => isDate(value))) return 'date';
  if (filled.every((value) => YES.test(value) || NO.test(value)) && filled.some((value) => /^(yes|no|true|false)$/i.test(value))) return 'yesno';
  if (filled.some((value) => value.length > 160 || value.includes('\n'))) return 'longtext';
  return 'text';
}

class RecordImporter {
  constructor() {
    this.files = [];
    this.kind = null;
    this.rows = null;
    this.headers = [];
    this.notion = false;
    this.databases = [];
  }

  // Every spreadsheet or Markdown file in a folder and the folders inside it, in name order. Hidden folders are left alone.
  // A Notion export is read as its databases: its pages belong to the rows, and aren't records of their own.
  loadFolder(dir) {
    const everything = filesUnder(dir, MAX_FILES * 3);
    const exported = databases(everything.filter((file) => /\.csv$/i.test(file)));
    if (exported.length) return this.offer(exported);
    const found = [];
    const walk = (folder, depth) => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(folder, entry.name);
        if (entry.isDirectory() && depth < 6) walk(full, depth + 1);
        else if (entry.isFile() && EXTENSIONS[path.extname(entry.name).toLowerCase()] && found.length <= MAX_FILES) found.push(full);
      }
    };
    walk(dir, 0);
    if (!found.length && everything.some((file) => /\.zip$/i.test(file))) throw new Error('That folder only has zip files. Unzip the export first, then choose the folder.');
    if (!found.length) throw new Error('There are no spreadsheets or Markdown files in that folder.');
    return this.load(found);
  }

  // One database is read straight away. With several, the author says which.
  offer(found) {
    this.databases = found;
    this.rows = null;
    if (found.length === 1) return this.loadDatabase(0);
    return { databases: found.map(({ name }, index) => ({ index, name })) };
  }

  loadDatabase(index) {
    const chosen = this.databases[index];
    if (!chosen) throw new Error('Choose the files again.');
    const text = this.read(chosen.file);
    const table = parseCsv(text, guessDelimiter(text));
    if (table.length < 2) throw new Error(`“${chosen.name}” has no rows to bring in.`);
    const [head, ...body] = table;
    if (body.length > MAX_ROWS) throw new Error(`That's more than ${MAX_ROWS} records.`);
    const names = head.map((cell, at) => cell.trim() || `Column ${at + 1}`);
    const pages = pagesFor(chosen.file).slice(0, MAX_ROWS * 2).map((file) => readPage(this.read(file), file, names));
    const paired = pairPages(body, pages, names);
    this.kind = 'csv';
    this.notion = true;
    this.headers = names;
    // The page files that belong to rows, so that a whole export can tell them from the rest.
    this.pageFiles = paired.filter(Boolean).map((page) => path.resolve(page.file));
    this.files = [path.basename(chosen.file)];
    this.rows = body.map((cells, at) => ({
      name: '',
      labels: names.map((label, column) => ({ label, value: (cells[column] ?? '').trim(), line: -1 })),
      lines: paired[at]?.body ?? [],
      titleLine: -1,
      source: path.basename(chosen.file),
      sourceId: paired[at]?.id ?? '',
    }));
    return { kind: 'csv', notion: true, files: 1, rows: this.rows.length, pages: paired.filter(Boolean).length, names: [chosen.name] };
  }

  read(file) {
    if (fs.statSync(file).size > MAX_BYTES) throw new Error(`“${path.basename(file)}” is too large to bring in.`);
    return decode(fs.readFileSync(file));
  }

  // Reads the chosen files into rows. A mix of spreadsheets and Markdown isn't one import.
  load(paths) {
    if (!Array.isArray(paths) || paths.length === 0) throw new Error('Choose some files first.');
    if (paths.length > MAX_FILES) throw new Error(`That's more than ${MAX_FILES} files. Bring them in a folder at a time.`);
    const kinds = new Set(paths.map((file) => EXTENSIONS[path.extname(file).toLowerCase()]));
    if (kinds.has(undefined)) throw new Error('Records come from spreadsheets (CSV) or Markdown files.');
    if (kinds.size > 1) throw new Error('Choose spreadsheets or Markdown files, not both at once.');
    const exported = paths.every((file) => /\.csv$/i.test(file)) ? databases(paths) : [];
    if (exported.length) return this.offer(exported);
    [this.kind] = kinds;
    this.notion = false;
    const rows = [];
    let headers = [];
    for (const file of paths) {
      const text = this.read(file);
      if (this.kind === 'markdown') {
        rows.push(readMarkdown(text, file));
      } else {
        const table = parseCsv(text, path.extname(file).toLowerCase() === '.tsv' ? '\t' : guessDelimiter(text));
        if (table.length < 2) continue;
        const [head, ...body] = table;
        const names = head.map((cell, at) => cell.trim() || `Column ${at + 1}`);
        if (!headers.length) headers = names;
        for (const cells of body) {
          const labels = names.map((label, at) => ({ label, value: (cells[at] ?? '').trim(), line: -1 }));
          rows.push({ name: '', labels, lines: [], titleLine: -1, source: path.basename(file) });
        }
      }
      if (rows.length > MAX_ROWS) throw new Error(`That's more than ${MAX_ROWS} records. Bring them in a few files at a time.`);
    }
    if (!rows.length) throw new Error('There was nothing to bring in. A spreadsheet needs a row of headings and at least one more row.');
    this.files = paths.map((file) => path.basename(file));
    this.rows = rows;
    this.headers = headers;
    return { kind: this.kind, files: this.files.length, rows: rows.length, names: this.files.slice(0, 5) };
  }

  // Every label found, how often, and a few examples, so the author can say where each one goes.
  columns() {
    const found = new Map();
    for (const row of this.rows) {
      for (const { label, value } of row.labels) {
        const key = label.toLowerCase();
        const entry = found.get(key) ?? { label, count: 0, samples: [], values: [] };
        if (value !== '') {
          entry.count += 1;
          if (entry.samples.length < 3 && !entry.samples.includes(value)) entry.samples.push(value.slice(0, 120));
        }
        if (entry.values.length < 200) entry.values.push(value);
        found.set(key, entry);
      }
    }
    const ordered = this.kind === 'csv' ? this.headers.map((label) => found.get(label.toLowerCase())).filter(Boolean) : [...found.values()].sort((a, b) => b.count - a.count);
    return ordered.slice(0, MAX_LABELS);
  }

  // Where each label would go, going by names: Name and Title to the name, a field with the same name to that field, and then a
  // column named like a part on the timeline to the field that plays it. In a Notion export the first column is the name.
  suggest(typeItem, { calendar = null, series = [], sort = 'none' } = {}) {
    const type = typeItem ? parseType(typeItem.details) : { fields: [], numbering: null, roles: {} };
    const columns = this.columns();
    const taken = new Set();
    const exact = new Set(type.fields.map((field) => field.name.toLowerCase()));
    return columns.map((column, at) => {
      const lower = column.label.toLowerCase();
      let target = type.fields.find((field) => field.name.toLowerCase() === lower)?.id ?? null;
      if (!target && !taken.has(NAME) && (/^(name|title)$/.test(lower) || (this.notion && at === 0))) target = NAME;
      if (!target && type.numbering && /^(number|no\.?|id|#)$/.test(lower)) target = NUMBER;
      if (!target) {
        const role = Object.keys(type.roles ?? {}).find((one) => {
          const field = type.fields.find((candidate) => candidate.id === type.roles[one]);
          // A column with the field's own name will take it.
          return field && roleNamed(column.label, one) && !taken.has(field.id) && !columns.some((other) => other.label.toLowerCase() === field.name.toLowerCase() && exact.has(lower));
        });
        if (role) target = type.roles[role];
      }
      if (!target) target = typeItem ? SKIP : NEW;
      taken.add(target);
      const kind = fieldKind(column, { calendar, series, sort: typeItem ? 'none' : sort });
      const needsEra = Boolean(calendar) && column.values.some((value) => value !== '' && parseDate(calendar, value).problem === 'era');
      return { label: column.label, count: column.count, samples: column.samples, kind, target, needsEra };
    });
  }

  // What a typed value becomes for a field, or why it can't. `story` has the calendar and the era years with none belong to.
  convert(field, raw, story = {}) {
    const value = raw.trim();
    if (value === '') return { value: undefined };
    switch (field.kind) {
      case 'number': {
        const number = Number(value.replace(/[,\s$£€]/g, ''));
        return Number.isFinite(number) ? { value: number } : { problem: `“${value.slice(0, 40)}” isn’t a number, so ${field.name} was left empty.` };
      }
      case 'date': {
        const date = toDate(value);
        return date ? { value: date } : { problem: `“${value.slice(0, 40)}” isn’t a date I can read, so ${field.name} was left empty.` };
      }
      case 'storydate': {
        const read = parseDate(story.calendar, value, { era: story.era });
        if (read.date) return { value: read.date, ...(read.until ? { until: read.until } : {}) };
        const why = read.problem === 'era' ? 'doesn’t say which era it’s in' : 'isn’t a date I can read';
        return { asWritten: value, problem: `“${value.slice(0, 40)}” ${why}, so ${field.name} was left empty and the words were kept.` };
      }
      case 'yesno':
        if (YES.test(value)) return { value: true };
        if (NO.test(value)) return { value: false };
        return { problem: `“${value.slice(0, 40)}” isn’t yes or no, so ${field.name} was left empty.` };
      case 'choice': {
        const relation = parseRelation(value);
        const words = relation ? [...relation.links.map((link) => link.name), ...splitList(relation.rest)] : null;
        if (words) return { value: field.many ? words : words[0] };
        return { value: field.many ? splitList(value) : value };
      }
      case 'series':
      case 'link': {
        // Relations say which page they mean. Anything else is names, told apart once it's known what names there are.
        const relation = parseRelation(value);
        if (!relation) return { links: [{ text: value }] };
        return { links: [...relation.links, ...(relation.rest ? [{ text: relation.rest }] : [])] };
      }
      default: {
        const relation = parseRelation(value);
        return { value: relation ? [...relation.links.map((link) => link.name), relation.rest].filter(Boolean).join(', ') : value };
      }
    }
  }

  // The values of one column, row by row.
  valuesOf(label) {
    const lower = label.toLowerCase();
    return this.rows.map((row) => row.labels.find((item) => item.label.toLowerCase() === lower)?.value ?? '');
  }

  // Makes the fields for labels sent to a new field, the fields that keep dates that couldn't be read, and the choices the
  // type doesn't have yet. Returns the fields to use.
  prepareType(records, { typeItem, newTypeName, mapping, sort = 'none', story }) {
    const taken = new Set((typeItem ? parseType(typeItem.details).fields : []).map((field) => field.name.toLowerCase()));
    const columns = this.columns();
    const series = records.seriesList();
    const made = [];
    const fresh = mapping.filter((entry) => isNew(entry.target)).map((entry) => {
      let name = entry.label.slice(0, 200);
      for (let copy = 2; taken.has(name.toLowerCase()); copy += 1) name = `${entry.label.slice(0, 190)} ${copy}`;
      taken.add(name.toLowerCase());
      const column = columns.find((one) => one.label.toLowerCase() === entry.label.toLowerCase()) ?? { label: entry.label, values: [] };
      const kind = entry.target.split(':')[1] ?? fieldKind(column, { calendar: story.calendar, series, sort: typeItem ? 'none' : sort });
      made.push(name);
      return { entry, field: { name, kind } };
    });
    let type = typeItem ? records.typeView(typeItem) : null;
    if (!type) {
      type = records.createType({ title: newTypeName, fields: fresh.map((item) => item.field), numbering: null });
      type = this.giveParts(records, type, sort);
    } else if (fresh.length) {
      type = records.saveType({ id: type.id, fields: [...type.fields, ...fresh.map((item) => item.field)] });
    }
    const typeId = type.id;
    const assigned = new Map();
    fresh.forEach(({ entry, field }) => {
      assigned.set(entry.label.toLowerCase(), type.fields.find((candidate) => candidate.name === field.name)?.id);
    });

    // A date column can need two more fields: Until for a range, and one to keep what couldn't be read.
    const keepers = new Map();
    const addField = (name, kind) => {
      const existing = type.fields.find((field) => field.name.toLowerCase() === name.toLowerCase() && field.kind === kind);
      if (existing) return existing.id;
      let free = name;
      for (let copy = 2; type.fields.some((field) => field.name.toLowerCase() === free.toLowerCase()); copy += 1) free = `${name} ${copy}`;
      type = records.saveType({ id: typeId, fields: [...type.fields, { name: free, kind }] });
      made.push(free);
      return type.fields.find((field) => field.name === free).id;
    };
    for (const entry of mapping) {
      const id = assigned.get(entry.label.toLowerCase()) ?? entry.target;
      const field = type.fields.find((candidate) => candidate.id === id);
      if (field?.kind !== 'storydate') continue;
      const read = this.valuesOf(entry.label).filter((value) => value.trim()).map((value) => this.convert(field, value, story));
      const isWhen = type.roles.when === field.id;
      if (isWhen && !type.roles.until && read.some((one) => one.until)) {
        const until = addField('Until', 'storydate');
        type = records.saveType({ id: typeId, roles: { ...type.roles, until } });
      }
      if (read.some((one) => one.asWritten || (one.until && !isWhen))) keepers.set(field.id, addField(isWhen ? 'Date as written' : `${field.name} as written`, 'text'));
    }

    // Words in a choice column that aren't choices yet become choices.
    const wanted = new Map();
    for (const entry of mapping) {
      const id = assigned.get(entry.label.toLowerCase()) ?? entry.target;
      const field = type.fields.find((candidate) => candidate.id === id);
      if (field?.kind !== 'choice') continue;
      const have = new Set(field.options.map((option) => option.toLowerCase()));
      for (const raw of this.valuesOf(entry.label)) {
        for (const word of [this.convert(field, raw).value ?? []].flat()) {
          if (word && !have.has(word.toLowerCase())) {
            have.add(word.toLowerCase());
            wanted.set(field.id, [...(wanted.get(field.id) ?? []), word]);
          }
        }
      }
    }
    if (wanted.size) {
      type = records.saveType({ id: typeId, fields: type.fields.map((field) => (wanted.has(field.id) ? { ...field, options: [...field.options, ...wanted.get(field.id)] } : field)) });
    }
    return { type, assigned, made, typeId, keepers };
  }

  // A new kind that is events, places or people with a lifetime says which of its new fields play which part.
  giveParts(records, type, sort) {
    const roles = {};
    for (const role of SORT_ROLES[sort] ?? []) {
      const field = likelyField(role, type.fields);
      if (field) roles[role] = field.id;
    }
    if (!Object.keys(roles).length) return type;
    const places = records.typesWith('inside')[0];
    const fields = type.fields.map((field) => (field.id === roles.where && places ? { ...field, to: places.id } : field));
    return records.saveType({ id: type.id, fields, roles });
  }

  run(records, input) {
    const plan = this.plan(records, input);
    const { project } = records;
    project.backupTo(path.join(path.dirname(project.file), 'backups', 'before-records-import.db'));
    return project.db.transaction(() => this.write(records, plan))();
  }

  // What a run would write, once what was asked for has been checked.
  plan(records, { typeId, newTypeName, mapping, duplicates = 'skip', sort = 'none', era = null, makeSeries = false }) {
    if (!this.rows) throw new Error('Choose some files first.');
    if (!Array.isArray(mapping)) throw new Error('Say where each column goes first.');
    if (!['skip', 'update'].includes(duplicates)) throw new Error('Say what to do about a name that’s already there.');
    if (!SORT_ROLES[sort]) throw new Error('Say what these records are.');
    const typeItem = typeId ? records.typeItem(typeId) : null;
    const typeName = typeof newTypeName === 'string' ? newTypeName.trim() : '';
    if (!typeItem && !typeName) throw new Error('Give the new kind of record a name.');
    const known = new Map(this.columns().map((column) => [column.label.toLowerCase(), column]));
    const clean = mapping.filter((entry) => entry && known.has(String(entry.label).toLowerCase()) && typeof entry.target === 'string' && entry.target !== SKIP);
    if (this.kind === 'csv' && clean.filter((entry) => entry.target === NAME).length !== 1) throw new Error('Choose which column is the name.');
    const fields = typeItem ? parseType(typeItem.details).fields : [];
    const fieldIds = new Set(fields.map((field) => field.id));
    for (const entry of clean) {
      if (![NAME, NUMBER].includes(entry.target) && !isNew(entry.target) && !fieldIds.has(entry.target)) throw new Error(`“${entry.label}” is going to a field that isn’t there.`);
    }
    const calendar = records.calendar();
    const needsCalendar = clean.some((entry) => entry.target === `${NEW}:storydate` || fields.some((field) => field.id === entry.target && field.kind === 'storydate')
      || (!typeItem && entry.target === NEW && SORT_ROLES[sort].some((role) => ROLES[role].kind === 'storydate' && roleNamed(entry.label, role))));
    if (needsCalendar && !calendar) throw new Error('Set up the calendar first, or send the date columns somewhere else.');
    const story = { calendar, era: calendar?.eras.some((one) => one.id === era) ? era : null };
    return { typeItem, newTypeName: typeName, mapping: clean, duplicates, sort, story, makeSeries: makeSeries === true };
  }

  write(records, { typeItem, newTypeName, mapping, duplicates, sort, story, makeSeries }) {
    const project = records.project;
    const { type, assigned, made, typeId, keepers } = this.prepareType(records, { typeItem, newTypeName, mapping, sort, story });
    const typeRow = records.typeItem(typeId);
    const { numbering, roles } = parseType(typeRow.details);
    const byLabel = new Map(mapping.map((entry) => [entry.label.toLowerCase(), assigned.get(entry.label.toLowerCase()) ?? entry.target]));
    const fieldById = new Map(type.fields.map((field) => [field.id, field]));
    const result = { rows: this.rows.length, created: 0, updated: 0, skipped: 0, problems: [], moreProblems: 0, typeId, newFields: made, newSeries: [] };
    const all = [];
    const problem = (where, message) => {
      if (all.length < MAX_REPORT) all.push({ where, message });
    };
    const landed = new Map();
    const land = (label) => landed.set(label, (landed.get(label) ?? 0) + 1);
    const used = new Map([...records.usedNumbers(typeId)].map(([number, row]) => [number, row.title]));

    // The records already of this kind, by the page each came from and by name.
    const bySource = new Map();
    const byName = new Map();
    const note = (id, title, source) => {
      if (source) bySource.set(source, id);
      const key = title.toLowerCase();
      byName.set(key, [...(byName.get(key) ?? []).filter((one) => one.id !== id), { id, source }]);
    };
    for (const row of project.recordRows(typeId)) note(row.id, row.title, parseRecord(row.details).source);
    const claimed = new Set();
    const namesHere = new Map();
    const planned = [];
    const keepSource = (id, source) => {
      if (!source) return;
      const item = records.recordItem(id);
      const before = parseRecord(item.details);
      if (!before.source) project.putItem({ id, details: writeRecord({ ...before, source }) });
    };

    this.rows.forEach((row, at) => {
      const where = this.kind === 'csv' ? `Row ${at + 2}` : row.source;
      const values = {};
      const links = {};
      const columns = new Map();
      const dated = [];
      const taken = new Set();
      let name = this.kind === 'markdown' ? row.name : '';
      let nameLabel = '';
      let number;
      let numberTold = false;
      let until = null;
      for (const { label, value, line } of row.labels) {
        const target = byLabel.get(label.toLowerCase());
        if (!target) continue;
        if (line >= 0) taken.add(line);
        if (target === NAME) {
          if (value.trim()) {
            name = value.trim();
            nameLabel = label;
          }
        } else if (target === NUMBER) {
          const wanted = readNumber(numbering, value);
          if (value.trim() && wanted === null) problem(where, `“${value.slice(0, 40)}” isn’t a number here, so it got the next free one.`);
          else if (wanted !== null) {
            numberTold = true;
            number = wanted;
            dated.push(label);
          }
        } else if (fieldById.has(target)) {
          const field = fieldById.get(target);
          if (field.id in values || field.id in links) continue;
          const read = this.convert(field, value, story);
          // A date is checked against the export by whose it is, so the name goes with it.
          if (read.problem) problem(where, read.asWritten && name ? `${name}: ${read.problem}` : read.problem);
          if (read.links) {
            links[field.id] = read.links;
            columns.set(field.id, label);
          } else if (read.asWritten || (read.until && roles.when !== field.id)) {
            if (read.until) problem(where, `${name ? `${name}: ` : ''}${field.name} takes one date, so “${value.slice(0, 40)}” was kept as words.`);
            if (keepers.has(field.id)) values[keepers.get(field.id)] = value.trim();
          } else if (read.value !== undefined) {
            values[field.id] = read.value;
            dated.push(label);
            if (read.until) until = read.until;
          }
        }
      }
      // A range in When ends in Until, unless the file has an Until of its own.
      if (until && roles.until && !(roles.until in values)) values[roles.until] = until;
      if (!name) {
        problem(where, 'It has no name, so it was left out.');
        result.skipped += 1;
        return;
      }
      const lower = name.toLowerCase();
      let existing;
      if (this.notion && row.sourceId) {
        namesHere.set(lower, (namesHere.get(lower) ?? 0) + 1);
        existing = bySource.get(row.sourceId);
        if (!existing) {
          // A record made by hand, with this name and no page of its own, is the same one if it's the only such.
          const candidates = (byName.get(lower) ?? []).filter((one) => !one.source && !claimed.has(one.id));
          if (candidates.length === 1) existing = candidates[0].id;
          else if (candidates.length > 1) problem(where, `Several records are already called “${name}”, so a new one was made.`);
        }
      } else existing = byName.get(lower)?.at(-1)?.id;
      if (existing) claimed.add(existing);
      if (existing && duplicates === 'skip') {
        keepSource(existing, row.sourceId);
        result.skipped += 1;
        return;
      }
      let notes = this.kind === 'markdown' || this.notion ? notesOf(row, taken) : '';
      if (numberTold && !existing && used.has(number)) {
        problem(where, `${formatNumber(numbering, number)} is already used by “${used.get(number)}”, so “${name}” got the next free number.`);
        numberTold = false;
      }
      const stored = () => {
        if (nameLabel) land(nameLabel);
        for (const label of dated) land(label);
      };
      if (existing) {
        const item = records.recordItem(existing);
        const kept = parseRecord(item.details);
        if (kept.locked) {
          problem(where, `“${name}” is under canon lock, so it was left alone.`);
          result.skipped += 1;
          return;
        }
        const current = kept.values;
        // An export brought in again fills in. It doesn't write over notes that are there.
        if (this.notion && item.body) notes = '';
        const saved = records.save({ id: existing, values: { ...current, ...values }, ...(notes ? { notes } : {}) });
        keepSource(existing, row.sourceId);
        note(existing, saved.title, kept.source || row.sourceId);
        planned.push({ id: saved.id, name, values: { ...current, ...values }, links, columns, where });
        result.updated += 1;
        stored();
        return;
      }
      const created = records.create({ typeId, title: name, ...(numberTold ? { number } : {}), values, ...(notes ? { notes } : {}) });
      keepSource(created.id, row.sourceId);
      claimed.add(created.id);
      if (created.number !== null) used.set(created.number, created.title);
      note(created.id, name, row.sourceId ?? '');
      planned.push({ id: created.id, name, values, links, columns, where });
      result.created += 1;
      stored();
    });

    for (const [lower, count] of namesHere) {
      if (count > 1) problem('Names', `${count} are called “${planned.find((item) => item.name.toLowerCase() === lower)?.name ?? lower}”. Each is kept as its own record.`);
    }

    // Links are made last, so a link can point at a record from the same files.
    const pools = new Map();
    const poolFor = (field) => {
      const key = field.to ?? '';
      if (!pools.has(key)) {
        const rows = field.to ? project.recordRows(field.to) : project.recordTypes().flatMap((one) => project.recordRows(one.id));
        const names = new Map();
        const sources = new Map();
        for (const row of rows) {
          const lower = row.title.toLowerCase();
          names.set(lower, [...(names.get(lower) ?? []), row.id]);
          const { source } = parseRecord(row.details);
          if (source) sources.set(source, row.id);
        }
        pools.set(key, { names, sources });
      }
      return pools.get(key);
    };
    const series = new Map();
    for (const item of records.seriesList()) {
      const lower = item.title.toLowerCase();
      // A series and a book of one name: the series is meant.
      if (!series.has(lower) || item.kind === 'series') series.set(lower, item.id);
    }
    const seriesIds = (field, entries, where, who) => {
      const ids = [];
      for (const entry of entries) {
        const names = entry.text === undefined ? [entry.name] : splitNames(entry.text, (one) => series.has(one.toLowerCase()));
        for (const written of names.map(cleanLinkName).filter(Boolean)) {
          let id = series.get(written.toLowerCase());
          if (!id && makeSeries) {
            id = project.addItem({ kind: 'series', parentId: project.id, title: written.slice(0, 500) }).id;
            series.set(written.toLowerCase(), id);
            result.newSeries.push(written);
          }
          if (id) ids.push(id);
          else problem(where, `${who}: ${field.name}: there’s no series or book called “${written.slice(0, 60)}”.`);
        }
      }
      return ids;
    };
    const recordIds = (field, entries, where, who, self) => {
      const { names, sources } = poolFor(field);
      const ids = [];
      for (const entry of entries) {
        const wanted = entry.text === undefined
          ? [entry]
          : splitNames(entry.text, (one) => names.has(cleanLinkName(one).toLowerCase())).map((one) => ({ name: cleanLinkName(one) })).filter((one) => one.name);
        for (const { name, id: page } of wanted) {
          const byPage = page ? sources.get(page) : undefined;
          const same = names.get(name.toLowerCase()) ?? [];
          const id = byPage ?? (same.length === 1 ? same[0] : undefined);
          if (id && id !== self) ids.push(id);
          else if (!id && same.length > 1) problem(where, `${who}: ${field.name}: ${same.length} records are called “${name.slice(0, 60)}”, so none was linked.`);
          else if (!id) problem(where, `${who}: ${field.name}: “${name.slice(0, 60)}” isn’t a record yet, so it wasn’t linked.`);
        }
      }
      return [...new Set(ids)];
    };

    for (const item of planned) {
      const fields = Object.keys(item.links);
      if (!fields.length) continue;
      // What's stored, so nothing the page doesn't show is lost by linking.
      const values = { ...parseRecord(records.recordItem(item.id).details).values };
      const linked = [];
      for (const fieldId of fields) {
        const field = fieldById.get(fieldId);
        const ids = field.kind === 'series' ? seriesIds(field, item.links[fieldId], item.where, item.name) : recordIds(field, item.links[fieldId], item.where, item.name, item.id);
        if (!ids.length) continue;
        const several = field.kind === 'series' || field.many;
        if (!several && ids.length > 1) problem(item.where, `${item.name}: ${field.name} takes one, so only “${project.getItem(ids[0]).title}” was linked of ${ids.length}.`);
        values[fieldId] = several ? ids : ids.slice(0, 1);
        linked.push(fieldId);
      }
      if (!linked.length) continue;
      try {
        records.save({ id: item.id, values });
      } catch (error) {
        if (!/is already inside/.test(error.message)) throw error;
        delete values[roles.inside];
        linked.splice(linked.indexOf(roles.inside), 1);
        problem(item.where, error.message);
        records.save({ id: item.id, values });
      }
      for (const fieldId of linked) land(item.columns.get(fieldId));
    }

    // The check report: what each column had and what landed, and anything on the timeline that now contradicts itself.
    result.columns = this.columns().map((column) => {
      const target = byLabel.get(column.label.toLowerCase());
      const to = target === NAME ? 'Name' : target === NUMBER ? 'Number' : fieldById.get(target)?.name ?? '';
      return { label: column.label, to, inFile: this.valuesOf(column.label).filter((value) => value.trim()).length, landed: landed.get(column.label) ?? 0 };
    });
    const touched = new Set(planned.map((item) => item.id));
    result.clashes = clashesFor(records.timeline()).open
      .filter((clash) => clash.events.some((id) => touched.has(id)) || clash.about.some((id) => touched.has(id)))
      .map((clash) => clash.text);
    result.problems = all.slice(0, MAX_PROBLEMS);
    result.moreProblems = Math.max(0, all.length - MAX_PROBLEMS);
    if (result.newSeries.length) result.outline = project.outline();
    result.report = reportText(this, records.typeItem(typeId).title, result, all, story);
    return result;
  }

  preview(typeItem, { records = null, sort } = {}) {
    const calendar = records?.calendar() ?? null;
    const series = records?.seriesList() ?? [];
    const chosen = SORT_ROLES[sort] ? sort : records && !typeItem ? guessSort(this.columns()) : 'none';
    return {
      kind: this.kind,
      notion: this.notion,
      files: this.files.length,
      rows: this.rows.length,
      sort: chosen,
      calendar: Boolean(calendar),
      eras: calendar?.eras.map(({ id, name, short }) => ({ id, name, short })) ?? [],
      duplicates: this.notion ? 'update' : 'skip',
      columns: this.suggest(typeItem, { calendar, series, sort: chosen }),
      firstRows: this.kind === 'csv' ? this.rows.slice(0, 3).map((row) => row.labels.slice(0, 8).map((item) => item.value.slice(0, 60))) : [],
    };
  }
}

// The whole report in plain words, for keeping beside the export while checking it.
function reportText(importer, kind, result, problems, story) {
  const lines = [
    `Brought into ${kind}: ${importer.files.join(', ')}`,
    `Rows in the file: ${result.rows}. Made: ${result.created}. Filled in: ${result.updated}. Left alone: ${result.skipped}.`,
    '',
    'Each column (values in the file, values that landed):',
    ...result.columns.map((column) => `- ${column.label}: ${column.to ? `to ${column.to}, ${column.inFile} in the file, ${column.landed} landed` : `left out, ${column.inFile} in the file`}`),
  ];
  if (story.era) lines.push('', `Years with no era were read as ${formatDate(story.calendar, { era: story.era, year: 1 }).replace(/^1\s*/, '') || 'the normal era'}.`);
  if (result.newFields.length) lines.push('', `New fields: ${result.newFields.join(', ')}`);
  if (result.newSeries.length) lines.push('', `New series: ${result.newSeries.join(', ')}`);
  lines.push('', problems.length ? `Things to look at (${problems.length}):` : 'Nothing needed a second look.', ...problems.map((item) => `- ${item.where}: ${item.message}`));
  lines.push('', result.clashes.length ? `Clashes (${result.clashes.length}):` : 'No clashes.', ...result.clashes.map((text) => `- ${text}`));
  return lines.join('\n');
}

module.exports = { EXTENSIONS, NAME, NEW, NUMBER, RecordImporter, SKIP, cleanLinkName, fieldKind, guessKind, parseCsv, readMarkdown, splitList, splitNames, toDate };
