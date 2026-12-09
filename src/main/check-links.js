'use strict';
// Check links: everything that points at nothing. An @ or a link field whose record is in the Trash or gone for good. Every page
// is read, not just the table of links, because removing a record for good takes its rows out of that table. Web addresses are
// never visited, so nothing leaves the computer.
//
// Frozen versions can't be changed and earlier versions aren't pages, so neither is looked at. Nor is anything in the Trash.
const { parseRecord, parseType, writeRecord } = require('../shared/records');
const { parseDocument } = require('../shared/text');

const POINTS = new Set(['mention', 'citation']);
const linkedTo = (mark, id) => POINTS.has(mark.type) && mark.attrs?.id === id;

// Every @ in a page: which record it points at, the words it's on and how many places it's in. Words split by bold or italic are
// still one place.
function mentionsWithWords(body) {
  const found = new Map();
  const document = typeof body === 'string' && (body.includes('"mention"') || body.includes('"citation"')) ? parseDocument(body) : null;
  const walk = (node) => {
    let open = new Set();
    for (const child of node.content ?? []) {
      const ids = new Set((child.marks ?? []).filter((mark) => POINTS.has(mark.type) && typeof mark.attrs?.id === 'string').map((mark) => mark.attrs.id));
      for (const id of ids) {
        const entry = found.get(id) ?? { words: '', places: 0 };
        found.set(id, entry);
        if (!open.has(id)) entry.places += 1;
        if (entry.places === 1) entry.words += child.text ?? '';
      }
      open = ids;
      walk(child);
    }
  };
  if (document) walk(document);
  return found;
}

// The page with every @ to one record pointed at another, or taken off. The words stay either way.
function changeMentions(body, from, to) {
  const document = parseDocument(body);
  if (!document) return body;
  const walk = (node) => {
    if (node.marks?.some((mark) => linkedTo(mark, from))) {
      node.marks = to
        ? node.marks.map((mark) => (linkedTo(mark, from) ? { ...mark, attrs: { ...mark.attrs, id: to } } : mark))
        : node.marks.filter((mark) => !linkedTo(mark, from));
      if (!node.marks.length) delete node.marks;
    }
    node.content?.forEach(walk);
  };
  walk(document);
  return JSON.stringify(document);
}

// What a link points at: null if it's fine, else what's wrong with it.
function stateOf(project, targetId) {
  const target = project.getItem(targetId);
  if (target?.kind !== 'record') return { state: 'gone' };
  if (!project.isHidden(targetId)) return null;
  const kind = project.getItem(target.parentId);
  return { state: 'trash', targetTitle: target.title, targetTypeId: target.parentId, kindTrashed: kind?.trashedAt ? kind.title : null };
}

function brokenIn(project, source, { part, body, fieldId, fieldName, ids }) {
  const links = ids ? new Map(ids.map((id) => [id, { words: '', places: 1 }])) : mentionsWithWords(body);
  const found = [];
  for (const [targetId, { words, places }] of links) {
    const wrong = stateOf(project, targetId);
    if (wrong) found.push({ ...source, part, ...(fieldId ? { fieldId, fieldName } : {}), targetId, words, places, ...wrong });
  }
  return found;
}

function checkLinks(workspace) {
  const project = workspace.open();
  const broken = [];
  for (const chapter of workspace.chaptersIn({ scope: 'project' })) {
    const source = { sourceKind: 'chapter', sourceId: chapter.id, sourceTitle: chapter.title, context: project.ancestor(chapter.id, 'book')?.title ?? '', locked: false };
    broken.push(...brokenIn(project, source, { part: 'text', body: chapter.body }));
  }
  for (const typeItem of project.recordTypes()) {
    const type = parseType(typeItem.details);
    for (const row of project.recordRows(typeItem.id)) {
      const kept = parseRecord(row.details);
      const source = { sourceKind: 'record', sourceId: row.id, sourceTitle: row.title, context: typeItem.title, locked: kept.locked };
      for (const field of type.fields) {
        const ids = field.kind === 'link' ? kept.values[field.id] : null;
        if (Array.isArray(ids)) broken.push(...brokenIn(project, source, { part: 'field', fieldId: field.id, fieldName: field.name, ids }).map((link) => ({ ...link, to: field.to ?? null })));
      }
      if (type.versioning) broken.push(...brokenIn(project, source, { part: 'printNotes', body: kept.printNotes }));
      broken.push(...brokenIn(project, source, { part: 'notes', body: row.body }));
    }
  }
  return { broken };
}

