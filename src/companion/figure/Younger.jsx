import { CLOTHING_COLORS, HAIR, OUTFITS, SKIN_COLORS, youngerScale } from '../schema.mjs';
import { Face, Radial } from './parts.jsx';
import { mix } from './tones.mjs';

const CAP = 'M63.5 60 C62 44 72 40 80 40 C88 40 98 44 96.5 60 C93 52 88 49 80 49 C72 49 67 52 63.5 60 Z';

function HairBack({ style, color }) {
  if (style === 'long') return <path d="M62 58 C60 40 100 40 98 58 L100 97 C92 101 68 101 60 97 Z" fill={color}/>;
  if (style === 'wavy') return <path d="M63 56 C62 40 98 40 97 56 C100 66 98 74 101 81 C96 85 93 81 90 85 L70 85 C67 81 64 85 59 81 C62 74 60 66 63 56 Z" fill={color}/>;
  if (style === 'tied') return <path d="M94 50 C109 47 114 63 107 79 C105 69 101 61 94 58 Z" fill={color}/>;
  if (style === 'curls') return <g fill={color}><circle cx="80" cy="54" r="21"/><circle cx="61" cy="64" r="6"/><circle cx="99" cy="64" r="6"/></g>;
  if (style === 'bun') return <g fill={color}><circle cx="80" cy="38" r="8.5"/></g>;
  if (style === 'braids') return <g fill={color}>
    {[72, 79.5, 87, 94.5].map(y => <g key={y}><ellipse cx="62.5" cy={y} rx="3.7" ry="4.3"/><ellipse cx="97.5" cy={y} rx="3.7" ry="4.3"/></g>)}
  </g>;
  return null;
}

function HairFront({ style, color, light, band }) {
  return <g>
    <path d={CAP} fill={color}/>
    {style === 'short' && <path d="M64 58 C66 46 78 42 89 46 C82 48 76 52 70 58 Z" fill={color}/>}
    {style === 'curls' && <g fill={color}>{[[64, 54], [68, 46.5], [75, 42], [83, 42], [90, 46.5], [95.5, 53.5]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="5.6"/>)}</g>}
    {(style === 'long' || style === 'wavy' || style === 'braids') && <path d="M80 41 L80 49" stroke={light} strokeWidth="1" opacity="0.6"/>}
    {style === 'tied' && <circle cx="96" cy="52" r="2.6" fill={band}/>}
    {style === 'bun' && <path d="M74 41.5 Q80 39.5 86 41.5" stroke={band} strokeWidth="2.2" fill="none" strokeLinecap="round"/>}
    {style === 'braids' && <g fill={band}><circle cx="62.5" cy="99.5" r="2"/><circle cx="97.5" cy="99.5" r="2"/></g>}
    <path d="M68 48 Q74 44 80 44" fill="none" stroke={light} strokeWidth="1.3" strokeLinecap="round" opacity="0.5"/>
  </g>;
}

