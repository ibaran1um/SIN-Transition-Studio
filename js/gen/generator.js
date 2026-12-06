import { createRng } from './rng.js';
import { CONCRETE_THEMES, DENSITIES, themeById } from './palettes.js';
import { KEYS, KEY_LABEL } from './ratio.js';
import { newId } from '../ids.js';
import { PATH_SHAPES } from '../shapes.js';

const MARGIN = 0.02;
const OVERLAP = 0.006;

export function sectionTiming(sections) {
  const d = {};
  let sum = 0;
  for (const k of ['in', 'main', 'out']) {
    d[k] = sections[k].on ? Math.max(0, Number(sections[k].ratio) || 0) : 0;
    sum += d[k];
  }
  if (sum <= 0) return { in: 0, main: 0, out: 0, inStart: 0, inEnd: 0, outStart: 1, outEnd: 1 };
  const a = d.in / sum;
  const b = d.main / sum;
  const c = d.out / sum;
  return { in: a, main: b, out: c, inStart: 0, inEnd: a, outStart: a + b, outEnd: a + b + c };
}

export function decideDensity(themeId, palette, seed) {
  const rng = createRng(seed ^ 0x51ed270b);
  const w = { ...themeById(themeId).density };
  if (palette.accent.ratio >= 20) w.decorative *= 1.8;
  return rng.weighted(w);
}

function baseLayer(props) {
  return {
    id: newId(), type: 'shape', visible: true, locked: false, generated: true,
    rotation: 0, scale: 1, opacity: 1, radius: 0, keepSquare: false,
    fill: null, stroke: null, strokeWidth: 0, lineCap: 'round', lineJoin: 'round', sides: 6,
    animations: [],
    ...props,
  };
}

const anim = (prop, start, end, from, to, easing) => ({
  id: newId('a'), prop, start, end, from, to, easing, repeat: 'none',
});

const staggered = (phStart, phDur, rank, spread) => {
  const st = phStart + rank * spread * phDur;
  return [st, st + (1 - spread) * phDur];
};

function exitDistance(cx, cy, hx, hy, dx, dy, W, H) {
  const m = MARGIN * Math.min(W, H);
  const ts = [];
  if (dx > 1e-6) ts.push((W - (cx - hx) + m) / dx);
  if (dx < -1e-6) ts.push((cx + hx + m) / -dx);
  if (dy > 1e-6) ts.push((H - (cy - hy) + m) / dy);
  if (dy < -1e-6) ts.push((cy + hy + m) / -dy);
  return ts.length ? Math.min(...ts) : 0;
}

function halfExtents(l, W, H) {
  const unit = Math.min(W, H);
  const w = l.keepSquare || ['circle', 'triangle', 'polygon', 'line', ...PATH_SHAPES].includes(l.shape) ? l.w * unit : l.w * W;
  const h = l.keepSquare || ['circle', 'triangle', 'polygon', ...PATH_SHAPES].includes(l.shape) ? l.w * unit : l.shape === 'line' ? 0 : l.h * H;
  const r = ((l.rotation || 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  return [(w * c + h * s) / 2 + (l.strokeWidth || 0) * unit, (w * s + h * c) / 2 + (l.strokeWidth || 0) * unit];
}

function pushMove(l, W, H, dpx, start, end, easing, entering) {
  const [ox, oy] = dpx;
  if (Math.abs(ox) > 0.5) {
    const off = l.x + ox / W;
    l.animations.push(anim('x', start, end, entering ? off : l.x, entering ? l.x : off, easing));
  }
  if (Math.abs(oy) > 0.5) {
    const off = l.y + oy / H;
    l.animations.push(anim('y', start, end, entering ? off : l.y, entering ? l.y : off, easing));
  }
}

function activeColors(palette) {
  return KEYS.filter((k) => palette[k].ratio > 0)
    .map((k) => ({ key: k, color: palette[k].color, frac: palette[k].ratio / 100 }))
    .sort((a, b) => b.frac - a.frac);
}

function apportion(fracs, total) {
  const raw = fracs.map((f) => f * total);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((s, v) => s + v, 0);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (rest-- > 0) out[i]++; });
  return out;
}

