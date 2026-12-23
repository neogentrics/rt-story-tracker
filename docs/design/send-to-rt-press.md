# Send to RT Press

A plan, not built. The owner asked for it on 11 December 2026: when a book is finished, a button here opens it in RT Press, where
the person sets it up for KDP, Lulu or another printer. It's a row in [v4.0](../../ROADMAP.md#v40--where-every-book-stands),
because the button needs a book that can be marked finished. RT Press's side is in its own
`docs/design/working-with-the-suite.md`; this page is this app's side, and the two agree.

## What gets sent

The whole book, as one `.rtbook` file: a zip holding `book.json` (the structure and text, in the shape this app's print PDF and
EPUB exports already build), the cover, and the pictures. Not sent: records, notes, research, versions, and anything marked as
not part of the story. A **locked project is never sent**, the same rule as App Link.

The file holds the book unencrypted, so it's written to a private folder of this app's, never a shared one, and removed as soon as
RT Press says it has read it, or when this app next starts, whichever comes first. Chapters marked in-story arrive as documents;
the rest arrive as quotes (RT Press asked for the mark, before its v1.2).

### A file with a password

*File → This Project → Export for RT Press…* asks first, in plain words: *Protect this file with a password?*

- **Yes:** the person types a password twice in the app's own window (never on a command line, in a setting, in a log, in a file
  name or in an error). The same zip is sealed with `createSealer` from the shared `book-file` piece and written whole, to a
  temporary name beside the chosen one and then renamed over it, so a failed save never leaves half a book. The window says that RT
  Press will ask for this password, that it can be the book's password or a different one, and that a forgotten password can't be
  recovered. An empty password is refused, in the piece's own words, and so is one over 256 characters.
- **No:** the plain file, as before, with the warning *Anyone who has this file can read the book. Keep it out of synced folders
  and delete it when you are done.*

The password is read once, to make the key, and the piece zeroes what it owns. The password string the window and the app hold
until the call returns can't be zeroed from JavaScript, so it is kept as short a time as it can be. A project with a password is
refused in both cases, before anything is asked or built.

## How RT Press is found and opened

The same way the Apps panel finds every app: `installed/rt-press.json`, read by `src/main/installed.js`. `rt-press` is already in the
suite list. Four cases:

| RT Press is | What the button does |
|---|---|
| **Linked** (App Link on and paired) | Writes the file and sends its path with `open_document`. RT Press lists `rtbook` in what it `accepts`, so the protocol needs no change. RT Press opens and shows the book. |
| **Installed, not linked** | Starts it (`launchInstalled`) with the `.rtbook` path as its only argument, which RT Press opens like *File → Open a Book File…*. A person chose it, so no key is needed. |
| **Installed, linked, not running** | Starts it, waits for it to answer, then sends as for *Linked*. Gives up after a short wait and says so. |
| **Not installed** | The button says *Get RT Press*, which opens its page. *Save as .rtbook* still works, for opening it on another computer. |

## What the person sees

- **On a finished book,** in the Book Catalog from v4.0: a button, *Send to RT Press*. A book is finished when the person marks
  it so. Nothing is sent by itself.
- **On any book,** in the File menu under Export, the same command, so it never waits on the status.
- **First,** *Have you finished the book, and is it ready to be sent?*, over one line naming the book, its chapters, words and
  cover. *Yes, send it* sends what is already filled in. *No* goes back to the screen before. *Choose what goes* walks through
  chapters, order, pages and layout, and ends by asking again.
- **After,** *Opened in RT Press*. If RT Press can say where it landed, *Where this was sent* records it with the date.
- **Sending again** is a refresh: RT Press keeps its layout choices and shows which pages moved. The book there is read-only;
  *Fix in RT Story Tracker* in RT Press opens the chapter back here.

## What has to exist first

| Needed | Whose | State |
|---|---|---|
| A finished status on a book | This app, 4.0 Book catalog | Planned |
| The `.rtbook` writer, with a test book that round-trips | This app, *File → This Project → Export for RT Press…* | Merged (#98), not released |
| A password for the saved file: the zip sealed in the format of RT Press's `docs/design/rtbook.md`, using the shared `book-file` piece (recon-core v0.6.0) | This app, the same command, which now asks *Protect this file with a password?* | Open as a pull request, not released |
| A way to mark in-story documents | This app: *In-story document*, a `blockquote` with `attrs.kind: "document"`; a plain `blockquote` stays a quote | Merged (#97), not released |
| RT Press reading `rtbook` over App Link, `attrs.kind`, a path as its only launch argument and `--link-all=<app id>` | RT Press, its v1.7 | Planned; asked of RT Press |
| Starting an app with `--link-all=rt-story-tracker` | This app, Link all | Open as a pull request (#96), not released |
| Optional `kind` and `placed` on App Link | App Link, small additions | Planned |

## Order

Chosen 12 December 2026: the in-story document style, then the `.rtbook` export, then *Send to RT Press*, then the button on a
finished book once the catalog has a finished status. The first two are in 4.0 and need no RT Press. *Send to RT Press* itself
waits until RT Press opens `.rtbook` files over App Link.

This can't be tested end to end until RT Press accepts books. Building the finished status and the `.rtbook` writer first costs
nothing, since *Save as .rtbook* works alone. The button itself ships with the first release after RT Press can open a book.

## Tests

Made-up book only. The `.rtbook` round-trips: write it, read it back, same chapters and words. A locked project refuses. The four
cases above each have a stand-in RT Press, as the other App Link tests do. The file is gone after a send, after a cancel, and
after a crash and restart.

## Open questions for the owner

1. Is the button *only* on finished books, or also under Export on any book? Planned as both.
2. Should *Send to RT Press* be its own release, or a row in 4.0? Planned as a row, because 4.0 makes the finished status.
