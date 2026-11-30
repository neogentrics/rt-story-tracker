// What each kind of page can hold: everything that can be in its saved text. The pages build their editors from these, and check
// saved text against them before loading it (../shared/readable.js).
//
// Anything added here is something older versions can't hold, so it needs a new step in ../main/storage/schema.js too.
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { HighlightMark, TextColourMark } from './colour-marks.js';
import { CommentMark } from './comments.js';
import { MentionMark } from './mentions.js';
import { Subscript, Superscript } from './script-marks.js';
import { HEADING_LEVELS } from './text-styles.js';

const kit = (levels) => StarterKit.configure({ code: false, codeBlock: false, link: false, heading: { levels } });

// A chapter. The colours come after the comment and the record link, so their spans go around these.
export const chapterContent = ({ onOpenRecord } = {}) => [
  kit(HEADING_LEVELS),
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Superscript,
  Subscript,
  CommentMark,
  MentionMark.configure({ onOpen: onOpenRecord }),
  HighlightMark,
  TextColourMark,
];

// A record's notes. They can be imported or pasted with raised and lowered words in them, so the editor has to know those.
export const notesContent = ({ onOpenRecord } = {}) => [kit([2, 3]), Superscript, Subscript, MentionMark.configure({ onOpen: onOpenRecord })];

// A record's notes for print, which link to nothing.
export const printNotesContent = () => [kit([2, 3]), Superscript, Subscript];

// Records have no alignment buttons, and notes brought in with alignment lose only that.
export const NOTES_LEAVE_OUT = ['textAlign'];
