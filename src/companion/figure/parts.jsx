export function Radial({ id, light, base, dark, cx = '38%', cy = '30%' }) {
  return <radialGradient id={id} cx={cx} cy={cy} r="80%">
    <stop offset="0" stopColor={light}/>
    <stop offset="0.55" stopColor={base}/>
    <stop offset="1" stopColor={dark}/>
  </radialGradient>;
}

function Eye({ x, y, r, mood, t, sclera, lid }) {
  const closed = mood === 'glad' || mood === 'sleepy';
  const stroke = { fill: 'none', stroke: t.ink, strokeWidth: r * 0.55, strokeLinecap: 'round' };
  const white = sclera && <circle cx={x} cy={y} r={r * 1.6} fill={closed ? lid : sclera} stroke={t.furDark} strokeWidth="0.8"/>;
  if (mood === 'glad') return <g>{white}<path d={`M${x - r} ${y + r * 0.35} Q${x} ${y - r * 1.15} ${x + r} ${y + r * 0.35}`} {...stroke}/></g>;
  if (mood === 'sleepy') return <g>{white}<path d={`M${x - r} ${y - r * 0.1} Q${x} ${y + r * 0.95} ${x + r} ${y - r * 0.1}`} {...stroke}/></g>;
  const big = mood === 'curious' ? 1.22 : 1;
  const look = mood === 'listening' ? r * 0.42 : 0;
  return <g>
    {white}
    <g className="cf-blink">
      <ellipse cx={x + look} cy={y} rx={r * 0.92 * big} ry={r * 1.08 * big} fill={t.ink}/>
      <circle cx={x + look - r * 0.32} cy={y - r * 0.42} r={r * 0.36 * big} fill={t.paper}/>
      {mood === 'curious' && <circle cx={x + look + r * 0.35} cy={y + r * 0.4} r={r * 0.16} fill={t.paper}/>}
    </g>
    {mood === 'calm' && <path d={`M${x - r * 1.1} ${y - r * 0.95} Q${x} ${y - r * 1.5} ${x + r * 1.1} ${y - r * 0.95}`} fill="none" stroke={t.ink} strokeWidth={r * 0.28} strokeLinecap="round" opacity="0.55"/>}
  </g>;
}

function Mouth({ x, y, w, mood, t }) {
  const line = { fill: 'none', stroke: t.ink, strokeWidth: Math.max(0.9, w * 0.28), strokeLinecap: 'round' };
  if (mood === 'glad') return <g>
    <path d={`M${x - w * 1.1} ${y} Q${x} ${y + w * 1.3} ${x + w * 1.1} ${y} Z`} fill={t.mouth}/>
    <ellipse cx={x} cy={y + w * 0.62} rx={w * 0.45} ry={w * 0.22} fill={t.blush}/>
  </g>;
  if (mood === 'curious') return <ellipse cx={x} cy={y + w * 0.25} rx={w * 0.3} ry={w * 0.38} fill={t.mouth}/>;
  if (mood === 'listening') return <path d={`M${x - w * 0.6} ${y} Q${x} ${y + w * 0.4} ${x + w * 0.6} ${y}`} {...line}/>;
  if (mood === 'sleepy') return <path d={`M${x - w * 0.4} ${y + w * 0.1} Q${x} ${y + w * 0.35} ${x + w * 0.4} ${y + w * 0.1}`} {...line}/>;
  return <path d={`M${x - w} ${y} Q${x} ${y + w * 0.6} ${x + w} ${y}`} {...line}/>;
}

export function Face({ eyes, r = 3, mouth, mood = 'calm', t, sclera, lid, blush = true, brow, zAt, ear }) {
  const single = eyes.length === 1;
  return <g className="cf-face">
    {blush && eyes.map(([x, y], index) => <ellipse key={'b' + index} cx={x + (single ? -r * 0.4 : (index ? 1 : -1) * r * 0.9)} cy={y + r * 2.1}
      rx={r * 1.45} ry={r * 0.8} fill={t.blush} opacity={mood === 'glad' ? 0.8 : 0.42}/>)}
    {eyes.map(([x, y], index) => <Eye key={index} x={x} y={y} r={r} mood={mood} t={t} sclera={sclera} lid={lid}/>)}
    {(brow || mood === 'curious') && eyes.map(([x, y], index) => <path key={'w' + index}
      d={mood === 'curious'
        ? `M${x - r} ${y - r * 2.3} Q${x} ${y - r * 3.1} ${x + r} ${y - r * 2.3}`
        : `M${x - r} ${y - r * 1.9} Q${x} ${y - r * 2.35} ${x + r} ${y - r * 1.9}`}
      fill="none" stroke={brow || t.ink} strokeWidth={r * 0.42} strokeLinecap="round" opacity={brow ? 1 : 0.7}/>)}
    {mouth && <Mouth x={mouth[0]} y={mouth[1]} w={mouth[2]} mood={mood} t={t}/>}
    {mood === 'listening' && ear && <g className="cf-listen" fill="none" stroke={t.glowDeep} strokeWidth="1.3" strokeLinecap="round">
      <path d={`M${ear[0]} ${ear[1] - 4} Q${ear[0] + 3.5} ${ear[1]} ${ear[0]} ${ear[1] + 4}`}/>
      <path d={`M${ear[0] + 3.5} ${ear[1] - 7} Q${ear[0] + 9} ${ear[1]} ${ear[0] + 3.5} ${ear[1] + 7}`} opacity="0.6"/>
    </g>}
    {mood === 'sleepy' && zAt && <g className="cf-z" fill="none" stroke={t.ink} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.75">
      <path d={`M${zAt[0]} ${zAt[1]} h6.5 l-6.5 7.5 h6.5`}/>
      <path d={`M${zAt[0] + 9} ${zAt[1] - 10} h4.5 l-4.5 5 h4.5`} opacity="0.7"/>
    </g>}
  </g>;
}
