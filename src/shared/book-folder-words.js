'use strict';
// What the Book folder window and its messages say, in plain words, in one place so the window, the app and the tests use the same
// sentences. Words that belong to the shared book-folder piece (the outside-the-folder warning, "Update this app to open this book
// folder", "still syncing", Use theirs / Keep mine / Keep both) come from that piece, through the app, and are not copied here.

const WORDS = {
  menu: 'Book Folder…',
  title: 'Book folder',
  intro: 'A book folder keeps one book’s files in one place that your apps share. This app saves closed copies of the book in a folder called story inside it. The book you write in stays in this app’s own storage, because a book that is open can be damaged in a synced folder.',
  // A project with no password.
  needPasswordTitle: 'Set a password first',
  needPassword: 'This book doesn’t have a password yet. A book without a password only has casual protection: it is encrypted with a key that is the same in every copy of this app, which keeps out other programs but not someone who wants in. A book folder can live in Google Drive, OneDrive or Dropbox, so it needs a password. Set one first, and the book folder can be turned on after that.',
  needPasswordShort: 'A book folder needs this book to have a password first. Set one under Password and Lock, then turn the book folder on.',
  setPassword: 'Set a password…',
  // Turning on.
  passwordLabel: 'This book’s password',
  passwordNote: 'Type the password to turn the book folder on. It is checked now, kept only in memory while this book is open, and never written anywhere. It protects the copy RT Press opens.',
  chooseBook: 'The book for RT Press',
  chooseBookNote: 'This project has more than one book. Choose the one RT Press should get.',
  makeNew: 'Make a new book folder…',
  makeNewNote: 'You choose where to keep it. A folder named for the book is made there, with a story folder inside.',
  useExisting: 'Use a book folder I already have…',
  titleNote: 'The book’s title is the folder’s name and is written in a small note file in it, recon-book.json. That file holds no password and none of the writing.',
  useThis: 'Use this folder',
  makeIt: 'Yes, make it a book folder',
  noMarker: 'That folder isn’t a book folder yet. Make it one? This adds a small note file, recon-book.json, and a folder called story. Nothing in it is moved, changed or deleted.',
  otherBook: (title) => `That folder is the book folder for another book${title ? ` (“${title}”)` : ''}. Choose a different folder, or make a new one.`,
  insideStorage: 'That folder is inside this app’s own storage, where the book itself is kept. A book folder has to be somewhere else.',
  holdsStorage: 'That folder holds this app’s own storage, where the book itself is kept. A book folder has to be somewhere else.',
  couldNotMake: 'The book folder could not be made there. Choose another place.',
  // Turned on.
  on: (folder) => `The book folder is on: ${folder}`,
  copies: 'This app saves a closed copy of the book in the story folder after you stop typing for a while, when you close the book, and when you choose Save a copy now. Each computer saves its own copy. This app never changes another app’s folder or another computer’s copy.',
  copyNow: 'Save a copy now',
  lastCopy: (when) => `Last copy saved ${when}.`,
  noCopyYet: 'No copy has been saved yet.',
  bookFileDone: (when) => `The copy for RT Press (book.rtbook) was saved ${when}. It is protected with the password.`,
  bookFileWaiting: 'The copy for RT Press (book.rtbook) hasn’t been written yet. It will be written the next time you turn the book folder on, or open this book with its password.',
  bookFileNoChapters: 'The copy for RT Press (book.rtbook) will be written once the book has a chapter.',
  bookFileAlways: 'The copy for RT Press is always protected with the password. A copy anyone could read is never put in a book folder.',
  passwordGone: 'The book folder was turned off because this book no longer has a password. Nothing in the folder was deleted.',
  turnOff: 'Turn off the book folder',
  off: 'The book folder is turned off. This app has stopped saving copies there, and nothing in the folder was deleted or changed.',
  // Copies that could not be made.
  tooBig: 'This book is too big for a copy in the book folder yet (over 1 GB with its pictures and files). Nothing was saved there.',
  folderGone: 'The book folder isn’t there. Choose it again with Use a book folder I already have.',
  folderOther: 'The folder that was chosen is now the book folder for another book, so nothing was saved there.',
  // Another computer's copy.
  otherTitle: 'Another computer has a newer copy',
  usedTheirs: 'Their copy is now open here.',
  keptMine: 'Nothing was changed. Your book stays as it is.',
  useTheirsTitle: (title) => `Replace “${title}” on this computer with their copy?`,
  useTheirsDetail: 'Your book as it is now goes to the Trash for 30 days, so you can get it back. Their copy then opens here.',
  useTheirsKeys: 'This computer’s password could not open that copy. The password may have been changed on the other computer. Your book is as it was. Choose File, then Open, and type the password for that file.',
  notNewer: 'No other computer has a newer copy.',
  // The folder has been moved or renamed, or is gone. It is found again by the book's id in its marker, never by the old path.
  lostTitle: 'The book folder isn\'t where it was',
  looking: 'The book folder isn\'t where it was. Looking for it...',
  lookedWhere: 'This app looks beside where the folder was, in Documents, Desktop and Downloads, and in cloud storage folders such as OneDrive, Dropbox, Google Drive, iCloud Drive and Syncthing, up to two folders deep. It reads only the small note file in each folder and changes nothing.',
  paused: 'Copies are paused until the book folder is found again. Nothing has been changed or deleted.',
  foundOne: (folder) => `Found it here: ${folder}. Use this folder?`,
  foundMany: 'More than one folder here is this book’s. Choose the one to use. Nothing is chosen for you.',
  foundNone: 'The book folder wasn’t found in the places this app looks.',
  useIt: 'Use it',
  useThisOne: 'Use this one',
  chooseAnother: 'Choose another…',
  chooseMyself: 'Choose the folder myself…',
  lookAgain: 'Look again',
  notNowLost: 'Not now',
  lastWritten: (when) => `last written ${when}`,
  syncingSkipped: (count) => `${count} ${count === 1 ? 'folder was' : 'folders were'} still syncing, so ${count === 1 ? 'it was' : 'they were'} skipped. Look again when ${count === 1 ? 'it has' : 'they have'} finished.`,
  searchStopped: 'The search stopped after a while to keep the app quick, so it may not have looked everywhere.',
  movedNoMarker: 'That folder isn’t a book folder, so it can’t be this book’s.',
  movedOther: (title) => `That folder is the book folder for a different book${title ? ` (“${title}”)` : ''}, so it can’t be used for this one.`,
  usingNow: (folder) => `Using ${folder} now. Copies have started again.`,
  useThisFolder: (folder) => `Use this folder? ${folder}`,
  // Saving a copy of the project somewhere else.
  outsideTitle: 'Keep it outside the book folder?',
  outsideSave: 'Save it there anyway',
};

module.exports = { WORDS };
