export function commandKey(event) {
  if (event.repeat || event.isAutoRepeat || event.altKey || event.alt) return null;
  const ctrl = event.ctrlKey ?? event.control;
  const shift = event.shiftKey ?? event.shift;
  const meta = event.metaKey ?? event.meta;
  if (ctrl && !meta && !shift && (event.code === 'Backslash' || event.key === '\\')) return 'lock';
  if (ctrl && shift && (event.code === 'Space' || event.key === ' ') && !meta) return 'start';
  if (!ctrl && !shift && (event.code === 'MetaLeft' || event.code === 'MetaRight' || event.key === 'Meta')) return 'meta';
  return null;
}

export function publicHttps(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const name = url.hostname.toLowerCase().replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !name.includes('.') || !/[a-z]/i.test(name) || name.includes(':') ||
        /(?:^|\.)(?:localhost|local|internal|lan|home\.arpa|invalid|test)$/.test(name)) return null;
    return url.href;
  } catch {
    return null;
  }
}
