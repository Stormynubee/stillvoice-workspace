import { randomBytes, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { phoneCompanionView } from '../src/companion/chat/commands.mjs';
import { publicStudyResult, studyRequest } from './study-wire.mjs';

const INVITE_LIFETIME = 120_000;
const SESSION_LIFETIME = 4 * 60 * 60_000;
const HOST_IDLE_LIFETIME = 120_000;
const HOST_RECONNECT_AFTER = 12_000;
const COMMAND_LIFETIME = 30_000;
const MAX_SESSIONS = 24;
const MAX_JSON_BYTES = 20_000;
const COMMANDS = new Set(['insert', 'undo', 'readBack', 'focus', 'break', 'resume', 'study']);
const DOCUMENT_COMMANDS = new Set(['insert', 'undo', 'readBack']);
const EDIT_COMMANDS = new Set(['insert', 'undo']);
const PUBLIC_ERRORS = new Set(['stale_document', 'unavailable', 'command_failed', 'command_expired', 'readback_unavailable']);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const newToken = () => randomBytes(24).toString('base64url');

function safeId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(value) ? value : null;
}

function integer(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function publicSnapshot(value) {
  if (!value || typeof value !== 'object') return null;
  const timer = value.timer;
  return {
    app: safeId(value.app) ?? 'home',
    documentId: safeId(value.documentId),
    revision: integer(value.revision),
    selectionStart: integer(value.selectionStart),
    selectionEnd: integer(value.selectionEnd),
    canEdit: value.canEdit === true,
    canUndo: value.canUndo === true,
    canReadBack: value.canReadBack === true,
    timer: timer && typeof timer === 'object' ? {
      phase: safeId(timer.phase),
      mode: safeId(timer.mode),
      status: safeId(timer.status),
      remainingMs: integer(timer.remainingMs),
      endsAt: timer.status === 'running' ? integer(timer.endsAt ?? timer.deadline) : null,
    } : null,
  };
}

function getLocalIps() {
  return Object.values(networkInterfaces()).flat().filter((entry) =>
    entry && entry.family === 'IPv4' && !entry.internal &&
    /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(entry.address)
  ).map((entry) => entry.address);
}

function loopback(remoteAddress) {
  return remoteAddress === '127.0.0.1' || remoteAddress === '::1' || remoteAddress === '::ffff:127.0.0.1';
}

async function parseBody(request) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_JSON_BYTES) chunks.push(chunk);
      else resolve(null);
    });
    request.on('end', () => {
      if (size > MAX_JSON_BYTES) return resolve(null);
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(value && typeof value === 'object' && !Array.isArray(value) ? value : null);
      } catch {
        resolve(null);
      }
    });
    request.on('error', () => resolve(null));
    request.on('aborted', () => resolve(null));
  });
}

function reply(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(body));
}

