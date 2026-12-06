import {
  store, createDefaultProject, FPS_OPTIONS, FORMATS, MP4_BACKGROUNDS, frameCount,
} from './state.js';
import { renderFrame, transitionPointMs } from './render.js';
import { exportProject, downloadBlob, ExportCancelled } from './export/exporter.js';
import { initGeneratePane, renderQuality } from './ui/generate-pane.js';
import { checkQuality } from './gen/quality.js';
import { buildSegmented } from './ui/common.js';
import { initEditPane } from './ui/edit-pane.js';
import { initCanvasTools } from './ui/canvas-tools.js';
import { selection } from './ui/selection.js';
import { setImageLoadedHandler } from './assets.js';
import { exportFrames, sectionRanges } from './plan.js';
import { moveBy, markManual } from './layers.js';
import { allLayers } from './tree.js';
import { saveAuto, loadAuto, clearAuto, toJson, fromJson, migrate, downloadText } from './storage.js';
import { VERSION, BUILD } from './version.js';

const $ = (id) => document.getElementById(id);

const THEME_KEY = 'transition-studio:theme';
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('themeToggle').checked = theme === 'dark';
}
try { applyTheme(localStorage.getItem(THEME_KEY) || 'light'); } catch { applyTheme('light'); }
$('themeToggle').addEventListener('change', (e) => {
  const theme = e.target.checked ? 'dark' : 'light';
  applyTheme(theme);
  try { localStorage.setItem(THEME_KEY, theme); } catch {  }
});

let currentTab = 'generate';
function showTab(name) {
  if (currentTab === 'generate' && name === 'edit') autosave();
  currentTab = name;
  document.querySelectorAll('.tab[data-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === name));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('is-active', p.dataset.pane === name));
  $('overlay').classList.toggle('is-active', name === 'edit');
  draw();
}
document.querySelectorAll('.tab[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function confirmDialog(text) {
  const dlg = $('confirmDialog');
  $('confirmText').textContent = text;
  dlg.showModal();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
  });
}
window.__confirm = confirmDialog;

function toast(msg, isError = false) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 4000);
}

const fmtTime = (iso) => new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
async function autosave() {
  try {
    await saveAuto(store.project);
    $('autosaveInfo').textContent = `ブラウザ内に自動保存しました（${fmtTime(new Date().toISOString())}）。「生成」から「編集」へ切り替えるたびに保存し、次に開いたときに自動で復元します。`;
  } catch (e) {
    console.error(e);
    toast('ブラウザ内への自動保存に失敗しました（容量不足やプライベートモードの可能性があります）。', true);
  }
}

$('clearBtn').addEventListener('click', async () => {
  if (exporting) return;
  if (!(await confirmDialog('すべての内容と設定を初期状態に戻します。よろしいですか？'))) return;
  player.pause();
  player.seek(0);
  selection.clear();
  store.replace(createDefaultProject(), { record: true });
  clearAuto().catch(() => {});
  $('autosaveInfo').textContent = 'ブラウザ内の保存データを消しました。';
});

$('saveJsonBtn').addEventListener('click', () => {
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  downloadText(toJson(store.project), `SIN-Transition-Studio_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}.json`);
  toast('プロジェクトをJSONで保存しました。');
});
$('loadJsonBtn').addEventListener('click', () => $('jsonFile').click());
$('jsonFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const project = fromJson(await file.text());
    player.pause();
    selection.clear();
    store.replace(project, { record: true });
    player.seek(0);
    toast(`「${file.name}」を読み込みました。`);
  } catch (err) {
    toast(`読み込めませんでした：${err.message}`, true);
  }
});

$('undoBtn').addEventListener('click', () => store.undo());
$('redoBtn').addEventListener('click', () => store.redo());
const isTyping = (t) => t.closest('input, textarea, select, [contenteditable]');
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !isTyping(e.target)) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); store.undo(); return; }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); store.redo(); return; }
  }
  if (currentTab !== 'edit' || isTyping(e.target) || $('confirmDialog').open) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { if (selection.ids.size) { e.preventDefault(); $('delBtn').click(); } return; }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key] && selection.ids.size) {
    e.preventDefault();
    const [ax, ay] = arrows[e.key];
    const step = e.shiftKey ? 10 : 1;
    store.commit((p) => {
      for (const l of allLayers(p)) {
        if (!selection.has(l.id) || l.locked) continue;
        markManual(l, p.output);
        moveBy(l, (ax * step) / p.output.width, (ay * step) / p.output.height);
      }
    }, 'nudge');
  }
});

const canvas = $('preview');
const ctx = canvas.getContext('2d', { alpha: true });
const stage = $('stage');
const wrap = $('canvasWrap');
const overlay = $('overlay');
let tools = null;

