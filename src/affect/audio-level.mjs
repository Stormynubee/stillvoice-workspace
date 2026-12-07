export function normalizedAudioLevel(samples) {
  if (!samples?.length) return 0
  let sum = 0
  let count = 0
  for (const sample of samples) {
    if (!Number.isFinite(sample)) continue
    sum += sample * sample
    count += 1
  }
  return count ? Math.min(1, Math.sqrt(sum / count) * 8) : 0
}
