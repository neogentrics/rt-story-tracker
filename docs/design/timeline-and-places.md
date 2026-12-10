---
title: "Design: timeline and places"
subtitle: Your own calendar, one timeline, places inside places, clashes, and bringing a timeline over
author: Recon Towers Dev Department
date: 2026-12-07
tags: [design, timeline, places]
---

# Timeline and places

For 3.14. The owner chose all six as recommended on 7 December 2026 ([the choices](#the-owners-choices), and
[decision 34](../decisions.md)). As with records, nothing about any one author's story is in the app or in this page: the names in
the examples are made up.

## The short version

- **An event is a record, and so is a place.** They get the Trash, earlier versions of the project, backups, the lock,
  links, `@`, saved views, import, export, canon lock and Connect Claude the way records do now.
- What's new is a **calendar**, two kinds of field (**story date** and **series or books**), a **Timeline** screen, a
  **tree of places**, a list of **clashes**, and a few additions to bringing records in.
- A timeline covers **one project**. Series that share a world and a timeline live in the same project, because links don't
  cross projects.

## Your own calendar

A calendar is an item under the project, so it's logged, backed up, locked and synced like everything else. A project starts
with none, and making the first event asks for one: **Normal dates** or **My own**.

### Eras

A calendar is a list of **eras** in order, oldest first. Each has a name, a short form, and which way it counts.

| Shape | How it's set up | Written as |
|---|---|---|
| One count from a zero point (an epoch) | One era, counting up | `-40`, `0`, `212` |
| Before and after one moment | Two eras, the first counting down | `40 BF`, `212 AF` |
| Ages one after another | Several eras, each counting up | `3011 First Age`, `5 Second Age` |

- Years can be **negative**, and there can be a year 0. Order inside an era counting up is -5, -1, 0, 1. In one counting
  down, 40 comes before 1.
- An era may say its **last year**. With it, the line can space dates on both sides of the change by how far apart they are.
  Without it, the order is still known, and the line marks a gap of unknown length.
- **Normal dates** is a ready-made calendar: BC and AD, no year 0, real months and leap years.

### Months and days

Optional. An own calendar can name its months and say how many days each has. There are no weekdays and no leap rules in an
own calendar.

### A date

A story date holds an era and a year, and a month and day if you know them, plus **about** for a rough one. A date covers
what it says: `212 AF` is the whole of that year. An event can have an **until** date as well.

Dates are stored by the era's and month's permanent IDs, so renaming or reordering never rewrites them. Taking away an era
or month that dates use is refused, and says how many use it.

## The timeline

**View, Timeline**, beside Records. A kind of record is on the timeline when it says which of its fields is **When**. A ready
**Event** kind has these, and any of them can be renamed:

| Field | Kind | For |
|---|---|---|
| When | Story date | Where it sits |
| Until | Story date | For things that last |
| After | Link to events | Order, where there's no number yet |
| Series or books | New: picked from the project's own outline | Filtering, and lanes on the line |
| Where | Link to places | |
| Who | Link to records | Characters, groups, objects |

Series or books are the real ones from the outline, so renaming a series changes it everywhere. Picking a series includes
its books when filtering.

### As a line

Time runs left to right, with a lane for each series, and an event in two series shown in both. A book in a series is in its
series' lane. Eras are bands across the top. Each date has a column of its own, with more room between dates further apart,
never to scale, and a mark where the length of a gap isn't known. Events with no date wait in an **Undated** list under it.
Zoom and move with the mouse, the trackpad or the keyboard. Choosing an event opens its record beside the line.

### As a table

Date, name, series, where and who, in story order, and sortable by any of them. This is also the way through the timeline for a
screen reader. Line or table, zoom, filters and sort are remembered on this computer. The events' own kind still has saved
views in Records.

Both are the same list of events. A filter by **series**, place (with the places inside it) or character applies to both.
Story order is by date, then by *After*, then by name. A year alone sorts before a day in that year.

## Places

A **Place** kind with **Kind**, **Status**, **Ruler**, **Inside**, **Founded** and **Destroyed**. Kind is a choice, status is
yours to write, and Ruler is a link to a character or group.

- **Inside** is a link to one other place, to any depth. A place can't be put inside itself, directly or round a loop.
- A **tree** view joins the table and cards: folding rows, move a place by dragging or from the keyboard.
- A place's page shows the path to it (`Northmarch › Vale of Ash › Cinder Keep`), what's inside it, and its events,
  including those further in.
- A place in the Trash doesn't take the places inside it along. They show at the top level until it's back.

A project that already has a Place kind keeps it: edit the kind, choose **Places** under *Timeline and places*, and say which
field is *Inside*. The templates' Place kinds already say so for their *Part of* field. The same section says that a kind's
records are **events**, or **people or things with a lifetime**, and which of its fields is which.

## Clashes

A clash is a **warning, never a block**. They're worked out when the timeline is shown and never stored. A **Clashes** button
on the timeline lists them, and the row and the record are marked.

| Check | Needs |
|---|---|
| A character is in an event after they died, or before they were born | A *Born* and *Died* story date on their kind |
| An event is dated before one it says it comes after, ends before it starts, or the *After* links go in a circle | Nothing more |
| Someone is in two places on one day | Both events on that one day and no other, and neither place inside the other |
| An event happens somewhere before it was founded or after it was destroyed | *Founded* and *Destroyed* story dates on places |

- **Only certain clashes are flagged.** If someone died in `212 AF` and an event is also `212 AF`, either could be first, so
  nothing is said.
- Flashbacks, ghosts and returns from the dead are real in stories. **This is meant** hides that one clash, and it comes back
  if either date changes.
- A missing date is never a clash.

The checks look at events, not at chapters: a chapter has no story date yet.

## Bringing a timeline and places over from Notion

This is the existing *bring records in*, with the additions below. The whole of Notion, with its pages and their links, stays
in 3.18.

### The steps

1. In Notion, export each database as **Markdown & CSV**, and unzip it.
2. In the app, bring in **Locations first**, so there are places for events to point at. Then characters, if their born and
   died dates are wanted. Then the **timeline**.
3. For each, say where each column goes, as now: *Inside* from the parent column, *When* from the date column, and so on.
4. Set up the calendar when asked. If a year has no era written and there are several, the app asks once which era those are.
5. Read the **check report**.

### What has to be added

As we understand the export, there's a spreadsheet of the rows and a Markdown file for each row's page, with a long ID in
each file name. **That hasn't been checked against a real export,** and is the first thing to check.

| Today | Needed |
|---|---|
| Spreadsheets or Markdown, not both at once | Read the export folder: columns from the spreadsheet, notes from each row's page |
| A link written `Name (https://…)` is read as the name | Also read `Name (../Folder/Name%20id.md)`, which today stays whole and matches nothing |
| A list is split at commas | Look for the whole text as one name first, so a name with a comma in it survives |
| Records are matched by name alone | Two places with one name stay two, told apart by the export's ID, and are listed for you |
| Dates are real calendar dates | Read story dates, below |
| No series | Match a series column to the project's series by name. A missing one is made only if you tick that |

**Written dates that are read:** `212`, `-40`, `212 AF`, `AF 212`, `Frostmonth 212 AF`, `9 Frostmonth 212 AF`,
`212-03-09 AF`, `about 212 AF`, `c. 212`, and ranges such as `210 to 215 AF`. The era's name or short form both work.
**Anything else is not guessed:** the words are kept in a *Date as written* field, the event is left undated, and it's listed.

As now, nothing is written until you've seen where it goes, it lands in one step, and a copy of the project is kept first.
Bringing the same export in again fills records in without wiping anything.

### The check report

How many rows the file had, and how many records were made, filled in or left alone. For each column, how many values the
file had and how many landed. Every date that couldn't be read, every name that matched no record, every loop in *Inside*,
and every clash. The roadmap's test is to load both and check them against Notion, and this is what to check against.

## Getting it out, and Connect Claude

- **Export everything** writes events and places with the other records, with dates written the way they're read back, and the
  calendar as a page of its own. Author-only fields stay out, as for any record.
- Claude sees story dates as written words, under the same access choice, and a date it sets goes through the same reader.
  A project with a password stays out of reach.

## Older versions

3.13 drops a field value whose kind it doesn't know the next time that record is saved. So 3.14 adds a database step, as 3.12
did, and **3.13 and earlier won't open a project once 3.14 has**. A copy is kept before the step.

## Tested

`test/calendar.test.cjs`, `places.test.cjs`, `timeline.test.cjs` and `notion-import.test.cjs` cover the rules, and
`test/e2e/story-dates.e2e.cjs`, `places.e2e.cjs`, `timeline.e2e.cjs` and `notion-import.e2e.cjs` drive the real app. The line
was looked at in all 26 themes. **Not yet tested:** a real Notion export, the owner's real timeline and places, a screen reader,
a trackpad, and the new screens by hand on Windows and Mac.

## Not in 3.14

Maps and pictures of places (pictures are 3.21), reading order beside timeline order (with the catalog of books, once it has a number), story dates on chapters,
printing the line or the table, and reading Notion directly.

## How it'll be built and tested

In four pieces, each usable on its own: calendar and story dates; places; the timeline and clashes; bringing in. Tests use
made-up files only. They cover order across eras and negative years, loops, each clash and each thing that mustn't be flagged,
the written dates, an export folder shaped like Notion's, and an older version refusing the project. The real app is driven on
all three systems, and the line is checked in every theme and from the keyboard. **The owner's real timeline and places are
the owner's to try,** on their own computer, and stay out of the repo.

## The owner's choices

Answered on 7 December 2026: **1c, 2a, 3a, 4c, 5a, 6a**, each marked *(chosen)* below.

1. **Months and days in your own calendar?**
   - a. Years only
   - b. Years, plus 12 normal months
   - c. Your own month names and lengths, used only when you want them **(chosen)**
   - d. Your own months, weekdays and leap years
   - e. Something else
   - f. None: no own calendar, normal dates only
2. **How many calendars in one project?**
   - a. One for everything **(chosen)**
   - b. One main one, with other ways of counting the same years shown beside it
   - c. Several, each with its own months, lined up by one shared day
   - d. Several, kept apart, each with its own line
   - e. Something else
   - f. None: no calendar, just put events in order by hand
3. **A place's ruler and status change over the years. Keep that?**
   - a. Just one of each, as things stand now. Write a change as an event **(chosen)**
   - b. A dated list on the place: who ruled from when to when
   - c. Events change them, and the place shows who ruled at any date
   - d. As they were in each book, using frozen versions
   - e. Something else
   - f. None: no ruler or status
4. **What should it warn you about?**
   - a. Dead or not yet born, and events out of order
   - b. Those, and someone in two places at once
   - c. Those, and a place used before it's built or after it's gone **(chosen)**
   - d. Those, and trips too fast for the distance (you'd have to enter distances)
   - e. Something else
   - f. None: no warnings
5. **How should the line be laid out?**
   - a. A row for each series **(chosen)**
   - b. One row, coloured by series
   - c. A row for each place
   - d. A row for each character
   - e. Something else
   - f. None: the table only
6. **How should your Notion timeline and places get in?**
   - a. Export from Notion, bring the folder in, check the report **(chosen)**
   - b. You tidy them into spreadsheets first, and bring those in
   - c. Claude copies them across through Connect Claude, and you check them (Claude reads them)
   - d. The app signs in to Notion and reads them itself (work moved up from 3.18)
   - e. Something else
   - f. None: don't bring them over yet
