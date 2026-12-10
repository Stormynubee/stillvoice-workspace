import { PALETTE_COLORS } from '../schema.mjs';

function channels(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function mix(a, b, amount) {
  const from = channels(a);
  const to = channels(b);
  return '#' + from.map((part, index) => Math.round(part + (to[index] - part) * amount).toString(16).padStart(2, '0')).join('');
}

export function tonesFor(palette) {
  const c = PALETTE_COLORS[palette] || PALETTE_COLORS.dusk;
  return {
    ...c,
    furLight: mix(c.fur, c.paper, 0.38),
    furDark: mix(c.fur, c.ink, 0.42),
    bellyLight: mix(c.belly, '#ffffff', 0.45),
    bellyDark: mix(c.belly, c.fur, 0.35),
    glowSoft: mix(c.glow, c.paper, 0.45),
    glowDeep: mix(c.glow, '#9A5A22', 0.45),
    blush: mix(c.glow, '#E07A6A', 0.6),
    mouth: mix(c.ink, '#7A2E2A', 0.4),
    water: mix(c.fur, c.paper, 0.6),
    reed: mix(c.fur, '#7C8A3E', 0.45),
    stone: mix(c.paper, c.ink, 0.42),
  };
}
