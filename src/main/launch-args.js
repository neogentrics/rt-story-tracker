'use strict';
// What another Recon Towers app can ask this one for when it starts it. Only the exact words below are ever read, and only from the
// arguments the operating system gave: nothing here reaches a shell, a path or a file.

const SEND_TO = /^--send-to=(rt-press)$/;

// `--send-to=rt-press`: RT Press wants a book from this app (its "Import from RT Story Tracker"). It is the only app that can ask, and
// all it can ask is to be sent a book, which this app still asks the person about before anything leaves.
function sendToFrom(argv) {
  for (const arg of argv ?? []) {
    const found = typeof arg === 'string' ? SEND_TO.exec(arg) : null;
    if (found) return found[1];
  }
  return null;
}

module.exports = { sendToFrom };
