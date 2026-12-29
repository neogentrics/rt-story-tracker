'use strict';
// What the window can ask about turning a recording into text.

function registerTranscribe({ handle, transcriber, keep, dialog, shell, window }) {
  const choose = async (box, safe) => (await dialog.showMessageBox(window(), { noLink: true, defaultId: safe, cancelId: safe, ...box })).response;
  const send = (channel, data) => window()?.webContents.send(channel, data);

  handle('speech:status', () => transcriber().status());
  // Cancel is the button chosen by Enter and Escape, so nothing is downloaded, or agreed to, by accident.
  handle('speech:install', (id) => transcriber().install(String(id), {
    ask: (terms) => choose({ type: 'question', ...terms }, terms.buttons.length - 1),
    openLicence: (url) => shell.openExternal(url),
    onProgress: (status) => send('speech:download', status),
  }));
  handle('speech:cancelDownload', (id) => transcriber().cancelDownload(String(id)));
  handle('speech:remove', async (id) => ((await choose({
    type: 'question',
    title: 'Turn recordings into text',
    message: 'Remove this speech model?',
    detail: 'This frees the space it uses. You can download it again at any time.',
    buttons: ['Remove', 'Cancel'],
  }, 1)) === 0 ? transcriber().remove(String(id)) : transcriber().status()));
  handle('speech:begin', (input) => transcriber().begin(input ?? {}));
  handle('speech:sound', (input) => transcriber().sound(input?.id, input?.at, input?.piece));
  handle('speech:run', (id) => transcriber().run(id, (part) => send('speech:heard', { id, ...part })));
  handle('speech:stop', () => transcriber().stop());
  handle('speech:keep', keep);
}

module.exports = { registerTranscribe };
