'use strict';
// Waits until a check in the window that has to ask the app something is true. Playwright's waitForFunction can't: an async check
// gives it a promise, which it takes as true at once, so it never waits. (test/e2e-waits.test.cjs keeps that from coming back.)
module.exports = async function until(window, check, arg, { timeout = 15000 } = {}) {
  const end = Date.now() + timeout;
  while (!(await window.evaluate(check, arg))) {
    if (Date.now() > end) throw new Error(`Not so after ${timeout}ms: ${check}`);
    await window.waitForTimeout(100);
  }
};
