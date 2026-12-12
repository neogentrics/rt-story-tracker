# Book folder

Built, not released. It is a row in [v3.17](../../ROADMAP.md#v317--where-every-book-stands), planned as its own release after 3.17;
the number is the owner's call. This page is this app's side. The shared rules (the marker, the safe write, the device file names,
the still-syncing check, the first-start questions) are the `book-folder` piece of recon-core, taken in at v0.6.0, and are not
repeated here. The wording the owner decided is in recon-core's `ROADMAP.md`, in *Book folder: what the owner decided*.

## What it is

One folder holds one whole book for every Recon Towers app. This app owns one sub-folder of it, `story/`, and nothing else. (The name
comes from the marker, `recon-book.json`, and is `story` by default.) Another app's sub-folder, such as `press/`, is never read from
in a way that changes it, never written to, never renamed and never deleted.

**The book itself does not live in the folder.** The open project stays in this app's own storage, an encrypted SQLite database,
because a database in a synced folder can be damaged by half-synced writes. The folder gets **closed whole copies** only.

*File, This Project, Book Folder…* opens the window. It is in the family menu list and has no shortcut by default.

## A password is required

A book folder is turned on only for a project that has a password. A project without one is encrypted with the app's own key, which
is the same in every copy of the app, so it keeps out other programs but not a person who wants in. The window says so in plain
words and offers **Set a password…**, which is the app's existing set-password flow (recovery first, then the password); no new flow
was made. When the project has a password the person types it in the window. It is checked against the project's own keys (`Security.verifyPassword`), and then:

- it is kept **in memory only, for as long as the project is open**, and forgotten when the project closes, is locked again, or
  its password changes;
- it is never written to a file, a setting, a log or an error message. The tests walk the whole book folder, the app's settings
  and every message looking for it.

If the password is removed from the project, the book folder is turned off with a plain message. Nothing in the folder is deleted.

## Turning on

- **Make a new book folder.** The person picks a parent folder in the system dialog. A folder named for the book is made there
  (the name is chosen by recon-core's `afterNo`, so it is safe on every system), `story/` is made inside it, and **the marker is
  written last**, so a crash never leaves a folder that claims to be a book folder and isn't. Only `story/` is made.
- **Use a book folder I already have.** recon-core's `afterYes` reads the marker and the window says what it found: the book's
  title and which apps have folders there. A marker from a newer version of the format is refused with exactly *Update this app to
  open this book folder*. A folder with no marker is offered as a book folder only with a clear *Yes, make it a book folder*, and
  says what will be added (the marker and `story/`; nothing is moved, changed or deleted). A folder that is another book's is
  refused.
- A folder inside this app's own storage, or one that holds it, is refused: the live library is never inside a book folder.

The choice is stored **per project, in this app's settings file** (`book-folder.json` in app storage): the folder path and the
book id. It is **not** in the project database, because a path belongs to one computer and a project can be on several. It is
never in the marker, and the marker never holds a secret.

## Closed copies, one file per computer

A copy is the project as a closed `.rtstory` package, the same file *Export* makes. It is written to
`<folder>/story/`, named by recon-core's `fileNameFor('book', deviceId, 'rtstory')`, using **this computer's id**: a random id made
once per computer, kept in the app's settings, letters, digits and dashes only. It is written with `writeWhole`: a temporary file
in the same folder, then a rename, so a crash or a full disk leaves the previous copy in place (tested with an injected crash).
One file per computer, so two computers never write the same file; this app never touches another computer's file.

When a copy is made:

- **After a quiet time.** Each change to the project restarts a timer (120 seconds by default; a parameter, and the tests inject
  the timer, so nothing sleeps). A burst of typing makes one copy. A project that has not changed since the last copy makes none.
- **On closing the project.** A project is closed while it is still open to be read, so the closing step packs it on the spot
  and the write finishes straight after; quitting the app waits for it (for at most 30 seconds).
- **On request:** *Save a copy now*.

A book over 1 GiB with its attachments gets no copy and the window says so in plain words. (A choice made to keep a copy from
filling a synced folder; a later version can leave attachments out.)

## The sealed book.rtbook

When the book folder is on and the password is in memory, `story/book.rtbook` is kept up to date: the same `.rtbook` Export for RT
Press builds, **sealed** with the shared `book-file` piece using the password typed to turn the book folder on, and written whole
by the same safe write. The **plain** `.rtbook` is never written into a book folder, by any path; the tests check there is no
unsealed one in the tree and that the sealed one opens only with the password.

If the password is not in memory (the folder was turned on, the app restarted, and the project was opened some other way), the
file is not written and the window says, in plain words, that it will be written the next time the book folder is turned on or the
project is opened with the password. A book with no chapter yet says that too.

## Another computer has a newer copy

When a project opens, and again from the window, `listOtherDevices` lists the other computers' files in `story/`.

- A file that is **still changing or still syncing** is never read. `readSettled` checks that the size and time are steady across
  a short wait; if not, the window says *still syncing* (recon-core's words) and nothing is offered.
- If a settled copy is **newer** than this book, the person sees which computer, when, and three choices: **Use theirs**,
  **Keep mine**, **Keep both**. Nothing merges, and nothing is chosen for them.
  - **Use theirs** asks first, naming what will be replaced (*Replace "…" on this computer with their copy?*). Yes puts the open
    book in the Trash for 30 days and opens their copy. A locked project's Trash title is *Locked project*, as everywhere. If this
    computer's password cannot open their copy (it was changed on the other computer), the book is left as it was and the window
    says why.
  - **Keep mine** and **Keep both** change nothing. A dismissed offer is not asked again for that copy.

*Use theirs* replaces the open book and does not make a second project beside it, which was the first idea. A project's keys are
tied to its id, so a copy with the same id cannot be opened as a second project, and a new id cannot be given to it. The Trash
step is what keeps the old book safe. (A decision I made, and so listed in the pull request.)

## Outside the folder

Exporting the project as a file (*Export…*) to anywhere that is not the book folder shows the owner's words first:
**If you keep it outside this folder, these apps won't be able to track it.** with the choice to save there anyway or not. The
same words are shown when the book folder is turned off.

## Turning off

Stops copies and forgets the folder and the password. **Deletes nothing and changes nothing in the folder**, and says so. The tests
compare the whole tree before and after.

## What it never does

- Never builds, exports, uploads or publishes because a file changed. A new file in the folder, from any app, is only ever read for
  the list above. This app has no network code in this feature, and a test checks the new source files for it.
- Never writes outside `story/` except the marker once, when it makes the folder.
- Never reads another app's sub-folder.

## When the folder has moved

The folder's place is a path, and a path goes stale: the folder is moved, renamed, or its drive comes and goes. The marker's book id does
not. So a book folder is found again **by its book id**, and the old path is only where to look first. recon-core's `book-folder`
piece reads one folder it is pointed at and has no search, so this app has its own, small, in `src/main/book-folder-search.js`.

**Noticing.** Each time the window asks for the status (and as a book opens) the app reads the saved folder's marker through the
shared still-syncing guard. A marker that is still syncing or changing is not "missing": it is left alone. A folder that is not
there, has no marker, or has another book's id is *not where it was*. The saved path is **not dropped and not swapped**: the window
says *The book folder isn't where it was. Looking for it...*, and when a book opens, the room says so quietly with a *Look for it*
button. A copy that was already planned finds the folder gone, which says the same.

**Copies pause.** While the folder is missing no copy is planned or written anywhere (not on the quiet-time timer, not on closing,
not on *Save a copy now*), the old place is not made again, and the window says *Copies are paused until the book folder is found
again. Nothing has been changed or deleted.* They start again, with a copy straight away, once a folder is confirmed.

**Looking.** In the background: the window asks for the search and then asks how it is going every moment, so it never waits on it.
It looks, in this order, in: the folder it was in, and the folders inside that (two deep); the old folder's name inside the folders
beside it and beside the folder above; Documents, Desktop and Downloads (two deep); and the cloud folders that exist, by their usual
names in the home folder: `OneDrive` (and `OneDrive - …`), `Dropbox`, `Google Drive`, `iCloud Drive`, `Syncthing` (and on a Mac
iCloud's own folder), two deep. In each folder it reads **only** `recon-book.json`, through `readSettled`: a marker that is still
syncing or changing is skipped and counted (*N folders were still syncing…*). It lists the folders in between and the files in a match's
`story` folder by name and time only (to say when it was last written), and reads nothing else. It never follows a link (a link to a
folder is not looked into, a marker that is a link is not read, and a place that is itself a link is skipped, and these are counted),
never leaves the folders named, never offers a folder inside the app's own storage, and never moves, copies, writes or deletes.
It stops at its limits, parameters with a clock of their own for tests: 3000 folders, 10 seconds, 400 entries to a folder. If it
stopped for that, it says so.

**Offering.** Only a folder whose marker has the **same** book id is ever offered.
- **One:** *Found it here: <path>. Use this folder?* with *Use it*, *Choose another…* and *Not now*.
- **More than one:** all of them, newest first, each with when it was last written; the person chooses. Nothing is automatic.
- **None:** it says so, and offers *Choose the folder myself…* (the system's dialog, checked against the book's id), *Look again* and
  *Turn off the book folder*. A folder with another book's id is refused in plain words and never adopted, and so is a folder with no
  marker, a folder from a newer app and a folder inside the app's own storage.

**Yes.** Only after *Use it* (or *Use this one*, or a folder the person chose that was checked) is the saved path changed, in
`book-folder.json` in app storage, which is per computer. The folder is checked once more at that moment, and one that is no longer
this book's is refused. *Not now* and a refusal leave the old path exactly as it was.

## Tests

`test/book-folder.test.cjs` covers every part above with a made-up book and temporary folders, an injected timer and an injected
file system for crashes. `test/book-folder-find.test.cjs` and `test/e2e/book-folder-moved.e2e.cjs` cover finding it again. `test/e2e/book-folder.e2e.cjs` drives the real app: the refusal without a password, setting one, turning
on, a copy on demand, the sealed file, and turning off. Not tried: a real synced folder (OneDrive, Dropbox, Syncthing), a real
second computer, and Windows.

## Left open

- Cloud folders are found by their usual names in the home folder. A Windows virtual drive such as Google Drive's `G:` can't be listed from here, and a folder on another disk is only found if the person chooses it.
- Copies include attachments up to the 1 GiB limit; leaving the large ones out is a later choice.
- The password for `book.rtbook` is the one typed to turn the folder on. A separate book password, kept by the suite, is the
  owner's to decide.