function designBands(rng, theme, colors, W, H) {
  const vertical = H > W;
  let theta;
  if (theme === 'digital') {
    theta = vertical ? 90 : rng.chance(0.75) ? 0 : 90;
  } else {
    const [a, b] = theme === 'elegant' ? (vertical ? [25, 35] : [8, 15]) : (vertical ? [30, 40] : [20, 35]);
    theta = (vertical ? 90 : 0) + rng.range(a, b) * (rng.chance(0.5) ? 1 : -1);
  }
  const [nMin, nMax] = theme === 'elegant' ? [3, 5] : theme === 'digital' ? [4, 8] : [4, 7];
  const n = Math.max(rng.int(nMin, nMax), colors.length);

  const extra = apportion(colors.map((c) => c.frac), n - colors.length);
  let pieces = [];
  colors.forEach((c, i) => {
    const m = 1 + extra[i];
    const ws = Array.from({ length: m }, () => rng.range(0.7, 1.3));
    const sum = ws.reduce((s, v) => s + v, 0);
    ws.forEach((w) => pieces.push({ ...c, frac: (c.frac * w) / sum }));
  });

  let order = null;
  for (let t = 0; t < 200 && !order; t++) {
    const cand = rng.shuffle(pieces);
    if (cand.every((p, i) => i === 0 || p.key !== cand[i - 1].key)) order = cand;
  }
  if (!order) {
    order = [];
    for (const p of rng.shuffle(pieces)) {
      const last = order[order.length - 1];
      if (last && last.key === p.key) last.frac += p.frac; else order.push({ ...p });
    }
  }
  pieces = order;

  const tr = (theta * Math.PI) / 180;
  const cos = Math.cos(tr);
  const sin = Math.sin(tr);
  const E = (W / 2) * Math.abs(cos) + (H / 2) * Math.abs(sin);
  const Eb = (W / 2) * Math.abs(sin) + (H / 2) * Math.abs(cos);
  const ov = OVERLAP * Math.min(W, H);
  const L = 2 * Eb + 2 * ov;
  let acc = -E;
  return pieces.map((p, i) => {
    const edge0 = i === 0 ? ov : 0;
    const edge1 = i === pieces.length - 1 ? ov : 0;
    const wpx0 = 2 * E * p.frac;
    const start = acc - edge0;
    acc += wpx0;
    const wpx = acc + edge1 - start;
    const s = start + wpx / 2;
    const cx = W / 2 + s * cos;
    const cy = H / 2 + s * sin;
    return {
      layer: baseLayer({
        name: `帯 ${i + 1}（${KEY_LABEL[p.key]}）`, shape: 'rect', role: 'cover', colorKey: p.key,
        x: cx / W, y: cy / H, w: (wpx + ov) / W, h: L / H, rotation: theta, fill: p.color,
      }),
      meta: { kind: 'band', index: i, count: pieces.length, s, wpx, L, E, Eb, theta },
    };
  });
}

function designGrid(rng, theme, colors, W, H) {
  const k = theme === 'digital' ? rng.int(4, 7) : rng.int(3, 5);
  const unit = Math.min(W, H) / k;
  const cols = Math.max(1, Math.round(W / unit));
  const rows = Math.max(1, Math.round(H / unit));
  const N = cols * rows;
  const counts = apportion(colors.map((c) => c.frac), N);
  let cells = [];
  colors.forEach((c, i) => { for (let j = 0; j < counts[i]; j++) cells.push(c); });
  cells = rng.shuffle(cells);
  const conflicts = (arr, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    let n = 0;
    for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && arr[rr * cols + cc].key === arr[idx].key) n++;
    }
    return n;
  };
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < N; i++) {
      if (!conflicts(cells, i)) continue;
      const j = rng.int(0, N - 1);
      const before = conflicts(cells, i) + conflicts(cells, j);
      [cells[i], cells[j]] = [cells[j], cells[i]];
      if (conflicts(cells, i) + conflicts(cells, j) > before) [cells[i], cells[j]] = [cells[j], cells[i]];
    }
  }
  const cw = W / cols;
  const ch = H / rows;
  const ov = OVERLAP * Math.min(W, H);
  return cells.map((c, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return {
      layer: baseLayer({
        name: `タイル ${row + 1}-${col + 1}（${KEY_LABEL[c.key]}）`, shape: 'rect', role: 'cover', colorKey: c.key,
        x: (col + 0.5) / cols, y: (row + 0.5) / rows, w: (cw + ov) / W, h: (ch + ov) / H, fill: c.color,
      }),
      meta: { kind: 'cell', row, col, rows, cols, cw, ch },
    };
  });
}

