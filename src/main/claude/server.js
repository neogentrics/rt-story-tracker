'use strict';
// The private channel Claude's helper (bridge.js) reaches the running app through: a named pipe on Windows, and a socket file elsewhere.
// Nothing listens on the network. It exists only while Connect Claude is on, and every call has to carry a key made when it started, which
// sits in a file only this person can read. As RT Markdown Reader's connector does.
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { respond } = require('./bridge');
const { ToolError } = require('./text');

const INFO_FILE = 'connector.json';
const MAX_LINE = 8 * 1024 * 1024;
// The longest a socket file's path can safely be. Macs allow about 104 characters.
const MAX_SOCKET = 100;
const FAILED = 'RT Story Tracker couldn’t do that.';

const nameFor = (dir) => crypto.createHash('sha256').update(dir.toLowerCase()).digest('hex').slice(0, 16);

// Where the channel is. Where the app's own folder makes too long a path for a socket, it goes in a new folder of its own, which only
// this person can open.
function endpointFor(dir, { platform = process.platform, temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-claude-')) } = {}) {
  if (platform === 'win32') return `\\\\.\\pipe\\rt-story-tracker-${nameFor(dir)}`;
  const plain = path.join(dir, 'connector.sock');
  return Buffer.byteLength(plain) <= MAX_SOCKET ? plain : path.join(temporary(), 'connector.sock');
}

class ConnectorServer {
  constructor({ dir, handle }) {
    this.dir = dir;
    this.handle = handle;
    this.server = null;
    this.endpoint = '';
    this.token = '';
    this.sockets = new Set();
    this.info = path.join(dir, INFO_FILE);
  }

  get running() {
    return Boolean(this.server);
  }

  async start() {
    if (this.server) return;
    fs.mkdirSync(this.dir, { recursive: true });
    this.token = crypto.randomBytes(32).toString('hex');
    this.endpoint = endpointFor(this.dir);
    // Left behind if the app stopped without tidying.
    if (process.platform !== 'win32') fs.rmSync(this.endpoint, { force: true });
    const server = net.createServer((socket) => this.serve(socket));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.endpoint, resolve);
    });
    server.removeAllListeners('error');
    server.on('error', () => {});
    if (process.platform !== 'win32') fs.chmodSync(this.endpoint, 0o600);
    fs.rmSync(this.info, { force: true });
    fs.writeFileSync(this.info, JSON.stringify({ endpoint: this.endpoint, token: this.token }), { mode: 0o600 });
    this.server = server;
  }

  // Stops at once: calls under way are cut off. Safe to call when it isn't running.
  stop() {
    const { server, endpoint } = this;
    if (!server) return;
    this.server = null;
    this.token = '';
    fs.rmSync(this.info, { force: true });
    for (const socket of this.sockets) socket.destroy();
    server.close();
    if (process.platform !== 'win32') {
      fs.rmSync(endpoint, { force: true });
      if (path.dirname(endpoint) !== this.dir) fs.rmSync(path.dirname(endpoint), { recursive: true, force: true });
    }
  }

  allowed(token) {
    const given = Buffer.from(String(token));
    const mine = Buffer.from(this.token);
    return mine.length > 0 && given.length === mine.length && crypto.timingSafeEqual(given, mine);
  }

  serve(socket) {
    let waiting = '';
    this.sockets.add(socket);
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('data', (chunk) => {
      waiting += chunk;
      if (waiting.length > MAX_LINE) {
        socket.destroy();
        return;
      }
      for (let at = waiting.indexOf('\n'); at >= 0; at = waiting.indexOf('\n')) {
        const line = waiting.slice(0, at);
        waiting = waiting.slice(at + 1);
        this.answer(socket, line);
      }
    });
  }

  async answer(socket, line) {
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      socket.destroy();
      return;
    }
    if (!this.allowed(request?.token)) {
      socket.destroy();
      return;
    }
    const said = (error) => (error instanceof ToolError ? error.message : FAILED);
    let reply;
    if (request.mcp !== undefined) {
      // The Windows helper passes on Claude's message whole, and writes out whatever comes back.
      reply = await respond(request.mcp, async (name, args) => {
        try {
          return await this.handle(name, args);
        } catch (error) {
          throw new Error(said(error));
        }
      });
    } else {
      try {
        reply = { id: request.id, result: await this.handle(request.method, request.params ?? {}) };
      } catch (error) {
        reply = { id: request.id, error: said(error) };
      }
    }
    if (!socket.destroyed) socket.write(`${JSON.stringify(reply)}\n`);
  }
}

module.exports = { ConnectorServer, INFO_FILE, endpointFor };
