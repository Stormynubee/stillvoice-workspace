const ENABLE_LAN = '--lan';
const DISABLE_LAN = '--no-lan';

export function desktopLanMode(args, environmentSetting) {
  return !args.includes(DISABLE_LAN) && (args.includes(ENABLE_LAN) || environmentSetting === '1');
}

export function lanRelaunchArgs(argv, enabled) {
  const preserved = argv.slice(1).filter((arg) => arg !== ENABLE_LAN && arg !== DISABLE_LAN);
  return [...preserved, enabled ? ENABLE_LAN : DISABLE_LAN];
}
