'use strict';
// The fonts a person adds (recon-theme v0.7.0, section 8): kept as plain files in one folder inside this app's data folder, never
// uploaded. The folder side is the theme's own fonts-folder.mjs, which checks every file again because the window isn't trusted. It
// is an ES module and the main process is not, so the build bundles it into dist/fonts-folder.cjs, as it does the voice workers.
const path = require('node:path');

const bundleIn = (appPath) => path.join(appPath, 'dist', 'fonts-folder.cjs');

// `bundle` is where the built file is: tests point it at one they built themselves.
function fontStorage(dir, { bundle } = {}) {
  const { createFolderStorage } = require(bundle);
  return createFolderStorage(dir);
}

// The four things the window can ask for. A font's bytes cross as bytes and its name as a name: the folder side decides whether it is
// a name it would have made itself, so nothing here is a path the window chose.
function registerFonts({ handle, dir, appPath }) {
  let storage = null;
  const here = () => {
    storage ??= fontStorage(dir, { bundle: bundleIn(appPath) });
    return storage;
  };
  handle('fonts:list', () => here().list());
  handle('fonts:read', (id) => here().read(String(id)));
  handle('fonts:write', (meta, bytes) => here().write({ id: String(meta?.id ?? '') }, new Uint8Array(bytes)));
  handle('fonts:remove', (id) => here().remove(String(id)));
}

module.exports = { bundleIn, fontStorage, registerFonts };
