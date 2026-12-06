export const EASINGS = {
  linear: (t) => t,
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - (1 - t) ** 3,
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function progress(a, time) {
  const span = a.end - a.start;
  if (span <= 0) return time >= a.start ? 1 : 0;
  const raw = (time - a.start) / span;
  if (raw <= 0) return 0;
  if (a.repeat === 'loop') return raw % 1;
  if (a.repeat === 'pingpong') {
    const c = raw % 2;
    return c <= 1 ? c : 2 - c;
  }
  return clamp01(raw);
}

function hexToRgb(hex) {
  const n = parseInt(String(hex).slice(1), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function lerpValue(from, to, e) {
  if (typeof from === 'string' && from.startsWith('#')) {
    const a = hexToRgb(from);
    const b = hexToRgb(to);
    return `#${a.map((v, i) => Math.round(v + (b[i] - v) * e).toString(16).padStart(2, '0')).join('')}`;
  }
  if (Array.isArray(from)) return from.map((v, i) => v + (to[i] - v) * e);
  return from + (to - from) * e;
}

export function evaluateLayer(layer, u, t = u) {
  const out = { ...layer };
  const anims = [...(layer.animations || [])].sort((a, b) => a.start - b.start);
  const touched = new Set();
  for (const a of anims) {
    const time = a.timeBase === 'sec' ? t : u;
    if (touched.has(a.prop) && time < a.start) continue;
    touched.add(a.prop);
    const e = (EASINGS[a.easing] || EASINGS.linear)(progress(a, time));
    const v = lerpValue(a.from, a.to, e);
    if (a.prop === 'position') { out.x = v[0]; out.y = v[1]; } else out[a.prop] = v;
  }
  return out;
}
