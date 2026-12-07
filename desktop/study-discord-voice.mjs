import { STUDY_VOICE_MAX_BYTES, STUDY_VOICE_MAX_SECONDS } from './study-voice.mjs';

const IS_VOICE_MESSAGE = 8192;
const DOWNLOAD_TIMEOUT_MS = 8000;
const CDN_ATTACHMENT =
  /^https:\/\/cdn\.discordapp\.com(\/attachments\/([1-9]\d{0,19})\/([1-9]\d{0,19})\/([^/?#]+))(?:\?[^#]*)?$/;
const validSize = size => Number.isSafeInteger(size) && size > 0 && size <= STUDY_VOICE_MAX_BYTES;

function attachmentUrl(value, channelId, attachmentId) {
  if (typeof value !== 'string' || /[\u0000-\u0020\u007f\\#]/.test(value)) return null;
  const parsed = CDN_ATTACHMENT.exec(value);
  if (!parsed) return null;
  const [, path, channel, id, filename] = parsed;
  if ((channelId !== undefined && channelId !== channel) || (attachmentId !== undefined && attachmentId !== id)) return null;
  try {
    const name = decodeURIComponent(filename);
    if (name === '.' || name === '..' || /[/\\\u0000-\u001f\u007f]/.test(name)) return null;
    const url = new URL(value);
    // Validate the literal path before URL normalization can collapse dot segments or backslashes.
    return url.pathname === path ? url.href : null;
  } catch {
    return null;
  }
}

export function discordVoiceAttachment({ flags, attachments, channelId } = {}) {
  const bits = flags?.bitfield ?? flags;
  if (!Number.isSafeInteger(bits) || bits < 0 || !(bits & IS_VOICE_MESSAGE)
    || typeof channelId !== 'string' || typeof attachments?.values !== 'function') return null;
  const values = attachments.values();
  const first = values.next();
  if (first.done || !values.next().done) return null;
  const attachment = first.value;
  if (typeof attachment?.id !== 'string') return null;
  const contentType = attachment.contentType ?? attachment.content_type;
  const duration = attachment.duration ?? attachment.duration_secs;
  if (typeof contentType !== 'string' || !contentType.startsWith('audio/')
    || !Number.isFinite(duration) || duration <= 0 || duration > STUDY_VOICE_MAX_SECONDS
    || !validSize(attachment.size)) return null;
  const url = attachmentUrl(attachment.url, channelId, attachment.id);
  return url ? { url, size: attachment.size } : null;
}

function cancel(stream) {
  // Neither an uncooperative stream nor transport errors may delay cleanup or escape to the caller.
  try { void Promise.resolve(stream?.cancel()).catch(() => {}); } catch { /* best effort */ }
}

const canceled = () => new DOMException('Discord voice download canceled.', 'AbortError');
const failed = () => new Error('Could not download Discord voice.');

export async function downloadDiscordVoice(attachment, { fetchImpl = globalThis.fetch, signal } = {}) {
  if (signal?.aborted) throw canceled();
  const url = attachmentUrl(attachment?.url);
  if (!url || !validSize(attachment?.size)) throw new Error('Invalid Discord voice attachment.');

  const controller = new AbortController();
  const { promise: interrupted, reject: interrupt } = Promise.withResolvers();
  const abort = reason => {
    controller.abort(reason);
    interrupt(reason);
  };
  const onAbort = () => abort(canceled());
  const timer = setTimeout(() => abort(new Error('Discord voice download timed out.')), DOWNLOAD_TIMEOUT_MS);
  signal?.addEventListener('abort', onAbort, { once: true });

  let body;
  let reader;
  let complete = false;
  async function receive() {
    const response = await fetchImpl(url, {
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal,
    });
    if (controller.signal.aborted) {
      // Fetch may resolve after the deadline if it ignores its signal.
      cancel(response?.body);
      return;
    }
    body = response?.body;
    if (!response?.ok || response.redirected || (response.url && response.url !== url) || !body) throw failed();
    const declared = response.headers.get('content-length');
    if (declared !== null && (!/^\d+$/.test(declared) || !validSize(Number(declared)))) throw failed();

    reader = body.getReader();
    const bytes = Buffer.alloc(STUDY_VOICE_MAX_BYTES);
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (controller.signal.aborted) return;
      if (done) {
        if (!size) throw failed();
        complete = true;
        return bytes.subarray(0, size);
      }
      if (!(value instanceof Uint8Array) || !value.length || size + value.length > bytes.length) throw failed();
      bytes.set(value, size);
      size += value.length;
    }
  }

  try {
    if (signal?.aborted) onAbort();
    const bytes = await Promise.race([interrupted, controller.signal.aborted ? undefined : receive()]);
    controller.signal.throwIfAborted();
    return bytes;
  } catch {
    throw controller.signal.reason ?? failed();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
    if (!complete) cancel(reader ?? body);
    try { reader?.releaseLock(); } catch { /* best effort */ }
  }
}
