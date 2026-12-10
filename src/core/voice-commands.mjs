import { apps } from './workspace.mjs';
import { MAX_VOICE_TARGETS } from './voice-navigation.mjs';

const appAliases = new Map(apps.map(({ id, name }) => [name.toLowerCase(), id]));
appAliases.set('right', 'write');
const units = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function parseMinutes(text) {
  if (/^[0-9]{1,3}$/.test(text)) return Number(text);
  if (text === 'one hundred') return 100;
  if (text.startsWith('one hundred ')) {
    const remainder = text.replace(/^one hundred (?:and )?/, '');
    return remainder.startsWith('one hundred') ? NaN : 100 + belowHundred(remainder);
  }
  return belowHundred(text);
}

function belowHundred(text) {
  const direct = units.indexOf(text);
  if (direct >= 0) return direct;
  const [prefix, suffix, extra] = text.split(' ');
  const decade = tens.indexOf(prefix);
  const remainder = suffix === undefined ? 0 : units.indexOf(suffix);
  return !extra && decade >= 2 && remainder >= 0 && remainder <= 9 ? decade * 10 + remainder : NaN;
}

const knownCommands = new Map([
  ['open quill', { kind: 'open-assistant' }],
  ['start focus', { kind: 'start-focus' }],
  ['start focus timer', { kind: 'start-focus' }],
  ['pause timer', { kind: 'pause-focus' }],
  ['pause focus', { kind: 'pause-focus' }],
  ['resume timer', { kind: 'resume-focus' }],
  ['resume focus', { kind: 'resume-focus' }],
  ['take a break', { kind: 'take-break' }],
  ['resume workspace', { kind: 'resume-workspace' }],
  ['return to workspace', { kind: 'return-workspace' }],
  ['back to workspace', { kind: 'return-workspace' }],
  ['read this back', { kind: 'read-draft' }],
  ['stop reading', { kind: 'stop-audio' }],
  ['undo', { kind: 'undo-draft' }],
  ['undo last edit', { kind: 'undo-draft' }],
  ['start dictation', { kind: 'start-dictation' }],
  ['insert transcript', { kind: 'insert-transcript' }],
  ['discard transcript', { kind: 'discard-transcript' }],
  ['pause camera', { kind: 'pause-camera' }],
  ['mute microphone', { kind: 'mute-mic' }],
  ['lower volume', { kind: 'change-volume', direction: -1 }],
  ['raise volume', { kind: 'change-volume', direction: 1 }],
  ['increase text size', { kind: 'large-text' }],
  ['show numbers', { kind: 'show-numbers' }],
  ['hide numbers', { kind: 'hide-numbers' }],
  ['scroll up', { kind: 'scroll', direction: -1 }],
  ['scroll down', { kind: 'scroll', direction: 1 }],
  ['previous page', { kind: 'reader-page', direction: -1 }],
  ['next page', { kind: 'reader-page', direction: 1 }],
  ['go back', { kind: 'go-back' }],
  ['too much', { kind: 'too-much' }],
  ['i need quiet', { kind: 'too-much' }],
  ['बहुत हो गया', { kind: 'too-much' }],
  ['मुझे शांति चाहिए', { kind: 'too-much' }],
  ['ବହୁତ ହୋଇଗଲା', { kind: 'too-much' }],
  ['ମୋତେ ଶାନ୍ତି ଦରକାର', { kind: 'too-much' }],
  ['stop', { kind: 'calm-stop' }],
  ['snap left', { kind: 'pc', action: 'snap', params: { side: 'left' } }],
  ['snap right', { kind: 'pc', action: 'snap', params: { side: 'right' } }],
  ['minimise this', { kind: 'pc', action: 'window-op', params: { op: 'minimize' } }],
  ['minimize this', { kind: 'pc', action: 'window-op', params: { op: 'minimize' } }],
  ['volume up', { kind: 'pc', action: 'volume', params: { op: 'up' } }],
  ['volume down', { kind: 'pc', action: 'volume', params: { op: 'down' } }],
  ['volume mute', { kind: 'pc', action: 'volume', params: { op: 'mute' } }],
  ['pause music', { kind: 'pc', action: 'media', params: { op: 'pause' } }],
  ['open downloads', { kind: 'pc', action: 'open-folder', params: { name: 'downloads' } }],
  ['open bluetooth settings', { kind: 'pc', action: 'open-settings', params: { name: 'bluetooth' } }],
  ['show my windows', { kind: 'pc', action: 'list-windows', params: {} }],
  ['lock the pc', { kind: 'pc', action: 'power', params: { op: 'lock' } }],
  ["i'm stuck", { kind: 'stuck' }],
  ['im stuck', { kind: 'stuck' }],
  ['help me', { kind: 'stuck' }],
  ['मैं अटक गया', { kind: 'stuck' }],
  ['मदद करो', { kind: 'stuck' }],
  ['ମୁଁ ଅଟକିଛି', { kind: 'stuck' }],
  ['ସାହାଯ୍ୟ କର', { kind: 'stuck' }],
]);

export function voiceCommand(text) {
  if (typeof text !== 'string' || text.length > 180) return null;
  const phrase = text.toLowerCase().normalize('NFKC').trim().replace(/[.?!]+$/, '')
    .replace(/[\s\p{Dash_Punctuation}]+/gu, ' ').trim().replace(/\btimeer$/, 'timer');
  const command = knownCommands.get(phrase);
  if (command) return { ...command };
  const target = /^(?:select (?:number )?|choose number )(.+)$/.exec(phrase)?.[1];
  if (target) {
    const number = /^\d{1,2}$/.test(target) ? Number(target) : belowHundred(target);
    return Number.isInteger(number) && number >= 1 && number <= MAX_VOICE_TARGETS ? { kind: 'select-number', number } : null;
  }
  const appName = /^open (?:my |the )?(.+)$/.exec(phrase)?.[1];
  if (appAliases.has(appName)) return { kind: 'open-app', appId: appAliases.get(appName) };
  const subject = /^resume (?:subject )?(.+)$/.exec(phrase)?.[1];
  if (subject && subject.length <= 80) return { kind: 'resume-subject', subject };
  const duration = /^start (?:a |at )?(.+) minutes? (?:focus )?timer$/.exec(phrase)?.[1];
  const minutes = duration ? parseMinutes(duration) : NaN;
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 180 ? { kind: 'start-focus', minutes } : null;
}
