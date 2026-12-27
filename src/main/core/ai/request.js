'use strict';
// One request to an AI service, streamed, and the list of models a service offers. Claude takes Anthropic's Messages request;
// every other service takes the same "chat completions" request as OpenAI. No packages: the app passes in `fetch`.

const { LOCAL_OFF_NOTE, PROVIDERS, MODEL_ID_RE } = require('./providers');

const ANTHROPIC_VERSION = '2023-06-01';
const MAX_OUTPUT = 32_000;

class AiError extends Error {
  constructor(message, status) { super(message); this.name = 'AiError'; this.status = status; }
}

const whereOf = (provider) => (provider === 'local' ? 'Your local server' : PROVIDERS[provider].name);
const whereInside = (provider) => (provider === 'local' ? 'your local server' : PROVIDERS[provider].name);   // inside a sentence

function headersFor(provider, apiKey, app = {}) {
  const headers = { 'content-type': 'application/json', accept: 'text/event-stream, application/json' };
  if (provider === 'anthropic') {
    headers['anthropic-version'] = ANTHROPIC_VERSION;
    if (apiKey) headers['x-api-key'] = apiKey;
    return headers;
  }
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  // OpenRouter asks apps to say who they are. Only the app's name and address: nothing about the person.
  if (provider === 'openrouter' && app.url) headers['http-referer'] = app.url;
  if (provider === 'openrouter' && app.name) headers['x-title'] = app.name;
  return headers;
}

/** A plain-language message for a request a service turned down. */
function httpProblem(provider, status, detail) {
  const where = whereOf(provider);
  const more = detail ? `: ${String(detail).slice(0, 300)}` : '';
  // Gemini answers a wrong key with 400 and "Please pass a valid API key".
  const badKey = status === 400 && provider !== 'local' && /\bapi[ _-]?key\b/i.test(String(detail || ''));
  if (status === 401 || badKey || (status === 403 && provider !== 'local')) return `${where} didn’t accept the API key. Check it in Preferences, under AI writing help.`;
  if (status === 404) return `That model isn’t available from ${whereInside(provider)}. Pick another one in Preferences${more}.`;
  if (status === 402) return `${where} says the account needs credit${more}.`;
  if (status === 429) return 'Too many requests right now. Try again in a minute.';
  if (status === 400 || status === 422) return `${where} couldn’t process the request${more}`;
  return `${where} returned an error (${status})${more}`;
}

// A service's own words about an error can repeat part of what was sent, the key included, so anything shaped like a key is
// taken out before it's shown or logged.
const withoutKeys = (text, apiKey) => {
  let out = String(text || '');
  if (apiKey) out = out.split(apiKey).join('…');
  return out.replace(/\b(sk|AIza)[-_A-Za-z0-9*]{8,}/g, '…');
};

async function failure(provider, res, apiKey) {
  let detail = '';
  try {
    const body = await res.text();
    try {
      const whole = JSON.parse(body);
      const parsed = Array.isArray(whole) ? whole[0] : whole;         // Gemini wraps its error in a list
      detail = parsed?.error?.message || parsed?.message || (typeof parsed?.error === 'string' ? parsed.error : '') || parsed?.detail || '';
    } catch { detail = body.trim().slice(0, 200); }
    if (Array.isArray(detail)) detail = detail[0]?.message || '';
  } catch { /* no body */ }
  return new AiError(httpProblem(provider, res.status, typeof detail === 'string' ? withoutKeys(detail, apiKey) : ''), res.status);
}

function unreachable(provider, err, signal) {
  if (err?.name === 'AbortError' || signal?.aborted) return new AiError('Stopped.');
  if (provider === 'local') return new AiError('Couldn’t reach your local server. Check that Ollama or LM Studio is running, and the server address in Preferences.');
  return new AiError(`Couldn’t reach ${PROVIDERS[provider].name}. Check your internet connection.`);
}

/** Read a server-sent-events body, calling onData with each `data:` payload. */
async function readEvents(body, onData) {
  const decoder = new TextDecoder();
  let buffer = '';
  const handle = (block) => {
    const data = block.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).replace(/^ /, '')).join('\n');
    if (data) onData(data);
  };
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let at;
    while ((at = buffer.search(/\r?\n\r?\n/)) >= 0) {
      handle(buffer.slice(0, at));
      buffer = buffer.slice(at).replace(/^\r?\n\r?\n/, '');
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) handle(buffer);
}

function requestFor(provider, baseURL, model, system, content) {
  if (provider === 'anthropic') {
    return { url: `${baseURL}/v1/messages`, body: { model, max_tokens: MAX_OUTPUT, stream: true, system, messages: [{ role: 'user', content }] } };
  }
  return { url: `${baseURL}/chat/completions`, body: { model, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content }] } };
}

// Takes one message of the answer, whichever shape it has, into `answer`.
function take(answer, json, onText) {
  if (json?.error) { answer.error = json.error.message || String(json.error); return; }
  const add = (piece) => {
    if (typeof piece !== 'string' || !piece) return;
    answer.text += piece;
    onText(piece);
  };
  if (json?.model) answer.model = json.model;
  if (json?.message?.model) answer.model = json.message.model;
  // Claude, streamed and whole.
  if (json?.type === 'content_block_delta' && json.delta?.type === 'text_delta') add(json.delta.text);
  if (json?.type === 'message_delta' && json.delta?.stop_reason) answer.stopReason = json.delta.stop_reason;
  if (json?.type === 'message' && Array.isArray(json.content)) {
    for (const block of json.content) if (block.type === 'text') add(block.text);
    answer.stopReason = json.stop_reason ?? answer.stopReason;
  }
  // Everyone else. Mistral's reasoning models send a list of pieces: the answer is in the "text" ones, and the "thinking"
  // ones are left out.
  for (const choice of json?.choices || []) {
    const content = choice.delta?.content ?? choice.message?.content;
    if (Array.isArray(content)) for (const part of content) { if (part?.type === 'text') add(part.text); }
    else add(content);
    if (choice.finish_reason) answer.stopReason = choice.finish_reason;
  }
}

