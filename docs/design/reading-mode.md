---
title: "Design: Reading mode"
subtitle: A big, quiet page for reading and listening, built on Focus mode, and a book layout
author: Recon Towers Dev Department
date: 2026-11-30
updated: 2026-12-22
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

Editing, comments, two pages side by side, turning pages instead of scrolling, bookmarks, and looking words up. Two pages side by side and turning pages came in 4.0, as the [book layout](#book-layout).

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

# Book layout

For **4.0**. A second layout **inside** Reading mode, beside the big page above. It is not a second mode: it has the same
header, the same reading bar, the same paragraph marking, the same read aloud engine and voices, the same lock rules and the
same text that can't be changed. Only the page is different: **two pages side by side, like an open book, turned instead of
scrolled.** The big page stays as it is and stays the first choice for someone who doesn't ask for the book.

## What you see

- **Getting in:** three ways, all into Reading mode. **View, Reading Mode, Book Layout** (no key until you give it one in Keyboard
  Shortcuts), a **Book layout** button beside the *Reading mode* button above the page, and the **Layout** button in Reading
  mode's own header, which swaps between *Book layout* and *Single page* without leaving. **F9** opens whichever you used last. The
  choice is remembered on this computer.
- **The spread:** the chapter's words cut into pages the size of the window, two pages side by side with the fold between them. It
  is made of **one** copy of the words, set in columns and shown two at a time, so find in the words, selecting, copying and read
  aloud work as they do on the big page. The title stands at the top of the first page.
- **Fitted to the window:** the page is as tall as the space allows, about two thirds as wide as it is tall, as books are. A
  window too narrow for two readable pages shows **one page at a time** (the same layout, one page). Resizing the window, or
  changing the text size, cuts the pages again and **stays on the words you were reading**, not on the page number.
- **Text size** is the layout's own, from 14 to 32 pixels, starting at 18, with the same **A−** and **A+**. The big page keeps its
  own.
- **A line below the spread** says *Pages 3 and 4 of 12*, kept for screen readers as a status. There is no page number on the
  paper itself apart from a small one at the foot of each page.
- **Turning pages, with read aloud off or on:**
  - **Page-edge buttons**, a tall button down each outer edge, named *Next page* and *Previous page*. On the left edge they mean
    previous in a left-to-right book and next in a right-to-left one.
  - **Arrow keys:** → turns on and ← back in a left-to-right book, and the other way round in a right-to-left one. **Page Down** and
    **Page Up** always turn on and back. **Home** and **End** go to the first and last page.
  - **Swipe:** a finger or a pen dragged across the pages, at least 48 pixels and more across than up or down. Dragging with a
    mouse selects words, as everywhere, and doesn't turn.
  - **Click** on a page-edge button. Clicking in the words still chooses where reading starts, as on the big page.
- **Arrows in this layout turn pages**, where on the big page they step by sentence. The *‹* and *›* buttons on the reading bar
  still step by sentence, and *«* and *»* by paragraph. While it is reading, turning a page by hand makes reading go on from the
  first sentence on the spread you turned to, so what is read is what is in front of you.

## Direction

- **Left to right** (default) or **right to left**. Right to left **mirrors the spread**: the first page is on the right, the pages
  turn the other way, the edge buttons, the arrow keys and the swipe mean the opposite, and the pile of pages is thicker on the
  other side. Each paragraph keeps its own direction, set by its first strong letter, so an Arabic paragraph in a left-to-right book
  (or an English one in a right-to-left book) is not turned round.
- **The setting** has three values: **Follow the book** (default), **Left to right**, **Right to left**. *Follow the book* reads the
  **Language** in Book Details (a code such as `ar` or `he-IL`, or a name such as *Arabic*, *Hebrew*, *Persian*, *Farsi*, *Urdu*,
  *Pashto*, *Sindhi*, *Uyghur*, *Dhivehi*, *Kurdish (Sorani)*, *Yiddish* or *Syriac*, in English or in the language itself). A book
  with no language, or one that isn't written right to left, is left to right. A record has no book, so it is left to right.
- **A choice made by hand wins**, for every book, until it is set back to *Follow the book*. It is remembered on this computer.
- The reading order follows the direction: **left page, then right page in a left-to-right book; right page, then left page in a
  right-to-left one.** Because it is one run of text in columns, this is the order the sentences are already in.

## Read aloud in the book layout

- The reading bar, the engine, the voices, the speed, the pronunciation list and *Carry on to the next chapter* are the ones in the
  big page, not changed. The **paragraph being read** is marked as on the big page (a thick line down its side and a faint tint).
- It reads the spread in order, and **when the next sentence begins on the next spread, the page turns** (with the turn
  animation, if it is on) and reading goes on. A sentence that runs over the page edge is finished on the spread it began on.
  Turning never waits for the animation: the sentence is already being made and spoken as the page turns.
- If you turn a page yourself while it reads, it goes on from that spread (above). If you move to another chapter, it carries on
  as it does on the big page, from the first page.
- Without read aloud nothing here is different: the pages turn the same ways.

## The page turn

- **A short turn** of about 0.4 seconds: the page on the outer side lifts, swings to the fold edge-on, and the page that follows
  swings down on the other side, with a shadow that moves across the paper as it turns (the *curl*). It is made of CSS transforms and
  the Web Animations API, with no library. The pages being turned are static copies, made only for the turn and thrown away after.
- **Its own switch,** *Page-turn effect*, in Reading mode's header in this layout. On by default, remembered on this computer.
- **Off, or *reduce motion* on the computer: the pages simply change.** No turn, no shadow movement. The switch says *off (the
  computer asks for less motion)* when it's the computer that decided. A turn that's still going when the next one is asked for is
  finished at once, so fast turning or fast reading never queues.
- **Licence:** all of it is written here. No outside code is used, so there is no licence to check.

## How the pages are laid out

Pagination is **CSS columns**: the words are in a tall strip, each column is one page's text, and a spread is two of them. Moving to
a page is moving the strip sideways by a whole number of pages, so a page never cuts a line in half (the text height is a whole
number of lines). Which page a sentence is on is worked out from where it is drawn.

The sums are in `src/shared/book-layout.js`, which has no screen: the size of the page and the number of pages per spread for a
window; which page a position is on; the spread a page is in; where *next* goes, with the direction taken into account, for a key,
an edge button and a swipe; the direction a book's language asks for; the thickness of the pile of pages on each side; and the plan
of a page turn. `src/renderer/book-sheet.js` draws it.

**Not a pixel-perfect book.** The pages are not the same as the pages RT Press would make for the book. A chapter's page count here is
the window's, not the printer's.

## Paper looks

How the book looks **printed**, chosen from the choices the printers actually sell. RT Press, which sets the real pages, already names
them, and the names are used as they are (`src/main/press/settings.js` in RT Press), with *Your theme's page* added for no print look at
all, which is the default.

| Choice (RT Press's name) | Paper | Ink | What's drawn |
|---|---|---|---|
| **Your theme's page** | the theme's | the theme's | The page as the theme draws it, with the look's texture quietly under the words, as on the big page. Nothing else is added except the pages' edges and the fold. |
| **Black ink, white paper** (`black-white`) | white | black | Greys only: every colour a writer used is shown in grey, as a black and white print shows it. |
| **Black ink, cream paper** (`black-cream`) | warm cream | black | As above, on cream. |
| **Black ink, groundwood paper** (`black-groundwood`) | tan, like newsprint | black | As above, on a tan, rougher paper. |
| **Standard colour** (`standard-colour`) | white | colour | The theme's own colours and the writers' colours, a little less rich (standard colour is printed on the lighter paper with a matte finish, and is less sharp and rich than premium). |
| **Premium colour** (`premium-colour`) | white | colour | The same, a little richer, with a faint sheen. |

Why these and no others. **KDP, Lulu and Barnes & Noble Press all sell the same three things**: black ink on white or on cream
paper, black ink on cheaper groundwood paper (KDP and B&N Press, not Lulu), and colour ink, which they print on **white paper
only**, as *standard* colour and richer *premium* colour. So there is no cream colour book: the list can't offer one, because no
printer does. Lulu names its stocks by weight (60# cream, 60# white, 80# coated white) and B&N Press by weight too (50 lb cream,
50 lb white, 70 lb white, 38 lb groundwood); the weights aren't shown, because the look doesn't change with them. Read on
22 December 2026 from:

- KDP: [Print options](https://kdp.amazon.com/en_US/help/topic/G201834180) (ink and paper, and that colour is white paper only).
- Lulu: [What is the difference between paper types](https://help.api.lulu.com/en/support/solutions/articles/64000254623-what-is-the-difference-between-paper-types-)
  and [Lulu's Book Product Type Options](https://blog.lulu.com/lulus-book-product-type-options/).
- Barnes & Noble Press: [Trim Sizes and Paper Stock](https://help-press.barnesandnoble.com/hc/en-us/articles/5358034341275-Trim-Sizes-and-Paper-Stock).
- RT Press's own reading of the three, with the page limits for each, in `docs/design/print-rules.md` and
  `docs/design/print-rules-other-platforms.md` there.

**The feel, for every choice but the first:**

- **Paper grain:** a fine speckle, coarser on groundwood. It is drawn so that it only moves *away* from the ink (lighter under dark
  words), as the shared looks do, so it can never make a word harder to read than the paper's own colour does.
- **Page edges:** the pile of pages down the outside of each side, thicker on the side with more pages still to turn: with half the
  book read, both are the same.
- **The fold:** a soft shadow into the middle of the spread, on both pages, darker at the crease.
- **The curl:** while a page turns, the turning page darkens towards the fold and casts a moving shadow onto the page beneath.
- **Black and white** also drops the colour from the page's marks (highlighting, letter colours, the paragraph being read's tint
  keeps its line, which is shape, not colour). **Colour** leaves them. On paper, highlighting and letter colours are shaded for a light
  page, as they are in an export, whatever the theme.
- **Reduced transparency** (the computer's setting) drops the grain, the sheen and every shadow's softness: flat paper, a hard edge
  and a plain line for the fold. **High Contrast, forced colours and *more contrast*** show the theme's flat page and no paper at all.

**Contrast.** The ink on each paper is chosen and checked so that the words are at least **7 to 1** against the paper's colour
*as it is at its darkest* (the grain only lightens it). `test/book-layout.test.cjs` checks all five paper looks and the theme's
page. `test/e2e/book-layout.e2e.cjs` measures the page and the ink from the screen in a light, a dark and a coloured theme, in every
paper look, and the paragraph being read in each.

The choice is **remembered on this computer** (not in the project, because it's about how this person likes to read, not about the book).

## Keys in the book layout

| Key | Does |
|---|---|
| → / ← | Turn on / back in a left-to-right book. The other way round in a right-to-left one. |
| Page Down / Page Up | Turn on / back, whichever way the book runs. |
| Home / End | The first page, the last page. |
| Space | Play or pause, as ever. |
| + and − | Bigger and smaller text. |
| Esc | Leaves, as ever. |

## How it's checked (book layout)

- `test/book-layout.test.cjs`: the pagination sums (page size for many windows, one page or two, pages to a spread, the page a
  position is on, the spread a page is in, the last spread, one page left over), the direction (each key, edge and swipe in both
  directions; the language names and codes; a manual choice winning), the pile of pages, the plan of a turn, the settings that are
  saved and the junk that isn't, and the contrast of every paper look.
- `test/e2e/book-layout.e2e.cjs`, in the real app, with made-up chapter text: Reading mode opens in the book layout from the toolbar
  and from the menu; two pages; turning on and back by each way in a left-to-right book **and in a right-to-left one** (the first
  page on the right; the arrow keys, edge buttons and a synthetic swipe each go the opposite way); the page that is shown after a
  resize; the turn animation on, and off, and off for *reduce motion*; read aloud with a stand-in voice turning the page at the
  page's end and reading on, in both directions, left page then right page and the reverse; the paper looks changing what's drawn;
  and nothing saved.

## What was decided (book layout)

Settled by the owner on 22 December 2026, except where it says *chosen here*. Those are the plainest option, and listed in the pull
request to be changed.

| | Question | Decided |
|:-:|---|---|
| 12 | A second mode, or inside Reading mode? | Inside it, as a choice of layout. Same bar, same reading. |
| 13 | Two pages and a turn, or a scroll in two columns? | Two pages, turned. |
| 14 | Direction | Left to right by default, right to left on a choice, following the book's language when it's known; a choice by hand wins; remembered. |
| 15 | Read aloud | Reads the spread in order, marks the paragraph, turns the page with a flip and reads on. |
| 16 | The flip | A short turn, no library, its own switch, plain swap for reduced motion. |
| 17 | Paper and ink | The printers' own choices, with RT Press's names. |
| 18 | *Chosen here:* arrows turn pages in this layout instead of stepping by sentence | The bar's buttons still step by sentence. |
| 19 | *Chosen here:* the choices are one setting each, for the whole computer, not one for each book | Plainest. A book that needs its own can follow its language. |
| 20 | *Chosen here:* a narrow window shows one page, not two squeezed | Two squeezed pages can't be read. |
| 21 | *Chosen here:* colour ink on cream or groundwood isn't offered | No printer sells it. |
| 22 | *Chosen here:* F9 opens the layout last used | One key, no surprise. |
