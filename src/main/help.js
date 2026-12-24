'use strict';
// Reads the Help Center's guides from the help folder, in their numbered order.
const fs = require('node:fs');
const path = require('node:path');
const { parseGuide } = require('../shared/help-guides');
const { SHORTCUTS, showKeys } = require('../shared/shortcuts');

const FOLDER = path.join(__dirname, '..', '..', 'help');

function loadGuides(folder = FOLDER) {
  return fs.readdirSync(folder)
    .map((name) => parseGuide(name, fs.readFileSync(path.join(folder, name), 'utf8')))
    .filter(Boolean)
    .sort((a, b) => a.number - b.number);
}

module.exports = { loadGuides, HELP_TOPICS: loadGuides(), SHORTCUTS, showKeys };
