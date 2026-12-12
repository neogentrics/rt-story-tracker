'use strict';
// Link all, in this app: which apps it offers, asking once, opening each unlinked app in turn and linking it, and that a link
// outlives an update. Another app is played by a second AppLink, so the real wire format is used. The apps here are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppLink } = require('../src/main/app-link');
const { writeInstalled } = require('../src/main/installed');
const { Inbox } = require('../src/main/inbox');
const { Linking } = require('../src/main/linking');
const { Workspace } = require('../src/main/workspace');
const { Library } = require('../src/main/storage/library');
const { WORDS } = require('../src/main/core/link-all/link-all');
const { cleanSettings } = require('../src/shared/themes');

const fakeVault = () => ({
  available: () => true,
  seal: (text) => Buffer.from([...Buffer.from(text)].map((byte) => byte ^ 0x5a)),
  open: (data) => Buffer.from([...data].map((byte) => byte ^ 0x5a)).toString(),
});

const NAMES = { 'rt-markdown-reader': 'RT Markdown Reader', 'rt-press': 'RT Press', 'rt-audio-studio': 'RT Audio Studio' };

function setUp(t, { on = true, mayOffer = true, version = '3.15.5', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-linkall-')), keep = false, startApp, linkAllWait } = {}) {
  const root = path.join(dir, 'library');
  const folder = path.join(dir, 'shared');
  const tempDir = path.join(dir, 'temp');
  fs.mkdirSync(tempDir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'programs'), { recursive: true });
  const workspace = new Workspace(new Library(root));
  const settingsFile = path.join(dir, 'settings.json');
  const saved = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : { appLink: on };
  const settings = { values: cleanSettings(saved), save(changes) { this.values = cleanSettings({ ...this.values, ...changes }); fs.writeFileSync(settingsFile, JSON.stringify(this.values)); return this.values; } };
  const previous = process.env.NMR_LINK_DIR;
  process.env.NMR_LINK_DIR = folder;
  const steps = [];
  const linking = new Linking({
    workspace, settings, vault: fakeVault(), inbox: new Inbox({ onChange: () => {} }), root, tempDir, home: dir, dataDir: dir, version,
    mayOfferLinkAll: mayOffer, onLinkAll: (step) => steps.push(step), ...(linkAllWait ? { linkAllWait } : {}), ...(startApp ? { startApp: (entry, options) => startApp(entry, space, options) } : {}),
  });
  const peers = new Map();
  const space = { dir, folder, root, settings, linking, steps, peers };
  // An app on this computer. `running` has it answering; otherwise it's only in the installed list, and starting it (by `startApp`) brings it up.
  space.install = (id, { running = false, version: theirs = '3.9.0', protocol = 1, minProtocol = 1, ask = async () => true } = {}) => {
    const launch = path.join(dir, 'programs', id);
    fs.writeFileSync(launch, '#!/bin/sh\n', { mode: 0o755 });
    writeInstalled(folder, { id, name: NAMES[id], version: theirs, launch });
    // An app on another protocol can only be in the installed list, since a running one here always speaks this app's.
    if (protocol !== 1) fs.writeFileSync(path.join(folder, 'installed', `${id}.json`), JSON.stringify({ id, name: NAMES[id], version: theirs, launch, protocol, minProtocol }));
    const theirLinks = path.join(dir, `${id}-links.json`);
    const start = async () => {
      fs.mkdirSync(path.join(dir, id), { recursive: true });
      const app = new AppLink({
        folder, dataDir: path.join(dir, id), version: theirs, id, name: NAMES[id],
        // The other app's side of a link is kept in a file, so it outlives the app being started again.
        load: () => (fs.existsSync(theirLinks) ? JSON.parse(fs.readFileSync(theirLinks, 'utf8')) : {}),
        save: (value) => fs.writeFileSync(theirLinks, JSON.stringify(value)),
        ask, open: async () => {},
      });
      await app.start();
      peers.set(id, app);
      return app;
    };
    space.start = space.start ?? {};
    space.start[id] = start;
    return running ? start() : null;
  };
  t.after(async () => {
    for (const peer of peers.values()) await peer.stop();
    await linking.close();
    workspace.closeProject();
    if (previous === undefined) delete process.env.NMR_LINK_DIR;
    else process.env.NMR_LINK_DIR = previous;
    if (!keep) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  return space;
}

test('only apps that are here, unlinked and able to link are offered, and an app that needs an update is named instead', async (t) => {
  const space = setUp(t);
  await space.linking.apply();
  await space.install('rt-markdown-reader', { running: true });
  await space.install('rt-press');
  await space.install('rt-audio-studio', { protocol: 2, minProtocol: 2 });
  const { linkAll } = await space.linking.status();
  assert.deepEqual(linkAll.list.map((app) => app.id), ['rt-markdown-reader', 'rt-press']);
  assert.deepEqual(linkAll.needUpdate.map((app) => app.id), ['rt-audio-studio']);
  assert.equal(linkAll.turnsOn, false);
  // Not installed is not offered, and neither is this app itself.
  assert.ok(!linkAll.list.some((app) => ['recon-browser', 'rt-story-tracker'].includes(app.id)));
});

test('it asks once, and a no is remembered across a restart, with the button still there', async (t) => {
  const space = setUp(t, { keep: true });
  await space.install('rt-press');
  let offer = await space.linking.linkAllOffer();
  assert.equal(offer.offer, true);
  assert.deepEqual(offer.list.map((app) => app.name), ['RT Press']);
  assert.equal(space.linking.answerLinkAll('no'), 'no');
  assert.equal((await space.linking.linkAllOffer()).offer, false);
  // A new run of the app, on the same settings.
  await space.linking.close();
  const again = setUp(t, { dir: space.dir, keep: false });
  assert.equal(again.settings.values.linkAll, 'no');
  assert.equal((await again.linking.linkAllOffer()).offer, false, 'never asked again');
  assert.equal((await again.linking.status()).linkAll.list.length, 1, 'the panel’s button still has something to offer');
});

test('it is not asked where nobody is there, and not when there is nothing to link', async (t) => {
  const quiet = setUp(t, { mayOffer: false });
  await quiet.install('rt-press');
  assert.equal((await quiet.linking.linkAllOffer()).offer, false);
  const empty = setUp(t);
  assert.equal((await empty.linking.linkAllOffer()).offer, false);
});

test('yes opens each app that isn’t running, in turn, asks it, and links them all, turning App Link on if it was off', async (t) => {
  const space = setUp(t, { on: false, startApp: (entry, self) => self.start[entry.id]() });
  await space.install('rt-markdown-reader', { running: false });
  await space.install('rt-press', { running: false });
  assert.equal((await space.linking.status()).linkAll.turnsOn, true);
  const done = await space.linking.linkAll();
  assert.deepEqual(done.results.map((one) => [one.id, one.result]), [['rt-markdown-reader', 'linked'], ['rt-press', 'linked']]);
  assert.equal(space.settings.values.appLink, true);
  assert.equal(space.settings.values.linkAll, 'yes', 'answered by doing it');
  const rows = (await space.linking.status()).apps;
  for (const id of ['rt-markdown-reader', 'rt-press']) assert.equal(rows.find((row) => row.id === id).linked, true, id);
  // One at a time, in order: each app is opened and asked before the next is opened.
  const order = space.steps.filter((step) => ['opening', 'asking'].includes(step.step)).map((step) => `${step.step} ${step.id}`);
  assert.deepEqual(order, ['opening rt-markdown-reader', 'asking rt-markdown-reader', 'opening rt-press', 'asking rt-press']);
  assert.match(space.steps.find((step) => step.step === 'asking').text, /Click Link in RT Markdown Reader/);
  assert.equal((await space.linking.status()).linkAll.list.length, 0);
});

test('Link all starts each app with --link-all and this app’s id, so an app with App Link off can ask to link', async (t) => {
  const given = [];
  const space = setUp(t, { startApp: (entry, self, options) => { given.push([entry.id, options]); return self.start[entry.id](); } });
  await space.linking.apply();
  await space.install('rt-press', { running: false });
  await space.linking.linkAll();
  assert.deepEqual(given, [['rt-press', { linkAll: 'rt-story-tracker' }]]);
});

test('a no in one app is in the done list and the next app is still asked', async (t) => {
  const space = setUp(t);
  await space.linking.apply();
  await space.install('rt-markdown-reader', { running: true, ask: async () => false });
  await space.install('rt-press', { running: true });
  const { results } = await space.linking.linkAll();
  assert.deepEqual(results.map((one) => one.result), ['declined', 'linked']);
  assert.equal(WORDS.declined('RT Markdown Reader'), 'RT Markdown Reader wasn’t linked: you chose not to.');
  const rows = (await space.linking.status()).apps;
  assert.equal(rows.find((row) => row.id === 'rt-markdown-reader').linked, false);
  assert.equal(rows.find((row) => row.id === 'rt-press').linked, true);
});

test('an app that never comes up is reported, the next one still goes ahead, and nothing but the suite’s own apps is ever started', async (t) => {
  const started = [];
  const space = setUp(t, { startApp: (entry, self) => { started.push(entry.id); return entry.id === 'rt-press' ? self.start[entry.id]() : undefined; }, linkAllWait: { startMs: 60, pollMs: 10 } });
  await space.linking.apply();
  await space.install('rt-audio-studio');
  await space.install('rt-press');
  // Something that isn't one of the suite's apps, with a program that exists: listed by the installed list, never offered, never started.
  fs.writeFileSync(path.join(space.folder, 'installed', 'something-else.json'), JSON.stringify({ id: 'something-else', name: 'Something Else', version: '1.0.0', launch: path.join(space.dir, 'programs', 'rt-press'), protocol: 1 }));
  assert.deepEqual(space.linking.linkAllIn(await space.linking.apps()).list.map((app) => app.id), ['rt-press', 'rt-audio-studio']);
  assert.deepEqual(started, [], 'looking starts nothing');
  const { results } = await space.linking.linkAll();
  assert.deepEqual(results.map((one) => [one.id, one.result]), [['rt-press', 'linked'], ['rt-audio-studio', 'not_started']]);
  assert.deepEqual(started, ['rt-press', 'rt-audio-studio']);
});

test('stopping leaves the apps not yet reached as not linked', async (t) => {
  const space = setUp(t);
  await space.linking.apply();
  await space.install('rt-markdown-reader', { running: true, ask: async () => { space.linking.stopLinkAll(); return true; } });
  await space.install('rt-press', { running: true });
  const { results } = await space.linking.linkAll();
  assert.deepEqual(results.map((one) => one.result), ['linked', 'skipped']);
  assert.equal(space.linking.stopLinkAll(), false, 'nothing is going now');
});

test('it can’t be started twice at once', async (t) => {
  const space = setUp(t);
  await space.linking.apply();
  let release;
  await space.install('rt-markdown-reader', { running: true, ask: () => new Promise((done) => { release = done; }) });
  const first = space.linking.linkAll();
  await assert.rejects(() => space.linking.linkAll(), /already going/);
  while (!release) await new Promise((resolve) => { setTimeout(resolve, 5); });
  release(true);
  await first;
});

test('a link survives an update to either app: it is kept by the app’s id, and only the protocol can break it', async (t) => {
  const space = setUp(t, { keep: true, version: '3.15.5' });
  await space.linking.apply();
  await space.install('rt-markdown-reader', { running: true, version: '3.9.0' });
  const { results } = await space.linking.linkAll();
  assert.equal(results[0].result, 'linked');
  const keys = JSON.parse(fakeVault().open(fs.readFileSync(path.join(space.root, 'app-links.bin'))));
  assert.deepEqual(Object.keys(keys), ['rt-markdown-reader'], 'by id, with no version in it');

  // This app is updated: a new run, a new version, the same files.
  await space.peers.get('rt-markdown-reader').stop();
  await space.linking.close();
  const updated = setUp(t, { dir: space.dir, version: '3.16.0' });
  await updated.linking.apply();
  // And the other app is updated too: it leaves a new version in the installed list and comes up with it, still holding its side of the link.
  await updated.install('rt-markdown-reader', { running: true, version: '4.2.0' });
  const row = (await updated.linking.status()).apps.find((item) => item.id === 'rt-markdown-reader');
  assert.equal(row.version, '4.2.0');
  assert.equal(row.linked, true, 'still linked after both updates');
  assert.equal(row.needsUpdate, '');
  assert.equal(updated.linking.linkAllIn(await updated.linking.apps()).list.length, 0, 'so Link all has nothing to do for it');
  // The key still works: it could ask the other app something.
  assert.equal((await updated.linking.server.statusOf('rt-markdown-reader')).state, 'idle');
});

test('an incompatible protocol is shown as needing an update, and the link is not thrown away', async (t) => {
  const space = setUp(t);
  await space.linking.apply();
  await space.install('rt-press', { running: true });
  await space.linking.linkAll();
  await space.peers.get('rt-press').stop();
  await space.install('rt-press', { running: false, protocol: 2, minProtocol: 2 });
  const row = (await space.linking.status()).apps.find((item) => item.id === 'rt-press');
  assert.equal(row.linked, true, 'the link is still kept');
  assert.equal(row.needsUpdate, 'us', 'it is this app that is too old for it');
});