function designIris(rng, theme, colors, W, H) {
  const cx = theme === 'pop' ? rng.range(0.32, 0.68) : 0.5;
  const cy = theme === 'pop' ? rng.range(0.32, 0.68) : 0.5;
  let pieces = colors.map((c) => ({ ...c }));
  if (theme === 'pop' && pieces.length >= 2 && rng.chance(0.5)) {
    const [m, ...rest] = pieces;
    pieces = [{ ...m, frac: m.frac * 0.6 }, rest[0], { ...m, frac: m.frac * 0.4 }, ...rest.slice(1)];
  }
  const px = cx * W;
  const py = cy * H;
  const R = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot(x - px, y - py))) + OVERLAP * Math.min(W, H);
  const unit = Math.min(W, H);
  return pieces.map((p, i) => {
    const inner = pieces.slice(i).reduce((s, q) => s + q.frac, 0);
    const r = i === 0 ? R : Math.min(Math.sqrt((inner * W * H) / Math.PI), R * 0.97);
    return {
      layer: baseLayer({
        name: `円 ${i + 1}（${KEY_LABEL[p.key]}）`, shape: 'circle', role: 'cover', colorKey: p.key, keepSquare: true,
        x: cx, y: cy, w: (2 * r) / unit, h: (2 * r) / unit, fill: p.color,
      }),
      meta: { kind: 'ring', index: i, count: pieces.length },
    };
  });
}

const TEMPLATE_WEIGHTS = {
  elegant: { bands: 6, iris: 3, grid: 1 },
  digital: { bands: 4, grid: 6, iris: 0 },
  pop: { bands: 35, iris: 40, grid: 25 },
};

const DECOR_TYPES = {
  elegant: { ring: 4, line: 4, dot: 2 },
  digital: { frame: 3, line: 4, hex: 2, square: 2 },
  pop: { dot: 4, ring: 3, triangle: 3, pentagon: 1 },
};

