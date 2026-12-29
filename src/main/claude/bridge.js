'use strict';
// The helper Claude Desktop and Claude Code start to reach RT Story Tracker. It speaks MCP (JSON-RPC, one message per line) on standard
// input and output, and passes each tool call to the running app, which decides everything: see server.js and tools.js. It runs as plain
// Node, from this app's own program with ELECTRON_RUN_AS_NODE, so it mustn't use Electron or anything but Node.
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const readline = require('node:readline');

const NAME = 'rt-story-tracker';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const NOT_RUNNING = 'RT Story Tracker isn’t reachable. Ask the writer to open the app and turn on Connect Claude, in Preferences under AI and Claude.';

const string = (description) => ({ type: 'string', description });
const chapterId = string('The chapter’s id, as get_project or search gives it.');
const recordId = string('The record’s id, as list_records or search gives it.');
const oldText = string('The words to replace, copied exactly from the text. They must appear there only once. Paragraphs are separated by a blank line. Empty only where the whole text is empty.');
const newText = string('The words to put in their place. A blank line starts a new paragraph.');
const reason = string('A short reason, shown to the writer.');
const field = string('The field’s name as get_record gives it, or “name” for the record’s name, or “notes” for its notes.');
const value = { description: 'The new value for a field or the name: text, a number, true or false, a date as YYYY-MM-DD, a story date written as get_record’s written_like shows, one of the choices, or a list (of choices, of record ids for a link, or of series and book names). Not used for notes.' };

const object = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const reads = { readOnlyHint: true };
const adds = { readOnlyHint: false, destructiveHint: false };
const edits = { readOnlyHint: false, destructiveHint: true };

const bookId = string('The book’s id, as get_project gives it.');
const anyId = (what) => string(`The id of ${what}, as get_project gives it.`);
const yesNo = (description) => ({ type: 'boolean', description });
const fieldShape = () => object({
  name: string('The field’s name.'),
  kind: { type: 'string', enum: ['text', 'longtext', 'number', 'choice', 'date', 'storydate', 'link', 'series', 'yesno'], description: 'storydate is a date on the story’s calendar; link points at records; series points at series or books.' },
  choices: { type: 'array', items: { type: 'string' }, description: 'For a choice field.' },
  many: yesNo('Whether it can hold several.'),
  link_to: string('For a link field, the id of the kind it points at. Leave out for any.'),
}, ['name', 'kind']);
const press = 'Send a finished book to RT Press, to be set up for print. Call it first without confirmed: it answers with the question to ask and what the book holds. Only after the writer says yes, call it with confirmed true. It returns at once. If RT Press then asks whether to open the book, answer with the rt-press connector’s get_app and answer_question if you have it.';

