import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function createStudySettings({ directory, safeStorage }) {
  const file = join(directory, 'study-bridge.json');
  let value = {};
  try { value = JSON.parse(await readFile(file, 'utf8')); }
  catch { /* Missing or unusable config fails closed. */ }
  if (!value || Array.isArray(value) || typeof value !== 'object') value = {};
  let queue = Promise.resolve();
  const available = () => safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text');
  return {
    available,
    current: () => value,
    encrypt(secret) {
      if (!available()) throw Error('Secure storage is unavailable on this PC.');
      return safeStorage.encryptString(secret).toString('base64');
    },
    decrypt(field) {
      if (!available() || typeof value[field] !== 'string') return '';
      try { return safeStorage.decryptString(Buffer.from(value[field], 'base64')); }
      catch { return ''; }
    },
    set(patch) {
      const task = queue.then(async () => {
        const next = { ...value, ...patch };
        const temp = file + '.' + randomUUID() + '.tmp';
        try {
          await writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: 'wx', flush: true });
          await rename(temp, file);
          value = next;
        } finally { await rm(temp, { force: true }).catch(() => {}); }
      });
      queue = task.catch(() => {});
      return task;
    },
  };
}
