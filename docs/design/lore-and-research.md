---
title: "Design: lore and research"
subtitle: Lore pages, story ideas, dictionaries, research, citations, one search, smart search and checking links
author: Recon Towers Dev Department
date: 2026-12-07
tags: [design, lore, research, search, dictionary]
---

# Lore and research

For 3.15. **Three of its five releases were released as 3.15:** 3.15.0 (dictionary, lore pages, story ideas) and 3.15.1 (one
search, Check links), both on 8 December 2026, and 3.15.2 (research and web clips), on 9 December 2026. **The last two, citations
and smart search, were built as 3.15.3 and 3.15.4 and are released together, with Link all, as 3.16.0** (dated 9 December 2026,
released 10 December 2026). Their sections below keep the numbers they were built under.
The [choices](#the-owners-choices) at the end are made. As with
records, nothing about any one author's story is in the app or in this page: the examples are made up.

## The short version

- **Lore pages, ideas, dictionary words and research sources are records.** They get the Trash, backups, the lock, links
  both ways, `@`, saved views, import, export and Connect Claude the way [records](records.md) do now. Each has a ready-made
  kind and a screen that suits it.
- What's new underneath is **one search**, a **link checker**, **citations** and **smart search**.
- It's **too big for one release**. Eight features, six of them a few days each or more. The [split](#a-split-into-smaller-releases)
  is five releases, each worth having on its own.

## A split into smaller releases

| Order | Holds | Rough size | Older versions can still open the project? |
|:-:|---|---|:-:|
| **1** | Dictionary, lore pages, story ideas | Two M and an S | No |
| **2** | One search, Check links | An M and an S | Yes |
| **3** | Research and web clips | M | No |
| **4** | Citations | M, probably L | No |
| **5** | Smart search | M | Yes |

S is about a day and M a few days, as on the [roadmap](../../ROADMAP.md). These aren't dates.

- **What can ship first:** release 1. It's what can't be done in the app at all today, and it's built almost entirely on
  records. Chapters and records can already be searched, separately, and clips already arrive.
- **The quickest to ship** is release 2. It adds nothing to a project, so nobody has to update every computer for it.
- Releases 4 and 5 wait for [choice 8](#the-owners-choices). Putting them last means nothing else waits with them.
- "No" in the last column means a database step, as in 3.12 and 3.14: a copy of the project is kept first, and every
  computer that opens it has to be updated.

## Lore pages

A ready-made kind, **Lore**, where the page is the thing: the title, then the writing, with any fields folded away above it.

| Needed | Where it comes from |
|---|---|
| Links both ways, and `@` from chapters and other pages | Records have it |
| Pages inside pages, shown as a tree | The tree [places](timeline-and-places.md#places) use |
| Read aloud and Reading mode | Records have it since 3.13 |
| **Earlier versions of a page** | **New.** Chapters keep them and records don't. A page of prose needs them |
| **Bringing a folder of pages in** | **New.** For pages that aren't a table: the folders become the tree, and links between pages become `@` links. It builds on the Notion reader from 3.14 |

Two limits to know. A record's page has less formatting than a chapter (two sizes of heading, no highlighting), and this
design doesn't change that. And `@` points at records, so a lore page can't link to a chapter. A chapter that mentions the
page still shows up on it.

Lore pages don't count toward any book's words.

## Story ideas

A ready-made kind, **Idea**: a name, notes, **tags** (several, and a new one can be typed on the spot) and a **status**.

- **Jot an idea** works from anywhere in the open project: a command and a shortcut, a small box, a title and a few lines.
  It closes and you're back where you were.
- **Make a book from this** adds a book to the outline with the idea's name. The idea stays, marked used, and links to the
  book through the *series or books* field that came in 3.14.

## Dictionaries

A ready-made kind, **Word**.

| Field | For |
|---|---|
| The word (the record's name) | Matched whole, in any capitals |
| Other forms | Plurals and other spellings |
| Say it like | A respelling, such as `shiv-awn`. **This is what read aloud uses** |
| Written pronunciation | Anything you like, such as IPA. Shown, not spoken |
| Meaning, Language, See also | The glossary |

### Read aloud

Today each project has a [pronunciation list](../../src/renderer/pronunciation-dialog.js) of *as written* and *how to say
it*. Its rows become dictionary words, and read aloud and audio export take their respellings from the dictionary. The list's
window stays, as a quick way to add and hear them. This is what the roadmap means by teaching a name once, and it covers most
of 3.22's *Names said right*.

### Spell check

Today *Add to Dictionary* goes to one spelling list shared by every project, which
[sits outside the lock](passwords-and-recovery.md). So **dictionary words are never copied there.** Instead the page tells
the spell checker to skip them.

**Built in 3.15.0.** This was tried on Linux with the app's own Electron: a made-up word was underlined as written, and not underlined when
wrapped that way, with nothing added to any list. **Windows and Mac use other spell checkers, so that's the first thing to
check before building.** One-line boxes, such as a record's name, would still be marked.

### The Reader's voices

Sending pronunciations to a linked RT Markdown Reader needs something new in App Link, and the Reader to take it. It's a
bonus that nothing here waits for, so it isn't in the first release. A locked project would send nothing.

## Research

A ready-made kind, **Research**: web address, source title, author, date, date read, category, tags, notes, and **For**:
the records, series or books it's about. Attaching to a single chapter isn't in this design.

- **Pictures and PDFs** hang under the source as attachments, encrypted like all attachments. The files view has to learn
  that a file can belong to a record.
- **A PDF's words are searchable,** kept inside the project. A PDF that's only a scan has none.

### Web clips

Today a clip from Recon Browser becomes a chapter in a book called Research, with its source as lines of words at the top
([decision 29](../decisions.md)). In release 3 it becomes a Research record with the source in its fields. The rules stay:
nothing is filed without your choice, a locked project holds the clip in memory only, and **a picture is never fetched**.
Source words no longer count toward a book's total. What happens to clips already filed is [choice 5](#the-owners-choices).

### As built in 3.15.2

- **Fields:** Web address, Source title, Author, Date, Date read, Category (Recon Browser's six), Tags, For (records) and For
  series or books. All can be renamed or changed. What a clip has no field for is kept at the top of its notes.
- **The page:** *Copy web address*, the fields, the pictures and files, then the notes. The list shows author, category, date
  read and tags.
- **Only research records keep files.** Under canon lock a source's page adds and removes none, and *Files* doesn't offer it
  as a place to move one to. *Files* can still move or trash what it already has.
- **PDF words are kept inside the project,** in a table of their own in the encrypted database, filled the first time search
  reads each PDF. Reading them again was slow: on a 2017 desktop processor (Ryzen 7 1700), on Linux, 100 made-up PDFs of 20
  pages took 6.0 seconds, 50 of 10 pages 1.5 seconds and one of 300 pages 5.7 seconds. They go when the file does.
- **Database step 12,** so 3.15.1 and earlier won't open the project. A copy is kept first.
- **Filed clips:** *Filed web clips…* in Records offers every chapter that starts with a clip's source lines, and every chapter
  in the Research book, since a clip with no source has no lines. Nothing is ticked to begin with.

Calls made while building it, which are the owner's to overrule:

- **The app doesn't open a web address,** even on a click. It copies it.
- **A moved chapter's comments, highlighting and letter colours stay with it in the Trash,** because a record's notes have
  none. The window says which chapters that's true of. After 30 days they're gone.
- **Pictures filed with older clips stay with their book,** since nothing says which clip each came with. *Files* can move them.
- **Date and Date read took whole dates only.** A year by itself waited for citations, and 3.16.0 has it.

## Citations

- A research record can carry what a citation needs: kind of source, authors, year, where it appeared, pages, publisher, DOI.
- **Bring in** a BibTeX or CSL JSON file, or read Zotero running on this computer. Nothing goes over the internet.
- **Cite** a source in a chapter. It's a hidden mark like `@`, shown as the citation, and exports add the list of sources at
  the end of the book.
- **Styles:** APA, MLA, Chicago, IEEE and Harvard, as RT Markdown Reader has. **No footnotes,** because the page has none.

The Reader already reads these sources and formats these styles. How this app gets that code is
[choice 8](#the-owners-choices). The size is the risk: every export format has to carry a citation, which is why it could be
an L.

### As built in 3.15.3 (released in 3.16.0)

- **Where the code lives.** Reading BibTeX, CSL JSON and Zotero, and the five styles, moved from RT Markdown Reader into the
  shared module as a piece called `citations` (recon-core v0.3.1, two files, with the Reader's Markdown syntax left behind).
  This app has its own copy in `src/main/core/citations/`, put there by `scripts/core-sync.mjs` and checked against `core.lock`,
  so it works with only this app installed. What's this app's own is in `src/main/citations.js`: which field is which part
  of a source, the mark in a chapter, and the project.
- **A source** is a Research record. The kind of source is a choice field, and its words are read (a choice with *thesis* in
  it is a thesis, one with *master* in it a master's thesis), so renaming a choice doesn't break it. A source with no kind
  chosen is worked out from what it has: where it appeared makes it an article, a publisher a book, only an address a web page.
  Authors are typed as *Marsh, Ines; Okoye, Tobias* (or *Ines Marsh and Tobias Okoye*; a group's name goes in braces).
- **A Research kind from before** gets the new fields once, the first time citations are used, and the kind is marked so a field
  you remove isn't put back. It's done as a logged change when you first use it, not by the database step, which can't write the
  change log.
- **A citation** is a mark named `citation` (source, page, and whether it's written into the sentence) over the words it reads
  as. The words are what the project's style makes of the source, so they show everywhere, and search finds them. Words that
  already read right are never rewritten.
- **Update the citations in my chapters** (and changing the style) writes every citation out again, per book, since a numbered
  style numbers in the order a book first cites. A chapter that changes first keeps its earlier version, *Before citations were
  updated*. A citation whose source is gone keeps its words, and *Check links* finds it.
- **Exports** work the citation out from the mark when the book is put together, so all nine formats and *Export everything*
  get the same words and a list of the sources that book cited, headed *References*, *Works Cited* or *Bibliography* as the
  style has it. A book that cites nothing has no list. A single chapter exported alone has its citations and the list of what it cited.
- **Zotero** is only asked on this computer (127.0.0.1 or localhost). A test can point it at a stand-in with `RT_ZOTERO_URL`, and
  even then only at an address on this computer.
- **A year by itself** goes in any Date field, as 2019, 2019-03 or 2019-03-05. It's typed, not picked.
- **Database step 13** changes nothing in the tables. It raises the version so 3.15.2 and earlier won't open the project and
  could not drop the new fields the next time they save the kind. A copy is kept first, as in step 12.

Calls made while building it, which are the owner's to overrule:

- **The list of sources is one for each book,** not one for the whole project, since a numbered style numbers by book.
- **No footnotes.** A citation with no year says *n.d.*, and one with no author uses the title, as the styles do.
- **The style is the project's,** kept on the Research kind. The export window has no style box of its own.
- **Zotero's own notes and attachments are left out.** Only its sources come in.

**Not tried.** Zotero itself: it has only been asked by a stand-in server playing it, so the real Zotero's answers, and its
setting that lets other programs ask, are untested. Windows and Mac haven't run the new tests. No real book or paper was used.

#### How RT Markdown Reader switches over

For the hub to hand to the Reader session; this repo doesn't change the Reader. The same steps are in recon-core's
`citations/README.md`.

1. Add `citations` to `pieces` in the Reader's `scripts/core-sync.mjs`, run it at recon-core v0.3.1 (or later), and make
   `test/core.test.mjs` expect the new piece. The files land in `src/main/core/citations/`.
2. Delete `src/main/bibliography.js`. In `main.js` use `require('./core/citations/bibliography')`. The names are the same, plus
   `parseAuthors`, `writeAuthors` and `MAX_ENTRIES`.
3. `src/renderer/citations.js` keeps what is the Reader's own (the `[@key]` syntax, `parseItems`, `citationsPlugin`, the HTML that
   links a citation to its line) and imports `STYLES`, `styleKey`, `assign`, `sortKey`, `listOrder`, `refId`, `referenceHtml`,
   `pickerLine` and `searchSources` from the module. `styles.js` is CommonJS, which esbuild bundles as it does `voice-text.js`.
4. The bibliography and style tests are in recon-core's `test/citations/`. The Reader keeps its page tests.
5. Run the Reader's `citations.test.mjs` and `citations.e2e.cjs`: the output for the same sources should match byte for byte.

## One search

One box for the whole project: chapters, records (names, fields and notes), lore, ideas, words, research and the text of
attached PDFs. Results are grouped by what they are, and choosing one opens it at the match.

- Today *Find* covers chapters, and Records has its own search. Both stay. *Replace* stays chapters only.
- It uses the same matching rules as Find.
- Author-only notes are searched, since it's your own screen. The Trash isn't.
- It starts by reading through the project, as Find does. An index is added only if a large project proves slow.
- Ctrl+Shift+F is already Focus mode, so it's Ctrl or Cmd, Shift, A.
- As built in 3.15.1, a PDF's words were held in memory while the project was open. Since 3.15.2 they're [kept inside the
  project](#as-built-in-3152).

## Check links

A list of everything that points at nothing: an `@` or a link field whose record is in the Trash or gone for good. For each:
open the place, put the record back, point it somewhere else, or drop the link and keep the words.

It has to read every page, not just the table of links, because removing a record for good takes its rows out of that
table. **Web addresses aren't visited,** so nothing leaves the computer.

## Smart search

Search by meaning, so that *who looks after the light on the headland* finds a page about a lighthouse keeper. It sits
beside One search, with its results marked as such.

### The model

**multilingual-e5-small,** the one RT Markdown Reader already uses.

| | |
|---|---|
| Licence | MIT |
| Download | 135 MB (a 118 MB model and a 17 MB word list), once, only after you agree, checked against its fingerprint |
| In the installer | No |
| Runs on | The engine the natural voices already use, so no new program code to ship. In a process of its own |
| Memory | About 700 MB while it works (measured as below). The process ends when idle |
| Languages | About 90 |

### Speed

Measured on 7 December 2026 on a 2017 desktop processor (Ryzen 7 1700), on Linux, in Node with the app's copy of the engine.

| | 4 threads | 1 thread |
|---|--:|--:|
| Reading one passage (about 900 characters) | 0.14 s | 0.41 s |
| A 100,000-word book, first time (estimated) | 1½ minutes | 4 minutes |
| 500,000 words, first time (estimated) | 7 minutes | 22 minutes |
| Understanding your question | 0.01 s | 0.02 s |

After the first time only changed text is read again. It works in the background, and word search is usable throughout. The
index is about 1 MB for 500,000 words.

### Others looked at

| Model | Licence | Download | One passage, 4 threads | Right answer first / in the top 3, of 21 |
|---|---|--:|--:|:-:|
| **multilingual-e5-small** | MIT | 135 MB | 0.14 s | 16 / 19 |
| all-MiniLM-L6-v2, English | Apache 2.0 | 24 MB | 0.06 s | 15 / 18 |
| bge-small-en-v1.5, English | MIT | 35 MB | 0.11 s | 14 / 16 |
| EmbeddingGemma 300M | Google's Gemma terms | about 220 to 330 MB | not tried | not tried |

The test was 26 made-up passages and 21 questions, **too small to rank the first three on quality.** The clearer difference:
for the two passages in French and Spanish, asked about in English, the 24 MB model put them 13th and 12th, and the
multilingual one put them 1st and 4th.

**Not tried:** Windows, Mac, a laptop, the real app, real writing, or invented words.

### Privacy

The index holds numbers worked out from your words, so it's treated as your words: **it lives inside the project's
database,** encrypted with it, and is never sent anywhere. The Reader keeps its index in files beside the model, and that part
isn't to be copied. A locked project has no search, and locking ends the process.

### As built in 3.15.4 (released in 3.16.0)

- **Model:** multilingual-e5-small in Xenova's ONNX form, revision `761b726`: `onnx/model_quantized.onnx` (118,308,185 bytes) and
  `tokenizer.json` (17,082,730 bytes), each checked against a SHA-256 built into the app. About 140 MB, once, only after a
  system message that offers *Download*, *Read the Licence* and *Cancel*, with Cancel as the default.
- **Where the code lives:** the model's download, tokenizer, quantised index and worker are the recon-core piece `smart-search`
  (the Reader's code, moved), and this app has its own copy at `src/main/core/smart-search`, as with read aloud. The app adds
  `src/main/smart.js`, which owns the index in the project and decides what is read. **The Reader itself isn't changed.** To
  switch it over later: take recon-core v0.4.1 or later, delete its copies of the same files, and keep its own index files, which
  can stay as they are.
- **Process:** a utility process on the same engine as read aloud (`dist/smart-worker.cjs`, WebAssembly in `dist/voice/`). It only
  turns text into numbers. It's started when something needs it, ends after five idle minutes, and is ended at once when the
  project is closed or locked. Opening a project starts nothing.
- **In the project:** two tables, `smart_state` and `smart_index`, made when smart search is first turned on in a project. **No
  database step was added,** since older versions ignore tables they don't know, and a project that has them still opens in
  3.15.2 and earlier. For each page the index holds its numbers, a short fingerprint of its text, and which line each passage
  starts on. **No passage of text is stored:** a result's snippet is cut from the page as it is now.
- **Reading:** passages of about 900 characters, up to 400 for a page, in batches of eight, in the background. A search starts a
  reread of anything that has changed. Results are those close enough to the best one, with the folder's average direction taken
  away (see `smart-core.js`) so that short vague passages don't look near everything.
- **Choosing a result** opens the page without marking a match, because the match is a meaning, not a word.
- **Measured** on 7 December 2026 and again on 9 December 2026 with the real model, on a 2017 desktop processor (Ryzen 7 1700,
  8 threads), on Linux, with a made-up project of 107,693 words in 50 chapters (`scripts/measure-smart.cjs`):

| | Measured |
|---|--:|
| Reading the whole project, first time (999 passages) | 90.7 s |
| Words read each second | about 1,190 |
| One question, median of 5 | 41 ms |
| One question, slowest of 5 | 91 ms |
| The app's main process afterwards | 194 MB |

- **What couldn't be tested:** Windows and Mac; a laptop or any computer slower than this one; the process's own memory
  (the design's 700 MB estimate is unchecked); real writing; invented words; a very large project (500,000 words); the
  installed app, where the self-test reports the process starting and giving numbers back, but only with the app's test-mode
  stand-in. **The checks that run on every change use that stand-in,** which treats a few words (car, automobile, sedan,
  vehicle; cat, feline, kitten) as one meaning. **They prove the plumbing, not the quality of the answers.** The model itself was
  run only by hand, on Linux, on a made-up project, and found its planted chapter first for the one question tried.

## Connect Claude

Because these are records, Claude sees them under the access you've chosen, and author-only notes never. Attachments stay out
of reach, as now. Nothing about the access levels changes.

## Older versions

A kind of record that says it's lore, an idea, a word or research is something 3.14 doesn't know, and it could drop that the
next time it saves the kind. So releases 1, 3 and 4 each add a database step (3.15.2 added step 12, and 3.16.0 step 13 for
the citation fields). Search and smart search only add things that
older versions ignore.

## How it'll be checked

Made-up files only. Rules are tested on their own, and the real app is driven on all three systems. In particular: dictionary
words never reach the computer's spelling list; a locked project leaves no word, clip or index outside it; a clip still
fetches nothing; and a search finds a planted fact in each kind of thing. **The owner's own pages and research are the
owner's to try,** on their own computer. The roadmap's test for 3.15, finding a fact by search alone, can be done once
releases 1 to 3 are out.

## Calls made here that you can overrule

- Lore, ideas, words and research are kinds of record, not new sorts of thing.
- One dictionary per project, like the timeline.
- Dictionary words are never copied to the computer's spelling list.
- Web addresses are never visited to check them.
- The smart search index is kept inside the project.

## The owner's choices

**All eight were chosen as marked, on 7 December 2026** ([decision 35](../decisions.md)). Smart search and citations move into
the shared module when releases 4 and 5 come, and not before.

1. **What comes out first?**
   - a. Dictionary, lore pages and story ideas **(my pick)**
   - b. One search and Check links: quickest, and no computer has to be updated for it
   - c. Research and web clips
   - d. All eight at once: one release, the longest wait
   - e. Something else
   - f. None: don't start building yet
2. **What numbers do the smaller releases get?**
   - a. 3.15.0, 3.15.1, 3.15.2 and so on. Later releases keep their numbers **(my pick)**
   - b. 3.15, 3.16, 3.17 and so on. Everything later moves up
   - c. 3.15 for the first. The rest wait until after 3.16
   - d. 3.15.0, .1 and .2 for the first three. Citations and smart search get new numbers at the end
   - e. Something else
   - f. None: don't split it
3. **Where do story ideas live?**
   - a. In each project, beside its records **(my pick)**
   - b. In one project you keep only for ideas
   - c. In one idea box outside all projects. No password protects it
   - d. A box outside for quick notes, moved into a project later
   - e. Something else
   - f. None: no story ideas
4. **You right-click a word and add it to the dictionary. Where does it go?**
   - a. You pick each time: this project, or this computer's spelling list **(my pick)**
   - b. Always this project
   - c. Always the computer's list, as now. You fill the project's dictionary by hand
   - d. Ask once for each project, then remember
   - e. Something else
   - f. None: leave spelling as it is, and dictionary words stay underlined
5. **Clips already in your Research book: what happens to them?**
   - a. You tick which ones to turn into Research records. Those chapters go to the Trash **(my pick)**
   - b. All of them are turned into records
   - c. Records are made, and the chapters stay too
   - d. They stay as chapters. Only new clips become records
   - e. Something else
   - f. None: new clips stay chapters too
6. **How should a PDF in your research open?**
   - a. Its words in the app, as now. Save a copy to see the pages **(my pick)**
   - b. The real pages, inside the app
   - c. In your computer's PDF program. This leaves an unlocked copy, so never for password projects
   - d. The real pages in the app, where you can highlight and add notes
   - e. Something else
   - f. None: no PDFs in research
7. **Which smart search?**
   - a. 135 MB download, about 90 languages, same as RT Markdown Reader **(my pick)**
   - b. 24 MB download, English only, over twice as fast
   - c. 220 MB or more, Google's model, with Google's terms. Not tried
   - d. The 135 MB one inside the installer: nothing to fetch later, a much bigger install
   - e. Something else
   - f. None: no smart search
8. **RT Markdown Reader already has smart search and citations. How does this app get them?** The shared code module only
   takes them in on your go.
   - a. Move both into the shared module, and both apps use it **(my pick)**
   - b. Copy them into this app now, and share them later, as with Connect Claude
   - c. Share citations, and copy smart search
   - d. Write this app's own
   - e. Something else
   - f. None: leave both out for now
