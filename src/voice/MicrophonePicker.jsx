import { useEffect, useState } from 'react'

export default function MicrophonePicker({ id, onChange, active = false, canSwitchWhileActive = false, label = 'Microphone source', t = value => value }) {
  const [mics, setMics] = useState([])
  const [enumerated, setEnumerated] = useState(false)
  useEffect(() => {
    const devices = navigator.mediaDevices
    if (!devices?.enumerateDevices) return undefined
    let mounted = true
    const refresh = () => void devices.enumerateDevices().then(all => {
      if (mounted) {
        setMics(all.filter(device => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default'))
        setEnumerated(true)
      }
    }).catch(() => { if (mounted) setEnumerated(true) })
    refresh()
    devices.addEventListener('devicechange', refresh)
    return () => {
      mounted = false
      devices.removeEventListener('devicechange', refresh)
    }
  }, [active, id])

  const connected = mics.some(mic => mic.deviceId === id)
  return <label className="device-picker">
    {label}
    <select aria-label={label} value={id || ''} onChange={event => onChange(event.target.value)} disabled={active && !canSwitchWhileActive}>
      <option value="">{t('System default')}</option>
      {id && (!enumerated || !connected) && <option value={id}>{t(enumerated ? 'Disconnected microphone' : 'Checking microphone…')}</option>}
      {mics.map((mic, index) => <option value={mic.deviceId} key={mic.deviceId}>{mic.label || `${t('Microphone')} ${index + 1}`}</option>)}
    </select>
  </label>
}
