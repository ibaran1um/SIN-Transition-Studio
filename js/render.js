import { evaluateLayer } from './anim.js';
import { getImage } from './assets.js';
import { allLayers, isMask } from './tree.js';
import { PATH_SHAPES, pathShape, isStrokeOnlyShape } from './shapes.js';

export function progressAt(output, timeSec) {
  const half = output.duration / 2;
  const last = output.duration - 1 / output.fps;
  if (last <= 0) return 0;
  let u;
  if (timeSec <= half || last <= half) u = (0.5 * timeSec) / half;
  else u = 0.5 + (0.5 * (timeSec - half)) / (last - half);
  return Math.min(Math.max(u, 0), 1);
}

export function timeAt(output, u) {
  const half = output.duration / 2;
  const last = output.duration - 1 / output.fps;
  if (last <= half) return u * 2 * half;
  return u <= 0.5 ? (u / 0.5) * half : half + ((u - 0.5) / 0.5) * (last - half);
}

export function renderFrame(ctx, project, timeSec, W, H) {
  renderLayers(ctx, project, progressAt(project.output, timeSec), timeSec, W, H);
}

export function renderAt(ctx, project, u, W, H) {
  renderLayers(ctx, project, u, timeAt(project.output, u), W, H);
}

function renderLayers(ctx, project, u, t, W, H) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const env = { u, t, W, H, masks: new Map(allLayers(project).filter(isMask).map((m) => [m.id, m])) };
  renderList(ctx, project.layers, null, env);
}

function renderList(ctx, list, matrix, env) {
  const items = list.filter((l) => !isMask(l));
  for (let i = 0; i < items.length; i++) {
    const base = items[i];
    if (base.clip && i > 0) continue;
    const clipped = [];
    for (let j = i + 1; j < items.length && items[j].clip; j++) clipped.push(items[j]);
    if (!base.visible) continue;
    drawEntry(ctx, base, matrix, env);
    const shown = clipped.filter((c) => c.visible);
    if (!shown.length) continue;
    const { W, H } = env;
    const B = acquire(W, H);
    drawEntry(B.getContext('2d'), base, matrix, env);
    const C = acquire(W, H);
    const cx = C.getContext('2d');
    for (const c of shown) drawEntry(cx, c, matrix, env);
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.globalCompositeOperation = 'destination-in';
    cx.drawImage(B, 0, 0);
    cx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(C, 0, 0);
    ctx.restore();
    release(B);
    release(C);
  }
}

function drawEntry(ctx, item, matrix, env) {
  if (item.type !== 'group') { drawItem(ctx, item, matrix, env); return; }
  const masks = (item.maskIds || []).map((id) => env.masks.get(id)).filter((m) => m && m.visible);
  if (!masks.length) { drawGroup(ctx, item, env); return; }
  const G = acquire(env.W, env.H);
  drawGroup(G.getContext('2d'), item, env);
  for (const m of masks) applyMask(G, evaluateLayer(m, env.u, env.t), env.W, env.H);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(G, 0, 0);
  ctx.restore();
  release(G);
}

const freeCanvases = [];
function acquire(W, H) {
  const c = freeCanvases.pop() || document.createElement('canvas');
  if (c.width !== W) c.width = W;
  if (c.height !== H) c.height = H;
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = 'source-over';
  x.filter = 'none';
  x.clearRect(0, 0, W, H);
  return c;
}
const release = (c) => { freeCanvases.push(c); };

export function groupMatrix(g, W, H) {
  return new DOMMatrix()
    .translate(g.x * W, g.y * H)
    .rotate(g.rotation || 0)
    .scale(g.scale ?? 1)
    .translate(-g.pivotX * W, -g.pivotY * H);
}

function drawGroup(ctx, g, env) {
  const ge = evaluateLayer(g, env.u, env.t);
  if (ge.opacity <= 0 || ge.scale === 0) return;
  const M = groupMatrix(ge, env.W, env.H);
  const useOff = ge.opacity < 1;
  const G = useOff ? acquire(env.W, env.H) : null;
  const target = useOff ? G.getContext('2d') : ctx;
  renderList(target, g.children, M, env);
  if (G) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.min(Math.max(ge.opacity, 0), 1);
    ctx.drawImage(G, 0, 0);
    ctx.restore();
    release(G);
  }
}

