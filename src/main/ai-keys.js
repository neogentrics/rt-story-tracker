'use strict';
// The keys for AI writing help, one per service, encrypted by the computer (Electron's safeStorage) in a file of their own.
// A key is typed by the writer, never put in settings, never logged and never handed to a window: a window learns only
// which services have one.
const nodeFs = require('node:fs');
const { PROVIDER_IDS, keyProblem } = require('./core/ai/providers');

function createKeyStore({ safeStorage, file, platform = process.platform, fs = nodeFs }) {
  // Nothing touches the keyring until a key is asked for: a locked keyring must not hold up the app's window.
  let held = null;

  function secure() {
    if (!safeStorage.isEncryptionAvailable()) return false;
    // On Linux with no keyring, "encryption" is a fixed password anyone can read, so nothing is saved that way.
    return !(platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text');
  }

  function read() {
    if (held) return held;
    held = {};
    try {
      const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
      for (const id of PROVIDER_IDS) if (typeof saved[id] === 'string') held[id] = saved[id];
    } catch { /* none saved, or it can't be opened here */ }
    return held;
  }

  function write() {
    if (!Object.keys(held).length) {
      fs.rmSync(file, { force: true });
      return true;
    }
    if (!secure()) return false;
    fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(held)), { mode: 0o600 });
    return true;
  }

  return {
    get: (provider) => read()[provider] ?? '',
    has: (provider) => Boolean(read()[provider]),
    /** Which services have a key: { anthropic: true, … }. Safe to show in a window. */
    saved: () => Object.fromEntries(Object.keys(read()).map((id) => [id, true])),
    /** Saves a key, or explains why not. `kept: false` means it works until the app closes: this computer can't store it safely. */
    set(provider, key) {
      const problem = keyProblem(provider, key);
      if (problem) return { error: problem };
      read()[provider] = key;
      return { kept: write() };
    },
    remove(provider) {
      delete read()[provider];
      write();
    },
  };
}

module.exports = { createKeyStore };
