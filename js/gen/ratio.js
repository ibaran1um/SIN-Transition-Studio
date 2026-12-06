export const KEYS = ['main', 'sub', 'accent'];
export const KEY_LABEL = { main: 'メイン', sub: 'サブ', accent: 'アクセント' };

function roundTo(values, total) {
  const floors = values.map(Math.floor);
  let rest = total - floors.reduce((s, v) => s + v, 0);
  const order = values.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (rest <= 0) break; floors[i]++; rest--; }
  return floors;
}

export function redistribute(palette, key, value) {
  const v = Math.min(Math.max(Math.round(value), 0), 100);
  const next = Object.fromEntries(KEYS.map((k) => [k, palette[k].ratio]));
  next[key] = v;
  const free = KEYS.filter((k) => k !== key && !palette[k].ratioLocked);
  const lockedSum = KEYS.filter((k) => k !== key && palette[k].ratioLocked).reduce((s, k) => s + palette[k].ratio, 0);
  const remain = 100 - v - lockedSum;
  if (free.length && remain >= 0) {
    const base = free.map((k) => palette[k].ratio);
    const baseSum = base.reduce((s, x) => s + x, 0);
    const raw = base.map((b) => (baseSum > 0 ? (remain * b) / baseSum : remain / free.length));
    roundTo(raw, remain).forEach((r, i) => { next[free[i]] = r; });
  }
  return next;
}

export function validate(palette) {
  const errors = [];
  const sum = KEYS.reduce((s, k) => s + palette[k].ratio, 0);
  if (sum !== 100) errors.push(`割合の合計が ${sum}% です。100% にしてください。`);
  const { main, sub, accent } = palette;
  if (!(main.ratio >= sub.ratio && sub.ratio >= accent.ratio)) {
    errors.push('割合は「メイン ≥ サブ ≥ アクセント」になるようにしてください。');
  }
  return errors;
}

export function randomRatios(palette, rng) {
  const locked = Object.fromEntries(KEYS.filter((k) => palette[k].ratioLocked).map((k) => [k, palette[k].ratio]));
  const free = KEYS.filter((k) => !(k in locked));
  if (!free.length) return Object.fromEntries(KEYS.map((k) => [k, palette[k].ratio]));
  for (let attempt = 0; attempt < 200; attempt++) {
    const r = { ...locked };
    const step = 5;
    const cand = {
      main: Math.round(rng.range(45, 90) / step) * step,
      accent: rng.chance(0.12) ? 0 : Math.round(rng.range(5, 20) / step) * step,
    };
    cand.sub = 100 - cand.main - cand.accent;
    for (const k of free) r[k] = cand[k];
    const diff = 100 - KEYS.reduce((s, k) => s + r[k], 0);
    if (diff !== 0) {
      const adj = free.includes('sub') ? 'sub' : free[0];
      r[adj] += diff;
    }
    if (KEYS.some((k) => r[k] < 0 || r[k] > 100)) continue;
    if (r.main >= r.sub && r.sub >= r.accent) return r;
  }
  return Object.fromEntries(KEYS.map((k) => [k, palette[k].ratio]));
}
