import { apps } from './workspace.mjs';

const profiles = new Map([
  ['focused', { app: 'focus', appearance: { dnd: true } }],
  ['overwhelmed', { app: 'stillvoice', appearance: { quiet: true, dnd: true } }],
  ['tired', { app: null, appearance: { largeText: true, reducedMotion: true, brightness: 88 } }],
  ['steady', { app: null }],
]);

export function bootProfile(mood, savedApp) {
  const profile = profiles.get(mood);
  const resumeApp = apps.some(app => app.id === savedApp) ? savedApp : null;
  const canOpenMoodTool = resumeApp === null || resumeApp === 'study';
  return {
    mood: profile ? mood : '',
    app: profile?.app === null ? null : canOpenMoodTool ? profile?.app ?? resumeApp : resumeApp,
    appearance: profile?.appearance ?? {},
  };
}
