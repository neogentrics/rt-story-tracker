---
title: StoryTracker Roadmap
subtitle: From a chapter editor to the place a book lives
author: Recon Towers Dev Department
date: 2026-11-04
tags: [roadmap, planning]
---

# Roadmap

Version 2.3 stored chapters on a PostgreSQL server you had to set up yourself, and it stopped there because there was no
plan. The [product plan](docs/product-plan.md) is that plan. This page lists the rebuild, in releases that can each be
tested on their own. The rebuilt app is called RT Story Tracker, and this replaces the older roadmap in the README.

> [!TIP]
> This file is written in Markdown, so it looks best opened in RT Markdown Reader.

**Legend:** 🙋 requested by the owner · 🛡️ needs a permission step · Size: **S** ≈ a day, **M** ≈ a few days, **L** ≈ a week or more

**Version numbers:** new features are 3.x releases (3.9 is followed by 3.10, 3.11…). 3.0 is a new major version because
it's a new app. Version 4.0 is the next big one: Reading mode as an open book, the Book catalog and the rest of *Where every
book stands*. It goes out as 4.0.0 as soon as its first set is done and every check is green, and the rest of its section follows
as 4.0.1, 4.0.2 and so on, so nothing waits for the whole list. What the plan called 3.18 to 3.26 is now numbered 4.2 to 4.4 and 4.7 to 4.15: 4.1 took in what writers asked for, pictures and tables went out early as 4.3, finding your way around as 4.4 and the rest of what Claude can do as 4.6, and 5.0 is kept
for a change as big: the companion on phones and Chromebooks. Released notes and old links keep the numbers they had.

**Every release must:** install on a clean computer with nothing else set up, update from the release before it without
losing anything, and pass its automated tests on Windows, Mac and Linux.

