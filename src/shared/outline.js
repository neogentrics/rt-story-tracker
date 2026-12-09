'use strict';
// What can hold what. A project holds series and books, and a book holds parts and chapters. Kinds only ever nest
// downward, so a move can't put something inside itself.

// Record types and records sit beside the books and aren't part of this tree. A record never moves to another type.
const CHILD_KINDS = {
  project: ['series', 'book', 'attachment', 'recordtype', 'calendar'],
  recordtype: ['record'],
  // The pictures and PDFs of a research source.
  record: ['recordversion', 'attachment'],
  series: ['book', 'attachment'],
  book: ['part', 'chapter', 'attachment'],
  part: ['chapter', 'attachment'],
  chapter: ['comment', 'attachment'],
};

function canHold(parentKind, childKind) {
  return CHILD_KINDS[parentKind]?.includes(childKind) ?? false;
}

function indexTree(root) {
  const index = new Map();
  const walk = (node, parent) => {
    index.set(node.id, { node, parent });
    node.children.forEach((child) => walk(child, node));
  };
  walk(root, null);
  return index;
}

function findNode(root, id) {
  return indexTree(root).get(id)?.node ?? null;
}

function isInside(index, id, ancestorId) {
  for (let entry = index.get(id); entry; entry = entry.parent && index.get(entry.parent.id)) {
    if (entry.node.id === ancestorId) return true;
  }
  return false;
}

function besideTarget(target, parent, draggedId, place) {
  const siblings = parent.children.filter((child) => child.id !== draggedId);
  const at = siblings.findIndex((child) => child.id === target.id);
  const before = place === 'after' ? siblings[at + 1] : siblings[at];
  return { parentId: parent.id, beforeId: before?.id ?? null };
}

// Where a dragged row lands. `place` is before, after or into. A row dropped somewhere it can't sit moves up to the
// nearest spot that can take it, so a part dropped on a chapter lands beside that chapter's part.
function resolveDrop(root, draggedId, targetId, place) {
  const index = indexTree(root);
  const dragged = index.get(draggedId)?.node;
  const entry = index.get(targetId);
  if (!dragged || !entry || isInside(index, targetId, draggedId)) return null;
  const { node: target, parent } = entry;

  if (place === 'into' && canHold(target.kind, dragged.kind)) return { parentId: target.id, beforeId: null };
  if (parent && canHold(parent.kind, dragged.kind)) return besideTarget(target, parent, draggedId, place);
  if (canHold(target.kind, dragged.kind)) return { parentId: target.id, beforeId: null };

  for (let above = parent; above; above = index.get(above.id).parent) {
    const holder = index.get(above.id).parent;
    if (holder && canHold(holder.kind, dragged.kind)) return besideTarget(above, holder, draggedId, place);
  }
  return null;
}

// One step up or down among its siblings, for the keyboard.
function resolveStep(root, id, step) {
  const { parent } = indexTree(root).get(id) ?? {};
  if (!parent) return null;
  const at = parent.children.findIndex((child) => child.id === id);
  const target = parent.children[at + step];
  if (!target) return null;
  return besideTarget(target, parent, id, step > 0 ? 'after' : 'before');
}

// The rows a list shows: each node and what's inside it, except inside anything folded away. `closed` stops at a kind whose insides
// the list never shows, as the list of books stops at a book.
function visibleRows(nodes, { folded = new Set(), closed = () => false } = {}, depth = 0) {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(closed(node) || folded.has(node.id) ? [] : visibleRows(node.children, { folded, closed }, depth + 1)),
  ]);
}

// What a node is inside, nearest first, not counting the project itself.
function holdersOf(root, id) {
  const index = indexTree(root);
  const found = [];
  for (let above = index.get(id)?.parent; above && above.id !== root.id; above = index.get(above.id).parent) found.push(above.id);
  return found;
}

module.exports = { CHILD_KINDS, canHold, findNode, holdersOf, indexTree, resolveDrop, resolveStep, visibleRows };
