import { Face, Radial } from './parts.jsx';
import { mix } from './tones.mjs';

const MIRROR = 'matrix(-1 0 0 1 160 0)';

function Moth({ t, id, mood }) {
  const wing = <>
    <path d="M78 90 C64 58 32 48 22 68 C13 88 34 106 77 101 Z" fill={`url(#${id}w)`} stroke={t.furDark} strokeWidth="1.2"/>
    <path d="M78 102 C60 104 42 118 50 134 C58 146 74 128 79 112 Z" fill={`url(#${id}w)`} stroke={t.furDark} strokeWidth="1.1"/>
    <path d="M76 92 C62 80 46 72 30 72 M76 96 C60 92 44 92 30 88 M78 106 C66 112 58 122 54 132" fill="none" stroke={t.furDark} strokeWidth="0.7" opacity="0.45"/>
    <circle cx="45" cy="78" r="9" fill={t.glow}/>
    <circle cx="45" cy="78" r="5.2" fill={t.glowSoft} stroke={t.glowDeep} strokeWidth="0.9"/>
    <circle cx="45" cy="78" r="2" fill={t.furDark}/>
    <circle cx="60" cy="124" r="3.4" fill={t.glow} opacity="0.85"/>
    <path d="M26 66 C30 58 40 54 48 56" fill="none" stroke={t.paper} strokeWidth="1.4" strokeLinecap="round" opacity="0.6"/>
  </>;
  return <g>
    <defs>
      <Radial id={id + 'w'} light={t.furLight} base={t.fur} dark={t.furDark} cx="70%" cy="40%"/>
      <Radial id={id + 'b'} light={t.bellyLight} base={t.belly} dark={t.bellyDark}/>
    </defs>
    <circle className="companion-glow" cx="80" cy="92" r="54" fill={`url(#${id}glow)`}/>
    <g className="cf-wings">
      <g>{wing}</g>
      <g transform={MIRROR}>{wing}</g>
    </g>
    <g className="cf-breathe">
      <ellipse cx="80" cy="113" rx="9.5" ry="21" fill={`url(#${id}b)`}/>
      <path d="M72 108 Q80 111.5 88 108 M73 116 Q80 119.5 87 116 M75 124 Q80 126.5 85 124" fill="none" stroke={t.bellyDark} strokeWidth="1.3" strokeLinecap="round"/>
      <path d="M66 96 Q70 92 72 97 Q76 92 80 97 Q84 92 88 97 Q90 92 94 96 Q90 102 80 102 Q70 102 66 96 Z" fill={t.bellyLight}/>
    </g>
    <g className="cf-head">
      <path d="M75 74 C72 62 64 54 56 50 M85 74 C88 62 96 54 104 50" fill="none" stroke={t.furDark} strokeWidth="1.5" strokeLinecap="round"/>
      <path d="M70 64 l-4 2 M66 58 l-4 1 M62 54 l-3 0 M90 64 l4 2 M94 58 l4 1 M98 54 l3 0" stroke={t.furDark} strokeWidth="1.1" strokeLinecap="round"/>
      <circle cx="80" cy="84" r="13.5" fill={`url(#${id}b)`}/>
      <path d="M70 76 Q74 72 78 76 M82 76 Q86 72 90 76" fill="none" stroke={t.paper} strokeWidth="1.2" strokeLinecap="round" opacity="0.7"/>
      <Face eyes={[[74.5, 84], [85.5, 84]]} r={2.7} mouth={[80, 90.5, 2.6]} mood={mood} t={t} zAt={[96, 70]} ear={[94, 84]}/>
    </g>
  </g>;
}