function fitPreview() {
  const { width: OW, height: OH } = store.project.output;
  const pad = 24;
  const availW = Math.max(stage.clientWidth - pad * 2, 50);
  const availH = Math.max(stage.clientHeight - pad * 2, 50);
  const scale = Math.min(availW / OW, availH / OH);
  const cssW = Math.floor(OW * scale);
  const cssH = Math.floor(OH * scale);
  wrap.style.width = `${cssW}px`;
  wrap.style.height = `${cssH}px`;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  overlay.width = canvas.width;
  overlay.height = canvas.height;
  draw();
}
new ResizeObserver(fitPreview).observe(stage);

function draw() {
  renderFrame(ctx, store.project, player.time, canvas.width, canvas.height);
  tools?.draw();
}
setImageLoadedHandler(() => draw());

const player = {
  time: 0,
  playing: false,
  loop: true,
  lastTs: 0,
  get duration() { return store.project.output.duration; },
  play() {
    if (this.playing) return;
    if (this.time >= this.duration) this.time = 0;
    this.playing = true;
    this.lastTs = performance.now();
    requestAnimationFrame(this.step);
    updateTransport();
  },
  pause() {
    this.playing = false;
    updateTransport();
  },
  stop() {
    this.playing = false;
    this.time = 0;
    draw();
    updateTransport();
  },
  seek(t) {
    const fps = store.project.output.fps;
    const last = (frameCount(store.project.output) - 1) / fps;
    this.time = Math.min(Math.max(Math.round(t * fps) / fps, 0), last);
    draw();
    updateTransport();
  },
  step: (ts) => {
    if (!player.playing) return;
    const dt = (ts - player.lastTs) / 1000;
    player.lastTs = ts;
    player.time += dt;
    if (player.time >= player.duration) {
      if (player.loop) player.time %= player.duration;
      else { player.time = player.duration; player.playing = false; }
    }
    draw();
    updateTransport();
    if (player.playing) requestAnimationFrame(player.step);
  },
};

function updateTransport() {
  const { fps } = store.project.output;
  const total = frameCount(store.project.output);
  const d = player.duration;
  const seek = $('seek');
  seek.max = String(d);
  if (document.activeElement !== seek || player.playing) seek.value = String(Math.min(player.time, d));
  $('timeLabel').textContent = `${Math.min(player.time, d).toFixed(2)} / ${d.toFixed(2)} 秒`;
  const frame = Math.min(Math.floor(player.time * fps + 1e-6), total - 1) + 1;
  $('frameLabel').textContent = `${frame} / ${total}`;
  paintSeekSections();
  $('playBtn').classList.toggle('is-current', player.playing);
  $('pauseBtn').classList.toggle('is-current', !player.playing && player.time > 0);
}

let seekKey = '';
function paintSeekSections() {
  const p = store.project;
  const keep = p.edit.exportSections;
  const key = JSON.stringify([keep, p.gen.sections, p.output.duration, p.output.fps]);
  if (key === seekKey) return;
  seekKey = key;
  const seek = $('seek');
  const excluded = Object.entries(sectionRanges(p)).filter(([k, r]) => r && keep[k] === false).map(([, r]) => r);
  if (!excluded.length) { seek.classList.remove('has-excluded'); seek.style.background = ''; return; }
  const d = p.output.duration;
  const stops = ['var(--surface-2) 0%'];
  for (const [a, b] of excluded) {
    const pa = (a / d) * 100;
    const pb = (b / d) * 100;
    stops.push(`var(--surface-2) ${pa}%`, `color-mix(in srgb, var(--danger) 45%, transparent) ${pa}%`, `color-mix(in srgb, var(--danger) 45%, transparent) ${pb}%`, `var(--surface-2) ${pb}%`);
  }
  stops.push('var(--surface-2) 100%');
  seek.classList.add('has-excluded');
  seek.style.background = `linear-gradient(to right, ${stops.join(', ')})`;
  seek.title = '赤い区間は書き出しから外しています';
}

$('playBtn').addEventListener('click', () => player.play());
$('pauseBtn').addEventListener('click', () => player.pause());
$('stopBtn').addEventListener('click', () => player.stop());
$('seek').addEventListener('input', (e) => { player.pause(); player.seek(Number(e.target.value)); });
$('loopBtn').addEventListener('click', (e) => {
  player.loop = !player.loop;
  e.currentTarget.classList.toggle('is-on', player.loop);
  e.currentTarget.setAttribute('aria-pressed', String(player.loop));
});
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.target.closest('input, textarea, select, button, dialog')) return;
  e.preventDefault();
  if (player.playing) player.pause(); else player.play();
});

document.querySelectorAll('#bgMode button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#bgMode button').forEach((x) => x.classList.toggle('is-active', x === b));
  const isColor = b.dataset.bg === 'color';
  wrap.classList.toggle('bg-checker', !isColor);
  wrap.style.backgroundColor = isColor ? $('bgColor').value : '';
  $('bgColor').disabled = !isColor;
}));
$('bgColor').addEventListener('input', (e) => { wrap.style.backgroundColor = e.target.value; });

const playFromStart = () => { player.pause(); player.seek(0); player.play(); };
const refreshGeneratePane = initGeneratePane(store, { onGenerated: playFromStart });

