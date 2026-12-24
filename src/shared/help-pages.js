'use strict';
// The Help Center and the Keyboard Shortcuts page. Plain words, kept here so the window shows them and the tests check them: every
// shortcut listed must be one the menu really has, and every one the menu has must be listed. Nothing in them is about any one
// author's book.

const HELP_TOPICS = [
  {
    id: 'start',
    title: 'Getting started',
    body: [
      'A project is one place for everything around a book: its chapters, notes, records and pictures. Start one from the Library, or open a project file someone gave you.',
      'Write in the Write view. Chapters live in books, and books can live in a series. Everything saves itself a couple of seconds after you stop typing, so there is no Save button to forget.',
      'To move several chapters at once, Shift-click for a run of them, or Ctrl-click (Cmd on a Mac) to pick them one at a time. Then drag them, or right-click one and choose where they go. Escape lets them go. To start a part, right-click its first chapter and choose Start a new part here: that chapter and those after it go in.',
      'To change how the app looks, open Preferences, then Appearance. Choose a theme, and under it a look: Solid, Metallic, Glass, Crystal, Neon Glow, Matte, Retro CRT, Holographic or Carbon. View, then Look, has the looks too. The page you write on stays easy to read in all of them, and High Contrast is always Solid.',
    ],
  },
  {
    id: 'tutorial',
    title: 'The Tutorial',
    body: [
      'Help, then Tutorial, takes you round the app on a practice book, one thing at a time. Your own writing isn’t touched. A step moves on once you’ve done it, and Next skips it.',
      'Finish later, or Esc, puts the tour away to be picked up from the same place. F6 moves to the tour’s card and back. At the end you choose whether to keep the practice book; it isn’t included in backups.',
      'The first time the app starts on a computer, before anything else, it asks: Have you used RT Story Tracker before? Say Yes and it asks where your book folder is, which you choose in your computer’s own folder window. It looks at the folder and tells you what it found and what isn’t there yet. If this app saved copies of a book there, you can bring one in, and if you already have that book you are asked first, by name, before anything is replaced. If there are loose files at the top of the folder that belong to no app, it asks whether it may sort them first, shows where each one would go, and moves nothing until you say yes. A file already in the place it would go is left where it is, and nothing is deleted. A folder from a newer version says: Update this app to open this book folder. Say No, or Skip, or close the question, and the Tutorial goes ahead as usual and no book folder is made, because a book folder needs a password and there is no book yet. Once your first book has a password you are asked once: Keep this book in a book folder? It opens File, then This Project, then Book Folder. The question is asked once on a computer, and not at all if you were already using the app. Help, then Start over with the first-start question, asks it again.',
    ],
  },
  {
    id: 'reader',
    title: 'Editing a chapter in RT Markdown Reader',
    body: [
      'With the two apps linked (Preferences, then Apps), File, then This Project, then Edit Chapter in RT Markdown Reader, or its button above the page, opens just this chapter there. Make your changes and choose Send Back.',
      'You’re shown each change before anything is done, and you choose to take it or keep what’s here. If you changed the same paragraph in both places, you have to choose. The chapter as it was is kept in Earlier Versions. Later leaves it all waiting.',
      'A project with a password can use this too. The Reader holds the chapter in memory only and can’t save it. This needs RT Markdown Reader 3.17.2 or later.',
    ],
  },
  {
    id: 'styles',
    title: 'Styles and letters',
    body: [
      'The Table button puts a table in a chapter. Inside one it adds and takes away rows and columns, and turns the heading row on or off. Tab moves to the next cell. Tables go into Word, PDF, e-book and the other exports. RT Press can’t take them yet.',
      'Insert picture puts a PNG or JPEG on the page, from a file or from the chapter’s attachments. It is kept with the chapter’s attachments, encrypted like the rest, and goes into Word, PDF, e-book and the other exports.',
      'To mark a place to come back to, put the cursor there and choose Edit, Add Bookmark. Edit, Bookmarks lists them all. A bookmark is a private comment that starts with the word, so type a name after it if you like. It never goes into the book.',
      'Pasting from a word processor or a web page keeps the headings, lists, bold and the like that this app has, and leaves the rest behind, such as other programs’ colours. To bring in only the words, choose Edit, Paste as Plain Text.',
      'The Styles menu on the formatting bar says what the line you’re on is, and changes it: Normal text, Heading 1 to 6, Block quote or In-story document. A line has one of these at a time, and keeps its alignment. With several lines selected, they all change together.',
      'Use In-story document for a letter, a notice, a log or a sign that is written inside your story. It shows in a box on your page. RT Press sets it as a document. The files this app makes (print PDF, EPUB, Word and text) set it as a quote. Choose Block quote or Normal text to change it back.',
      'Beside it are Bold, Italic, Underline, Strikethrough, Subscript and Superscript. Ctrl or Cmd with B, I or U works too.',
      'Exports keep them where the file can. Plain text keeps only the words. Markdown and web pages have no heading deeper than their sixth, so there Heading 4, 5 and 6 come out at that depth.',
    ],
  },
  {
    id: 'catalog',
    title: 'The Book catalog',
    body: [
      'View, then Book Catalog, or Book catalog on the Library screen, lists the books in all your projects, grouped by series. Edit a book there to say where it stands (Planning, Drafting, Revising, Finished or On hold), to set its series and its number in the series, and to note how it was published: each edition with its format, its date and its store links.',
      'The series is the same one as in Book Details, so changing it in either place changes both. A link that starts with https:// opens in your browser. The books in a project with a password are listed only while that project is open.',
    ],
  },
  {
    id: 'whats-left',
    title: 'What’s left and to-dos',
    body: [
      'View, then What’s Left, or What’s left on the Library screen, shows every book in your projects with how far it has come: how many chapters are done, its words, which chapter is next and how many to-dos are open. It is worked out from your books each time, so it is never out of date.',
      'Open a book there to see its chapters and tick each one when it’s done. Ticking a chapter doesn’t change the chapter. Each book has a list of to-dos, and so has the whole project: type one and press Enter, tick it off when it’s done, or remove it. A list holds up to 200.',
      'To-dos in the text: a note on a chapter that begins with To-do (or Todo, or TODO, with a colon or a dash if you like) is listed under that chapter and counts among the open to-dos. Take the note away, or change how it begins, and it is gone from the list.',
      'The books in a project with a password are listed only while that project is open.',
    ],
  },
  {
    id: 'send-to-press',
    title: 'Sending a book to RT Press',
    body: [
      'File, then This Project, then Send to RT Press, or Send to RT Press on a finished book in the Book catalog (for a book in the project that is open), sends the whole book to RT Press, where you set it up for KDP, Lulu or another printer. It asks a few short questions first, each already answered: is this the order of the book (untick a chapter to leave it behind, mark a prologue or an epilogue, move a chapter up or down), should each part have a title page, which pages go before the story and which after, and the size and paper. RT Press decides the size and paper unless you choose them here.',
      'The last question names the book and asks Is this ready to send to RT Press? Nothing is sent until you say Yes. If RT Press is open and linked it asks you before it opens the book. If it isn’t open it is started with the book, and asks you then. If it isn’t on this computer you can get it, or save the book as a .rtbook file to open on another computer. The book is made in a private folder of this app’s and removed when the app closes. A project with a password is never sent.',
      'A book that reached RT Press has the day written down: under the book in the Book catalog, and in What’s left under Where this was sent.',
    ],
  },
  {
    id: 'reading-order',
    title: 'Reading order',
    body: [
      'View, then Reading Order, lists the books of the open project twice, side by side. On the left they are in the order they were published, by the first day among each book’s editions in the Book catalog. On the right they are in the order their stories happen, by the earliest dated event on the Timeline that names the book. A line at the top says whether the two orders differ, so you can see where a prequel or a story set earlier falls.',
      'A book with no date on one side is listed under No date yet and takes no place in that order. Add an edition date in the Book catalog, or put the book in an event’s Series or books field on the Timeline, and it moves into place. An event that names only a series doesn’t date the books in it. Nothing is stored: it is worked out from your books each time you open it.',
    ],
  },
  {
    id: 'records',
    title: 'Records and the story bible',
    body: [
      'Records hold the things you keep track of: characters, places, objects, or any kind you make up. Each kind has the fields you choose. Open Records from the View menu.',
      'Type @ in a chapter to link a record by name. Ctrl or Cmd and click on a name looks the record up beside the page, and Look Up a Record in the View menu finds any record.',
    ],
  },
  {
    id: 'lore',
    title: 'Lore, ideas and the dictionary',
    body: [
      'In Records, choose Templates for Lore pages, Story ideas or Dictionary. Each is a kind of record, so it has links, the Trash and the lock like any other, and you can change its fields.',
      'A lore page is mainly its writing: its fields are folded under Details, and Earlier versions, at the top, brings back what it said before. Pages can go inside pages. Folder of pages brings in Markdown or text files, with folders as the tree and links between pages kept. Unzip a Notion export first. Pictures aren’t brought in.',
      'Jot an Idea, in the File menu, keeps an idea from anywhere in the project. Open it later to tag it, and Make a book from this when it’s ready.',
      'A dictionary word can say how it sounds, which read aloud uses, and its other forms, such as a plural. The spelling checker is told to skip its words in chapters and notes, though not in one-line boxes such as a name. Right-click a misspelled word to add it to this project’s dictionary or to this computer’s spelling list, which every project shares.',
    ],
  },
  {
    id: 'search',
    title: 'Search everything and Check links',
    body: [
      'Search Everything, in the Edit menu and on the bar at the top, looks through chapters, every kind of record with its fields and notes, and the words of attached PDFs. Choose a result to open it at the match. A PDF opens as its words, and one that’s only a scan has none. Your author-only notes are searched, since only you see this screen. The Trash isn’t. Replace stays with Find, and changes chapters only.',
      'Check Links, under File then This Project, lists every @ and link field whose record is in the Trash or gone for good. For each you can open the page, put the record back, point the link somewhere else, or drop it and keep the words. Frozen versions and earlier versions aren’t checked, and web addresses aren’t visited.',
    ],
  },
  {
    id: 'smart-search',
    title: 'Smart search',
    body: [
      'Smart search finds a page by what it means, so “who looks after the light on the headland” can find a page about a lighthouse keeper. It’s in Search Everything, under Smart search, and its results are marked smart beside the ones that match your words. It does nothing until you turn it on.',
      'Turning it on downloads a model of about 140 MB, once, and only after you agree. The window shows its licence first. It’s checked against its fingerprint, and it runs on your computer: nothing you write is sent anywhere. Each project you turn it on in then reads its pages in the background. The first time takes minutes for a long book, and word search works throughout. After that, only pages that changed are read again.',
      'What it works out is kept inside the project, encrypted with it, and goes with a copy or a backup of the project. A locked project has no smart search, and locking ends it. Turn it off in a project to delete what was kept, and remove the model to take back the space. Smart search needs no database step of its own, but 3.15.2 and earlier won’t open a project once 3.16.0 has (because of citations), so update every computer that opens your projects.',
    ],
  },
  {
    id: 'research',
    title: 'Research and web clips',
    body: [
      'In Records, choose Templates, then Research. A source has its web address, title, author, dates, category and tags, your notes, and what it’s for: records, series or books. Copy web address puts the address on the clipboard. The app never visits it.',
      'Add pictures or PDFs on a source’s page. They’re kept encrypted with the project. A PDF shows its words here and in Search Everything: save a copy to see its pages. A PDF that’s only a scan has no words. Files can also move a file to a source.',
      'A web clip sent by Recon Browser waits until you add it, and then it’s a Research record with its source filled in. Its words don’t count toward any book. A picture in a clip is never fetched. While a project is locked the clip is only in memory, so closing the app loses it.',
      'Clips filed as chapters before 3.15.2 can be moved: in Records, choose Filed web clips and tick the ones you want. Those chapters go to the Trash. Their comments and highlighting stay with the chapter there, so look before the 30 days are up.',
    ],
  },
  {
    id: 'citations',
    title: 'Citations and sources',
    body: [
      'A source is a Research record. Besides its title and author it can hold its kind (article, book, thesis and so on), editors, year, where it appeared, volume, issue, pages, publisher, place, edition and DOI. A date can be just a year, such as 2019. In Sources and Citations, under File then This Project, bring sources in from a BibTeX or CSL JSON file, or read Zotero while it is running on this computer. Nothing goes over the internet.',
      'To cite a source, put the cursor in a chapter and choose Insert Citation from the Edit menu. Pick the source, add a page if you like, and the citation goes in as it reads in your style, such as (Marsh & Okoye, 2019, p. 9). It is a hidden mark on those words, so click one and choose Insert Citation to change it. Footnotes aren’t used.',
      'Sources and Citations also chooses the style: APA, MLA, Chicago, IEEE or Harvard. Choosing another writes every citation again, and a chapter that changes keeps its earlier version. If you change a source, choose Update the citations in my chapters.',
      'Every export format has the citations as words, and adds the list of the sources a book cited at its end. A book that cites nothing has no list. Once a project has used 3.16.0, 3.15.2 and earlier won’t open it, so update every computer that opens your projects.',
    ],
  },
  {
    id: 'notion-export',
    title: 'Bringing in a whole Notion export',
    body: [
      'In Notion, export as Markdown & CSV with subpages included, and unzip it. Then choose File, This Project, Bring In a Notion Export, and the folder. Each database becomes a kind of record, or goes into the kind with its name, and links between them are made. Every other page becomes a lore page. Choose what to leave out first.',
      'At the end you get a report: how many rows each database had and how many landed, which columns lost anything, and whether every page is accounted for. Pictures and other files aren’t brought in. Check the report against Notion before you rely on it. Bringing the same export in again fills in rather than doubling.',
    ],
  },
  {
    id: 'universe-bible',
    title: 'The Universe Bible',
    body: [
      'File, This Project, Universe Bible makes one file with what your records say about your world, to give to Gemini or anything else that only reads files. Choose what goes in: series and books, your calendar, the timeline and each kind of record, lore pages and the dictionary among them. Story ideas and research are left out.',
      'For a kind that keeps versions, the latest frozen version is what goes in. A record never frozen goes in marked as a draft, unless you leave those out. Author-only fields and notes are never in the file. The file itself has no password, so anyone who has it can read it.',
    ],
  },
  {
    id: 'timeline',
    title: 'Timeline and places',
    body: [
      'Open Timeline from the View menu. The first time, set up your calendar, normal dates or eras and months of your own, and let it make a kind of record for events and one for places. A kind you already have can be used instead: edit it and say, under Timeline and places, what its records are.',
      'Events are shown as a line, with a row for each series, or as a table. Choosing one opens its record beside it. On the line the arrow keys move between events, and + and − zoom. Places can sit inside places, and show as a tree where Move… or dragging puts one inside another.',
      'Warnings appear where the story contradicts itself, such as someone in an event after they died. They never stop you. This is meant hides one, until a date in it changes.',
      'To bring a Notion timeline and places over, export each as Markdown & CSV, unzip, and use Bring in, under Records, on that folder. Places first. Check the report against Notion afterwards.',
    ],
  },
  {
    id: 'reading',
    title: 'Hearing it read',
    body: [
      'Read Aloud, on the formatting bar and in the View menu, reads from the sentence the cursor is in and draws a line under each sentence as it goes. The bar has pause, back and on by a sentence or a paragraph, the speed and the voice. Escape stops it. At the end of a chapter it carries on into the next, unless you switch that off.',
      'It can read with your computer’s own voices, or with natural voices that you download once, if you ask for them, under Preferences, Reading Aloud. Both work offline, and nothing that’s read is sent anywhere. There you can also teach it how a name sounds: what you add is kept in the project’s dictionary.',
      'While it reads, or while audio is being made, a project with a password doesn’t lock itself for being left alone. Lock Project, locking your computer and sleep still lock it, so lock your computer if you walk away.',
      'Export as Audio, under File then This Project, makes an MP3 of a chapter or a book, and on Windows and Mac an audiobook with chapters. It uses the natural voices and can take a long while. If you share the audio, say clearly that a computer made the voice: the voices’ licence requires it.',
    ],
  },
  {
    id: 'reading-mode',
    title: 'Reading mode',
    body: [
      'Reading mode shows just the chapter or record you’re on, in large type, to read or to listen to. Press F9, choose Reading Mode in the View menu, or use the glasses button at the top. A−, A+ and the + and − keys change the size of the words. Previous and Next move through a book’s chapters. Nothing can be changed there.',
      'The reading bar is at the bottom from the start. Press play, or the space bar, and it reads from the top of what you can see, or from where you last clicked, with the paragraph being read marked down its side. The left and right arrows go back and on a sentence.',
      'The book layout shows the chapter as the open pages of a book: two side by side, or one when the window is narrow. Choose Reading Mode, Book Layout in the View menu, or the book button at the top, and Single page at the top of Reading mode to go back. Turn pages with the page edges at each side, the left and right arrows, Page Up and Page Down, Home and End, or by swiping with a finger. A book in Arabic, Hebrew, Persian, Urdu or another right-to-left language turns the other way, and Direction at the top lets you choose by hand. Reading aloud turns the page when the reading reaches its end.',
      'Paper at the top changes what the pages look like: your theme’s page, or black ink on white, cream or groundwood paper, or standard or premium colour, as printers offer them. The page-turn effect can be switched off, and is off when the computer asks for less motion. The paper isn’t drawn in High Contrast or where the system uses its own colours.',
      'Escape leaves, and stops the reading. Locking the project leaves it too. On a project with a password, reading aloud counts as using the app, but reading by eye without touching anything doesn’t, so it can still lock itself after the time you chose.',
    ],
  },
  {
    id: 'safe',
    title: 'Keeping your work safe',
    body: [
      'Every chapter keeps earlier versions as you write, and anything you delete waits 30 days in the Trash. A project can have a password, and then it is encrypted on this computer and locks itself when you step away.',
      'Backups of the whole project are kept for you, and Save a Copy of This Project makes one you can put anywhere.',
    ],
  },
  {
    id: 'out',
    title: 'Getting your writing out',
    body: [
      'Export makes Word files, a print-ready PDF, a store-ready EPUB and more, with the layout choices in the window. Import brings in documents from Word, Scrivener, Markdown and other places, and shows what it found before anything is added. Colored and highlighted words in a Word file keep their colors.',
      'Your own calendar can be saved to a file, brought in from one, or kept for other projects, from the Calendar window. A calendar you bring in is used straight away. Units of your own count from the first year of an era: with a Span of ten years, “Span 3” is years 21 to 30.',
      'A recording kept in Files is matched to a chapter by its name, so “Chapter 1 take 2” goes with Chapter 1. Choose another beside the file, and play it from the top of the chapter.',
      'Export for RT Press, under File then This Project, saves the open book as a .rtbook file, which RT Press opens to set the book for print. The file has the book’s words, its details and its cover, and each chapter keeps its identity, so a later file of the same book is a refresh and not a new book. Comments and anything in the Trash are left out. It asks first: Protect this file with a password? A protected file is sealed, so nothing in it can be read without the password, and RT Press will ask you for that password when it opens the file. You type it twice, it can be the same as the book’s password or a different one, and a forgotten password can’t be recovered, because nobody can open the file without it. A file that isn’t protected can be read by anyone who has it, so keep it out of synced folders and delete it when you are done. A project with a password is never exported either way: take the password off first.',
      "A book folder keeps one book's files in one place that your apps share. Under File, then This Project, then Book Folder, you can make a new one or use one you already have. It needs a password: a book without one only has casual protection, because it is encrypted with a key that is the same in every copy of this app, and a book folder can live in Google Drive, OneDrive or Dropbox. If this book has no password yet, Book Folder says so and takes you to Password and Lock first. Then this app saves a closed copy of the book in the story folder inside it after you stop typing for a while, when you close the book, and when you choose Save a copy now. It also keeps book.rtbook there, the copy RT Press opens, always protected with the password. The password is kept only in memory while the book is open and is never written anywhere, so after you open the book again, book.rtbook is brought up to date once you have opened it with the password or turned the book folder on again. The book you write in stays in this app's own storage, because a book that is open can be damaged in a synced folder. This app never changes another app's folder or another computer's copy, and nothing is saved or sent because a file in the folder changed. Each computer saves its own copy. If another computer has a newer one, you are asked: Use theirs, Keep mine or Keep both. Nothing is combined for you, and Use theirs only replaces your book after you say yes (yours goes to the Trash for 30 days). A copy that is still syncing is left alone until it has finished. Turning it off stops the copies and deletes nothing. If you keep it outside this folder, these apps won't be able to track it.",
      "If you move the book folder or change its name, this app finds it again by the book's id, which is kept in the folder, and not by where it used to be. When the folder isn't where it was, the window says: The book folder isn't where it was. Looking for it... Copies are paused until it is found, and nothing is changed or deleted. It looks beside where the folder was, in Documents, Desktop and Downloads, and in cloud storage folders such as OneDrive, Dropbox, Google Drive, iCloud Drive and Syncthing, up to two folders deep, and reads only the small note file in each folder. If it finds one, it says: Found it here, and asks Use this folder? with Use it, Choose another and Not now. If it finds more than one, it lists them with when each was last written, and nothing is chosen for you. If it finds none, you can choose the folder yourself with Choose the folder myself, or turn the book folder off. A folder that belongs to a different book is never used. The saved place only changes after you say yes, and copies start again then.",
    ],
  },
  {
    id: 'apps',
    title: 'The other Recon Towers apps',
    body: [
      'The apps icon at the top right shows whether other Recon Towers apps are linked, found or off. The dot is only a summary: the panel it opens says the same in words, and has the button that goes with each app. Finding an app never links it. You link once, and answer in the app being asked.',
      'Link all links every app that’s on this computer in one go. The first time the app starts with other Recon Towers apps installed, it asks once. Say yes and each app is opened in turn, and you click Link in it. When it’s done a list says what happened. Say no and it won’t ask again, but the Apps panel has a Link all button whenever an app can be linked. An update to either app never undoes a link. Only a change to how apps talk to each other can, and the panel then says which app needs an update.',
    ],
  },
  {
    id: 'claude',
    title: 'Connect Claude',
    body: [
      'Claude Desktop and Claude Code on this computer can work with the project you have open. Turn Connect Claude on in Preferences, under AI and Claude, and add it to the one you use. It needs an installed copy of this app, and it works only while the app is open. What Claude reads goes to Anthropic through Claude’s own app.',
      'Each project starts closed to Claude. The Claude button at the top, or Claude under File then This Project, is where you choose Read only, Suggest, or Read and write. A project with a password is never shared, and neither is anything on a record that’s for you alone.',
      'Suggestions wait in that window until you accept or reject them. What Claude changed itself is listed there too, with Put it back. A changed chapter also keeps an earlier version, and a change waits while you’re typing in the same place.',
    ],
  },
  {
    id: 'help',
    title: 'More help',
    body: [
      'Choose Help, then About, for a link to report a problem or suggest something. Copy Version Details there puts what a bug report needs on the clipboard, and nothing about you or your writing.',
      'Keyboard Shortcuts, also in the Help menu, lists every key. Choose Change beside any command and press the keys you would rather use. Reset puts it back.',
      'What’s New, in the Help menu, says what changed in this version. After an update it opens by itself, once.',
    ],
  },
];

const { SHORTCUTS, showKeys } = require('./shortcuts');

module.exports = { HELP_TOPICS, SHORTCUTS, showKeys };
