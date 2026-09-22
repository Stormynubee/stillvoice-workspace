export const wallpapers = [
  { id: 'lake', name: 'Still Lake' },
  { id: 'monsoon', name: 'Monsoon Hills', generated: true },
  { id: 'chandipur', name: 'Chandipur Dawn', generated: true },
  { id: 'desert', name: 'Indigo Dunes', generated: true },
  { id: 'dawn', name: 'First Light' },
  { id: 'mist', name: 'Pine Mist' },
  { id: 'tide', name: 'Blue Tide' },
  { id: 'dusk', name: 'Quiet Dusk' },
  { id: 'paper', name: 'Warm Paper' },
];

export const accents = [
  { id: 'mood', name: 'Follow mood' },
  { id: 'forest', name: 'Forest' },
  { id: 'ocean', name: 'Ocean' },
  { id: 'plum', name: 'Plum' },
  { id: 'earth', name: 'Earth' },
];

export function desktopPreferences(settings = {}) {
  return {
    wallpaper: settings.wallpaper === 'custom' || wallpapers.some(item => item.id === settings.wallpaper) ? settings.wallpaper : 'lake',
    accent: accents.some(item => item.id === settings.accent) ? settings.accent : 'mood',
    wallpaperPosition: ['fit', 'center'].includes(settings.wallpaperPosition) ? settings.wallpaperPosition : 'fill',
    compactBar: settings.compactBar === true,
    clockVisible: settings.clockVisible !== false,
    pinLabels: settings.pinLabels !== false,
  };
}

export function wakeShortcut(event) {
  return event.ctrlKey === true && !event.altKey && !event.metaKey && !event.repeat &&
    (event.code === 'Period' || event.key === '.');
}

export function menuPosition(x, y, availableWidth, availableHeight, menuWidth, menuHeight) {
  return {
    left: Math.max(8, Math.min(x, availableWidth - menuWidth - 8)),
    top: Math.max(8, Math.min(y, availableHeight - menuHeight - 8)),
  };
}
