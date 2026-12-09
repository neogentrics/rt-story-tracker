'use strict';
// Proves that smart search's process starts and answers in whatever build is running, installed or not, without the 135 MB model. It
// starts the real process in its test mode, which hashes words into vectors, and asks for two. The model itself and ONNX Runtime
// load only when real text is first read, by the same engine and files the voices prove in engine-check.js. Resolves to 'ready', or
// to what went wrong.
function checkSmart({ fork, worker, timeout = 60000 }) {
  return new Promise((resolve) => {
    let child = null;
    const done = (answer) => {
      clearTimeout(timer);
      try {
        child?.kill();
      } catch {
        // Already gone.
      }
      child = null;
      resolve(answer);
    };
    const timer = setTimeout(() => done('the smart search process didn’t answer'), timeout);
    try {
      child = fork(worker);
      child.on('message', (reply) => {
        if (reply.type === 'ready') child.postMessage({ type: 'embed', id: 1, texts: ['a river', 'a harbour'], kind: 'passage' });
        else if (reply.type === 'failed') done(`it failed: ${reply.error}`);
        else if (reply.type === 'error') done(`it failed: ${reply.error}`);
        else if (reply.type === 'done') done(reply.vectors?.length === 2 && reply.vectors[0].length > 0 ? 'ready' : 'it gave no vectors');
      });
      child.on('exit', (code) => {
        if (child) done(`the smart search process stopped (${code})`);
      });
      child.postMessage({ type: 'init', dir: '', fake: true });
    } catch (error) {
      done(`the smart search process couldn’t start: ${error.message}`);
    }
  });
}

module.exports = { checkSmart };