| Release | Theme | Status |
|---|---|---|
| [v1.0–v2.3](#v10v23--the-first-app) | The first app | ✅ Released (Windows, needs a PostgreSQL server) |
| [Step zero](#step-zero--settle-the-foundations) | Settle the foundations | ✅ Done |
| [v3.0](#v30--write-a-book) | Write a book | ✅ Released ([3.0.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.0.0)) |
| [v3.1](#v31--comfortable-writing) | Comfortable writing | ✅ Released ([3.1.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.1.0)) |
| [v3.2](#v32--never-lose-a-word) | Never lose a word | ✅ Released ([3.2.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.2.0)) |
| [v3.3](#v33--get-it-out) | Get it out | ✅ Released ([3.3.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.3.0)) |
| [v3.4](#v34--bring-it-in) | Bring it in | ✅ Released ([3.4.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.4.0)) |
| [v3.5](#v35--find-my-files) | Find my files | ✅ Released ([3.5.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.5.0)) |
| [v3.6](#v36--password-lock) | Password lock | ✅ Released ([3.6.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.6.0)) |
| [v3.7](#v37--rt-markdown-reader-on-this-computer) | RT Markdown Reader, on this computer | ✅ Released ([3.7.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.7.0), [3.7.1](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.7.1), then [3.7.2](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.7.2)) |
| [v3.8](#v38--the-recon-towers-suite) | The Recon Towers suite | ✅ Released with [3.9.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.9.0), [built there](docs/design/the-suite.md) |
| [v3.9](#v39--records-with-the-suite) | Records, with the suite | ✅ Released ([3.9.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.9.0)) |
| [v3.10](#v310--versions-of-a-record) | Versions of a record | ✅ Released ([3.10.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.10.0)) |
| [v3.11](#v311--files-you-bring-in) | Files you bring in | ✅ Released ([3.11.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.11.0)) |
| [v3.12](#v312--read-aloud) | Read aloud | ✅ Released ([3.12.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.12.0), [3.12.1](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.12.1), then [3.12.2](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.12.2)) |
| [v3.13](#v313--connect-claude-reading-mode-and-the-tutorial) | Connect Claude, Reading mode and the Tutorial | ✅ Released ([3.13.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.13.0), 2026-12-07) |
| [v3.14](#v314--timeline-and-places) | Timeline and places | ✅ Released ([3.14.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.14.0), 2026-12-07) |
| [v3.15](#v315--lore-ideas-research-dictionaries) | Lore, ideas, research, dictionaries | ✅ Released ([3.15.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.15.0) and [3.15.1](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.15.1), 2026-12-08, then [3.15.2](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.15.2), 2026-12-09). Citations and smart search, planned as 3.15.3 and 3.15.4, went into 3.16.0 |
| [v3.16](#v316--citations-smart-search-and-link-all) | Citations, smart search and Link all | ✅ Released ([3.16.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.16.0), 2026-12-10), then [3.16.1](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.16.1), [3.16.2](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.16.2), [3.16.3](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.16.3) and [3.16.4](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.16.4) (2026-12-17) |
| [v4.0](#v40--where-every-book-stands) | Where every book stands | ✅ Released ([4.0.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.0.0), 2026-12-22), then [4.0.5](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.0.5) the same day, which holds 4.0.1 to 4.0.5, and [4.0.6](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.0.6), [4.0.7](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.0.7), [4.0.8](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.0.8) and [4.0.9](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.0.9), all 2026-12-23. Sending to RT Press is still to be tried against a real one |
| [v4.1](#v41--what-writers-asked-for) | What writers asked for | ✅ Released ([4.1.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.1.0), 2026-12-23) |
| [v4.2](#v42--leaving-notion) | Leaving Notion | ✅ Released ([4.2.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.2.0), 2026-12-23), except the Notion token |
| [v4.3](#v43--pictures-and-tables-on-the-page) | Pictures and tables on the page | ✅ Released ([4.3.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.3.0), 2026-12-24) |
| [v4.4](#v44--find-your-way-around) | Find your way around | ✅ Released ([4.4.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.4.0), 2026-12-24) |
| [v4.5](#v45--claude-does-what-you-can) | Claude does what you can | ✅ Released ([4.5.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.5.0), 2026-12-24) |
| [v4.6](#v46--claude-does-the-rest) | Claude does the rest | ✅ Released ([4.6.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.6.0), 2026-12-25) |
| [v4.7](#v47--claude-and-ai) | Claude and AI | ✅ Released ([4.7.1](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.7.1), 2026-12-26) |
| [v4.8](#v48--picture-books) | Picture books | ✅ Released ([4.8.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v4.8.0), 2026-12-26) |
| [v4.9](#v49--from-your-recordings-and-chapters) | From your recordings and chapters | Being built |
| [v4.10](#v410--two-computers) | Two computers | Planned |
| [v4.11](#v411--files-kept-in-step) | Files kept in step | Planned |
| [v4.12](#v412--hear-it-and-say-it) | Hear it and say it | Planned |
| [v4.13](#v413--themes-of-your-own) | Themes of your own | Planned |
| [v4.14](#v414--writing-patterns) | Writing patterns | Waiting for the owner's go |
| [v4.15](#v415--publish-from-this-app) | Publish from this app | Planned |
| [v5.0](#v50--the-companion) | The companion | Planned |
| [Later](#later--only-if-needed) | Only if needed | Ideas |
| [Ongoing](#ongoing--polish--distribution) | Polish & distribution | Ongoing |

## v1.0–v2.3 — The first app

✅ **Released, July 2025.** Windows only. Chapters in a rich text editor, themes, spell check, export to TXT, RTF, Word and
PDF, with data on a PostgreSQL server the user sets up. The [product plan](docs/product-plan.md#whats-already-built-and-whats-worth-keeping)
lists what carries over. It stays on The Bench and is off the App Store page until the rebuild is done.

## Step zero — Settle the foundations

Not a release: the choices that are expensive to change later. [Decisions](docs/decisions.md) 10 to 15 are made.

| Task | Size | Details |
|---|:-:|---|
| ✅ Finish the database test | S | [Done](docs/design/database.md#the-test-with-encryption-on) on Windows, Mac and Linux, with encryption on, from the real installers. |
| ✅ Project setup | M | The new app in this repo, with tests, CI on all three systems, a `LICENSE`, and a clean README. The old app is in `legacy-wpf`. |
| ✅ Storage rules | M | Permanent IDs, a change log and room for key slots, from the first table. [Sync](docs/design/working-with-rt-markdown-reader.md#sync-what-it-needs-from-storage) and the [lock](docs/design/passwords-and-recovery.md) can't be added later. |

**Test:** an empty app installs and opens on all three systems, and the test results are in the database design. ✅ Passed.

## v3.0 — Write a book

🙋 The main reason to open the app. No server, no login, nothing to set up.

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋 Built-in storage | L | Everything saves by itself to the library. No database to set up, on any system. |
| ✅ Projects, books and chapters | M | A project holds series and books; a book holds parts and chapters. Drag to reorder, or use Alt and the arrow keys. Three columns, as in the old app. |
| ✅ 🙋 The editor | L | A page to write on, with bold, italic, headings, lists and alignment, plus Markdown shortcuts. |
| ✅ Word counts | S | Live, per chapter, per book and per project. |
| ✅ Saves itself | S | Two seconds after a pause, and every five during steady typing, with no Save button to forget. Closing or switching chapters saves first. |
| ✅ Installers & updates | M | Windows, Mac and Linux installers. Windows and the Linux AppImage update themselves. Mac, the `.deb` and the `.rpm` get a message with a download link, because a Mac app can't replace itself until it's signed. |
| ✅ A simple first run | S | One screen: start a project, or try a sample. |

**Test:** on a clean computer, install it, write a chapter, pull the power, restart: the chapter is there. Killing the app
outright is tested on all three systems. Pulling the power is still a hand test.

## v3.1 — Comfortable writing

Make it a place to spend a whole day.

| Feature | Size | Details |
|---|:-:|---|
| ✅ Spell check & your own words | M | With a personal dictionary, and *Add to Dictionary* from the right-click menu. Invented names stop being marked wrong. |
| ✅ Find & replace | S | In a chapter, a book, or the whole project. |
| ✅ 🙋 Themes & fonts | M | RT Markdown Reader's themes and fonts, the old app's themes, a new Slate theme, Glass with any theme, and app-wide font control. |
| ✅ Focus mode | S | Just the page. |
| ✅ Goals | S | Words per day and per chapter. |
| ✅ Comments | M | Notes on a selection that stay out of the book. |
| ✅ Split view | S | Two chapters side by side. |

**Test:** the owner writes a real chapter in it, by choice.

## v3.2 — Never lose a word

Comes before import, because the first thing people will trust it with is years of work.

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🛡️ Version history | M | Every chapter keeps its earlier versions; compare any two and restore with one click. |
| ✅ 🛡️ Automatic backups | M | On a schedule, to a folder you choose. A closed backup is safe in OneDrive or Dropbox. |
| ✅ The `.rtstory` file | M | A whole project in one file, to back up or move. Double-click to open. |
| ✅ Trash | S | Deleted things wait 30 days. |
| ✅ 🙋 A friendlier look | M | Warmer, easier screens with clear buttons and icons, up to the standard of RT Markdown Reader's. |

**Test:** delete a chapter, restore it. Move a project to another computer with one file. Restore an old backup.

## v3.3 — Get it out

🙋 The app's format is private, so this is how your work leaves it. It ships before import, so nothing can ever go in
that can't come out.

Every export is built into this app, so with only RT Story Tracker installed you can make all of them. The Word, PDF and EPUB exports
are this app's own code today. They're to come from the [shared code module](#ongoing--polish--distribution) once they move into it, and stay built in
([decision 31](docs/decisions.md)).

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋 Word | M | A chapter, a book, or a series as `.docx`, which also covers Pages on a Mac. |
| ✅ 🙋 PDF | M | With print preview, printing, and a contents page. |
| ✅ 🙋 Markdown, HTML, XML | M | Plus plain text and RTF. |
| ✅ 🙋 Store-ready EPUB | L | An EPUB that KDP and other stores' uploaders accept, with the cover, contents, metadata and book details they ask for, checked before it's saved. It does the job of a tool like Kindle Create in our own way, with nothing else to install. |
| ✅ OpenDocument | S | |
| ✅ Book layouts | L | Trim sizes, mirrored margins, front and back matter, for print PDFs and ebooks. Built into this app. Who owns book layouts across the apps isn't settled yet. |
| ✅ Export everything | S | A whole project as a folder of Markdown, pictures and CSV. |

**Test:** export a book to each format and open it in Word, Pages, Calibre and a browser. Upload the EPUB to KDP's previewer and at least one other store, and neither reports a problem.

## v3.4 — Bring it in

🙋 One file at a time, with Markdown first, because people bring in files made with AI.

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋 Markdown | M | Front matter becomes fields; a long file can be split into chapters at its headings. |
| ✅ 🙋 AI clean-up | M | Finds chat text, stray symbols and odd headings in AI-made files, shows each, and asks. |
| ✅ 🙋 Word | M | Headings, italics and comments. Most manuscripts today. Pictures wait for attachments in v3.5, and the app says how many were left out. |
| ✅ More types | M | Plain text, RTF, HTML, EPUB, OpenDocument, and text from PDFs. |
| ✅ 🙋 Pages, best effort | M | Reads what it can; otherwise explains how to save as Word from Pages. |
| ✅ Scrivener | M | For authors moving over. |

**Test:** import a real Word manuscript and an AI-made Markdown file. Compare word counts with the originals.

## v3.5 — Find my files

🙋 Tell it where your files are, and it works out the rest or asks. [How it works](docs/design/file-types.md#importing-a-whole-folder).

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋 Folder scan | L | Reads names and contents, and sorts them into series, books, chapters, versions and attachments. The originals are never touched. |
| ✅ 🙋 The plan & *Ask me* | M | Shows what it thinks as a tree. What it's unsure of, it asks. Drag to fix. |
| ✅ Older versions go into history | M | `v1`, `v2`, `Final`, `Copy`: the newest is the chapter, the rest are its history. |
| ✅ Pictures and other files | M | Covers, audio and PDFs become attachments, stored apart so projects stay quick. Pictures in Word, EPUB and OpenDocument imports are kept this way too. |
| ✅ The report | S | Every file accounted for. Stop and resume at any time. |

**Test:** the owner's Stories folder (6.2 GB): every file is accounted for, and the originals are unchanged. **Passed** on 2026-11-05: all 2,526 files accounted for and none changed, checked by contents and date before and after. Whether each book's chapters came out right is the owner's to judge.

## v3.6 — Password lock

🙋 Lock a project so that without getting into the app it's garbled. [The design](docs/design/passwords-and-recovery.md).

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋🛡️ Password | L | Lock any project. Everything in it is encrypted, including search and history. Putting a lock on moves the project to a new key, so copies made earlier can't open it. |
| ✅ 🙋 Recovery key | M | Shown once, to save or print. |
| ✅ 🙋 Trusted computer | M | Optional. This computer can open the project through your login. |
| ✅ 🙋 Authenticator (2FA) | M | Works with any authenticator app. A code before opening on a trusted computer, and a way back in if you forget the password there. |
| ✅ Lock when idle | S | Or on close, or by hand, and when the computer locks or sleeps. |

**Test:** search a copied locked file for known words and find none. Recover using each way in. Get an outside review
before release. The first two pass, and are automated. An independent review by a separate AI session found eight
problems around the encryption and none in it, and all are fixed. On 2026-11-05 the owner decided that review is enough
for release.

## v3.7 — RT Markdown Reader, on this computer

🙋 Hand-offs between the two apps, a bonus for anyone who has both: nobody has to install the Reader to use this app. They work with
RT Markdown Reader 3.6 or later. Built to [App Link](docs/design/working-with-rt-markdown-reader.md), not a second set of rules.

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋 Send to StoryTracker | M | A document from RT Markdown Reader lands in a small window: which project, and as what. With no pairing, Open With works here; a menu item for it is on RT Markdown Reader's side. |
| ✅ 🙋 Open in RT Markdown Reader | S | A chapter or book opens there as a copy. Records join when they exist. |
| ✅ 🙋🛡️ Link once | M | The apps find each other and you approve once. Off until you turn it on. |
| ✅ Pictures come too | S | Coming in, through App Link's `attachments`. Going out waits until RT Markdown Reader reads them. |

**Test:** send a document each way, with and without a link, and with a locked project. **Passed** on 2026-11-05, in the
app's own tests and against RT Markdown Reader 3.10 from source.

## v3.8 — The Recon Towers suite

**Released with [3.9.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.9.0). Folded into 3.9 on 18 November 2026,** at the owner's request: the suite and Records ship as one release, 3.9, and
there is no 3.8. The plan, the owner's four decisions (all as recommended) and what was built are in
[the suite design](docs/design/the-suite.md). The table below is the original plan and says what became of each row.

🙋 The apps know each other when they're installed, not only when they're running. Built to
[the suite's rules](https://github.com/neogentrics/rt-markdown-reader/blob/main/docs/app-suite.md), not a second set.

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋 Installed list | S | Each app leaves a small file saying it's installed and how to start it, and removes it when it's uninstalled. Replaces the guessing in Open in RT Markdown Reader. |
| ✅ 🙋 Apps panel | M | The same panel in every app: which Recon Towers apps are on this computer, which are running, and which are linked. It offers to link one or open one. Finding an app never links it. |
| ✅ 🙋 What it's doing | S | A linked app can ask for a short status, such as what's open. A locked project says nothing about itself, and no writing is ever in the answer. |
| ✅ 🙋 Asking for facts | M | A linked app can ask for what this one owns: word counts, draft status, dictionary pronunciations. This app can ask RT Author Desk for a book's published facts. |
| ✅ 🙋 Publish through RT Markdown Reader | S | A bonus when RT Markdown Reader is installed too: this app hands it the chapter over App Link, to send to WordPress, Ghost, Discord or a wiki. Today that's the only way to publish from this app. Publishing to blogs and wikis by itself is planned for [v4.15](#v415--publish-from-this-app). Never a locked project. |
| Automations | M | Webhooks and n8n can start an export or a backup, or add a note to a project. Off until you turn it on, and locked projects stay out. **Not in 3.9, as decided:** it opens a listener on this computer, so it gets its own design first. |

**Test:** install each app on a clean computer, in either order, and each finds the other. Uninstall one and it goes from
the list. Status from a locked project says nothing.

## v3.9 — Records, with the suite

🙋 Where the story bible begins: characters, and anything else an author wants to track. [How it's built](docs/design/records.md).

✅ **Released as [3.9.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.9.0).** The suite half of this release (v3.8 above) came out with it.

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋 Record types | L | Characters, weapons, materials, or your own. Add any field: text, long text, number, choice, date, yes or no, a link to another record. |
| ✅ Templates | M | *A single novel*, *A series*, *A shared universe*. The owner's own setup is one of them. |
| ✅ 🙋 Records and links | M | Open a record, follow its links, and see everything that links back to it. |
| ✅ Saved views | M | Filter, sort and save, as tables or cards. Without this it feels worse than Notion. |
| ✅ Mentions | M | Type `v4.` in a chapter to link a record, and see every chapter a character is in. |
| ✅ Look up while writing | S | A side panel with the record, without leaving the page. |
| ✅ Numbering | S | Number ranges per series and prefixes like `W-001`, with the next free number offered. |
| ✅ Bring in records | M | From Markdown files, a folder of them, or CSV. The Universe Dossiers folder is the test. |
| ✅ Records on the way out | S | Export everything writes every record as Markdown and a spreadsheet for each kind, in the form it reads back in. |

**Test:** load every dossier, then find any character faster than in Notion. A new author can set up a plain novel.
*Passed so far:* the automated tests and the real app, on the VM, with made-up files. *Still the owner's:* his real dossiers
on his own computer, and finding a character faster than in Notion.

## v3.10 — Versions of a record

🙋 What a record said as of each book, for authors who need it. Off in the simple templates. [How it's built](docs/design/records.md#versions).

✅ **Released as [3.10.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.10.0).** The choices behind versions are decision 28 and behind
clips decision 29, in [decisions](docs/decisions.md). Clips are in this release so that Recon Browser 1.3 has somewhere to send them.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Versions per book | M | `0100 v1`, `v2`, each tied to the book it covers, with *Changes since* filled in for you. |
| 🙋 Draft and Frozen | S | A version freezes when the author freezes it for a book, naming the book. It can never be edited or unfrozen: fixes go in the next one. |
| 🙋 A printable part and an author-only part | S | Hidden lore and notes stay out of every print, export, status line and fact. |
| Print records | M | A record or a set as a PDF, with labels such as *Record 0100 · Revision 2*. Replaces the dossier scripts. Built last. |
| Canon lock | S | Locked items warn before they change, and change only if the author confirms. |
| 🙋🛡️ Clips from Recon Browser | S | Web research sent by Recon Browser over App Link, as a document of kind `research` with its source as front matter. It waits in the inbox, and nothing is filed or fetched without your choice. A locked project holds it until unlocked. No new protocol: it uses the key you approve once. |
| 🙋 Apps status icon | S | A small icon on the toolbar whose dot says at a glance whether other Recon Towers apps are linked, found or off, in words as well as colour. It opens the Apps panel, which lists every app with what you can do about it, including where to get one you don't have yet. The same in every app. |
| 🙋 Link all | S | **Released in 3.16.0.** The first time the app starts with other Recon Towers apps installed and not linked, it asks once: *Link all your Recon apps?* Yes opens each app in turn with a step to click *Link* in it, then a list of what happened. No is remembered and never asked again, and the Apps panel has a *Link all* button whenever an app can be linked. Links are kept by the other app's id and never its version, so an update doesn't break one. Its code is a new piece of the [shared code module](#ongoing--polish--distribution) that any app can take in. |
| 🙋🛡️ Updates and compatibility in the Apps panel | S | The panel says when another app has a newer version, with both numbers and the right button, and it never stops a link. Two apps link or don't by their App Link version, never by the app's version, so an ordinary release can't break a link. Only an incompatible protocol blocks, and then the older app says *Needs an update to link*. The latest versions come from one small file on the Recon Towers site, with nothing about you in the request. |
| 🙋 Looks like the same family | S | A Help menu like the Reader's (Help Center, Keyboard Shortcuts, Check for Updates, About with the version), About as a window in the app with its links and *Copy Version Details*, a top bar on the library screen with Preferences and the apps icon, and F3 for Find Next. The Reader's **Tutorial** and **Find a Command** are left for later. |
| 🙋 Matches the suite's look and feel | S | Menus and words like RT Markdown Reader's, as set out in `docs/app-suite.md` there. File is short, with the project's own commands in a **This Project** submenu and *Export* and *Print* beside it, *Preferences* ends the Edit menu, and zoom is in a View submenu. Help is Help Center, Check for Updates and About with the version (Keyboard Shortcuts is kept, as in the Reader), and **Tutorial is left out of the menu until it exists**. Labels follow the Reader's (*Open…*, *Exit*, *Restart to Update*). One automated test opens every main screen, checks that every control has a name and that the main flows work from the keyboard. |
| 🙋 Your own shortcuts | M | Keyboard Shortcuts stays in the Help menu, and every command it lists can be given another key, or a key where it had none. A key another command has is refused and that command is named. So are keys that would get in the way of typing, and the ones for copying, pasting, undoing, bold, italic, underline, zoom and full screen. Reset puts one back, or all of them. The choice is kept on this computer, not in a project. |
| 🙋 A Preferences window | M | Preferences is a window like RT Markdown Reader's, sized to the app: its sections listed on the left (General, Appearance, Editing, Backups, Password lock, Linked Apps and Shortcuts), the settings on the right, *Help Center* bottom left and *Done* bottom right. Nothing is cut off at 1024 by 768. General adds a switch for reopening the last project. |

**Test:** freeze a version, try to edit it, and print a set without the author-only part. Send a clip from Recon Browser with
and without a link, and with a locked project. Watch the apps dot go grey, amber and green as you install, find and link
another app, and check that the panel says the same in words.

## v3.11 — Files you bring in

🙋 From the owner's own test of Find my files on a 1,952-file stories folder: nearly everything came in as one flat pile of
attachments. Issues 37 to 40, and 42 to 49.

✅ **Released as [3.11.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.11.0).**

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Sort by type | M | Find my files recognises what a file is and places it to match: covers, art, notes and outlines, audio, and only truly unknown files as attachments. The questions it asks default to a sensible answer, not always *Keep as attachments*. |
| 🙋 A files view | M | After a book is brought in, a list of every file in it, with a preview and a menu to change what a file is (chapter, cover, art, record, audio, attachment) or to remove it. Files that were not sorted in the preview can be sorted later. |
| 🙋 Audio, art and cover sections | M | A place for audio files, art and covers in each book, so they are sorted on the way in and browsed afterwards. |
| The number means words | S | The count beside a book, part or chapter says *words*, so it is not read as a file count. |
| 🙋🛡️ Check the folder for changes | M | A book remembers the folder Find my files read it from, because files get changed there outside the app. *Check folder for changes*, and a check when the project opens, list files that changed, are new or are gone. Nothing is applied by itself: a changed file can be taken from the folder, left as it is in the app, or kept as both, a new one is sorted into a section, and a missing one is only reported. Where a chapter changed in both places both are kept, and replaced text goes into its earlier versions. A locked project reads nothing until it's unlocked. Watching the folder and editing in both places stay in [v4.11](#v411--files-kept-in-step). |
| 🙋 Works at any window size | M | The app works in a small window and on a small screen, including Windows with the display scaled to 125 or 150 percent. In the top bar the title is shortened rather than running into the word counts, which shorten and then hide, and buttons that don't fit move into a *More* menu, the least used first, each still reachable from the keyboard and named for screen readers. Long headings wrap. The window never opens larger than the screen, and where room runs out things scroll rather than going out of reach. |
| 🙋 Lists you can arrange | M | The books list and the chapters list can each be made wider or narrower by dragging the line beside it, or from the keyboard, with a reset, and the widths are remembered on this computer. They stop before they push the page off a small window. Every series and part folds away with an arrow, and stays as you left it, with *Collapse all* and *Expand all*. A series looks clearly different from a book, with its books indented under it. |
| 🙋 Right-click menus | M | Right-clicking a series, book, part or chapter shows the app's own menu with what can be done to it, such as rename, add, move, fold, book details, export, duplicate and Trash, in place of the browser's. The Menu key or Shift+F10 opens the same menu. On the writing page the menu keeps Cut, Copy, Paste and Select All, and adds ones that fit, such as Comment. Anything destructive asks first or goes to the Trash. |
| 🙋 A readable apps window | S | The Recon Towers apps window is as wide and readable as Preferences, with larger text and buttons and every app shown, with no scrolling box inside it. |
| 🙋 A Look choice | S | *Look* takes the place of the Glass tick box: **Solid**, **Metallic** or **Glass**, in Preferences under Appearance, directly below the theme, as in RT Markdown Reader, and in the View menu. Anyone who had Glass ticked keeps Glass, everyone else keeps Solid, and Aero is always Glass. Light and Dark are now called **Paper** and **Night**, as in the Reader, and the five themes the Reader doesn’t have stay. *Colour-safe* and *Customize Theme* are not part of this: they stay in [v4.13](#v413--themes-of-your-own). |
| 🙋 Metallic look | S | A brushed-metal finish on the app's toolbar, columns, windows and Find bar, copied from RT Markdown Reader's 3.13, on top of any theme. The page you write on stays flat, and High Contrast, forced colours, increased contrast and printing are left alone. A test measures the real text over the finish in every theme, for Solid, Metallic and Glass. Glass is now left off in the same cases as Metallic. |
| 🙋🛡️ App Link: what this app does with each kind | S | An **App Link capability change**. When another Recon Towers app asks what this one is, the answer now also lists `kinds`: the kinds of document it does something special with, so a sender can offer an action for one kind only where it will mean something. Here that is `research` alone, for web clips. Any other kind still arrives as a plain document. `kinds` never decides whether two apps link: the App Link version does. |

**What this app leaves out of the shared theming rules** (RT Markdown Reader's `docs/app-theming.md`), and why:

- **Colour-safe** and **Customize Theme** stay in [v4.13](#v413--themes-of-your-own). Until then there are no themes of your own, so the themes measured are the fifteen the app comes with.
- **One theme button on the main screen**, holding Theme, Look, Typeface and Page width. This app has no theme button or pop-up, so Look is in Preferences and under View. It also has no View, Theme menu.
- **Parts the Reader has and this app doesn't:** a tab strip, a read-aloud bar, export progress, a command palette and add-on themes, so the finish has nothing to go on there.
- **Shared colour names not defined**, because this app has no colour of its own for them: `--desk-grain`, `--tabstrip-fill`, `--accent-2`, `--accent-soft`, `--mark`, `--code-bg`, `--code-border`, `--inline-code-bg`, `--inline-code-text`, `--table-head`, `--table-stripe`, `--quote-bar`, `--quote-bg`, `--add-fill`, `--del-fill`, `--add-text` and `--del-text`. The rest are other names for this app's own colours, which keep their names.
- **Keeping the colours and looks in one shared place** was left to the *Themes shared across the apps* row in [v4.13](#v413--themes-of-your-own). The owner has since allowed the shared looks in [3.12](#v312--read-aloud). The rest of that row still waits.

**Test:** run Find my files on a large folder with pictures and audio. Cover art and audio land in their own sections, and a file wrongly marked as an attachment can be changed afterwards. Then change, add and remove files in the folder, edit one of the same chapters in the app, and check the folder: nothing changes without your choice, and no text is lost. At 1024 by 768 every app in the apps window can be read. Try each look in light, dark and High Contrast. Open the app at 640, 800, 1000 and 1280 wide, at 1024 by 600, and on a 1280 by 720 screen scaled to 125 and 150 percent: nothing in the top bar overlaps or is cut off, and every command can be reached. Make each list wider and narrower, fold a series and a part, restart, and find them as you left them. Do every right-click action with the mouse and again from the keyboard.

## v3.12 — Read aloud

✅ **Released as [3.12.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.12.0).** Version 3.11 can't open a project
once 3.12 has, so it can't save over a chapter whose formatting it doesn't know.

✅ **Then [3.12.1](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.12.1).** It fixes a fault where a password project
could stay unlocked, so update. It also fixes [issue 70](https://github.com/neogentrics/rt-story-tracker/issues/70): how record pages
open and save, and the lock screen's background.

🙋 Moved up from the Hear it and say it release, because a tester wants her chapters read to her. It reads with offline voices, so nothing leaves the computer, and it's built into this app, with no other app needed. The engine that makes the speech comes from the [shared code module](#ongoing--polish--distribution), `recon-core`. The controls, highlighting, audio export, saved settings and pronunciation list are this app's own. Issue 41.

Also in 3.12: highlighting and letter colours ([issue 54](https://github.com/neogentrics/rt-story-tracker/issues/54)), a fix to *Pick up where it stopped*
([issue 50](https://github.com/neogentrics/rt-story-tracker/issues/50)), and a writing page more like Word
([issue 65](https://github.com/neogentrics/rt-story-tracker/issues/65)). After read aloud came *Themes from recon-theme*, which the
owner allowed in 3.12. Read aloud stays first.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 A writing page more like Word | M | Asked for by the owner on 29 November 2026. Underline beside Bold and Italic, with strikethrough, subscript and superscript. A Styles menu in place of the H1, H2 and H3 buttons: Normal text, Heading 1 to 6 and Block quote. Exports and imports keep them where the file can. [Issue 65](https://github.com/neogentrics/rt-story-tracker/issues/65). |
| 🙋 Read aloud | M | Hear a chapter in a natural voice, with each sentence highlighted as it is read, a choice of voice and speed, and a choice of speakers or headphones. |
| 🙋 Same controls across the apps | S | Play, pause, skip a sentence, speed and voice, working as they do in RT Markdown Reader. The apps share the engine that makes the speech, not the controls: each app builds its own. |
| 🙋 Highlighting and letter colours | M | As in Word: colour the background behind selected words, or the letters themselves, and take either off again. A few colours that read well, and a way to pick another. They're saved with the chapter. Undo and redo work for them, and word counts and Find don't change. |
| 🙋 Colours that stay easy to read | M | Decided by the owner on 27 November 2026: on screen each colour's shade shifts with the Look, and with light or dark, so words are always easy to read. A colour keeps its meaning: a red stays a red, and a yellow highlight stays a yellow highlight. The saved file keeps the colour you chose. Every colour is measured in every theme and Look, and read aloud's mark on the sentence being read looks different from your own highlighting. |
| 🙋 Colours in exports | M | Exports use a version of each colour that reads on paper or a white page. Word, PDF, e-book, web page, OpenDocument, rich text and XML exports are to carry them. Plain text, Markdown and *Export everything*, which writes Markdown, can't, and the export says so. Opening or publishing a chapter in RT Markdown Reader sends Markdown too, so colours don't go with it, and the app says so. |
| 🙋 Themes from recon-theme | M | This app's own code for Metallic and Glass is replaced by the shared looks in recon-theme, the suite's private theme repository, taken in at v0.2.0. The themes stay this app's own, and the Look choice stays. So does what issue 54 does: on screen each colour's shade shifts so words stay easy to read, and the saved file keeps the colour you chose. [How it's wired in](docs/design/looks-selectors.md). |
| 🛡️ Pick up where it stopped, safely | S | Picking up an unfinished Find my files run reads only a folder chosen on this computer, as checking a folder for changes does. The folder's path saved in a project isn't trusted by itself: anywhere else, you choose the folder again. |

**What was checked about colour in exports,** on 27 November 2026, with no colour feature built yet. *Word:* the export's library can
write a letter colour, Word's highlighter colours and a background of any colour. Word's highlighter has only 16 named colours, so any
other has to be saved as shading, not as highlighting. The library also writes an unlisted colour as a highlight without complaint,
which Word doesn't allow, so the export mustn't do that. No file was opened in Word. *PDF:* with today's settings, a test page lost its
highlight and printed its purple letters darker. With backgrounds printed, both colours were exact, so the PDF export has to change.
*E-book, web page, OpenDocument, rich text and XML:* these formats can hold colour, but the app writes none yet, and none was tried. An
e-book reader may use its own colours or show them in grey. The exported web page turns dark on a device set to dark, so it has to stay
light or have dark shades too. *Plain text and Markdown* have no colour of their own. *Bringing files in* isn't part of issue 54 and is
still open: only bold, italic, underline and strikethrough are kept today, so highlighting and colours in a Word file are lost on the
way in.

![The formatting bar over a chapter with headings, underline, superscript and a highlighted sentence](docs/screenshots/formatting.png)

![The Styles menu open: Normal text, Heading 1 to 6 and Block quote](docs/screenshots/styles-menu.png)

![A chapter in the Dusk theme with the Glass look](docs/screenshots/theme-glass.png)

**Test:** with the computer offline, read a chapter aloud, change the voice and speed, and pause and resume. Highlight and colour
words, then read them in every Look, light and dark. Export to each format, and find the colours there or a notice that it can't
carry them. Pick up an unfinished import in a project brought from another computer: it asks for the folder. With the shared looks,
choose each Look in every theme: the text on every part can be read, the highlight and letter colours too, and the app's copy matches
its lock file. Underline words, choose each style from the Styles menu, export to Word and bring the file back.

## v3.13 — Connect Claude, Reading mode and the Tutorial

🙋 Three things in one release. **Connect Claude:** this app connects to Claude Desktop, Claude Code and the Claude CLI, as RT Markdown Reader already does. A plan comes first, and it follows the Reader's way of doing it. **Reading mode:** a big, quiet page for reading and listening. **The Tutorial:** a hands-on tour of the app.

✅ **Released as [3.13.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.13.0) on 2026-12-07.**

| Feature | Size | Details |
|---|:-:|---|
| 🙋🛡️ Connect Claude | L | Link Claude Desktop, Claude Code or the CLI to your stories on this computer, only with your say-so, through a connector you add in one click, with the connection shown in the Apps panel and easy to remove. Locked projects stay out. Issue 36. |
| 🙋🛡️ Your choice of access | M | Per project: **Off** (the default), **Read only**, **Suggest** (you accept or reject each change), or **Read and write** (Claude edits directly). |
| A record of changes | S | Every change Claude makes is in version history, labelled and undoable. |
| 🙋 Reading mode | M | Asked for by someone who uses the app, and built on Focus mode ([the design](docs/design/reading-mode.md), issue 75). The chapter or record you're on, in large type with the app out of sight, where nothing can be changed. F9, the View menu or a button gets you in, and Esc leaves. |
| 🙋 Read aloud inside it | S | The reading bar is there from the start, and the paragraph being read is marked. |
| A record, read aloud | S | New: before this, read aloud only read chapters. |
| Its own text size | S | From 18 to 40, apart from the writing page's. |
| 🙋 Tutorial | M | A hands-on tour with a practice chapter, offered the first time the app opens, skippable and resumable, and replayed from Help. People who update from an older version get it too. With it, the Help menu gets its **Tutorial** item, between Help Center and Check for Updates, as in the Reader. Issue 78. |

**Test:** *Connect Claude:* connect from each of the three, read a chapter, and remove the connection. A Claude session finds a dossier and suggests an edit, which appears as a change to accept. Try each of the other access levels too. *Reading mode:* on Windows, open a long chapter in Reading mode and listen across the end of a chapter. Read a record. Change the size. Lock the computer while it reads. After each way out, the window and its menu bar are as they were. *Tutorial:* on a fresh install, and on one updated from the release before, the tour is offered once. Skip it, then pick it up again from Help.

## v3.14 — Timeline and places

🙋 One timeline across every series, on your own calendar.

✅ **Released as [3.14.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.14.0) on 2026-12-07.** [The design](docs/design/timeline-and-places.md) records the six choices the owner made.

| Feature | Size | Details |
|---|:-:|---|
| ✅ 🙋 Your own calendar | M | Normal dates, or eras and months of your own, with negative numbers. |
| ✅ 🙋 Timeline | L | Events tied to series, records and places, shown as a line and a table, and filtered by series, place or person. |
| ✅ 🙋 Places | M | A record type with kind, status and ruler. Places can sit inside places, shown as a tree. |
| ✅ Spot clashes | M | Flags someone dead or not yet born at an event, events out of order, someone in two places at once, and a place used before it was founded or after it was destroyed. |
| ✅ Bring in from Notion | M | Reads an exported folder and reports what landed. Tested with made-up exports only. |

**Test:** load the Master Timeline and Locations, and check them against Notion.

## v3.15 — Lore, ideas, research, dictionaries

🙋 Everything else a story needs.

**Out in three releases** ([the design](docs/design/lore-and-research.md), [decision 35](docs/decisions.md)):
3.15.0 with dictionary, lore pages and story ideas, **released as [3.15.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.15.0) on
2026-12-08**; 3.15.1 with One search, Check links, the new buttons and the Crystal look, **released as
[3.15.1](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.15.1) on 2026-12-08**; and 3.15.2 with research and web
clips, **released as [3.15.2](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.15.2) on 2026-12-09**. Citations and smart search, which were to be 3.15.3 and 3.15.4, are in
[3.16.0](#v316--citations-smart-search-and-link-all) instead.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Lore pages | M | Free pages, with links both ways. |
| 🙋 Story ideas | S | Jot it, tag it, and turn it into a book when it's ready. |
| 🙋 Dictionaries | M | Glossary and invented words, with meanings and a pronunciation guide, including words from other languages. Feeds spell check and read aloud in this app, so a name is taught once. If RT Markdown Reader is linked, its voices can use the pronunciations too, over App Link: a bonus, never needed. |
| 🙋 Research | M | Sources, notes, pictures and PDFs, attached to what they're for. Clips from Recon Browser become Research records, with the source as the citation. |
| One search | M | Across chapters, records, lore and research. |
| Check links | S | Finds mentions and links that lead nowhere, across chapters, records and lore. Built into this app, with no other app needed. Whether its code comes from the shared code module isn't decided. |

**Test:** load the Universe Bible, Races and Research Library, and find a fact by search alone.

## v3.16 — Citations, smart search and Link all

✅ **Released as [3.16.0](https://github.com/neogentrics/rt-story-tracker/releases/tag/v3.16.0) on 2026-12-10** (dated 2026-12-09 in the [changelog](CHANGELOG.md)). Citations and smart search were built as 3.15.3 and 3.15.4 and are released with Link all as 3.16.0.
**3.15.2 and earlier won't open a project once 3.16.0 has** (citations add database step 13), so update every computer.

| Feature | Size | Details |
|---|:-:|---|
| Citations | M | **Released in 3.16.0.** Bring in sources from BibTeX, CSL JSON or Zotero on this computer, cite them in a chapter as a hidden mark, and every export format adds the list at the end. APA, MLA, Chicago, IEEE and Harvard, with no footnotes. The code that reads sources and writes the styles is now a piece of the [shared code module](#ongoing--polish--distribution), `citations`, and this app has its own copy. RT Markdown Reader still has its own and can switch over later. |
| 🙋 Smart search | M | Search by meaning as well as by word, on your own computer, beside One search. Built into this app, with no other app needed. **Released in 3.16.0.** Its code moved from RT Markdown Reader into the shared code module (recon-core, `smart-search`), and this app has its own copy. |
| 🙋 Link all | S | **Released in 3.16.0.** The first time the app starts with other Recon Towers apps installed and not linked, it asks once: *Link all your Recon apps?* Yes opens each app in turn with a step to click *Link* in it, then a list of what happened. No is remembered and never asked again, and the Apps panel has a *Link all* button whenever an app can be linked. Links are kept by the other app's id and never its version, so an update doesn't break one. Its code is a new piece of the [shared code module](#ongoing--polish--distribution) that any app can take in. |

**Test:** cite a made-up source in a chapter and export the book; turn smart search on for a made-up project and find a page by what it means; link a second app with *Link all*.

## v4.0 — Where every book stands

🙋 **4.0.0 is out (22 December 2026)**: the Book catalog, Reading mode as a book, the new look, updates like RT Markdown Reader's and the series fix. The rest of this section, 4.0.1 to 4.0.5, came out the same day, together as 4.0.5. 4.0.6 followed on 23 December 2026 with a Fedora `.rpm`, an AppImage that needs no `libfuse2`, two Linux start-up fixes and a Windows installer that turns away computers it doesn't support. 4.0.7 to 4.0.9 the same day brought fixes from testing: Find my files with a folder for each chapter, a question before Send to RT Press, closing that keeps your work, and a question before anything typed in a dialog is thrown away. What remains is trying the send flow against a real RT Press.

The Book Catalog and Works in Progress, kept current by the work itself. It was planned as v3.16, but that number went to citations, smart search and Link all, and then it became v4.0 with Reading mode as a book.
**Older versions may not open a project once 4.0 has** (the catalog adds to how a project is stored), so update every computer.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Book catalog | M | **Released in 4.0.0.** Writing status and series live here. Published editions, formats, dates and store links are RT Author Desk's, shown here once it exists. Until then they're typed in here. |
| 🙋 Reading mode as a book | L | **Released in 4.0.0.** A **Book layout** inside the Reading mode that has been here since 3.13, not a second mode: two pages side by side, or one in a narrow window, that turn like a real book. Left to right by default, and right to left for a book whose language is written that way, chosen by the book's language and changeable by hand. With read aloud on, it reads one page and then the other (the right one first in a right-to-left book), marks what it is saying, and turns the page when the reading reaches its end. The page-turn has its own off switch and is off when the computer asks for less motion. [Design](docs/design/reading-mode.md). |
| 🙋 Book paper looks | M | **Released in 4.0.0.** Pick how the book looks printed, with the names the print services and RT Press use: *Black ink, white paper*, *Black ink, cream paper*, *Black ink, groundwood paper*, *Standard colour* and *Premium colour*, or your theme's own page. Each has the paper's grain, the edge of the pile of pages and a soft shadow in the fold. Black ink is drawn in grey, colour keeps the colours, and the words read at least 7 to 1 on every paper. The choice follows what KDP, Lulu and Barnes & Noble Press really offer, and is remembered for each computer. |
| The suite's new look | S | **Released in 4.0.0.** recon-theme v0.7.0: six built-in typefaces, a font you can add, one shared picker for colour, look and typeface, and a paper texture behind the page. |
| Updates like RT Markdown Reader | S | **Released in 4.0.0.** The updater keeps the last error and shows it when a download fails, and its own logging can't crash the app. |
| Export for RT Press sends the series | S | **Released in 4.0.0.** The series name and the book's number in the series from Book Details were left out of the file for RT Press. They go in now. |
| 🙋 What's left | M | **Released in 4.0.1.** *View, What's Left…* or *What's left* on the Library screen: every book with chapters done (ticked by the author), words, what's next and open to-dos. It is built from the real books each time, so it updates itself. |
| 🙋 To-dos | S | **Released in 4.0.1 for a book and for the project.** Type one, tick it, remove it, up to 200 a list. **Released in 4.0.4: to-dos in the text.** A note on a chapter that begins *To-do* is listed under its chapter in What's left and counts as open. |
| Reading order | S | **Released in 4.0.2.** *View, Reading Order…*: the open project's books in publication order (first edition date) beside story order (earliest dated Timeline event that names the book). |
| Where this was sent | S | **Released in 4.0.3.** The day a book reached RT Press, under it in the Book catalog and in What's left. It is this app's own record: RT Press doesn't yet say where the book landed, so it says only where and when. |
| 🙋 Send to RT Press | M | **Released in 4.0.3** as *File, This Project, Send to RT Press…* and a button on a finished book in the Book catalog: the four questions, the confirm line, App Link or a start with the book's path, and the bundle RT Press expects. *Import from RT Story Tracker* started from RT Press (`--send-to=rt-press`) is built for 4.0.5, in a first form: it goes to the same questions for the book that is open. Nothing has been tried against a real RT Press. When a book is marked finished, a button sends the whole book to RT Press, to be set up for KDP, Lulu or another printer. It works with RT Press linked, installed or running, and saves a .rtbook file when it isn't there. The button waits for RT Press to open books. *File, This Project, Export for RT Press…* (released in 3.16.1) already saves that file, and asks first: *Protect this file with a password?* Yes seals it with a password typed twice, using the shared `book-file` piece (recon-core v0.6.0), so nothing in it can be read without the password, and RT Press asks for that password; a forgotten password can't be recovered. No saves the plain file, which anyone who has it can read, so it should stay out of synced folders and be deleted when done. A project with a password is never exported either way. [Plan](docs/design/send-to-rt-press.md). |
| 🙋 Book folder | M | **Released in 3.16.1.** *File, This Project, Book Folder…* turns on one folder that holds a whole book for every Recon Towers app; this app owns only its `story` folder in it. The book itself stays in this app's own storage (a database in a synced folder can be damaged), and the folder gets closed copies: after a quiet time, when the book closes and on *Save a copy now*, one file per computer, written whole. It needs the book to have a password, and keeps a sealed `book.rtbook` for RT Press, never a plain one. When another computer has a newer copy it offers *Use theirs*, *Keep mine* and *Keep both* and merges nothing; a copy still syncing is left alone. Turning it off deletes nothing. If the folder is moved or renamed, it is found again by the book's id in its marker, not by the old path: copies pause, the app looks beside where it was, in Documents, Desktop and Downloads and in the usual cloud folders (two deep), offers what it finds and changes the saved place only after a yes. **First start:** the first time the app starts on a computer it asks *Have you used RT Story Tracker before?* before the Tutorial. Yes asks where the book folder is, says what it found, can bring a copy of the book in, and sorts loose files only after a yes, showing where each would go; No or Skip goes into the Tutorial and, once the first book has a password, offers a book folder once. Someone already using the app is not asked, and *Help, Start over with the first-start question* asks again. It takes in the `book-folder` piece of the shared code module (recon-core v0.6.0). [Plan](docs/design/book-folder.md). |

**Test:** Works in Progress can be retired, because this view says the same thing on its own. Read a made-up chapter in the book layout in both directions, with read aloud on, on each paper, and the pages turn, the words read and nothing is saved.

## v4.1 — What writers asked for

Requests that came in while 4.0 was being used. Released as 4.1.0.

| Feature | Details |
|---|---|
| ✅ 🙋 Move several chapters together | Shift-click or Ctrl-click, then drag or use the menu. A new part can start at a chapter. [Issue 141](https://github.com/neogentrics/rt-story-tracker/issues/141). |
| ✅ 🙋 Word colors and highlights on import | A Word file keeps its text colors and highlights. [Issue 120](https://github.com/neogentrics/rt-story-tracker/issues/120). |
| ✅ 🙋 Recordings belong to chapters | Matched by name, played from the chapter, and Find my files can leave audio out. [Issue 135](https://github.com/neogentrics/rt-story-tracker/issues/135). Turning a recording into text comes later. |
| ✅ 🙋 Calendars that travel | Save a calendar to a file, bring one in, keep it for other projects, and give it units of its own. [Issue 134](https://github.com/neogentrics/rt-story-tracker/issues/134). |
| Changes sent back from RT Press | Next, as a 4.1 update, once RT Press can send them. |

## v4.2 — Leaving Notion

🙋 The goal. Everything is ready, so now it moves.

**4.2.0** also has the *What’s new* window every Recon Towers app now shows after an update.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Import from Notion | L | **Released in 4.2.0** from a Markdown & CSV export, as *File, This Project, Bring In a Notion Export…*. Reading Notion directly with a token is not built: it needs your token. Pages and databases, with their links, from a Notion export or a token you create. Maps to your record types. |
| Check it matches | M | **Released in 4.2.0:** the report at the end of an import. A report: every page counted, and any field that didn't land. |
| 🙋 Universe Bible export | S | **Released in 4.2.0** as *File, This Project, Universe Bible…*. One file with all that's canon, for Gemini and others that read only files. |
| Keep a Notion copy (optional) | M | Only if [decision 20](docs/decisions.md) says so. |

**Test:** a month of story work with Notion closed, and nothing missing.

## v4.3 — Pictures and tables on the page

🙋 What RT Markdown Reader's pages can hold. Released as 4.3.0, ahead of its old place in the list.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Pictures in chapters | M | **Released in 4.3.0.** Insert a PNG or JPEG from a file or from the chapter's attachments. It goes into Word, ODT, PDF, EPUB, web pages, Markdown and RTF. Encrypted like the rest. |
| 🙋 Tables | M | **Released in 4.3.0.** Insert one, add and remove rows and columns, and export it in every format. |
| 🙋 Clean paste | S | **Released in 4.3.0.** A list from Word arrives as a list, and *Edit, Paste as Plain Text* brings only the words. |
| Bookmarks | S | **Released in 4.3.0.** Mark a place and jump back to it. Private notes are already comments, which stay out of the book. |

Sending a book with a table or a picture to RT Press came in 4.4.0.

**Test:** a chapter with a picture and a table comes out right in Word, PDF and EPUB, and survives the KDP previewer.

## v4.4 — Find your way around

🙋 What a big project needs once it has hundreds of chapters and records. Released as 4.4.0, ahead of its old place in the list.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Quick Open | S | **Released in 4.4.0.** Type a few letters to jump to any chapter or record. |
| 🙋 Command palette | S | **Released in 4.4.0.** Every command, by name, from the keyboard. It opens on Ctrl+K, as in the Reader, so *Look Up a Record*, which has Ctrl+K today, becomes a command in it and takes another key, which can be changed like any other. Changing shortcuts is already in [v3.10](#v310--versions-of-a-record). |
| 🙋 Help Center guides | M | **Released in 4.4.0.** Numbered, searchable guides kept as plain Markdown files in a `help` folder, like RT Markdown Reader's, each able to jump to the setting it explains. The Help Center in 3.10 is a short page of topics; these replace it. |
| Adjustable toolbar | S | **Released in 4.4.0.** Hide, reorder and shrink toolbar buttons, with names beside the icons if wanted. Copied from RT Markdown Reader's when it exists, in its v3.13. |
| 🙋 Back from RT Press | M | **Released in 4.4.0.** RT Press sends a book back, and each change is taken or refused. Books with pictures and tables can be sent to it. |

**Test:** run a morning’s work from the keyboard alone.

## v4.5 — Claude does what you can

🙋 Asked for on 24 December 2026, for writing with full hands: Claude Desktop or Claude Code does in the app what you would, by asking.
Released as 4.5.0, with the Recon Towers theme's colour families and redrawn looks. 4.5.1 (24 December 2026) added a Support us on Patreon button in About and two fixes to the looks. 4.5.2 (the same day) fixed unreadable typed comments and left nothing running for Claude on Linux and Mac.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Send to RT Press by asking | S | **Released in 4.5.0.** Claude asks whether the book is finished and ready, and sends it once you say yes. |
| 🙋 The rest of the app | M | **Released in 4.5.0.** Export, rename, move, add, copy, the book catalog, to-dos, comments, read aloud and opening a page. Never delete. |
| 🙋 Light, Dark or Auto | S | **Released in 4.5.0.** A choice of its own, beside fourteen colours. |

What Claude couldn’t do yet in 4.5 came in [v4.6](#v46--claude-does-the-rest). Never: deleting, passwords and locking, the Trash, and choosing what
Claude may do.

**Test:** with a real Claude client and made-up text, ask it to send a book, export it, rename and move things.

## v4.6 — Claude does the rest

🙋 The rest of *Claude does what you can*. Released as 4.6.0, with the Recon Towers theme 0.13.1; Preferences, About and Help are one size.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Calendar and your own kinds of record | M | **Released in 4.6.0.** Claude reads and sets the story’s calendar, and adds and changes kinds of record. It takes nothing away that a record or a date uses. |
| 🙋 Timeline, sources and citations | M | **Released in 4.6.0.** Arrange the Timeline, mark clashes, add and bring in sources, cite one and choose the citation style. |
| 🙋 RT Press’s changes and new projects | S | **Released in 4.6.0.** Take or refuse what RT Press sends back, and start a new project, which stays closed to Claude until you choose a level for it. |

Saved views of a list of records and the ranges of record numbers came in 4.6.1, so nothing that makes sense for Claude is left out.

**Test:** with a real Claude client and made-up text, set up a calendar, put events on the Timeline and cite a source.

## v4.7 — Claude and AI

🙋 Must be in the app, with settings for how far it goes. The AI services are built into this app, with no other app needed, and come
from the [shared code module](#ongoing--polish--distribution). Connecting Claude Desktop and Claude Code to your projects came
earlier, in [v3.13](#v313--connect-claude-reading-mode-and-the-tutorial). AI is an add-on: it's off until you turn it on, and the app is
complete without it. Released as 4.7.1. It was tested with a stand-in server and made-up text: no real AI service has been tried yet.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 AI assist (optional) | M | **Released in 4.7.1.** Proofread, rewrite, shorten, translate or summarise a selection. You see the change and accept it. |
| 🙋 Your choice of AI | M | **Released in 4.7.1.** Claude, ChatGPT, Gemini, Mistral or OpenRouter, with a different model for each task if you like. Your own account and key. |
| 🙋 Claude Code | S | **Not in the app.** A Claude plan sign-in instead of a key is not allowed: Anthropic's terms don't let another app offer it or use your plan for you. *Open in Claude Code* from a project is not built. |

**Test:** proofread a selection with your own key, and see the change before accepting it. (Not yet done with a real service.)

## v4.8 — Picture books

🙋 Children's books and other short books, without chapters. Asked for on 26 December 2026. Released as 4.8.0.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Picture books | L | **Released in 4.8.0.** Page by page, each with its picture, words and a note to the illustrator. You choose each page's layout: words under, over, around or on top of the picture, picture only, words only, or one picture across two pages. A print PDF with bleed. |
| 🙋 Short books | S | **Released in 4.8.0.** One run of words, no chapter headings or contents page. |
| 🙋 Send a picture book to RT Press | M | **In 4.8.0**, for RT Press 2.20.0 or later ([rt-press#76](https://github.com/neogentrics/rt-press/issues/76)). Words around a picture wait for RT Press. |
| Picture book e-books | M | A fixed-layout EPUB. |

**Test:** make a book of 24 pages with each layout, export it, and check it in a printer's previewer. (Not yet done.)

## v4.9 — From your recordings and chapters

🙋 What is still open from the requests in [issue 135](https://github.com/neogentrics/rt-story-tracker/issues/135), [issue 133](https://github.com/neogentrics/rt-story-tracker/issues/133) and [issue 134](https://github.com/neogentrics/rt-story-tracker/issues/134).

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Turn a recording into text | M | **Built.** On your computer, with a speech model you download once. It becomes a new chapter or a research note, never over your writing. |
| 🙋 Records and the Timeline from your chapters | L | **Built.** Names and written dates are picked out by rules and wait for you to keep or remove them. Events with no date written are not found. |

**Test:** with a real recording of yourself and each model, read what it heard against what you said. (Not yet done.)

## v4.10 — Two computers

🙋 Same work on a desktop and a laptop, with no account.

| Feature | Size | Details |
|---|:-:|---|
| 🙋🛡️ Pairing code | M | A one-time code on one computer, typed on the other. Each saves the other's key. |
| 🙋 Sync | L | Over your home network, or through a folder you already sync, encrypted. |
| Both changed it | M | Writing is never dropped: both versions are shown side by side. |
| Paired devices | S | See them, choose what each can reach, and remove any. |

**Test:** change different things on two computers offline, reconnect, and check both. Then change the same chapter.

## v4.11 — Files kept in step

🙋 Optional sync of a file with RT Markdown Reader. Needs App Link version 2.

| Feature | Size | Details |
|---|:-:|---|
| 🙋🛡️ Linked files | M | A chapter or record tied to one Markdown file, per item. Off in locked projects. |
| 🙋 Changes to accept | M | A change in the file shows up as something to accept or reject. |
| RT Markdown Reader on another computer | M | Using the same pairing as v4.8. |

**Test:** edit in each app, then in both at once. Comments in StoryTracker survive an edit from the file.

## v4.12 — Hear it and say it

🙋 Read aloud itself moved up to 3.12. This release is the rest: names said right, and dictation, with offline voices and speech to text,
so nothing leaves the computer. Both are built into this app, with no other app needed. They're to come from the
[shared code module](#ongoing--polish--distribution), though these pieces aren't in it yet: they move in only on the owner's go.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Names said right | S | Read aloud uses the dictionary's pronunciations, so an invented name is taught once. |
| 🙋 Dictation | M | Speak and it types, with the offline Whisper model and a choice of microphone. |

**Test:** with the computer offline, hear a chapter with an invented name said right, and dictate a page.

## v4.13 — Themes of your own

🙋 The rest of *Find your way around*, which waits on the themes shared across the apps.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Customize Theme | M | Change a theme's colours, and share them with RT Markdown Reader. |
| 🙋 Themes shared across the apps | L | **Waiting for the owner's go, apart from the shared looks, which are now in [3.12](#v312--read-aloud). Nothing else here is being built.** Three parts, decided for the whole suite. **(1) One shared set:** themes, tokens, looks and the contrast tests live once, in a private repository, instead of a copy in each app. An app takes them in with a script that copies the files at a pinned version and writes a lock file. Both are kept with the app, so building it never needs that repository, and a test fails if the copy no longer matches the lock. **(2) Added themes, kept once:** a theme you make or load is stored once in the App Link folder you and the apps share, so every app offers it. It's checked, and refused if its contrast is too low. **(3) Following:** changing the theme, look or colour-safe in one app switches the linked apps on the same computer too. It needs an addition to App Link, and that protocol decision isn't made yet. This app keeps its extra themes: Slate, Blue/Orange, Plum, Evergreen and Aero. |
| 🙋 Colour-safe | S | Colours that work for colour-blind readers, in every theme. |

**Test:** pass the contrast test with a custom theme, with each of the three looks.

## v4.14 — Writing patterns

🙋 **Waiting for the owner's go. Nothing here is being built.** When he says go, it moves up to just after [v3.13](#v313--connect-claude-reading-mode-and-the-tutorial).
It finds what makes writing sound machine-made or careless, across a whole book or series, so you can correct, edit or keep each one and
the writing sounds like you. RT Story Tracker and RT Markdown Reader are the first two apps to get it. The suite's description is under
*Writing patterns in every app that edits text* in
[docs/app-suite.md](https://github.com/neogentrics/rt-markdown-reader/blob/main/docs/app-suite.md) in the Reader's repository.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 A check with no AI | M | **The first layer, built first.** It runs on your computer, offline. It finds repeated words and phrases, repeated sentence openings, sentences that are all very much the same length, stock phrases AI overuses, and phrases from your own banned list. Every flag says why. |
| 🙋 Your banned phrases | M | The phrases you never want to see, kept once for all the apps in the App Link folder that's yours on this computer, and counted across a whole book or series, so a habit shows. The list can be exported as a *never write these* block to give an AI session. |
| 🙋 You decide on every flag | S | Flags are marks you accept, reject or ignore. Nothing is ever changed by itself, and each rule can be turned off. It makes no promise to get past AI detectors. |
| 🙋🛡️ An optional AI pass | M | **The second layer,** for what rules can't see. It uses your own choice of service, or a model on your computer, and is off until you turn it on. Your words stay on your computer: nothing is sent to a service unless you turn this on and choose one. |

**Test:** with the computer offline, check a whole series: each flag says why, a banned phrase is counted across every book, and no word
of the writing changes until you accept a change. Turn a rule off and its flags go. With the AI pass off, nothing is sent anywhere.

## v4.15 — Publish from this app

🙋 Publishing to blogs and wikis won't need a second app. The owner decided on 27 November 2026 that it joins the
[shared code module](#ongoing--polish--distribution) ([decision 32](docs/decisions.md)). **It depends on that module.** The module
exists now, but no publishing code is in it, and that moves in only on the owner's go. Nothing is being built yet.

| Feature | Size | Details |
|---|:-:|---|
| 🙋🛡️ Publish to blogs and wikis | L | Publish a chapter or a post to blogs, such as WordPress and Ghost, and to wikis, from inside this app, with no other app needed. It comes from the shared code module. The sign-ins it uses are kept inside the Lock. RT Markdown Reader can still do it over App Link. |

**Test:** with RT Markdown Reader not installed, publish a chapter to a blog and to a wiki. Nothing is sent until you choose to send it,
and no sign-in can be read outside the Lock.

## v5.0 — The companion

🙋 Phones, tablets and Chromebooks. A second app, which is why it's a major version. Only the desktop has the database:
these devices sync with it.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 The Android app | L | Runs on phones, tablets and most Chromebooks. Pairs by QR code. |
| 🙋 Read & look up | M | Records, timeline and chapters, offline. |
| 🙋 Notes & ideas | M | Quick notes that land in the project. |
| 🙋 Write on it | L | Chapters on the go, queued until it reaches the desktop. |
| 🙋 Approve from your phone | M | The phone as a way back into a locked project. |

**Test:** write on a phone with no connection, reach the desktop later, and nothing is lost.

## Later — only if needed

💡 Ideas kept for later, if people ask for them.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Theme and font packs | M | Download more themes and fonts as packs, and share them with RT Markdown Reader. |
| Your own PostgreSQL server | M | Connect to a server you run yourself. |
| Add-ons | L | Extra features you can add to the app, as in RT Markdown Reader. |
| Canon checking with AI | M | Read a chapter against the records and flag what doesn't match. |
| Scripts & screenplays | M | A writing mode, from the old roadmap. |
| Writing with others | L | Sharing a project with an editor or co-author. It needs a service in the middle. |
| Relationship maps | M | Family trees and who knows whom, drawn from the links. |
| iPhone and iPad | L | Depends on [decision 17](docs/decisions.md). |

## Ongoing — Polish & distribution

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Shared code module | L | **Started: it's `recon-core`. So far it holds seven pieces: the engine for read aloud, which this app took in with 3.12, the update card, citations, smart search and Link all (the last three in 3.16.0), the encrypted book file, which Export for RT Press takes in (built, not released), and the book folder, which this app takes in too (built, not released). Each further piece waits for the owner's go.** It's one private repository, like the one for themes, for the code more than one app needs: read aloud, dictation, your own AI service, citations, document formats, publishing to blogs and wikis, and the other overlaps. Each app that needs a piece takes in its own copy, so it works with only that app installed. Hand-offs between apps over App Link stay a bonus. [Decision 31](docs/decisions.md). |
| 🙋 Moving code into the shared module | M | The code RT Markdown Reader already has moves into `recon-core`, one piece at a time, and each app takes in its own copy: citations and smart search came in for 3.16.0, released 2026-12-10. **Link all is the first piece written in the module,** for every app to use. RT Markdown Reader isn't changed by any of this: how it switches over to its copy is written down for its own session. |
| Code signing | S | Windows and Mac, as for RT Markdown Reader. |
| Tutorial & Help Center | M | The Tutorial, with its item in the Help menu, is built in [v3.13](#v313--connect-claude-reading-mode-and-the-tutorial). The longer Help Center guides are built in [v4.13](#v413--themes-of-your-own); until then the Help Center is a short page of topics. |
| Accessibility | S | Screen readers, contrast and keyboard use, checked in the tests. Started in 3.10: one test opens every main screen and checks every control has a name and the main flows work from the keyboard. |
| Languages | L | Every word of the app's own in one table per feature, with Spanish, French and German and right-to-left layouts, as in RT Markdown Reader. Product names aren't translated. |
| Recon Towers App Store | S | StoryTracker goes back on the App Store page when the rebuild is done. Until then it stays on The Bench. |

## Open decisions

The full list is in [docs/decisions.md](docs/decisions.md).
