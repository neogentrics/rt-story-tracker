'use strict';
// What Export for RT Press says to the author, in one place so the window and the tests use the same sentences. The words for a
// refused password (empty, wrong) come from the shared book-file piece, which gives them to the window as the error.

const WORDS = {
  ask: 'Protect this file with a password?',
  askNote: (title) => `RT Press opens this file to set “${title}” for print.`,
  protectButton: 'Protect it with a password',
  protectNote: 'The file is sealed, so nothing in it can be read without the password. RT Press will ask for this password.',
  plainButton: 'Don’t protect it',
  plainNote: 'Anyone who has this file can read the book. Keep it out of synced folders and delete it when you are done.',
  passwordTitle: 'Choose a password for this file',
  passwordLabel: 'Password',
  againLabel: 'The same again',
  passwordNotes: [
    'RT Press will ask for this password when it opens the file. A forgotten password can’t be recovered: nobody can open the file without it, not even us.',
    'The password can be the same as the book’s password, but it doesn’t have to be.',
  ],
  mismatch: 'Those two passwords don’t match.',
  saveButton: 'Save the protected file…',
  sealing: 'Sealing the file…',
  // After the file is saved.
  savedPlain: (title, file) => `Saved “${title}” for RT Press to ${file}. Anyone who has this file can read the book. Keep it out of synced folders and delete it when you are done. RT Press deletes the file once it has the book.`,
  savedProtected: (title, file) => `Saved “${title}” for RT Press to ${file}, protected with a password. RT Press will ask for this password. A forgotten password can’t be recovered.`,
};

module.exports = { WORDS };
