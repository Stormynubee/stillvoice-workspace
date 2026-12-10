import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const PASSPHRASE = /^[\s\S]{8,128}$/;

export function createGrownupVerifier(passphrase, salt = randomBytes(16)) {
  if (!PASSPHRASE.test(passphrase ?? '')) return null;
  return {
    salt: salt.toString('base64'),
    hash: scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('base64'),
  };
}

export function grownupMatches(passphrase, verifier) {
  if (!verifier || !PASSPHRASE.test(passphrase ?? '')) return false;
  const expected = Buffer.from(verifier.hash, 'base64');
  const actual = scryptSync(passphrase, Buffer.from(verifier.salt, 'base64'), expected.length, {
    N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024,
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
