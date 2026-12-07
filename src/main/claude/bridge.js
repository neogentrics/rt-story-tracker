'use strict';
// The helper Claude Desktop and Claude Code start to reach RT Story Tracker. It speaks MCP (JSON-RPC, one message per line) on standard
// input and output, and passes each tool call to the running app, which decides everything: see server.js and tools.js. It runs as plain
// Node, from this app's own program with ELECTRON_RUN_AS_NODE, so it mustn't use Electron or anything but Node.
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const readline = require('node:readline');

const NAME = 'rt-story-tracker';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const NOT_RUNNING = 'RT Story Tracker isn’t reachable. Ask the writer to open the app and turn on Connect Claude, in Preferences under AI and Claude.';

const string = (description) => ({ type: 'string', description });
const chapterId = string('The chapter’s id, as get_project or search gives it.');
const recordId = string('The record’s id, as list_records or search gives it.');
const oldText = string('The words to replace, copied exactly from the text. They must appear there only once. Paragraphs are separated by a blank line. Empty only where the whole text is empty.');
const newText = string('The words to put in their place. A blank line starts a new paragraph.');
const reason = string('A short reason, shown to the writer.');
const field = string('The field’s name as get_record gives it, or “name” for the record’s name, or “notes” for its notes.');
const value = { description: 'The new value for a field or the name: text, a number, true or false, a date as YYYY-MM-DD, a story date written as get_record’s written_like shows, one of the choices, or a list (of choices, of record ids for a link, or of series and book names). Not used for notes.' };

const object = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const reads = { readOnlyHint: true };
const adds = { readOnlyHint: false, destructiveHint: false };
const edits = { readOnlyHint: false, destructiveHint: true };

const TOOLS = [
  { name: 'get_project', description: 'The project that’s open in RT Story Tracker: what you may do in it, its books and chapters with their ids, and its kinds of record. Start here.', inputSchema: object({}), annotations: reads },
  { name: 'read_chapter', description: 'A chapter’s saved text.', inputSchema: object({ chapter_id: chapterId }, ['chapter_id']), annotations: reads },
  { name: 'search', description: 'Search the open project’s chapters and records for words or a phrase.', inputSchema: object({ query: string('The words to look for.') }, ['query']), annotations: reads },
  { name: 'list_records', description: 'The records (characters, places and so on) in the open project, by kind, with each kind’s fields.', inputSchema: object({ kind_id: string('Only this kind. Leave out for all.') }), annotations: reads },
  { name: 'get_record', description: 'One record: its fields, notes, what links to it, and its frozen revisions.', inputSchema: object({ record_id: recordId }, ['record_id']), annotations: reads },
  { name: 'get_revision', description: 'A frozen revision of a record, as it was. Frozen revisions can never be changed.', inputSchema: object({ record_id: recordId, revision: { type: 'integer', description: 'The revision’s number.' } }, ['record_id', 'revision']), annotations: reads },
  { name: 'suggest_chapter_edit', description: 'Suggest a change to a chapter. It waits in a list in the app until the writer accepts or rejects it; you don’t wait for the answer.', inputSchema: object({ chapter_id: chapterId, old_text: oldText, new_text: newText, reason }, ['chapter_id', 'old_text', 'new_text']), annotations: adds },
  { name: 'suggest_record_edit', description: 'Suggest a change to one part of a record. It waits in a list until the writer accepts or rejects it. For notes give old_text and new_text; for a field or the name give value.', inputSchema: object({ record_id: recordId, field, value, old_text: oldText, new_text: newText, reason }, ['record_id', 'field']), annotations: adds },
  { name: 'edit_chapter', description: 'Change words in a chapter yourself. Only where the writer chose Read and write. The chapter as it was is kept, and the writer can put it back.', inputSchema: object({ chapter_id: chapterId, old_text: oldText, new_text: newText, reason }, ['chapter_id', 'old_text', 'new_text']), annotations: edits },
  { name: 'edit_record', description: 'Change one part of a record yourself. Only where the writer chose Read and write. A record under canon lock gets a suggestion instead. For notes give old_text and new_text; for a field or the name give value.', inputSchema: object({ record_id: recordId, field, value, old_text: oldText, new_text: newText, reason }, ['record_id', 'field']), annotations: edits },
  { name: 'add_chapter', description: 'Add a new chapter at the end of a book or a part. Only where the writer chose Read and write.', inputSchema: object({ book_id: string('The id of a book or a part, as get_project gives it.'), title: string('The chapter’s title.'), text: string('Its text. A blank line starts a new paragraph.'), reason }, ['book_id', 'title']), annotations: adds },
  { name: 'add_record', description: 'Add a new record of a kind the project has. Only where the writer chose Read and write.', inputSchema: object({ kind_id: string('The kind’s id, as get_project gives it.'), name: string('The record’s name.'), fields: { type: 'object', description: 'Field names with their values.' }, notes: string('Notes. A blank line starts a new paragraph.'), reason }, ['kind_id', 'name']), annotations: adds },
];

