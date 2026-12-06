import { generate, decideDensity } from './gen/generator.js';
import { PALETTE_PRESETS, presetById, themeById } from './gen/palettes.js';
import { KEYS, validate, randomRatios } from './gen/ratio.js';
import { createRng, newSeed } from './gen/rng.js';

export { newId } from './ids.js';

export const SIZE_PRESETS = [
  { id: '1920x1080', w: 1920, h: 1080, label: '1920×1080' },
  { id: '1280x720', w: 1280, h: 720, label: '1280×720' },
  { id: '1080x1920', w: 1080, h: 1920, label: '1080×1920' },
  { id: 'custom', label: '任意' },
];
export const CUSTOM_SIZE_LIMIT = { min: 16, max: 3840 };
export const FPS_OPTIONS = [24, 30, 60];
export const DURATION = { min: 0.5, max: 5, step: 0.5, initial: 3 };
export const FORMATS = [
  { id: 'webm', label: 'WebM', note: '透過あり・OBS用（VP9）', ext: 'webm' },
  { id: 'mp4', label: 'MP4', note: '透過なし（H.264）', ext: 'mp4' },
  { id: 'gif', label: 'GIF', note: '透過あり（1bit・256色）', ext: 'gif' },
  { id: 'apng', label: 'APNG', note: '透過あり', ext: 'png' },
  { id: 'png', label: 'PNG連番', note: '透過あり・ZIPでまとめて保存', ext: 'zip' },
];
export const MP4_BACKGROUNDS = [
  { id: 'black', label: '黒', color: '#000000' },
  { id: 'green', label: 'グリーンバック', color: '#00FF00' },
  { id: 'blue', label: 'ブルーバック', color: '#0000FF' },
];
export const DEFAULT_SECTIONS = { in: { on: true, ratio: 3 }, main: { on: true, ratio: 4 }, out: { on: true, ratio: 3 } };

export const frameCount = (o) => Math.round(o.duration * o.fps);

function paletteFromPreset(preset, prev) {
  const p = { presetId: preset.id };
  for (const k of KEYS) {
    const old = prev?.[k];
    const locked = old?.colorLocked;
    p[k] = {
      color: locked ? old.color : preset[k][1],
      name: locked ? old.name : preset[k][0],
      ratio: old ? old.ratio : { main: 60, sub: 30, accent: 10 }[k],
      colorLocked: !!old?.colorLocked,
      ratioLocked: !!old?.ratioLocked,
    };
  }
  if (prev && KEYS.some((k) => prev[k].colorLocked)) p.presetId = null;
  return p;
}

export function createDefaultProject() {
  const rng = createRng(newSeed());
  const project = {
    version: 3,
    output: { sizePreset: '1920x1080', width: 1920, height: 1080, fps: 30, duration: DURATION.initial, format: 'webm', mp4Background: 'black' },
    palette: paletteFromPreset(rng.pick(PALETTE_PRESETS)),
    gen: {
      theme: 'random',
      density: null,
      decorShapes: [],
      sections: structuredClone(DEFAULT_SECTIONS),
      seeds: { design: newSeed(), motion: newSeed() },
      info: null,
    },
    layers: [],
    edit: { exportSections: { in: true, main: true, out: true } },
  };
  project.gen.density = decideDensity(project.gen.theme, project.palette, project.gen.seeds.design);
  rebuild(project);
  return project;
}

export const paletteErrors = (project) => validate(project.palette);

export function rebuild(project, { replaceAll = false } = {}) {
  if (validate(project.palette).length) return false;
  const { layers, info } = generate(project);
  const manual = replaceAll ? [] : project.layers.filter((l) => !l.generated);
  project.layers = [...layers, ...manual];
  project.gen.info = info;
  return true;
}

export const actions = {
  regenerateAll(p) {
    const themeId = p.gen.theme;
    const rng = createRng(newSeed());
    p.palette = paletteFromPreset(presetById(rng.pick(themeById(themeId).palettes)), p.palette);
    const r = randomRatios(p.palette, rng);
    KEYS.forEach((k) => { p.palette[k].ratio = r[k]; });
    p.gen.seeds = { design: newSeed(), motion: newSeed() };
    if (p.gen.density !== 'none') p.gen.density = decideDensity(themeId, p.palette, p.gen.seeds.design);
    rebuild(p, { replaceAll: true });
  },
  regenerateDesign(p) {
    p.gen.seeds.design = newSeed();
    rebuild(p);
  },
  regenerateMotion(p) {
    p.gen.seeds.motion = newSeed();
    rebuild(p);
  },
  regeneratePalette(p) {
    const rng = createRng(newSeed());
    const theme = themeById(p.gen.theme);
    p.palette = paletteFromPreset(presetById(rng.pick(theme.palettes)), p.palette);
    const r = randomRatios(p.palette, rng);
    KEYS.forEach((k) => { p.palette[k].ratio = r[k]; });
    rebuild(p);
  },
  setNoDecor(p) {
    p.gen.density = 'none';
    p.gen.decorShapes = [];
    rebuild(p);
  },
  setDecorShapes(p, shapes) {
    p.gen.decorShapes = shapes;
    if (p.gen.density === 'none') p.gen.density = decideDensity(p.gen.theme, p.palette, p.gen.seeds.design);
    rebuild(p);
  },
  selectTheme(p, themeId) {
    p.gen.theme = themeId;
  },
  applyPreset(p, presetId) {
    p.palette = paletteFromPreset(presetById(presetId), p.palette);
    rebuild(p);
  },
};

const HISTORY_LIMIT = 5;
const COALESCE_MS = 800;

export const store = {
  project: null,
  listeners: new Set(),
  undoStack: [],
  redoStack: [],
  lastKey: null,
  lastTime: 0,
  emit() { this.listeners.forEach((fn) => fn(this.project)); },
  snapshot() {
    this.undoStack.push(structuredClone(this.project));
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  },
  commit(mutator, key = null) {
    const now = performance.now();
    if (!(key && key === this.lastKey && now - this.lastTime < COALESCE_MS)) this.snapshot();
    this.lastKey = key;
    this.lastTime = now;
    mutator(this.project);
    this.emit();
  },
  begin() { this.snapshot(); this.lastKey = null; },
  live(mutator) { mutator(this.project); this.emit(); },
  end() { this.emit(); },
  update(mutator) { mutator(this.project); this.emit(); },
  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.project);
    this.project = this.undoStack.pop();
    this.lastKey = null;
    this.emit();
    return true;
  },
  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.project);
    this.project = this.redoStack.pop();
    this.lastKey = null;
    this.emit();
    return true;
  },
  replace(project, { record = false } = {}) {
    if (record) this.snapshot();
    this.project = project;
    this.emit();
  },
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  },
};
store.project = createDefaultProject();
