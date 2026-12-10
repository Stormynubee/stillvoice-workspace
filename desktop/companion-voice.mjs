import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createGrownupVerifier, grownupMatches } from '../src/companion/calm/grownup.mjs';
import { selectTier } from '../src/companion/voice/tier.mjs';

export async function createCompanionVoice({ directory, safeStorage }) {
  const file = join(directory, 'companion-voice.json');
  async function read() {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch { return { grownup: null, cloud: null }; }
  }
  async function write(value) {
    const temporary = file + '.tmp';
    await writeFile(temporary, JSON.stringify(value));
    await rename(temporary, file);
  }
  return {
    async handle(kind, input) {
      const current = await read();
      if (kind === 'voiceStatus') {
        return {
          ok: true,
          ...selectTier({ language: input?.language || 'en', humanReady: false, neuralReady: false, cloudEnabled: false, systemLanguages: [] }),
          keySaved: Boolean(current.cloud),
        };
      }
      if (kind === 'voiceSaveKey') {
        if (!safeStorage?.isEncryptionAvailable?.() || typeof input?.key !== 'string' || input.key.length < 8) {
          return { ok: false, keySaved: false };
        }
        current.cloud = Buffer.from(safeStorage.encryptString(input.key)).toString('base64');
        await write(current);
        return { ok: true, keySaved: true };
      }
      if (kind === 'voiceRemoveKey') {
        current.cloud = null;
        await write(current);
        return { ok: true, keySaved: false };
      }
      if (kind === 'grownupSet') {
        const verifier = createGrownupVerifier(input?.passphrase);
        if (!verifier) return { ok: false };
        current.grownup = verifier;
        await write(current);
        return { ok: true };
      }
      if (kind === 'grownupCheck') {
        return { ok: grownupMatches(input?.passphrase, current.grownup) };
      }
      return null;
    },
  };
}
