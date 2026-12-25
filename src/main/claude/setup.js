'use strict';
// Adding the connector to Claude Desktop and Claude Code, and taking it out again. Claude Desktop keeps a settings file, which is added
// to with everything else in it left as it was, after a copy of it is kept beside it. Claude Code has its own command for this.
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
const { writeFileSafely } = require('../storage/keys');
const { NAME } = require('./bridge');
const { PERL_SCRIPT, SCRIPT } = require('./helper');
const { ToolError } = require('./text');

const BACKUP = '.before-rt-story-tracker';
const UNREADABLE = 'Claude Desktop’s settings file couldn’t be read, so it was left alone.';
const NO_DESKTOP = 'Claude Desktop doesn’t seem to be installed.';
const NO_CODE = 'Claude Code wasn’t found on this computer.';

// Perl with its socket part, which Linux and macOS come with, or '' where it isn't there.
const PERL = '/usr/bin/perl';
function findPerl({ platform = process.platform, spawnSync = childProcess.spawnSync } = {}) {
  if (platform === 'win32') return '';
  const tried = spawnSync(PERL, ['-Mstrict', '-Mwarnings', '-MIO::Socket::UNIX', '-e', '1'], { stdio: 'ignore', timeout: 5000 });
  return tried.status === 0 ? PERL : '';
}

// How Claude starts the helper: a script run by Windows PowerShell (relay.ps1) or, elsewhere, by Perl (relay.pl), so that no copy of
// this app's program runs while the app is closed. A computer without that Perl gets this app's own program, run as plain Node.
function serverEntry({ exe, bridge, dir, platform = process.platform, env = process.env, perl = '' }) {
  if (platform !== 'win32') {
    if (perl) return { command: perl, args: [path.posix.join(dir, PERL_SCRIPT), dir], env: {} };
    return { command: exe, args: [bridge, '--dir', dir], env: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  const command = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return { command, args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.win32.join(dir, SCRIPT), '-Dir', dir], env: {} };
}

// An entry that runs the app's own program, as this app wrote before it had a helper of its own for the computer.
const isOldEntry = (entry) => Boolean(entry?.env?.ELECTRON_RUN_AS_NODE) && /bridge\.js$/.test(String(entry.args?.[0] ?? ''));

const hasOldEntry = (files) => files.some((file) => {
  try {
    return isOldEntry(settingsIn(textOf(file)).mcpServers?.[NAME]);
  } catch {
    return false;
  }
});

// Whether this copy stays where it is, so Claude can be told where to find it. `why` says what to do about it if not.
function installable({ packaged, fromSource = false, portable, appImage, execPath, platform }) {
  if (!packaged) return fromSource ? { ok: true } : { ok: false, why: 'This copy is running from its source. Install the app to connect Claude.' };
  if (portable) return { ok: false, why: 'This is a portable copy, which can be moved at any time, so Claude couldn’t be relied on to find it. Install the app to connect Claude.' };
  if (appImage) return { ok: false, why: 'An AppImage runs from a new place each time, so Claude couldn’t find it again. Install the .deb package to connect Claude.' };
  if (platform === 'darwin' && /^\/Volumes\/|\/AppTranslocation\//.test(execPath)) return { ok: false, why: 'Move RT Story Tracker to your Applications folder and open it from there, then connect Claude.' };
  return { ok: true };
}

// The Claude Desktop folders that are there, as it can be installed more than one way.
function desktopFiles({ env = process.env, platform = process.platform, home, exists = fs.existsSync, override = '' }) {
  if (override) return [override];
  const folders = [];
  if (platform === 'win32') {
    if (env.APPDATA) folders.push(path.join(env.APPDATA, 'Claude'));
    // The Microsoft Store's copy.
    if (env.LOCALAPPDATA) folders.push(path.join(env.LOCALAPPDATA, 'Packages', 'Claude_pzs8sxrjxfjjc', 'LocalCache', 'Roaming', 'Claude'));
  } else if (platform === 'darwin') folders.push(path.join(home, 'Library', 'Application Support', 'Claude'));
  else folders.push(path.join(home, '.config', 'Claude'));
  return folders.filter((folder) => exists(folder)).map((folder) => path.join(folder, 'claude_desktop_config.json'));
}

const textOf = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw new ToolError(UNREADABLE);
  }
};

function settingsIn(text) {
  const bare = text.replace(/^﻿/, '');
  if (!bare.trim()) return {};
  let found;
  try {
    found = JSON.parse(bare);
  } catch {
    throw new ToolError(UNREADABLE);
  }
  if (!found || typeof found !== 'object' || Array.isArray(found)) throw new ToolError(UNREADABLE);
  if (found.mcpServers !== undefined && (!found.mcpServers || typeof found.mcpServers !== 'object' || Array.isArray(found.mcpServers))) throw new ToolError(UNREADABLE);
  return found;
}

