const controls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/

export function prepareTerminalDraft(value) {
  if (typeof value !== 'string' || !value.trim() || controls.test(value)) return null
  const text = value.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  const data = text.replace(/\n/g, '\r') + '\r'
  if (new TextEncoder().encode(data).length > 16384) return null
  return { data, lines: text.split('\n').length }
}
