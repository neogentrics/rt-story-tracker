// Takes the shared theme (neogentrics/recon-theme) into this app at a tag. The same method as scripts/core-sync.mjs,
// which does the work: see it for how it stays safe.
//
//   node scripts/theme-sync.mjs v0.1.0            copy the theme files and write theme.lock
//   node scripts/theme-sync.mjs v0.1.0 --check    compare the copies here with that tag; writes nothing
//   --source <url or folder>                      where to clone from (default: the GitHub repository)
//
// Taking a tag in also remakes the app's own table of themes from the copies (theme-data.mjs).
// The copies and theme.lock are committed, so building and testing the app need no access to recon-theme.
// test/theme.test.mjs recomputes the hashes offline and fails if a copy was edited, removed or added to.
//
// Never edit a file under src/renderer/shared/. Change it in recon-theme, tag it there, and run this with the new tag.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { run, sync as syncShared, verify as verifyShared } from './core-sync.mjs';
import { DATA, write } from './theme-data.mjs';

export const THEME = {
  repository: 'neogentrics/recon-theme',
  pieces: ['theme'],
  // Everything in recon-theme's theme/ folder, taken in as one piece: the looks, the picker, the fonts and each family of font. A
  // family left out of this list is a family this app doesn't carry.
  merge: {
    theme: ['theme', 'fonts', 'font-atkinson-hyperlegible-next', 'font-lexend', 'font-opendyslexic', 'font-inter', 'font-literata', 'font-jetbrains-mono'],
  },
  into: 'src/renderer/shared',    // the page's bundle takes these in; the stylesheets load them from here
  lock: 'theme.lock',
  script: 'scripts/theme-sync.mjs',
};

export const verify = (root) => verifyShared(root, THEME);
export const sync = (options) => syncShared({ ...options, module: THEME });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Ends the run itself if anything went wrong.
  run(THEME);
  if (!process.argv.includes('--check')) {
    write(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
    console.log(`Wrote ${DATA}`);
  }
}
