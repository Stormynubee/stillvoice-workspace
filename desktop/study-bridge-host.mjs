import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { publicStudyResult, studyAction, studyRequest } from '../server/study-wire.mjs';
import { createStudyDiscord, isDiscordStudyToken } from './study-discord.mjs';
import { createStudyProvider, STUDY_PROVIDER_MODELS } from './study-provider.mjs';
import { createStudySettings } from './study-settings.mjs';
import { createStudyTelegram } from './study-telegram.mjs';
import { decodeStudyVoice, STUDY_VOICE_MAX_BYTES, STUDY_VOICE_MAX_SECONDS } from './study-voice.mjs';

const unavailable = { ok: false, error: 'unavailable', message: 'Keep StillVoice awake, unlocked and open on the PC.' };
const invalid = { ok: false, error: 'invalid_request', message: 'This Study Bridge setting is not valid.' };
const configured = message => ({ ok: true, message });

export async function createStudyBridgeHost({
  directory, safeStorage, speech, available, send, selectDecoder, fetchImpl, createDiscordClient,
}) {
  const settings = await createStudySettings({ directory, safeStorage });
  const provider = createStudyProvider({ ...(fetchImpl ? { fetchImpl } : {}) });
  const tickets = new Map();
  let voiceReady = false;
  let providerCalls = [];
  let activeModel = null;
  let configuration = Promise.resolve();
  let closed = false;

  function invalidate(source) {
    if (!source) {
      telegram.invalidate();
      discord.invalidate();
    }
    for (const [ticket, pending] of tickets) if (!source || pending.source === source) {
      tickets.delete(ticket);
      clearTimeout(pending.timer);
      pending.resolve(unavailable);
    }
    if (!source || !source.startsWith('discord:')) activeModel?.abort();
    send('stillvoice:study:disconnect', source ?? null);
  }
  function dispatch(source, input, context) {
    const request = studyRequest(input);
    if (!request || !available() || closed || tickets.size) return Promise.resolve(unavailable);
    return new Promise(resolve => {
      const ticket = randomUUID();
      const timer = setTimeout(() => {
        tickets.delete(ticket);
        send('stillvoice:study:disconnect', source);
        resolve(unavailable);
      }, 15_000);
      tickets.set(ticket, { resolve, source, timer });
      // Transport metadata is a main-to-renderer envelope field, not part of the public v1 request.
      if (!send('stillvoice:study:request', { ticket, source, request, ...(context ? { context } : {}) })) {
        clearTimeout(timer);
        tickets.delete(ticket);
        resolve(unavailable);
      }
    });
  }
  async function checkDecoder() {
    const path = settings.current().decoder;
    voiceReady = Boolean(typeof path === 'string' && isAbsolute(path) &&
      /^ffmpeg(?:\.exe)?$/i.test(basename(path)) && await access(path).then(() => true, () => false));
  }
  const voiceAvailable = profile => voiceReady && speech.available(profile);
  async function transcribe(buffer, { signal }, profile) {
    if (!available() || !voiceAvailable(profile) || closed) return '';
    const wave = await decodeStudyVoice(buffer, { executable: settings.current().decoder, signal });
    if (!available() || closed) return '';
    return (await speech.transcribe(wave, { signal, profile })).text;
  }
  const telegram = createStudyTelegram({
    ...(fetchImpl ? { fetchImpl } : {}),
    dispatch: (source, request) => dispatch(source, request),
    saveOffset: offset => settings.set({ offset }),
    transcribe,
  });
  const discord = createStudyDiscord({
    createClient: createDiscordClient, dispatch, available, onDisconnect: invalidate,
    fetchImpl, transcribe: (buffer, options) => transcribe(buffer, options, 'discord'),
    voiceAvailable: () => voiceAvailable('discord'),
    redact: () => [settings.decrypt('telegramToken'), settings.decrypt('providerKey')],
  });
  await checkDecoder();

  function runTelegram() {
    const { telegramOn, offset, owner } = settings.current();
    const token = settings.decrypt('telegramToken');
    if (!closed && telegramOn === true && token) {
      try { telegram.start({ token, offset: Number.isSafeInteger(offset) && offset >= 0 ? offset : 0, owner: owner ?? null }); }
      catch { /* Corrupt settings remain stopped. */ }
    }
  }
  runTelegram();

  function runDiscord() {
    const { discordOn, discordOwner, companionMessaging } = settings.current();
    const token = settings.decrypt('discordToken');
    const started = !closed && discordOn === true && discord.start({ token, owner: discordOwner });
    if (started) discord.setMessaging(companionMessaging === true);
    return started;
  }
  runDiscord();

  async function interpret(text, { test = false } = {}) {
    const { providerEnabled, endpoint, model } = settings.current();
    const token = settings.decrypt('telegramToken');
    const discordToken = settings.decrypt('discordToken');
    if (closed || !available() || !providerEnabled || activeModel ||
      typeof text !== 'string' || text.length > 280 || !text.trim() ||
      (token && text.includes(token)) || (discordToken && text.includes(discordToken))) return null;
    const key = settings.decrypt('providerKey');
    if (!key || text.includes(key)) return null;
    const now = Date.now();
    providerCalls = providerCalls.filter(at => now - at < 60_000);
    if (providerCalls.length >= 8) return null;
    providerCalls.push(now);
    const controller = new AbortController();
    activeModel = controller;
    try { return studyAction(await provider.propose({ key, endpoint, model, text, signal: controller.signal })); }
    catch (error) {
      if (test && error.status === 401) throw Error('Command Code rejected the key.');
      if (test && (error.status === 403 || error.status === 404)) throw Error('This account or endpoint may not have access to the selected model.');
      if (test) throw Error('Command Code did not return a valid result. Check the endpoint, model and connection.');
      return null;
    } finally { if (activeModel === controller) activeModel = null; }
  }
  function status() {
    const { telegramOn, providerEnabled, endpoint, model } = settings.current();
    const connection = telegram.status();
    const pending = telegram.pending();
    return {
      secureStorage: settings.available(), telegramRunning: telegramOn === true && connection.state !== 'stopped',
      telegramState: connection.state, telegramError: connection.error,
      telegramConfigured: Boolean(settings.decrypt('telegramToken')),
      discord: {
        configured: Boolean(settings.decrypt('discordToken')), ...discord.status(),
        voice: Boolean(voiceAvailable('discord')), speech: speech.available('discord'),
        enhancedSpeech: speech.discordSpeechEnhanced?.() === true,
      },
      owner: connection.owner?.userId ?? null,
      pending: pending ? { id: pending.requestId, userId: pending.userId, expiresAt: pending.expiresAt } : null,
      voice: Boolean(voiceAvailable()), decoder: voiceReady, speech: speech.available(),
      voiceLimits: { seconds: STUDY_VOICE_MAX_SECONDS, bytes: STUDY_VOICE_MAX_BYTES },
      providerEnabled: providerEnabled === true, providerConfigured: Boolean(settings.decrypt('providerKey')),
      endpoint: endpoint === 'moat' ? 'moat' : 'provider', model: STUDY_PROVIDER_MODELS.includes(model) ? model : STUDY_PROVIDER_MODELS[0],
      models: STUDY_PROVIDER_MODELS,
    };
  }
  async function action(kind, input) {
    if (closed) return unavailable;
    switch (kind) {
      case 'status': return status();
      case 'discord:token': {
        if (!available() || !isDiscordStudyToken(input)) return invalid;
        const discordToken = settings.encrypt(input);
        await discord.stop();
        await settings.set({ discordToken, discordOn: true, discordOwner: null });
        runDiscord();
        return configured('Discord is starting. Create an invitation when the bot is connected.');
      }
      case 'discord:start':
        if (!available() || !isDiscordStudyToken(settings.decrypt('discordToken'))) return invalid;
        await discord.stop();
        await settings.set({ discordOn: true });
        runDiscord();
        return configured('Discord is starting.');
      case 'discord:stop':
      case 'discord:revoke': {
        if (!available()) return unavailable;
        discord.revoke();
        if (kind === 'discord:stop') await discord.stop();
        await settings.set({ discordOwner: null, ...(kind === 'discord:stop' ? { discordOn: false } : {}) });
        return configured(kind === 'discord:stop' ? 'Discord stopped and phone approval cleared.' : 'Discord phone approval revoked.');
      }
      case 'discord:invite': {
        const invite = discord.invite();
        return invite ? { ok: true, invite } : { ok: false, message: 'Connect the bot and revoke any old phone before pairing.' };
      }
      case 'discord:approve': {
        const owner = typeof input === 'string' && await discord.approve(input, discordOwner => settings.set({ discordOwner }));
        return owner ? configured('Discord sender approved.') : { ok: false, message: 'That request expired. Create a new code.' };
      }
      case 'discord:mode': {
        if (!available()) return unavailable;
        if (input !== 'review' && input !== 'instant') return invalid;
        return discord.setMode(input) ? configured(`Discord ${input === 'instant' ? 'Instant' : 'Review'} mode is active for this session.`)
          : { ok: false, message: 'Connect the Discord bot and approve an account before changing its mode.' };
      }
      case 'discord:messaging': {
        if (!available()) return unavailable;
        const on = input === true;
        discord.setMessaging(on);
        telegram.setMessaging(on);
        await settings.set({ companionMessaging: on });
        return configured(on
          ? 'Companion chat is on. Discord and Telegram messages are not end-to-end encrypted.'
          : 'Companion chat replies stay scripted.');
      }
      case 'token': {
        if (typeof input !== 'string' || !/^\d{1,20}:[A-Za-z0-9_-]{1,100}$/.test(input)) return invalid;
        const telegramToken = settings.encrypt(input);
        const owner = telegram.status().owner?.userId;
        if (owner) invalidate(`telegram:${owner}`);
        await telegram.stop();
        await settings.set({ telegramToken, offset: 0, owner: null, telegramOn: true });
        runTelegram();
        return configured('Telegram configured. Create a phone invitation.');
      }
      case 'start':
        if (!settings.decrypt('telegramToken')) return invalid;
        await telegram.stop();
        await settings.set({ telegramOn: true });
        runTelegram();
        return configured('Telegram started.');
      case 'stop':
      case 'revoke': {
        const owner = telegram.status().owner?.userId ?? settings.current().owner?.userId;
        if (owner) invalidate(`telegram:${owner}`);
        telegram.revoke();
        await telegram.stop();
        await settings.set({ owner: null, telegramOn: kind === 'revoke' });
        if (kind === 'revoke') runTelegram();
        return configured(kind === 'stop' ? 'Telegram stopped and phone approval cleared.' : 'Telegram phone approval revoked.');
      }
      case 'invite': return { ok: true, invite: telegram.invite() };
      case 'approve': {
        const owner = typeof input === 'string' && telegram.approve(input);
        if (!owner) return invalid;
        try { await settings.set({ owner }); } catch { telegram.revoke(); throw Error('Phone approval could not be saved.'); }
        return configured('Telegram phone approved.');
      }
      case 'decoder': {
        const chosen = await selectDecoder();
        if (!chosen) return configured('No change.');
        if (!/^ffmpeg(?:\.exe)?$/i.test(basename(chosen)) || !isAbsolute(chosen)) return invalid;
        await settings.set({ decoder: chosen });
        await checkDecoder();
        return configured(voiceReady ? 'Local voice decoder selected.' : 'The local voice decoder is not available.');
      }
      case 'provider': {
        const { key, endpoint, model, enabled } = input || {};
        if (!['provider', 'moat'].includes(endpoint) || !STUDY_PROVIDER_MODELS.includes(model) || typeof enabled !== 'boolean' ||
          (key !== undefined && (typeof key !== 'string' || !/^[A-Za-z0-9._~+/-]{1,500}={0,8}$/.test(key)))) return invalid;
        const providerKey = key ? settings.encrypt(key) : settings.current().providerKey;
        if (enabled && !providerKey) return { ok: false, message: 'Enter the Command Code key before enabling cloud help.' };
        activeModel?.abort();
        await settings.set({ providerKey, endpoint, model, providerEnabled: enabled });
        return configured(enabled ? 'Cloud help enabled for requests beginning with “Ask:”.' : 'Cloud help disabled.');
      }
      case 'test': {
        try {
          const result = await interpret('Open Study', { test: true });
          return result?.kind === 'open' && result.view === 'study' ? configured('The selected model returned a valid proposal.')
            : { ok: false, message: 'No valid proposal received. Check cloud settings and try again.' };
        } catch (error) { return { ok: false, message: error.message }; }
      }
      default: return invalid;
    }
  }
  return {
    configure(kind, input) {
      if (kind === 'status') return status();
      const job = configuration.then(() => action(kind, input));
      configuration = job.catch(() => {});
      return job.catch(() => ({ ok: false, message: 'Could not change the setting. Check secure storage and try again.' }));
    },
    interpret,
    invalidate,
    resume() { telegram.invalidate(); discord.invalidate(); },
    respond(ticket, result) {
      const pending = tickets.get(ticket);
      if (!pending) return false;
      tickets.delete(ticket);
      clearTimeout(pending.timer);
      pending.resolve(available() ? publicStudyResult(result) ?? invalid : unavailable);
      return true;
    },
    nudge(input) {
      const dnd = input?.dnd === true;
      const discordSent = discord.noteFocusEnded({ dnd });
      const telegramSent = telegram.noteFocusEnded({ dnd });
      return discordSent || telegramSent;
    },
    setCompanionAsk(ask) {
      discord.setCompanionAsk(ask);
      telegram.setCompanionAsk(ask);
    },
    publish(source, id, result) {
      if (typeof source !== 'string') return false;
      if (source.startsWith('discord:')) return discord.publish(source, id, publicStudyResult(result));
      return telegram.publish?.(source, id, publicStudyResult(result)) ?? false;
    },
    commandCode() {
      const current = settings.current();
      return {
        key: settings.decrypt('providerKey'),
        endpoint: current.endpoint === 'moat' ? 'moat' : 'provider',
        model: STUDY_PROVIDER_MODELS.includes(current.model) ? current.model : STUDY_PROVIDER_MODELS[0],
      };
    },
    close() { closed = true; invalidate(); return Promise.all([telegram.stop(), discord.stop()]); },
  };
}