/**
 * Send one request, streaming the answer through onText. Resolves to { text, stopReason, model, note, mayBeIncomplete }.
 * `note` says when the answer was cut off or declined, or may be incomplete (the service never said it had finished:
 * `mayBeIncomplete` is true, as some local servers never say).
 */
async function complete({ fetch, provider, baseURL, apiKey, model, system, content, onText = () => {}, signal, app }) {
  if (!PROVIDERS[provider]) throw new AiError(provider === 'local' ? LOCAL_OFF_NOTE : 'Unknown AI service.');
  const { url, body } = requestFor(provider, baseURL, model, system, content);
  let res;
  try {
    // A redirect is refused: it would carry the words, and perhaps the key, to an address nobody chose.
    res = await fetch(url, { method: 'POST', headers: headersFor(provider, apiKey, app), body: JSON.stringify(body), signal, redirect: 'error' });
  } catch (err) { throw unreachable(provider, err, signal); }
  if (!res.ok) throw await failure(provider, res, apiKey);
  const answer = { text: '', stopReason: null, model, error: '' };
  try {
    if (/event-stream/.test(res.headers.get('content-type') || '')) {
      await readEvents(res.body, (data) => {
        if (data.trim() === '[DONE]') return;
        let json;
        try { json = JSON.parse(data); } catch { return; /* a comment or keep-alive */ }
        take(answer, json, onText);
      });
    } else {
      take(answer, await res.json(), onText);                       // a server that ignored stream: true
    }
  } catch (err) { throw err instanceof AiError ? err : unreachable(provider, err, signal); }
  if (answer.error) throw new AiError(`${whereOf(provider)} stopped with an error: ${withoutKeys(answer.error, apiKey).slice(0, 300)}`);
  const { text, stopReason } = answer;
  let note = '';
  if (stopReason === 'length' || stopReason === 'max_tokens') note = 'The answer was cut off because it reached the length limit.';
  else if (stopReason === 'content_filter' || stopReason === 'refusal') note = `${whereOf(provider)} declined to answer this request.`;
  if (!text.trim() && !note) throw new AiError(`${whereOf(provider)} sent back nothing. Try again, or pick another model.`);
  const mayBeIncomplete = !stopReason;
  if (mayBeIncomplete) note = `The answer may be incomplete: ${whereInside(provider)} didn’t say it had finished.`;
  return { text, stopReason, model: answer.model, note, mayBeIncomplete };
}

// OpenAI's list includes models for pictures, speech and search that can't answer a chat request.
const NOT_CHAT = /(embed|whisper|tts|dall-e|davinci|babbage|moderation|image|audio|realtime|transcribe|speech|search|computer-use|sora|codex-mini|^ft:)/i;

/** The models a service offers: [{ id, label, price? }]. price is US dollars per million input tokens, when the service says. */
async function listModels({ fetch, provider, baseURL, apiKey, signal, app }) {
  if (!PROVIDERS[provider]) throw new AiError(provider === 'local' ? LOCAL_OFF_NOTE : 'Unknown AI service.');
  const url = provider === 'anthropic' ? `${baseURL}/v1/models?limit=100` : `${baseURL}/models`;
  let res;
  try { res = await fetch(url, { headers: headersFor(provider, apiKey, app), signal, redirect: 'error' }); } catch (err) { throw unreachable(provider, err, signal); }
  if (!res.ok) throw await failure(provider, res, apiKey);
  let json;
  try { json = await res.json(); } catch { throw new AiError(`${whereOf(provider)} sent a model list this app couldn’t read.`); }
  const rows = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const id = typeof row === 'string' ? row : row?.id || row?.name;
    if (typeof id !== 'string' || !MODEL_ID_RE.test(id) || seen.has(id)) continue;
    if (provider === 'openai' && NOT_CHAT.test(id)) continue;
    if (provider === 'local' && /embed/i.test(id)) continue;         // Ollama lists its search models too
    if (provider === 'mistral' && (/embed|moderation|ocr/i.test(id) || row?.capabilities?.completion_chat === false)) continue;
    if (provider === 'gemini' && /embed|aqa|imagen|veo|tts/i.test(id)) continue;
    seen.add(id);
    const name = row?.display_name ?? row?.name;
    const model = { id, label: (typeof name === 'string' && name !== id ? name : id).slice(0, 120) };
    const price = Number(row?.pricing?.prompt);
    if (Number.isFinite(price) && price >= 0) model.price = Number((price * 1e6).toFixed(4));
    out.push(model);
  }
  // Anthropic lists the newest first, which is the useful order; the rest come in no order at all.
  return provider === 'anthropic' ? out : out.sort((a, b) => a.id.localeCompare(b.id));
}

module.exports = { AiError, complete, listModels, headersFor, httpProblem, readEvents };
