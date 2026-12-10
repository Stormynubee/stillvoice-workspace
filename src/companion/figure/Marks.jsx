import { mix } from './tones.mjs';

export function MarksBack({ marks, t }) {
  if (!marks.has('reed')) return null;
  return <g className="cf-mark cf-sway" data-mark="reed">
    <path d="M16 156 C12 138 9 126 6 114 C13 126 18 140 20 156 Z" fill={t.reed}/>
    <path d="M19 156 C19 132 21 114 23 98 M26 156 C26 138 27 126 29 116" fill="none" stroke={t.reed} strokeWidth="1.8" strokeLinecap="round"/>
    <rect x="20.6" y="94" width="5" height="14" rx="2.5" fill={mix(t.glowDeep, t.ink, 0.35)} transform="rotate(6 23 101)"/>
    <rect x="26.6" y="111" width="4.4" height="11" rx="2.2" fill={mix(t.glowDeep, t.ink, 0.25)} transform="rotate(8 29 116)"/>
  </g>;
}

export function MarksFront({ marks, t, id }) {
  return <g>
    {marks.has('lamp') && <g className="cf-mark" data-mark="lamp">
      <circle className="companion-glow" cx="34" cy="139" r="15" fill={`url(#${id}glow)`}/>
      <path d="M31 128 Q34 122.5 37 128" fill="none" stroke={t.ink} strokeWidth="1"/>
      <rect x="29" y="127.5" width="10" height="3" rx="1" fill={t.ink}/>
      <path d="M27.5 134 Q34 128.5 40.5 134 L40.5 146 Q34 150.5 27.5 146 Z" fill={t.glowSoft} stroke={t.glowDeep} strokeWidth="0.8"/>
      <path d="M31 131.5 L31 148 M34 130 L34 149 M37 131.5 L37 148" stroke={t.glowDeep} strokeWidth="0.6" opacity="0.6"/>
      <ellipse cx="34" cy="140" rx="3" ry="4" fill={t.glow}/>
      <rect x="29" y="147" width="10" height="3" rx="1" fill={t.ink}/>
    </g>}
    {marks.has('pebble') && <g className="cf-mark" data-mark="pebble">
      <ellipse cx="128" cy="151" rx="10" ry="4.6" fill={mix(t.stone, t.ink, 0.3)}/>
      <ellipse cx="127" cy="145.6" rx="7.5" ry="3.8" fill={t.stone}/>
      <ellipse cx="128.6" cy="141.2" rx="5" ry="2.8" fill={mix(t.stone, t.paper, 0.35)}/>
      <path d="M124 144.4 Q127 143 130 144 M126 140.4 Q128.5 139.4 131 140.2" fill="none" stroke={t.paper} strokeWidth="0.8" opacity="0.6"/>
    </g>}
    {marks.has('boat') && <g className="cf-mark cf-bob" data-mark="boat">
      <path d="M144 146 L144 160 L134 160 Z" fill={t.paper} stroke={t.stone} strokeWidth="0.6"/>
      <path d="M144 146 L153 160 L144 160 Z" fill={mix(t.paper, t.stone, 0.25)} stroke={t.stone} strokeWidth="0.6"/>
      <path d="M131 160 L157 160 L151.5 167.5 L136.5 167.5 Z" fill={t.paper} stroke={t.stone} strokeWidth="0.7"/>
      <path d="M137 160 L144 167.5 L151 160" fill="none" stroke={t.stone} strokeWidth="0.5"/>
      <path d="M127 171 Q134 168.5 141 171 T155 171 T162 170" fill="none" stroke={t.water} strokeWidth="1.1" strokeLinecap="round"/>
    </g>}
    {marks.has('firefly') && <g className="cf-mark cf-drift" data-mark="firefly">
      <circle className="companion-glow" cx="26" cy="42" r="10" fill={`url(#${id}glow)`}/>
      <ellipse cx="24.5" cy="39.5" rx="2.6" ry="1.5" fill={t.paper} opacity="0.75" transform="rotate(-30 24.5 39.5)"/>
      <ellipse cx="27.8" cy="39.5" rx="2.6" ry="1.5" fill={t.paper} opacity="0.75" transform="rotate(30 27.8 39.5)"/>
      <ellipse cx="26" cy="42" rx="1.6" ry="2.4" fill={t.ink}/>
      <circle cx="26" cy="44.6" r="1.7" fill={t.glow}/>
    </g>}
  </g>;
}