// The settings with the connector in, or with it taken out when `entry` is null. Null where nothing would change.
function changedSettings(text, entry) {
  const settings = settingsIn(text);
  const servers = { ...settings.mcpServers };
  const had = servers[NAME];
  if (!entry && had === undefined) return null;
  if (entry && JSON.stringify(had) === JSON.stringify(entry)) return null;
  if (entry) servers[NAME] = entry;
  else delete servers[NAME];
  return `${JSON.stringify({ ...settings, mcpServers: servers }, null, 2)}\n`;
}

// Every file is read and checked before any is written, so one that can't be read leaves them all as they were.
function writeDesktop(files, entry) {
  const planned = files.map((file) => {
    const text = textOf(file);
    return { file, text, next: changedSettings(text, entry) };
  });
  for (const { file, text, next } of planned) {
    if (next === null) continue;
    if (text) fs.writeFileSync(`${file}${BACKUP}`, text);
    writeFileSafely(file, next);
  }
}

function addToDesktop(files, entry) {
  if (!files.length) throw new ToolError(NO_DESKTOP);
  writeDesktop(files, entry);
}

const removeFromDesktop = (files) => writeDesktop(files, null);

const inDesktop = (files) => files.some((file) => {
  try {
    return Boolean(settingsIn(textOf(file)).mcpServers?.[NAME]);
  } catch {
    return false;
  }
});

// The Claude Code program, looked for where its installers put it: an app started from the desktop may not have those on its PATH.
function findClaudeCode({ env = process.env, platform = process.platform, home, exists = fs.existsSync, override = '' }) {
  if (override) return exists(override) ? override : null;
  const names = platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  const folders = [
    join(home, '.local', 'bin'),
    join(home, '.claude', 'local'),
    ...(platform === 'win32' ? [env.APPDATA && join(env.APPDATA, 'npm')] : ['/opt/homebrew/bin', '/usr/local/bin', join(home, '.npm-global', 'bin')]),
    ...String(env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':'),
  ];
  for (const folder of folders) {
    if (!folder) continue;
    for (const name of names) {
      const full = join(folder, name);
      if (exists(full)) return full;
    }
  }
  return null;
}

// A .cmd can only be run through the shell, so its arguments are quoted. None of them come from a project.
function launch(spawn, bin, args) {
  const env = { ...process.env };
  // Set if this app was started from inside Claude Code, or as plain Node.
  delete env.CLAUDECODE;
  delete env.ELECTRON_RUN_AS_NODE;
  const options = { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env, timeout: 60000 };
  if (/\.(cmd|bat)$/i.test(bin)) return spawn(`"${bin}"`, args.map((arg) => `"${arg}"`), { ...options, shell: true });
  return spawn(bin, args, options);
}

function run(spawn, bin, args) {
  return new Promise((resolve) => {
    let said = '';
    let child;
    try {
      child = launch(spawn, bin, args);
    } catch (error) {
      resolve({ code: 1, said: error.message });
      return;
    }
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk) => { said = (said + chunk).slice(-2000); });
    child.on('error', (error) => resolve({ code: 1, said: error.message }));
    child.on('close', (code) => resolve({ code, said }));
  });
}

// For this person, replacing any earlier entry.
async function addToCode({ spawn, bin, entry }) {
  if (!bin) throw new ToolError(NO_CODE);
  await run(spawn, bin, ['mcp', 'remove', '--scope', 'user', NAME]);
  const env = Object.entries(entry.env).flatMap(([key, value]) => ['-e', `${key}=${value}`]);
  const { code, said } = await run(spawn, bin, ['mcp', 'add', '--scope', 'user', NAME, ...env, '--', entry.command, ...entry.args]);
  if (code !== 0) throw new ToolError(`Claude Code couldn’t add the connector. ${said.trim().slice(0, 300)}`.trim());
}

async function removeFromCode({ spawn, bin }) {
  if (!bin) throw new ToolError(`${NO_CODE} If it’s still there, run: claude mcp remove --scope user ${NAME}`);
  const { code, said } = await run(spawn, bin, ['mcp', 'remove', '--scope', 'user', NAME]);
  // Taken out already, by hand, is as good as taken out now.
  if (code !== 0 && !/no .*(server|mcp).*found|not found/i.test(said)) throw new ToolError(`Claude Code couldn’t remove the connector. ${said.trim().slice(0, 300)}`.trim());
}

module.exports = { BACKUP, addToCode, addToDesktop, changedSettings, desktopFiles, findClaudeCode, findPerl, hasOldEntry, inDesktop, installable, isOldEntry, removeFromCode, removeFromDesktop, serverEntry };
