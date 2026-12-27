'use strict';
// The AI services the apps can use for writing help, and the settings that choose among them: Claude, ChatGPT, Gemini, Mistral,
// OpenRouter, or a model running on your own computer or network (Ollama, LM Studio, or any OpenAI-compatible server), which
// is switched off for now: see LOCAL_MODELS.
//
// Every service is used with the person's own account and key. Signing in with a Claude plan (Claude Code or claude.ai) is
// deliberately not offered: Anthropic's terms don't allow another product to send requests through plan credentials
// (https://code.claude.com/docs/en/legal-and-compliance, checked 26 December 2026).
//
// Everything here is pure.

// Models on the person's own computer or network are switched off in every app for now (the owner, 26 December 2026). This is
// the one switch: `true` brings the choice back everywhere. While it is off, `local` is not among the services, a request to
// it is refused, and settings that had chosen it come back as AI off. They never move to an online service instead.
const LOCAL_MODELS = false;
const LOCAL_OFF_NOTE = 'Models on your own computer are switched off for now, so AI writing help has been turned off. Your words are not sent to any other service.';

const EVERY_PROVIDER = {
  anthropic: {
    label: 'Claude (Anthropic)', name: 'Claude', kind: 'anthropic', keyName: 'Anthropic API key', keyHint: 'sk-ant-…',
    keyUrl: 'https://console.anthropic.com/settings/keys', baseURL: 'https://api.anthropic.com',
    terms: 'Uses your own Anthropic API key, billed by Anthropic for what you send. A Claude Pro or Max plan can’t be used here.',
  },
  openai: {
    label: 'ChatGPT (OpenAI)', name: 'ChatGPT', kind: 'openai', keyName: 'OpenAI API key', keyHint: 'sk-…',
    keyUrl: 'https://platform.openai.com/api-keys', baseURL: 'https://api.openai.com/v1',
    terms: 'Uses your own OpenAI API key, billed by OpenAI for what you send. A ChatGPT plan can’t be used here.',
  },
  gemini: {
    label: 'Gemini (Google)', name: 'Gemini', kind: 'openai', keyName: 'Gemini API key', keyHint: 'AIza…',
    keyUrl: 'https://aistudio.google.com/apikey', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    terms: 'Google requires you to be 18 or older. In the EEA, Switzerland and the UK, use a paid key. With a free key, Google may use what you send to improve its products.',
  },
  mistral: {
    label: 'Mistral', name: 'Mistral', kind: 'openai', keyName: 'Mistral API key', keyHint: '',
    keyUrl: 'https://console.mistral.ai/api-keys', baseURL: 'https://api.mistral.ai/v1',
    terms: 'Uses your own Mistral API key. Mistral’s terms offer the API to business customers.',
  },
  openrouter: {
    label: 'OpenRouter (hundreds of models, one key)', name: 'OpenRouter', kind: 'openai', keyName: 'OpenRouter API key', keyHint: 'sk-or-…',
    keyUrl: 'https://openrouter.ai/keys', baseURL: 'https://openrouter.ai/api/v1',
    terms: 'OpenRouter requires you to be 18 or older. It passes your words to the model you pick, and some models keep them or train on them.',
  },
  local: {
    label: 'On this computer (Ollama, LM Studio…)', name: 'your local model', kind: 'openai', keyName: 'API key (if your server needs one)',
    keyHint: '', keyUrl: '', baseURL: '', keyOptional: true,
    terms: 'Your words go to the server address below. A model whose name ends in “-cloud” or “:cloud” is one of Ollama’s cloud models: your words go on to ollama.com.',
  },
};
const PROVIDERS = Object.fromEntries(Object.entries(EVERY_PROVIDER).filter(([id]) => id !== 'local' || LOCAL_MODELS));
const PROVIDER_IDS = Object.keys(PROVIDERS);
const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-6';
const DEFAULT_LOCAL_URL = 'http://localhost:11434/v1';         // Ollama; LM Studio is http://localhost:1234/v1
const TASKS = ['proofread', 'rewrite', 'shorten', 'translate', 'summarize'];
const CLAUDE_KEY_RE = /^sk-ant-[A-Za-z0-9_-]{20,300}$/;
// Other services' keys have no fixed shape, so they're only checked for being one printable word
// (which also keeps them from smuggling a line break into a request header).
const ANY_KEY_RE = /^[\x21-\x7e]{16,400}$/;
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/;

const isObj = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** What's wrong with an API key for a service, or '' when it's usable. */
function keyProblem(provider, key) {
  if (!PROVIDERS[provider]) return 'Unknown AI service.';
  if (typeof key !== 'string' || !key) return 'Enter the key.';
  if (provider === 'anthropic') return CLAUDE_KEY_RE.test(key) ? '' : 'That doesn’t look like an Anthropic API key (they start with sk-ant-).';
  return ANY_KEY_RE.test(key) ? '' : 'That doesn’t look like an API key: it should be one word, without spaces.';
}