const editPane = initEditPane(store, { getTime: () => player.time, onGenerated: playFromStart });
tools = initCanvasTools({ store, overlay, getTime: () => player.time, isActive: () => currentTab === 'edit' });
selection.subscribe(() => draw());

stage.addEventListener('dragover', (e) => {
  if (![...e.dataTransfer.items].some((i) => i.kind === 'file')) return;
  e.preventDefault();
  stage.classList.add('is-dragover');
});
stage.addEventListener('dragleave', () => stage.classList.remove('is-dragover'));
stage.addEventListener('drop', (e) => {
  e.preventDefault();
  stage.classList.remove('is-dragover');
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  showTab('edit');
  editPane.addImageFiles(files);
});

const refreshFps = buildSegmented(
  $('fpsOptions'),
  FPS_OPTIONS.map((f) => ({ label: `${f} fps`, value: f })),
  () => store.project.output.fps,
  (fps) => store.commit((p) => { p.output.fps = Number(fps); }),
);
const refreshMp4Bg = buildSegmented(
  $('mp4BgButtons'),
  MP4_BACKGROUNDS.map((b) => ({ label: b.label, value: b.id })),
  () => store.project.output.mp4Background,
  (id) => store.commit((p) => { p.output.mp4Background = id; }),
);

FORMATS.forEach((f) => {
  const label = document.createElement('label');
  label.className = 'format-item';
  label.innerHTML = `<input type="radio" name="format" value="${f.id}"><span class="name">${f.label}</span><span class="note">${f.note}</span>`;
  label.querySelector('input').addEventListener('change', () => store.commit((p) => { p.output.format = f.id; }));
  $('formatList').appendChild(label);
});

function refreshExportPane() {
  const o = store.project.output;
  refreshFps();
  refreshMp4Bg();
  const n = exportFrames(store.project).length;
  const trimmed = n !== frameCount(o);
  $('exportSummary').textContent = `${o.width}×${o.height}・${(n / o.fps).toFixed(2)} 秒（${n} フレーム）${trimmed ? '　※一部の区間を書き出しから外しています' : ''}`;
  document.querySelectorAll('input[name=format]').forEach((r) => { r.checked = r.value === o.format; });
  $('mp4BgRow').hidden = o.format !== 'mp4';
  $('obsPoint').textContent = transitionPointMs(o, n);
}

let exporting = false;
let cancelToken = null;

async function runExport() {
  if (exporting) return;
  exporting = true;
  cancelToken = { cancelled: false };
  player.pause();
  const status = $('exportStatus');
  status.className = 'status';
  status.textContent = '書き出し中…';
  $('progressWrap').hidden = false;
  $('exportBtn').disabled = true;
  $('quickExportBtn').disabled = true;
  const onProgress = (done, total) => {
    $('progressFill').style.width = `${(done / total) * 100}%`;
    $('progressText').textContent = `${done} / ${total} フレーム`;
  };
  try {
    const { blob, filename, ms } = await exportProject(store.project, { onProgress, signal: cancelToken });
    downloadBlob(blob, filename);
    status.textContent = `完了：${filename}（${(blob.size / 1024 / 1024).toFixed(2)} MB・${(ms / 1000).toFixed(1)} 秒）`;
  } catch (e) {
    status.className = e instanceof ExportCancelled ? 'status' : 'status error';
    status.textContent = e instanceof ExportCancelled ? '書き出しをキャンセルしました。' : `書き出しに失敗しました：${e.message}`;
    if (!(e instanceof ExportCancelled)) console.error(e);
  } finally {
    exporting = false;
    $('progressWrap').hidden = true;
    $('exportBtn').disabled = false;
    $('quickExportBtn').disabled = false;
  }
}
$('exportBtn').addEventListener('click', runExport);
$('quickExportBtn').addEventListener('click', () => { showTab('export'); runExport(); });
$('cancelBtn').addEventListener('click', () => { if (cancelToken) cancelToken.cancelled = true; });

let lastSize = '';
let qualityTimer = 0;
store.subscribe((project) => {
  refreshGeneratePane(project);
  refreshExportPane();
  clearTimeout(qualityTimer);
  qualityTimer = setTimeout(() => renderQuality(checkQuality(store.project)), 60);
  editPane.refresh(project);
  const size = `${project.output.width}x${project.output.height}`;
  if (size !== lastSize) { lastSize = size; fitPreview(); }
  if (player.time > player.duration) player.time = player.duration;
  draw();
  updateTransport();
});

store.replace(store.project);

loadAuto().then((saved) => {
  if (!saved?.project) return;
  try {
    store.replace(migrate(saved.project));
    $('autosaveInfo').textContent = `前回の内容（${fmtTime(saved.savedAt)} 保存）を復元しました。初期状態に戻すときは「クリア」を押してください。`;
    toast(`前回の内容（${fmtTime(saved.savedAt)} 保存）を復元しました。`);
  } catch (e) { console.error(e); }
}).catch(() => {});

console.info(`SIN-Transition-Studio v${VERSION}（ビルド ${BUILD}）`);
window.__ts = { store, player, exportProject, selection, showTab, version: VERSION, build: BUILD };
