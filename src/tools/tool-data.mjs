const NUMBER_TOKEN = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i

export function calculate(expression) {
  if (!expression.trim() || expression.length > 160) throw new Error('Enter a valid calculation.')
  const source = expression.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-')
  let position = 0

  function take(...symbols) {
    while (/\s/.test(source[position] || '')) position++
    if (!symbols.includes(source[position])) return undefined
    return source[position++]
  }

  function primary() {
    if (take('(')) {
      const value = sum()
      if (!take(')')) throw new Error('Enter a valid calculation with matching parentheses.')
      return value
    }
    const match = source.slice(position).match(NUMBER_TOKEN)
    if (!match) throw new Error('Enter a valid calculation.')
    position += match[0].length
    return Number(match[0])
  }

  function power() {
    let value = primary()
    while (take('%')) value /= 100
    return take('^') ? value ** signed() : value
  }

  function signed() {
    const sign = take('+', '-')
    if (sign) return sign === '-' ? -signed() : signed()
    return power()
  }

  function product() {
    let value = signed()
    let operator = take('*', '/')
    while (operator) {
      const right = signed()
      value = operator === '*' ? value * right : value / right
      operator = take('*', '/')
    }
    return value
  }

  function sum() {
    let value = product()
    let operator = take('+', '-')
    while (operator) {
      const right = product()
      value = operator === '+' ? value + right : value - right
      operator = take('+', '-')
    }
    return value
  }

  const result = sum()
  if (position !== source.length) throw new Error('Enter a valid calculation.')
  if (!Number.isFinite(result)) throw new Error('The answer must be finite.')
  return Object.is(result, -0) ? 0 : Number(result.toPrecision(14))
}

export function csv(rows) {
  return rows.map((row) => row.map((cell) => {
    const value = String(cell ?? '')
    const unsafe = /^[\t\r\n]|^\s*[=+\-@]/u.test(value.normalize('NFKC'))
    return `"${unsafe ? "'" : ''}${value.replaceAll('"', '""')}"`
  }).join(',')).join('\r\n') + '\r\n'
}

export function parseDeck(source, makeId = () => crypto.randomUUID()) {
  const parsed = JSON.parse(source)
  const sourceCards = Array.isArray(parsed) ? parsed : parsed?.cards
  if (!Array.isArray(sourceCards)) throw new Error('Choose an exported flashcard deck.')
  return sourceCards.slice(0, 200).flatMap((card) => {
    const front = typeof card?.front === 'string' ? card.front.trim().slice(0, 500) : ''
    const back = typeof card?.back === 'string' ? card.back.trim().slice(0, 1500) : ''
    return front && back ? [{ id: makeId(), front, back }] : []
  })
}

export function parseLabEntry(source, dateFallback, makeId = () => crypto.randomUUID()) {
  const data = JSON.parse(source)
  const entry = data?.entry
  if (!entry || typeof entry.title !== 'string') throw new Error('Choose an exported lab notebook entry.')
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : ''
  const timestamp = typeof entry.date === 'string' ? Date.parse(`${entry.date}T00:00:00Z`) : NaN
  const date = Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === entry.date
    ? entry.date : dateFallback
  return {
    id: makeId(),
    title: text(entry.title.trim(), 120) || 'Untitled experiment',
    date,
    question: text(entry.question, 2500),
    method: text(entry.method, 2500),
    observations: text(entry.observations, 2500),
    conclusion: text(entry.conclusion, 2500),
    readings: (Array.isArray(entry.readings) ? entry.readings : []).slice(0, 80).flatMap((reading) => {
      const label = text(reading?.label, 150)
      const value = Number.isFinite(reading?.value) ? text(String(reading.value), 40) : text(reading?.value, 40)
      const unit = text(reading?.unit, 40)
      return label || value || unit ? [{ id: makeId(), label, value, unit }] : []
    }),
  }
}

export function savePosition(clientX, clientY, rect) {
  if (!(rect.width > 0 && rect.height > 0)) return null
  const clamp = (value) => Math.round(Math.min(100, Math.max(0, value)) * 100) / 100
  return [clamp((clientX - rect.left) / rect.width * 100), clamp((clientY - rect.top) / rect.height * 100)]
}

export function toolList(state, key) {
  return Array.isArray(state?.tools?.[key]) ? state.tools[key] : []
}

export function toolValue(state, key, fallback) {
  const value = state?.tools?.[key]
  return value != null && typeof value === typeof fallback ? value : fallback
}