function designDecor(rng, theme, palette, W, H, count, chosen = []) {
  const typeWeights = chosen.length ? Object.fromEntries(chosen.map((t) => [t, 1])) : DECOR_TYPES[theme];
  const key = palette.accent.ratio > 0 ? 'accent' : palette.sub.ratio > 0 ? 'sub' : null;
  if (!key || count <= 0) return [];
  const color = palette[key].color;
  const sw = theme === 'elegant' ? [0.003, 0.006] : theme === 'digital' ? [0.004, 0.008] : [0.01, 0.02];
  const placed = [];
  const out = [];
  const MAX_DECOR = 30;
  for (let i = 0; i < MAX_DECOR; i++) {
    const type = rng.weighted(typeWeights);
    let x = 0.5;
    let y = 0.5;
    for (let t = 0; t < 25; t++) {
      x = rng.range(0.08, 0.92);
      y = rng.range(0.08, 0.92);
      if (placed.every(([px, py]) => Math.hypot(px - x, py - y) > 0.1)) break;
    }
    placed.push([x, y]);
    const strokeWidth = rng.range(sw[0], sw[1]);
    const common = { role: 'decor', colorKey: key, x, y, h: 0 };
    let l;
    switch (type) {
      case 'ring':
        l = baseLayer({ ...common, name: '装飾：リング', shape: 'circle', keepSquare: true, w: rng.range(0.08, theme === 'elegant' ? 0.4 : 0.22), stroke: color, strokeWidth });
        break;
      case 'dot':
        l = baseLayer({ ...common, name: '装飾：ドット', shape: 'circle', keepSquare: true, w: rng.range(0.015, theme === 'pop' ? 0.07 : 0.03), fill: color });
        break;
      case 'line': {
        const rot = theme === 'digital' ? rng.pick([0, 90, 45, -45]) : rng.range(-60, 60);
        l = baseLayer({ ...common, name: '装飾：ライン', shape: 'line', w: rng.range(0.1, 0.4), rotation: rot, stroke: color, strokeWidth, lineCap: theme === 'digital' ? 'butt' : 'round' });
        break;
      }
      case 'frame':
        l = baseLayer({ ...common, name: '装飾：フレーム', shape: 'rect', keepSquare: true, w: rng.range(0.06, 0.2), stroke: color, strokeWidth, lineJoin: 'miter', rotation: rng.pick([0, 45]) });
        break;
      case 'square':
        l = baseLayer({ ...common, name: '装飾：スクエア', shape: 'rect', keepSquare: true, w: rng.range(0.015, 0.04), fill: color });
        break;
      case 'hex':
        l = baseLayer({ ...common, name: '装飾：六角形', shape: 'polygon', sides: 6, w: rng.range(0.06, 0.18), stroke: color, strokeWidth, lineJoin: 'miter' });
        break;
      case 'triangle':
        l = baseLayer({ ...common, name: '装飾：三角形', shape: 'triangle', w: rng.range(0.04, 0.12), fill: color, rotation: rng.range(0, 120) });
        break;
      case 'pentagon':
        l = baseLayer({ ...common, name: '装飾：五角形', shape: 'polygon', sides: 5, w: rng.range(0.05, 0.12), fill: color, rotation: rng.range(0, 72) });
        break;
      case 'snowflake': {
        const w = rng.range(0.06, 0.16);
        l = baseLayer({ ...common, name: '装飾：氷の結晶', shape: 'snowflake', w, stroke: color, strokeWidth: Math.max(w * 0.07, 0.003), rotation: rng.range(0, 60) });
        break;
      }
      default: {
        const LABEL = { cloud: '雲', star5: '星', star4: '4つ角の星', drop: 'しずく', wave: 'ウェーブ', note: '音符' };
        const spin = type === 'star5' || type === 'star4' ? rng.range(-36, 36) : rng.range(-15, 15);
        l = baseLayer({ ...common, name: `装飾：${LABEL[type]}`, shape: type, w: rng.range(0.05, theme === 'pop' ? 0.18 : 0.14), fill: color, rotation: spin });
      }
    }
    l.h = l.w;
    out.push(l);
  }
  return out.slice(0, count);
}

const EASE = {
  elegant: { in: ['easeInOut', 'easeOut'], out: ['easeInOut', 'easeIn'], stagger: [0.1, 0.3] },
  digital: { in: ['easeOut', 'linear'], out: ['easeIn', 'linear'], stagger: [0.3, 0.6] },
  pop: { in: ['easeOut'], out: ['easeIn'], stagger: [0.2, 0.45] },
};
const MODE_WEIGHTS = {
  band: { elegant: { sweep: 4, split: 3, stretch: 3 }, digital: { sweep: 3, drop: 4, stretch: 2 }, pop: { sweep: 3, drop: 3, split: 2 } },
  cell: { elegant: { pop: 1 }, digital: { pop: 3, drop: 2 }, pop: { pop: 3, drop: 1 } },
  ring: { elegant: { bloom: 1 }, digital: { bloom: 1 }, pop: { bloom: 3, slide: 1 } },
};

function rankOf(meta, order, rng) {
  switch (meta.kind) {
    case 'band': {
      const t = meta.count > 1 ? meta.index / (meta.count - 1) : 0;
      if (order === 'backward') return 1 - t;
      if (order === 'center') return Math.abs(t - 0.5) * 2;
      return t;
    }
    case 'cell': {
      const { row, col, rows, cols } = meta;
      if (order === 'col') return cols * rows > 1 ? (col * rows + row) / (cols * rows - 1) : 0;
      if (order === 'diag') return rows + cols > 2 ? (row + col) / (rows + cols - 2) : 0;
      if (order === 'center') {
        const d = Math.hypot((col + 0.5) / cols - 0.5, (row + 0.5) / rows - 0.5);
        return Math.min(d / 0.7072, 1);
      }
      if (order === 'random') return rng.next();
      return cols * rows > 1 ? (row * cols + col) / (cols * rows - 1) : 0;
    }
    default:
      return meta.count > 1 ? meta.index / (meta.count - 1) : 0;
  }
}