function Outfit({ outfit, cloth, clothDark, clothLight, shirt, shorts, skin, id }) {
  const grad = `url(#${id}c)`;
  if (outfit === 'kurta') return <g>
    <path d="M74 134 L73.5 145 M86 134 L86.5 145" stroke={shirt} strokeWidth="7" strokeLinecap="round"/>
    <path d="M68 84 Q80 80 92 84 L96 96 L97 136 L63 136 L64 96 Z" fill={grad}/>
    <path d="M80 84 L80 101 M64 124 L64 136 M96 124 L96 136" stroke={clothDark} strokeWidth="0.9"/>
    <circle cx="80" cy="91" r="0.9" fill={clothLight}/><circle cx="80" cy="96" r="0.9" fill={clothLight}/>
    <path d="M64 132 L96 132" stroke={clothLight} strokeWidth="1.6" opacity="0.7"/>
  </g>;
  if (outfit === 'frock') return <g>
    <path d="M74 128 L73.5 145 M86 128 L86.5 145" stroke={skin} strokeWidth="6" strokeLinecap="round"/>
    <path d="M68 84 Q80 80 92 84 L92 104 L68 104 Z" fill={grad}/>
    <path d="M68 102 L92 102 L104 132 Q80 138 56 132 Z" fill={grad}/>
    <path d="M57.5 129.5 Q80 135.5 102.5 129.5" fill="none" stroke={clothLight} strokeWidth="2.4"/>
    <path d="M68 103 L92 103" stroke={clothDark} strokeWidth="1.2"/>
    <ellipse cx="66" cy="88" rx="5.6" ry="4.6" fill={clothLight}/><ellipse cx="94" cy="88" rx="5.6" ry="4.6" fill={clothLight}/>
  </g>;
  if (outfit === 'dungarees') return <g>
    <path d="M68 84 Q80 80 92 84 L101 95 L95 100 L93 96 L93 112 L67 112 L67 96 L65 100 L59 95 Z" fill={shirt}/>
    <path d="M67 108 L93 108 L94 145 L82 145 L80 124 L78 145 L66 145 Z" fill={grad}/>
    <path d="M71 94 L89 94 L90 112 L70 112 Z" fill={grad}/>
    <path d="M71.5 95 L69 84.5 M88.5 95 L91 84.5" stroke={cloth} strokeWidth="2.6" strokeLinecap="round"/>
    <circle cx="72.5" cy="96.5" r="1.2" fill={clothLight}/><circle cx="87.5" cy="96.5" r="1.2" fill={clothLight}/>
    <path d="M75 100 L85 100 L85 106 L75 106 Z" fill="none" stroke={clothDark} strokeWidth="0.8"/>
  </g>;
  return <g>
    <path d="M74 126 L73.5 145 M86 126 L86.5 145" stroke={skin} strokeWidth="6" strokeLinecap="round"/>
    <path d="M67 110 L93 110 L95 129 L82 129 L80 121 L78 129 L65 129 Z" fill={shorts}/>
    <path d="M68 84 Q80 80 92 84 L101 95 L95 100 L93 96 L93 114 L67 114 L67 96 L65 100 L59 95 Z" fill={grad}/>
    <path d="M75 83 Q80 88 85 83" fill="none" stroke={clothDark} strokeWidth="1.1"/>
  </g>;
}

function Held({ item, t, cloth }) {
  if (item === 'kite') return <g className="cf-sway">
    <path d="M103 116 C112 100 118 86 127 67" fill="none" stroke={t.ink} strokeWidth="0.6" opacity="0.7"/>
    <path d="M128 38 L140 52 L128 67 L116 52 Z" fill={t.glow} stroke={t.glowDeep} strokeWidth="0.9"/>
    <path d="M128 38 L140 52 L128 52 Z M116 52 L128 67 L128 52 Z" fill={t.glowDeep} opacity="0.35"/>
    <path d="M128 38 L128 67 M116 52 L140 52" stroke={t.glowDeep} strokeWidth="0.7"/>
    <path d="M128 67 C124 73 132 77 128 83 C124 89 130 92 127 97" fill="none" stroke={t.ink} strokeWidth="0.6"/>
    <path d="M126 74 l4 -2 l0 4 Z M126 86 l4 -2 l0 4 Z" fill={cloth}/>
  </g>;
  if (item === 'pencil') return <g transform="rotate(-24 104 116)">
    <rect x="101" y="91" width="6" height="25" fill={t.glow} stroke={t.glowDeep} strokeWidth="0.6"/>
    <path d="M101 91 L104 83 L107 91 Z" fill={t.glowSoft}/>
    <path d="M103 86.5 L104 83 L105 86.5 Z" fill={t.ink}/>
    <rect x="101" y="114" width="6" height="2.6" fill={t.stone}/>
    <rect x="101" y="116.4" width="6" height="4" rx="1" fill={t.blush}/>
  </g>;
  return <g transform="rotate(-6 106 112)">
    <path d="M94.5 105 L94.5 121 Q100.5 119 106 122 Q111.5 119 117.5 121 L117.5 105" fill="none" stroke={t.glowDeep} strokeWidth="1.8"/>
    <path d="M95.5 105.5 Q101 103.5 106 106.5 L106 121 Q101 118 95.5 119.5 Z" fill={t.paper} stroke={t.stone} strokeWidth="0.5"/>
    <path d="M106 106.5 Q111 103.5 116.5 105.5 L116.5 119.5 Q111 118 106 121 Z" fill={mix(t.paper, t.stone, 0.15)} stroke={t.stone} strokeWidth="0.5"/>
    <path d="M98 109.5 L103.5 110.5 M98 112.5 L103.5 113.5 M108.5 110.5 L114 109.5 M108.5 113.5 L114 112.5" stroke={t.stone} strokeWidth="0.5"/>
  </g>;
}