const hostOf = (url) => url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
const isThisComputer = (host) => host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
const isOwnNetwork = (host) => isThisComputer(host)
  || /^10\.\d+\.\d+\.\d+$/.test(host) || /^192\.168\.\d+\.\d+$/.test(host) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)
  || /^169\.254\.\d+\.\d+$/.test(host) || /^f[cd][0-9a-f]{2}:/.test(host)
  || host.endsWith('.local') || host.endsWith('.lan') || (!host.includes('.') && !host.includes(':'));

/**
 * The address of your own server. https may point anywhere; plain http only to this computer or your own network,
 * so words never cross the internet unencrypted. Returns the address without a trailing slash, or null.
 */
function cleanLocalUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return null;
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol === 'http:') {
    if (!isOwnNetwork(hostOf(url))) return null;
  } else if (url.protocol !== 'https:') return null;
  return url.toString().replace(/\/+$/, '');
}

// Ollama hands a model named like this on to ollama.com, through the same address on this computer (docs.ollama.com/cloud).
const CLOUD_MODEL_RE = /[-:]cloud$/i;

/**
 * Whether these settings keep the words on this computer: the local choice, pointed at this computer itself, with a model
 * that runs here. Pass the task being asked for; without one, every task's model must run here.
 */
function staysOnThisComputer(settings, task) {
  if (!LOCAL_MODELS || settings.provider !== 'local') return false;
  if ((task ? [task] : TASKS).some((one) => CLOUD_MODEL_RE.test(modelFor(settings, one)))) return false;
  try { return isThisComputer(hostOf(new URL(settings.localUrl))); } catch { return false; }
}

/**
 * Settings for AI writing help, cleaned: anything unknown or malformed falls back to the defaults. Off until turned on.
 * While local models are switched off, saved settings that were using one come back off, with `localSwitchedOff: true`: show
 * LOCAL_OFF_NOTE, then save the cleaned settings, and it is said only once. The local model and address are kept for later.
 */
function cleanAiSettings(saved) {
  const out = { enabled: false, provider: 'anthropic', models: { anthropic: DEFAULT_CLAUDE_MODEL }, byTask: {}, localUrl: DEFAULT_LOCAL_URL };
  if (!isObj(saved)) return out;
  if (saved.enabled === true) out.enabled = true;
  if (PROVIDER_IDS.includes(saved.provider)) out.provider = saved.provider;
  if (!LOCAL_MODELS && saved.provider === 'local') {
    if (out.enabled) out.localSwitchedOff = true;
    out.enabled = false;
  }
  for (const id of Object.keys(EVERY_PROVIDER)) {
    const model = saved.models?.[id];
    if (typeof model === 'string' && MODEL_ID_RE.test(model)) out.models[id] = model;
    const chosen = saved.byTask?.[id];
    if (!isObj(chosen)) continue;
    const kept = Object.fromEntries(TASKS.filter((task) => typeof chosen[task] === 'string' && MODEL_ID_RE.test(chosen[task])).map((task) => [task, chosen[task]]));
    if (Object.keys(kept).length) out.byTask[id] = kept;
  }
  const url = cleanLocalUrl(saved.localUrl);
  if (url) out.localUrl = url;
  return out;
}

/** The model for a task: the one chosen for that task, or else the service's main one. */
function modelFor(settings, task) {
  return settings.byTask?.[settings.provider]?.[task] || settings.models?.[settings.provider] || '';
}

/** Why writing help can't run yet with these settings ('' when it can). `hasKey` says whether a key is saved for the service. */
function setupProblem(settings, hasKey, task = 'proofread') {
  const provider = PROVIDERS[settings.provider];
  if (!settings.enabled) return 'AI writing help is off.';
  if (!provider) return !LOCAL_MODELS && settings.provider === 'local' ? LOCAL_OFF_NOTE : 'Choose an AI service.';
  if (!provider.keyOptional && !hasKey) return `Add your ${provider.keyName} to use ${provider.name}.`;
  if (!modelFor(settings, task)) return `Choose a model for ${provider.name}.`;
  return '';
}

/** The address requests go to. Tests may point every service at a local stand-in. */
function baseUrlFor(settings, standIn) {
  if (!PROVIDERS[settings.provider]) return '';
  if (settings.provider === 'local') return settings.localUrl;
  if (standIn) return standIn.replace(/\/+$/, '') + (PROVIDERS[settings.provider].kind === 'openai' ? '/v1' : '');
  return PROVIDERS[settings.provider].baseURL;
}

/** A rough token count for text (about four characters a token in English). */
const estimateTokens = (chars) => Math.ceil(Math.max(0, chars) / 4);

module.exports = {
  LOCAL_MODELS, LOCAL_OFF_NOTE, PROVIDERS, PROVIDER_IDS, TASKS, DEFAULT_CLAUDE_MODEL, DEFAULT_LOCAL_URL, MODEL_ID_RE,
  keyProblem, cleanLocalUrl, staysOnThisComputer, cleanAiSettings, modelFor, setupProblem, baseUrlFor, estimateTokens,
};