function drawItem(ctx, layer, matrix, env) {
  const { W, H } = env;
  const s = evaluateLayer(layer, env.u, env.t);
  const masks = (layer.maskIds || []).map((id) => env.masks.get(id)).filter((m) => m && m.visible);
  const shadow = layer.shadow?.on ? layer.shadow : null;
  if (!masks.length && !shadow) {
    ctx.save();
    if (matrix) ctx.setTransform(matrix);
    drawLayer(ctx, s, W, H);
    ctx.restore();
    return;
  }
  const A = acquire(W, H);
  const ax = A.getContext('2d');
  if (matrix) ax.setTransform(matrix);
  drawLayer(ax, s, W, H);
  ax.setTransform(1, 0, 0, 1, 0, 0);
  for (const m of masks) applyMask(A, evaluateLayer(m, env.u, env.t), W, H);
  if (shadow) drawShadow(ctx, A, shadow, W, H);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(A, 0, 0);
  ctx.restore();
  release(A);
}

function applyMask(A, m, W, H) {
  const M = acquire(W, H);
  drawLayer(M.getContext('2d'), { ...m, fill: m.fill ? '#ffffff' : null, stroke: m.stroke ? '#ffffff' : null }, W, H);
  let maskCanvas = M;
  let I = null;
  if (m.invertMask) {
    I = acquire(W, H);
    const ix = I.getContext('2d');
    ix.fillStyle = '#ffffff';
    ix.fillRect(0, 0, W, H);
    ix.globalCompositeOperation = 'destination-out';
    ix.drawImage(M, 0, 0);
    maskCanvas = I;
  }
  const ax = A.getContext('2d');
  ax.globalCompositeOperation = 'destination-in';
  ax.drawImage(maskCanvas, 0, 0);
  ax.globalCompositeOperation = 'source-over';
  release(M);
  if (I) release(I);
}

function drawShadow(ctx, A, sh, W, H) {
  const unit = Math.min(W, H);
  const S = acquire(W, H);
  const sx = S.getContext('2d');
  const spread = (sh.spread || 0) * unit;
  sx.drawImage(A, 0, 0);
  if (spread > 0.3) {
    const steps = 16;
    for (let r = spread; r > 0; r -= Math.max(spread / 3, 1)) {
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        sx.drawImage(A, Math.cos(a) * r, Math.sin(a) * r);
      }
    }
  }
  sx.globalCompositeOperation = 'source-in';
  sx.fillStyle = sh.color || '#000000';
  sx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = Math.min(Math.max(sh.opacity ?? 0.5, 0), 1);
  const blur = (sh.blur || 0) * unit;
  if (blur > 0) ctx.filter = `blur(${blur / 2}px)`;
  ctx.drawImage(S, (sh.x || 0) * unit, (sh.y || 0) * unit);
  ctx.restore();
  release(S);
}

export const evaluateAtTime = (project, layer, t) => evaluateLayer(layer, progressAt(project.output, t), t);

const SQUARE_SHAPES = new Set(['circle', 'triangle', 'polygon', ...PATH_SHAPES]);
export const fillOn = (s) => (s.fillOn ?? !!s.fill) && !!s.fill;
export const strokeOn = (s) => (s.strokeOn ?? !!s.stroke) && !!s.stroke && s.strokeWidth > 0;

export function fontString(px, s) {
  const fam = (s.fontFamily || 'sans-serif').trim();
  const quoted = /^[\w-]+$/.test(fam) ? fam : `"${fam.replace(/"/g, '')}"`;
  return `${s.fontWeight === 'bold' ? 'bold ' : ''}${px}px ${quoted}, sans-serif`;
}

export function layoutText(ctx, s, unit) {
  const lines = String(s.text ?? '').split('\n');
  const sizes = s.lineSizes || [];
  const lh = s.lineHeight || 1.25;
  const rows = lines.map((text, i) => {
    const px = Math.max(1, (sizes[i] ?? sizes[sizes.length - 1] ?? 0.08) * unit);
    ctx.font = fontString(px, s);
    return { text, px, width: ctx.measureText(text).width, height: px * lh };
  });
  const width = Math.max(1, ...rows.map((r) => r.width));
  const height = rows.reduce((sum, r) => sum + r.height, 0);
  let y = -height / 2;
  for (const r of rows) { r.y = y + r.height / 2; y += r.height; }
  return { rows, width, height };
}

