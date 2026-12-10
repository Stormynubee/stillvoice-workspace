import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildChatPayload, formAddendum, postCheck, redactSecrets, splitRemember } from '../src/companion/brain/payload.mjs';
import { messagingPayload } from '../src/companion/chat/commands.mjs';
import { pickQuestion } from '../src/companion/brain/pick-question.mjs';
import { SAFETY_CARD, safetyMatch } from '../src/companion/safety/check.mjs';

export const ALLOWED_ORIGINS = new Set([
  'https://api.openai.com',
  'https://openrouter.ai',
  'https://api.groq.com',
  'https://api.together.xyz',
  'https://api.deepseek.com',
  'https://api.anthropic.com',
  'https://generativelanguage.googleapis.com',
  'https://api.commandcode.ai',
]);

const COMMAND_URLS = {
  provider: 'https://api.commandcode.ai/provider/v1/chat/completions',
  moat: 'https://api.commandcode.ai/inference/v1/chat/completions',
};

const OFFLINE = {
  en: "I'm offline right now, but I'm still here.",
  hi: 'अभी मैं ऑफ़लाइन हूँ, फिर भी यहीं हूँ।',
  or: 'ଏବେ ମୁଁ ଅଫଲାଇନ୍, ତଥାପି ଏଠାରେ ଅଛି।',
};
const HEARD = {
  en: 'I heard you. That can be enough for now.',
  hi: 'मैंने सुना। अभी इतना काफ़ी हो सकता है।',
  or: 'ମୁଁ ଶୁଣିଲି। ଏବେ ଏତିକି ଯଥେଷ୍ଟ ହୋଇପାରେ।',
};

const PROVIDERS = ['off', 'command-code', 'openai', 'anthropic', 'gemini', 'ollama', 'lmstudio'];
const DEFAULT_PROMPT = readFileSync(fileURLToPath(new URL('../src/companion/brain/system-prompt.md', import.meta.url)), 'utf8');

export function assertFetchUrl(value) {
  const url = new URL(value);
  if (url.username || url.password) throw new Error('That provider address is not allowed.');
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
    if (url.protocol !== 'http:') throw new Error('Local models stay on this computer.');
    return url;
  }
  if (url.protocol !== 'https:' || !ALLOWED_ORIGINS.has(url.origin)) throw new Error('That provider address is not allowed.');
  return url;
}

export function openaiChatRequest({ baseUrl, key, model, system, messages, maxTokens }) {
  const root = String(baseUrl || '').replace(/\/$/, '');
  const url = root.endsWith('/chat/completions') ? root : `${root}/chat/completions`;
  assertFetchUrl(url);
  return {
    url, method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' },
    body: { model, max_tokens: maxTokens, temperature: 0.4, stream: false, messages: [{ role: 'system', content: system }, ...messages] },
  };
}

export function anthropicRequest({ key, model, system, messages, maxTokens }) {
  return {
    url: 'https://api.anthropic.com/v1/messages', method: 'POST',
    headers: {
      authorization: `Bearer ${key}`, 'anthropic-version': '2026-10-21',
      'content-type': 'application/json', accept: 'application/json',
    },
    body: { model, max_tokens: maxTokens, system: [{ type: 'text', text: system }], messages },
  };
}

export function geminiRequest({ key, model, system, messages, maxTokens }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  assertFetchUrl(url);
  return {
    url, method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json', accept: 'application/json' },
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(message => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      })),
      generationConfig: { maxOutputTokens: maxTokens },
    },
  };
}

export function ollamaRequest({ model, system, messages }) {
  return {
    url: 'http://127.0.0.1:11434/api/chat', method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: { model, stream: false, messages: [{ role: 'system', content: system }, ...messages] },
  };
}

function emptySettings() {
  return {
    v: 1, provider: 'off', model: '', baseUrl: 'https://api.openai.com/v1', cloudOff: false,
    monthlyCap: 300, maxWords: 80, month: '', used: 0, nickname: '', skippedDay: '', safetyCount: 0, keys: {},
  };
}

