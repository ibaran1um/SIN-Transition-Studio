import { newId } from './ids.js';
import { timeAt, localSize, applyTransform, shapePath, fillOn, strokeOn, groupMatrix, evaluateAtTime } from './render.js';
import { findById } from './tree.js';
import { PATH_SHAPES, pathShapeLabel, isStrokeOnlyShape } from './shapes.js';

export const SHAPE_KINDS = [
  { id: 'circle', label: '円' },
  { id: 'ellipse', label: '楕円' },
  { id: 'rect', label: '四角形' },
  { id: 'triangle', label: '三角形' },
  { id: 'polygon', label: '多角形' },
  { id: 'line', label: '直線' },
  ...PATH_SHAPES.map((id) => ({ id, label: pathShapeLabel(id) })),
  { id: 'background', label: '背景' },
];
export const shapeLabel = (id) => SHAPE_KINDS.find((k) => k.id === id)?.label ?? id;

const common = () => ({
  id: newId(), visible: true, locked: false, generated: false,
  x: 0.5, y: 0.5, rotation: 0, scale: 1, opacity: 1, animations: [],
});

export function createShape(kind, project) {
  const { width: W, height: H } = project.output;
  const pal = project.palette;
  const base = {
    ...common(), type: 'shape', shape: kind, name: shapeLabel(kind),
    w: 0.3, h: 0.3, keepSquare: false, radius: 0, sides: 6,
    fill: pal.accent.color, stroke: pal.sub.color, strokeWidth: 0.01,
    fillOn: true, strokeOn: false, lineCap: 'round', lineJoin: 'round',
  };
  switch (kind) {
    case 'ellipse': base.w = 0.3; base.h = (0.2 * W) / H; break;
    case 'rect': base.w = 0.2; base.h = (0.2 * W) / H; break;
    case 'line': base.w = 0.4; base.fillOn = false; base.strokeOn = true; base.stroke = pal.accent.color; break;
    case 'background': base.fill = pal.main.color; break;
    case 'snowflake': base.w = 0.3; base.fillOn = false; base.strokeOn = true; base.stroke = pal.accent.color; base.strokeWidth = 0.012; break;
    default: break;
  }
  return base;
}

export function createText(project) {
  return {
    ...common(), type: 'text', name: 'テキスト',
    text: 'テキスト', lineSizes: [0.1], fontFamily: 'sans-serif', fontWeight: 'bold', align: 'center', lineHeight: 1.25,
    fill: '#FFFFFF', fillOn: true, stroke: project.palette.main.color, strokeWidth: 0.008, strokeOn: true,
  };
}

export function createImage(project, { src, natW, natH }, name = '画像') {
  const w = natH > natW ? (0.4 * natW) / natH : 0.4;
  return { ...common(), type: 'image', name, src, natW, natH, w, flipX: false, flipY: false };
}

export function markManual(layer, output) {
  if (layer.type === 'group') { layer.children.forEach((c) => markManual(c, output)); return layer; }
  if (!layer.generated) return layer;
  layer.generated = false;
  for (const a of layer.animations) {
    if (a.timeBase === 'sec') continue;
    a.start = round3(timeAt(output, a.start));
    a.end = round3(timeAt(output, a.end));
    a.timeBase = 'sec';
  }
  return layer;
}
const round3 = (v) => Math.round(v * 1000) / 1000;

export function moveBy(l, dx, dy) {
  l.x += dx; l.y += dy;
  for (const a of l.animations) {
    if (a.prop === 'x') { a.from += dx; a.to += dx; }
    if (a.prop === 'y') { a.from += dy; a.to += dy; }
    if (a.prop === 'position') { a.from = [a.from[0] + dx, a.from[1] + dy]; a.to = [a.to[0] + dx, a.to[1] + dy]; }
  }
}

