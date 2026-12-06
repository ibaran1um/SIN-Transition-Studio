import { evaluateAtTime, drawLayer } from '../render.js';
import {
  boxCorners, moveBy, resizeBy, rotateBy, markManual, canStretch, itemGeometry, hitTestItem,
} from '../layers.js';
import { findById, isGroup, isMask } from '../tree.js';
import { selection } from './selection.js';

const HANDLE = 5;
const ROT_OFFSET = 26;

export function initCanvasTools({ store, overlay, getTime, isActive }) {
  const octx = overlay.getContext('2d');
  const measure = document.createElement('canvas').getContext('2d');
  let drag = null;

  const P = () => store.project;
  const cssVar = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;

  function metrics() {
    const { width: W, height: H } = P().output;
    const rect = overlay.getBoundingClientRect();
    return { W, H, rect, k: W / rect.width, dpr: overlay.width / rect.width };
  }
  const toOut = (e, m) => [(e.clientX - m.rect.left) * m.k, (e.clientY - m.rect.top) * m.k];
  const geom = (id) => itemGeometry(P(), measure, id, getTime());
  const effectiveVisible = (id) => {
    const f = findById(P(), id);
    return f && f.layer.visible && (!f.parent || f.parent.visible);
  };

  function handles(l, m) {
    const g = geom(l.id);
    if (!g) return { hs: [] };
    const b = g.box;
    const c = Math.cos(b.angle);
    const sn = Math.sin(b.angle);
    const at = (lx, ly) => [b.cx + lx * c - ly * sn, b.cy + lx * sn + ly * c];
    const hs = [];
    if (l.type === 'shape' && l.shape === 'background') return { b, hs };
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) hs.push({ kind: 'corner', pos: at((sx * b.w) / 2, (sy * b.h) / 2) });
    if (canStretch(l)) {
      hs.push({ kind: 'edge-x', pos: at(b.w / 2, 0) }, { kind: 'edge-x', pos: at(-b.w / 2, 0) });
      hs.push({ kind: 'edge-y', pos: at(0, b.h / 2) }, { kind: 'edge-y', pos: at(0, -b.h / 2) });
    }
    hs.push({ kind: 'rotate', pos: at(0, -b.h / 2 - ROT_OFFSET * m.k), anchor: at(0, -b.h / 2) });
    return { b, hs, center: isGroup(l) && g.pivot ? [g.pivot.x, g.pivot.y] : [b.cx, b.cy] };
  }

  function draw() {
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (!isActive()) return;
    const m = metrics();
    if (!m.rect.width) return;
    const s = overlay.width / m.W;
    const color = cssVar('--accent', '#c47e86');
    const sel = selection.selected(P());
    octx.lineWidth = 1.5 * m.dpr;
    for (const l of sel) {
      if (!effectiveVisible(l.id) && !isMask(l)) continue;
      if (isMask(l)) {
        const f = findById(P(), l.id);
        const ev = evaluateAtTime(P(), l, getTime());
        octx.save();
        if (f.parent) {
          const g = geom(f.parent.id);
          if (g?.matrix) octx.setTransform(new DOMMatrix().scale(s, s).multiply(g.matrix));
        }
        drawLayer(octx, { ...ev, opacity: 0.35, fill: ev.fill ? '#3aa0ff' : null, stroke: ev.stroke ? '#3aa0ff' : null, shadow: null }, overlay.width, overlay.height);
        octx.restore();
      }
      const g = geom(l.id);
      if (!g) continue;
      const pts = boxCorners(g.box).map(([x, y]) => [x * s, y * s]);
      octx.strokeStyle = isMask(l) ? '#3aa0ff' : color;
      octx.setLineDash(l.locked ? [3 * m.dpr, 3 * m.dpr] : isGroup(l) ? [2 * m.dpr, 3 * m.dpr] : [6 * m.dpr, 4 * m.dpr]);
      octx.beginPath();
      pts.forEach(([x, y], i) => (i ? octx.lineTo(x, y) : octx.moveTo(x, y)));
      octx.closePath();
      octx.stroke();
    }
    octx.setLineDash([]);
    if (sel.length === 1 && !sel[0].locked) {
      const { hs } = handles(sel[0], m);
      for (const h of hs) {
        const [x, y] = [h.pos[0] * s, h.pos[1] * s];
        if (h.kind === 'rotate') {
          octx.strokeStyle = color;
          octx.beginPath();
          octx.moveTo(h.anchor[0] * s, h.anchor[1] * s);
          octx.lineTo(x, y);
          octx.stroke();
        }
        octx.beginPath();
        if (h.kind === 'rotate') octx.arc(x, y, HANDLE * m.dpr, 0, Math.PI * 2);
        else octx.rect(x - HANDLE * m.dpr, y - HANDLE * m.dpr, HANDLE * 2 * m.dpr, HANDLE * 2 * m.dpr);
        octx.fillStyle = '#fff';
        octx.fill();
        octx.strokeStyle = color;
        octx.stroke();
      }
    }
  }

  function handleAt(pt, m) {
    const sel = selection.selected(P());
    if (sel.length !== 1 || sel[0].locked) return null;
    const { hs } = handles(sel[0], m);
    const r = (HANDLE + 3) * m.k;
    return hs.find((h) => Math.hypot(h.pos[0] - pt[0], h.pos[1] - pt[1]) <= r) || null;
  }

  const inBox = (b, pt) => {
    const c = Math.cos(-b.angle);
    const s = Math.sin(-b.angle);
    const dx = pt[0] - b.cx;
    const dy = pt[1] - b.cy;
    return Math.abs(dx * c - dy * s) <= b.w / 2 + 4 && Math.abs(dx * s + dy * c) <= b.h / 2 + 4;
  };

  function itemAt(pt) {
    const p = P();
    const t = getTime();
    for (let i = p.layers.length - 1; i >= 0; i--) {
      const l = p.layers[i];
      if (!l.visible || l.locked || isMask(l)) continue;
      if (!isGroup(l)) { if (hitTestItem(p, measure, l, null, t, ...pt)) return l; continue; }
      if (!hitTestItem(p, measure, l, null, t, ...pt)) continue;
      const drill = selection.has(l.id) || l.children.some((c) => selection.has(c.id));
      if (!drill) return l;
      for (let j = l.children.length - 1; j >= 0; j--) {
        const c = l.children[j];
        if (c.visible && !c.locked && !isMask(c) && hitTestItem(p, measure, c, l, t, ...pt)) return c;
      }
      return l;
    }
    return null;
  }

  overlay.addEventListener('pointerdown', (e) => {
    if (!isActive() || e.button !== 0) return;
    const m = metrics();
    const pt = toOut(e, m);
    const h = handleAt(pt, m);
    let mode = null;
    const sel = selection.selected(P());
    if (h) {
      mode = h.kind;
    } else if (!(e.ctrlKey || e.metaKey) && sel.length && sel.some((l) => !l.locked && geom(l.id) && inBox(geom(l.id).box, pt))) {
      const hit = itemAt(pt);
      const hitParent = hit && findById(P(), hit.id)?.parent;
      if (hit && hitParent && selection.has(hitParent.id)) selection.only(hit.id);
      mode = 'move';
    } else {
      const hit = itemAt(pt);
      if (!hit) { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) selection.clear(); return; }
      if (e.ctrlKey || e.metaKey) { selection.toggle(hit.id); if (!selection.has(hit.id)) return; } else if (!selection.has(hit.id)) selection.only(hit.id);
      mode = 'move';
    }
    const ids = selection.selected(P()).filter((l) => !l.locked).map((l) => l.id);
    if (!ids.length) return;
    const g = geom(ids[0]);
    if (!g) return;
    const hinfo = handles(findById(P(), ids[0]).layer, m);
    drag = {
      mode, ids, start: pt, began: false, m, box: g.box, center: hinfo.center || [g.box.cx, g.box.cy],
      originals: new Map(ids.map((id) => [id, structuredClone(findById(P(), id).layer)])),
      inverses: new Map(ids.map((id) => {
        const f = findById(P(), id);
        return [id, f.parent ? geom(f.parent.id)?.matrix?.inverse() : null];
      })),
    };
    overlay.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  overlay.addEventListener('pointermove', (e) => {
    if (!isActive()) return;
    const m = drag ? drag.m : metrics();
    const pt = toOut(e, m);
    if (!drag) {
      const h = handleAt(pt, m);
      overlay.style.cursor = h ? (h.kind === 'rotate' ? 'grab' : h.kind === 'edge-x' ? 'ew-resize' : h.kind === 'edge-y' ? 'ns-resize' : 'nwse-resize') : itemAt(pt) ? 'move' : 'default';
      return;
    }
    const dx = pt[0] - drag.start[0];
    const dy = pt[1] - drag.start[1];
    if (!drag.began) {
      if (Math.hypot(dx, dy) < 2 * m.k) return;
      store.begin();
      drag.began = true;
    }
    const { box } = drag;
    const [cx, cy] = drag.center;
    const rel = (p) => {
      const c = Math.cos(-box.angle);
      const s = Math.sin(-box.angle);
      const x = p[0] - box.cx;
      const y = p[1] - box.cy;
      return [x * c - y * s, x * s + y * c];
    };
    store.live((p) => {
      for (const id of drag.ids) {
        const f = findById(p, id);
        if (!f) continue;
        const l = structuredClone(drag.originals.get(id));
        markManual(l, p.output);
        if (drag.mode === 'move') {
          let mx = dx;
          let my = dy;
          if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) my = 0; else mx = 0; }
          const inv = drag.inverses.get(id);
          if (inv) {
            const a = inv.transformPoint({ x: drag.start[0], y: drag.start[1] });
            const b = inv.transformPoint({ x: drag.start[0] + mx, y: drag.start[1] + my });
            mx = b.x - a.x; my = b.y - a.y;
          }
          moveBy(l, mx / m.W, my / m.H);
        } else if (drag.mode === 'corner') {
          const d0 = Math.hypot(drag.start[0] - cx, drag.start[1] - cy);
          const d1 = Math.hypot(pt[0] - cx, pt[1] - cy);
          if (d0 > 0) resizeBy(l, Math.max(d1 / d0, 0.01));
        } else if (drag.mode === 'edge-x' || drag.mode === 'edge-y') {
          const a = rel(drag.start);
          const b2 = rel(pt);
          const i = drag.mode === 'edge-x' ? 0 : 1;
          if (Math.abs(a[i]) > 0) {
            const k = Math.max(b2[i] / a[i], 0.01);
            if (i === 0) resizeBy(l, k, 1); else resizeBy(l, 1, k);
          }
        } else if (drag.mode === 'rotate') {
          const a0 = Math.atan2(drag.start[1] - cy, drag.start[0] - cx);
          const a1 = Math.atan2(pt[1] - cy, pt[0] - cx);
          let deg = ((a1 - a0) * 180) / Math.PI;
          if (e.shiftKey) {
            const base = drag.originals.get(id).rotation || 0;
            deg = Math.round((base + deg) / 15) * 15 - base;
          }
          rotateBy(l, deg);
        }
        f.list[f.index] = l;
      }
    });
  });

  const finish = () => {
    if (drag?.began) store.end();
    drag = null;
  };
  overlay.addEventListener('pointerup', finish);
  overlay.addEventListener('pointercancel', finish);

  return { draw };
}
