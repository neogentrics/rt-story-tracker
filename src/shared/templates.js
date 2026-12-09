'use strict';
// Ways to start. A template is only a set of record types, made for you in one go. Nothing here is built into the app:
// once they're made they're ordinary types, and every field, choice and number can be changed or removed.
// `to` in a link field names another type in the same template by its key.

const STATUS = { name: 'Status', kind: 'choice', options: ['Draft', 'Frozen'] };

const TEMPLATES = [
  {
    id: 'novel',
    name: 'A single novel',
    summary: 'Characters and places, with a few fields to start. The plainest way to begin.',
    types: [
      {
        key: 'character',
        name: 'Character',
        fields: [
          { name: 'Role', kind: 'choice', options: ['Main', 'Supporting', 'Minor'] },
          { name: 'Age', kind: 'number' },
          { name: 'Appearance', kind: 'longtext' },
          { name: 'Wants', kind: 'longtext' },
          { name: 'Friends and family', kind: 'link', to: 'character' },
        ],
      },
      {
        key: 'place',
        name: 'Place',
        roles: { inside: 'Part of' },
        fields: [
          { name: 'Kind', kind: 'choice', options: ['City', 'Town', 'Building', 'Region', 'Other'] },
          { name: 'Part of', kind: 'link', to: 'place', many: false },
          { name: 'Description', kind: 'longtext' },
        ],
      },
    ],
  },
  {
    id: 'series',
    name: 'A series',
    summary: 'Characters, places, objects and groups that carry from book to book, with where each first appears.',
    types: [
      {
        key: 'character',
        name: 'Character',
        fields: [
          { name: 'Role', kind: 'choice', options: ['Main', 'Supporting', 'Minor'] },
          { name: 'First appears', kind: 'text' },
          { name: 'Books', kind: 'choice', many: true, options: [] },
          { name: 'Group', kind: 'link', to: 'group', many: false },
          { name: 'Appearance', kind: 'longtext' },
        ],
      },
      {
        key: 'place',
        name: 'Place',
        roles: { inside: 'Part of' },
        fields: [
          { name: 'Kind', kind: 'choice', options: ['City', 'Town', 'Building', 'Region', 'Other'] },
          { name: 'Part of', kind: 'link', to: 'place', many: false },
          { name: 'Ruled by', kind: 'link', to: 'group', many: false },
          { name: 'Description', kind: 'longtext' },
        ],
      },
      {
        key: 'object',
        name: 'Object',
        fields: [
          { name: 'Kind', kind: 'text' },
          { name: 'Owner', kind: 'link', to: 'character', many: false },
          { name: 'Found at', kind: 'link', to: 'place', many: false },
          { name: 'Description', kind: 'longtext' },
        ],
      },
      {
        key: 'group',
        name: 'Group',
        fields: [
          { name: 'Kind', kind: 'choice', options: ['Family', 'Order', 'Company', 'Army', 'Other'] },
          { name: 'Leader', kind: 'link', to: 'character', many: false },
          { name: 'Description', kind: 'longtext' },
        ],
      },
    ],
  },
  {
    id: 'universe',
    name: 'A shared universe',
    summary: 'Many series in one world. Numbered records, with a Draft or Frozen status, and room for number ranges per series.',
    types: [
      {
        key: 'character',
        name: 'Character',
        numbering: { prefix: 'C-', digits: 4 },
        fields: [
          STATUS,
          { name: 'Series', kind: 'choice', many: true, options: [] },
          { name: 'Home', kind: 'link', to: 'place', many: false },
          { name: 'Allies', kind: 'link', to: 'character' },
          { name: 'Summary', kind: 'longtext' },
        ],
      },
      {
        key: 'weapon',
        name: 'Weapon',
        numbering: { prefix: 'W-', digits: 3 },
        fields: [
          STATUS,
          { name: 'Made of', kind: 'link', to: 'material' },
          { name: 'Wielded by', kind: 'link', to: 'character' },
          { name: 'Summary', kind: 'longtext' },
        ],
      },
      {
        key: 'material',
        name: 'Material',
        numbering: { prefix: 'M-', digits: 3 },
        fields: [STATUS, { name: 'Found at', kind: 'link', to: 'place' }, { name: 'Summary', kind: 'longtext' }],
      },
      {
        key: 'place',
        name: 'Place',
        numbering: { prefix: 'P-', digits: 3 },
        roles: { inside: 'Part of' },
        fields: [
          STATUS,
          { name: 'Kind', kind: 'choice', options: ['Planet', 'Region', 'City', 'Building', 'Other'] },
          { name: 'Part of', kind: 'link', to: 'place', many: false },
          { name: 'Ruled by', kind: 'link', to: 'character', many: false },
          { name: 'Summary', kind: 'longtext' },
        ],
      },
    ],
  },
];