export function rotateBy(l, deg) {
  l.rotation = (l.rotation || 0) + deg;
  for (const a of l.animations) if (a.prop === 'rotation') { a.from += deg; a.to += deg; }
}

export function resizeBy(l, fx, fy = fx) {
  if (l.type === 'group') {
    l.scale = (l.scale ?? 1) * fx;
    for (const a of l.animations) if (a.prop === 'scale') { a.from *= fx; a.to *= fx; }
    return;
  }
  if (l.type === 'text') {
    l.lineSizes = l.lineSizes.map((s) => s * fx);
    return;
  }
  const uniform = l.type === 'image' || l.keepSquare || ['circle', 'triangle', 'polygon', 'line', ...PATH_SHAPES].includes(l.shape);
  l.w *= fx;
  if (!uniform && l.h != null) l.h *= fy;
  for (const a of l.animations) {
    if (a.prop === 'w') { a.from *= fx; a.to *= fx; }
    if (a.prop === 'h') { a.from *= uniform ? fx : fy; a.to *= uniform ? fx : fy; }
  }
}

export const canStretch = (l) => l.type === 'shape' && !l.keepSquare && ['rect', 'ellipse'].includes(l.shape);

export function duplicateLayer(l, project) {
  const c = structuredClone(l);
  c.id = newId();
  c.name = `${l.name}のコピー`;
  markManual(c, project.output);
  c.generated = false;
  c.animations.forEach((a) => { a.id = newId('a'); });
  if (c.type === 'group') {
    c.children.forEach((ch) => { ch.id = newId(); ch.animations.forEach((a) => { a.id = newId('a'); }); });
    const { width: W, height: H } = project.output;
    c.pivotX += 20 / W; c.pivotY += 20 / H;
    c.children.forEach((ch) => moveBy(ch, 20 / W, 20 / H));
    moveBy(c, 20 / W, 20 / H);
    return c;
  }
  const { width: W, height: H } = project.output;
  moveBy(c, 20 / W, 20 / H);
  return c;
}

export function layerBox(ctx, s, W, H) {
  const [lw, lh] = localSize(ctx, s, W, H);
  const sc = s.scale ?? 1;
  const minH = s.type === 'shape' && s.shape === 'line' ? Math.max(s.strokeWidth * Math.min(W, H), 6) : 0;
  if (s.type === 'shape' && s.shape === 'background') return { cx: W / 2, cy: H / 2, w: W, h: H, angle: 0 };
  return { cx: s.x * W, cy: s.y * H, w: Math.abs(lw * sc), h: Math.max(Math.abs(lh * sc), minH), angle: ((s.rotation || 0) * Math.PI) / 180 };
}

export function boxCorners(b) {
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const lx = (sx * b.w) / 2;
    const ly = (sy * b.h) / 2;
    return [b.cx + lx * c - ly * s, b.cy + lx * s + ly * c];
  });
}

export function hitTest(ctx, s, W, H, px, py) {
  if (s.opacity <= 0 || s.scale === 0) return false;
  if (s.type !== 'shape' || s.shape === 'line') {
    const b = layerBox(ctx, s, W, H);
    const c = Math.cos(-b.angle);
    const sn = Math.sin(-b.angle);
    const dx = px - b.cx;
    const dy = py - b.cy;
    const lx = dx * c - dy * sn;
    const ly = dx * sn + dy * c;
    return Math.abs(lx) <= b.w / 2 + 4 && Math.abs(ly) <= b.h / 2 + 4;
  }
  if (s.shape === 'background') return true;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  applyTransform(ctx, s, W, H);
  const [w, h] = localSize(ctx, s, W, H);
  const path = shapePath(s, w, h, Math.min(W, H));
  let hit = fillOn(s) && !isStrokeOnlyShape(s.shape) && ctx.isPointInPath(path, px, py);
  if (!hit) {
    ctx.lineWidth = Math.max((strokeOn(s) ? s.strokeWidth * Math.min(W, H) : 0), 10);
    hit = ctx.isPointInStroke(path, px, py);
  }
  ctx.restore();
  return hit;
}

