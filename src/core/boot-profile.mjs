import { apps } from './workspace.mjs';

const profiles = new Map([
  ['focused', { app: 'focus', appearance: { dnd: true } }],
  ['overwhelmed', { app: 'stillvoice', appearance: { quiet: true, dnd: true } }],
  ['tired', { appearance: { largeText: true, reducedMotion: true, brightness: 88 } }],
  ['steady', {}],
]);

export function bootProfile(mood, savedApp) {
  const profile = profiles.get(mood);
  const resumeApp = apps.some(app => app.id === savedApp) ? savedApp : 'study';
  return {
    mood: profile ? mood : '',
    app: resumeApp === 'study' ? profile?.app ?? resumeApp : resumeApp,
    appearance: profile?.appearance ?? {},
  };
}
