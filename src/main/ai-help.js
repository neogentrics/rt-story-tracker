'use strict';
// AI writing help (4.7): proofread, rewrite, shorten, translate or summarise the words the writer selected, with the
// writer's own AI service. The services and requests come from the shared module
// (core/ai/); the keys are kept by this app (ai-keys.js). Off until turned on; nothing is sent before that, and only the selected words are ever sent. Nothing here
// changes the story: the window shows the answer and the writer accepts or rejects it.
const fs = require('node:fs');
const path = require('node:path');
const providers = require('./core/ai/providers');
const { complete, listModels } = require('./core/ai/request');
const { createKeyStore } = require('./ai-keys');
const writing = require('./core/ai/writing');
const { writeFileSafely } = require('./storage/keys');

const APP = { name: 'RT Story Tracker', url: 'https://github.com/neogentrics/rt-story-tracker' };
// Models on this computer (Ollama, LM Studio) are switched off for now: the owner's rule of 26 December 2026. This is the one
// switch; turn it on again when they say so, and put them back in the help.
const LOCAL_MODELS = false;
const PASSWORD = 'This project has a password, so its words aren’t sent anywhere.';
const PASSWORD_BUT_HERE = `${PASSWORD} A model running on this computer can still be used (not one of Ollama’s cloud models).`;

class AiHelp {
  // `standIn` points every online service at a local server, for tests.
  constructor({ root, safeStorage, fetch, workspace, standIn = '', localModels = LOCAL_MODELS }) {
    this.file = path.join(root, 'ai-help.json');
    this.keys = createKeyStore({ safeStorage, file: path.join(root, 'ai-help-keys') });
    this.fetch = fetch;
    this.workspace = workspace;
    this.standIn = standIn;
    this.localModels = localModels;
    this.running = new Map();
    let saved;
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* never set up */ }
    this.values = this.allowed(providers.cleanAiSettings(saved));
  }

  get serviceIds() {
    return providers.PROVIDER_IDS.filter((id) => this.localModels || id !== 'local');
  }

  // A choice that isn't offered turns the help off. The words are never sent to another service instead.
  allowed(values) {
    return this.serviceIds.includes(values.provider) ? values : { ...values, enabled: false, provider: this.serviceIds[0] };
  }

  get enabled() {
    return this.values.enabled;
  }

  // What the Preferences page shows. Keys are never part of it, only which services have one.
  status() {
    return {
      settings: this.values,
      saved: this.keys.saved(),
      providers: this.serviceIds.map((id) => ({ id, ...providers.PROVIDERS[id] })),
      tasks: providers.TASKS,
    };
  }

  configure(changes = {}) {
    const byTask = { ...this.values.byTask, ...changes.byTask };
    this.values = this.allowed(providers.cleanAiSettings({ ...this.values, ...changes, models: { ...this.values.models, ...changes.models }, byTask }));
    writeFileSafely(this.file, `${JSON.stringify(this.values, null, 2)}\n`);
    if (!this.values.enabled) this.stopAll();
    return this.status();
  }

  setKey(provider, key) {
    const result = this.keys.set(provider, String(key ?? '').trim());
    if (result.error) throw new Error(result.error);
    return { ...this.status(), kept: result.kept };
  }

  removeKey(provider) {
    this.keys.remove(provider);
    return this.status();
  }

  where() {
    return {
      provider: this.values.provider,
      baseURL: providers.baseUrlFor(this.values, this.standIn),
      apiKey: this.keys.get(this.values.provider),
      fetch: this.fetch,
      app: APP,
    };
  }

  // Asking a service for its models sends the key and nothing else.
  async models() {
    if (!this.values.enabled) throw new Error('Turn on AI writing help first.');
    const { keyName, name, keyOptional } = providers.PROVIDERS[this.values.provider];
    if (!keyOptional && !this.keys.has(this.values.provider)) throw new Error(`Add your ${keyName} to use ${name}.`);
    return listModels(this.where());
  }

  // Why a task can't be sent ('' when it can), and who it would go to.
  describe(task) {
    const { enabled, provider } = this.values;
    const { label } = providers.PROVIDERS[provider];
    let problem = providers.setupProblem(this.values, enabled && this.keys.has(provider), task);
    const here = providers.staysOnThisComputer(this.values, task);
    if (!problem && this.workspace().locked && !here) problem = this.localModels ? PASSWORD_BUT_HERE : PASSWORD;
    return { enabled, label, model: providers.modelFor(this.values, task), here, problem };
  }

  async run({ id, task, text, language }, onText) {
    const { problem, model, label } = this.describe(task);
    if (problem) throw new Error(problem);
    const content = writing.buildRequest(task, { text, language });
    const stop = new AbortController();
    this.running.set(id, stop);
    try {
      const answer = await complete({
        ...this.where(), model, content, system: writing.systemPrompt(APP.name), signal: stop.signal, onText,
      });
      const revised = task === 'summarize' ? answer.text.trim() : writing.cleanAnswer(text, answer.text);
      return { text: revised, note: answer.note, mayBeIncomplete: Boolean(answer.mayBeIncomplete), model: answer.model, label };
    } finally {
      this.running.delete(id);
    }
  }

  cancel(id) {
    this.running.get(id)?.abort();
  }

  stopAll() {
    for (const stop of this.running.values()) stop.abort();
  }
}

module.exports = { AiHelp };
