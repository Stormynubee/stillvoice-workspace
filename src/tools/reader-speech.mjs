export function localReadbackVoice(voices, language = '') {
  const local = voices.filter((voice) => voice.localService === true)
  const normalized = language.toLowerCase()
  const family = normalized.split('-')[0]
  return local.find((voice) => voice.lang.toLowerCase() === normalized)
    || local.find((voice) => voice.lang.toLowerCase().split('-')[0] === family)
    || local.find((voice) => voice.default)
    || local[0]
}

export function readbackChunks(value, maximum = 280) {
  const text = value.trim().replace(/\s+/gu, ' ')
  const limit = Math.max(2, maximum)
  const chunks = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(text.length, start + limit)
    if (end < text.length) {
      const sentence = Array.from(text.slice(start, end + 1).matchAll(/[.!?;।]["'”’)]?(?=\s)/gu)).at(-1)
      const boundary = sentence && sentence.index + sentence[0].length >= limit / 2
        ? start + sentence.index + sentence[0].length : text.lastIndexOf(' ', end)
      if (boundary > start) end = boundary
      else if (/[\uD800-\uDBFF]/u.test(text[end - 1])) end--
    }
    chunks.push(text.slice(start, end))
    start = end + Number(text[end] === ' ')
  }
  return chunks
}