function version() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
}

// One short connection for each call. The key is read each time, because it changes whenever the connector starts.
function askApp(dir, method, params) {
  return new Promise((resolve, reject) => {
    let info;
    try {
      info = JSON.parse(fs.readFileSync(path.join(dir, 'connector.json'), 'utf8'));
    } catch {
      reject(new Error(NOT_RUNNING));
      return;
    }
    let waiting = '';
    let settled = false;
    let socket = null;
    const finish = (settle, answer) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      settle(answer);
    };
    socket = net.connect(info.endpoint, () => socket.write(`${JSON.stringify({ token: info.token, id: 1, method, params })}\n`));
    socket.setEncoding('utf8');
    socket.on('error', () => finish(reject, new Error(NOT_RUNNING)));
    socket.on('close', () => finish(reject, new Error(NOT_RUNNING)));
    socket.on('data', (chunk) => {
      waiting += chunk;
      const at = waiting.indexOf('\n');
      if (at < 0) return;
      let reply;
      try {
        reply = JSON.parse(waiting.slice(0, at));
      } catch {
        finish(reject, new Error(NOT_RUNNING));
        return;
      }
      if (reply.error) finish(reject, new Error(reply.error));
      else finish(resolve, reply.result);
    });
  });
}

// The answer to one JSON-RPC message, or null where none is owed.
async function respond(message, ask) {
  const { id, method, params } = message ?? {};
  if (id === undefined || id === null) return null;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[1],
        capabilities: { tools: {} },
        serverInfo: { name: NAME, title: 'RT Story Tracker', version: version() },
        instructions: 'Works with the one project that’s open in RT Story Tracker, only as far as the writer allows. Call get_project first. The writer’s words are theirs: suggest rather than change unless asked to change them.',
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call':
      try {
        if (!TOOLS.some((tool) => tool.name === params?.name)) throw new Error('Unknown tool.');
        const result = await ask(params.name, params.arguments ?? {});
        return ok({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
      } catch (error) {
        return ok({ content: [{ type: 'text', text: error.message }], isError: true });
      }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
  }
}

function main() {
  const at = process.argv.indexOf('--dir');
  const dir = at > 0 ? process.argv[at + 1] : '';
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let busy = 0;
  let ended = false;
  const leaveWhenDone = () => {
    if (ended && busy === 0) process.stdout.write('', () => process.exit(0));
  };
  lines.on('line', async (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    busy += 1;
    const reply = await respond(message, (name, args) => askApp(dir, name, args));
    if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
    busy -= 1;
    leaveWhenDone();
  });
  lines.on('close', () => {
    ended = true;
    leaveWhenDone();
  });
}

if (require.main === module) main();

module.exports = { NAME, NOT_RUNNING, PROTOCOLS, TOOLS, askApp, respond };
