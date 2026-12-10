import { createHash } from 'node:crypto';

export function selectTier({
  language = 'en', humanReady = false, neuralReady = false, neuralLanguage = '', cloudEnabled = false, systemLanguages = [],
} = {}) {
  if (language === 'or') {
    if (humanReady) return { tier: 'human', language: 'or', credit: true };
    if (systemLanguages.includes('or')) return { tier: 'system', language: 'or' };
    return { tier: 'text', language: 'or', notice: 'No Odia voice installed' };
  }
  if (humanReady) return { tier: 'human', language, credit: true };
  if (neuralReady && neuralLanguage === language) return { tier: 'neural', language };
  if (cloudEnabled) return { tier: 'cloud', language, label: 'Voice made in the cloud' };
  if (systemLanguages.includes(language)) return { tier: 'system', language };
  return { tier: 'text', language, notice: 'No voice installed' };
}

export function checkManifest(files, expected) {
  if (!expected || typeof expected !== 'object' || !files) return { ok: false, reason: 'closed' };
  const names = Object.keys(expected);
  if (!names.length) return { ok: false, reason: 'closed' };
  for (const name of names) {
    const bytes = files[name];
    if (!bytes) return { ok: false, reason: 'missing' };
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== expected[name]) return { ok: false, reason: 'mismatch' };
  }
  return { ok: true };
}

export function sealCloudKey(safeStorage, key) {
  if (!safeStorage?.isEncryptionAvailable?.() || typeof key !== 'string' || key.length < 8) {
    return { ok: false, renderer: { keySaved: false } };
  }
  const stored = Buffer.from(safeStorage.encryptString(key)).toString('base64');
  return { ok: true, stored, renderer: { keySaved: true, provider: 'cloud' } };
}