export const MASK_KINDS = [
  { id: 'circle', label: '円' }, { id: 'ellipse', label: '楕円' }, { id: 'rect', label: '四角形' },
  { id: 'triangle', label: '三角形' }, { id: 'polygon', label: '多角形' },
  ...PATH_SHAPES.map((id) => ({ id, label: pathShapeLabel(id) })),
  { id: 'text', label: 'テキスト' }, { id: 'image', label: '画像' },
];

export function createMask(kind, project, imageLayer = null) {
  let l;
  if (kind === 'image') l = imageLayer;
  else if (kind === 'text') { l = createText(project); l.text = 'MASK'; l.lineSizes = [0.3]; }
  else l = createShape(kind, project);
  Object.assign(l, {
    isMask: true, invertMask: false, name: `マスク：${MASK_KINDS.find((k) => k.id === kind)?.label ?? kind}`,
    fill: '#FFFFFF', fillOn: true, stroke: '#FFFFFF', strokeOn: kind === 'text' ? false : l.strokeOn,
  });
  if (kind === 'snowflake') { l.fillOn = false; l.strokeOn = true; l.strokeWidth = 0.03; }
  if (kind === 'circle') l.w = 0.6;
  if (kind === 'rect') { l.w = 0.5; l.h = 0.5 * project.output.width / project.output.height; }
  return l;
}