function applyCoverMotion(items, kind, theme, rng, T, W, H) {
  const ease = EASE[theme];
  const mode = rng.weighted(MODE_WEIGHTS[kind][theme]);
  const outMode = mode === 'split' || theme !== 'elegant' ? rng.pick(['continue', 'reverse']) : rng.pick(['continue', 'continue', 'reverse']);
  const order = kind === 'band' ? rng.pick(['forward', 'backward', 'center'])
    : kind === 'cell' ? rng.pick(['row', 'col', 'diag', 'center', 'random']) : 'outer';
  const easeIn = rng.pick(ease.in);
  const easeOut = rng.pick(ease.out);
  const spread = items.length > 1 ? rng.range(...ease.stagger) : 0;
  const sigma = rng.chance(0.5) ? 1 : -1;
  const dropDir = rng.chance(0.5) ? 1 : -1;
  const ranks = items.map((it) => rankOf(it.meta, order, rng));
  const unit = Math.min(W, H);
  const m = MARGIN * unit;

  items.forEach(({ layer: l, meta }, i) => {
    const r = ranks[i];
    const inSpan = staggered(T.inStart, T.in, r, spread);
    const outRank = outMode === 'reverse' ? 1 - r : r;
    const outSpan = staggered(T.outStart, T.out, outRank, spread);

    if (meta.kind === 'band') {
      const tr = (meta.theta * Math.PI) / 180;
      const n = [Math.cos(tr), Math.sin(tr)];
      const b = [-Math.sin(tr), Math.cos(tr)];
      const offN = (side) => (side > 0 ? meta.E - meta.s + meta.wpx / 2 + m : -(meta.E + meta.s + meta.wpx / 2 + m));
      const D = meta.Eb + meta.L / 2 + m;
      if (mode === 'stretch') {
        if (T.in > 0) l.animations.push(anim('h', ...inSpan, 0, l.h, easeIn));
        if (T.out > 0) l.animations.push(anim('h', ...outSpan, l.h, 0, easeOut));
        return;
      }
      let inVec;
      let outVec;
      if (mode === 'sweep' || mode === 'split') {
        const side = mode === 'sweep' ? -sigma : (meta.s >= 0 ? 1 : -1);
        const dIn = offN(side);
        const dOut = outMode === 'reverse' ? dIn : offN(-side);
        inVec = [n[0] * dIn, n[1] * dIn];
        outVec = [n[0] * dOut, n[1] * dOut];
      } else {
        const side = (meta.index % 2 ? 1 : -1) * dropDir;
        inVec = [b[0] * side * D, b[1] * side * D];
        outVec = outMode === 'reverse' ? inVec : [-inVec[0], -inVec[1]];
      }
      if (T.in > 0) pushMove(l, W, H, inVec, ...inSpan, easeIn, true);
      if (T.out > 0) pushMove(l, W, H, outVec, ...outSpan, easeOut, false);
      return;
    }

    if (meta.kind === 'cell') {
      if (mode === 'pop') {
        const rad = theme === 'pop' ? Math.min(meta.cw, meta.ch) / 2 / unit : 0;
        if (T.in > 0) {
          l.animations.push(anim('scale', ...inSpan, 0, 1, easeIn));
          if (rad) l.animations.push(anim('radius', ...inSpan, rad, 0, easeIn));
        }
        if (T.out > 0) {
          l.animations.push(anim('scale', ...outSpan, 1, 0, easeOut));
          if (rad) l.animations.push(anim('radius', ...outSpan, 0, rad, easeOut));
        }
        return;
      }
      const side = (meta.col % 2 ? 1 : -1) * dropDir;
      const [hx, hy] = halfExtents(l, W, H);
      const cx = l.x * W;
      const cy = l.y * H;
      const dIn = exitDistance(cx, cy, hx, hy, 0, side, W, H);
      const inVec = [0, side * dIn];
      const outVec = outMode === 'reverse' ? inVec : [0, -side * exitDistance(cx, cy, hx, hy, 0, -side, W, H)];
      if (T.in > 0) pushMove(l, W, H, inVec, ...inSpan, easeIn, true);
      if (T.out > 0) pushMove(l, W, H, outVec, ...outSpan, easeOut, false);
      return;
    }

    if (mode === 'bloom') {
      if (T.in > 0) l.animations.push(anim('scale', ...inSpan, 0, 1, easeIn));
      const shrinkSpan = staggered(T.outStart, T.out, 1 - r, spread);
      if (T.out > 0) l.animations.push(anim('scale', ...shrinkSpan, 1, 0, easeOut));
      return;
    }
    const ang = rng.range(0, Math.PI * 2);
    const dir = [Math.cos(ang), Math.sin(ang)];
    const [hx, hy] = halfExtents(l, W, H);
    const cx = l.x * W;
    const cy = l.y * H;
    const dIn = exitDistance(cx, cy, hx, hy, -dir[0], -dir[1], W, H);
    const inVec = [-dir[0] * dIn, -dir[1] * dIn];
    const dOut = exitDistance(cx, cy, hx, hy, dir[0], dir[1], W, H);
    const outVec = outMode === 'reverse' ? inVec : [dir[0] * dOut, dir[1] * dOut];
    if (T.in > 0) pushMove(l, W, H, inVec, ...inSpan, easeIn, true);
    if (T.out > 0) pushMove(l, W, H, outVec, ...outSpan, easeOut, false);
  });
}

