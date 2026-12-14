'use strict';
// What the first-start window can ask for. The window asks and the app decides: a folder is only read if it was chosen in the system's
// own dialog just now, files are only moved after a yes the window sends only when the button is pressed, and a copy of the book comes
// in the way File, Open brings one in.
const { WORDS: START_WORDS } = require('./core/book-folder/first-start');

function registerFirstStart({ handle, firstStart, window, dialog, bring }) {
  handle('firstStart:status', () => firstStart().status());
  handle('firstStart:again', () => firstStart().again());
  handle('firstStart:answer', (input) => firstStart().reply(input?.answer));
  handle('firstStart:offer', () => firstStart().keepOffer());

  // The system's folder window, then a look at what is in the folder. Nothing is changed.
  handle('firstStart:choose', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(window(), { title: START_WORDS.where, properties: ['openDirectory'] });
    if (canceled || !filePaths?.[0]) return null;
    return firstStart().inspect(filePaths[0]);
  });

  handle('firstStart:plan', async (input) => {
    const { show, left } = await firstStart().plan(input?.kinds);
    return { show, left };
  });
  handle('firstStart:sort', (input) => firstStart().sort({ kinds: input?.kinds, confirmed: input?.confirmed }));

  handle('firstStart:bring', async (input) => bring(await firstStart().copyFile(String(input?.deviceId ?? ''))));
}

module.exports = { registerFirstStart };
