# Changelog

All notable changes to RT Story Tracker (StoryTracker until 3.0) are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [4.9.0] - unreleased

### In short
- **Turn a recording into text**, on your own computer.
- **Names and dates from your writing** go into Records and the Timeline, for you to keep or remove.

### Added
- **Turn into text** on a chapter's recording and in the Files window. It is listened to on your computer and never sent anywhere. You download a speech model once, after agreeing to its size and licence: a faster one (78 MB) or a more accurate one (250 MB). Read what it heard, put it right, and make it a new chapter or a research note. It makes mistakes, above all with names.
- Claude can list your recordings and ask the app to turn one into text.
- **People, places, objects, groups and dated events** are picked out of new writing and added to Records and the Timeline, marked Not confirmed. Keep, rename, re-sort or remove each one, with the sentence it came from. Removed ones stay removed, and records you already have are never changed.
- **Scan this book** does the same for writing you already had. New writing can be left out with one tick box.
- It is done on your computer by rules made for English, not by an AI. A name has to appear more than once, an event needs a written date, and some finds will be wrong.
- Claude can list what was found, scan a book and keep what you say. Removing is left to you.

### Fixed
- The first screen no longer scrolls sideways in a small window. The list of book kinds added in 4.8.0 caused it.

## [4.8.0] - 2026-12-26

### In short
- **Picture books**, laid out page by page, and **short books** with no chapters.

### Added
- **Picture books.** Each page has its picture, its words and a note to the illustrator, and you choose its layout: words under, over, around or on top of the picture, picture only, words only, or one picture across two pages. It prints to a PDF with bleed, with a title and copyright page, and says which pictures are too small to print sharply.
- **Short books**, one run of words with no chapter headings or contents page.
- **Square page sizes** (7.5, 8.25 and 8.5 inches), 8 × 10 and a wide 8.25 × 6.
- Claude can set a book’s kind and lay out its pages.
- Send a picture book or a short book to RT Press 2.20.0 or later.

A picture book exports only as a PDF. RT Press can’t set words around a picture yet. A printer’s own previewer has not been tried. Projects opened by 4.8 can’t be opened by older versions.

## [4.7.1] - 2026-12-26

4.7.0 was built but never published.

### In short
- **AI writing help, if you want it:** proofread, rewrite, shorten, translate or summarise words you select, then accept or reject what comes back. It’s off until you turn it on in Preferences.

### Added
- **AI writing help** (Edit, then AI Writing Help, or right-click selected words): Claude, ChatGPT, Gemini, Mistral or OpenRouter, with your own key, and a different model for a task if you like.
- Only the words you selected are sent, the window says which AI they go to, and nothing changes until you accept it. Accepted words keep your formatting, Undo puts them back, and the chapter as it was is kept in its versions.
- A project with a password sends nothing anywhere.
- No real AI service has been tried yet: this was tested with a stand-in server and made-up text.
- There is no Claude Code or claude.ai sign-in for this: Anthropic’s terms don’t allow another app to use a Claude plan that way.

## [4.6.3] - 2026-12-26

### In short
- **A project can keep its backups in a folder of its own**, and hint text in empty boxes can be read in every theme.

