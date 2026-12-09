'use strict';
// Link all: one question, then each Recon Towers app that's on this computer is opened in turn and linked, so the person doesn't
// have to find the Link button app by app. The piece holds the rules and the words. It has no Electron, no screen and no sockets:
// the app gives it a way to see which apps are there, to open one, to link with one, and to show what's going on. Every app wants
// the same behaviour, so every app takes this piece and none writes its own.
//
// The rules, all tested:
//  - It's asked once. Yes or no, the answer is remembered and it never asks at start-up again. A button in the Apps panel offers it
//    whenever there's something to link, and that button is the only other way in.
//  - One app at a time, because the person answers in each app, and answers one question at a time.
//  - A link belongs to an app's id. Never its version, so an ordinary update can't break one. A link is only called broken when the
//    two apps' App Link protocols no longer fit, which is a question for `linkability`, passed in so there's one copy of that rule.
//  - Nothing is sent to anything but the apps themselves. An app that is declined, doesn't start or doesn't answer is reported, and
//    the next one goes ahead.
//  - Nothing here starts a program by itself: `open` is the app's own, and it only starts the suite's apps.

const ANSWERS = ['yes', 'no'];
const cleanAnswer = (value) => (ANSWERS.includes(value) ? value : '');

// What the person reads. It's the same in every app.
const WORDS = {
  question: 'Link all your Recon apps?',
  detail: (names, { turnsOn = false } = {}) => `${list(names)} ${names.length === 1 ? 'is' : 'are'} on this computer but not linked. Linking lets them send each other documents and see a short line about what’s open. Never your writing.\n\nEach app will open in turn, and you click Link in it. You can stop at any time.${turnsOn ? '\n\nThis also turns on App Link, which is off now.' : ''}`,
  yes: 'Link all',
  no: 'Not now',
  button: 'Link all',
  // Each step of one app. {name} is the app.
  opening: (name) => `Opening ${name}…`,
  asking: (name) => `Click Link in ${name}. It’s asking now.`,
  linked: (name) => `${name} is linked.`,
  declined: (name) => `${name} wasn’t linked: you chose not to.`,
  timed_out: (name) => `${name} wasn’t linked: nobody answered in time.`,
  not_started: (name) => `${name} wasn’t linked: it didn’t start, or App Link is off in it.`,
  needs_update: (name) => `${name} wasn’t linked: it, or this app, needs an update first.`,
  busy: (name) => `${name} wasn’t linked: it was already asking something else.`,
  failed: (name) => `${name} wasn’t linked: something went wrong.`,
  skipped: (name) => `${name} wasn’t linked: you stopped before it.`,
};

function list(names) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// What the person sees in a row of the Apps panel is what this reads: { id, name, known, installed, running, linked, protocol,
// minProtocol, accepts }. `compatible(row)` is the app's linkability rule for that row, true or false.
//
// The ones that can be offered: one of the suite's own, on this computer (installed, or running now), not linked yet, and able to
// link. Not this app itself.
function toLink(apps, { self = '', compatible = () => true } = {}) {
  return apps.filter((app) => app && app.known && app.id !== self && (app.installed || app.running) && !app.linked && compatible(app));
}

// The ones that are there and unlinked but can't be, because the protocols don't fit: told to the person, never linked.
function needUpdate(apps, { self = '', compatible = () => true } = {}) {
  return apps.filter((app) => app && app.known && app.id !== self && (app.installed || app.running) && !app.linked && !compatible(app));
}

// Whether to ask at start-up. Only if it's never been answered and there's something to link. `answered` is what was kept:
// 'yes', 'no', or nothing at all.
function shouldAsk({ answered, apps, self = '', compatible = () => true }) {
  return cleanAnswer(answered) === '' && toLink(apps, { self, compatible }).length > 0;
}

// Whether the Apps panel shows its button: whenever there's something to link, whatever was answered before.
const showsButton = (apps, options) => toLink(apps, options).length > 0;

// A link is kept by the other app's id, and the key it gave. The version of either app is no part of it.
const linkKey = (id) => String(id);

// Is a link that's kept still good? Only the protocol decides: `theirs` is what the other app says about itself,
// { protocol, minProtocol, accepts }, and `linkability` is the app's one copy of the rule. A new version number changes nothing.
function brokenReason({ mine, theirs, linkability }) {
  const fit = linkability({ mine, theirs });
  return fit.ok ? '' : 'needs_update';
}

// What went wrong, as one of the results above, from the error another app's answer raised.
function resultOf(error) {
  switch (error?.code) {
    case 'declined': return 'declined';
    case 'timed_out': return 'timed_out';
    case 'needs_update': return 'needs_update';
    case 'busy': return 'busy';
    case 'not_running': return 'not_started';
    default: return 'failed';
  }
}

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

class LinkAll {
  // running(id) says whether that app is answering now. open(id) starts it. pair(id) asks it to link, and the person answers over
  // there; it resolves when they have, or throws an error with a `code`. show(step) is told what's going on. startMs is how long to
  // wait for an app to come up, pollMs how often to look.
  constructor({ running, open, pair, show = () => {}, startMs = 30000, pollMs = 500, sleep = wait }) {
    Object.assign(this, { running, open, pair, show, startMs, pollMs, sleep });
    this.active = false;
  }

  // Goes through `apps` ([{ id, name }]) one at a time, and gives back [{ id, name, result }]. `signal` is an AbortSignal: when it's
  // aborted, the app being asked is waited for and the ones after it are skipped. Nothing here runs twice at once.
  async run(apps, { signal } = {}) {
    if (this.active) throw new Error('Linking is already going.');
    this.active = true;
    const results = [];
    try {
      for (let at = 0; at < apps.length; at += 1) {
        const { id, name } = apps[at];
        const done = (result) => {
          results.push({ id, name, result });
          this.show({ at, total: apps.length, id, name, step: 'done', result, text: WORDS[result](name) });
        };
        if (signal?.aborted) {
          done('skipped');
          continue;
        }
        this.show({ at, total: apps.length, id, name, step: 'opening', text: WORDS.opening(name) });
        let ready = false;
        try {
          ready = await this.running(id);
          if (!ready) {
            await this.open(id);
            for (let waited = 0; waited < this.startMs && !ready; waited += this.pollMs) {
              await this.sleep(this.pollMs);
              ready = await this.running(id);
            }
          }
        } catch {
          ready = false;
        }
        if (!ready) {
          done('not_started');
          continue;
        }
        this.show({ at, total: apps.length, id, name, step: 'asking', text: WORDS.asking(name) });
        try {
          await this.pair(id);
          done('linked');
        } catch (error) {
          done(resultOf(error));
        }
      }
    } finally {
      this.active = false;
    }
    return results;
  }
}

module.exports = { ANSWERS, LinkAll, WORDS, brokenReason, cleanAnswer, linkKey, needUpdate, resultOf, shouldAsk, showsButton, toLink };
