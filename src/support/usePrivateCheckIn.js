import { useEffect, useRef, useState } from 'react'
import { advanceReminder, armReminder, focusBlockKey } from '../core/private-check-in.mjs'

function pageIsActive() {
  return document.visibilityState === 'visible' && document.hasFocus()
}

export function usePrivateCheckIn({ app, timer, clock, awake, locked, blocked, quiet, voiceActive, draftId }) {
  const [available, setAvailable] = useState(false)
  const [pageActive, setPageActive] = useState(pageIsActive)
  const [hold, setHold] = useState(false)
  const [reminder, setReminder] = useState(null)
  const [open, setOpen] = useState(false)
  const [canArm, setCanArm] = useState(false)
  const consumed = useRef(null)
  const held = useRef(false)
  const live = useRef({})
  const surface = available && !hold && pageActive && awake && !locked && !blocked && (app === 'focus' || app === 'write')
  const canRemind = surface && app === 'focus' && !quiet && !voiceActive && focusBlockKey(timer) !== null
  live.current = { timer, canRemind, surface }

  useEffect(() => {
    let liveCall = true
    const ask = globalThis.stillvoiceDesktop?.privateCheckInAvailable
    if (typeof ask !== 'function') return undefined
    Promise.resolve().then(() => ask()).then(value => {
      if (liveCall && value === true) setAvailable(true)
    }).catch(() => {})
    return () => { liveCall = false }
  }, [])

  useEffect(() => {
    if (!available) return undefined
    const invalidate = () => {
      setPageActive(false)
      setOpen(false)
      setReminder(null)
    }
    const restoreAttention = () => {
      if (pageIsActive()) setPageActive(true)
    }
    const onVisibility = () => { if (document.hidden) invalidate(); else restoreAttention() }
    window.addEventListener('blur', invalidate)
    window.addEventListener('focus', restoreAttention)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', invalidate)
    const stopSuspend = globalThis.stillvoiceDesktop?.onVoiceSuspended?.(invalidate)
    return () => {
      window.removeEventListener('blur', invalidate)
      window.removeEventListener('focus', restoreAttention)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', invalidate)
      stopSuspend?.()
    }
  }, [available])

  useEffect(() => {
    if (surface) return
    setOpen(false)
    setReminder(current => current?.kind === 'offer' ? null : current)
  }, [surface])

  useEffect(() => {
    if (app === 'focus') return
    setReminder(null)
  }, [app])

  const blockKey = focusBlockKey(timer)
  const seenKey = useRef(blockKey)
  useEffect(() => {
    if (seenKey.current === blockKey) return
    seenKey.current = blockKey
    if (consumed.current !== blockKey) consumed.current = null
    setReminder(current => current && current.key !== blockKey ? null : current)
  }, [blockKey])

  const seenDraft = useRef(draftId)
  useEffect(() => {
    if (seenDraft.current === draftId) return
    seenDraft.current = draftId
    setOpen(false)
  }, [draftId])

  useEffect(() => {
    if (!reminder) return undefined
    const next = advanceReminder(reminder, live.current.timer, {
      wallMs: Date.now(), monoMs: performance.now(), allowed: live.current.canRemind,
    })
    if (next === reminder) return undefined
    if (next?.kind === 'offer') consumed.current = next.key
    else if (next === null && reminder.kind === 'armed' && live.current.canRemind && focusBlockKey(live.current.timer) === reminder.key) {
      if (performance.now() - reminder.monoStart >= 11 * 60_000) consumed.current = reminder.key
    }
    setReminder(next)
    return undefined
  }, [clock, reminder, canRemind, timer])

  useEffect(() => {
    const key = focusBlockKey(live.current.timer)
    const next = Boolean(live.current.canRemind && !reminder && consumed.current !== key &&
      armReminder(live.current.timer, { wallMs: Date.now(), monoMs: performance.now(), allowed: true }))
    setCanArm(current => current === next ? current : next)
  }, [clock, reminder, canRemind, timer, open])

  function openCard() {
    if (held.current || !live.current.surface) return
    const current = reminder
    if (current?.key) consumed.current = current.key
    setReminder(null)
    setOpen(true)
  }

  function closeCard() {
    setOpen(false)
  }

  function startReminders() {
    if (held.current || !live.current.canRemind) return
    const key = focusBlockKey(live.current.timer)
    if (consumed.current === key) return
    const next = armReminder(live.current.timer, { wallMs: Date.now(), monoMs: performance.now(), allowed: true })
    if (next) setReminder(next)
  }

  function stopReminders() {
    if (held.current) return
    setReminder(current => current?.kind === 'armed' ? null : current)
  }

  function suppress() {
    held.current = true
    consumed.current = null
    setHold(true)
    setOpen(false)
    setReminder(null)
  }

  function release() {
    held.current = false
    setHold(false)
  }

  return {
    show: surface, canArm, armed: reminder?.kind === 'armed', offer: reminder?.kind === 'offer', open,
    openCard, closeCard, startReminders, stopReminders, suppress, release,
  }
}
