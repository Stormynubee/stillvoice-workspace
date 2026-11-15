import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export function squirrelShortcutOption(args) {
  if (args.includes('--squirrel-install') || args.includes('--squirrel-updated')) return '--createShortcut';
  if (args.includes('--squirrel-uninstall')) return '--removeShortcut';
  if (args.includes('--squirrel-obsolete')) return '';
  return null;
}

export async function completeSquirrelEvent(executable, option) {
  if (!option) return;
  const updater = resolve(dirname(executable), '..', 'Update.exe');
  if (!existsSync(updater)) return;
  await run(updater, [option, basename(executable)], {
    shell: false,
    windowsHide: true,
    timeout: 10_000,
  });
}