// The two kinds the timeline sets up when there's nothing to put on it yet. They aren't offered with the templates: they're made
// from the timeline, which uses the kinds already there where it can.
const TIMELINE_KINDS = {
  event: {
    key: 'event',
    name: 'Event',
    roles: { when: 'When', until: 'Until', after: 'After', series: 'Series or books', where: 'Where', who: 'Who' },
    fields: [
      { name: 'When', kind: 'storydate' },
      { name: 'Until', kind: 'storydate' },
      { name: 'After', kind: 'link', to: 'event' },
      { name: 'Series or books', kind: 'series' },
      { name: 'Where', kind: 'link', to: 'place' },
      { name: 'Who', kind: 'link' },
    ],
  },
  place: {
    key: 'place',
    name: 'Place',
    roles: { inside: 'Inside', founded: 'Founded', destroyed: 'Destroyed' },
    fields: [
      { name: 'Kind', kind: 'choice', options: ['Region', 'City', 'Town', 'Building', 'Other'] },
      { name: 'Status', kind: 'text' },
      { name: 'Ruler', kind: 'link', many: false },
      { name: 'Inside', kind: 'link', to: 'place', many: false },
      { name: 'Founded', kind: 'storydate' },
      { name: 'Destroyed', kind: 'storydate' },
    ],
  },
};

// The four kinds that have a screen of their own: lore pages, story ideas, dictionary words and research sources. A project has one of each at
// most, found by what it's for and not by its name, so it can be renamed. `parts` says which field plays which part, by name
// here and by ID once made. They're records like any other: every field can be changed or removed.
// What a citation needs, on a research source (3.15.3). A source's authors go in Author, as typed: "Smith, Jane; Lee, Kim", or
// "Jane Smith and Kim Lee", with a group's name in braces. Its year, or whole date, goes in Date. What a kind of source is decides how
// the citation is laid out, and Where it appeared is the journal, the book a chapter is in, or the website.
const SOURCE_KINDS = ['Journal article', 'Book', 'Chapter in a book', 'Doctoral thesis', 'Master’s thesis', 'Report', 'Web page', 'Other'];
const CITE_FIELDS = [
  { name: 'Kind of source', kind: 'choice', options: SOURCE_KINDS },
  { name: 'Editors', kind: 'text' },
  { name: 'Where it appeared', kind: 'text' },
  { name: 'Volume', kind: 'text' },
  { name: 'Issue', kind: 'text' },
  { name: 'Pages', kind: 'text' },
  { name: 'Publisher', kind: 'text' },
  { name: 'Place published', kind: 'text' },
  { name: 'Edition', kind: 'text' },
  { name: 'DOI', kind: 'text' },
];
const CITE_PARTS = { sourceKind: 'Kind of source', editors: 'Editors', container: 'Where it appeared', volume: 'Volume', issue: 'Issue', pages: 'Pages', publisher: 'Publisher', place: 'Place published', edition: 'Edition', doi: 'DOI' };

const STORY_KINDS = {
  lore: {
    key: 'lore',
    name: 'Lore',
    summary: 'Pages about your world, one inside another, each with room to write.',
    purpose: 'lore',
    roles: { inside: 'Inside' },
    parts: { tags: 'Tags' },
    fields: [
      { name: 'Inside', kind: 'link', to: 'lore', many: false },
      { name: 'Tags', kind: 'choice', many: true, open: true, options: [] },
    ],
  },
  idea: {
    key: 'idea',
    name: 'Idea',
    summary: 'Story ideas, jotted from anywhere, with tags and a status. One can become a book.',
    purpose: 'idea',
    parts: { status: 'Status', tags: 'Tags', books: 'Series or books' },
    fields: [
      { name: 'Status', kind: 'choice', options: ['New', 'Growing', 'Used', 'Set aside'] },
      { name: 'Tags', kind: 'choice', many: true, open: true, options: [] },
      { name: 'Series or books', kind: 'series' },
    ],
  },
  word: {
    key: 'word',
    name: 'Word',
    summary: 'This project’s dictionary: how a word is said and what it means. Read aloud and spelling use it.',
    purpose: 'word',
    parts: { forms: 'Other forms', say: 'Say it like', meaning: 'Meaning' },
    fields: [
      { name: 'Other forms', kind: 'text' },
      { name: 'Say it like', kind: 'text' },
      { name: 'Written pronunciation', kind: 'text' },
      { name: 'Meaning', kind: 'longtext' },
      { name: 'Language', kind: 'text' },
      { name: 'See also', kind: 'link', to: 'word' },
    ],
  },
  research: {
    key: 'research',
    name: 'Research',
    summary: 'Sources with their web address, authors and dates, your notes, and pictures and PDFs. Web clips are filed here, and a chapter can cite them.',
    purpose: 'research',
    cite: true,
    parts: { address: 'Web address', sourceTitle: 'Source title', author: 'Author', date: 'Date', read: 'Date read', category: 'Category', tags: 'Tags', about: 'For', books: 'For series or books', ...CITE_PARTS },
    fields: [
      { name: 'Web address', kind: 'text' },
      { name: 'Source title', kind: 'text' },
      { name: 'Author', kind: 'text' },
      { name: 'Date', kind: 'date' },
      { name: 'Date read', kind: 'date' },
      { name: 'Category', kind: 'choice', options: ['Lore', 'Character', 'Setting', 'Historical', 'Science', 'General'] },
      { name: 'Tags', kind: 'choice', many: true, open: true, options: [] },
      { name: 'For', kind: 'link' },
      { name: 'For series or books', kind: 'series' },
      ...CITE_FIELDS,
    ],
  },
};

module.exports = { CITE_FIELDS, CITE_PARTS, SOURCE_KINDS, STORY_KINDS, TEMPLATES, TIMELINE_KINDS };
