import {
  SIZE_PRESETS, CUSTOM_SIZE_LIMIT, DURATION, actions, rebuild, paletteErrors,
} from '../state.js';
import { THEMES, PALETTE_PRESETS, DENSITIES, DECOR_CHOICES } from '../gen/palettes.js';
import { pathData } from '../shapes.js';
import { KEYS, KEY_LABEL, redistribute } from '../gen/ratio.js';
import { sectionTiming } from '../gen/generator.js';
import { normalizeHex, hexToHsv, hsvToHex, hexToRgb, rgbToHex } from '../color.js';
import { buildSegmented } from './common.js';

const $ = (id) => document.getElementById(id);
const LOCK_SVG = '<svg viewBox="0 0 24 24"><path d="M7 10V7a5 5 0 0 1 10 0v3h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1zm2 0h6V7a3 3 0 0 0-6 0z"/></svg>';
const SECTION_LABEL = { in: 'イン', main: 'メイン', out: 'アウト' };
const TEMPLATE_LABEL = { bands: '帯', grid: 'タイル', iris: '同心円' };
const themeLabel = (id) => THEMES.find((t) => t.id === id)?.label ?? id;

const setValue = (el, v) => { if (document.activeElement !== el) el.value = v; };

export function initGeneratePane(store, { onGenerated } = {}) {
  const update = (fn, key) => store.commit(fn, key);
  const refreshers = [];

  refreshers.push(buildSegmented(
    $('sizePresets'),
    SIZE_PRESETS.map((p) => ({ label: p.label, value: p.id })),
    () => store.project.output.sizePreset,
    (id) => update((p) => {
      p.output.sizePreset = id;
      const preset = SIZE_PRESETS.find((s) => s.id === id);
      if (preset.w) { p.output.width = preset.w; p.output.height = preset.h; }
      rebuild(p);
    }),
  ));
  const normalizeSize = (v) => {
    let n = Math.round(Number(v) || 0);
    n = Math.min(Math.max(n, CUSTOM_SIZE_LIMIT.min), CUSTOM_SIZE_LIMIT.max);
    return n % 2 ? n + (n + 1 > CUSTOM_SIZE_LIMIT.max ? -1 : 1) : n;
  };
  for (const [id, key] of [['customW', 'width'], ['customH', 'height']]) {
    $(id).addEventListener('change', (e) => update((p) => { p.output[key] = normalizeSize(e.target.value); rebuild(p); }));
  }

  refreshers.push(buildSegmented(
    $('themeButtons'),
    THEMES.map((t) => ({ label: t.label, value: t.id })),
    () => store.project.gen.theme,
    (id) => update((p) => actions.selectTheme(p, id)),
  ));

  $('generateBtn').addEventListener('click', () => { update((p) => actions.regenerateAll(p)); onGenerated?.(); });
  $('regenPaletteBtn').addEventListener('click', () => update((p) => actions.regeneratePalette(p)));
  $('regenDesignBtn').addEventListener('click', () => update((p) => actions.regenerateDesign(p)));
  $('regenMotionBtn').addEventListener('click', () => update((p) => actions.regenerateMotion(p)));

  for (const preset of PALETTE_PRESETS) {
    const b = document.createElement('button');
    b.className = 'preset';
    b.dataset.id = preset.id;
    b.title = `${preset.name}：${KEYS.map((k) => preset[k][0]).join(' / ')}`;
    b.innerHTML = `<span class="dots">${KEYS.map((k) => `<i style="background:${preset[k][1]}"></i>`).join('')}</span>${preset.name}`;
    b.addEventListener('click', () => update((p) => actions.applyPreset(p, preset.id)));
    $('presetList').appendChild(b);
  }

  const MODES = {
    rgb: { labels: ['R', 'G', 'B'], max: [255, 255, 255] },
    hsv: { labels: ['H', 'S', 'V'], max: [360, 100, 100] },
    cmy: { labels: ['C', 'M', 'Y'], max: [100, 100, 100] },
  };
  const MODE_KEY = 'transition-studio:colorMode';
  let colorMode = 'hsv';
  try { colorMode = MODES[localStorage.getItem(MODE_KEY)] ? localStorage.getItem(MODE_KEY) : 'hsv'; } catch { colorMode = 'hsv'; }
  const toValues = (hex, mode) => {
    if (mode === 'hsv') return hexToHsv(hex);
    const [r, g, b] = hexToRgb(hex);
    if (mode === 'rgb') return [r, g, b];
    return [r, g, b].map((x) => Math.round((1 - x / 255) * 100));
  };
  const fromValues = (v, mode) => {
    if (mode === 'hsv') return hsvToHex(v[0], v[1], v[2]);
    if (mode === 'rgb') return rgbToHex(v[0], v[1], v[2]);
    return rgbToHex(...v.map((x) => 255 * (1 - x / 100)));
  };
  const modeSeg = document.createElement('div');
  modeSeg.className = 'segmented color-mode';
  for (const m of ['rgb', 'hsv', 'cmy']) {
    const b = document.createElement('button');
    b.textContent = m.toUpperCase();
    b.dataset.mode = m;
    b.addEventListener('click', () => {
      colorMode = m;
      try { localStorage.setItem(MODE_KEY, m); } catch {  }
      applyMode();
      refreshColors(store.project);
    });
    modeSeg.appendChild(b);
  }
  $('colorRows').before(modeSeg);

  const rows = {};
  for (const key of KEYS) {
    const row = document.createElement('div');
    row.className = 'color-row';
    row.innerHTML = `
      <div class="color-side">
        <span class="color-label">${KEY_LABEL[key]}</span>
        <button class="lock" data-lock="color" title="色を固定（ランダムの対象外にする）">${LOCK_SVG}色</button>
        <button class="lock" data-lock="ratio" title="割合を固定（ランダムの対象外にする）">${LOCK_SVG}割合</button>
      </div>
      <div class="color-main">
        <div class="color-head">
          <input type="color" class="swatch" aria-label="${KEY_LABEL[key]}の色">
          <input type="text" class="hex" maxlength="7" spellcheck="false" aria-label="${KEY_LABEL[key]}のHEX">
          <label class="ratio-input"><input type="number" min="0" max="100" step="1" aria-label="${KEY_LABEL[key]}の割合">%</label>
        </div>
        <div class="color-name"></div>
        <div class="hsv">
          <span data-l="0"></span><input type="range" data-c="0"><output data-o="0"></output>
          <span data-l="1"></span><input type="range" data-c="1"><output data-o="1"></output>
          <span data-l="2"></span><input type="range" data-c="2"><output data-o="2"></output>
        </div>
      </div>`;
    $('colorRows').appendChild(row);
    const el = {
      swatch: row.querySelector('.swatch'),
      hex: row.querySelector('.hex'),
      ratio: row.querySelector('.ratio-input input'),
      lockColor: row.querySelector('[data-lock=color]'),
      lockRatio: row.querySelector('[data-lock=ratio]'),
      name: row.querySelector('.color-name'),
      sliders: [0, 1, 2].map((i) => row.querySelector(`input[data-c="${i}"]`)),
      outs: [0, 1, 2].map((i) => row.querySelector(`output[data-o="${i}"]`)),
      labels: [0, 1, 2].map((i) => row.querySelector(`span[data-l="${i}"]`)),
    };
    rows[key] = el;

    const setColor = (hex, k) => update((p) => {
      p.palette[key].color = hex;
      p.palette[key].name = 'カスタム';
      p.palette.presetId = null;
      rebuild(p);
    }, k);
    el.swatch.addEventListener('input', (e) => setColor(e.target.value.toUpperCase(), `swatch-${key}`));
    el.hex.addEventListener('input', (e) => {
      const hex = normalizeHex(e.target.value);
      el.hex.classList.toggle('invalid', !hex);
      if (hex && e.target.value.replace('#', '').length === 6) setColor(hex, `hex-${key}`);
    });
    el.hex.addEventListener('change', (e) => {
      const hex = normalizeHex(e.target.value);
      if (hex) setColor(hex, `hex-${key}`); else { el.hex.value = store.project.palette[key].color; el.hex.classList.remove('invalid'); }
    });
    el.sliders.forEach((sl) => sl.addEventListener('input', () => setColor(fromValues(el.sliders.map((x) => Number(x.value)), colorMode), `slider-${key}`)));
    el.ratio.addEventListener('change', (e) => update((p) => {
      const next = redistribute(p.palette, key, Number(e.target.value));
      KEYS.forEach((k) => { p.palette[k].ratio = next[k]; });
      rebuild(p);
    }));
    el.lockColor.addEventListener('click', () => update((p) => { p.palette[key].colorLocked = !p.palette[key].colorLocked; }));
    el.lockRatio.addEventListener('click', () => update((p) => { p.palette[key].ratioLocked = !p.palette[key].ratioLocked; }));
  }

  function applyMode() {
    modeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === colorMode));
    const m = MODES[colorMode];
    for (const k of KEYS) {
      rows[k].labels.forEach((x, i) => { x.textContent = m.labels[i]; });
      rows[k].sliders.forEach((x, i) => { x.min = 0; x.max = m.max[i]; x.step = 1; });
    }
  }
  applyMode();

  function refreshColors(project) {
    for (const k of KEYS) {
      const el = rows[k];
      const c = project.palette[k];
      const sliding = el.sliders.includes(document.activeElement);
      if (!sliding) toValues(c.color, colorMode).forEach((v, i) => { el.sliders[i].value = v; });
      const vals = el.sliders.map((x) => Number(x.value));
      vals.forEach((v, i) => { el.outs[i].textContent = v; });
      const m = MODES[colorMode];
      el.sliders.forEach((sl, i) => {
        const steps = colorMode === 'hsv' && i === 0 ? [0, 60, 120, 180, 240, 300, 360] : [0, m.max[i]];
        const stops = steps.map((sv) => {
          const v = [...vals];
          v[i] = sv;
          if (colorMode === 'hsv' && i === 0) { v[1] = v[1] || 100; v[2] = v[2] || 100; }
          return fromValues(v, colorMode);
        });
        sl.style.background = `linear-gradient(to right, ${stops.join(',')})`;
      });
    }
  }

  refreshers.push(buildSegmented(
    $('densityButtons'),
    DENSITIES.map((d) => ({ label: d.label, value: d.id })),
    () => store.project.gen.density,
    (id) => update((p) => { if (id === 'none') { actions.setNoDecor(p); return; } p.gen.density = id; rebuild(p); }),
  ));

  const poly = (n, r) => Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`; }).join(' ');
  const ICONS = {
    ring: '<circle r="36" fill="none" stroke="currentColor" stroke-width="9"/>',
    dot: '<circle r="22" fill="currentColor"/>',
    line: '<line x1="-42" y1="30" x2="42" y2="-30" stroke="currentColor" stroke-width="9" stroke-linecap="round"/>',
    frame: '<rect x="-34" y="-34" width="68" height="68" fill="none" stroke="currentColor" stroke-width="9"/>',
    square: '<rect x="-22" y="-22" width="44" height="44" fill="currentColor"/>',
    hex: `<polygon points="${poly(6, 40)}" fill="none" stroke="currentColor" stroke-width="9"/>`,
    triangle: `<polygon points="${poly(3, 46)}" fill="currentColor"/>`,
    pentagon: `<polygon points="${poly(5, 42)}" fill="currentColor"/>`,
    snowflake: `<path d="${pathData('snowflake')}" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>`,
  };
  const iconFor = (id) => ICONS[id] || `<path d="${pathData(id)}" fill="currentColor"/>`;
  const decorBox = $('decorShapes');
  const auto = document.createElement('button');
  auto.className = 'decor-shape';
  auto.dataset.id = '';
  auto.innerHTML = '<svg viewBox="-55 -55 110 110"><text x="0" y="16" text-anchor="middle" font-size="44" fill="currentColor">AUTO</text></svg>おまかせ';
  auto.title = 'テーマに合わせて選ぶ';
  auto.addEventListener('click', () => update((p) => actions.setDecorShapes(p, [])));
  decorBox.appendChild(auto);
  const none = document.createElement('button');
  none.className = 'decor-shape';
  none.dataset.id = '';
  none.dataset.none = '1';
  none.innerHTML = '<svg viewBox="-55 -55 110 110" aria-hidden="true"><circle r="36" fill="none" stroke="currentColor" stroke-width="8"/><line x1="-25" y1="25" x2="25" y2="-25" stroke="currentColor" stroke-width="8" stroke-linecap="round"/></svg>図形なし';
  none.title = '装飾を置かない';
  none.addEventListener('click', () => update((p) => actions.setNoDecor(p)));
  decorBox.appendChild(none);
  for (const c of DECOR_CHOICES) {
    const b = document.createElement('button');
    b.className = 'decor-shape';
    b.dataset.id = c.id;
    b.title = c.label;
    b.innerHTML = `<svg viewBox="-55 -55 110 110" aria-hidden="true">${iconFor(c.id)}</svg>${c.label}`;
    b.addEventListener('click', () => update((p) => {
      const set = new Set(p.gen.density === 'none' ? [] : p.gen.decorShapes || []);
      if (set.has(c.id)) set.delete(c.id); else set.add(c.id);
      actions.setDecorShapes(p, DECOR_CHOICES.map((x) => x.id).filter((id) => set.has(id)));
    }));
    decorBox.appendChild(b);
  }

  const dur = $('duration');
  dur.min = DURATION.min; dur.max = DURATION.max; dur.step = DURATION.step;
  dur.addEventListener('input', (e) => update((p) => { p.output.duration = Number(e.target.value); }, 'duration'));

  const secEls = {};
  for (const k of ['in', 'main', 'out']) {
    const row = document.createElement('div');
    row.className = 'section-row';
    row.innerHTML = `
      <input type="checkbox" aria-label="${SECTION_LABEL[k]}を使う">
      <span>${SECTION_LABEL[k]}</span>
      <input type="number" min="0" max="100" step="1" aria-label="${SECTION_LABEL[k]}の比率">
      <span class="sec"></span>`;
    $('sectionRows').appendChild(row);
    const [on, ratio] = row.querySelectorAll('input');
    secEls[k] = { on, ratio, sec: row.querySelector('.sec') };
    on.addEventListener('change', () => update((p) => { p.gen.sections[k].on = on.checked; rebuild(p); }));
    ratio.addEventListener('change', () => update((p) => {
      p.gen.sections[k].ratio = Math.max(0, Math.round(Number(ratio.value) || 0));
      rebuild(p);
    }));
  }

  return function refresh(project) {
    refreshers.forEach((r) => r());
    const o = project.output;
    $('customSize').hidden = o.sizePreset !== 'custom';
    setValue($('customW'), o.width);
    setValue($('customH'), o.height);

    const pal = project.palette;
    $('ratioBar').innerHTML = KEYS.map((k) => `<span style="width:${Math.max(0, pal[k].ratio)}%;background:${pal[k].color}" title="${KEY_LABEL[k]} ${pal[k].ratio}%"></span>`).join('');
    document.querySelectorAll('.preset').forEach((b) => b.classList.toggle('is-active', b.dataset.id === pal.presetId));
    for (const k of KEYS) {
      const el = rows[k];
      const c = pal[k];
      setValue(el.swatch, c.color.toLowerCase());
      if (document.activeElement !== el.hex) { el.hex.value = c.color; el.hex.classList.remove('invalid'); }
      setValue(el.ratio, c.ratio);
      el.name.textContent = c.name || '';
      el.lockColor.classList.toggle('is-on', c.colorLocked);
      el.lockRatio.classList.toggle('is-on', c.ratioLocked);
      el.lockColor.setAttribute('aria-pressed', String(c.colorLocked));
      el.lockRatio.setAttribute('aria-pressed', String(c.ratioLocked));
      [el.swatch, el.hex, ...el.sliders].forEach((x) => { x.disabled = c.colorLocked; });
      el.ratio.disabled = c.ratioLocked;
    }
    refreshColors(project);
    const errors = paletteErrors(project);
    $('paletteError').hidden = !errors.length;
    $('paletteError').innerHTML = errors.length ? `${errors.join('<br>')}<br><small>修正するまでプレビューは直前の状態のままです。</small>` : '';
    ['generateBtn', 'regenDesignBtn', 'regenMotionBtn'].forEach((id) => { $(id).disabled = errors.length > 0; });
    document.querySelectorAll('#themeButtons button').forEach((b) => { b.disabled = false; });

    const noDecor = project.gen.density === 'none';
    const chosen = new Set(noDecor ? [] : project.gen.decorShapes || []);
    decorBox.querySelectorAll('.decor-shape').forEach((b) => {
      const on = b.dataset.none ? noDecor : b.dataset.id ? chosen.has(b.dataset.id) : !noDecor && chosen.size === 0;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const info = project.gen.info;
    $('designInfo').textContent = info
      ? `構図：${TEMPLATE_LABEL[info.template]}（デザイン：${themeLabel(info.designTheme)}系／モーション：${themeLabel(info.motionTheme)}系）`
      : '';

    dur.value = o.duration;
    $('durationLabel').textContent = `${o.duration.toFixed(1)} 秒`;
    const T = sectionTiming(project.gen.sections);
    for (const k of ['in', 'main', 'out']) {
      const s = project.gen.sections[k];
      secEls[k].on.checked = s.on;
      setValue(secEls[k].ratio, s.ratio);
      secEls[k].ratio.disabled = !s.on;
      secEls[k].sec.textContent = `${(T[k] * o.duration).toFixed(2)} 秒`;
    }
    const allOff = T.in + T.main + T.out === 0;
    $('motionInfo').textContent = allOff ? '全区間OFF：静止画の動画になります。' : 'ONの区間の比率で動画全体の時間を配分します（0なら0秒）。';
  };
}

export function renderQuality(list) {
  $('qualityList').innerHTML = list.map((c) => {
    const cls = c.ok === null ? 'na' : c.ok ? 'ok' : 'ng';
    const mark = c.ok === null ? '−' : c.ok ? '✓' : '!';
    return `<li class="${cls}"><span class="mark">${mark}</span><span>${c.label}${c.note ? `<small>${c.note}</small>` : ''}</span></li>`;
  }).join('');
}
