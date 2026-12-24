'use strict';
// How much Claude may do in a project. The names and the words are shared, so the window and the app can't say different things.

const LEVELS = [
  { id: 'off', label: 'Off', does: 'Claude can’t see this project.' },
  { id: 'read', label: 'Read only', does: 'Claude can read and search its books and records. Nothing can change.' },
  { id: 'suggest', label: 'Suggest', does: 'Claude can read, and suggest changes that wait for you to accept or reject. When you ask, it can also send a finished book to RT Press, export copies, back up and add comments.' },
  { id: 'write', label: 'Read and write', does: 'Claude changes things itself: words, records, names, where things are, and the book catalog. It can never delete anything. A record under canon lock only gets suggestions. This goes back to Suggest when you close the app.' },
];
const LEVEL_IDS = LEVELS.map((level) => level.id);
const levelLabel = (id) => (LEVELS.find((level) => level.id === id) ?? LEVELS[0]).label;
// Whether a project's level lets Claude do what needs `wanted`.
const atLeast = (level, wanted) => LEVEL_IDS.indexOf(level) >= LEVEL_IDS.indexOf(wanted);

const NEVER_WITH_PASSWORD = 'This project has a password, so Claude can never reach it, open or not.';
const GOES_TO_ANTHROPIC = 'This app sends nothing over the internet itself. What Claude reads goes to Anthropic through Claude’s own app, under your Claude account’s terms.';

module.exports = { GOES_TO_ANTHROPIC, LEVELS, LEVEL_IDS, NEVER_WITH_PASSWORD, atLeast, levelLabel };