// A record comes back with whatever it's inside that's in the Trash too, which is its kind.
function putBack(workspace, targetId) {
  const project = workspace.open();
  if (project.getItem(targetId)?.kind !== 'record') throw new Error('That record is gone for good, so it can’t be put back.');
  const trashed = [];
  for (let item = project.getItem(targetId); item; item = item.parentId ? project.getItem(item.parentId) : null) {
    if (item.trashedAt) trashed.unshift(item);
  }
  project.db.transaction(() => trashed.forEach((item) => project.restoreItem(item.id)))();
}

function newTarget(project, to) {
  const target = typeof to === 'string' ? project.getItem(to) : null;
  if (target?.kind !== 'record' || project.isHidden(to)) throw new Error('Choose a record that isn’t in the Trash.');
  return target;
}

// `action` is restore, point (at `to`) or drop. Only the one link on the one page changes.
function fixLink(workspace, { action, sourceId, part, fieldId, targetId, to, confirmLocked } = {}) {
  const project = workspace.open();
  if (action === 'restore') {
    putBack(workspace, String(targetId));
    return;
  }
  if (action !== 'point' && action !== 'drop') throw new Error('Choose what to do with the link.');
  const item = project.getItem(String(sourceId));
  if (!item || (item.kind !== 'chapter' && item.kind !== 'record') || project.isHidden(item.id)) throw new Error('That page isn’t here any more.');
  const next = action === 'point' ? newTarget(project, to) : null;
  if (next?.id === item.id) throw new Error("A record can't link to itself.");
  project.db.transaction(() => {
    if (item.kind === 'chapter') {
      const body = changeMentions(item.body, String(targetId), next?.id);
      if (body === item.body) return;
      project.keepVersion(item, 'links');
      project.putItem({ id: item.id, body });
      return;
    }
    const typeItem = project.getItem(item.parentId);
    const type = parseType(typeItem.details);
    const before = parseRecord(item.details);
    // The same second gate as saving a record: nothing under canon lock changes without a yes.
    if (before.locked && confirmLocked !== true) throw new Error(`Canon lock: “${item.title}” is locked. Confirm to change it.`);
    if (part === 'field') {
      const field = type.fields.find((one) => one.id === fieldId && one.kind === 'link');
      const ids = field && before.values[field.id];
      if (!Array.isArray(ids) || !ids.includes(targetId)) return;
      if (next) {
        if (field.to && next.parentId !== field.to) throw new Error(`${field.name} links to a different kind of record.`);
        if (type.roles?.inside === field.id) workspace.records.checkNotInside(next.id, item.id, field);
      }
      const values = { ...before.values, [field.id]: [...new Set(ids.map((id) => (id === targetId ? next?.id : id)).filter(Boolean))] };
      if (!values[field.id].length) delete values[field.id];
      project.putItem({ id: item.id, details: writeRecord({ ...before, values }) });
    } else if (part === 'printNotes') {
      const printNotes = changeMentions(before.printNotes, String(targetId), next?.id);
      project.putItem({ id: item.id, details: writeRecord({ ...before, printNotes }) });
    } else {
      const body = changeMentions(item.body, String(targetId), next?.id);
      if (body === item.body) return;
      if (type.purpose === 'lore') project.keepVersion(item, 'links');
      project.putItem({ id: item.id, body });
    }
  })();
}

module.exports = { changeMentions, checkLinks, fixLink, mentionsWithWords };