function Otter({ t, id, mood }) {
  return <g>
    <defs>
      <Radial id={id + 'f'} light={t.furLight} base={t.fur} dark={t.furDark}/>
      <Radial id={id + 'b'} light={t.bellyLight} base={t.belly} dark={t.bellyDark}/>
      <Radial id={id + 'p'} light={mix(t.stone, t.paper, 0.5)} base={t.stone} dark={mix(t.stone, t.ink, 0.35)}/>
    </defs>
    <path className="cf-tail" d="M102 145 C128 148 146 134 142 112 C140 104 133 104 133 111 C133 125 122 132 100 131 Z" fill={t.furDark}/>
    <g className="cf-breathe">
      <path d="M80 72 C100 72 109 96 109 120 C109 142 97 151 80 151 C63 151 51 142 51 120 C51 96 60 72 80 72 Z" fill={`url(#${id}f)`}/>
      <path d="M80 90 C93 90 100 106 99 124 C98 140 90 147 80 147 C70 147 62 140 61 124 C60 106 67 90 80 90 Z" fill={`url(#${id}b)`}/>
      <ellipse cx="66" cy="150" rx="10" ry="4.5" fill={t.furDark}/>
      <ellipse cx="94" cy="150" rx="10" ry="4.5" fill={t.furDark}/>
      <path d="M60 98 C57 108 61 116 68 119 M100 98 C103 108 99 116 92 119" fill="none" stroke={t.fur} strokeWidth="7" strokeLinecap="round"/>
      <ellipse cx="80" cy="121" rx="11" ry="8" fill={`url(#${id}p)`}/>
      <ellipse cx="76.5" cy="117.5" rx="4" ry="2" fill={t.paper} opacity="0.55"/>
      <ellipse cx="69" cy="119" rx="6" ry="4.8" fill={t.fur}/>
      <ellipse cx="91" cy="119" rx="6" ry="4.8" fill={t.fur}/>
      <path d="M66 121 v2 M69 122 v2 M72 121 v2 M88 121 v2 M91 122 v2 M94 121 v2" stroke={t.furDark} strokeWidth="0.8" strokeLinecap="round"/>
    </g>
    <g className="cf-head">
      <circle cx="58" cy="53" r="4.6" fill={t.furDark}/>
      <circle cx="58" cy="53.4" r="2.2" fill={t.bellyDark}/>
      <circle cx="102" cy="53" r="4.6" fill={t.furDark}/>
      <circle cx="102" cy="53.4" r="2.2" fill={t.bellyDark}/>
      <ellipse cx="80" cy="62" rx="25" ry="18.5" fill={`url(#${id}f)`}/>
      <path d="M58 66 C60 59 70 61 80 63 C90 61 100 59 102 66 C101 76 91 81 80 81 C69 81 59 76 58 66 Z" fill={`url(#${id}b)`}/>
      <path d="M75 65 Q80 62.5 85 65 Q83.5 69.8 80 70.4 Q76.5 69.8 75 65 Z" fill={t.ink}/>
      <ellipse cx="78.6" cy="65" rx="1.5" ry="0.7" fill={t.paper} opacity="0.7"/>
      <path d="M80 70.4 L80 72.6" stroke={t.ink} strokeWidth="0.8" strokeLinecap="round"/>
      <g fill={t.furDark} opacity="0.55"><circle cx="70" cy="70" r="0.7"/><circle cx="72.5" cy="73" r="0.7"/><circle cx="90" cy="70" r="0.7"/><circle cx="87.5" cy="73" r="0.7"/></g>
      <path d="M69 71 L53 68.5 M69 73.5 L54 75.5 M91 71 L107 68.5 M91 73.5 L106 75.5" stroke={t.ink} strokeWidth="0.7" strokeLinecap="round" opacity="0.5"/>
      <Face eyes={[[70, 58.5], [90, 58.5]]} r={2.9} mouth={[80, 74.5, 3]} mood={mood} t={t} zAt={[104, 40]} ear={[104, 52]}/>
    </g>
  </g>;
}

