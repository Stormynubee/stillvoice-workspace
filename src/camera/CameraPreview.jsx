import { useEffect, useRef } from 'react'
import { Camera as CameraIcon } from 'lucide-react'
import { previewRect } from './controls.mjs'

const cameraLabels = {
  off: 'Camera off',
  requesting: 'Starting camera',
  live: 'Camera on',
  unavailable: 'Camera unavailable',
}

function drawLandmarks(canvas, frame, video, mirror, faceOnly) {
  const bounds = canvas.getBoundingClientRect()
  const density = window.devicePixelRatio || 1
  const width = Math.round(bounds.width * density)
  const height = Math.round(bounds.height * density)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, width, height)
  if (!frame || (faceOnly && frame.mode !== 'face')) return

  const rect = previewRect(bounds.width, bounds.height, video.videoWidth, video.videoHeight)
  if (!rect) return
  const pointX = point => rect.x + (mirror ? 1 - point.x : point.x) * rect.width
  const pointY = point => rect.y + point.y * rect.height
  context.setTransform(density, 0, 0, density, 0, 0)
  context.beginPath()
  for (const connection of frame.connections ?? []) {
    const from = frame.points[connection.start]
    const to = frame.points[connection.end]
    if (!from || !to) continue
    context.moveTo(pointX(from), pointY(from))
    context.lineTo(pointX(to), pointY(to))
  }
  context.strokeStyle = frame.mode === 'face' ? 'rgba(193, 239, 205, 0.72)' : '#c1efcd'
  context.lineWidth = frame.mode === 'face' ? 0.7 : 2
  context.stroke()
  if (frame.mode === 'hand') {
    context.fillStyle = '#fffefe'
    for (const point of frame.points) {
      context.beginPath()
      context.arc(pointX(point), pointY(point), 2, 0, Math.PI * 2)
      context.fill()
    }
  }
}

export default function CameraPreview({ media, video, visible = true, faceOnly = false, mesh = media.overlay, className = '', t = value => value }) {
  const canvas = useRef(null)
  const { stream, mirror, subscribe } = media
  const previewStream = visible ? stream : null

  useEffect(() => {
    const element = video.current
    element.srcObject = previewStream
    if (previewStream) element.play().catch(() => {})
    return () => { element.srcObject = null }
  }, [previewStream, video])

  useEffect(() => {
    const surface = canvas.current
    const element = video.current
    let lastFrame = null
    const redraw = () => drawLandmarks(surface, mesh && previewStream ? lastFrame : null, element, mirror, faceOnly)
    const resize = new ResizeObserver(redraw)
    resize.observe(surface)
    element.addEventListener('resize', redraw)
    const unsubscribe = subscribe(frame => {
      lastFrame = frame
      redraw()
    })
    return () => {
      unsubscribe()
      resize.disconnect()
      element.removeEventListener('resize', redraw)
    }
  }, [previewStream, mirror, mesh, subscribe, faceOnly, video])

  const emptyCopy = media.status === 'requesting' ? t('Waiting for camera access')
    : media.status === 'unavailable' ? t(media.error || 'Camera unavailable')
      : visible ? t('Camera preview is off') : t('Preview hidden')
  return <div className={`camera-preview ${className}`}>
    <video
      ref={video}
      className={mirror ? 'camera-mirror' : ''}
      aria-label={t('Local camera preview')}
      autoPlay
      muted
      playsInline
    />
    <canvas ref={canvas} aria-hidden="true" />
    {!previewStream && <div className="camera-empty">
      <CameraIcon size={32} strokeWidth={1.25} aria-hidden="true" />
      <p>{emptyCopy}</p>
    </div>}
    <span className="camera-preview-status">
      <span className={`camera-status-dot ${previewStream ? 'camera-status-live' : ''}`} />
      {t(cameraLabels[media.status] || cameraLabels.off)}
    </span>
  </div>
}