function requestOrigin(request, allowedHosts) {
  const host = request.headers.host;
  if (typeof host !== 'string' || !/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d{1,5})?$/i.test(host)) return null;
  try {
    const url = new URL((request.socket.encrypted ? 'https://' : 'http://') + host);
    return allowedHosts.has(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

export function createPairingMiddleware({ now = Date.now, lan = false, allowedHostname, extraCompanionBases = () => [] } = {}) {
  const hosts = new Map();
  const joins = new Map();
  const failedJoins = new Map();
  let studyEnabled = true;
  let localIps = getLocalIps();
  const baseHosts = [
    ...LOOPBACK_HOSTS,
    ...(allowedHostname ? [allowedHostname.toLowerCase()] : []),
  ];
  const allowedHosts = new Set([...baseHosts, ...localIps]);

  function sweep() {
    const timestamp = now();
    for (const [token, host] of hosts) {
      if (host.expiresAt <= timestamp || host.lastSeen + HOST_IDLE_LIFETIME <= timestamp ||
          (!host.phone && host.inviteExpiresAt <= timestamp)) {
        hosts.delete(token);
        if (host.phone) joins.delete(host.phone.token);
        continue;
      }
      if (host.phone && !host.phone.approved && host.phone.expiresAt <= timestamp) {
        joins.delete(host.phone.token);
        hosts.delete(token);
      }
      if (host.queued && host.queued.expiresAt <= timestamp) {
        host.result = { id: host.queued.command.id, ok: false, error: 'command_expired' };
        host.ack.set(host.result.id, host.result);
        host.queued = null;
      }
    }
    for (const [address, rate] of failedJoins) {
      if (rate.expiresAt <= timestamp) failedJoins.delete(address);
    }
  }

  function enqueue(host, body, response) {
    const id = safeId(body.id);
    const action = body.action;
    if (!id || !COMMANDS.has(action)) return reply(response, 400, { error: 'invalid_command' });
    if (host.ack.has(id)) return reply(response, 200, { result: host.ack.get(id) });
    if (action === 'study' && !studyEnabled) return reply(response, 403, { error: 'unavailable' });
    if (host.queued?.command.id === id) return reply(response, 202, { pending: true });
    if (host.queued) return reply(response, 409, { error: 'command_pending' });
    const command = { id, action, payload: {} };
    if (action === 'study') {
      const request = studyRequest(body.payload);
      if (!request) return reply(response, 400, { error: 'invalid_command' });
      command.payload = request;
    }
    if (DOCUMENT_COMMANDS.has(action)) {
      command.documentId = safeId(body.documentId);
      command.baseRevision = integer(body.baseRevision);
      const snapshot = host.snapshot;
      if (!snapshot || !command.documentId || command.baseRevision === null ||
          command.documentId !== snapshot.documentId || command.baseRevision !== snapshot.revision) {
        return reply(response, 409, { error: 'stale_document' });
      }
      if (EDIT_COMMANDS.has(action) && !snapshot.canEdit ||
          action === 'undo' && !snapshot.canUndo ||
          action === 'readBack' && !snapshot.canReadBack) {
        return reply(response, 403, { error: 'unavailable' });
      }
      if (action === 'insert') {
        command.selectionStart = integer(body.selectionStart);
        command.selectionEnd = integer(body.selectionEnd);
        if (command.selectionStart === null || command.selectionEnd === null ||
            command.selectionStart !== snapshot.selectionStart || command.selectionEnd !== snapshot.selectionEnd) {
          return reply(response, 409, { error: 'stale_document' });
        }
        const text = body.payload?.text;
        if (typeof text !== 'string' || !text.trim() || text.length > 1500) {
          return reply(response, 400, { error: 'invalid_text' });
        }
        command.payload.text = text;
      }
    }
    host.queued = { command, expiresAt: now() + COMMAND_LIFETIME };
    return reply(response, 202, { pending: true });
  }

  async function middleware(request, response, next, { companionOnly = false } = {}) {
    const rawPath = request.url?.split('?')[0] ?? '';
    if (!rawPath.startsWith('/api/pair/')) return next();
    const path = rawPath.slice('/api/pair/'.length);
    const extraBases = extraCompanionBases();
    const requestHosts = extraBases.length
      ? new Set([...allowedHosts, ...extraBases.map(base => new URL(base).hostname)]) : allowedHosts;
    const originUrl = requestOrigin(request, requestHosts);
    if (!originUrl || companionOnly && !extraBases.includes(originUrl.origin) ||
        request.headers['sec-fetch-site'] === 'cross-site' ||
        (request.headers.origin && request.headers.origin !== originUrl.origin)) {
      return reply(response, 403, { error: 'forbidden_origin' });
    }
    if (request.method !== 'POST') return reply(response, 405, { error: 'method_not_allowed' });
    if (!request.headers['content-type']?.match(/^application\/json(?:;|$)/i)) {
      return reply(response, 415, { error: 'json_required' });
    }
    const data = await parseBody(request);
    if (!data) return reply(response, 400, { error: 'invalid_request' });
    sweep();
    const authorization = request.headers.authorization ?? '';
    const credential = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const address = request.socket.remoteAddress ?? '';

    if (path === 'host/start') {
      if (!loopback(address)) return reply(response, 403, { error: 'host_must_be_local' });
      if (hosts.size >= MAX_SESSIONS) return reply(response, 429, { error: 'too_many_sessions' });
      const hostToken = newToken();
      const inviteToken = newToken();
      const issuedAt = now();
      let code;
      do {
        code = String(randomInt(1_000_000)).padStart(6, '0');
      } while ([...hosts.values()].some((host) => host.code === code));
      hosts.set(hostToken, {
        code, inviteToken, lastSeen: issuedAt, inviteExpiresAt: issuedAt + INVITE_LIFETIME,
        expiresAt: issuedAt + SESSION_LIFETIME, phone: null, snapshot: null,
        queued: null, result: null, ack: new Map(),
      });
      if (lan) {
        localIps = getLocalIps();
        for (const address of localIps) allowedHosts.add(address);
      }
      const port = originUrl.port ? ':' + originUrl.port : '';
      const advertised = !lan ? [] : request.socket.encrypted && allowedHostname
        ? [allowedHostname]
        : [...new Set([...(allowedHostname ? [allowedHostname] : []), ...localIps])];
      return reply(response, 200, {
        hostToken, code, inviteToken, expiresAt: issuedAt + INVITE_LIFETIME,
        companionBases: [...extraBases, ...advertised.map((hostname) => originUrl.protocol + '//' + hostname + port)],
      });
    }

    if (path === 'phone/join') {
      const rate = failedJoins.get(address);
      if (rate?.count >= 12) return reply(response, 429, { error: 'too_many_attempts' });
      const code = typeof data.code === 'string' && /^\d{6}$/.test(data.code) ? data.code : null;
      const invite = typeof data.inviteToken === 'string' && /^[\w-]{32}$/.test(data.inviteToken) ? data.inviteToken : null;
      const host = [...hosts.values()].find((candidate) =>
        !candidate.phone && ((code && candidate.code === code) || (invite && candidate.inviteToken === invite))
      );
      if (!host) {
        if (failedJoins.size < 256 || rate) {
          failedJoins.set(address, rate
            ? { count: rate.count + 1, expiresAt: rate.expiresAt }
            : { count: 1, expiresAt: now() + 60_000 });
        }
        return reply(response, 404, { error: 'invalid_or_expired_code' });
      }
      const phoneToken = newToken();
      const deviceName = data.deviceName === 'Second PC' ? 'Second PC' : 'Phone';
      host.phone = { token: phoneToken, id: newToken(), deviceName, expiresAt: now() + INVITE_LIFETIME,
        approved: false, ...(companionOnly ? { cableOrigin: originUrl.origin, address } : {}) };
      host.code = null;
      host.inviteToken = null;
      joins.set(phoneToken, host);
      return reply(response, 200, { phoneToken, status: 'pending', studyOnly: companionOnly });
    }

    if (path.startsWith('host/')) {
      if (!loopback(address)) return reply(response, 403, { error: 'host_must_be_local' });
      const host = hosts.get(credential);
      if (!host) return reply(response, 401, { error: 'session_closed' });
      if (path === 'host/sync') {
        host.lastSeen = now();
        if (data.snapshot) host.snapshot = publicSnapshot(data.snapshot);
        if (data.companion) host.companion = phoneCompanionView(data.companion);
        host.study = studyEnabled ? publicStudyResult(data.study) : null;
        const pending = host.phone && !host.phone.approved
          ? { id: host.phone.id, deviceName: host.phone.deviceName, expiresAt: host.phone.expiresAt } : null;
        return reply(response, 200, {
          connected: host.phone?.approved === true,
          pending,
          commands: host.queued ? [host.queued.command] : [],
        });
      }
      if (path === 'host/approve') {
        if (!host.phone || host.phone.approved || host.phone.id !== data.requestId) {
          return reply(response, 404, { error: 'no_pending_request' });
        }
        host.lastSeen = now();
        host.phone.approved = true;
        return reply(response, 200, { connected: true });
      }
      if (path === 'host/ack') {
        const confirmed = host.ack.get(data.id);
        if (confirmed) return reply(response, 200, { result: confirmed });
        if (!host.queued || host.queued.command.id !== data.id) {
          return reply(response, 404, { error: 'command_not_found' });
        }
        host.result = data.ok === true ? { id: data.id, ok: true } : {
          id: data.id, ok: false, error: PUBLIC_ERRORS.has(data.error) ? data.error : 'command_failed',
        };
        if (host.queued.command.action === 'study') {
          // Don't keep note bodies in the acknowledged-ID cache.
          const study = publicStudyResult(data.study);
          if (study) host.result.study = { ok: study.ok, ...(study.message ? { message: study.message } : {}) };
          host.study = publicStudyResult(data.studyView);
        }
        if (data.snapshot) host.snapshot = publicSnapshot(data.snapshot);
        host.ack.set(data.id, host.result);
        host.queued = null;
        if (host.ack.size > 1024) {
          if (host.phone) joins.delete(host.phone.token);
          hosts.delete(credential);
        }
        return reply(response, 200, { result: host.result });
      }
      if (path === 'host/revoke') {
        if (host.phone) joins.delete(host.phone.token);
        hosts.delete(credential);
        return reply(response, 200, { connected: false });
      }
    }

    if (path.startsWith('phone/')) {
      const host = joins.get(credential);
      if (!host) return reply(response, 401, { error: 'session_closed' });
      if (host.phone.cableOrigin
        ? !companionOnly || host.phone.cableOrigin !== originUrl.origin || host.phone.address !== address
        : companionOnly) return reply(response, 403, { error: 'unavailable' });
      if (path === 'phone/disconnect') {
        joins.delete(credential);
        for (const [key, record] of hosts) {
          if (record === host) hosts.delete(key);
        }
        return reply(response, 200, { connected: false });
      }
      if (path === 'phone/sync') {
        const online = now() - host.lastSeen < HOST_RECONNECT_AFTER;
        return reply(response, 200, host.phone.approved
          ? {
              status: online ? 'connected' : 'reconnecting',
              studyOnly: companionOnly,
              studyEnabled,
              ...(online ? {
                snapshot: companionOnly || !host.snapshot ? null : host.snapshot,
                result: host.result,
                ...(host.study ? { study: host.study } : {}),
              } : {}),
            }
          : { status: 'pending', studyOnly: companionOnly });
      }
      if (path === 'phone/command') {
        if (!host.phone.approved) return reply(response, 403, { error: 'not_approved' });
        if (now() - host.lastSeen >= HOST_RECONNECT_AFTER) {
          return reply(response, 409, { error: 'offline' });
        }
        if (companionOnly && data.action !== 'study') return reply(response, 403, { error: 'unavailable' });
        return enqueue(host, data, response);
      }
    }
    return reply(response, 404, { error: 'not_found' });
  }
  middleware.companionState = token => {
    const host = joins.get(token);
    if (!host?.phone?.approved) return null;
    return phoneCompanionView(host.companion || {});
  };
  middleware.setStudyEnabled = enabled => {
    studyEnabled = enabled;
    if (enabled) return;
    for (const host of hosts.values()) {
      host.study = null;
      if (host.queued?.command.action !== 'study') continue;
      const { id } = host.queued.command;
      host.result = { id, ok: false, error: 'unavailable' };
      host.ack.set(id, host.result);
      host.queued = null;
    }
  };
  middleware.closeCableSessions = origin => {
    for (const [token, host] of hosts) {
      if (host.phone?.cableOrigin !== origin) continue;
      joins.delete(host.phone.token);
      hosts.delete(token);
    }
  };
  return middleware;
}
