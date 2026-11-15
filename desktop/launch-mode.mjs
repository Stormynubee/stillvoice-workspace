export function launchMode(args) {
  const modes = args.filter(arg => arg.startsWith('--mode='));
  return modes.length === 1 && modes[0] === '--mode=overlay' ? 'overlay' : 'dev';
}

export function demoAccountSid(args) {
  const entries = args.filter(arg => arg.startsWith('--demo-sid='));
  const sid = entries.length === 1 ? entries[0].slice('--demo-sid='.length) : '';
  return /^S-1-5-21-(?:\d{1,10}-){3}\d{1,10}$/.test(sid) ? sid : null;
}
