'use strict';
// Send to RT Press: one finished book, whole, to be set up for KDP, Lulu or another printer. The questions come first (what goes,
// in what order, which pages, and only if the author chooses, the size and paper), then the book is built as a plain .rtbook with
// what was chosen in it, and handed over by the way that fits (./linking.js). A project with a password is refused first, before
// anything is asked or built. Nothing is sent unless the author said yes in the window, which is the only place this is called from.
const { rtbookFile } = require('./export/rtbook');
const { recordSent } = require('./catalog');

const REASONS = ['not_installed', 'not_linked'];

function today(now = new Date()) {
  const part = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`;
}

// A refusal that the window can say in plain words and offer a way out of comes back as an answer; anything else is a real error.
async function sendToPress(workspace, linking, input, { now = new Date() } = {}) {
  const id = String(input?.id ?? '');
  const { data, title } = rtbookFile(workspace, id, { send: input?.send });
  let result;
  try {
    result = await linking.sendToPress({ data, title });
  } catch (error) {
    if (REASONS.includes(error?.code)) return { sent: false, reason: error.code, message: error.message };
    throw error;
  }
  // The person said "Not now" over the link, so nothing was sent and nothing is written down.
  if (result.opened === false) return { sent: false, reason: 'declined', message: 'RT Press didn’t open the book. Nothing was sent.' };
  try {
    recordSent(workspace, { projectId: workspace.project.id, bookId: id, to: 'RT Press', day: today(now), how: result.how, opened: result.opened });
  } catch {
    // The book is there, so a note that couldn't be written is no reason to say the send failed.
  }
  return { sent: true, how: result.how, opened: result.opened };
}

module.exports = { sendToPress, today };
