import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { calmSession, phaseAt, powerAllowed, powerSession, stopToCalm, tickHold } from '../src/companion/breath/patterns.mjs';
import { chooseChip, enterLowStim, exitLowStim, holdBridge, movementOffer, offersFor, playbackGain } from '../src/companion/calm/session.mjs';
import { createGrownupVerifier, grownupMatches } from '../src/companion/calm/grownup.mjs';
import { checkManifest, sealCloudKey, selectTier } from '../src/companion/voice/tier.mjs';

test('each calm pattern keeps its phase lengths and the requested total', () => {
  const cyclic = calmSession('cyclic-sigh', { minutes: 1 });
  assert.deepEqual(cyclic.phases.filter(step => step.name !== 'rest').slice(0, 3).map(step => step.ms), [2000, 1000, 6000]);
  assert.ok(Math.abs(cyclic.totalMs - 60_000) <= 50);
  const extended = calmSession('extended-exhale', { minutes: 1 });
  assert.deepEqual(extended.phases.slice(0, 2).map(step => step.ms), [4000, 6000]);
  assert.equal(extended.totalMs, 60_000);
  const box = calmSession('box', { minutes: 1 });
  assert.deepEqual(box.phases.filter(step => step.name !== 'rest').slice(0, 4).map(step => step.ms), [4000, 4000, 4000, 4000]);
  const open = calmSession('box', { minutes: 1, dropHolds: true });
  assert.equal(open.phases.some(step => step.name === 'hold'), false);
  const lake = calmSession('lake', { minutes: 1 });
  assert.equal(lake.phases.length, 12);
  assert.ok(lake.phases.every(step => step.ms === 5000));
  assert.equal(lake.totalMs, 60_000);
  const traditional = calmSession('four-seven-eight', { minutes: 1 });
  assert.equal(traditional.evidence, 'traditional; weaker evidence');
  assert.deepEqual(traditional.phases.filter(step => step.name !== 'rest').slice(0, 3).map(step => step.ms), [4000, 7000, 8000]);
  assert.ok(Math.abs(traditional.totalMs - 60_000) <= 50);
  assert.equal(phaseAt(lake, 5000).name, 'exhale');
});

test('power breathing stays inside the limits and ends a hold at 60 seconds', () => {
  const session = powerSession();
  assert.equal(session.rounds.length, 3);
  for (const round of session.rounds) {
    assert.equal(round.breaths.filter(step => step.name === 'inhale').length, 30);
    assert.equal(round.hold.maxMs, 60_000);
    assert.equal(round.hold.forced, false);
    assert.equal(round.recovery.length, 2);
  }
  assert.equal(session.closing.totalMs, 60_000);
  assert.equal(tickHold(59_000).ended, false);
  assert.deepEqual(tickHold(60_000), { ended: true, cue: 'breathe in now' });
  assert.equal(stopToCalm().cue, 'Breathe in your own time');
});

test('the safety gate asks again every time and locks under 18', () => {
  assert.equal(powerAllowed({ seated: true, awayFromWater: false, ageBand: '18-plus' }).ok, false);
  assert.equal(powerAllowed({ seated: false, awayFromWater: true, ageBand: '18-plus' }).ok, false);
  assert.equal(powerAllowed({ seated: true, awayFromWater: true, ageBand: '18-plus' }).ok, true);
  assert.equal(powerAllowed({ seated: true, awayFromWater: true, ageBand: '13-17', unlocked: false }).reason, 'locked');
  assert.equal(powerAllowed({ seated: true, awayFromWater: true, ageBand: '13-17', unlocked: true }).ok, true);
  assert.equal(powerAllowed({ seated: true, awayFromWater: true, ageBand: '18-plus', focusLocked: true }).reason, 'place');
  assert.equal(powerAllowed({ seated: true, awayFromWater: true, ageBand: '18-plus', lowStim: true }).reason, 'place');
});

