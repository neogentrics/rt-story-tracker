'use strict';
// Research sources. A web clip becomes a record of the project's Research kind, with where it came from in the fields and its
// words as the notes. Clips filed as chapters before 3.15.2 can be moved here, one tick at a time: nothing moves by itself.
const { isDate, parseType } = require('../shared/records');
const { plainText, toDocument } = require('../shared/text');
const { HIGHLIGHT_MARK, TEXT_MARK } = require('../shared/colour');
const { CLIP_FIELDS, readClip, researchBook, sourceBlocks, sourceLine } = require('./clips');
const { abilities } = require('./files');
const { documentOf, wordsIn } = require('./import/split');

// Which of the kind's fields each piece of a source goes in.
const PART_FOR = { source_url: 'address', source_title: 'sourceTitle', source_author: 'author', source_date: 'date', accessed: 'read', category: 'category', tags: 'tags' };
// A record's notes have no comments, highlighting or letter colours.
const NOT_IN_NOTES = new Set(['comment', HIGHLIGHT_MARK, TEXT_MARK]);

// And two sizes of heading.
function forNotes(node) {
  const out = { ...node };
  if (node.type === 'heading') out.attrs = { ...node.attrs, level: Math.min(Math.max(node.attrs?.level ?? 2, 2), 3) };
  if (node.marks) {
    out.marks = node.marks.filter((mark) => !NOT_IN_NOTES.has(mark.type));
    if (!out.marks.length) delete out.marks;
  }
  if (node.content) out.content = node.content.map(forNotes);
  return out;
}

// The author can rename, change or remove any field. What has no field to go in is kept as lines at the top of the notes.
function valuesFor(type, source) {
  const values = {};
  const left = {};
  for (const [key, value] of Object.entries(source)) {
    const field = type.fields.find((one) => one.id === type.parts[PART_FOR[key]]);
    const choice = key === 'category' ? field?.options?.find((option) => option.toLowerCase() === value) : undefined;
    const unfit = !field
      || (field.kind === 'date' && !isDate(value))
      || (key === 'category' && !choice)
      || (key === 'tags' && !field.many && value.length > 1);
    if (unfit) left[key] = value;
    else values[field.id] = choice ?? value;
  }
  return { values, left };
}

// One new source. `books` are the series and books it's about.
function fileSource(records, { title, source, blocks, books = [] }) {
  return records.project.db.transaction(() => {
    const typeItem = records.setUpKind('research');
    const type = parseType(typeItem.details);
    const { values, left } = valuesFor(type, source);
    const about = type.fields.find((field) => field.id === type.parts.books);
    if (about && books.length) values[about.id] = books;
    const words = [...sourceBlocks(left), ...blocks.map(forNotes)];
    return records.create({ typeId: typeItem.id, title, values, notes: words.length ? JSON.stringify(documentOf(words)) : '' });
  })();
}

// A chapter that a clip became: the source lines at its top, and the rest of it. A line that doesn't read as a source, or says
// more than the field would keep, stays in the words.
function splitFiled(body) {
  const content = toDocument(body).content ?? [];
  const lines = [];
  for (const block of content) {
    if (block.type !== 'paragraph') break;
    const text = plainText(JSON.stringify(documentOf([block]))).trim();
    const [, key, written] = /^([a-z_]+): (\S.*)$/.exec(text) ?? [];
    if (!CLIP_FIELDS.includes(key) || lines.some((line) => line.key === key)) break;
    lines.push({ key, written, text, block });
  }
  const { source } = readClip(`---\n${lines.map((line) => line.text).join('\n')}\n---\n`);
  const kept = lines.filter((line) => String([source[line.key] ?? ''].flat().join(', ')) !== line.written);
  return { source, rest: [...kept.map((line) => line.block), ...content.slice(lines.length)] };
}

const marked = (node, types) => Boolean(node.marks?.some((mark) => types.includes(mark.type)) || node.content?.some((child) => marked(child, types)));

// Chapters that look like filed clips: any that starts with a clip's source lines, and everything in the Research book, since a
// clip with no source has no lines. Which of them really are clips is for the author to say.
function filedClips(workspace) {
  const project = workspace.open();
  const research = researchBook(workspace);
  return workspace.chaptersIn({ scope: 'project' }).flatMap((chapter) => {
    const book = project.ancestor(chapter.id, 'book');
    // Most chapters can't be clips, which is seen without taking them apart.
    if (book?.id !== research && !/source_|accessed: /.test(chapter.body)) return [];
    const { source, rest } = splitFiled(chapter.body);
    const sourced = ['source_url', 'source_title', 'source_author', 'source_date', 'accessed'].some((key) => source[key]);
    if (!sourced && (!research || book?.id !== research)) return [];
    // What a record can't hold stays with the chapter in the Trash.
    const stays = [];
    if (project.listChildren(chapter.id).some((child) => child.kind === 'comment' && !child.trashedAt)) stays.push('comments');
    if (marked({ content: rest }, [HIGHLIGHT_MARK, TEXT_MARK])) stays.push('highlighting and letter colours');
    return [{ id: chapter.id, title: chapter.title, book: book?.title ?? '', line: sourced ? sourceLine(source) : '', words: wordsIn(rest), stays }];
  });
}

// The ticked chapters become sources and go to the Trash, all in one step. Files on a chapter go with its source.
function moveClips(workspace, ids) {
  const project = workspace.open();
  const offered = new Set(filedClips(workspace).map((clip) => clip.id));
  const wanted = [...new Set(Array.isArray(ids) ? ids : [])];
  if (!wanted.length || !wanted.every((id) => offered.has(id))) throw new Error('Those chapters have changed. Look at the list again.');
  const research = researchBook(workspace);
  project.db.transaction(() => {
    for (const id of wanted) {
      const chapter = project.getItem(id);
      const book = project.ancestor(id, 'book');
      const { source, rest } = splitFiled(chapter.body);
      // A clip filed in one of the author's own books was about that book.
      const books = book && book.id !== research ? [book.id] : [];
      const made = fileSource(workspace.records, { title: chapter.title, source, blocks: rest, books });
      for (const child of project.listChildren(id)) {
        if (child.kind === 'attachment' && !child.trashedAt) project.moveItem(child.id, { parentId: made.id });
      }
      workspace.trashItem(id);
    }
  })();
  return { moved: wanted.length, outline: workspace.outline() };
}

// A source's pictures and files, with what can be done with each.
function sourceFiles(workspace, id) {
  if (!workspace.records.holdsFiles(id)) return [];
  return workspace.open().listAttachments(String(id)).map((file) => ({ ...file, ...abilities(file.name) }));
}

module.exports = { fileSource, filedClips, moveClips, sourceFiles };
