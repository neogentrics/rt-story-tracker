---
title: "Design: the Tutorial"
subtitle: A hands-on tour of the app on a practice book, offered once and replayed from Help
author: Recon Towers Dev Department
date: 2026-12-04
tags: [design, tutorial, help]
---

# The Tutorial

For **3.13** ([issue 78](https://github.com/neogentrics/rt-story-tracker/issues/78)). Built as described here, with the
answers under [What was decided](#what-was-decided).

It follows **RT Markdown Reader's tutorial**: a card that says one thing, a ring round the part of the window it means,
and a step that moves on when you've done it.

## What you'd see

- **The offer:** "Would you like a hands-on tour? It uses a practice book, so your own writing isn't touched." With
  **Start**, **Not now** and **Don't ask again**.
- **When it's offered:** the first time the app opens, and once after updating from an older version. Never over a lock
  screen or an open window, and not when the app was opened to show a file. If the app starts on a lock screen, it's
  offered the first time the library is shown.
- **Help → Tutorial** starts it any time, or picks up where you stopped. With it, the Help menu reads Help Center,
  **Tutorial**, Keyboard Shortcuts, Check for Updates…, About, in the Reader's order.
- **The card** says what to do, in text a size up from the app's own, shows "Step 3 of 9", and has **Back**, **Next** and
  **Finish later**. **Next** skips any step. A step also moves on by itself once you've done it. A step that's already done,
  as after **Back**, waits.
- **Esc** puts the tour away, to be picked up later. Whatever else is waiting for Esc goes first: a window, a menu, a list,
  Find, Reading mode, Focus mode or read aloud.

## The practice book

The tour opens **a practice project of its own**, made from the sample story the app already has, with a couple of
records. Your projects aren't opened or changed, and the app still opens your own project the next time it starts. When
you finish, the app asks whether to keep the practice book or remove it. The library can remove it too. A practice book you
give a password to is treated as yours from then on: the next tour makes another.

## The steps

A short tour of nine, a few minutes long.

| | Step | You do |
|:-:|---|---|
| 1 | Your practice book | Read what it is, and press Next |
| 2 | Writing saves itself | Type a sentence, and watch it say *Saved* |
| 3 | Chapters and books | Add a chapter |
| 4 | Headings and letters | Make a line a heading from the Styles menu |
| 5 | Records | Open Records and look at a character |
| 6 | Linking a name | Type @ and a name in the chapter |
| 7 | Reading and listening | Open Reading mode, and press play if you like |
| 8 | Nothing is lost | See *Earlier Versions* and the Trash |
| 9 | Getting it out, and keeping it safe | Look at Export; read where backups and the password lock are. Nothing to do |

The last card says where Help is and how to take the tour again. **Connect Claude**, a password and backups are described
and not tried, since they change things outside the practice book. Connect Claude is named only in a version that has it.

## How it behaves

- Where you are is remembered on this computer, not in any project.
- If you wander off, the card waits. If the part a step means isn't on screen, the card offers **Show me**.
- **Locking, or opening another project, puts the tour away.** It can be picked up from Help.
- The practice project is marked as one, and is left out of backups.
- **Keys and screen readers:** F6 moves to the card and back, each step is read out, and the ring is never the only way
  of saying which part is meant. A step that moves on by itself leaves the keyboard where it was.
- **Small windows:** at 640 by 400 the card moves so it never covers the part it points at. A button that has moved into
  the **More** menu is ringed there.
- Every theme and look, with the words measured for contrast like the rest of the app.

## Not in 3.13

The longer Help Center guides (3.24). Videos or pictures in the tour. A tour of RT Markdown Reader or the other apps.

## How it's checked

In the real app: offered once on a new install and once after an update, and not again after **Don't ask again**; each
step moves on when done and can be skipped; the tour can be left and picked up; the writer's own projects are byte for
byte unchanged; locking puts it away; and it works from the keyboard alone, at the smallest window.

## What was decided

Settled by the owner in December 2026, each as proposed.

| | Question | Decided |
|:-:|---|---|
| 1 | The practice book after the tour? | Ask whether to keep it. |
| 2 | How often is it offered? | Once on a new install, and once after each update. |
| 3 | How long? | Short, about nine steps. |
| 4 | Do steps move on by themselves? | Yes, with Next to skip. |
| 5 | Connect Claude, the password lock and backups? | Describe them only. |
| 6 | People updating? | The whole tour. |
| 7 | Large text on the card? | The app's own text, a size up. |