test('a grown-up unlock refuses the wrong passphrase and does not log the verifier', () => {
  const logs = [];
  const original = console.log;
  console.log = (...parts) => logs.push(parts.join(' '));
  try {
    const verifier = createGrownupVerifier('grown-up-secret');
    assert.equal(grownupMatches('wrong-pass', verifier), false);
    assert.equal(grownupMatches('grown-up-secret', verifier), true);
    assert.equal(logs.some(line => line.includes(verifier.hash) || line.includes('grown-up-secret')), false);
  } finally {
    console.log = original;
  }
  const source = readFileSync(new URL('../src/companion/calm/grownup.mjs', import.meta.url), 'utf8');
  assert.equal(source.includes('console.'), false);
});

test('power breathing is not offered from the companion, the ladder, or Too much', () => {
  for (const surface of ['too-much', 'ladder', 'companion']) {
    assert.equal(offersFor(surface).includes('power'), false);
  }
  assert.deepEqual(offersFor('energise'), ['power']);
  assert.equal(offersFor('ladder')[0], 'cyclic-sigh');
});

test('low-stim restores the exact previous settings and queues bridge previews', () => {
  const previous = { quiet: false, reducedMotion: false, wallpaper: 'lake', volume: 0.4, focusLock: false, currentApp: 'write' };
  const entered = enterLowStim(previous);
  assert.equal(entered.active.stuck, 'paused');
  assert.equal(entered.active.bridge, 'queued');
  assert.equal(entered.active.focusLock, false);
  assert.equal(entered.active.cream, '#FBF8F3');
  assert.deepEqual(exitLowStim(entered), previous);
  const queued = holdBridge([], { id: 'a', text: 'note' }, true);
  assert.equal(queued.visible, null);
  assert.equal(queued.queue.length, 1);
  const next = holdBridge(queued.queue, { id: 'b' }, true);
  assert.deepEqual(next.queue.map(item => item.id), ['a', 'b']);
  assert.equal(playbackGain(1, 0), 0);
  assert.ok(playbackGain(1, 1000) <= 0.6);
});

test('too-much chips are not saved or sent', () => {
  const choice = chooseChip('thoughts');
  assert.equal(choice.suggestion, 'cyclic-sigh');
  assert.equal(choice.saved, false);
  assert.equal(choice.sent, false);
  assert.equal(movementOffer(49, false), null);
  assert.equal(movementOffer(50, false), 'movement');
  assert.equal(movementOffer(80, true), null);
});

test('voice tiers fall back in order and Odia never uses Hindi', () => {
  assert.equal(selectTier({ language: 'en', humanReady: true, neuralReady: true }).tier, 'human');
  assert.equal(selectTier({ language: 'en', neuralReady: true, neuralLanguage: 'en' }).tier, 'neural');
  assert.equal(selectTier({ language: 'en', cloudEnabled: true }).tier, 'cloud');
  assert.equal(selectTier({ language: 'en', systemLanguages: ['en'] }).tier, 'system');
  const odia = selectTier({ language: 'or', neuralReady: true, neuralLanguage: 'hi', systemLanguages: ['hi'] });
  assert.equal(odia.tier, 'text');
  assert.equal(odia.notice, 'No Odia voice installed');
  assert.equal(selectTier({ language: 'or', humanReady: true }).tier, 'human');
});

test('a voice manifest with the wrong hash fails closed', () => {
  assert.equal(checkManifest({ model: Buffer.from('hello') }, { model: 'abc' }).ok, false);
  assert.equal(checkManifest({}, { model: 'abc' }).ok, false);
  assert.equal(checkManifest({}, {}).ok, false);
});

test('a cloud voice key is sealed and stays out of the renderer view', () => {
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from('sealed:' + value),
  };
  const saved = sealCloudKey(safeStorage, 'sk-test-key');
  assert.equal(saved.renderer.keySaved, true);
  assert.equal(JSON.stringify(saved.renderer).includes('sk-test-key'), false);
  assert.notEqual(saved.stored, 'sk-test-key');
  assert.equal(sealCloudKey({ isEncryptionAvailable: () => false }, 'sk-test-key').ok, false);
});
