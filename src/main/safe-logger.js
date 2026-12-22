'use strict';
// A logger for a library that wants one (electron-updater's `logger`). It writes to the console and never throws. If whatever started
// the app captured its output and went away, the next console write throws "write EPIPE", and from inside the update library that
// would be an uncaught error in the main process. Same as RT Markdown Reader's safeLogger.

function safeLogger(sink = console) {
  const make = (level) => (...args) => {
    try {
      sink[level]?.(...args);
    } catch {
      // The output is gone: there is nobody to tell.
    }
  };
  return { info: make('info'), warn: make('warn'), error: make('error'), debug: make('debug') };
}

module.exports = { safeLogger };
