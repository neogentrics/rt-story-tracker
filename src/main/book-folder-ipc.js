'use strict';
// What the Book folder window can ask for. The window asks and the app decides: the password is checked here, a folder is only used if
// it was chosen in the system's own dialog just now, and a copy of another computer's is only used after a yes that names it.
const { WORDS } = require('../shared/book-folder-words');
const { WORDS: DEVICE_WORDS } = require('./core/book-folder/device-files');
const { busyWhile, whileChoosing } = require('./busy');

function registerBookFolder({ handle, bookFolder, workspace, window, dialog }) {
  const busy = (work) => busyWhile(workspace, work);
  // The one folder the system's dialog gave, waiting for the person's yes. Nothing else can be turned on.
  let picked = null;

  const choose = async (title, properties) => {
    const space = workspace();
    const { canceled, filePaths } = await whileChoosing(space, () => dialog.showOpenDialog(window(), { title, properties }));
    return canceled || !filePaths?.[0] ? null : filePaths[0];
  };

  const secret = (input) => (typeof input?.password === 'string' ? input.password : '');

  // Whether the folder is still where it was is looked at each time, and a folder that isn't is not dropped or swapped.
  handle('bookFolder:status', async () => {
    const book = bookFolder();
    await book.checkFolder();
    return book.describe();
  });

  // A folder that has moved or been renamed is looked for by its book id, in the background, and only offered. Nothing changes until
  // the person says yes to one folder, which is checked again.
  handle('bookFolder:find', () => bookFolder().startSearch());
  handle('bookFolder:foundChoose', busy(async () => {
    const folder = await choose('Choose the book folder', ['openDirectory']);
    return folder ? bookFolder().chooseMoved({ folder }) : null;
  }));
  handle('bookFolder:foundUse', busy((input) => bookFolder().useFound({ folder: String(input?.folder ?? '') })));

  handle('bookFolder:makeNew', busy(async (input) => {
    const book = bookFolder();
    await book.prove(secret(input));
    const parent = await choose('Where should the book folder be kept?', ['openDirectory', 'createDirectory']);
    if (!parent) return null;
    return book.makeNew({ parent, password: secret(input), rtbookId: input?.rtbookId });
  }));

  // Looks only. What it finds is said in words, and the folder is used once the person says so.
  handle('bookFolder:pick', busy(async (input) => {
    const book = bookFolder();
    await book.prove(secret(input));
    const folder = await choose('Choose the book folder', ['openDirectory']);
    if (!folder) return null;
    const looked = await book.inspect({ folder });
    picked = looked.kind === 'book' || looked.kind === 'no_marker' ? { folder, kind: looked.kind } : null;
    return { kind: looked.kind, words: looked.words, found: looked.found, missing: looked.missing };
  }));

  handle('bookFolder:use', busy(async (input) => {
    if (!picked) throw new Error('Choose a folder first.');
    const { folder, kind } = picked;
    picked = null;
    return bookFolder().useExisting({ folder, makeHere: kind === 'no_marker' && input?.makeHere === true, password: secret(input), rtbookId: input?.rtbookId });
  }));

  handle('bookFolder:off', () => bookFolder().turnOff());
  handle('bookFolder:copyNow', busy(() => bookFolder().copyNow({ reason: 'asked' })));

  // Another computer's copies. Only what this computer is allowed to read is described.
  handle('bookFolder:others', async () => {
    const found = await bookFolder().others();
    return found.map(({ file, modifiedMs, ...rest }) => rest);
  });

  handle('bookFolder:choose', busy(async (input) => {
    const book = bookFolder();
    const deviceId = String(input?.deviceId ?? '');
    const choice = input?.choice;
    if (choice === 'keep_mine' || choice === 'keep_both') {
      const other = (await book.others()).find((item) => item.deviceId === deviceId);
      if (other?.state === 'ready') book.dismiss(other);
      return { words: WORDS.keptMine };
    }
    if (choice !== 'use_theirs') throw new Error('That isn’t one of the choices.');
    const opened = await book.useTheirs({
      deviceId,
      // The question names what is replaced, and nothing is replaced without a yes.
      confirm: async ({ title }) => {
        const { response } = await dialog.showMessageBox(window(), {
          type: 'question',
          buttons: [DEVICE_WORDS.useTheirs, 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          message: WORDS.useTheirsTitle(title),
          detail: WORDS.useTheirsDetail,
        });
        return response === 0;
      },
    });
    return opened ? { words: WORDS.usedTheirs, opened } : null;
  }));
}

module.exports = { registerBookFolder };
