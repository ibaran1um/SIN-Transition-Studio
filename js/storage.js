import { DEFAULT_SECTIONS } from './state.js';
import { allLayers } from './tree.js';

const DB_NAME = 'transition-studio';
const STORE = 'projects';
const KEY = 'autosave';
export const PROJECT_FORMAT = 'sin-transition-studio-project';
const LEGACY_FORMATS = ['transition-studio-project'];
export const PROJECT_VERSION = 3;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export const saveAuto = (project) => tx('readwrite', (s) => s.put({ savedAt: new Date().toISOString(), project: structuredClone(project) }, KEY));
export const loadAuto = () => tx('readonly', (s) => s.get(KEY));
export const clearAuto = () => tx('readwrite', (s) => s.delete(KEY));

export function toJson(project) {
  return JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, savedAt: new Date().toISOString(), project }, null, 1);
}

export function fromJson(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('JSONとして読み込めませんでした。'); }
  if ((data?.format !== PROJECT_FORMAT && !LEGACY_FORMATS.includes(data?.format)) || !data.project) throw new Error('SIN-Transition-Studio のプロジェクトファイルではありません。');
  if (data.version > PROJECT_VERSION) throw new Error('より新しい版で保存されたファイルです。アプリを最新にしてください。');
  return migrate(data.project);
}

export function migrate(p) {
  if (!p || !Array.isArray(p.layers) || !p.output || !p.palette || !p.gen) throw new Error('プロジェクトの内容が壊れています。');
  p.edit = p.edit || {};
  p.edit.exportSections = { in: true, main: true, out: true, ...(p.edit.exportSections || {}) };
  p.gen.sections = p.gen.sections || structuredClone(DEFAULT_SECTIONS);
  p.output.mp4Background = p.output.mp4Background || 'black';
  p.gen.decorShapes = Array.isArray(p.gen.decorShapes) ? p.gen.decorShapes : [];
  for (const l of allLayers(p)) {
    l.animations = l.animations || [];
    if (l.type === 'group') l.children = l.children || [];
  }
  p.version = PROJECT_VERSION;
  return p;
}

export function downloadText(text, filename) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
