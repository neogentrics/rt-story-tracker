'use strict';
// The author's settings for this computer. They aren't inside any project, so a project looks right wherever it opens.
const fs = require('node:fs');
const path = require('node:path');
const { cleanSettings } = require('../shared/themes');
const { writeFileSafely } = require('./storage/keys');

class Settings {
  constructor(root) {
    this.file = path.join(root, 'settings.json');
    const saved = this.read();
    this.values = cleanSettings(saved);
    // Theme names from an older version are moved over once, and kept that way.
    if (typeof saved.theme === 'string' && saved.themeNames !== this.values.themeNames) this.write();
  }

  read() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return {};
    }
  }

  save(changes) {
    // Read aloud's settings are several, and a change names only the ones it changes.
    const readAloud = changes?.readAloud ? { readAloud: { ...this.values.readAloud, ...changes.readAloud } } : {};
    // A theme picked by itself is shown as it is: light or dark goes by it, unless the change says.
    const mode = changes?.theme !== undefined && changes.mode === undefined ? { mode: '' } : {};
    this.values = cleanSettings({ ...this.values, ...changes, ...mode, ...readAloud });
    this.write();
    return this.values;
  }

  write() {
    writeFileSafely(this.file, `${JSON.stringify(this.values, null, 2)}\n`);
  }
}

module.exports = { Settings };