function secureStorage(safeStorage, platform) {
  return Boolean(safeStorage?.isEncryptionAvailable?.() &&
    (platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text'));
}

export async function createCompanionBrain({
  directory, safeStorage, platform = process.platform, fetchImpl = globalThis.fetch,
  getCommandCode = () => ({ key: '', endpoint: 'provider', model: '' }),
  readPrompt = () => DEFAULT_PROMPT, now = () => Date.now(), timeoutMs = 20_000, retryDelayMs = 400,
  getProfile = () => ({}), getMemories = () => [],
}) {
  const file = join(directory, 'companion-brain.json');
  let value = emptySettings();
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    if (parsed && parsed.v === 1) value = { ...emptySettings(), ...parsed, keys: parsed.keys || {} };
  } catch { /* A missing brain file stays off. */ }
  let queue = Promise.resolve();
  let asked = false;
  let lastSeen = null;
  let lastMessaging = null;
  let active = null;
  const secure = () => secureStorage(safeStorage, platform);

  function persist(next) {
    const task = queue.then(async () => {
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(next), { mode: 0o600, flag: 'wx', flush: true });
        await rename(temporary, file);
        value = next;
      } finally { await rm(temporary, { force: true }).catch(() => {}); }
    });
    queue = task.catch(() => {});
    return task;
  }

  function seal(text) {
    if (!secure()) throw new Error('Secure storage is unavailable, so this key cannot be saved.');
    return safeStorage.encryptString(text).toString('base64');
  }
  function open(payload) {
    if (!payload || !secure()) return '';
    try { return safeStorage.decryptString(Buffer.from(payload, 'base64')); }
    catch { return ''; }
  }
  function monthKey(time = now()) {
    const date = new Date(time);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }
  function usage() {
    const month = monthKey();
    if (value.month !== month) return { ...value, month, used: 0 };
    return value;
  }
  function providerKey(id) {
    if (id === 'command-code') return getCommandCode()?.key || '';
    if (id === 'ollama' || id === 'lmstudio' || id === 'off') return '';
    return open(value.keys?.[id]);
  }
  function publicStatus() {
    const current = usage();
    const id = PROVIDERS.includes(current.provider) ? current.provider : 'off';
    return {
      ok: true, provider: id, model: current.model || '', baseUrl: current.baseUrl,
      cloudOff: current.cloudOff === true, monthlyCap: clamp(current.monthlyCap, 1, 5000, 300),
      used: current.used || 0, maxWords: clamp(current.maxWords, 20, 80, 80), nickname: current.nickname || '',
      keySaved: id === 'command-code' ? Boolean(getCommandCode()?.key) : Boolean(current.keys?.[id]),
      local: id === 'ollama' || id === 'lmstudio',
      localLabel: 'Runs on this PC — nothing leaves the computer.',
      safetyCount: current.safetyCount || 0,
    };
  }

  function requestFor(system, messages, maxTokens) {
    const id = value.provider;
    const model = value.model || getCommandCode()?.model || '';
    if (id === 'command-code') {
      const command = getCommandCode() || {};
      const url = COMMAND_URLS[command.endpoint] || COMMAND_URLS.provider;
      return openaiChatRequest({ baseUrl: url, key: command.key, model: value.model || command.model, system, messages, maxTokens });
    }
    if (id === 'anthropic') return anthropicRequest({ key: providerKey(id), model, system, messages, maxTokens });
    if (id === 'gemini') return geminiRequest({ key: providerKey(id), model, system, messages, maxTokens });
    if (id === 'ollama') return ollamaRequest({ model, system, messages });
    const baseUrl = id === 'lmstudio' ? 'http://127.0.0.1:1234/v1' : value.baseUrl;
    return openaiChatRequest({ baseUrl, key: providerKey(id), model, system, messages, maxTokens });
  }

  async function post(request, secrets, signal) {
    assertFetchUrl(request.url);
    let last = new Error('offline');
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onAbort = () => controller.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const response = await fetchImpl(request.url, {
          method: 'POST', redirect: 'error', cache: 'no-store', headers: request.headers,
          body: JSON.stringify(request.body), signal: controller.signal,
        });
        if (response.status === 429 || response.status >= 500) {
          last = new Error(`status ${response.status}`);
          if (attempt === 0) { await wait(retryDelayMs); continue; }
          throw last;
        }
        if (!response.ok) throw new Error(redactSecrets(await response.text(), secrets));
        return await response.json();
      } catch (error) {
        last = error;
        if (controller.signal.aborted && !signal?.aborted) throw new Error('timeout');
        if (signal?.aborted) throw new Error('aborted');
        const retry = attempt === 0 && /status (429|5\d\d)/.test(String(error?.message));
        if (retry) { await wait(retryDelayMs); continue; }
        throw new Error(redactSecrets(error?.message || 'offline', secrets));
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    }
    throw last;
  }

  function readText(payload, id) {
    if (id === 'anthropic') return (payload?.content || []).filter(part => part?.type === 'text').map(part => part.text).join('\n');
    if (id === 'gemini') return (payload?.candidates?.[0]?.content?.parts || []).map(part => part?.text || '').join('\n');
    if (id === 'ollama') return payload?.message?.content || '';
    return payload?.choices?.[0]?.message?.content || '';
  }

  async function handle(kind, input = {}, role = 'staff') {
    if (role === 'kiosk') return null;
    if (kind === 'brainStatus') return publicStatus();
    if (kind === 'brainSave') return save(input);
    if (kind === 'brainRemoveKey') return removeKey(input?.provider || value.provider);
    if (kind === 'brainTest') return testConnection(input?.signal);
    if (kind === 'brainModels') return listModels();
    if (kind === 'brainSeen') return { ok: true, payload: lastSeen, messaging: lastMessaging };
    if (kind === 'brainSkip') {
      const next = usage();
      await persist({ ...next, skippedDay: dayKey(now()) });
      return { ok: true, ...publicStatus() };
    }
    if (kind === 'brainQuestion') return question(input);
    if (kind === 'brainAsk') return ask(input);
    if (kind === 'brainCancel') { active?.abort(); return { ok: true }; }
    return null;
  }

  async function save(input) {
    const next = usage();
    const provider = PROVIDERS.includes(input?.provider) ? input.provider : next.provider;
    const keys = { ...next.keys };
    if (typeof input?.key === 'string' && input.key.trim() && provider !== 'command-code' && provider !== 'ollama' && provider !== 'lmstudio') {
      keys[provider] = seal(input.key.trim());
    }
    const baseUrl = typeof input?.baseUrl === 'string' ? input.baseUrl.trim() : next.baseUrl;
    if (baseUrl && provider === 'openai') {
      try { assertFetchUrl(baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl.replace(/\/$/, '')}/chat/completions`); }
      catch (error) { return { ok: false, message: error.message }; }
    }
    await persist({
      ...next, provider, keys, baseUrl: baseUrl || next.baseUrl,
      model: typeof input?.model === 'string' ? input.model.slice(0, 80) : next.model,
      cloudOff: typeof input?.cloudOff === 'boolean' ? input.cloudOff : next.cloudOff,
      monthlyCap: input?.monthlyCap == null ? next.monthlyCap : clamp(Number(input.monthlyCap), 1, 5000, 300),
      maxWords: input?.maxWords == null ? next.maxWords : clamp(Number(input.maxWords), 20, 80, 80),
      nickname: typeof input?.nickname === 'string' ? input.nickname.replace(/\s+/g, ' ').trim().slice(0, 40) : next.nickname,
    });
    return { ok: true, ...publicStatus() };
  }

  async function removeKey(provider) {
    const keys = { ...value.keys };
    delete keys[provider];
    await persist({ ...usage(), keys });
    return { ok: true, ...publicStatus() };
  }

  function question(input) {
    const moment = input?.moment;
    const language = input?.language === 'hi' || input?.language === 'or' ? input.language : 'en';
    const today = dayKey(now());
    if (asked || value.skippedDay === today) return { ok: true, question: null };
    const picked = pickQuestion(language, moment, today);
    if (!picked) return { ok: true, question: null };
    asked = true;
    return { ok: true, question: picked };
  }

  async function askMessaging(payload) {
    const message = typeof payload?.message === 'string' ? payload.message.slice(0, 800) : '';
    if (safetyMatch(message)) return { ok: true, code: 'safety', card: SAFETY_CARD, saved: false };
    const safe = messagingPayload({ ...payload, memories: [] });
    lastMessaging = safe;
    const heard = 'I heard you. That can be enough for now.';
    const current = usage();
    if (current.provider === 'off') return { ok: true, text: heard, tag: 'person' };
    const system = `${readPrompt().trim()}\n\n${formAddendum(safe.companion?.form)}`;
    const messages = [...safe.turns, { role: 'user', content: safe.message }];
    const secrets = [providerKey(current.provider)].filter(Boolean);
    const controller = new AbortController();
    active = controller;
    try {
      const request = requestFor(system, messages, 320);
      const json = await post(request, secrets, controller.signal);
      const checked = postCheck(String(readText(json, current.provider)).replace(/\{[^}]*\}/g, ''), 80);
      if (!checked.ok) return { ok: true, text: heard, tag: 'person' };
      return { ok: true, tag: 'ai', text: checked.text };
    } catch {
      return { ok: true, text: "I'm offline right now, but I'm still here.", tag: 'person' };
    } finally { if (active === controller) active = null; }
  }

  async function ask(input) {
    const language = input?.language === 'hi' || input?.language === 'or' ? input.language : 'en';
    const message = typeof input?.message === 'string' ? input.message.slice(0, 800) : '';
    if (safetyMatch(message)) {
      const next = usage();
      await persist({ ...next, safetyCount: (next.safetyCount || 0) + 1 });
      return { ok: true, code: 'safety', card: SAFETY_CARD, tag: 'person' };
    }
    const profile = (await Promise.resolve(getProfile())) || {};
    const memories = (await Promise.resolve(getMemories())) || [];
    const payload = buildChatPayload({
      profile, nickname: value.nickname, appName: input?.appName, message,
      memories, turns: input?.turns,
    });
    const system = `${readPrompt().trim()}\n\n${formAddendum(profile.form)}`;
    lastSeen = redactPayload(payload);
    const heard = { ok: true, tag: 'person', text: HEARD[language] || HEARD.en, proposal: '' };
    const current = usage();
    const local = current.provider === 'ollama' || current.provider === 'lmstudio';
    const cloud = !local && current.provider !== 'off';
    const cap = clamp(current.monthlyCap, 1, 5000, 300);
    if (current.provider === 'off' || (cloud && current.cloudOff)) return { ...heard, reason: 'off' };
    if (cloud && current.used >= cap) return { ...heard, text: OFFLINE[language] || OFFLINE.en, reason: 'cap', offline: true };
    if (cloud && !providerKey(current.provider)) return { ...heard, text: OFFLINE[language] || OFFLINE.en, reason: 'key', offline: true };
    const context = [
      payload.companion?.name ? `Companion name: ${payload.companion.name}` : '',
      payload.companion?.form ? `Companion form: ${payload.companion.form}` : '',
      payload.companion?.species ? `Species: ${payload.companion.species}` : '',
      payload.nickname ? `Student nickname: ${payload.nickname}` : '',
      payload.app ? `Current app: ${payload.app}` : '',
      payload.memories?.length ? `Memories the student allowed: ${payload.memories.join(' | ')}` : '',
    ].filter(Boolean).join('\n');
    const messages = [...(context ? [{ role: 'user', content: context }] : []), ...payload.turns, { role: 'user', content: payload.message }];
    const secrets = [providerKey(current.provider)].filter(Boolean);
    const controller = new AbortController();
    active = controller;
    try {
      const request = requestFor(system, messages, Math.min(400, clamp(current.maxWords, 20, 80, 80) * 4));
      const json = await post(request, secrets, input?.signal || controller.signal);
      const checked = postCheck(readText(json, current.provider), clamp(current.maxWords, 20, 80, 80));
      if (!checked.ok) return { ...heard, replaced: true };
      const split = splitRemember(checked.text);
      if (cloud) await persist({ ...current, used: (current.used || 0) + 1 });
      return { ok: true, tag: 'ai', text: split.text || (OFFLINE[language] || OFFLINE.en), proposal: split.proposal };
    } catch (error) {
      if (String(error?.message) === 'aborted') return { ok: false, aborted: true };
      return { ...heard, text: OFFLINE[language] || OFFLINE.en, offline: true, error: redactSecrets(error?.message, secrets) };
    } finally { if (active === controller) active = null; }
  }

  async function testConnection(signal) {
    const saved = value.provider;
    if (saved === 'off') return { ok: false, message: 'Choose a provider first.' };
    const result = await ask({ message: 'Reply with the single word ready.', appName: 'Settings', turns: [], language: 'en', signal });
    return result.tag === 'ai' ? { ok: true, message: 'Connected.' } : { ok: false, message: result.text || 'The provider did not answer.' };
  }

  async function listModels() {
    try {
      const id = value.provider;
      const key = providerKey(id);
      let url = '';
      const headers = { accept: 'application/json' };
      if (id === 'ollama') url = 'http://127.0.0.1:11434/api/tags';
      else if (id === 'lmstudio') url = 'http://127.0.0.1:1234/v1/models';
      else if (id === 'anthropic') {
        url = 'https://api.anthropic.com/v1/models';
        headers.authorization = `Bearer ${key}`;
        headers['anthropic-version'] = '2026-10-21';
      } else if (id === 'gemini') {
        url = 'https://generativelanguage.googleapis.com/v1beta/models';
        headers['x-goog-api-key'] = key;
      } else if (id === 'openai' || id === 'command-code') {
        const base = id === 'command-code' ? 'https://api.commandcode.ai/provider/v1' : value.baseUrl.replace(/\/$/, '');
        url = `${base}/models`;
        headers.authorization = `Bearer ${key}`;
      } else return { ok: true, models: [] };
      assertFetchUrl(url);
      const response = await fetchImpl(url, { headers, redirect: 'error' });
      if (!response.ok) return { ok: true, models: [] };
      const body = await response.json();
      const models = (body.data || body.models || []).map(item => item.id || item.name || item).filter(item => typeof item === 'string').slice(0, 40);
      return { ok: true, models };
    } catch {
      return { ok: true, models: [] };
    }
  }

  return { handle, file, requestFor, publicStatus, askMessaging };
}

function redactPayload(payload) {
  return {
    companion: payload.companion, nickname: payload.nickname, app: payload.app,
    message: payload.message, memories: payload.memories, turns: payload.turns,
  };
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function dayKey(time) {
  const date = new Date(time);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