const TOOLS = [
  { name: 'get_project', description: 'The project that’s open in RT Story Tracker: what you may do in it, its books and chapters with their ids, and its kinds of record. Start here.', inputSchema: object({}), annotations: reads },
  { name: 'read_chapter', description: 'A chapter’s saved text.', inputSchema: object({ chapter_id: chapterId }, ['chapter_id']), annotations: reads },
  { name: 'search', description: 'Search the open project’s chapters and records for words or a phrase.', inputSchema: object({ query: string('The words to look for.') }, ['query']), annotations: reads },
  { name: 'list_records', description: 'The records (characters, places and so on) in the open project, by kind, with each kind’s fields.', inputSchema: object({ kind_id: string('Only this kind. Leave out for all.') }), annotations: reads },
  { name: 'get_record', description: 'One record: its fields, notes, what links to it, and its frozen revisions.', inputSchema: object({ record_id: recordId }, ['record_id']), annotations: reads },
  { name: 'get_revision', description: 'A frozen revision of a record, as it was. Frozen revisions can never be changed.', inputSchema: object({ record_id: recordId, revision: { type: 'integer', description: 'The revision’s number.' } }, ['record_id', 'revision']), annotations: reads },
  { name: 'suggest_chapter_edit', description: 'Suggest a change to a chapter. It waits in a list in the app until the writer accepts or rejects it; you don’t wait for the answer.', inputSchema: object({ chapter_id: chapterId, old_text: oldText, new_text: newText, reason }, ['chapter_id', 'old_text', 'new_text']), annotations: adds },
  { name: 'suggest_record_edit', description: 'Suggest a change to one part of a record. It waits in a list until the writer accepts or rejects it. For notes give old_text and new_text; for a field or the name give value.', inputSchema: object({ record_id: recordId, field, value, old_text: oldText, new_text: newText, reason }, ['record_id', 'field']), annotations: adds },
  { name: 'edit_chapter', description: 'Change words in a chapter yourself. Only where the writer chose Read and write. The chapter as it was is kept, and the writer can put it back.', inputSchema: object({ chapter_id: chapterId, old_text: oldText, new_text: newText, reason }, ['chapter_id', 'old_text', 'new_text']), annotations: edits },
  { name: 'edit_record', description: 'Change one part of a record yourself. Only where the writer chose Read and write. A record under canon lock gets a suggestion instead. For notes give old_text and new_text; for a field or the name give value.', inputSchema: object({ record_id: recordId, field, value, old_text: oldText, new_text: newText, reason }, ['record_id', 'field']), annotations: edits },
  { name: 'add_chapter', description: 'Add a new chapter at the end of a book or a part. Only where the writer chose Read and write.', inputSchema: object({ book_id: string('The id of a book or a part, as get_project gives it.'), title: string('The chapter’s title.'), text: string('Its text. A blank line starts a new paragraph.'), reason }, ['book_id', 'title']), annotations: adds },
  { name: 'add_record', description: 'Add a new record of a kind the project has. Only where the writer chose Read and write.', inputSchema: object({ kind_id: string('The kind’s id, as get_project gives it.'), name: string('The record’s name.'), fields: { type: 'object', description: 'Field names with their values.' }, notes: string('Notes. A blank line starts a new paragraph.'), number_range: string('Give its number from this range of the kind’s numbers.'), reason }, ['kind_id', 'name']), annotations: adds },
  { name: 'get_catalog', description: 'Every book in the open project: status, words, which chapters are done, to-dos and where each was sent.', inputSchema: object({}), annotations: reads },
  { name: 'get_book_details', description: 'A book’s details: author, description, ISBNs, dedication and the rest.', inputSchema: object({ book_id: bookId }, ['book_id']), annotations: reads },
  { name: 'get_reading_order', description: 'The books in publication order and in story order.', inputSchema: object({}), annotations: reads },
  { name: 'list_comments', description: 'The writer’s comments on a chapter.', inputSchema: object({ chapter_id: chapterId }, ['chapter_id']), annotations: reads },
  { name: 'list_bookmarks', description: 'The bookmarks in the open project.', inputSchema: object({}), annotations: reads },
  { name: 'list_recordings', description: 'The recordings kept in the open project, and the chapter or record each one belongs to.', inputSchema: object({}), annotations: reads },
  { name: 'transcribe_recording', description: 'Turn a recording into text on the writer’s computer, kept as a new research note or a new chapter. Only where the writer chose Read and write. Nothing is written over. It can take as long as the recording does.', inputSchema: object({ recording_id: string('As list_recordings gives it.'), keep_as: { type: 'string', enum: ['note', 'chapter'], description: 'What to make of it. A research note unless the writer asked for a chapter.' }, book_id: string('For a chapter, the book it goes in.') }, ['recording_id']), annotations: adds },
  { name: 'list_found', description: 'Names and dates the app picked out of the writing that are not confirmed yet, each with the sentence it came from. They were found by rules, so some will be wrong.', inputSchema: object({}), annotations: reads },
  { name: 'scan_for_names', description: 'Look through one whole book for people, places, objects, groups and dates, and add what is new as not confirmed. Only where the writer chose Read and write.', inputSchema: object({ book_id: bookId }, ['book_id']), annotations: adds },
  { name: 'keep_found', description: 'Keep what was found, as the writer says. You can rename one or say what it is. Removing is the writer’s to do in the app. Only where the writer chose Read and write.', inputSchema: object({ ids: { type: 'array', items: { type: 'string' }, description: 'As list_found gives them. Leave out to keep all.' }, name: string('A better name, for one.'), what: { type: 'string', enum: ['character', 'place', 'object', 'group'], description: 'What it is, for one.' } }), annotations: edits },
  { name: 'list_kind_templates', description: 'Ready-made sets of record kinds that can be added.', inputSchema: object({}), annotations: reads },
  { name: 'press_status', description: 'Whether RT Press is there, and what became of the last book sent to it.', inputSchema: object({}), annotations: reads },
  { name: 'list_projects', description: 'The projects the writer has let you into. Works with no project open.', inputSchema: object({}), annotations: reads },
  { name: 'open_project', description: 'Open another project the writer has let you into.', inputSchema: object({ project_id: string('As list_projects gives it.') }, ['project_id']), annotations: adds },
  { name: 'show', description: 'Bring a chapter or a record up on the writer’s screen.', inputSchema: object({ id: anyId('a chapter or a record') }, ['id']), annotations: adds },
  { name: 'read_aloud', description: 'Have the app read a chapter aloud to the writer.', inputSchema: object({ chapter_id: chapterId }, ['chapter_id']), annotations: adds },
  { name: 'stop_reading_aloud', description: 'Stop the reading aloud.', inputSchema: object({}), annotations: adds },
  { name: 'send_to_press', description: press, inputSchema: object({ book_id: bookId, confirmed: yesNo('True only after the writer has said the book is finished and ready to be sent.') }, ['book_id']), annotations: adds },
  { name: 'export_book', description: 'Save a copy of a book, a chapter or the whole project as a file, in the writer’s Documents. Never writes over an earlier copy.', inputSchema: object({ id: anyId('a book, a chapter or the project'), format: { type: 'string', enum: ['docx', 'pdf', 'epub', 'md', 'html', 'odt', 'rtf', 'txt', 'xml'] } }, ['id', 'format']), annotations: adds },
  { name: 'export_universe_bible', description: 'Save everything that is canon as one file in the writer’s Documents.', inputSchema: object({}), annotations: adds },
  { name: 'export_everything', description: 'Save the whole project as ordinary files in a new folder in the writer’s Documents.', inputSchema: object({}), annotations: adds },
  { name: 'open_in_reader', description: 'Send a copy of a chapter or a book to RT Markdown Reader.', inputSchema: object({ id: anyId('a chapter or a book') }, ['id']), annotations: adds },
  { name: 'backup_now', description: 'Back up to the folder the writer chose.', inputSchema: object({}), annotations: adds },
  { name: 'add_comment', description: 'Add a comment to a chapter, without changing its words. Begin it with “Bookmark:” to make a bookmark.', inputSchema: object({ chapter_id: chapterId, text: string('The comment.') }, ['chapter_id', 'text']), annotations: adds },
  { name: 'rename', description: 'Rename the project, a series, a book, a part, a chapter or a kind of record. A record is renamed with edit_record. Only where the writer chose Read and write.', inputSchema: object({ id: anyId('what to rename'), title: string('The new name.'), reason }, ['id', 'title']), annotations: edits },
  { name: 'move', description: 'Move a chapter, part, book or series. Only where the writer chose Read and write.', inputSchema: object({ id: anyId('what to move'), into_id: anyId('where it goes: a book, part, series or the project'), before_id: anyId('what it goes before there; leave out to put it at the end'), reason }, ['id', 'into_id']), annotations: edits },
  { name: 'add_series', description: 'Add a new series. Only where the writer chose Read and write.', inputSchema: object({ title: string('Its name.'), reason }, ['title']), annotations: adds },
  { name: 'add_book', description: 'Add a new book. Only where the writer chose Read and write.', inputSchema: object({ title: string('Its title.'), series_id: anyId('a series; leave out for none'), reason }, ['title']), annotations: adds },
  { name: 'add_part', description: 'Add a new part to a book. Only where the writer chose Read and write.', inputSchema: object({ book_id: bookId, title: string('Its title.'), reason }, ['book_id', 'title']), annotations: adds },
  { name: 'duplicate', description: 'Copy a book or a chapter. Only where the writer chose Read and write.', inputSchema: object({ id: anyId('a book or a chapter'), reason }, ['id']), annotations: adds },
  { name: 'mark_chapter_done', description: 'Mark a chapter done, or not done. Only where the writer chose Read and write.', inputSchema: object({ chapter_id: chapterId, done: yesNo('False to unmark it.') }, ['chapter_id']), annotations: edits },
  { name: 'set_book_status', description: 'Set where a book stands: Planning, Drafting, Revising and so on. Only where the writer chose Read and write.', inputSchema: object({ book_id: bookId, status: string('The status.') }, ['book_id', 'status']), annotations: edits },
  { name: 'set_book_details', description: 'Change some of a book’s details, or its kind (form: empty for chapters, short, or picture; a picture book also has trim and textSize). Only where the writer chose Read and write.', inputSchema: object({ book_id: bookId, details: { type: 'object', description: 'Names with their new values, as get_book_details gives them.' } }, ['book_id', 'details']), annotations: edits },
  { name: 'set_page', description: 'Lay out a page of a picture book. layout: words-below, words-above, words-around, words-on-picture, picture-only, words-only or spread. side: left or right. place: top, middle or bottom. panel: light, dark or none. fit: fill or whole. note: for the illustrator. alt: describes the picture. The writer chooses the picture. Only where the writer chose Read and write.', inputSchema: object({ chapter_id: chapterId, layout: string('The layout.'), side: string('Which side.'), place: string('Where the words sit.'), panel: string('Behind the words.'), fit: string('How the picture fits.'), note: string('Note to the illustrator.'), alt: string('What the picture shows.') }, ['chapter_id']), annotations: edits },
  { name: 'set_word_goal', description: 'Set the word goal of a chapter or of the project. 0 takes it off. Only where the writer chose Read and write.', inputSchema: object({ id: anyId('a chapter or the project'), words: { type: 'integer', minimum: 0 } }, ['id', 'words']), annotations: edits },
  { name: 'add_todo', description: 'Add a to-do to a book, or to the project. Only where the writer chose Read and write.', inputSchema: object({ text: string('What to do.'), book_id: anyId('a book; leave out for the project') }, ['text']), annotations: adds },
  { name: 'tick_todo', description: 'Tick a to-do, or untick it. Only where the writer chose Read and write.', inputSchema: object({ todo_id: string('As get_catalog gives it.'), book_id: anyId('its book; leave out for a to-do of the project'), done: yesNo('False to untick it.') }, ['todo_id']), annotations: edits },
  { name: 'jot_idea', description: 'Keep a story idea for later. Only where the writer chose Read and write.', inputSchema: object({ text: string('The idea.'), title: string('A short name; leave out to use its first line.') }, ['text']), annotations: adds },
  { name: 'add_record_kind', description: 'Add ready-made kinds of record. Only where the writer chose Read and write.', inputSchema: object({ template_id: string('As list_kind_templates gives it.') }, ['template_id']), annotations: adds },
  { name: 'freeze_record', description: 'Keep a frozen version of a record for one book, in a kind that keeps versions. Only where the writer chose Read and write.', inputSchema: object({ record_id: recordId, book_id: bookId }, ['record_id', 'book_id']), annotations: adds },
  { name: 'replace_all', description: 'Replace words everywhere in a book or the whole project. Ask the writer first, and tell them how many places changed. Only where the writer chose Read and write.', inputSchema: object({ find: string('The words to find.'), replace_with: string('The words to put there.'), book_id: anyId('a book; leave out for the whole project'), match_case: yesNo('Only the same capitals.'), whole_word: yesNo('Only whole words.'), reason }, ['find', 'replace_with']), annotations: edits },
  { name: 'list_changes', description: 'What you have changed, and the suggestions still waiting. Only where the writer chose Read and write.', inputSchema: object({}), annotations: reads },
  { name: 'undo_change', description: 'Put back one of your own changes. Additions stay: only the writer takes those away. Only where the writer chose Read and write.', inputSchema: object({ change_id: string('As list_changes gives it.') }, ['change_id']), annotations: edits },
  { name: 'accept_suggestion', description: 'Accept a waiting suggestion, only when the writer says to. Only where the writer chose Read and write.', inputSchema: object({ suggestion_id: string('As list_changes gives it.') }, ['suggestion_id']), annotations: edits },
  { name: 'get_calendar', description: 'The story’s calendar: its eras, months and units, how a date is written, and the calendars kept on this computer.', inputSchema: object({}), annotations: reads },
  { name: 'set_calendar', description: 'Set up or change the story’s calendar. Ask get_calendar first and give every era and month the calendar should have, not only new ones. Nothing a date already uses can be taken away. Only where the writer chose Read and write.', inputSchema: object({ preset: { type: 'string', enum: ['normal', 'own'], description: '“normal” for ordinary dates, “own” for the story’s own reckoning.' }, eras: { type: 'array', items: object({ id: string('From get_calendar, for an era that’s already there.'), name: string('Such as Third Age.'), short: string('Such as TA.'), down: yesNo('True if its years count down.'), last: { type: 'integer', description: 'Its last year, if it ended.' } }) }, months: { type: 'array', items: object({ id: string('From get_calendar, for a month that’s already there.'), name: string('The month’s name.'), days: { type: 'integer', description: 'How many days.' } }) }, units: { type: 'array', items: object({ name: string('A span of the story’s own, such as moon.'), count: { type: 'integer' }, of: string('day, month, year or a unit above it.') }) }, name: string('A name for the calendar.'), use_kept: string('The name of a kept calendar to use, instead of the rest.'), keep: yesNo('Also keep it for other projects.') }), annotations: edits },
  { name: 'get_views', description: 'The saved views of a kind’s list of records, and, for one of them, the records it shows in its order.', inputSchema: object({ kind_id: string('As get_project gives it.'), view: string('A view’s name, to list its records.') }, ['kind_id']), annotations: reads },
  { name: 'save_view', description: 'Save a view of a kind’s list of records: a new one, or a change to the one of that name. What isn’t given stays as it was. No view is taken away. Only where the writer chose Read and write.', inputSchema: object({ kind_id: string('As get_project gives it.'), name: string('The view’s name.'), new_name: string('To rename it.'), shows_as: { type: 'string', enum: ['table', 'cards', 'tree'] }, filters: { type: 'array', description: 'Every filter has to pass.', items: object({ field: string('A field’s name, or Name, Number or Last changed.'), test: { type: 'string', enum: ['contains', 'is', 'not', 'more', 'less', 'before', 'after', 'has', 'filled', 'empty', 'yes', 'no'] }, value: string('What to test against. For a link, a record’s id. Leave out for filled, empty, yes and no.') }, ['field', 'test']) }, sort: object({ field: string('A field’s name.'), direction: { type: 'string', enum: ['up', 'down'] } }, ['field']), columns: { type: 'array', items: { type: 'string' }, description: 'The fields a table shows, by name.' } }, ['kind_id', 'name']), annotations: edits },
  { name: 'number_record', description: 'Give a record a number: the next free one in a named range, or one you name. Only where the writer chose Read and write.', inputSchema: object({ record_id: recordId, range: string('A number range’s name.'), number: { type: 'integer' } }, ['record_id']), annotations: edits },
  { name: 'add_kind', description: 'Make a new kind of record with the writer’s own fields, such as Ships or Spells. Only where the writer chose Read and write.', inputSchema: object({ name: string('The kind’s name, plural, such as Ships.'), fields: { type: 'array', items: fieldShape() }, record_word: string('What one is called, if not “Record”.'), number_prefix: string('To number its records, such as SH-. Leave out for no numbers.') }, ['name']), annotations: adds },
  { name: 'change_kind', description: 'Change a kind of record: add fields, rename fields, add choices, or say which fields the Timeline reads. No field or choice is ever taken away. rename changes the kind’s own name. Only where the writer chose Read and write.', inputSchema: object({ kind_id: string('As get_project gives it.'), add_fields: { type: 'array', items: fieldShape() }, rename_fields: { type: 'array', items: object({ field: string('Its name now.'), to: string('Its new name.') }, ['field', 'to']) }, add_choices: { type: 'array', items: object({ field: string('A choice field’s name.'), choices: { type: 'array', items: { type: 'string' } } }, ['field', 'choices']) }, timeline_parts: { type: 'object', description: 'Which field plays each part, by field name: when, until, after, where, who, series, inside, founded, destroyed, born, died.', additionalProperties: { type: 'string' } }, record_word: string('What one is called.'), number_prefix: string('The prefix of its numbers.'), number_digits: { type: 'integer', description: 'How many digits its numbers show, 1 to 8.' }, number_ranges: { type: 'array', description: 'Ranges to add, or to move by the same name, such as one for each series.', items: object({ name: string('The range’s name.'), from: { type: 'integer' }, to: { type: 'integer' } }, ['name', 'from', 'to']) }, keep_versions: yesNo('True to keep frozen versions of its records. This can’t be turned off again, so ask the writer first.') }, ['kind_id']), annotations: edits },
  { name: 'get_timeline', description: 'The Timeline: events in order with their dates, places and people, events with no date, and the clashes between them.', inputSchema: object({}), annotations: reads },
  { name: 'set_up_timeline', description: 'Add the kinds of record the Timeline needs (events and places), if they aren’t there. Only where the writer chose Read and write.', inputSchema: object({}), annotations: adds },
  { name: 'mark_clash', description: 'Say a clash on the Timeline is meant, so it stops being warned about, or warn about it again. Only when the writer says so. Only where they chose Read and write.', inputSchema: object({ key: string('As get_timeline gives it.'), meant: yesNo('False to warn about it again.') }, ['key']), annotations: edits },
  { name: 'list_sources', description: 'The research sources in the project, how each reads, how often it’s cited, and the citation styles.', inputSchema: object({}), annotations: reads },
  { name: 'add_source', description: 'Add a research source. Only give what you know: never guess a detail of a source. Only where the writer chose Read and write.', inputSchema: object({ title: string('The source’s title.'), type: { type: 'string', enum: ['article', 'book', 'chapter', 'report', 'web', 'thesis', 'other'] }, authors: string('Such as “Smith, Ann; Lee, Bo”.'), editors: string('The same form.'), year: string('Four digits.'), month: string('1 to 12.'), day: string('1 to 31.'), publication: string('The journal or the book it’s in.'), volume: string(''), issue: string(''), pages: string('Such as 12-19.'), publisher: string('Or the university, for a thesis.'), place: string('Where it was published.'), edition: string(''), doi: string(''), url: string('Its web address.') }, ['title']), annotations: adds },
  { name: 'bring_in_sources', description: 'Bring in many sources, from Zotero on this computer or from BibTeX or CSL JSON text. Ones already there aren’t made again. Only where the writer chose Read and write.', inputSchema: object({ from_zotero: yesNo('True to ask Zotero, which has to be open.'), text: string('The BibTeX or CSL JSON.'), format: { type: 'string', enum: ['bibtex', 'json'] } }), annotations: adds },
  { name: 'cite_source', description: 'Put a citation in a chapter, right after words that are there once. It reads in the project’s style. Only where the writer chose Read and write.', inputSchema: object({ chapter_id: chapterId, source_id: string('As list_sources gives it.'), after_text: string('The words it goes after, copied exactly.'), locator: string('A page or place, such as 12 or chap. 3.'), narrative: yesNo('True for “Smith (2019)” in a sentence.'), reason }, ['chapter_id', 'source_id', 'after_text']), annotations: edits },
  { name: 'set_citation_style', description: 'Choose the style citations are written in. Every citation is written out again. Only where the writer chose Read and write.', inputSchema: object({ style: string('A style’s name from list_sources.') }, ['style']), annotations: edits },
  { name: 'list_press_changes', description: 'Changes RT Press has sent back that are waiting. Without book_id, which books have some. With it, each change and a sign to give back.', inputSchema: object({ book_id: bookId }), annotations: reads },
  { name: 'finish_press_changes', description: 'Keep or leave each change RT Press sent back. Read them to the writer and ask which to keep first. A change that’s left is gone from the list. Only where the writer chose Read and write.', inputSchema: object({ book_id: bookId, sign: string('As list_press_changes gives it.'), choices: { type: 'object', description: 'Each change’s key with true to keep it or false to leave it. Every change has to be there.', additionalProperties: { type: 'boolean' } } }, ['book_id', 'sign', 'choices']), annotations: edits },
  { name: 'create_project', description: 'Start a new project and open it. You aren’t let into the new one until the writer chooses a level for it. Only where they chose Read and write for the open project.', inputSchema: object({ title: string('The project’s name.') }, ['title']), annotations: adds },
];

