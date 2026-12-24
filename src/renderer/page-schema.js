// What each kind of page can hold: everything that can be in its saved text. The pages build their editors from these, and check
// saved text against them before loading it (../shared/readable.js).
//
// Anything added here is something older versions can't hold, so it needs a new step in ../main/storage/schema.js too.
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { HighlightMark, TextColourMark } from './colour-marks.js';
import { CitationMark } from './citation-mark.js';
import { Picture } from './picture-node.js';
import { CommentMark } from './comments.js';
import { DocumentQuote } from './document-quote.js';
import { MentionMark } from './mentions.js';
import { Subscript, Superscript } from './script-marks.js';
import { HEADING_LEVELS } from './text-styles.js';

const kit = (levels) => [StarterKit.configure({ blockquote: false, code: false, codeBlock: false, link: false, heading: { levels } }), DocumentQuote];
const aligned = () => TextAlign.configure({ types: ['heading', 'paragraph'] });

// A table's cells hold paragraphs and nothing else, which every export can write.
const tables = () => [Table.configure({ resizable: false }), TableRow, TableHeader.extend({ content: 'paragraph+' }), TableCell.extend({ content: 'paragraph+' })];

// A chapter. The colours come after the comment and the record link, so their spans go around these.
export const chapterContent = ({ onOpenRecord } = {}) => [
  ...kit(HEADING_LEVELS),
  aligned(),
  ...tables(),
  Picture,
  Superscript,
  Subscript,
  CommentMark,
  MentionMark.configure({ onOpen: onOpenRecord }),
  CitationMark.configure({ onOpen: onOpenRecord }),
  HighlightMark,
  TextColourMark,
];

// A record's notes. They can be imported or pasted with raised and lowered words and aligned lines in them, so the editor has to
// know those, or the next save would lose them. Record pages have no alignment buttons, but the editor's own keys work. (Alignment
// needed no new step: 3.12.0, which doesn't hold it in notes, shows such notes and drops only the alignment.)
export const notesContent = ({ onOpenRecord } = {}) => [...kit([2, 3]), aligned(), Superscript, Subscript, MentionMark.configure({ onOpen: onOpenRecord })];

// A record's notes for print, which link to nothing.
export const printNotesContent = () => [...kit([2, 3]), aligned(), Superscript, Subscript];
