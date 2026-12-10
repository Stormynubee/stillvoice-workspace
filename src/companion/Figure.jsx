import { CLOTHING_COLORS, PALETTE_COLORS, SKIN_COLORS } from './schema.mjs';

export default function CompanionFigure({ species, youngerSelf, palette = 'dusk', pose = 'resting', growth = [], label = '' }) {
  const colors = PALETTE_COLORS[palette] || PALETTE_COLORS.dusk;
  const marks = new Set(growth.map(item => item.id || item));
  return <svg className={'companion-figure pose-' + pose} viewBox="0 0 160 180" role={label ? 'img' : 'presentation'} aria-hidden={label ? undefined : true} aria-label={label || undefined}>
    <ellipse cx="80" cy="156" rx="58" ry="10" fill={colors.ink} opacity="0.12"/>
    <path d="M18 150 C40 142, 120 142, 146 152" fill="none" stroke={colors.fur} strokeWidth="3" opacity="0.45"/>
    {species === 'lamp-moth' && <Moth colors={colors}/>}
    {species === 'pebble-otter' && <Otter colors={colors}/>}
    {species === 'paper-heron' && <Heron colors={colors}/>}
    {species === 'monsoon-frog' && <Frog colors={colors}/>}
    {youngerSelf && <Younger person={youngerSelf} colors={colors}/>}
    {marks.has('reed') && <path d="M24 150 C28 120, 26 100, 30 78" fill="none" stroke={colors.fur} strokeWidth="2"/>}
    {marks.has('pebble') && <ellipse cx="126" cy="148" rx="8" ry="5" fill={colors.ink} opacity="0.35"/>}
    {marks.has('boat') && <path d="M108 146 L124 146 L116 138 Z" fill={colors.paper} stroke={colors.ink}/>}
    {marks.has('lamp') && <circle className="companion-glow" cx="36" cy="132" r="7" fill={colors.glow}/>}
    {marks.has('firefly') && <circle className="companion-glow" cx="132" cy="96" r="3.5" fill={colors.glow}/>}
  </svg>;
}

function Moth({ colors }) {
  return <g>
    <circle className="companion-glow" cx="80" cy="78" r="22" fill={colors.glow} opacity="0.55"/>
    <ellipse cx="58" cy="84" rx="24" ry="32" fill={colors.fur} opacity="0.9"/>
    <ellipse cx="102" cy="84" rx="24" ry="32" fill={colors.fur}/>
    <ellipse cx="80" cy="88" rx="8" ry="18" fill={colors.ink}/>
    <circle cx="74" cy="70" r="2" fill={colors.paper}/>
    <circle cx="86" cy="70" r="2" fill={colors.paper}/>
  </g>;
}

function Otter({ colors }) {
  return <g>
    <ellipse cx="80" cy="108" rx="36" ry="22" fill={colors.fur}/>
    <ellipse cx="80" cy="114" rx="22" ry="12" fill={colors.belly}/>
    <circle cx="80" cy="74" r="18" fill={colors.fur}/>
    <circle cx="73" cy="72" r="2" fill={colors.ink}/>
    <circle cx="87" cy="72" r="2" fill={colors.ink}/>
    <ellipse cx="80" cy="80" rx="4" ry="3" fill={colors.ink}/>
    <ellipse cx="118" cy="128" rx="10" ry="7" fill={colors.ink} opacity="0.35"/>
  </g>;
}

function Heron({ colors }) {
  return <g>
    <path d="M78 120 L84 78 L96 70" fill="none" stroke={colors.ink} strokeWidth="3"/>
    <path d="M70 96 L108 110 L74 124 Z" fill={colors.paper} stroke={colors.ink}/>
    <path d="M96 70 L110 66" stroke={colors.glow} strokeWidth="3"/>
    <circle cx="96" cy="68" r="2" fill={colors.ink}/>
    <path d="M76 120 L70 146 M82 120 L90 146" stroke={colors.ink} strokeWidth="2"/>
  </g>;
}

function Frog({ colors }) {
  return <g>
    <ellipse cx="80" cy="108" rx="32" ry="22" fill={colors.fur}/>
    <circle cx="66" cy="78" r="10" fill={colors.fur}/>
    <circle cx="94" cy="78" r="10" fill={colors.fur}/>
    <circle cx="66" cy="78" r="4" fill={colors.paper}/>
    <circle cx="94" cy="78" r="4" fill={colors.paper}/>
    <circle cx="66" cy="78" r="2" fill={colors.ink}/>
    <circle cx="94" cy="78" r="2" fill={colors.ink}/>
    <path d="M74 96 Q80 102 86 96" fill="none" stroke={colors.ink} strokeWidth="2"/>
  </g>;
}

function Younger({ person, colors }) {
  const skin = SKIN_COLORS[person.skin] || SKIN_COLORS.honey;
  const cloth = CLOTHING_COLORS[person.clothing] || colors.fur;
  const height = 0.9 + (person.age - 6) * 0.02;
  return <g transform={`translate(80 100) scale(${height}) translate(-80 -100)`}>
    <path d={hairPath(person.hair)} fill={colors.ink}/>
    <circle cx="80" cy="70" r="16" fill={skin}/>
    <rect x="66" y="88" width="28" height="34" rx="8" fill={cloth}/>
    {person.glasses && <g fill="none" stroke={colors.ink} strokeWidth="1.6">
      <circle cx="74" cy="70" r="4"/><circle cx="86" cy="70" r="4"/><path d="M78 70 H82"/>
    </g>}
    {!person.glasses && <g fill={colors.ink}>
      <circle cx="74" cy="70" r="1.4"/><circle cx="86" cy="70" r="1.4"/>
    </g>}
    <Held item={person.item} ink={colors.ink} paper={colors.paper}/>
  </g>;
}

function hairPath(hair) {
  if (hair === 'long') return 'M64 68 C66 40, 96 40, 98 72 C100 96, 92 110, 80 112 C68 110, 60 96, 64 68 Z';
  if (hair === 'tied') return 'M66 66 C68 46, 94 46, 96 68 C90 60, 70 60, 66 66 M96 64 C108 60, 112 74, 104 80';
  if (hair === 'curls') return 'M64 70 C60 48, 78 44, 80 58 C82 44, 102 48, 98 72 C92 56, 70 56, 64 70';
  return 'M66 66 C68 50, 94 50, 96 68 C90 60, 72 60, 66 66';
}

function Held({ item, ink, paper }) {
  if (item === 'kite') return <path d="M112 96 L124 108 L112 120 L100 108 Z" fill={paper} stroke={ink}/>;
  if (item === 'pencil') return <path d="M108 112 L126 96" stroke={ink} strokeWidth="3"/>;
  return <rect x="104" y="100" width="16" height="12" rx="1" fill={paper} stroke={ink}/>;
}
