import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { AudioLines, Square, X } from 'lucide-react'
import { createNumberedNavigation } from '../core/voice-navigation.mjs'
import './voice-navigation.css'

function visibleTarget(element) {
  if (!element.isConnected || element.disabled || element.getAttribute('aria-disabled') === 'true' ||
      element.closest('[hidden], [inert], [aria-hidden="true"]') || !element.getClientRects().length) return null
  const style = getComputedStyle(element)
  if (style.visibility !== 'visible' || style.opacity === '0') return null
  const rect = element.getBoundingClientRect()
  const middleX = rect.left + rect.width / 2
  const middleY = rect.top + rect.height / 2
  if (!rect.width || !rect.height || middleX < 0 || middleX > innerWidth || middleY < 0 || middleY > innerHeight) return null
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent)
    if (overflowX === 'visible' && overflowY === 'visible') continue
    const bounds = parent.getBoundingClientRect()
    if (overflowX !== 'visible' && (middleX < bounds.left || middleX > bounds.right)) return null
    if (overflowY !== 'visible' && (middleY < bounds.top || middleY > bounds.bottom)) return null
  }
  return { left: Math.max(3, rect.left - 6), top: Math.max(3, rect.top - 7) }
}

function targetLabel(element) {
  return (element.dataset.voiceLabel || element.getAttribute('aria-label') || element.textContent).trim()
}

export function useNumberedNavigation(scope, root) {
  const [navigation] = useState(createNumberedNavigation)
  const [targets, setTargets] = useState([])
  const clear = useCallback(() => {
    navigation.clear()
    setTargets(previous => previous.length ? [] : previous)
  }, [navigation])

  useLayoutEffect(clear, [scope, clear])
  useEffect(() => {
    if (!targets.length) return
    function onScroll(event) {
      if (event.target === document || targets.some(target => event.target instanceof Element && event.target.contains(target.element))) clear()
    }
    window.addEventListener('resize', clear)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', clear)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [targets, clear])

  function show(container) {
    const area = container ? root.current?.querySelector(container) : root.current
    const choices = Array.from(area?.querySelectorAll('button[type="button"][data-voice-nav]') ?? []).flatMap(element => {
      const position = visibleTarget(element)
      const label = targetLabel(element)
      return position && label ? [{ id: element.dataset.voiceNav, element, label, ...position }] : []
    })
    const listed = navigation.show(scope, choices)
    setTargets(listed)
    return listed.length
  }

  function activate(number, generation) {
    const target = navigation.take(scope, generation, number, item => {
      if (!root.current?.contains(item.element) || item.element.dataset.voiceNav !== item.id || targetLabel(item.element) !== item.label) return false
      const position = visibleTarget(item.element)
      return position && Math.abs(position.left - item.left) <= 1 && Math.abs(position.top - item.top) <= 1
    })
    if (!target) return false
    setTargets([])
    target.element.focus({ preventScroll: true })
    target.element.click()
    return true
  }

  return { navigation, targets, show, activate, clear }
}

export function NumberedNavigation({ targets, voice, close }) {
  if (!targets.length) return null
  return <div className="numbered-navigation" aria-label="Numbered controls">
    <ol className="voice-number-list" aria-label="Available numbers">
      {targets.map(item => <li key={item.id}>{item.number}. {item.label}</li>)}
    </ol>
    {targets.map(item => <span className="voice-number" aria-hidden="true" key={item.id}
      style={{ left: item.left, top: item.top }}>{item.number}</span>)}
    <div className="voice-number-toolbar">
      {voice.available && <button className="button" type="button" data-gesture disabled={voice.busy && !voice.listening}
        onClick={voice.listening ? voice.submit : voice.start}>
        {voice.listening ? <><Square size={16} aria-hidden="true" /> Send voice command</>
          : <><AudioLines size={17} aria-hidden="true" /> Speak selection</>}
      </button>}
      <button className="button voice-number-close" type="button" data-gesture aria-label="Hide numbers"
        onClick={close}><X size={17} aria-hidden="true" /></button>
      <span role="status" className="voice-number-status">{voice.message || 'Say “choose number” and a number.'}</span>
    </div>
  </div>
}
