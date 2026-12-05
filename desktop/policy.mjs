export function sameAppOrigin(value, origin) {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).origin === origin;
  } catch {
    return false;
  }
}

export function allowAppPermission(permission, requestingUrl, details, origin) {
  if (!sameAppOrigin(requestingUrl, origin) || details?.isMainFrame === false) return false;
  if (permission === 'fullscreen') return true;
  if (permission !== 'media') return false;
  if (Array.isArray(details?.mediaTypes)) {
    return details.mediaTypes.length > 0 && details.mediaTypes.every((type) => type === 'video' || type === 'audio');
  }
  return details?.mediaType === undefined || details.mediaType === 'video' || details.mediaType === 'audio';
}
