'use strict';
// Can a page hold a saved document without losing any of it? An editor that meets a kind of formatting it doesn't know shows an
// empty page, and one that meets a setting it doesn't know drops it. Either way, the next save would write over what was there. So a
// page asks this first, and what it can't hold in full it never edits and never saves.
//
// Only what would be lost counts. How the pieces are arranged isn't judged here, because older imports made arrangements the editor
// is strict about on paper but opens and keeps.

const has = (object, name) => Object.prototype.hasOwnProperty.call(object, name);

// `schema` is the editor's own. `ignore` names settings this page leaves out on purpose.
function canRead(schema, document, { ignore = [] } = {}) {
  const known = (types, { type, attrs }) =>
    has(types, type)
    && Object.entries(attrs ?? {}).every(([name, value]) => value === null || ignore.includes(name) || has(types[type].spec.attrs ?? {}, name));
  const fits = (node) =>
    known(schema.nodes, node) && (node.marks ?? []).every((mark) => known(schema.marks, mark)) && (node.content ?? []).every(fits);
  try {
    if (!fits(document)) return false;
    // Whatever else would stop the editor building it, such as a piece of text with no words in it.
    schema.nodeFromJSON(document);
    return true;
  } catch {
    return false;
  }
}

module.exports = { canRead };
