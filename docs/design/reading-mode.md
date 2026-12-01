---
title: "Design: Reading mode"
subtitle: A big, quiet page for reading and listening, built on Focus mode
author: Recon Towers Dev Department
date: 2026-11-30
tags: [design, reading, read-aloud]
---

# Reading mode

For reading a chapter or a record comfortably, by eye or by ear. For **3.13**
([issue 75](https://github.com/neogentrics/rt-story-tracker/issues/75)). The [choices](#what-was-decided) were settled on
1 December 2026.

It's built on **Focus mode**, which already hides the top bar, the lists and the formatting bar. Focus mode stays as it
is, for writing. Reading mode hides the app the same way, and then shows the words on **a page of its own**: a copy to
read from, apart from the writing page. Nothing can be typed in it and nothing in it saves, so reading can't change a
word. Making the writing page read-only and back again would have risked a save that nobody asked for.

## What you see

- **Getting in:** a button with a pair of glasses beside Focus mode, with the words *Reading mode* on it in a wide
  window, the same in **View**, and a key. It opens whatever you're on: the chapter on the page you last used, or the
  record you have open. With neither, it says to open one.
- **The page:** only the title and the text, centred, in large type. No lists, formatting bar, comments, word counts,
  find bar or second page. The app's menu bar is hidden too, where it sits inside the window. Your underline, highlight and
  text colours show.
- **How much of the screen:** the window is maximised, and put back as it was when you leave. One that was already maximised
  or full screen stays so.
- **Along the top:** **A−** and **A+** for the text size, **Previous** and **Next** chapter, and a plain
  **Leave reading mode** button. They're always in sight, so there's nothing to hunt for. Previous and Next stay within
  the book. If it was reading, it reads on from the top of the chapter you move to.
- **Along the bottom:** the reading bar, the same one as now, there from the start. Nothing is read until you press play.
  It has play and pause, back and on by sentence and by paragraph, speed, voice and stop.
- **Nothing can be changed.** You can scroll, select and copy. Anything not yet saved is saved before you go in, and after
  that nothing is.
- **Leaving** after moving to another chapter leaves the writing page on that chapter.
- **Text size** is Reading mode's own, from 18 to 40 pixels, starting at 24, and remembered on this computer. The writing
  page keeps its own size, from 14 to 28.

## Read aloud

- The same engine (shared, from `recon-core`, and not changed here), voices, pronunciation list and settings.
- **The paragraph being read is highlighted**: a thick line down its left side and a faint tint. The sentence keeps the
  underline it has now. The tint is the theme's own, weak enough not to pass for your highlighting. High Contrast has
  the line and no tint.
- The page follows the reading. If you scroll away, it comes back at the next sentence, as now.
- *Carry on to the next chapter* works as set. Reading starts at the top of what's in view, or where you last clicked.
  Clicking the title starts at the top.
- The bar's stop button leaves the bar there, ready to start again.
- If you go in while it's already reading, it carries on. If you leave while it's reading, it stops.

## A record

A record shows as a page to read: its name and number, each field that has something in it as *label: value*, then its
notes. Empty fields, the list of what links to it and the editing controls are left out. Read aloud reads it in that order.

Read aloud only reads chapters today, so **reading a record aloud is new work**. The page is made in memory from the
record, and nothing is written. In a kind that keeps versions, it shows what the record page shows you, your own notes
included.

## Keys

| Key | Does |
|---|---|
| F9 | Into Reading mode, and out. It can be changed in Keyboard Shortcuts. |
| Esc | Leaves, and stops any reading, in one press. A window or menu that's open closes first. |
| Space | Play or pause. On a button, it presses the button. |
| ← and → | Back and on a sentence. |
| Ctrl+Shift+U | Play or pause, as now. |
| ↑ ↓, Page Up, Page Down, Home, End | Scroll. |
| + and − | Bigger and smaller text. |
| Tab | Moves through the buttons, with the focus plainly shown. |

Ctrl with + or − still zooms the whole app. A command that needs the rest of the app, such as Find or New Chapter,
leaves Reading mode first and then does its job. Ones that open a window of their own, such as Print, Export and
Preferences, open over it.

## The lock

- **Lock Project, the computer locking or sleeping, and the lock after idle time** work as now. When you ask for a lock,
  or the computer does, reading aloud stops at once, in Reading mode or not, even if the lock itself has to wait.
  Reading mode goes with the project, and only the lock screen is left. No words from it stay on screen.
- **Reading aloud still counts as using the app** while it's playing and getting somewhere. Paused or finished, it doesn't.
- Scrolling, keys and moving the mouse count, as now. **Reading by eye without touching anything doesn't**: an open
  page alone would hold the project open after you'd walked away.
- After unlocking, the project opens in the ordinary view.

## Printing

There's no print button. **Print** (Ctrl+P) opens the same window it does today, over Reading mode, and on a project with
a password it asks for the password as it does now. What prints looks the way printing looks now, not like the large type
on screen.

## Look and colours

Your theme, colours and page font. The page you read on stays flat in every look, as the writing page does. **Metallic**
and **Glass** finish the bars and buttons, using the shared look files as they are. High Contrast stays flat throughout.

## Small windows

- The window can be as small as 640 by 400, or smaller on a screen with less room.
- The text keeps its size and the margins shrink. It never scrolls sideways.
- The bars wrap onto a second line. They never cover the text. In a narrow window, some buttons show only their picture,
  and keep their names for screen readers and tooltips.

## Not in 3.13

Editing, comments, two pages side by side, turning pages instead of scrolling, bookmarks, and looking words up.

## How it's checked

- `test/e2e/reading-mode.e2e.cjs`, in the real app: in and out; the page, which can't be typed in; read aloud with a
  stand-in voice, with the highlight following it; records; the keys; 640×400, 1024×768 and 1920×1080, in the usual and the
  largest letters; each way of locking while it reads; the lock after idle time; and that reading saves nothing.
- `test/e2e/look.e2e.cjs` measures the words and the marked paragraph from the pixels on screen, in every theme and look,
  at 1200×800 and 640×480.
- `test/e2e/accessibility.e2e.cjs`: every control has a name, and it can be used from the keyboard.
- `test/reading-mode.test.cjs`: how a record becomes a page, what's done to the window, and the saved text size.

The tests can't show what a real Windows window does when it's maximised and loses its menu bar. That needs a look on
Windows.

## What was decided

Settled by the owner on 1 December 2026, each as proposed.

| | Question | Decided |
|:-:|---|---|
| 1 | The request said "like RT Markdown Reader's". The Reader's notes, up to 3.14.0, list no reading mode. Is a particular screen meant? | No. It's as described on this page. |
| 2 | How much of the screen? | Maximise, and put it back on leaving. F11 still gives full screen. |
| 3 | Read only, or can you still type? | Read only. |
| 4 | Highlight the paragraph being read, or fade the others? | Highlight it, and keep the sentence underline. |
| 5 | While it's reading, does one Esc leave? | Yes, one press. |
| 6 | A record whose kind keeps versions: your own notes too? | Everything the record page shows you. |
| 7 | Should Reading mode being open hold off the lock after idle time? | No. Read aloud and touching the app count. |
| 8 | Which keys? | F9 in and out, Space to play and pause. |
| 9 | Its own text size? | Yes, starting at 24. |
| 10 | After unlocking, go back into Reading mode? | No. The ordinary view. |
| 11 | Do the later releases on the roadmap each move up a number? | Yes at first. Replaced the same day: 3.13 holds Connect Claude, Reading mode and the Tutorial, so later releases keep their numbers. |