export function localSize(ctx, s, W, H) {
  const unit = Math.min(W, H);
  if (s.type === 'text') {
    const { width, height } = layoutText(ctx, s, unit);
    return [width, height];
  }
  if (s.type === 'image') {
    const w = s.w * unit;
    return [w, s.natW ? (w * s.natH) / s.natW : w];
  }
  if (s.shape === 'background') return [W, H];
  if (s.shape === 'line') return [s.w * unit, 0];
  const square = s.keepSquare || SQUARE_SHAPES.has(s.shape);
  return [square ? s.w * unit : s.w * W, square ? s.w * unit : s.h * H];
}

function regularPolygon(p, sides, r) {
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
    const px = r * Math.cos(a);
    const py = r * Math.sin(a);
    if (i === 0) p.moveTo(px, py); else p.lineTo(px, py);
  }
  p.closePath();
}

export function shapePath(s, w, h, unit) {
  if (PATH_SHAPES.includes(s.shape)) return pathShape(s.shape, w / 2);
  const p = new Path2D();
  switch (s.shape) {
    case 'circle':
    case 'ellipse':
      p.ellipse(0, 0, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
      break;
    case 'triangle':
      regularPolygon(p, 3, w / 2);
      break;
    case 'polygon':
      regularPolygon(p, Math.max(3, Math.round(s.sides || 6)), w / 2);
      break;
    case 'line':
      p.moveTo(-w / 2, 0);
      p.lineTo(w / 2, 0);
      break;
    default: {
      const r = Math.max(0, Math.min((s.radius || 0) * unit, Math.abs(w) / 2, Math.abs(h) / 2));
      p.roundRect(-w / 2, -h / 2, w, h, r);
    }
  }
  return p;
}

export function applyTransform(ctx, s, W, H) {
  ctx.translate(s.x * W, s.y * H);
  ctx.rotate(((s.rotation || 0) * Math.PI) / 180);
  const sc = s.scale ?? 1;
  ctx.scale(sc, sc);
}

export function drawLayer(ctx, s, W, H) {
  if (s.opacity <= 0 || s.scale === 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(Math.max(s.opacity, 0), 1);
  const unit = Math.min(W, H);

  if (s.type === 'shape' && s.shape === 'background') {
    if (fillOn(s)) { ctx.fillStyle = s.fill; ctx.fillRect(0, 0, W, H); }
    ctx.restore();
    return;
  }

  applyTransform(ctx, s, W, H);

  if (s.type === 'image') {
    const img = getImage(s.src);
    const [w, h] = localSize(ctx, s, W, H);
    if (img && w > 0 && h > 0) {
      ctx.scale(s.flipX ? -1 : 1, s.flipY ? -1 : 1);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    }
    ctx.restore();
    return;
  }

  if (s.type === 'text') {
    const { rows, width } = layoutText(ctx, s, unit);
    ctx.textBaseline = 'middle';
    const align = s.align || 'center';
    ctx.textAlign = align;
    const x = align === 'left' ? -width / 2 : align === 'right' ? width / 2 : 0;
    for (const r of rows) {
      ctx.font = fontString(r.px, s);
      if (strokeOn(s)) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.strokeWidth * unit * 2;
        ctx.lineJoin = 'round';
        ctx.strokeText(r.text, x, r.y);
      }
      if (fillOn(s)) { ctx.fillStyle = s.fill; ctx.fillText(r.text, x, r.y); }
    }
    ctx.restore();
    return;
  }

  const [w, h] = localSize(ctx, s, W, H);
  if (s.shape !== 'line' && (w <= 0 || h <= 0)) { ctx.restore(); return; }
  const path = shapePath(s, w, h, unit);
  if (fillOn(s) && !isStrokeOnlyShape(s.shape)) {
    ctx.fillStyle = s.fill;
    ctx.fill(path);
  }
  if (strokeOn(s)) {
    ctx.strokeStyle = s.stroke;
    ctx.lineWidth = s.strokeWidth * unit;
    ctx.lineCap = s.lineCap || 'round';
    ctx.lineJoin = s.lineJoin || 'round';
    ctx.stroke(path);
  }
  ctx.restore();
}

export const transitionPointMs = (output, frames = Math.round(output.duration * output.fps)) => Math.round((frames / output.fps) * 1000 / 2);