### Added
- **A backup folder for one project** (Preferences, Backups, “Folder for this project…”). The other projects keep using the shared folder. (issue #129)

### Changed
- **The colour themes** (Recon Towers theme 0.14.1): the bars and side panel now use a lighter shade of the theme’s own colour, where seven themes had a second colour there, and Storm (dark) is a plain storm grey.

### Fixed
- **Hint text in an empty box can be read** in every theme.

## [4.6.2] - 2026-12-25

### In short
- **A chapter open beside another now shows what Claude changed there**, so typing in it no longer saves the old words back over the change.

### Fixed
- **A chapter open beside another now shows what Claude changed there.** After Claude kept RT Press’s changes or changed the citation style, that chapter still showed the old words, and typing in it saved them back over the change. The earlier version was kept, so nothing is gone: see the chapter’s versions. (issue #163)
- **Putting a change back and accepting a suggestion by Claude wait for your typing**, as its other changes do.

## [4.6.1] - 2026-12-25

### In short
- **Claude can now save views of your records and use ranges of record numbers**, the last two things it couldn’t do.

### Added
- **Saved views:** Claude can list a kind’s views and what one shows, and save or change one. It takes none away, and a view that sorts or filters by something that’s for you alone stays yours.
- **Record numbers:** Claude can set up ranges, give a new record a number from one, and number a record. A record under canon lock keeps its number.

## [4.6.0] - 2026-12-25

### In short
- **Claude can do much more for you:** your calendar, your own kinds of record, the Timeline, sources and citations, what RT Press sends back, and a new project.

### Added
- **Calendar:** Claude can read it, set it up or change it, and keep it for other projects.
- **Your own kinds of record:** make one, add and rename fields, add choices, and say which fields the Timeline reads.
- **Timeline:** read the events in order with their clashes, set it up, and mark a clash as meant.
- **Sources:** add one, bring many in from Zotero, BibTeX or CSL JSON, cite one in a chapter and choose the citation style.
- **RT Press:** hear the changes it sent back and keep or leave each one.
- **A new project** by asking. Claude isn’t let into it until you choose a level for it.

### Changed
- **Preferences, About and Help are one size**, taken from the app’s window, and grow with it.
- The shared Recon Towers theme (v0.13.1): a darker button edge in the Metallic look.
- When GitHub is busy, the update check now says it could not check just now. What’s New wears the theme’s look.

Claude still takes nothing away: no field, choice or source is removed, and it can’t reach the Trash, a project with a password or what is for you alone.

## [4.5.2] - 2026-12-24

### In short
- **A new comment can be read as you type it** in light themes with Carbon, Retro CRT or Neon Glow.
- **Linux and Mac:** nothing of the app stays running for Claude while the app is closed.

### Fixed
- In a light theme with the Carbon, Retro CRT or Neon Glow look, the words typed into a new comment couldn’t be seen.
- The way back from a record (“All records”) can be read on the woven and shaded backdrops.
- **Linux and Mac:** the connection Claude starts is now a small Perl script, so no copy of RT Story Tracker runs while the app is closed. Where it was added before, Claude’s settings are moved to it when the app next opens. A computer without Perl keeps the old connection.

## [4.5.1] - 2026-12-24

### In short
- **Support us on Patreon** is now a button in Help, then About.
- **Two looks fixed** when your computer asks for more contrast: the buttons of Neon Glow and Retro CRT are plain there.

### Added
- **A Support us on Patreon button in About.** It opens the Recon Towers page in your own browser. Nothing in the app depends on it.

### Fixed
- With more contrast asked for, Neon Glow’s and Retro CRT’s buttons no longer stay dark glass (the shared Recon Towers theme, v0.12.1).

## [4.5.0] - 2026-12-24

### In short
- **Ask Claude to do it.** With Claude Desktop or Claude Code connected, say “Send my book to RT Press”, export, rename, move and more.
- **Light, Dark or Auto** is its own choice now, beside fourteen colours.
- **The looks are drawn again.** The bars look quite different, mostly in Metallic, Holographic, Neon Glow, Retro CRT and Carbon.

### Added
- **Send to RT Press by asking Claude.** It asks whether the book is finished and ready, and sends it once you say yes. RT Press 2.16.0, connected to Claude too, can be told to open it.
- **Claude can do most of what you do**: export a book or the whole project, save the Universe Bible, back up, rename, move, add and copy, set a book’s status and details, keep to-dos and word goals, mark chapters done, add comments and ideas, replace words everywhere, open and read aloud a chapter, open another project you’ve let it into, and put back its own changes.
- Claude never deletes anything, and never reaches a project with a password, the Trash, or what’s for you alone on a record. Help, under Connect Claude, lists what it can’t do.

### Changed
- At Suggest, Claude can now send, export, back up and add comments when you ask. Changing the story still needs Read and write.
- At Read and write, Claude may now rename and move.
- The shared Recon Towers theme is updated (recon-theme v0.12.0). The twenty-six themes are now fourteen colour families, each with a light and a dark version. “Same as this computer” is now Auto.
- Some themes were replaced, and yours is moved for you: Dusk to Plum, Aero to Storm, and Evergreen to Forest. The app says so once.
- High Contrast has a light version as well as a dark one.
- In Metallic and Holographic the bars and side panels are always pale, and in Neon Glow, Retro CRT and Carbon always dark, whatever the colours.

## [4.4.0] - 2026-12-24

### In short
- **Jump anywhere.** Ctrl+T finds a chapter or record, and Ctrl+K finds a command.
- **A book can come back from RT Press**, and books with pictures and tables can be sent to it.
- **Help you can search**, and a formatting bar you can arrange.

### Added
- **Tables and pictures go to RT Press** (2.11.0 or later), instead of the book being refused.
- **A book can come back from RT Press** (2.12.0 or later). Each change is shown beside what’s here, and nothing changes until you take it.
- **Quick Open** (View, Ctrl+T) jumps to any chapter or record by a few letters of its name.
- **Command Palette** (View, Ctrl+K) lists every command by name, with its key.
- **Customize Toolbar** (View): leave buttons off the formatting bar, reorder its groups, make the buttons smaller or show their names.
- **Help Center guides**: numbered, with a search box and links that open the setting a guide is about.

### Changed
- Look Up a Record now has Ctrl+D, since Ctrl+K opens the command palette. A key you chose yourself stays as it is.

### Fixed
- RT Story Tracker and RT Press can be linked. Each said the other needed an update, so a book couldn’t be sent over the link or come back.

## [4.3.0] - 2026-12-24

### In short
- **Pictures and tables on the page.** Both go into Word, PDF, e-books and the other exports.
- **Bookmarks.** Mark a place and jump back to it.
- **Cleaner pasting.** A list from Word stays a list, and you can paste as plain text.

### Added
- **Edit, Paste as Plain Text** brings in only the words.
- **Pictures in chapters.** Insert picture puts a PNG or JPEG on the page. It goes into Word, ODT, PDF, e-book, web page, Markdown and RTF, and plain text and XML say where it is. A book with a picture can’t be sent to RT Press yet.
- **Tables in chapters.** The Table button puts one on the page, and it goes into Word, ODT, PDF, e-book, web page, Markdown, RTF, text and XML. Sending a book with a table to RT Press isn’t possible yet. Once this version has opened a project, older versions can’t.
- **Bookmarks.** Edit, Add Bookmark marks a place; Edit, Bookmarks lists every one and takes you there.

### Fixed
- A list pasted from Word arrives as a list, not as lines with a typed bullet or number.

## [4.2.0] - 2026-12-23

### In short
- **Bring in all of Notion at once.** Choose the unzipped export and read the report of what landed.
- **A Universe Bible.** One file with what your records say about your world, without anything meant for you alone.
- **What’s new.** After an update the app says what changed, once.

### Added
- **File, This Project, Bring In a Notion Export** reads an unzipped Markdown and CSV export. Each database becomes a kind of record, links between databases are made, other pages become lore pages, and a report counts every page and names what didn’t land.
- **File, This Project, Universe Bible** writes series and books, your calendar, the timeline and each kind of record to one Markdown file, using the latest frozen version where a kind keeps versions.
- **What’s new** opens once after an update, and from the Help menu.

## [4.1.0] - 2026-12-23

### In short
- **Move several chapters at once.** Select them in the list, then drag them or send them to a part.
- **Recordings belong to chapters.** Play a chapter’s recording from the chapter.
- **Your calendar travels.** Save it to a file, use it in another project and give it units of your own.
- **Word colors come in.** Text colors and highlighting are kept when you import.

### Added
- **Several chapters can be moved at once.** Shift-click takes a run of them and Ctrl-click (Cmd on a Mac) picks them one at a time; drag them, or right-click one to send them to a part or another book.
- **Recordings belong to chapters.** A recording is matched to a chapter or record by its name, the Files window shows which and lets you change it, and the chapter offers to play it.
- **Leave out audio files** is a choice in Find my files.
- **Your own calendar travels.** Save it to a plain file, bring one in, or keep it for other projects. It can also have units of its own, such as a span of ten years, and a date written as “Span 3” is understood.
- **Importing from Word keeps your text colors and highlighting.** Black text stays ordinary text.
- **Start a new part here**, on a chapter’s menu, puts it and the chapters after it into a new part. Move to a part is on the menu too.

### Changed
- Ctrl-click on a chapter in the list now selects it. To open it beside, use Alt-click, the button on its row or its menu.

### Fixed
- In the Files window, the More button no longer drops onto a line of its own when the player is open.

## [4.0.9] - 2026-12-23

### Fixed
- **Signing out of Linux loses a second or two at most.** Linux ends an app without telling it, so there what you type, and a comment you’re changing, is now saved at every short pause. A comment not yet added, or something typed in an open dialog, is still lost.
- **A dialog with something typed in it asks before discarding it.** Esc, Cancel, Close or closing the app used to drop a half-written idea, a new record type or a book’s details without a word.
- **The looks can be seen.** Retro CRT shows its scan lines, Carbon its weave, Matte its grain, and so on, on light and dark themes alike (the shared theme, 0.7.2).
- High Contrast draws an outline round every button, not only those on the bars.
- Preferences, Appearance: colour cards are all one height, and looks and typefaces are cards in a grid.

### Security
- The updater now uses a fixed version of the library that compares version numbers (`semver` 7.8.6).

## [4.0.8] - 2026-12-23

### Added
- **Buttons over a record’s notes.** Bold, italic, lists and left, center, right and justify, as on a chapter page.

### Fixed
- **Alignment survives the trip.** Word files keep justified text and the alignment of headings, lists and quotes when brought in; OpenDocument files keep theirs both ways; a print PDF keeps lines you set to the left.
- **Windows: nothing of the app stays running for Claude.** The connection Claude starts is now a small Windows PowerShell script, so no copy of RT Story Tracker shows in Task Manager or holds up an update while the app is closed. Connections already set up are changed over the next time you open the app; restart Claude once after that.
- **Closing the app keeps what you typed.** If the latest changes can’t be saved, the app stays open and says why, and a comment or name still being typed is saved on the way out. Signing out or shutting down the computer isn’t covered yet: on Linux nothing is held back, and on Windows the save is only attempted. The app saves as you type, so the last few seconds are what’s at risk.
- High Contrast draws an outline round every button on the bars.
- In reading mode the read aloud bar follows the theme, like the top bar.
- A centred or right-aligned list item takes its bullet with it.
- The *select some words first* warning goes once a comment is started.
- Files: beside the audio player, a file’s buttons stay together instead of leaving *More* on a line of its own.

## [4.0.7] - 2026-12-23

### Added
- **Save a Copy remembers where.** It offers the folder you used for that project last time, and Preferences, Backups points to it.

### Changed
- **Send to RT Press asks first** whether the book is finished and ready. *Yes, send it* sends it; *No* takes you back to the screen you were on. *Choose what goes* is there to change the chapters and layout first.
- **The page turn in the book layout curls like paper**, showing the next page on the back of the leaf.
- Backup files are named with the time and then the project's name.

### Fixed
- **Find my files: a folder for each chapter, with drafts inside,** comes in as one chapter per folder, the highest number as the text and the others as its earlier versions. It can be told they are separate pieces instead.
- **Find my files: Cancel no longer leaves an empty project** in the library.
- Find my files no longer leaves empty brackets where a date was taken out of a name.
- **Book layout: changing the text size keeps your place**, including after read aloud.

## [4.0.6] - 2026-12-23

### Added
- **A Fedora package.** There is a `.rpm` beside the `AppImage` and the `.deb`.

### Changed
- Newer versions of the libraries behind the editor and the Word export.
- **The AppImage needs nothing installed by hand.** It no longer needs `libfuse2`.
- **Windows: unsupported computers are turned away by the installer.** It stops before writing anything on Windows older than 10 version 22H2, on 32-bit Windows and on Windows Server, and no update is offered there. A copy already installed keeps working.

### Fixed
- **Linux: a blank, frozen window when the keyring was locked** (usual with automatic login). The app now asks for it at start only when something is saved there.
- **Linux: the AppImage could start with no window.**

## [4.0.5] - 2026-12-22

### Added
- **RT Press can ask for a book.** When RT Press starts this app with its *Import from RT Story Tracker*, the app says *RT Press wants to import a book* and, if a book is open, goes straight to the questions of Send to RT Press, ending in the same *Is this ready to send to RT Press?* If no project is open it says what to open and where to choose Send to RT Press. Nothing is sent by being asked: the last Yes is still yours. This app reads only that one exact request, from RT Press.

## [4.0.4] - 2026-12-22

### Added
- **To-dos in the text.** A note on a chapter that begins with *To-do* (or *Todo*, or *TODO*, with a colon or a dash after it if you like) is a to-do in the text. It is listed under its chapter in What’s left and counts among the open to-dos. Nothing new is kept: take the note away, or change how it begins, and it is gone from the list.

## [4.0.3] - 2026-12-22

### Added
- **Send to RT Press.** *File, This Project, Send to RT Press…*, or *Send to RT Press* on a finished book in the Book catalog (for a book in the project that is open), sends the whole book to RT Press to be set up for KDP, Lulu or another printer. It asks first, with every answer already filled in: is this the order of the book (untick what stays behind, mark a prologue or an epilogue, move chapters up and down), should each part have a title page, which pages go before the story and which after, and the size and paper, which RT Press decides unless you choose them here. Then one line names the book, its chapters and words and whether it has a cover, and asks *Is this ready to send to RT Press?* Nothing is sent without that Yes.
- **How it gets there.** If RT Press is open and linked, the book goes over App Link and RT Press asks you before it opens it. Otherwise RT Press is started with the book as its only argument, and asks you then. If RT Press isn’t on this computer the window says so and offers *Get RT Press* or *Save as a .rtbook file instead*. The file is made in a private folder of this app’s and is removed when this app closes or next starts. A project with a password is never sent.
- **Where this was sent.** A book that reached RT Press has the day written down: a line under it in the Book catalog, and a list in What’s left. A send you answered *Not now* to is not written down.

### Changed
- **A project opened by 4.0.3 can’t be opened by 4.0.2 or 4.0.1.** Where a book was sent is kept with the book’s catalog, and the older versions would drop it the next time they saved the catalog. A copy of each project from before is kept the first time 4.0.3 opens it.

## [4.0.2] - 2026-12-22

### Added
- **Reading order.** *View, Reading Order…* shows the open project’s books twice, side by side: in the order they were published (by the first day among each book’s editions in the Book catalog) and in the order their stories happen (by the earliest dated event on the Timeline that names the book). It says in a line whether the two orders differ. A book with no date on one side is listed under *No date yet* and takes no place in that order. It is worked out each time it opens, so there is nothing to keep up to date, and nothing in your project changes.

## [4.0.1] - 2026-12-22

### Added
- **What’s left.** *View, What’s Left…*, or *What’s left* on the Library screen, shows every book in every project with how far its chapters have come (*3 of 12 chapters done*), its words, which chapter is next and how many to-dos are open, grouped by series like the Book catalog. It is built from the real books each time, so it can’t go stale. Open a book to see its chapters and tick each one as it’s done. Ticking changes nothing in the chapter itself. The books in a project with a password are listed only while that project is open.
- **To-dos.** Each book has a list, and so has the whole project: type one and press Enter, tick it off, remove it. A list holds up to 200. A copy of a book starts with none.

### Changed
- **A project opened by 4.0.1 can’t be opened by 4.0.0.** The to-dos and the done marks are kept with the book’s catalog, and 4.0.0 would lose them the next time it saved the catalog. A copy of each project from before is kept the first time 4.0.1 opens it.

## [4.0.0] - 2026-12-22

### Added
- **The Book catalog.** *View, Book Catalog…*, or *Book catalog* on the Library screen, lists the books in all your projects, grouped by series, with a filter by status. *Edit* sets a book's writing status (Planning, Drafting, Revising, Finished or On hold), its series and number, and its published editions: format, edition, date and store links. The series is the same one as in Book Details. A project with a password shows its books only while it is open.

- **Reading mode as an open book.** *View, Reading Mode, Book Layout* or the book button at the top shows the chapter as two pages side by side, or one when the window is narrow, and *Single page* goes back to the big page. Turn pages with the page edges, the arrow keys, Page Up and Page Down, Home and End, or a swipe of a finger; the pages are turned with a page-turn that can be switched off, and that stays off when the computer asks for less motion. A book whose language is Arabic, Hebrew, Persian, Urdu or another written from right to left turns the other way, with the first page on the right, and *Direction* chooses by hand. Reading aloud reads the left page, then the right (the right one first in a right-to-left book), turns the page and goes on. The window can be any size: the pages are cut again to fit, at the words you were on. Nothing is saved by reading.
- **Paper for the book layout.** *Paper* offers the looks printers do: black ink on white, cream or groundwood paper, and standard or premium colour, each with the paper's grain, the edge of the pile of pages and the shadow at the fold, or your theme's own page. Black ink on paper reads at least 7 to 1. Highlights and coloured letters are shaded for the paper. High Contrast and the system's own colours always show the plain page.

- **Your own fonts.** *Preferences, Appearance, Typeface* has six typefaces that come with the app (the three easier to read ones included) and *Add a font…* for your own: a woff2, woff, ttf or otf file. It is copied into this app's data folder, never sent anywhere, and used for the page you write on. You are responsible for the licence of a font you add. Crystal also has its Sapphire option there.

### Fixed
- **Export for RT Press sends the series.** The series name and the book's number in the series, from Book Details, were left out of the `.rtbook` file, so RT Press had nothing to put on the title page.

### Changed
- **Takes in the shared theme `v0.7.0`** (it was `v0.6.0`): the choice of colours, look and typeface is the shared one, so it looks and works the same as in the other Recon Towers apps. Each look now also lies behind the Library and the lock screen, and quietly under the page; High Contrast stays flat. The Glass page is a little more solid (93%).
- **Updates match RT Markdown Reader.** The update library can no longer crash the app if the console it writes to has closed, and *Check for Updates* now says why a download failed, then tries again in the background.
- **A project opened by 4.0 can’t be opened by 3.16.4 or earlier.** The Book catalog adds a column for the status and editions, so a copy of each project from before is kept the first time 4.0 opens it.

## [3.16.4] - 2026-12-16

Fixes to importing, in both Import and Find my files. A book that has already come in wrong stays as it is: delete it and import the file again.

### Fixed
- **Parts keep their chapters.** A file with *Part 1*, *Part 2* as headings and its chapters as headings a level below came in with one *Untitled chapter* in each part and the real chapters buried inside it. Each part now holds its chapters. ([#114](https://github.com/neogentrics/rt-story-tracker/issues/114))
- **Chapters take their real titles.** A file with a line such as *Chapter One* above each chapter's title came in with chapters named *Chapter One*, *Chapter Two* and no parts for its Acts. The chapters now take the titles under those lines, the Acts become parts, and the Import window says that the label lines aren't brought in. ([#115](https://github.com/neogentrics/rt-story-tracker/issues/115))
- **A title page isn't a chapter.** Lines before the writing starts, such as *Book 1* and *by* a name, came in as tiny chapters and went on to RT Press as chapters. They're left out, and listed in the Import window and in the Find my files report. A chapter named for its file no longer has *.docx* on the end. ([#116](https://github.com/neogentrics/rt-story-tracker/issues/116))

## [3.16.3] - 2026-12-15

### Added
- **Five more looks:** Neon Glow, Matte, Retro CRT, Holographic and Carbon, beside Solid, Metallic, Glass and Crystal. Pick one under Preferences, Appearance, or View, then Look. The page you write on stays flat under all of them, and High Contrast keeps its flat look.

### Changed
- **Takes in the shared theme `v0.6.0`** (it was `v0.5.0`): the five looks. The themes' colours, Metallic, Glass and Crystal are the same bytes.

## [3.16.2] - 2026-12-14

### Added
- **Edit a chapter in RT Markdown Reader and send it back** (*File, This Project, Edit Chapter in RT Markdown Reader*, or the button above the page). The chapter opens there on its own, and **Send Back** brings it home. Each change is shown first and you take it or keep what is here; a paragraph you changed in both places waits for your choice. Paragraphs nobody changed keep their comments and colours, and the chapter as it was is kept in Earlier Versions. Projects with a password can use it: the Reader holds the chapter in memory and cannot save it. It needs the two apps linked and RT Markdown Reader 3.17.2 or later. ([#106](https://github.com/neogentrics/rt-story-tracker/issues/106))

## [3.16.1] - 2026-12-13

A book folder, a first-start question, a password for the RT Press export and a way to mark in-story documents.

- **First start: “Have you used RT Story Tracker before?”** The first time the app starts on a computer, before the Tutorial and before anything else, it asks. **Yes:** you choose the book folder you were working in, and it says what it found and what isn’t there yet. If this app saved copies of the book there, you can bring one in (a book you already have is only replaced after a question that names it, and a copy with a password asks for it). If loose files are lying at the top of the folder, it asks first whether it may sort them, shows where each would go, and moves nothing until you say yes; a file already in the place it would go is left, and nothing is deleted. A folder from a newer version says *Update this app to open this book folder*. **No, Skip, or closing the question:** the Tutorial goes ahead as always and no book folder is made, since one needs a password and there is no book yet; once your first book has a password you are asked once, *Keep this book in a book folder?* It’s asked once on a computer, and not at all if you were already using the app. *Help, Start over with the first-start question* asks again. It uses the shared `book-folder` piece from recon-core.
- Fixed in the Book folder window: in a narrow window its *Close* button was pushed out of sight.
- **A book folder that has moved is found again by its book id.** If the folder is moved or renamed, this app no longer drops it or forgets where it was: it says *The book folder isn’t where it was. Looking for it...*, pauses the copies (and says so, deleting nothing), and looks in the background for a folder whose note file has the same book id: beside where it was, in Documents, Desktop and Downloads, and in OneDrive, Dropbox, Google Drive, iCloud Drive and Syncthing folders, up to two folders deep, reading only that small note file and skipping one that is still syncing. If it finds one it asks *Use this folder?* (*Use it*, *Choose another…*, *Not now*); if it finds several it lists them with when each was last written and chooses nothing; if it finds none you can choose the folder yourself or turn the book folder off. A folder that belongs to a different book is never used. The saved place changes only after you say yes, and the copies start again then. The search is this app’s own, since the shared `book-folder` piece reads one folder and does not search.
- **Book folder** (*File, This Project, Book Folder…*): one folder on your computer or a synced drive can hold a whole book for every Recon Towers app, and this app keeps its own part, a folder called `story`, in it. The book you write in stays in this app’s own storage, so a synced folder can never damage it; the folder gets closed copies. **A password is needed to turn it on:** a book without one is only casually protected, so the window says so and takes you to *Set a password*. You can make a new book folder or use one you already have (a newer book folder than this app understands says *Update this app to open this book folder*, and a folder with no note file is only made a book folder if you say yes). This app then saves a closed copy after you stop typing for a while, when you close the book, and when you choose *Save a copy now*, one file for each computer, written whole so a crash keeps the last good copy. It also keeps `book.rtbook` up to date for RT Press, always sealed with the password, never as a file anyone could read; if the password isn’t known yet, the window says it will be written the next time you turn the book folder on or open the book with its password. If another computer has a newer copy you choose **Use theirs** (after a question that names the book it replaces, which goes to the Trash for 30 days), **Keep mine** or **Keep both**; nothing is merged for you, and a copy that is still syncing is left alone. Turning it off deletes nothing. It never builds, exports, uploads or publishes anything because a file changed. It uses the shared `book-folder` piece from recon-core v0.6.0.
- **Export for RT Press can protect the file with a password.** *File, This Project, Export for RT Press…* now asks first: *Protect this file with a password?* Say yes and you type a password twice; the file is sealed, so nothing in it, not even the book’s title, can be read without that password, and RT Press will ask you for it. It can be the same as the book’s password or a different one, and a forgotten password can’t be recovered. Say no and the file is saved as before, and anyone who has it can read the book, so keep it out of synced folders and delete it when you are done. A project with a password is still never exported. The sealing is the shared `book-file` piece from recon-core v0.6.0.
- **In-story document** (Styles menu, next to Block quote): marks a letter, notice, log or sign inside a chapter, so RT Press can set it as a document and not as a quote. Your earlier chapters are unchanged, and this app’s own exports (print PDF, EPUB, Word and text) still set it as a quote.

## [3.16.0] - 2026-12-09

Three things: **citations**, **smart search** and **Link all**. (Citations and smart search were built as 3.15.3 and 3.15.4;
they and Link all are released together as 3.16.0, which finishes the 3.15 work on lore, research and search.)

**3.15.2 and earlier won’t open a project once 3.16.0 has, so update every computer that opens your projects.** A copy of the
project as it was is kept first. Citations add a database step (step 13), and without it an older version could open a project
and quietly lose the details of its sources and the citations in your chapters. Smart search and Link all need no database
step of their own.

### Citations
- **Citations.** A Research record is a source, and now holds its kind (journal article, book, chapter in a book, doctoral or
  master’s thesis, report, web page), authors, editors, year, where it appeared, volume, issue, pages, publisher, place,
  edition and DOI. A Research kind made earlier gets the new fields once, and one you took away isn’t put back.
- **Insert Citation…** (*Edit* menu, Ctrl or Cmd, Shift, Y): pick a source, add a page if you like, and the citation goes into
  the chapter as it reads in your style, such as (Marsh & Okoye, 2019, p. 9). It’s a hidden mark on those words, like `@`, so
  the words are always worked out from the source. Click one and Insert Citation changes it.
- **Sources and Citations…** (*File*, *This Project*): the project’s style, its sources, and *Update the citations in my
  chapters*, which writes every citation out again from its source. Each chapter that changes keeps its earlier version.
- **Bring in sources** from a BibTeX or CSL JSON file, or from **Zotero running on this computer**. Nothing goes over the
  internet. A source already here (the same DOI, or the same title, year and first author) isn’t made twice.
- **Five styles:** APA, MLA, Chicago (author-date), IEEE and Harvard. There are no footnotes, since the page has none. A numbered
  style numbers in the order a book first cites its sources.
- **Every export format** (Markdown, plain text, web page, XML, rich text, e-book, Word, OpenDocument and PDF, and *Export
  everything*) has each citation as its words, and adds the list of the sources a book cited at its end.
- A source’s citations count as mentions, so the source lists the chapters that cite it, and *Check links* finds a citation whose
  source has gone.
- **Date boxes on Research and other records take a year by itself,** such as 2019, or a month such as 2019-03, as well as a
  whole date. A date that isn’t one yet isn’t saved, and the box says why.

### Smart search
- **Smart search,** in *Search everything*: find a page by what it means, so *who looks after the light on the headland*
  can find a page about a lighthouse keeper. Its results are marked *smart* and sit under the ones that match your words.
  It’s off until you turn it on.
- **The model is downloaded once, and only after you agree.** About 140 MB (multilingual-e5-small, MIT licence, about 90
  languages), with its licence shown first, each file checked against a fingerprint built into the app. Remove it from the same
  box. It runs on your computer, in a process of its own that exists only while a question or the reading is going on.
- **What it works out stays in the project,** encrypted with it, and is never sent anywhere. A locked project has no smart
  search, and locking ends the process. Turning it off in a project deletes what was kept.
- **Only changed pages are read again,** in the background. Word search works throughout.
- On a 2017 desktop processor (Ryzen 7 1700, 8 threads), on Linux, with the real model and a made-up project of 107,693 words in
  50 chapters, reading all 999 passages took 90.7 seconds (about 1,200 words a second), a question took 41 ms (the slowest
  91 ms), and the app’s main process held 194 MB afterwards. **Not measured:** Windows, Mac, a laptop, the process’s own
  memory, real writing, or invented words.

### Link all
- **Link all.** On start-up, if other Recon Towers apps are on this computer and not linked, the app asks once: *Link all your
  Recon apps?* Say yes and each unlinked app is opened in turn, with a step that says to click *Link* in it, then a list of what
  happened: linked, or not linked and why. *Stop* stops after the app being asked. Saying yes turns on App Link if it was off, and
  the question says so.
- **Say no and it never asks again,** but the Recon Towers apps panel has a *Link all* button whenever some app on this computer can
  be linked. Nothing else asks.
- **An app that needs an update to link is named, not offered,** and is never opened.
- **Links already made are not touched,** and a test now holds that. A link was always kept by the other app’s id and never its
  version, so after either app is updated it is still there. Only a change to the App Link protocol itself can break one, and the
  panel then says which app needs an update.

### Changed
- **The code for citations, smart search and Link all is now in the shared code module, recon-core** (`citations`,
  `smart-search` and `link-all`), as this app’s own copy, so each works with only this app installed. The screens, and what to
  open and ask, are this app’s own. RT Markdown Reader is not changed.

## [3.15.2] - 2026-12-09

For **3.15**, the third of five smaller releases: research and web clips.

**3.15.1 and earlier won’t open a project once 3.15.2 has, so update every computer that opens your projects.** A copy of
the project as it was is kept first.

### Added
- **Research**, a ready-made kind of record: web address, source title, author, date, date read, category, tags, notes, and
  what it’s for, as records, series or books. Its page has *Copy web address*; the app never visits the address.
- **Pictures and PDFs** on a research record, encrypted like all attachments. A PDF shows its words in the app, with *Save a
  copy* to see its pages. *Files* shows which source a file belongs to, and can move files to a source and back.
- **Filed web clips…**, in Records: tick which clips filed as chapters become Research records. Those chapters go to the
  Trash. Nothing is ticked to begin with.

### Changed
- **A new web clip becomes a Research record,** with its source in the fields, instead of a chapter in a book called Research.
  Its words don’t count toward any book. It’s still only filed when you choose, held in memory while a project is locked, and
  no picture is ever fetched.
- **A PDF’s words are kept inside the project** after the first search that reads it, so it isn’t read again every time.
  Reading 100 made-up PDFs of 20 pages took 6 seconds, and one of 300 pages 5.7 seconds, on a 2017 desktop processor.
- Date boxes are drawn like the other boxes.

## [3.15.1] - 2026-12-08

For **3.15**, the second of five smaller releases: one search and checking links. Also new buttons that stand out, and a
fourth look, Crystal.

**3.15.0 can still open your projects.** This adds nothing to them. Coming from 3.14 or earlier, see 3.15.0 below: update
every computer.

### Added
- **Search everything** (*Edit → Search Everything*, Ctrl or Cmd, Shift, A, or the button at the top): one box for chapters,
  every kind of record (names, fields and notes) and the words of attached PDFs. Results are grouped by what they are, and
  choosing one opens it at the match. A PDF opens as its words. It matches as *Find* does, searches author-only notes and
  leaves the Trash out. A PDF that's only a scan has no words to find.
- **Check links** (*File → This Project → Check Links*): every `@` and link field whose record is in the Trash or gone for
  good. For each, open the page, put the record back, point the link somewhere else, or drop it and keep the words. Web
  addresses aren't visited. Frozen and earlier versions aren't checked.
- **Crystal**, a fourth look beside Solid, Metallic and Glass, in *Preferences* under *Appearance* and in *View → Look*: cut and
  bright where Glass is frosted, with the selected book and chapter drawn as a cut stone. The page you write on stays flat.

### Changed
- **Buttons stand out, in every theme and look.** Those on the top bar, under the lists, on the formatting bar, in Find and at
  the foot of windows now take a colour from across the wheel from the theme's own: a blue theme gets orange buttons, a red one
  teal. The main button keeps the theme's accent. Links at the foot of a window, such as *Export as audio*, are buttons now.
  High Contrast keeps its own. Both come from the themes the Recon Towers apps share (`recon-theme` v0.5.0).

### Fixed
- Pressing Escape in the box for choosing a record, when it's inside a window, closes only the box.

### Security
- Updated **fast-xml-parser** to 5.12.1, which fixes a way a made-up XML file could make it very slow
  ([GHSA-7cfw-w2rf-f3jc](https://github.com/advisories/GHSA-7cfw-w2rf-f3jc), medium).

## [3.15.0] - 2026-12-08

For **3.15**, the first of five smaller releases: dictionary, lore pages and story ideas.

**Update every computer.** Once 3.15 has opened a project, 3.14 and earlier won't open it, so they can't save over what they
don't know. A copy of the project is kept before the change.

### Added
- **Lore pages.** A ready-made kind of record where the writing comes first and the fields are folded away. Pages go inside
  pages and show as a tree. Each page keeps **earlier versions** to compare and restore.
- **Bring in a folder of pages** (Markdown or text, including an unzipped Notion export): the folders become the tree, and
  links between the pages become `@` links. Pictures aren't brought in, and the app says so. This has been tested with
  made-up pages only.
- **Story ideas.** *File → Jot an Idea* (Ctrl or Cmd, Shift, K) from anywhere in a project. Ideas have a status and tags,
  with new tags typed on the spot. **Make a book from this** adds the book and marks the idea used.
- **A dictionary for each project:** how a word is said, its other forms, what it means and its language. Read aloud and audio
  export use how it's said, and the spelling checker is told to skip its words. They're not added to your computer's
  spelling list.

### Changed
- **The pronunciation list is now part of the dictionary.** What was in it is moved there when a project opens. The window
  that listed it is still there.
- Right-clicking a misspelled word in a project now asks where it goes: **this project's dictionary** or **this computer's
  spelling list**.
- **Updates are shown the same way as in the other Recon Towers apps:** a card at the bottom of the window, with
  **Restart to update** and **Later**, in place of the bar across the top. After *Later*, a dot stays on Preferences.

## [3.14.0] - 2026-12-07

For **3.14**, Timeline and places.

**Update every computer.** Once 3.14 has opened a project, 3.13 and earlier won't open it, so they can't save over dates they
don't know. A copy of the project is kept before the change.

### Added
- **Your own calendar.** Normal dates, or eras and months of your own, with negative years and a year 0 where you want one.
  One calendar for each project.
- **Story dates** as a kind of field, to the year, month or day, with *about* for a rough one. They sort and filter in story
  order. A second new kind of field picks **series or books** from the project's own outline.
- **A Timeline**, beside Write and Records (*View → Timeline*, Ctrl+3). Your events as a line with a row for each series, or
  as a table, filtered by series, place or person. An event opens beside it. Events with no date wait in their own list.
- **Places inside places.** Places are shown as a tree: drag one onto another, or use **Move…**. A place's page shows where it
  is, what's inside it and what happens there.
- **Warnings when the story contradicts itself:** someone in an event after dying or before being born, events out of order,
  someone in two places on one day, and a place used before it was founded or after it was destroyed. Only certain ones are
  shown, and **This is meant** hides one until its dates change.
- **Bring in a Notion export** (*Markdown & CSV*, unzipped): places first, then the timeline. Rows keep their page's notes
  and links, and a report says what each column had and what landed. Dates that can't be read are kept as written and listed.
  This has been tested with made-up exports only.
- In the dialog for a kind of record, **Timeline and places** says whether its records are events, places, or people with a
  lifetime, and which field is which. A kind you already have can be used.

### Fixed
- A link field set to hold one record went back to allowing several the next time its kind was saved.

## [3.13.0] - 2026-12-07

For **3.13** (issues [36](https://github.com/neogentrics/rt-story-tracker/issues/36),
[75](https://github.com/neogentrics/rt-story-tracker/issues/75) and [78](https://github.com/neogentrics/rt-story-tracker/issues/78)).

### Added
- **Connect Claude.** Claude Desktop and Claude Code on this computer can work with your open project, only as far as you
  allow. It's off until you turn it on in *Preferences → AI and Claude*, and needs an installed copy.
  - **Add to Claude Desktop** or **Add to Claude Code** with one button, and **Remove** takes it out again. Nothing
    listens on the network. What Claude reads goes to Anthropic through Claude's own app.
  - **You choose for each project:** Off (how every project starts), Read only, Suggest, or Read and write. A project with
    a password is never reachable, and what's for the author alone on a record is never sent.
  - **Suggestions wait in a list**, marked up, for you to accept or reject. At Read and write, Claude changes the words
    itself and may add chapters and records, but never deletes or moves anything.
  - **Everything can be put back.** A changed chapter keeps an earlier version, and a list in the project shows what Claude
    changed. A change waits while you're typing there.
- **Reading mode.** The chapter or record you're on, in large type, with the rest of the app out of sight. Press F9, choose
  *View → Reading Mode*, or use the glasses button at the top. Nothing can be changed there, and Esc leaves.
  - **Read aloud is built in.** The reading bar is there from the start, and the paragraph being read is marked. It starts
    from what's in view, or where you last clicked.
  - **Records can be read aloud too**, not only chapters.
  - **Its own text size**, from 18 to 40, apart from the writing page's.
  - The window is maximised while you're in it, and put back when you leave.
  - Reading aloud counts as using the app, so a project with a password doesn't lock itself while it reads.

- **A tutorial** ([issue 78](https://github.com/neogentrics/rt-story-tracker/issues/78)). A hands-on tour in nine short steps,
  on a practice book made from the sample story, so your own writing isn't touched.
  - It's offered once on a new install and once after each update. **Not now** and **Don't ask again** are there, and
    *Help → Tutorial* starts it any time.
  - A step moves on once you've done it, and **Next** skips it. **Finish later** puts the tour away to be picked up.
  - At the end you choose whether to keep the practice book. It isn't included in backups.

- **Eleven more themes, 26 in all**, grouped in *Preferences* with a small picture of the chosen one: Cyber, Obsidian, Ocean,
  Azure, a new Evergreen, Crimson, Scarlet, Solar, Aero Sky and two colour-blind friendly ones. A theme added to the suite's shared
  list later appears with nothing more to change here.

### Changed
- **Every theme now has the colours the Recon Towers apps share.** Some look different:
  - **Paper, Mist and Aero have a pale top bar** with dark words, where it was a deep colour with white words.
  - **Sepia has dark brown side panels** and a darker top bar. Night's blue-purple is a little bluer, and High Contrast's yellow
    a little warmer.
  - Slate, Plum, Blue/Orange and the others look much as they did.
- **Evergreen is now called Evergreen Soft.** If you had it, you keep it. *Evergreen* is now a different, brighter green.
- **Aero takes any look now.** It was always see-through; if you had chosen it, the Glass look is switched on for you, and you can
  change it like with any theme.
- **Asking to lock stops read aloud at once**, even when the lock itself has to wait.

### Fixed
- **Links in windows, such as those in *About*, take the theme's link colour**, so they can be read on every page colour.
- **With Glass, the page's words no longer show through the *More* menu.** A narrow window has that menu. Its names could be
  hard to read over the writing.

## [3.12.2] - 2026-11-30

For **3.12.2** ([issue 73](https://github.com/neogentrics/rt-story-tracker/issues/73)).

### Changed
- **Locking a password project never waits forever for saving.** Before it locks, the app saves what's open. If that hasn't
  finished after 10 seconds, every open page tries once more, for up to 2 seconds, and the project locks. While it waits, the app
  says it's saving. After a lock like that, the lock screen says whether what was on the page was saved, or your latest changes
  may not be. A save that fails outright still keeps the project open and says why.

### Fixed
- **A chapter that couldn't be saved is tried again by itself, and says why.** The page said *Couldn't save. Trying again…*, but
  didn't try again until you typed more or did something that saves first, such as opening another chapter. It didn't give the
  reason, or showed a program error in its place. This was so from 3.0.
- **In Records, the heading *Kinds of record* no longer sits against the window's edge.** It now looks like the other columns'
  headings.
- **Check for Updates in Preferences shows what it's doing.** It says *Checking for updates…* at once, then shows the answer
  under the button, such as *You're up to date*. A check that gets no answer within 20 seconds says so.

## [3.12.1] - 2026-11-30

**On 3.10.0, 3.11.0 or 3.12.0? Update:** this fixes a fault where a password project could stay unlocked.

**Coming from 3.11 or earlier? Update every computer you use.** Once 3.12 or later has opened your projects, 3.11 and earlier
can't open them. **Don't use 3.11's Trash button** on a project it can't name.
[More in 3.12.0's notes](CHANGELOG.md#3120---2026-11-30).

### Fixed
- **A record under canon lock opens properly again.** Opening one showed “Canon lock: … is locked. Confirm to change it.”, the page
  stayed on *Saving…*, and *Edit anyway* couldn't be clicked
  ([issue 70](https://github.com/neogentrics/rt-story-tracker/issues/70)).
- **Opening a record no longer saves it again.**
- **Alignment in a record's notes is kept.** Notes brought in with centred or right-aligned lines lost that when the record was
  opened. Record pages still have no alignment buttons, but the editor's keys for it work.
- **If a record is locked from beside the writing while you type in it,** the page locks too and says *Not saved*. *Edit anyway*
  then saves what you typed.
- **The lock screen's background fills the window.**

## [3.12.0] - 2026-11-30

Read aloud and audio export, highlighting and letter colours, a safer way to pick up an unfinished *Find my files* run, a writing
page more like Word, and the shared Metallic and Glass looks.

**Update every computer you use to 3.12.** Version 3.11 can't open a project once 3.12 has. It shows one without its name, as
“Project: This project didn't open.” **Don't use 3.11's Trash button on it.** Nothing is wrong with the project: open it in 3.12.
There's more first under *Changed*.

### Changed
- **Version 3.11 and earlier can't open your projects once 3.12 has.** This protects your chapters. 3.11 shows a chapter with
  highlighting, letter colours, superscript or subscript as an empty page, and typing on it saves over the whole chapter.
  - Starting 3.12 updates every project that has no password, as soon as your library is listed, even one you don't open. A project
    with a password is updated when you unlock it. The app keeps a copy of each from before.
  - In 3.11, an updated project shows as **“Project: This project didn't open.”**, without its name. **Don't use the Trash button
    beside it.**
    Nothing is wrong with it: open it in 3.12. If you already have, it waits in the Trash for 30 days, and *Restore* brings it back.
  - A project with a password keeps its name in 3.11. After the password, it says the project was saved by a newer version of the app.
  - 3.11 can't open a project file or backup saved by 3.12, and says why. Trying leaves the projects it already has as they were.
- **Metallic and Glass now come from the shared themes** the Recon Towers apps use (`recon-theme` v0.2.0). The themes are the same
  ones, and so is the Look choice. Glass now covers the top bar, windows, menus and buttons too. In both Looks the top bar's colours
  are a little deeper. The find bar is in the page's colours.
- A formatting button that's on has a line round it in Metallic and Glass.
- **Ctrl+Alt+4, 5 and 6** (Command and Option on a Mac) now make Heading 4, 5 and 6. A command you had given one of these keys is
  back on its usual key.
- **In some small windows, and side by side, the formatting bar takes one more row,** now that it has more buttons.
- **Headings move down two levels when you export a book and import the file again,** and go no deeper than Heading 6: Heading 1
  comes back as Heading 3. This is so for Word, OpenDocument, rich text, Markdown, web page and e-book files.
- **After you change a file that *Find my files* brought in, checking the folder may also offer chapters in it that you didn't
  change:** ones with a heading deeper than Heading 3, raised or lowered words, a block quote in a Word or OpenDocument file,
  underline or italics in a heading, or a heading inside a quote or list. The app now reads more of these than before. They're only
  offered: nothing changes unless you choose it.
- **For developers:** the shared looks are copied into `src/renderer/shared/theme` and checked against `theme.lock`.
  [How it's wired in](docs/design/looks-selectors.md).

### Added
- **A writing page more like Word** ([issue 65](https://github.com/neogentrics/rt-story-tracker/issues/65)). The formatting bar has
  **Underline**, **Strikethrough**, **Subscript** and **Superscript** beside Bold and Italic. Ctrl+U underlines, as before.
- **A Styles menu** in place of the H1, H2 and H3 buttons: Normal text, Heading 1 to 6 and Block quote. It names the style where the
  cursor is. A line has one style at a time and keeps its alignment, and one Undo takes a change back.
- **Heading 4, 5 and 6** in the editor, exports, import and read aloud. Word files use Word's own heading and Quote styles. Markdown
  and web pages have no level below their sixth, so Heading 4, 5 and 6 are all at the sixth there. A web page, an e-book and a print
  PDF still make each look different.
- **The new letter styles go into exports and come back from imports:** Word, PDF (export only), e-book, web page, OpenDocument, rich
  text and XML (export only). Markdown writes underline, subscript and superscript as the tags `<u>`, `<sub>` and `<sup>`. Plain text
  keeps only the words.
- **Read aloud** ([issue 41](https://github.com/neogentrics/rt-story-tracker/issues/41)). A button on the formatting bar, *View, Read
  Aloud* and Ctrl+Shift+U read the chapter from the sentence the cursor is in, with a line under each sentence as it's read. The bar
  under the page has pause, back and on by a sentence or a paragraph, speed and voice. At the end of a chapter it carries on into the
  next, unless you switch that off. Side by side, each page's button reads that page. It stops when the project closes or locks.
- **Listening counts as using the app.** A project with a password doesn't lock itself for being left alone while it's being read
  aloud or made into audio. When that stops, the time starts counting again. *Lock Project*, locking the computer and sleep still lock
  it. Paused reading doesn't count, and nor does reading or an export that hasn't moved on for 15 minutes.
- **Two kinds of voice, both offline.** Your computer's own voices, only ones installed on it, never online ones. And nineteen natural
  voices, about 400 MB, downloaded only if you ask and agree to the voice model's terms. The model isn't part of the app. Nothing that's
  read is sent anywhere.
- ***Preferences, Reading Aloud:*** voice, speed, pace, quality, warmth, breathing, which speakers or headphones, and removing the
  download.
- **A pronunciation list** for each project, to say how a name or an invented word sounds, with *Listen* beside each one. It's kept
  inside the project, so it's encrypted and travels with the project file.
- **Export as audio:** a chapter or a book as an MP3, or, on Windows and Mac, as an audiobook (`.m4b`) with a chapter for each of the
  book's. It runs while you write. Every file says that a computer made its voice, and the app tells you to say so if you share it.
- **For developers:** read aloud's speech engine comes from the shared code module, `recon-core` v0.1.0, copied in and checked against
  `core.lock`. MP3 files are made with LAME (as lamejs), under the GNU LGPL: it's a separate file that can be replaced, and
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) says how.
- **Highlighting and letter colours** ([issue 54](https://github.com/neogentrics/rt-story-tracker/issues/54)). Two buttons on the
  formatting bar colour the background behind the selected words, or the letters themselves. Each has a few colours, any other through
  your system's colour picker, and a way back to none. Undo and redo work for them, and word counts and Find don't change.
- **Colours stay easy to read.** On screen each colour's shade shifts with the theme and the Look, only as far as the words need, and
  keeps its hue: a red stays a red. Highlighted words are dark on a light shade, in light themes and dark ones. The chapter keeps the
  colour you chose.
- **Colours go into exports,** in shades that read on paper or a white page: Word, PDF, e-book, web page, OpenDocument, rich text and
  XML. Plain text, Markdown and *Export everything* can't carry them, and the app says how many passages the files won't show.
  *Open in RT Markdown Reader* and *Publish* send Markdown, so they say the same.
- **For RT Markdown Reader:** when what's sent over App Link had colours, the message says what was left out, in a new `dropped` field.
  An app that doesn't know the field ignores it.

### Fixed
- **A page never saves over what it can't show.** If a chapter or a record's notes ever hold something this version doesn't know, as
  a later version's might, you see their words with a note saying so, and they can't be edited there. Before, such a page opened
  empty.
- **The two tabs at the top of the Help window could not be read** in light themes: pale words on a pale window.
- **Words that were hard to read:** *Export as audio* and *Export everything* in the Export window with Metallic, and the faded word
  counts on the top bar in Mist.
- **Import no longer drops a heading's words** when the heading is inside a block quote or a list. It comes in as a paragraph.
- **Imported headings keep their underline and italics** from rich text and OpenDocument files, and headings deeper than Heading 3 are
  no longer all made into Heading 3.
- **A block quote exported to Word** uses Word's Quote style, so importing the file brings it back as a quote. OpenDocument quotes come
  back too.
- **Picking up an unfinished *Find my files* run only reads a folder chosen on this computer** ([issue 50](https://github.com/neogentrics/rt-story-tracker/issues/50)).
  The folder's path is saved in the project, and a project can come from someone else, so the path isn't trusted by itself. Where the
  folder wasn't chosen here, or has moved, the app doesn't look at it. It asks you to choose the folder, and takes it if at least half of
  the files it was reading are there. An import also opens only files it finds by looking through that folder, so a file name saved in a
  project can't lead anywhere outside it.

## [3.11.0] - 2026-11-27

Files you bring in.

### Added
- **Find my files sorts what it keeps.** Every file it keeps now goes in a section: *Covers*, *Art*, *Audio*, *Video*, *Notes*,
  *Finished copies* (PDFs, e-books and what's in Print or E-book folders) or *Other files*, which is only for a type it doesn't know.
  The preview groups each book's files that way with a count, and any file can be moved to another section before you bring it in.
  Files brought in by an earlier version are sorted the same way, and nothing stored changes.
- **A Files view**, in place of Attachments (*File, This Project, Files*). It shows a book's files, or the whole project's, by section
  with a count for each, and has a search. A picture can be looked at, a sound played and a document read. Any file can be moved to
  another section or book, one at a time or many at once. A picture can become the book's cover, and the cover it replaces is kept.
  Writing can become a chapter or a record, and the file then waits in the Trash for 30 days. None of this writes an unencrypted copy of
  a file anywhere. Only *Save a copy* writes one out, where you choose.
- **The two lists can be resized.** Drag the line beside a list, or move to it with Tab and use the arrow keys. Enter or a double click
  goes back to the usual width. The widths are remembered on this computer, and in a smaller window the lists give way so the page keeps
  its room.
- **Series and parts fold away.** Each has an arrow, the left and right arrow keys do the same, and each list has *Collapse all* and
  *Expand all*. What's folded is remembered, and opening a project doesn't unfold it. A folded series or part shows when what's open is
  inside it, and a search in the chapter filter looks inside folded parts. A series now looks like a heading, with its books indented.
- **A right-click menu on every series, book, part and chapter,** which the Menu key and Shift+F10 open too. It offers what fits the
  row: open, rename, add, collapse, move up or down, move to another series or book, duplicate, export and *Move to Trash*, which has an
  Undo. The empty part of each list has a short menu for adding.
- **Duplicate** a chapter or a whole book. The copy comes straight after, with its writing, comments, goals, book details and cover.
  Files kept with a book and earlier versions aren't copied, and the app says when files were left.
- **On the writing page,** a right-click still offers cut, copy, paste, select all and spelling fixes, and now *Comment on the Selected
  Words* and *Find and Replace*. A right-click where there’s nothing to type in and nothing selected no longer shows a menu of
  greyed-out commands.
- **A Look choice, Solid, Metallic or Glass,** in place of the Glass tick box. It's in *Preferences*, under *Appearance*, directly
  below the theme, and under *View*, *Look*, as in RT Markdown Reader. If Glass was ticked you keep Glass, and otherwise you have Solid.
  Aero is always Glass and High Contrast always Solid, and your choice comes back with another theme.
- **Metallic,** a brushed-metal finish from RT Markdown Reader on the top bar, the lists, the formatting bar, the find bar, windows and
  menus, with any theme. The page you write on stays flat.
- **Check the folder for changes.** A project remembers the folder Find my files read. *File, This Project, Check Folder for Changes*,
  a button in *Files*, and a quiet check as the project opens list what has changed there, what's new and what's gone. Nothing changes
  until you choose it and press *Apply*, nothing is chosen for you to begin with, and the folder is only ever read.
  - A chapter changed only in the folder can be updated, kept as it is in the app, or kept as both. Where it changed in both places you
    can compare the two side by side, and whichever you choose, both sets of words are kept. Replaced and unused text goes into the
    chapter's earlier versions, which are never thinned out. Comments and record links stay with the earlier version, and restoring it
    brings them back.
  - An updated file's old copy goes to the Trash. New files are sorted into sections, and become chapters only if you say so. A missing
    file is only reported, and a moved one is recognised. Chapters in the Trash aren't brought back by themselves.
  - Only a folder chosen on this computer is read, because a project can come from someone else. On another computer, choose the
    folder once. A locked project reads nothing until it's unlocked.
  - For folders brought in before 3.11, a chapter saved at all since then counts as changed in the app, so you may be asked more
    often than you need to be, and a file that made several chapters can only be added beside yours.

### Fixed
- **Text that was hard to read now meets the contrast standard in every theme:** the hint text in empty boxes, the word count beside
  the chosen row, and, in Mist, Blue and Aero, the words on the tinted buttons in the top bar. The chosen button there, such as
  *Write*, is now shaded away from its text instead of toward it.
- **The app works in a small window and on a small screen.** In a narrow window the title in the top bar ran into the word counts and the
  buttons squeezed together. Now the title is shortened, then the counts, and the buttons used least move into a *More* menu that works
  from the keyboard. The lists narrow, and in a very small window books and chapters share one column. Long chapter and record titles
  wrap instead of being cut off, even in a full window. Preferences, Files and Records fit narrow windows. The window can now be made as
  small as 640 by 400, and never opens larger than the screen, including a small laptop with Windows scaled to 150 percent.
- **The word “null” no longer shows on screen.** It appeared on the forgot-password screen, on the screen for changing a password, and
  on a record's page, where a part of the screen that wasn't needed was written out as that word.
- **Find my files no longer drops a manuscript that has an exact copy in an old-versions folder.** Of identical files it kept whichever
  came first by name, so a copy in *Old Versions* could win for a book whose title sorts after it, and an older draft then became the
  book. Now it keeps the one most likely to be the writing: one that isn't old, then one that isn't in a notes or print folder, then one
  not named as a copy, then the one nearest the top. The others are listed as its copies. This applies to imports from now on, and a
  book already brought in the wrong way isn't changed.
- **Bringing records in fits a narrow window,** with each column of the file on its own lines, so nothing scrolls sideways.
- **Bringing records in is laid out in one column** at every size. It was spread over two by mistake, which in some windows left the
  box for a new kind's name too narrow to type in.
- **The Recon Towers apps window is easy to read.** It's as wide as Preferences, with larger text and buttons, and every app shows at
  once instead of in a small box that scrolled. On a small screen the whole window scrolls. The list in *Preferences*, under *Linked
  Apps*, has no scrolling box of its own either.

### Changed
- **App Link capability change:** when another Recon Towers app asks what this one is, the answer now also lists `kinds`, the kinds of
  document it does something special with. Here that's `research`, for web clips, and nothing else. Any other kind still arrives as a
  plain document. It never decides whether two apps link, and apps that don't know it carry on as before.
- **A project opened in 3.11 can't be opened in 3.10 or earlier,** which will say it was saved by a newer version. The app keeps a copy
  of the project from before the change, with its other backups of it.
- **The Light and Dark themes are now called Paper and Night,** as in the other Recon Towers apps. Nothing else about them changes.
- **Glass is left off** when your computer uses its own colours or asks for more contrast, and in printing, as Metallic is. It was
  already left off when your computer asks for less transparency.
- **Questions start on a likely answer.** Find my files no longer starts on *attachments*. Writing it can't place starts on *Notes*,
  and loose files named as chapters start on one book. A cover whose name uses underscores is now found.
- **Word counts say so.** The number beside a book, part or chapter now reads *226 words*, so it isn't taken for a number of files.

## [3.10.0] - 2026-11-27

Versions of a record, for authors who need to say what a record said as of each book. Web clips from Recon Browser. And an app that
looks and works like the rest of the Recon Towers family, with shortcuts you can change.

### Added
- **Keep versions**, a switch on a kind of record, off by default. A record can be **frozen for a book**: a copy of it as it is,
  tied to the book you choose, numbered Revision 1, 2 and so on, with what changed since the last one filled in for you.
- **A frozen version can never be changed or unfrozen.** Freezing asks once and names the book. A mistake in a frozen version is
  written down as a correction, and the fix goes in the next revision, which is the record as you're editing it.
- **A printable part and an author-only part.** In a kind that keeps versions each field is for print or for the author alone,
  and starts as author only. There are two sets of notes, one for print and one that never leaves.
- **Print records**: one record or a set as a PDF, each starting a page, headed like “Record 0100 · Revision 2”, as the latest
  frozen version or as a draft. Only the printable part is printed.
- **Canon lock** on a record: it can be read, and changes only after you've said yes.
- Export everything writes the printable part of each record, and each frozen version as its own file. The author-only part is
  never in it. It stays in your project and its backups.
- **Web clips from Recon Browser.** Recon Browser can send a highlighted passage, with its source, over App Link as a document of
  kind research. It waits in the inbox, and nothing is filed by itself. You choose where it goes, and it starts on a book called
  Research, made if it isn't there. It goes in as one chapter with its source at the top. A locked project holds it in memory
  until you unlock it. A picture in a clip is never fetched, and shows as a reference in words. Recon Browser now shows in the
  Apps panel when it's installed or running.
- **An apps icon on the toolbar,** with a dot: green when an app is linked, amber when apps are found and none is, grey when none is
  found, and a dashed ring when App Link is off. It opens the Apps panel, which now lists every Recon Towers app with one state in
  words (Linked, Found not linked, Installed not running, Not installed) and one button (Open, Link or Get it). Finding an app
  never links it, and nothing is checked on a timer: it looks when the window opens, when the panel opens and on Refresh.
- **The Apps panel says when an app has an update, and when two apps can't link.** *Update available* shows both numbers, with *Open to
  update* for an app that updates itself and *Download* for the rest, and it never stops a link. Whether two apps link depends on
  their App Link version and the kinds of document they accept, never on the app's version, so a normal release never breaks a link.
  If a security fix ever raises the minimum, the older app shows *Needs an update to link*. The latest versions come from one small
  file on the Recon Towers site, read when the panel opens or the app starts and kept for a day. The request carries nothing about
  you. If the file can't be reached it says *Couldn't check for updates* and carries on.
- **Your own keyboard shortcuts.** In *Help, Keyboard Shortcuts*, choose *Change* beside a command and press the keys you want. Commands
  that had no key, such as Trash or Attachments, can be given one. A key another command has is refused, and so is one that would get in
  the way of typing or that copying, pasting, undoing, bold, italic, underline, zoom or full screen use. Escape leaves a command as it
  was, *Reset* puts one back and *Reset all to the standard keys* puts back every one. Your keys are kept on this computer.

### Changed
- **Looks like the rest of the family.** A Help menu like RT Markdown Reader's: Help Center (F1), Keyboard Shortcuts, Check for Updates
  and About with the version in its name. About is now a window in the app with links to the website, this release's notes, where to
  report a problem and the source code, an engine line, the license and the open-source notices, and *Copy Version Details* for a bug
  report. The library has a bar across the top with an apps icon and a **Preferences** button, so the themes and fonts can be found
  before a project is open. That button takes the place of the one 3.7.2 added at the foot of the library. Find Next (F3) and Find
  Previous (Shift+F3) are in the Edit menu, and File ends with Exit on Windows and Linux. The Reader's Tutorial and Find a Command
  aren't here yet.
- **Matches the suite's look and feel.** The menus are laid out like RT Markdown Reader's. File is shorter: the commands for the project
  are in *File, This Project*, with *Export* and *Print* beside it. *Preferences* is at the end of the Edit menu (on a Mac, in the app
  menu), and the zoom commands are in *View, Zoom*. Every command keeps its key. About has a close button at the top right.
  Words follow RT Markdown Reader's: *Open…*, *Exit*, and an update that is *ready to install* with
  *Restart to update*; once one is ready, Help says *Restart to Update*. A new test opens the main screens and dialogs and checks that
  every control has a name and that the main flows work from the keyboard. There's no Tutorial item in Help yet.
- **A new Preferences window.** 3.7.2 set Preferences out in two columns. It's now a window sized to the app, like RT Markdown Reader's,
  with General, Appearance, Editing, Backups, Password lock, Linked Apps and Shortcuts listed on the left, *Help Center* bottom left and
  *Done* bottom right. The arrow keys move through the list. Shortcuts can be changed there as well as from Help. General is new: you can
  turn off reopening your last project, which was always on, and it has *Check for Updates…* and a link to the releases page.

## [3.9.0] - 2026-11-27

Records, where the story bible lives, and the apps finding each other. It includes the suite half that used to be 3.8,
described in [docs/design/the-suite.md](docs/design/the-suite.md).

### Added
- **Records.** A new **Records** side beside **Write**, at the top of every project. Make your own kinds of record, such as
  Character, Place or Weapon, with any fields you like: text, long text, number, choice, date, yes or no, or a link to other
  records. Or start from a template: a single novel, a series, or a shared universe.
- **Links both ways.** Link one record to another, follow a link, and see everything that links back to a record.
- **@ in a chapter.** Type `@` and a name to link a record. The name stays in the text as ordinary words. A record shows
  every chapter it's mentioned in, and a click goes to the chapter.
- **Look up while writing.** Ctrl or Cmd and click a linked name, or choose Look Up a Record from the View menu, to see a
  record beside the page without leaving it.
- **Tables, cards and saved views.** Filter by any field, sort, choose columns, and save the way you've set it up as a
  named view.
- **Numbering.** Number a kind of record with a prefix like `W-001`, with the next free number offered. Ranges keep each
  series in its own set of numbers. A number can't be used twice.
- **Bring in records** from spreadsheets (CSV) or Markdown files, or a folder of them. You see where each column or
  `Label: value` line would go before anything is written, new fields and kinds can be made from the files, and a failure
  leaves the project as it was.
- **Export everything** now includes every record, as a Markdown file each and a spreadsheet for each kind, in a form that
  reads back in.
- The sample project has two characters, linked from its first chapters.
- **Apps**, in Preferences, replaces Linked apps. It lists the other Recon Towers apps on this computer, whether each is
  installed, running or linked, and offers Open, Link and Remove. Finding an app never links it. An installed app can be
  started from here, but only the Recon Towers apps, and only the program itself.
- **Installed list.** The app now says it's installed, so others can find it while it's closed. The Windows installer does
  the same and removes it when you uninstall. The file holds no secrets.
- **What it's doing.** A linked app can ask for a short line, such as *Editing “Chapter 3” in “Salt Road”*, and for a book's
  word and chapter counts. Never any writing. A project with a password says nothing at all, the same as no project.
- **Publish Chapter with RT Markdown Reader**, in the File menu. It sends the chapter with a note that it's for publishing.
  Until RT Markdown Reader reads that note, it opens as usual and you choose Publish there.

### Changed
- Exports remove the link behind an `@` name, as they do comments, so a name is just words in the file.
- Every project gets a table for links the first time it's opened. Nothing is lost or changed, and a project from an
  earlier version opens as it did.

## [3.7.2] - 2026-11-27

### Changed
- **Preferences is wide enough to read.** On a normal window the sections sit in two columns instead of one narrow strip you scroll.
- **A Preferences button on the library screen**, so themes and fonts are easy to find without opening a project.

### Fixed
- **Find my files skipped every OneDrive file on Windows.** OneDrive files are Windows reparse points even when they are
  downloaded and kept on the device, and Windows reports every reparse point as a link. Find my files skips links, so it found
  almost nothing in a OneDrive folder. It now asks the file itself, and still skips real links. Reported by Tavie, who tested it
  on Windows 11.
- **A full copy in a Print folder is no longer a second manuscript.** A file like *Book FULL.docx* in a book's `Print` folder
  made Find my files ask how the book is organized. It is now treated as a finished copy and kept as an attachment, and it is
  only the manuscript if nothing else is.

## [3.7.1] - 2026-11-06

### Changed
- The project on GitHub is now `neogentrics/rt-story-tracker`, and the app's id for linking with other Recon Towers apps
  is `rt-story-tracker`, to match the app's name. If you linked the app with RT Markdown Reader in 3.7.0, link them again
  in Preferences. Nothing else changes, and your projects and settings stay as they are.

## [3.7.0] - 2026-11-05

RT Story Tracker and RT Markdown Reader work together on this computer.

### Added
- **Linked apps**, in Preferences. The apps find each other and you approve once. It's off until you turn it on, and a
  linked app can send you documents, not read anything here.
- **Documents sent here.** A document from RT Markdown Reader lands in a small window: which book, and as what. Nothing is
  filed by itself, and until you add it the document is only in memory. If no project is open it waits, and a locked
  project offers it after its password.
- **Open in RT Markdown Reader**, in the File menu, for a chapter or a book. It opens there as a copy. With a link it goes
  straight across. With no link it starts RT Markdown Reader, the same way as Open With.
- **Pictures come too.** Pictures sent with a document stay with the book as attachments.
- **Open With.** A Markdown or text file opened with RT Story Tracker waits to be added, the same as one that was sent.

### Security
- A password-locked project is never sent to another app, by either road. A plain copy made for RT Markdown Reader is
  removed as soon as a project is locked.

## [3.6.0] - 2026-11-05

Lock a project, so that without getting into the app it's a garbled mess.

### Added
- **A password** on any project, from Password and Lock in the File menu or the lock button. Everything is encrypted under
  it: the writing, the history, the search, the attachments and the title.
- **A recovery key**, shown once, to copy, save or print. It works on any computer. You can make a new one at any time.
- **Trust this computer**, optional. If you forget your password you can get back in through your login here. It never
  travels with the project.
- **An authenticator**, on a trusted computer: any authenticator app, a code before this computer's way in opens, and a
  wait after too many wrong codes.
- **Locking** by hand (Ctrl+L), on closing, after a set time away, and when the computer locks or sleeps. The time away is
  in Preferences.
- **A lock screen** with *Forgot your password?*, which lists the ways this project has, and leads to setting a new password.
- **Locked project files.** A `.rtstory` file of a locked project opens with its password or recovery key, on any computer.
- **A name for a locked project**, of your choosing, so the library can tell them apart without showing the title.

### Changed
- Exporting from a locked project, and saving a copy of an attachment, asks for the password first, because what comes out
  isn't protected.
- A locked project backs up while it's open and as it closes, to a folder that doesn't carry its title. After locking, the
  app makes a new backup and offers to delete older ones, which it can't protect.

### Security
- Putting a lock on, or taking it off, moves the whole project to a new key, so a copy made earlier can't open it. A big
  project takes a minute or two, and needs room for a second copy while it works.

## [3.5.0] - 2026-11-05

Tell it where your files are, and it works out the rest or asks.

### Added
- **Find my files**, on the library screen and in the File menu. Point it at a folder and it sorts everything into series,
  books, parts, chapters, earlier versions and attachments, using folder names, file names, version marks and exact copies.
  Your originals are only ever read.
- **The plan**: a tree of what it found, before anything comes in. Rename anything, drag chapters and books, or leave
  out a file or a whole book.
- **Ask me**: anything it can't tell becomes a question, such as how a folder with no pattern is organized, or which of
  two files is newer. Anything you leave uses the choice shown.
- **Earlier versions go into history**: `v1`, `v2`, `Final`, `Copy`, `(before 2026-11-02)` and old folders. The newest
  file is the chapter and the rest are in its history, with their real dates. An older whole manuscript joins chapter by
  chapter, and if part of it matches nothing, the file itself is kept too.
- **Attachments**: pictures, audio, PDFs and anything else, kept with a book or the project, encrypted, and stored apart
  from the writing so a big file never slows it down. The same contents are only stored once.
- **Pictures in imported files**: pictures in Word, EPUB and OpenDocument files now stay with the book as attachments.
- **Covers** are found in a folder and set on the book, and books in a series get their series name and number.
- **The report** accounts for every file: what it became, what was left out and why. You can save it as a text file.
- **Stop and resume**: a folder import can stop at any point, by choice or by a power cut, and pick up where it was
  without repeating anything.

### Changed
- A `.rtstory` file now carries attachments. A project with none is written as before, so older versions can still open it.
- Automatic backups keep attachments in a folder beside the backups, copied once, so big files aren't written again every
  time. Restoring a backup finds them there.
- Export everything now includes attachments.

### Known limits
- Pictures sit beside the writing as attachments. They don't appear on the page yet.
- Zip files stay as attachments and aren't unpacked.
- Two exact copies are treated as one file wherever they are, even in different books, and the report lists each copy.

## [3.4.0] - 2026-11-04

Your work can come in now, from wherever it's been living.

### Added
- **Import** (Ctrl+Shift+I) brings in Word, Markdown, plain text, RTF, HTML, EPUB, OpenDocument, text from PDFs, Scrivener
  projects and, as best it can, Pages files. Your original file is never changed.
- **See it first**: the Import window lists the chapters a file will become, with their word counts, before anything is
  saved. Split at chapter titles, at headings, or keep it as one chapter. It can go into a new book or an existing one.
- **Word counts compared**: for Word files the app counts the words in the file and in the chapters, and tells you if they
  don't match.
- **AI clean-up** finds chat text at the top and bottom of a file, text wrapped in a code block, bold used as a heading,
  headings that start too deep, leftover symbol lines, straight quotes and doubled spaces. Each one is shown, and you can
  untick anything you want kept.
- **Word files** bring their headings, bold, italics, underlining, centring and comments, and templates with their own
  chapter styles are understood. A title styled as one names the book.
- **E-books** bring their chapters, cover and details. Markdown front matter fills in a book's details. A file only fills
  gaps in an existing book's details and never replaces them.

### Changed
- EPUB exports hide the landmarks list, so tools that convert an e-book to text no longer show it as a stray contents list.

### Known limits
- Pictures don't come in yet. The app tells you how many were left out, and they arrive with attachments in 3.5.
- A PDF doesn't record headings or paragraphs, so that text is an estimate. Check it against the original.
- Apple doesn't publish the Pages format. If a Pages file can't be read, the app explains how to export it to Word.
- A comment from Word lands on the words before its marker, which may be more or less than the words it first covered.

## [3.3.0] - 2026-11-04

Your work can leave the app now, in any format you need.

### Added
- **Export** (Ctrl+E) a chapter, a book, a series or the whole project as Word, PDF, EPUB, Markdown, HTML, OpenDocument,
  RTF, plain text or XML. Comments and anything in the Trash never go with it.
- **Store-ready EPUB**: a cover, contents, metadata, series details and accessibility notes, passing the official EPUB
  validator. The app tells you what a store is likely to ask for before you export.
- **Book details**: author, publisher, ISBNs, description, keywords, series, copyright page, dedication, acknowledgements,
  about the author and more, plus a cover picture.
- **Book layouts** for print PDFs and Word: six trim sizes, mirrored margins with the binding margin set from the page
  count, a contents page with real page numbers, running headers, page numbers and drop caps. Chapters can start on a
  right-hand page.
- **For print**: the last page is blank and the page count is even, unless you turn that off. For a re-upload, you can
  keep a fixed page count so the cover's spine still fits. Print files have no links, because KDP's previewer warns
  about them.
- **Preview and print** (Ctrl+P).
- **Export everything**: a whole project as a folder of Markdown, covers and CSV.

## [3.2.0] - 2026-11-04

Never lose a word, and a friendlier look.

### Added
- **Trash**: anything can be deleted now, even a chapter full of writing. It waits 30 days, and an Undo appears straight
  away. Whole projects can go to the Trash from the library too.
- **Earlier versions**: every chapter keeps copies as you write, at most every ten minutes. Compare any two, word by word,
  and restore one with a click. What was on the page is kept first, so a restore can be undone.
- **The `.rtstory` file**: a whole project in one encrypted file, to move or back up. Double-click one to open it. If you
  already have that project, the one it replaces goes to the Trash.
- **Automatic backups**: every hour, day or week, to a folder you choose, keeping the newest ones. Safe in OneDrive or
  Dropbox, because a backup is a closed file. Nothing runs until you pick a folder.
- **Filter** the chapter list by name, and show or hide the lists with one click.

### Changed
- **A friendlier look**: line icons, a clear main button, the book and chapter in the title bar, softer rounded lists and
  cards, and the Inter font for the app. Goals, Focus and Find moved to the top of the window, with Undo and Redo above
  the page.

### Fixed
- In split view, the left page lost its alignment buttons.

## [3.1.0] - 2026-11-04

Make it a place to spend a whole day.

### Added
- **Spell check with your own words**: right-click a word for suggestions or *Add to Dictionary*, so invented names stop
  being marked wrong. *Preferences* lists your words and turns checking off.
- **Find and replace** (Ctrl+F, Ctrl+H) in a chapter, a book or the whole project, with match case and whole words. A
  replace across chapters keeps a copy of the project first and has an Undo.
- **Fifteen themes**: RT Markdown Reader's, the old app's and a new one, Slate. High Contrast stays flat, and the rest
  have panels that run from one colour to another.
- **Glass**: frosted panels over colour, with any theme but High Contrast.
- **Seventeen fonts for the page**, with text size and page width, and a choice of font for the app itself. Five of the fonts
  come with the app, so a book looks the same on every computer.
- **Focus mode** (Ctrl+Shift+F): just the page. Esc brings everything back.
- **Goals**: words a day for a project and words for a chapter, with the day's count at the top of the window.
- **Comments**: notes on a selection, kept out of the book and its word count.
- **Split view**: two chapters side by side, each saving its own text.
- **Preferences** (Ctrl+,).

## [3.0.0] - 2026-11-04

A new app, built from scratch for Windows, Mac and Linux. Nothing to set up and no server to run.

### Added
- **Write a book**: a page to write on, with bold, italic, headings, lists and alignment. Markdown shortcuts work too.
- **Projects, series, books, parts and chapters** in three columns. Drag to reorder, or use Alt and the arrow keys.
- **Live word counts** for each chapter, book and project.
- **Saves itself** a couple of seconds after you pause, and every five seconds while you type. Closing the app or switching
  chapters saves first.
- **Encrypted storage** on your own computer, with no database to install. A project with no password is private from a
  casual look. The password lock comes in 3.6.
- **A simple first run**: start a project, or try a sample.
- **Installers** for Windows, Mac and Linux. Windows and the Linux AppImage update themselves. Mac and the `.deb` tell you
  when a new version is out.

### Changed
- **Rebuilt in Electron**, replacing the Windows-only C# and WPF app. The old code is kept in `legacy-wpf`.
- **Renamed** from StoryTracker to RT Story Tracker.

### Removed
- **The PostgreSQL server**: the app no longer needs one.
- **For now:** themes, spell check settings, import and export from the old app. They come back in 3.1 to 3.4. See the
  [roadmap](ROADMAP.md).

## [2.3.0] - 2025-07-23

The last version of the old Windows app. Chapters in a rich text editor, on a PostgreSQL server you set up yourself. The
notes for it and older versions are on the [releases page](https://github.com/neogentrics/rt-story-tracker/releases).
