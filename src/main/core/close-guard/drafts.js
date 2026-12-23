'use strict';
// Closing never loses work, last resort (docs/close-guard.md). The system can end an app without waiting for it
// ("shut down anyway", a crash, a power cut). Work that has never been saved anywhere is therefore copied here while it
// is open, and offered again at the next start. Saved files are not copied: they are saved where they are.

const fs = require('fs');
const path = require('path');

function createDrafts(dir) {
  const file = (id) => path.join(dir, `${String(id).replace(/[^A-Za-z0-9_-]/g, '') || 'draft'}.json`);
  return {
    /** Keep (or replace) the copy of one unsaved piece of work. `draft` is any plain object the app can reopen. */
    keep(id, draft) {
      fs.mkdirSync(dir, { recursive: true });
      const target = file(id);
      fs.writeFileSync(`${target}.tmp`, JSON.stringify({ ...draft, id }));
      fs.renameSync(`${target}.tmp`, target);
    },
    /** It has been saved, or the user threw it away. */
    drop(id) { fs.rmSync(file(id), { force: true }); },
    list() {
      let names = [];
      try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return []; }
      return names.map((n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { return null; } }).filter(Boolean);
    },
  };
}

module.exports = { createDrafts };