function applyDecorMotion(decors, theme, rng, T) {
  decors.forEach((l, i) => {
    const r = decors.length > 1 ? i / (decors.length - 1) : 0;
    const shuffled = rng.next();
    if (T.in > 0) {
      const st = T.inStart + T.in * (0.4 + 0.25 * shuffled);
      const span = [st, st + T.in * 0.35];
      if (theme === 'elegant') {
        l.animations.push(anim('opacity', ...span, 0, 1, 'easeOut'));
        l.animations.push(anim('scale', ...span, 0.6, 1, 'easeOut'));
      } else {
        l.animations.push(anim('scale', ...span, 0, 1, 'easeOut'));
      }
    }
    if (T.main > 0) {
      let delta;
      if (theme === 'elegant') delta = rng.range(10, 30) * (rng.chance(0.5) ? 1 : -1);
      else if (theme === 'digital') delta = rng.pick([90, -90, 0]);
      else delta = rng.range(90, 270) * (rng.chance(0.5) ? 1 : -1);
      if (delta) l.animations.push(anim('rotation', T.inEnd, T.outStart, l.rotation, l.rotation + delta, 'linear'));
    }
    if (T.out > 0) {
      const st = T.outStart + T.out * (0.25 * r);
      const span = [st, st + T.out * 0.35];
      l.animations.push(anim('scale', ...span, 1, 0, 'easeIn'));
      if (theme === 'elegant') l.animations.push(anim('opacity', ...span, 1, 0, 'easeIn'));
    }
  });
}

export function generate(project) {
  const { width: W, height: H } = project.output;
  const g = project.gen;
  const palette = project.palette;
  const colors = activeColors(palette);

  const drng = createRng(g.seeds.design);
  const designTheme = g.theme === 'random' ? drng.pick(CONCRETE_THEMES) : g.theme;
  const template = drng.weighted(TEMPLATE_WEIGHTS[designTheme]);
  const items = template === 'bands' ? designBands(drng, designTheme, colors, W, H)
    : template === 'grid' ? designGrid(drng, designTheme, colors, W, H)
      : designIris(drng, designTheme, colors, W, H);

  const density = DENSITIES.find((d) => d.id === g.density) || DENSITIES[1];
  const decorRng = createRng(g.seeds.design ^ 0x9e3779b9);
  const decorCount = decorRng.int(...density.decor);
  const decors = designDecor(decorRng, designTheme, palette, W, H, decorCount, g.decorShapes || []);

  const mrng = createRng(g.seeds.motion);
  const motionTheme = g.theme === 'random' ? mrng.pick(CONCRETE_THEMES) : g.theme;
  const T = sectionTiming(g.sections);
  const kind = items[0].meta.kind;
  applyCoverMotion(items, kind, motionTheme, mrng, T, W, H);
  applyDecorMotion(decors, motionTheme, mrng, T);

  return {
    layers: [...items.map((it) => it.layer), ...decors],
    info: { designTheme, motionTheme, template },
  };
}