export function groupLayers(project, ids, measureCtx) {
  const { width: W, height: H } = project.output;
  const idxs = project.layers.map((l, i) => (ids.includes(l.id) ? i : -1)).filter((i) => i >= 0);
  if (idxs.length < 1) return null;
  const children = idxs.map((i) => project.layers[i]);
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const c of children) {
    markManual(c, project.output);
    for (const [x, y] of boxCorners(layerBox(measureCtx, c, W, H))) {
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  const px = (minX + maxX) / 2 / W;
  const py = (minY + maxY) / 2 / H;
  const g = {
    id: newId('g'), type: 'group', name: 'グループ', visible: true, locked: false, generated: false,
    x: px, y: py, pivotX: px, pivotY: py, rotation: 0, scale: 1, opacity: 1, animations: [], children, collapsed: false,
  };
  const top = Math.max(...idxs);
  const insertAt = top - (idxs.length - 1);
  for (let k = idxs.length - 1; k >= 0; k--) project.layers.splice(idxs[k], 1);
  project.layers.splice(insertAt, 0, g);
  return g;
}

export function ungroup(project, groupId) {
  const f = findById(project, groupId);
  if (!f || f.layer.type !== 'group') return [];
  const g = f.layer;
  const { width: W, height: H } = project.output;
  const M = groupMatrix(g, W, H);
  const tp = (x, y) => { const p = M.transformPoint({ x: x * W, y: y * H }); return [p.x / W, p.y / H]; };
  const identity = g.x === g.pivotX && g.y === g.pivotY && !(g.rotation) && (g.scale ?? 1) === 1;
  for (const c of g.children) {
    if (identity) continue;
    [c.x, c.y] = tp(c.x, c.y);
    for (const a of c.animations) {
      if (a.prop === 'position') { a.from = tp(...a.from); a.to = tp(...a.to); }
      if (a.prop === 'x') { a.from = tp(a.from, c.y)[0]; a.to = tp(a.to, c.y)[0]; }
      if (a.prop === 'y') { a.from = tp(c.x, a.from)[1]; a.to = tp(c.x, a.to)[1]; }
    }
    if (g.rotation) rotateBy(c, g.rotation);
    if ((g.scale ?? 1) !== 1) resizeBy(c, g.scale);
    c.opacity = (c.opacity ?? 1) * (g.opacity ?? 1);
  }
  f.list.splice(f.index, 1, ...g.children);
  return g.children.map((c) => c.id);
}

export function itemGeometry(project, ctx, id, t) {
  const { width: W, height: H } = project.output;
  const f = findById(project, id);
  if (!f) return null;
  const l = f.layer;
  if (l.type === 'group') {
    const ge = evaluateAtTime(project, l, t);
    const M = groupMatrix(ge, W, H);
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (const c of l.children) {
      if (!c.visible) continue;
      for (const [x, y] of boxCorners(layerBox(ctx, evaluateAtTime(project, c, t), W, H))) {
        minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
    }
    if (minX === Infinity) return null;
    const c = M.transformPoint({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
    const sc = ge.scale ?? 1;
    return { box: { cx: c.x, cy: c.y, w: (maxX - minX) * sc, h: (maxY - minY) * sc, angle: ((ge.rotation || 0) * Math.PI) / 180 }, matrix: M, pivot: M.transformPoint({ x: ge.pivotX * W, y: ge.pivotY * H }) };
  }
  const s = evaluateAtTime(project, l, t);
  const b = layerBox(ctx, s, W, H);
  if (!f.parent) return { box: b, matrix: null };
  const ge = evaluateAtTime(project, f.parent, t);
  const M = groupMatrix(ge, W, H);
  const c = M.transformPoint({ x: b.cx, y: b.cy });
  const sc = ge.scale ?? 1;
  return { box: { cx: c.x, cy: c.y, w: b.w * sc, h: b.h * sc, angle: b.angle + ((ge.rotation || 0) * Math.PI) / 180 }, matrix: M };
}

export function hitTestItem(project, ctx, l, parent, t, px, py) {
  const { width: W, height: H } = project.output;
  if (l.type === 'group') return l.children.some((c) => c.visible && !c.isMask && hitTestItem(project, ctx, c, l, t, px, py));
  let x = px; let y = py;
  if (parent) {
    const inv = groupMatrix(evaluateAtTime(project, parent, t), W, H).inverse();
    const p = inv.transformPoint({ x: px, y: py });
    x = p.x; y = p.y;
  }
  return hitTest(ctx, evaluateAtTime(project, l, t), W, H, x, y);
}

export function changeShapeKind(l, kind, output) {
  if (l.type !== 'shape' || l.shape === kind || kind === 'background' || l.shape === 'background') return;
  const { width: W, height: H } = output;
  const U = Math.min(W, H);
  const SQUARE = ['circle', 'triangle', 'polygon', ...PATH_SHAPES];
  let pw; let ph;
  if (l.shape === 'line') { pw = l.w * U; ph = l.w * U; }
  else if (l.keepSquare || SQUARE.includes(l.shape)) { pw = l.w * U; ph = l.w * U; }
  else { pw = l.w * W; ph = l.h * H; }
  const oldLabel = shapeLabel(l.shape);
  if (SQUARE.includes(kind) || kind === 'line') {
    l.w = Math.max(pw, ph) / U;
    l.h = l.w;
    l.keepSquare = false;
  } else {
    l.w = pw / W;
    l.h = ph / H;
    l.keepSquare = false;
  }
  if (isStrokeOnlyShape(kind)) {
    if (!l.stroke || !l.strokeOn) l.stroke = l.fill || l.stroke || '#FFFFFF';
    l.strokeOn = true;
    if (!(l.strokeWidth > 0)) l.strokeWidth = 0.01;
  } else if (isStrokeOnlyShape(l.shape)) {
    if (!l.fill) l.fill = l.stroke || '#FFFFFF';
    l.fillOn = true;
    l.strokeOn = false;
  }
  if (kind === 'polygon' && !(l.sides >= 3)) l.sides = 6;
  l.shape = kind;
  const m = l.name.match(/^(装飾|マスク)：/);
  if (m) l.name = `${m[1]}：${shapeLabel(kind)}`;
  else if (l.name === oldLabel) l.name = shapeLabel(kind);
}