function version() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
}

// One short connection for each call. The key is read each time, because it changes whenever the connector starts.
function askApp(dir, method, params) {
  return new Promise((resolve, reject) => {
    let info;
    try {
      info = JSON.parse(fs.readFileSync(path.join(dir, 'connector.json'), 'utf8'));
    } catch {
      reject(new Error(NOT_RUNNING));
      return;
    }
    let waiting = '';
    let settled = false;
    let socket = null;
    const finish = (settle, answer) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      settle(answer);
    };
    socket = net.connect(info.endpoint, () => socket.write(`${JSON.stringify({ token: info.token, id: 1, method, params })}\n`));
    socket.setEncoding('utf8');
    socket.on('error', () => finish(reject, new Error(NOT_RUNNING)));
    socket.on('close', () => finish(reject, new Error(NOT_RUNNING)));
    socket.on('data', (chunk) => {
      waiting += chunk;
      const at = waiting.indexOf('\n');
      if (at < 0) return;
      let reply;
      try {
        reply = JSON.parse(waiting.slice(0, at));
      } catch {
        finish(reject, new Error(NOT_RUNNING));
        return;
      }
      if (reply.error) finish(reject, new Error(reply.error));
      else finish(resolve, reply.result);
    });
  });
}

// The answer to one JSON-RPC message, or null where none is owed.
async function respond(message, ask) {
  const { id, method, params } = message ?? {};
  if (id === undefined || id === null) return null;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[1],
        capabilities: { tools: {} },
        serverInfo: { name: NAME, title: 'RT Story Tracker', version: version() },
        instructions: 'Works with the one project that’s open in RT Story Tracker, only as far as the writer allows. Call get_project first. The writer’s words are theirs: suggest rather than change unless asked to change them.',
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call':
      try {
        if (!TOOLS.some((tool) => tool.name === params?.name)) throw new Error('Unknown tool.');
        const result = await ask(params.name, params.arguments ?? {});
        return ok({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
      } catch (error) {
        return ok({ content: [{ type: 'text', text: error.message }], isError: true });
      }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
  }
}

function main() {
  const at = process.argv.indexOf('--dir');
  const dir = at > 0 ? process.argv[at + 1] : '';
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let busy = 0;
  let ended = false;
  const leaveWhenDone = () => {
    if (ended && busy === 0) process.stdout.write('', () => process.exit(0));
  };
  lines.on('line', async (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    busy += 1;
    const reply = await respond(message, (name, args) => askApp(dir, name, args));
    if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
    busy -= 1;
    leaveWhenDone();
  });
  lines.on('close', () => {
    ended = true;
    leaveWhenDone();
  });
}

if (require.main === module) main();

module.exports = { NAME, NOT_RUNNING, PROTOCOLS, TOOLS, askApp, respond };
