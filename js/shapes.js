function cloudOutline() {
  const circles = [[-26, 4, 22], [2, -12, 30], [28, 6, 20], [-37, 15, 11], [37, 15, 11]];
  const inside = (x, y) => circles.some(([cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r)
    || (x >= -37 && x <= 37 && y >= 4 && y <= 26);
  const cx = 0;
  const cy = 6;
  const n = 180;
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    let r = 0;
    for (let t = 0; t <= 80; t += 0.25) if (inside(cx + Math.cos(a) * t, cy + Math.sin(a) * t)) r = t;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    d += `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)} `;
  }
  return `${d}Z`;
}

function snowflake() {
  let d = '';
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    const rot = (x, y) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
    const seg = (x1, y1, x2, y2) => {
      const [ax, ay] = rot(x1, y1);
      const [bx, by] = rot(x2, y2);
      d += `M${ax.toFixed(2)},${ay.toFixed(2)} L${bx.toFixed(2)},${by.toFixed(2)} `;
    };
    seg(0, 0, 0, -48);
    seg(0, -28, -12, -40);
    seg(0, -28, 12, -40);
    seg(0, -12, -8, -20);
    seg(0, -12, 8, -20);
  }
  return d;
}

function noteHead() {
  const n = 48;
  let d = '';
  const t = (-20 * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = 17 * Math.cos(a);
    const y = 12 * Math.sin(a);
    d += `${i ? 'L' : 'M'}${(-12 + x * Math.cos(t) - y * Math.sin(t)).toFixed(2)},${(32 + x * Math.sin(t) + y * Math.cos(t)).toFixed(2)} `;
  }
  return `${d}Z`;
}

const DEFS = {
  cloud: { label: '雲', d: cloudOutline() },
  star5: { label: '星（★）', d: 'M0,-50 L11.17,-15.37 L47.55,-15.45 L18.07,5.87 L29.39,40.45 L0,19 L-29.39,40.45 L-18.07,5.87 L-47.55,-15.45 L-11.17,-15.37 Z' },
  star4: { label: '星（4つ角）', d: 'M0,-50 Q8,-8 50,0 Q8,8 0,50 Q-8,8 -50,0 Q-8,-8 0,-50 Z' },
  drop: { label: 'しずく', d: 'M0,-50 C15,-25 36,-2 36,18 A36,36 0 0 1 -36,18 C-36,-2 -15,-25 0,-50 Z' },
  wave: { label: 'ウェーブ', d: 'M-15,-50 C-35,-25 5,-25 -15,0 C-35,25 5,25 -15,50 L15,50 C35,25 -5,25 15,0 C35,-25 -5,-25 15,-50 Z' },
  snowflake: { label: '氷の結晶', d: snowflake(), strokeOnly: true },
  note: { label: '音符', d: `${noteHead()} M1,-46 L8,-46 L8,32 L1,32 Z M8,-46 C22,-36 34,-26 25,-2 C23,-18 15,-24 8,-24 Z` },
};

export const PATH_SHAPES = Object.keys(DEFS);
export const pathData = (id) => DEFS[id]?.d;
export const pathShapeLabel = (id) => DEFS[id]?.label;
export const isStrokeOnlyShape = (id) => id === 'line' || !!DEFS[id]?.strokeOnly;

const cache = new Map();
export function pathShape(id, r) {
  let base = cache.get(id);
  if (!base) { base = new Path2D(DEFS[id].d); cache.set(id, base); }
  const p = new Path2D();
  p.addPath(base, new DOMMatrix().scale(r / 50, r / 50));
  return p;
}
