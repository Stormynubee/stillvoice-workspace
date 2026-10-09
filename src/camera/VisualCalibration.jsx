import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export default function VisualCalibration({ view, cancel }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  const title = view.kind === 'blink' ? 'Calibrate blink'
    : view.kind === 'drift' ? 'Check gaze alignment'
    : view.kind === 'open' ? 'Confirm open eyes' : 'Calibrate gaze'
  return createPortal(
    <dialog ref={dialog} className="visual-calibration" aria-labelledby="visual-calibration-title"
      data-calibration-step={view.step}
      onCancel={event => { event.preventDefault(); cancel() }}>
      <header className="visual-calibration-heading">
        <div>
          <h2 id="visual-calibration-title">{title}</h2>
          <p role="status">{view.instruction}{view.detail}</p>
        </div>
        <button className="button" type="button" onClick={cancel}>Cancel calibration</button>
      </header>
      {view.point ? <span aria-hidden="true" className="visual-calibration-dot" data-calibration-point
        style={{ left: view.point.x * 100 + '%', top: view.point.y * 100 + '%' }} />
        : <span aria-hidden="true" className="visual-calibration-dot visual-calibration-center" />}
    </dialog>,
    document.body,
  )
}
