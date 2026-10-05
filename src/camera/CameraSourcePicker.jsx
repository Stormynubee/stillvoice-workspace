export default function CameraSourcePicker({ media, label = 'Camera source', t = value => value }) {
  const connected = media.devices.some(device => device.deviceId === media.sourceId)
  return <label className="camera-field device-picker">
    {label}
    <select aria-label={label} value={media.sourceId || ''} onChange={event => media.setSourceId(event.target.value)}>
      <option value="">{t('Default camera')}</option>
      {media.sourceId && !connected && <option value={media.sourceId}>{t('Disconnected camera')}</option>}
      {media.devices.map((device, index) => (
        <option key={device.deviceId} value={device.deviceId}>{device.label || `${t('Camera')} ${index + 1}`}</option>
      ))}
    </select>
  </label>
}
