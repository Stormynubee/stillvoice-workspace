import { useEffect, useId, useRef, useState } from 'react'
import { checkInResult } from '../core/private-check-in.mjs'

const pressureChoices = [['low', 'Low'], ['moderate', 'Moderate'], ['high', 'High']]
const moodChoices = [
  ['calm', 'Calm'], ['focused', 'Focused'], ['okay', 'Okay'], ['worried', 'Worried'],
  ['frustrated', 'Frustrated'], ['tired', 'Tired'], ['other', 'Other'],
]
const pressureLabel = Object.fromEntries(pressureChoices)
const moodLabel = Object.fromEntries(moodChoices)
const comparisonCopy = {
  lower: 'Your reported pressure is lower than your last check-in in this card.',
  same: 'Your reported pressure is the same as your last check-in in this card.',
  higher: 'Your reported pressure is higher than your last check-in in this card.',
}

function ChoiceGroup({ legend, choices, value, onChange, t }) {
  return <fieldset>
    <legend>{t(legend)}</legend>
    <div className="private-check-in-choices">{choices.map(([id, label]) =>
      <button type="button" className="button" data-gesture key={id} aria-pressed={value === id} onClick={() => onChange(value === id ? null : id)}>{t(label)}</button>)}
    </div>
  </fieldset>
}

export default function PrivateCheckIn({ mode, t, open, canArm, armed, offer, onOpen, onClose, onStart, onStop, onBreak }) {
  const headingId = useId()
  const trigger = useRef(null)
  const [stress, setStress] = useState(null)
  const [mood, setMood] = useState(null)
  const [previousStress, setPreviousStress] = useState(null)
  const [report, setReport] = useState(null)
  useEffect(() => {
    if (open) return
    setStress(null)
    setMood(null)
    setPreviousStress(null)
    setReport(null)
  }, [open])

  function finish(restore) {
    onClose()
    if (restore && document.hasFocus() && document.visibilityState === 'visible' && trigger.current?.isConnected) trigger.current.focus()
  }

  function submit() {
    const result = checkInResult({ stress, mood }, previousStress)
    if (!result) return
    setPreviousStress(result.stress)
    setReport(result)
    setStress(null)
    setMood(null)
  }

  function again() {
    setReport(null)
    setStress(null)
    setMood(null)
  }

  const chosen = report ? [report.stress && t(pressureLabel[report.stress]), report.mood && t(moodLabel[report.mood])].filter(Boolean) : []

  return <div className="private-check-in-slot">
    <div className="actions">
      <button ref={trigger} type="button" className="button" data-gesture onClick={onOpen}>{t('Check in now')}</button>
      {mode === 'focus' && !open && canArm && <button type="button" className="button" data-gesture onClick={onStart}>{t('Start reminders')}</button>}
      {mode === 'focus' && !open && armed && <button type="button" className="button" data-gesture onClick={onStop}>{t('Stop reminders')}</button>}
    </div>
    {mode === 'focus' && <p className="private-check-in-status soft" role="status" aria-live="polite">{offer ? t('Check-in available') : ''}</p>}
    {open && <section className="inside-form private-check-in" aria-labelledby={headingId} onKeyDown={event => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      event.preventDefault()
      finish(true)
    }}>
      <h2 id={headingId}>{t('Private check-in')}</h2>
      <p>{t('Only you can say how you feel. This check-in uses no camera or microphone. It is not saved.')}</p>
      {mode === 'focus' ? <p>{t('You can start one quiet reminder for this focus block. It can appear after 10 minutes and disappears at 11 minutes. It does not open a break, make a sound, or change your work. It stops if you leave Focus, pause, look away, or turn on Quiet View or Do not disturb.')}</p>
        : <p>{t('When you are ready, use Take a break in Write. Review any dictated text first. This check-in does not change your draft or leave Write.')}</p>}
      {report ? <>
        <p>{t('You chose')} {chosen.join(', ')}.</p>
        {report.comparison && <p>{t(comparisonCopy[report.comparison])}</p>}
      </> : <>
        <ChoiceGroup legend="Pressure" choices={pressureChoices} value={stress} onChange={setStress} t={t}/>
        <ChoiceGroup legend="Mood" choices={moodChoices} value={mood} onChange={setMood} t={t}/>
      </>}
      <div className="actions">
        <button type="button" className="button primary" data-gesture onClick={report ? again : submit}>{report ? t('Check in again') : t('Show my check-in')}</button>
        {!report && <button type="button" className="button" data-gesture onClick={() => finish(true)}>{t('Skip')}</button>}
        <button type="button" className="button" data-gesture onClick={() => finish(true)}>{t('Close check-in')}</button>
        {mode === 'focus' && <button type="button" className="button" data-gesture onClick={() => { onClose(); onBreak() }}>{t('Take a break')}</button>}
      </div>
    </section>}
  </div>
}
