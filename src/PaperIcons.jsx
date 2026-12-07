import { FileText } from 'lucide-react';

const rows = [
  ['study', 'write', 'files', 'reader', 'focus', 'calculator'],
  ['camera', 'recorder', 'stillvoice', 'connect', 'settings', 'flashcards'],
  ['whiteboard', 'lab', 'clock', 'roster', 'attendance', 'assignments'],
  ['timetable', 'grades', 'notices', 'resources', 'modes', 'reset'],
  ['guide', 'typing', 'about', 'browser', 'terminal', 'journal'],
];
const columns = [155, 405, 650, 904, 1144, 1394];
const tops = [115, 304, 486, 670, 848];
const heights = [119, 117, 119, 116, 109];
const crops = new Map(rows.flatMap((row, y) =>
  row.map((id, x) => [id, { view: `${columns[x] - 86} ${tops[y]} 172 ${heights[y]}`, ratio: heights[y] / 172 }])));
const moodCrops = {
  focused: '725 409 132 82',
  overwhelmed: '1122 405 109 84',
  tired: '739 555 104 90',
  steady: '1137 552 89 96',
};

export const paperPins = ['study', 'write', 'reader', 'focus', 'terminal', 'settings'];

export function PaperInk() {
  // Make the pale paper in the supplied art transparent before compositing the ink.
  return <svg className="paper-ink-filter" width="0" height="0" aria-hidden="true">
    <defs><filter id="paper-ink" colorInterpolationFilters="sRGB">
      <feColorMatrix type="matrix" values="0 0 0 0 .14  0 0 0 0 .13  0 0 0 0 .1  -.43 -1.43 -.14 0 1.7"/>
    </filter></defs>
  </svg>;
}

export function AppIcon({ id, size = 22 }) {
  if (id === 'affect') {
    return <svg className="paper-app-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M2.8 12.2h3.1l1.7-4.4 2.5 8.6 2.1-6.1 1.6 1.9h7.4v1.7h-8.2l-2.2-2.6-2.4 6.8L6.2 13.8H2.8v-1.6z"/>
    </svg>
  }
  const crop = crops.get(id);
  if (!crop) return <FileText size={size} aria-hidden="true"/>;
  return <svg className="paper-app-icon" width={size} height={Math.round(size * crop.ratio)} viewBox={crop.view} aria-hidden="true" focusable="false">
    <image href="/paper-app-icons.png" width="1536" height="1024" filter="url(#paper-ink)"/>
  </svg>;
}

export function PaperMark({ size = 32 }) {
  return <svg className="paper-mark" width={size} height={size} viewBox="51 32 64 64" aria-hidden="true" focusable="false">
    <image href="/checkin-paper-art.png" width="1536" height="1024" filter="url(#paper-ink)"/>
  </svg>;
}

export function MoodIcon({ id }) {
  const crop = moodCrops[id];
  if (!crop) return null;
  const [, , width, height] = crop.split(' ').map(Number);
  return <svg className="paper-app-icon paper-mood-icon" width={width} height={height} viewBox={crop} aria-hidden="true" focusable="false">
    <image href="/checkin-paper-art.png" width="1536" height="1024" filter="url(#paper-ink)"/>
  </svg>;
}
