import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { checkManifest } from '../src/companion/voice/tier.mjs';

const manifestPath = fileURLToPath(new URL('../desktop/companion-voices.json', import.meta.url));
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const files = manifest.files || {};
const hashes = Object.values(files);
if (!hashes.length || hashes.some(hash => !/^[a-f0-9]{64}$/.test(hash))) {
  console.error('No verified voice hash is listed. Refusing to download.');
  process.exit(1);
}
const check = checkManifest({}, files);
if (!check.ok) {
  console.error('Voice files are not on disk yet. Download is refused until each file matches its hash.');
  process.exit(1);
}
console.log('Companion voice hashes verified.');
