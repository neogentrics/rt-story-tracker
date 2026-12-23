'use strict';
// Closing never loses work: the page half (docs/close-guard.md). Plain logic, no DOM and no Electron.
//
// Closing a tab, a window or the app saves what already has a place, and asks where to save what never had one.
// There is no "close without saving". The app says what is open:
//
//   { path,             where it is saved, or empty/null if it never was; read again after every save
//     pending(),        true while closing now would lose something (an untouched, empty new document: false)
//     show(),           bring it in front of the user, before anything is asked about it (optional)
//     save(),           save it where it is
//     saveAs() }        ask where, and save it there
//
// save() and saveAs() answer true, or { ok, cancelled, reason }. Neither may overwrite a change made outside the app
// without asking; a refusal there is { ok: false, reason }.

async function attempt(action) {
  try {
    const result = await action();
    return result === true ? { ok: true } : result || { ok: false };
  } catch (err) {
    return { ok: false, reason: err?.message || String(err) };
  }
}

/**
 * Save everything in `items`, one at a time. `failed(item, reason)` tells the user a save didn't work and answers
 * 'save-as' to try another place, or anything else to go back to the app.
 * Resolves to { ok: true } only when nothing is pending; otherwise { ok: false, item, reason, cancelled } and the
 * caller must not close anything.
 */
async function saveBeforeClosing(items, { failed }) {
  for (const item of items) {
    for (let round = 0; item.pending(); round += 1) {
      if (round === 3) return { ok: false, item, reason: 'still-unsaved' };
      await item.show?.();
      let result = await attempt(() => (item.path ? item.save() : item.saveAs()));
      while (!result.ok) {
        if (result.cancelled) return { ok: false, item, cancelled: true };
        if ((await failed(item, result.reason)) !== 'save-as') return { ok: false, item, reason: result.reason };
        result = await attempt(() => item.saveAs());
      }
    }
  }
  return { ok: true };
}

module.exports = { saveBeforeClosing };