export function Younger({ person, t, id, mood }) {
  const skin = SKIN_COLORS[person?.skin] || SKIN_COLORS.honey;
  const cloth = CLOTHING_COLORS[person?.clothing] || t.fur;
  const outfit = OUTFITS.includes(person?.outfit) ? person.outfit : 'tee';
  const style = HAIR.includes(person?.hair) ? person.hair : 'short';
  const hair = mix(t.ink, '#2A1A10', 0.55);
  const hairLight = mix(hair, t.paper, 0.45);
  const clothDark = mix(cloth, t.ink, 0.35);
  const clothLight = mix(cloth, t.paper, 0.4);
  const shirt = mix(t.paper, t.glow, 0.3);
  const longSleeve = outfit === 'kurta';
  const arm = (d, key) => <path key={key} d={d} fill="none" stroke={longSleeve ? cloth : skin} strokeWidth={longSleeve ? 7.5 : 6} strokeLinecap="round"/>;
  return <g transform={`translate(80 152) scale(${youngerScale(person?.age)}) translate(-80 -152)`}>
    <defs>
      <Radial id={id + 's'} light={mix(skin, '#ffffff', 0.22)} base={skin} dark={mix(skin, '#3B2414', 0.25)}/>
      <Radial id={id + 'c'} light={clothLight} base={cloth} dark={clothDark}/>
    </defs>
    <HairBack style={style} color={hair}/>
    <ellipse cx="73" cy="148.5" rx="6.2" ry="3.3" fill={t.ink}/>
    <ellipse cx="87" cy="148.5" rx="6.2" ry="3.3" fill={t.ink}/>
    <Outfit outfit={outfit} cloth={cloth} clothDark={clothDark} clothLight={clothLight} shirt={shirt}
      shorts={mix(t.ink, t.fur, 0.45)} skin={skin} id={id}/>
    {arm(outfit === 'frock' ? 'M65 91 C61 102 58 112 58 119' : 'M63.5 96 C60 106 58 113 58 119', 'l')}
    {arm(outfit === 'frock' ? 'M95 91 C99 101 102 109 103 116' : 'M96.5 96 C100 104 102 110 103 116', 'r')}
    <rect x="76.5" y="75" width="7" height="8" rx="2" fill={mix(skin, '#3B2414', 0.18)}/>
    <ellipse cx="63.8" cy="62" rx="3.4" ry="4" fill={skin}/>
    <ellipse cx="96.2" cy="62" rx="3.4" ry="4" fill={skin}/>
    <ellipse cx="80" cy="60" rx="16.5" ry="17.5" fill={`url(#${id}s)`}/>
    <HairFront style={style} color={hair} light={hairLight} band={t.glow}/>
    <Face eyes={[[73.5, 61.5], [86.5, 61.5]]} r={2.3} mouth={[80, 69.5, 3]} mood={mood} t={t} brow={hair} zAt={[99, 40]} ear={[99, 62]}/>
    {person?.glasses === true && <g fill={t.paper} fillOpacity="0.18" stroke={t.ink} strokeWidth="1.3">
      <circle cx="73.5" cy="61.5" r="4.8"/><circle cx="86.5" cy="61.5" r="4.8"/><path d="M78.3 61 Q80 59.8 81.7 61" fill="none"/>
    </g>}
    <Held item={person?.item} t={t} cloth={cloth}/>
    <circle cx="58" cy="120" r="3.9" fill={skin}/>
    <circle cx="103" cy="117" r="3.9" fill={skin}/>
  </g>;
}