function Heron({ t, id, mood }) {
  const neck = mix(t.paper, t.fur, 0.22);
  const beak = mix(t.glow, '#B8702C', 0.35);
  return <g>
    <defs>
      <Radial id={id + 'p'} light={t.paper} base={neck} dark={mix(t.paper, t.fur, 0.5)}/>
      <Radial id={id + 'f'} light={t.furLight} base={t.fur} dark={t.furDark} cx="30%" cy="20%"/>
    </defs>
    <ellipse cx="80" cy="152" rx="20" ry="2.6" fill="none" stroke={t.water} strokeWidth="1.2"/>
    <path d="M80 122 L80 151 M74 151.5 L87 151.5 M80 151 L84 147.5" fill="none" stroke={beak} strokeWidth="2.3" strokeLinecap="round"/>
    <path d="M87 121 L95 133 L85 137" fill="none" stroke={beak} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/>
    <g className="cf-breathe">
      <path d="M57 108 L32 121 L45 122 L37 129 L61 118 Z" fill={t.furDark}/>
      <path d="M54 106 C56 90 82 84 100 92 C112 98 110 116 96 122 C80 128 60 124 54 106 Z" fill={`url(#${id}p)`} stroke={mix(t.paper, t.fur, 0.55)} strokeWidth="0.8"/>
      <path d="M58 104 L86 92 L106 102 L88 118 Z" fill={`url(#${id}f)`}/>
      <path d="M58 104 L88 108 L88 118 Z" fill={t.furDark} opacity="0.4"/>
      <path d="M58 104 L88 108 L106 102 M88 108 L88 118 M86 92 L88 108" fill="none" stroke={t.furDark} strokeWidth="0.7" opacity="0.6"/>
    </g>
    <g className="cf-head">
      <path d="M96 96 C106 84 90 74 96 62 C99 55 105 52 110 53" fill="none" stroke={neck} strokeWidth="8" strokeLinecap="round"/>
      <path d="M100.5 89 l2 3 M98.5 81 l2 3 M97.5 72 l2 3" stroke={t.ink} strokeWidth="1" strokeLinecap="round" opacity="0.4"/>
      <ellipse cx="111" cy="53" rx="9.5" ry="7.5" fill={`url(#${id}p)`}/>
      <path d="M103 50 Q110 44.5 118.5 49 Q111 47.8 103 52 Z" fill={t.ink}/>
      <path d="M104 49 C96 44 88 44 82 47 M105 50.5 C98 47.5 92 48.5 87 51.5" fill="none" stroke={t.ink} strokeWidth="1.3" strokeLinecap="round"/>
      <path d="M118 51 L141 55.5 L118 58 Z" fill={beak}/>
      <path d="M118.5 55 L139 55.5" stroke={t.glowDeep} strokeWidth="0.7"/>
      <Face eyes={[[113, 52.5]]} r={2.2} mood={mood} t={t} zAt={[120, 36]} ear={[104, 58]}/>
    </g>
  </g>;
}

