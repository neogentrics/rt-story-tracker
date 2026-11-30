// Playwright's waitForFunction passes at once when given an async check, whatever the check would have said, so a test that uses one
// that way proves nothing there. The end-to-end tests use test/e2e/until.cjs for those.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('no end-to-end test gives waitForFunction an async check', () => {
  const folder = path.join(__dirname, 'e2e');
  const files = fs.readdirSync(folder).filter((name) => name.endsWith('.cjs'));
  assert.ok(files.length > 20);
  const found = files.filter((name) => /waitForFunction\(\s*async\b/.test(fs.readFileSync(path.join(folder, name), 'utf8').replace(/^\s*\/\/.*$/gm, '')));
  assert.deepEqual(found, []);
});
