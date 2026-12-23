'use strict';
// Update checks against this project's GitHub Releases, copied from RT Markdown Reader.
//  - Installed Windows app and Linux AppImage: the update downloads in the background, then "Restart to update".
//  - Mac (the app isn’t signed yet) and the Linux .deb and .rpm can’t replace themselves, so they’re told a new version exists
//    and given the download page.
const { app, net } = require('electron');
const { checkSystem } = require('./core/system-check/system-check');
const { safeLogger } = require('./safe-logger');

const OWNER = 'neogentrics';
const REPO = 'rt-story-tracker';
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases/latest`;
const FIRST_CHECK_MS = 8000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
// A check that has had no answer in this long says so, instead of leaving whoever asked waiting.
const CHECK_LIMIT_MS = 20000;

function canSelfUpdate() {
  if (process.platform === 'win32') return true;
  return process.platform === 'linux' && Boolean(process.env.APPIMAGE);
}

// The CI update test serves a newer build from this machine. Nothing but this machine is accepted.
function testFeed() {
  const feed = process.env.RTST_UPDATE_FEED;
  return feed && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(feed) ? feed : null;
}

function isNewer(version, current) {
  const parts = (value) => String(value).replace(/^v/, '').split('-')[0].split('.').map(Number);
  const [a, b] = [parts(version), parts(current)];
  for (let at = 0; at < 3; at += 1) {
    if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) > (b[at] ?? 0);
  }
  return false;
}

class Updater {
  constructor(onStatus, { system = () => checkSystem({ name: 'RT Story Tracker' }) } = {}) {
    this.onStatus = onStatus;
    // On a computer that isn't supported no update is offered or run; a check says why.
    this.system = system;
    this.status = { state: 'idle' };
    this.autoUpdater = null;
    this.running = false;
  }

  start() {
    if (!app.isPackaged || process.env.RTST_DISABLE_UPDATES) return;
    this.running = true;
    if (!this.system().ok) return;
    if (canSelfUpdate()) {
      ({ autoUpdater: this.autoUpdater } = require('electron-updater'));
      // The library's own logger writes to the console, which may be a closed pipe.
      this.autoUpdater.logger = safeLogger();
      this.autoUpdater.autoDownload = true;
      this.autoUpdater.autoInstallOnAppQuit = true;
      if (testFeed()) this.autoUpdater.setFeedURL({ provider: 'generic', url: testFeed() });
      this.watch(this.autoUpdater);
    }
    setTimeout(() => this.check(), FIRST_CHECK_MS);
    setInterval(() => this.check(), CHECK_EVERY_MS).unref();
  }

  // What the update library says as it goes. A failure is kept, so "Check for Updates" can say what went wrong later, and a failure
  // while an update was downloading is remembered as that, because the status card would otherwise go on saying it is downloading.
  watch(library) {
    library.on('update-available', (info) => this.emit({ state: 'downloading', version: info.version }));
    library.on('update-downloaded', (info) => {
      this.failedDownload = null;
      this.emit({ state: 'ready', version: info.version });
    });
    library.on('error', (error) => {
      this.lastError = error;
      if (this.status.state === 'downloading') this.failedDownload = { version: this.status.version, message: String(error?.message ?? error) };
    });
  }

  currentVersion() {
    return app.getVersion();
  }

  emit(status) {
    this.status = status;
    this.onStatus(status);
  }

  async check() {
    if (!this.running) return { state: 'off' };
    const system = this.system();
    if (!system.ok) return { state: 'unsupported', message: system.message };
    let timer;
    const tooLong = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ state: 'error', message: 'No answer came in time. Check your internet connection and try again.' }), CHECK_LIMIT_MS);
    });
    try {
      return await Promise.race([this.look(), tooLong]);
    } finally {
      clearTimeout(timer);
    }
  }

  async look() {
    try {
      if (this.autoUpdater) {
        // Read before asking again: asking starts the download over, which is the retry, and the failure it is a retry of is told once.
        const failed = this.failedDownload;
        const result = await this.autoUpdater.checkForUpdates();
        const latest = result?.updateInfo?.version;
        if (latest && isNewer(latest, this.currentVersion())) {
          if (this.status.state === 'ready') return this.status;
          if (failed) {
            this.failedDownload = null;
            return { state: 'error', message: `Version ${failed.version} couldn’t be downloaded: ${failed.message}\n\nThe app is trying again in the background.` };
          }
          return { state: 'downloading', version: latest };
        }
        return { state: 'current' };
      }
      const response = await net.fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': `RTStoryTracker/${app.getVersion()}` },
      });
      if (response.status === 404) return { state: 'current' };
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
      const release = await response.json();
      if (!isNewer(release.tag_name, app.getVersion())) return { state: 'current' };
      const status = {
        state: 'available',
        version: String(release.tag_name).replace(/^v/, ''),
        url: release.html_url ?? RELEASES_URL,
      };
      this.emit(status);
      return status;
    } catch (error) {
      return { state: 'error', message: error.message };
    }
  }

  installNow() {
    if (!this.autoUpdater || this.status.state !== 'ready') return false;
    if (this.restarting) return true;
    this.restarting = true;
    // Quit first, so anything the app does on its way out is done; the installer starts only once it has quit.
    // quitAndInstall() on its own starts the installer straight away, and the installer closes a running app.
    app.prependOnceListener('quit', () => {
      app.releaseSingleInstanceLock();
      this.autoUpdater.quitAndInstall(true, true);
    });
    setImmediate(() => app.quit());
    return true;
  }
}

module.exports = { CHECK_LIMIT_MS, Updater, isNewer };