function Frog({ t, id, mood }) {
  const leg = <>
    <path d="M52 126 C36 126 31 145 43 150 L65 150 C63 139 61 129 52 126 Z" fill={`url(#${id}d)`}/>
    <path d="M38 152 Q42 146.5 46 152 Q50 146.5 54 152 Q58 146.5 62 152 Z" fill={t.furDark}/>
  </>;
  return <g>
    <defs>
      <Radial id={id + 'f'} light={t.furLight} base={t.fur} dark={t.furDark}/>
      <Radial id={id + 'd'} light={t.fur} base={mix(t.fur, t.furDark, 0.5)} dark={t.furDark}/>
      <Radial id={id + 'b'} light={t.bellyLight} base={t.belly} dark={t.bellyDark}/>
    </defs>
    <g fill={t.water}>
      <path d="M28 64 q3 5 0 7.5 q-3 -2.5 0 -7.5 Z"/>
      <path d="M134 50 q3 5 0 7.5 q-3 -2.5 0 -7.5 Z"/>
      <path d="M140 92 q2.4 4 0 6 q-2.4 -2 0 -6 Z"/>
    </g>
    <g>{leg}</g>
    <g transform={MIRROR}>{leg}</g>
    <g className="cf-breathe">
      <path d="M80 86 C106 86 116 108 113 128 C110 146 96 152 80 152 C64 152 50 146 47 128 C44 108 54 86 80 86 Z" fill={`url(#${id}f)`}/>
      <ellipse cx="80" cy="131" rx="21" ry="18" fill={`url(#${id}b)`}/>
      <circle cx="58" cy="110" r="3" fill={t.furDark} opacity="0.35"/>
      <circle cx="102" cy="106" r="2.6" fill={t.furDark} opacity="0.35"/>
      <circle cx="96" cy="116" r="1.8" fill={t.furDark} opacity="0.35"/>
      <path d="M63 127 C60 137 62 145 64 150 M97 127 C100 137 98 145 96 150" fill="none" stroke={t.fur} strokeWidth="6" strokeLinecap="round"/>
      <circle cx="60.5" cy="151" r="2.2" fill={t.furLight}/><circle cx="65" cy="152" r="2.2" fill={t.furLight}/>
      <circle cx="95" cy="152" r="2.2" fill={t.furLight}/><circle cx="99.5" cy="151" r="2.2" fill={t.furLight}/>
    </g>
    <g className="cf-head">
      <ellipse cx="80" cy="90" rx="31" ry="19" fill={`url(#${id}f)`}/>
      <circle cx="64" cy="74" r="11.5" fill={`url(#${id}f)`}/>
      <circle cx="96" cy="74" r="11.5" fill={`url(#${id}f)`}/>
      <circle cx="73" cy="84" r="1" fill={t.furDark}/><circle cx="87" cy="84" r="1" fill={t.furDark}/>
      <Face eyes={[[64, 74], [96, 74]]} r={4} sclera={t.paper} lid={t.furLight} mouth={[80, 95, 8]} mood={mood} t={t} zAt={[110, 58]} ear={[110, 86]}/>
    </g>
  </g>;
}

function Kingfisher({ t, id, mood }) {
  const back = mix(t.fur, '#2C7A86', 0.5);
  const chest = mix(t.glow, '#D9783A', 0.55);
  const feet = mix(chest, '#C0442E', 0.4);
  return <g>
    <defs>
      <Radial id={id + 'k'} light={mix(back, t.paper, 0.35)} base={back} dark={mix(back, t.ink, 0.4)}/>
      <Radial id={id + 'c'} light={mix(chest, t.paper, 0.4)} base={chest} dark={mix(chest, '#8A4420', 0.35)}/>
    </defs>
    <path d="M34 156 C30 138 26 120 18 104 C30 118 36 134 40 156 Z" fill={t.reed} opacity="0.85"/>
    <path d="M128 120 C127 134 126 144 126 156" fill="none" stroke={t.reed} strokeWidth="2.4" strokeLinecap="round"/>
    <path d="M22 134 C56 128 100 126 142 117" fill="none" stroke={t.reed} strokeWidth="3.6" strokeLinecap="round"/>
    <path d="M142 117 C148 110 150 104 150 98 C146 104 142 108 136 112 Z" fill={t.reed}/>
    <g className="cf-breathe">
      <path d="M60 112 L40 132 L48 134.5 L66 118 Z" fill={mix(back, t.ink, 0.35)}/>
      <ellipse cx="76" cy="106" rx="23" ry="19" fill={`url(#${id}k)`}/>
      <path d="M70 95 C88 91 101 104 97 116 C93 126 77 128 68 120 C76 114 77 104 70 95 Z" fill={`url(#${id}c)`}/>
      <path d="M54 100 C62 90 82 92 86 106 C80 118 64 120 52 110 Z" fill={mix(back, t.ink, 0.25)}/>
      <g fill={mix(back, t.paper, 0.55)}>
        <circle cx="62" cy="100" r="1.3"/><circle cx="68" cy="97.5" r="1.3"/><circle cx="70" cy="103.5" r="1.3"/>
        <circle cx="76" cy="100.5" r="1.3"/><circle cx="64" cy="106" r="1.3"/><circle cx="76" cy="107" r="1.3"/>
      </g>
      <path d="M73 124 l-2.5 6 M79 124.5 l0 6" stroke={feet} strokeWidth="2.4" strokeLinecap="round"/>
    </g>
    <g className="cf-head">
      <circle cx="88" cy="84" r="16" fill={`url(#${id}k)`}/>
      <path d="M83 88 C90 83.5 98 85.5 103 90 C96 92.5 89 93 83 88 Z" fill={`url(#${id}c)`}/>
      <ellipse cx="95" cy="96" rx="6" ry="3.4" fill={t.paper}/>
      <ellipse cx="77" cy="91" rx="2.8" ry="3.8" fill={t.paper} opacity="0.9"/>
      <path d="M100.5 80 L137 86.5 L100.5 90.5 Z" fill={t.ink}/>
      <path d="M102 85.5 L132 86.5" stroke={t.paper} strokeWidth="0.8" opacity="0.3"/>
      <Face eyes={[[92, 81]]} r={2.8} mood={mood} t={t} zAt={[100, 62]} ear={[78, 80]}/>
    </g>
  </g>;
}

