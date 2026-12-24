---
title: "Design: Connect Claude"
subtitle: Claude Desktop and Claude Code working with your stories, on this computer, only as far as you allow
author: Recon Towers Dev Department
date: 2026-12-02
tags: [design, claude, connector]
---

# Connect Claude

For **3.13** ([issue 36](https://github.com/neogentrics/rt-story-tracker/issues/36)). The owner has answered every
[open choice](#what-was-decided) as proposed, and this is what's built.

It follows **RT Markdown Reader's connector**, which has worked this way since its 3.4.

## What you'd do

1. Open **Preferences → AI and Claude** and turn on **Connect Claude**. It's off until you do.
2. Press **Add to Claude Desktop** or **Add to Claude Code**. (Claude's command line is Claude Code.)
3. In a project, choose how much Claude may do: **Off**, **Read only**, **Suggest** or **Read and write**. Every project
   starts at Off. The choice is under the **Claude** button on the bar, in **File → This Project → Claude…**, and in
   Preferences.
4. Ask Claude, for example, "Find Marit's record and check chapter 3 against it."

The **Apps** panel shows the connection, and **Remove** takes it out of Claude's settings again. Turning Connect Claude
off stops it at once.

## How it works

Claude's app starts a small helper that comes with this app. The helper talks to the running app through a private channel
on this computer, with a key that changes every time the connector starts. Nothing listens on the network.

- It works **only while this app is open** and Connect Claude is on.
- This app sends nothing over the internet itself. **What Claude reads goes to Anthropic through Claude's own app,** under
  your Claude account's terms. The window where you turn it on says so.
- Adding it to Claude Desktop keeps a copy of Claude's settings file as it was.
- It needs an installed copy. A copy that moves each time it runs (the portable copy, or an AppImage) can't be found again.
- What Claude may do in each project is kept on this computer, never in the project, so a project file from someone else
  can't arrive with Claude already let in.

## What Claude can reach

| | |
|---|---|
| **The project that's open**, at the level you gave it | Its books and chapters, as text; its kinds of record and records; what links to what; a search across them |
| **A project with a password** | **Never**, open or not. Giving a project a password also takes away any level it had |
| **The Trash, earlier versions, frozen revisions** | Frozen revisions can be read and never changed. The Trash and earlier versions aren't shown |
| **What's for the author alone** on a record | **Never.** In a kind that keeps versions, that's the author-only notes and every field not marked for print (the way a new field there starts). The record page promises "Never printed, exported or shown to another app" |
| **Files and pictures** in a project | Not in 3.13 |
| **Other projects, your computer's files, your settings** | Never |

## The levels

- **Read only:** Claude can look and search. Nothing can change.
- **Suggest:** Claude proposes a change: these words replaced by those, with a reason. It goes into a list of
  **Suggestions**, shown marked up, for you to accept or reject when you like. Claude doesn't wait for the answer. A
  suggestion whose words have changed since is marked as out of date and can't be accepted.
- **Read and write:** Claude changes the words itself, and may add a new chapter or record. It can **never delete**, move
  anything, or rename a project. It goes back to Suggest when you close the app.
- **Canon lock:** a locked record only ever gets suggestions, at any level. Accepting one asks first. Frozen revisions
  never change.

Claude reads and writes plain text. A change names the exact words it replaces, so only those change, and the bold,
italics, comments and record links around them stay. A change that would run across a list or a quote is refused, and
Claude is told to make it in smaller pieces.

## Every change can be undone

- A chapter keeps its earlier version, labelled **Before a change by Claude**, in *Earlier Versions*. Those are never
  thinned out.
- A record has no earlier versions (only frozen revisions), so Claude's changes to records keep what was there before.
- **What Claude changed**, in the project's Claude window, lists each change with **Put it back**. For a chapter or record
  Claude added, that moves it to the Trash. If it has changed since, putting it back asks first and keeps what's there.
- While you're typing in a chapter or record, a change from Claude waits for a pause, saves what you typed, and then
  applies. It never writes over words you haven't saved. If you keep typing, Claude is told to try later. It waits the
  same way while that chapter is being read aloud, and says so.

## The lock and sleep

A project with a password is never reachable, so the lock is unaffected. Closing the project or the app ends Claude's
reach at once. Claude's work doesn't count as you using the app.

## Doing what the writer can (4.5.0)

The owner’s rule of 24 December 2026 ([issue 152](https://github.com/neogentrics/rt-story-tracker/issues/152)): Claude covers just
about everything the app does, from Claude Desktop alone, for someone whose hands are full. It may now move and rename. It
never deletes; password projects, author-only notes and the Trash stay out of reach. The actions are in
`src/main/claude/actions.js`.

| Level | Besides reading and changing text |
|---|---|
| Read only | The catalog, book details, comments, bookmarks; show a page, read it aloud; open another project Claude was let into |
| Suggest | Send to RT Press, export, save the Universe Bible, back up, send a copy to RT Markdown Reader, add a comment |
| Read and write | Rename, move, add and copy; book status and details, to-dos, goals, done marks, ideas, ready-made record kinds, frozen versions; replace everywhere; put back its own changes and accept a suggestion |

- **Sending and exporting are at Suggest**, not Read and write, because they leave the story as it is, and Read and write falls
  back to Suggest when the app closes. Asking by voice still works the next day.
- **Send to RT Press** answers with the question first, and sends only when called again with `confirmed: true`. It doesn’t wait
  for RT Press: RT Press asks before opening, Claude may be the one to answer through RT Press’s connector, and waiting would
  leave both stuck.
- **Exports** go to *RT Story Tracker exports* in Documents, under a new name each time, so Claude is never given a path to write to.
- **Undo** takes back changes, not additions: taking an addition away is moving it to the Trash.
- **Left out**: deleting, the Trash, passwords and locking, Claude’s own level and App Link, anything that needs the writer to pick
  a file, printing, earlier versions, and settings. **Not yet**: calendar and custom record kinds, the Timeline’s arranging, sources
  and citations, changes sent back by RT Press, and new projects.

## Not in 3.13

AI assist inside this app, choosing another AI service, and using a Claude sign-in there (all in 4.1). Reaching a project
from another computer or a phone.

## How it'll be checked

In the real app, with a stand-in for Claude that speaks the same protocol: each level allows what it says and nothing
more; password projects, the Trash, author-only notes and other projects are never answered; a suggestion appears, and is
accepted and rejected; every change can be put back; turning it off or closing the project cuts it off. Adding and removing
it from Claude Desktop's settings is tested on copies. **By hand, once:** connect from the real Claude Desktop and Claude
Code on Windows, read a chapter, make a suggestion, and remove it.

## What was decided

| | Question | Decided |
|:-:|---|---|
| 1 | Which projects can Claude reach: only the one that's open, or any you've allowed, open or not? | Only the one that's open. |
| 2 | Where is the level chosen: for each project, or one for all? | For each project, starting at Off. |
| 3 | A record's author-only notes: ever shown to Claude? | Never. |
| 4 | Suggestions: wait in a list, or pop up at once and keep Claude waiting, as the Reader does? | Wait in a list. |
| 5 | At Read and write, may Claude add new chapters and records, or only change what exists? | It may add. It may never delete. |
| 6 | A record under canon lock, at Read and write: suggestions only, or hidden from changes altogether? | Suggestions only. |
| 7 | Does Read and write stay on until you change it, or fall back to Suggest when the app closes? | Fall back to Suggest. |
| 8 | Files and pictures attached in a project: readable by Claude in 3.13? | No. |
| 9 | Build the connector here, following the Reader's, or first move the Reader's into the shared code module? | Build it here for 3.13, and share it later. |
