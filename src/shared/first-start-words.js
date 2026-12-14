'use strict';
// What the first-start question says, in plain words, in one place so the window, the app and the tests use the same sentences. The
// question itself, "Where is the book folder you were working in?", the sort question, "Update this app to open this book folder" and
// the other words that belong to the shared book-folder piece come from that piece, through the app, and are not copied here.

const WORDS = {
  title: 'Welcome',
  appName: 'RT Story Tracker',
  menu: 'Start over with the first-start question',
  // Yes: finding the folder.
  chooseFolder: 'Choose the book folder…',
  chooseNote: 'You choose it in your computer’s own folder window. This app only looks at it: nothing is changed until you say so.',
  notNow: 'Not now',
  notNowNote: 'You can use a book folder later, from File, This Project, Book Folder.',
  tryAnother: 'Choose another folder…',
  startFresh: 'Start fresh instead',
  cantUse: 'That folder can’t be used here.',
  // What was found.
  copiesTitle: 'Copies of the book in this folder',
  copiesNote: 'RT Story Tracker saved these in the story folder. Bringing one in opens it here as a book. If you already have that book, you are asked first, by name, before anything is replaced. If it has a password, you are asked for it.',
  noCopies: 'There is no copy of the book from RT Story Tracker in this folder yet.',
  bring: 'Bring this copy in',
  copyFrom: (deviceId) => `Saved by the computer called ${deviceId}`,
  stillSyncing: (name) => `${name} is still syncing, so it can’t be opened yet. Choose the folder again when it has finished.`,
  // The sort.
  sortYes: 'Yes, sort them',
  sortNo: 'No, leave them',
  sortKinds: 'What is each file? This is only a guess from its name. Change any that are wrong.',
  sortPlanTitle: 'This is what would move',
  sortNothing: 'None of the files can be sorted yet. A picture or a file that this app can’t tell is always left where it is.',
  sortLeft: 'These stay where they are:',
  sortMove: (name, folder, app) => `${name} goes to ${folder}, for ${app}`,
  sortGo: 'Move these files',
  sortCancel: 'Don’t move anything',
  sortDeclined: 'Nothing was moved.',
  sortNeedsYes: 'Nothing was moved. Sorting needs your yes first.',
  moved: (count) => `${count} ${count === 1 ? 'file' : 'files'} moved.`,
  leftWhere: (name, reason) => `${name}: ${reason}`,
  kinds: {
    audio: 'A recording',
    book: 'A book file for RT Press',
    manuscript: 'A manuscript or document',
    publication: 'A finished book (EPUB or PDF)',
    image: 'A picture',
    other: 'Something else: leave it here',
  },
  done: 'Done',
  // The offer after the first book has a password.
  keepTitle: 'Keep this book in a book folder?',
  keepText: 'A book folder keeps copies of this book in a folder you choose, such as one that your cloud storage keeps in step, where your other apps can find them too. You can turn it on now, or later from File, This Project, Book Folder. This is asked only once.',
  keepYes: 'Open Book Folder…',
  keepNo: 'Not now',
};

module.exports = { WORDS };