function Turtle({ t, id, mood }) {
  const leaf = mix(t.fur, '#5E8F52', 0.4);
  const skin = mix(t.belly, t.fur, 0.38);
  const petal = mix(t.glow, '#E89AAE', 0.68);
  return <g>
    <defs>
      <Radial id={id + 's'} light={t.furLight} base={t.fur} dark={t.furDark} cx="40%" cy="20%"/>
      <Radial id={id + 'k'} light={mix(skin, t.paper, 0.45)} base={skin} dark={mix(skin, t.ink, 0.3)}/>
      <Radial id={id + 'l'} light={mix(leaf, t.paper, 0.3)} base={leaf} dark={mix(leaf, t.ink, 0.3)} cy="50%"/>
    </defs>
    <ellipse cx="82" cy="148" rx="62" ry="11" fill={`url(#${id}l)`}/>
    <path d="M82 148 L28 146 M82 148 L46 156 M82 148 L134 145 M82 148 L120 157" stroke={mix(leaf, t.ink, 0.35)} strokeWidth="0.8" opacity="0.6"/>
    <g className="cf-sway">
      <path d="M30 141 C18 141 12 131 14 122 C24 124 30 132 30 141 Z" fill={mix(petal, '#B85A78', 0.25)}/>
      <path d="M30 141 C42 141 48 131 46 122 C36 124 30 132 30 141 Z" fill={mix(petal, '#B85A78', 0.25)}/>
      <path d="M30 141 C21 134 21 121 30 114 C39 121 39 134 30 141 Z" fill={petal}/>
      <path d="M30 120 C30 128 30 134 30 140" stroke={t.paper} strokeWidth="0.8" opacity="0.5"/>
    </g>
    <ellipse cx="56" cy="140" rx="8" ry="5" fill={`url(#${id}k)`}/>
    <ellipse cx="104" cy="140" rx="8" ry="5" fill={`url(#${id}k)`}/>
    <path d="M44 134 L35 139 L45 139 Z" fill={skin}/>
    <g className="cf-breathe">
      <path d="M44 137 C44 105 62 92 80 92 C98 92 116 105 116 137 Z" fill={`url(#${id}s)`}/>
      <path d="M41 137 Q80 145 119 137" fill="none" stroke={t.furDark} strokeWidth="4" strokeLinecap="round"/>
      <path d="M72 102 L88 102 L94 114 L88 126 L72 126 L66 114 Z" fill={t.furLight} fillOpacity="0.35" stroke={t.furDark} strokeWidth="1.1"/>
      <path d="M72 102 L65 95.5 M88 102 L95 95.5 M66 114 L46 117 M94 114 L114 117 M72 126 L68 137 M88 126 L92 137" stroke={t.furDark} strokeWidth="1.1"/>
      <path d="M55 107 C61 99 69 95.5 76 95" fill="none" stroke={t.paper} strokeWidth="2" strokeLinecap="round" opacity="0.5"/>
    </g>
    <g className="cf-head">
      <path d="M106 130 C113 124 116 118 118 111" fill="none" stroke={skin} strokeWidth="10" strokeLinecap="round"/>
      <ellipse cx="121" cy="106" rx="13" ry="11.5" fill={`url(#${id}k)`}/>
      <circle cx="113" cy="113" r="1" fill={mix(skin, t.ink, 0.4)}/><circle cx="129" cy="113" r="1" fill={mix(skin, t.ink, 0.4)}/>
      <Face eyes={[[116, 103], [126.5, 103]]} r={2.5} mouth={[121.3, 110.5, 2.8]} mood={mood} t={t} zAt={[134, 88]} ear={[134, 104]}/>
    </g>
  </g>;
}

