'use strict';
// Work on the open project, and the waiting inside it for the author to choose a file or a folder. The project isn't locked from
// under work. While the author is still choosing, nothing is being done to the project, so it can lock then.

// While this runs the project can't be locked from under it.
function busyWhile(workspace, work) {
  return async (...args) => {
    const space = workspace();
    space.busy += 1;
    try {
      return await work(...args);
    } finally {
      space.busy -= 1;
    }
  };
}

// Only inside work counted by busyWhile. `ask` shows the system's dialog. If the project locked or closed while it was up, the answer
// counts as cancelled, so what was asked for is never done later, to a project opened since.
async function whileChoosing(space, ask) {
  const { project } = space;
  space.busy -= 1;
  try {
    const answer = await ask();
    return space.project === project ? answer : { canceled: true, filePaths: [] };
  } finally {
    space.busy += 1;
  }
}

module.exports = { busyWhile, whileChoosing };
