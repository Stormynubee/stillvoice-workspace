import { useId } from 'react';
import { MOODS, moodOf, youngerScale } from './schema.mjs';
import { MarksBack, MarksFront } from './figure/Marks.jsx';
import { PETS, PORTRAIT } from './figure/pets.jsx';
import { Younger } from './figure/Younger.jsx';
import { tonesFor } from './figure/tones.mjs';

function viewBox(framing, species, youngerSelf) {
  if (framing !== 'portrait') return '0 0 160 180';
  if (youngerSelf) {
    const headY = 152 - (152 - 60) * youngerScale(youngerSelf.age);
    return `50 ${(headY - 30).toFixed(1)} 60 60`;
  }
  const [x, y, size] = PORTRAIT[species] || [40, 50, 80];
  return `${x} ${y} ${size} ${size}`;
}

export default function CompanionFigure({ species, youngerSelf, palette = 'dusk', pose = 'resting', growth = [], label = '', mood, framing = 'full' }) {
  const t = tonesFor(palette);
  const feel = MOODS.includes(mood) ? mood : moodOf({ pose });
  const id = 'cf' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const marks = new Set((Array.isArray(growth) ? growth : []).map(item => item?.id || item));
  const full = framing !== 'portrait';
  const Pet = !youngerSelf && PETS[species];
  return <svg className={`companion-figure pose-${pose} mood-${feel} framing-${full ? 'full' : 'portrait'}`} viewBox={viewBox(framing, species, youngerSelf)}
    data-species={youngerSelf ? 'younger-self' : species || ''} data-mood={feel}
    role={label ? 'img' : 'presentation'} aria-hidden={label ? undefined : true} aria-label={label || undefined}>
    <defs>
      <radialGradient id={id + 'glow'}>
        <stop offset="0" stopColor={t.glow} stopOpacity="0.85"/>
        <stop offset="0.45" stopColor={t.glow} stopOpacity="0.35"/>
        <stop offset="1" stopColor={t.glow} stopOpacity="0"/>
      </radialGradient>
    </defs>
    {full && <ellipse cx="80" cy="153" rx="50" ry="7" fill={t.ink} opacity="0.14"/>}
    {full && <MarksBack marks={marks} t={t}/>}
    <g className="cf-idle">
      {youngerSelf ? <Younger person={youngerSelf} t={t} id={id} mood={feel}/> : Pet ? <Pet t={t} id={id} mood={feel}/> : null}
    </g>
    {full && <MarksFront marks={marks} t={t} id={id}/>}
  </svg>;
}

export function CompanionScene({ children, className = '' }) {
  return <div className={'companion-scene ' + className}>
    <img className="companion-scene-art" src="/companion/lakeshore.webp" alt="" width="960" height="644" decoding="async" draggable="false"/>
    <div className="companion-scene-stage">{children}</div>
  </div>;
}