function Duckling({ t, id, mood }) {
  const down = mix(t.glow, '#F4D35E', 0.4);
  const bill = mix('#E8883A', t.glow, 0.25);
  const foot = <path d="M63 151.5 L70 144.5 L77 151.5 Q70 154 63 151.5 Z" fill={bill}/>;
  return <g>
    <defs>
      <Radial id={id + 'd'} light={mix(down, t.paper, 0.6)} base={down} dark={mix(down, t.fur, 0.38)}/>
      <Radial id={id + 'o'} light={mix(bill, t.paper, 0.35)} base={bill} dark={mix(bill, '#9A4A1E', 0.4)}/>
    </defs>
    <path d="M70 139 L70 146 M90 139 L90 146" stroke={bill} strokeWidth="2.4" strokeLinecap="round"/>
    <g>{foot}</g>
    <g transform={MIRROR}>{foot}</g>
    <g className="cf-breathe">
      <ellipse cx="80" cy="121" rx="29" ry="24" fill={`url(#${id}d)`}/>
      <path d="M56 132 Q60 138 64 134 Q68 140 72 136 Q76 141 80 137 Q84 141 88 136 Q92 140 96 134 Q100 138 104 132" fill="none" stroke={mix(down, t.fur, 0.3)} strokeWidth="1" opacity="0.6"/>
      <path d="M53 110 C45 118 47 133 58 137 C60 127 60 117 53 110 Z" fill={mix(down, t.fur, 0.3)}/>
      <path d="M107 110 C115 118 113 133 102 137 C100 127 100 117 107 110 Z" fill={mix(down, t.fur, 0.3)}/>
      <ellipse cx="80" cy="126" rx="15" ry="12" fill={mix(down, t.paper, 0.5)} opacity="0.6"/>
    </g>
    <g className="cf-head">
      <path d="M77 61 C72 52 78 49 81 55 C83 48 90 50 86 59 Z" fill={`url(#${id}d)`}/>
      <circle cx="80" cy="80" r="21" fill={`url(#${id}d)`}/>
      <Face eyes={[[71.5, 77.5], [88.5, 77.5]]} r={2.8} mood={mood} t={t} zAt={[100, 58]} ear={[101, 80]}/>
      <path d="M69 89 C69 83.5 91 83.5 91 89 C91 93.5 69 93.5 69 89 Z" fill={`url(#${id}o)`}/>
      {mood === 'glad' && <path d="M72 91 Q80 99 88 91 Z" fill={mix(bill, '#9A4A1E', 0.35)}/>}
      <circle cx="76.5" cy="87" r="0.8" fill={t.ink} opacity="0.6"/><circle cx="83.5" cy="87" r="0.8" fill={t.ink} opacity="0.6"/>
    </g>
  </g>;
}

export const PETS = {
  'lamp-moth': Moth,
  'pebble-otter': Otter,
  'paper-heron': Heron,
  'monsoon-frog': Frog,
  'reed-kingfisher': Kingfisher,
  'lotus-turtle': Turtle,
  'shore-duckling': Duckling,
};

export const PORTRAIT = {
  'lamp-moth': [46, 50, 68],
  'pebble-otter': [50, 34, 60],
  'paper-heron': [84, 28, 58],
  'monsoon-frog': [44, 52, 72],
  'reed-kingfisher': [64, 58, 56],
  'lotus-turtle': [92, 82, 54],
  'shore-duckling': [52, 50, 56],
};
