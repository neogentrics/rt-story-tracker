'use strict';
// Calendars as plain files, to define a story world's reckoning once: saved to a file, read from one, and kept in a list on this
// computer for other projects. Like the settings, that list isn't encrypted.
const fs = require('node:fs');
const { cleanCalendar } = require('../shared/calendar');

const FORMAT = 'rt-calendar';
const MAX_FILE = 200 * 1024;
const MAX_KEPT = 50;

// A calendar of the writer's own, as a file holds it.
function fileText(input) {
  const { preset, name = 'My calendar', ...calendar } = cleanCalendar(input);
  if (preset !== 'own') throw new Error('Normal dates are built in, so there’s nothing to save.');
  return `${JSON.stringify({ format: FORMAT, version: 1, name, ...calendar }, null, 2)}\n`;
}

function parseText(text) {
  let parsed = null;
  try {
    parsed = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch {
    // Said below.
  }
  if (parsed?.format !== FORMAT) throw new Error('That isn’t a calendar file.');
  if (parsed.version !== 1) throw new Error('That calendar file is from a newer Story Tracker.');
  return cleanCalendar({ ...parsed, preset: 'own' });
}

function readFile(file) {
  if (fs.statSync(file).size > MAX_FILE) throw new Error('That file is too big to be a calendar.');
  return parseText(fs.readFileSync(file, 'utf8'));
}

class Calendars {
  constructor(file) {
    this.file = file;
  }

  list() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8')).flatMap((item) => {
        try {
          return [cleanCalendar(item)];
        } catch {
          return [];
        }
      });
    } catch {
      return [];
    }
  }

  write(list) {
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(list));
    fs.renameSync(`${this.file}.tmp`, this.file);
    return list;
  }

  // One kept under the same name is replaced by the new one.
  keep(input) {
    const clean = cleanCalendar(input);
    if (clean.preset !== 'own') throw new Error('Normal dates are built in, so there’s nothing to keep.');
    const calendar = { ...clean, name: clean.name ?? 'My calendar' };
    const rest = this.list().filter((item) => item.name !== calendar.name);
    if (rest.length >= MAX_KEPT) throw new Error(`Up to ${MAX_KEPT} calendars can be kept. Forget one first.`);
    this.write([...rest, calendar].sort((a, b) => a.name.localeCompare(b.name)));
    return calendar;
  }

  forget(name) {
    return this.write(this.list().filter((item) => item.name !== String(name)));
  }
}

module.exports = { Calendars, fileText, parseText, readFile };
