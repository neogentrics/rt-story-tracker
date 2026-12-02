---
title: "Design: the shared Looks in this app"
subtitle: How Solid, Metallic and Glass come from recon-theme, what this app supplies, and what it adds on top
author: Recon Towers Dev Department
date: 2026-11-29
tags: [design, themes, looks]
---

# The shared Looks in this app

From 3.12, Metallic and Glass come from `recon-theme`, the suite's private theme repository, at **v0.2.0**. This app's own
copies of those two Looks are gone. Solid has no rules of its own: it's the app's base styles. The themes are still this
app's own (`src/shared/themes.js`). This page replaces the list of selectors that was used to add this app's names to the
shared files. That list, name by name, is now in `recon-theme`'s own notes.

## Where things are

| File | What it is |
|---|---|
| `src/renderer/shared/theme/` | A copy of the shared `theme` module. **Never edited here** |
| `theme.lock` | The tag, the commit and a hash of each file. `test/theme.test.mjs` fails if a copy differs |
| `scripts/theme-sync.mjs` | Takes the module in at a tag: `node scripts/theme-sync.mjs v0.2.0` (add `--check` to only compare) |
| `src/renderer/page-styles.css` | What the window is built with: the app's styles, `glass.css`, `metallic.css`, then `looks-fit.css` |
| `src/renderer/looks-fit.css` | What this app's own themes need on top of the shared Looks |

The sync copies the whole module. `theme.css` and `brand.js` come with it and **nothing loads them**: sharing theme colours
is to be looked at later. Building and testing need no access to `recon-theme`.

## What this app has to supply

- **`data-app="story-tracker"` on `<html>`.** Without it the shared files style none of this app's names. It's there
  because other apps show documents whose own HTML can use the same everyday words.
- **The names the shared files know.** The formatting bar is `.format-bar` and the find bar is `.page-find`: the shared
  files use `.toolbar` and `.find-bar` for other things.
- **Each part's own colours.** The Looks work out how strong to be from the text on each part, and mix their finish from
  `--page` on that part. So the top bar, the panels and the windows each set `--text`, `--text-soft`, `--heading`, `--page`
  and `--chrome-border` (`style.css`). The find bar takes the page's colours.
- **Names only the shared theme had:** `--tabstrip-fill`, `--glass-desk` and `--code-bg`. On the top bar `--code-bg` is the
  bar's own tint, or the Write and Records switch would be white behind white words.

## What's added on top, and why

The shared files are measured with the shared theme's colours. With this app's themes, some words fell short, so
`looks-fit.css` does these:

| What | Why |
|---|---|
| The top bar is above what's under it | The shared Glass blurs behind the bar. That gave the bar a layer of its own, and the *More* menu opened behind the page |
| The top bar's two colours are a little deeper, with a gentler highlight, and in Glass nearly solid | White words fell to 2.5 to 1 over a pale desk |
| Top-bar buttons are tinted away from their words | A tint toward the words takes contrast from them |
| Lists and the formatting bar in Glass are less see-through | The desk behind some themes is bright |
| Small headings, the status bar, link-style buttons, file counts and Preferences section names use full-strength words | The softer colour fell short, or came close, on the finish |
| Link-style buttons have no plate | The plate took the contrast from their words |
| Links in windows are part way to the window's text colour | The accent alone came just short in Slate |
| The read-aloud bar and export box say they're in the page's colours reversed, their menus have light words, and in Glass they're nearly solid | Without their own colour names they couldn't be read at all: white on pale grey |
| In Glass the read-aloud bar and export box don't blur what's behind them | Nearly solid, they have nothing to show through, and on Windows' test computer, with no graphics card, the blur's layer was sometimes seen without the bar painted over it |
| The *More* menu is nearly solid in Glass | It opens inside the top bar, which has its own blur, so its blur can't reach the page. The page's words showed through sharp |
| A formatting button that's on has a line round it | The shared button background replaced the tint that said it was on |

## Colour

Highlight and letter colours are shaded for what's behind the page (`src/shared/colour.js`). The shared Glass draws the page
86% solid over the theme's desk colours, and `GLASS_PAGE` says the same. `test/theme.test.mjs` fails if a new version of
`glass.css` says otherwise.

## How it's checked

- `test/e2e/look.e2e.cjs` measures the real text from the pixels on screen in every theme and Look: at 1200×800, and at
  640×480 and 800×600; the quiet notes in Preferences; the lock screen; and the Help, Export and About windows.
- `test/e2e/colours.e2e.cjs` measures every highlight and letter colour.
- `test/e2e/word-like.e2e.cjs` measures the formatting bar's buttons, and that one that's on can be told apart.
- These run on Windows, macOS and Linux in CI. Fonts differ between them, which moves words onto other parts of a finish.

## Taking in a new version

1. Run `node scripts/theme-sync.mjs <tag>` with a computer that can read `recon-theme`.
2. Run `npm test` and the three end-to-end tests above, then all of them before a push.
3. If a rule in `looks-fit.css` is no longer needed, take it out.

A change to a shared rule is made in `recon-theme`, as a separate selector or inside `:where()`, so that no other app's
selector changes in what it matches or weighs.
