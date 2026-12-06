import { actions } from '../state.js';
import {
  SHAPE_KINDS, shapeLabel, createShape, createText, createImage, markManual, duplicateLayer, canStretch,
  MASK_KINDS, createMask, groupLayers, ungroup, changeShapeKind,
} from '../layers.js';
import { allLayers, findById, getLayer, removeById, unlinkMask, isMask, isGroup } from '../tree.js';
import { PATH_SHAPES, isStrokeOnlyShape } from '../shapes.js';
import { readImageFile } from '../assets.js';
import { timeAt } from '../render.js';
import { sectionRanges, SECTION_KEYS } from '../plan.js';
import { selection } from './selection.js';
import { newId } from '../ids.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

const ICON = {
  eye: '<svg viewBox="0 0 24 24"><path d="M12 5C6.5 5 2.7 9.4 1.5 12c1.2 2.6 5 7 10.5 7s9.3-4.4 10.5-7C21.3 9.4 17.5 5 12 5zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8z"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M2 4.3 3.3 3l17.7 17.7-1.3 1.3-3.3-3.3A11.6 11.6 0 0 1 12 19C6.5 19 2.7 14.6 1.5 12a14 14 0 0 1 4.2-5.2zM12 5c5.5 0 9.3 4.4 10.5 7a13.6 13.6 0 0 1-3 4.1L16.6 13a4 4 0 0 0-5.6-5.6L8.7 5.4A11 11 0 0 1 12 5z"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><path d="M7 10V7a5 5 0 0 1 10 0v3h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1zm2 0h6V7a3 3 0 0 0-6 0z"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><path d="M7 10V7a5 5 0 0 1 9.6-2l-1.8.9A3 3 0 0 0 9 7v3h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1z"/></svg>',
};

const TYPE_LABEL = { shape: '図形', image: '画像', text: 'テキスト', group: 'グループ' };
const ANIM_TYPES = [
  { prop: 'position', label: '位置移動' },
  { prop: 'scale', label: '拡大縮小' },
  { prop: 'rotation', label: '回転' },
  { prop: 'opacity', label: '透明度' },
  { prop: 'fill', label: '塗り色・文字色' },
  { prop: 'stroke', label: '枠線色・縁取り色' },
  { prop: 'strokeWidth', label: '枠線の太さ' },
  { prop: 'radius', label: '角丸', only: (l) => l.type === 'shape' && l.shape === 'rect' },
  { prop: 'w', label: '幅（形状変化）', only: (l) => l.type === 'shape' && l.shape !== 'background' },
  { prop: 'h', label: '高さ（形状変化）', only: (l) => l.type === 'shape' && canStretch(l) },
];
const GROUP_ANIMS = ['position', 'scale', 'rotation', 'opacity'];
const MASK_HIDDEN_ANIMS = ['fill', 'stroke'];
const PROP_LABEL = {
  position: '位置移動', x: '位置X', y: '位置Y', scale: '拡大縮小', rotation: '回転', opacity: '透明度',
  fill: '塗り色', stroke: '枠線色', strokeWidth: '枠線の太さ', radius: '角丸', w: '幅', h: '高さ',
};
const EASING_OPTIONS = [['linear', 'Linear'], ['easeIn', 'Ease In'], ['easeOut', 'Ease Out'], ['easeInOut', 'Ease In Out']];
const REPEAT_OPTIONS = [['none', '繰り返しなし'], ['loop', 'ループ'], ['pingpong', '往復']];
const SECTION_LABEL = { in: 'イン', main: 'メイン', out: 'アウト' };

function unitsFor(prop, l, o) {
  const W = o.width;
  const H = o.height;
  const U = Math.min(W, H);
  const square = l.type !== 'shape' || l.keepSquare || ['circle', 'triangle', 'polygon', 'line', ...PATH_SHAPES].includes(l.shape);
  switch (prop) {
    case 'x': return { k: W, unit: 'px', step: 1 };
    case 'y': return { k: H, unit: 'px', step: 1 };
    case 'scale': case 'opacity': return { k: 100, unit: '%', step: 1 };
    case 'rotation': return { k: 1, unit: '°', step: 1 };
    case 'strokeWidth': case 'radius': return { k: U, unit: 'px', step: 0.5 };
    case 'w': return { k: square ? U : W, unit: 'px', step: 1 };
    case 'h': return { k: square ? U : H, unit: 'px', step: 1 };
    default: return null;
  }
}

function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c != null) e.append(c);
  return e;
}
const row = (label, ...controls) => el('div', { class: 'prop-row' }, [el('label', {}, label), el('div', { class: 'prop-ctrl' }, controls)]);
const unitSpan = (u) => el('span', { class: 'unit' }, u);

function numberInput(value, onChange, { step = 1, min, max, disabled, placeholder } = {}) {
  const input = el('input', { type: 'number', step, min, max, disabled, placeholder, value: value === '' || value == null ? '' : String(value) });
  input.addEventListener('change', () => { if (input.value !== '') onChange(Number(input.value)); });
  return input;
}
function colorInput(value, onInput, { disabled } = {}) {
  const input = el('input', { type: 'color', value: value ? value.toLowerCase() : '#000000', disabled });
  input.addEventListener('input', () => onInput(input.value.toUpperCase()));
  return input;
}
function selectInput(options, value, onChange, { disabled } = {}) {
  const s = el('select', { disabled }, options.map(([v, label]) => el('option', { value: v, selected: v === value }, label)));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}
function checkInput(checked, onChange, label, { disabled } = {}) {
  const c = el('input', { type: 'checkbox', checked, disabled });
  c.addEventListener('change', () => onChange(c.checked));
  return el('label', { class: 'check' }, [c, label]);
}

export function initEditPane(store, { getTime, onFontsLoaded, onGenerated } = {}) {
  const P = () => store.project;
  const findLayer = (p, id) => getLayer(p, id);
  const measure = document.createElement('canvas').getContext('2d');

  function editLayers(ids, fn, key) {
    store.commit((p) => {
      for (const id of ids) {
        const l = findLayer(p, id);
        if (!l || l.locked) continue;
        markManual(l, p.output);
        fn(l, p);
      }
    }, key);
  }

  $('editRegenAllBtn').addEventListener('click', async () => {
    if (!(await window.__confirm('手動編集した内容もすべて置き換えますがよろしいですか？'))) return;
    store.commit((p) => actions.regenerateAll(p));
    onGenerated?.();
  });
  $('editRegenDesignBtn').addEventListener('click', () => store.commit((p) => actions.regenerateDesign(p)));
  $('editRegenMotionBtn').addEventListener('click', () => store.commit((p) => actions.regenerateMotion(p)));

  const addMenu = $('addLayerMenu');
  const toggleMenu = (menu, show) => { menu.hidden = show === undefined ? !menu.hidden : !show; };
  $('addLayerBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(addMenu); });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-wrap')) document.querySelectorAll('.menu').forEach((m) => { m.hidden = true; });
  });
  addMenu.append(
    el('button', { onclick: () => { $('imageFile').click(); toggleMenu(addMenu, false); } }, '画像…'),
    el('button', { onclick: () => { addLayer(createText(P())); toggleMenu(addMenu, false); } }, 'テキスト'),
    el('div', { class: 'menu-sep' }),
    el('div', { class: 'menu-label' }, '図形'),
    ...SHAPE_KINDS.map((k) => el('button', { onclick: () => { addLayer(createShape(k.id, P())); toggleMenu(addMenu, false); } }, k.label)),
    el('div', { class: 'menu-sep' }),
    el('div', { class: 'menu-label' }, 'マスク'),
    ...MASK_KINDS.map((k) => el('button', { onclick: () => {
      toggleMenu(addMenu, false);
      if (k.id === 'image') { imageAsMask = true; $('imageFile').click(); } else addLayer(createMask(k.id, P()));
    } }, `${k.label}マスク${k.id === 'image' ? '…' : ''}`)),
  );
  let imageAsMask = false;

  function addLayer(layer) {
    store.commit((p) => {
      if (layer.type === 'shape' && layer.shape === 'background' && !layer.isMask) p.layers.unshift(layer);
      else p.layers.push(layer);
    });
    selection.only(layer.id);
  }

  async function addImageFiles(files) {
    for (const file of files) {
      try {
        const info = await readImageFile(file);
        const img = createImage(P(), info, `画像：${file.name}`);
        addLayer(imageAsMask ? createMask('image', P(), img) : img);
      } catch (err) {
        showEditMessage(err.message, true);
      }
    }
  }
  $('imageFile').addEventListener('change', async (e) => { await addImageFiles([...e.target.files]); e.target.value = ''; imageAsMask = false; });

  const showEditMessage = (msg, isError = false) => {
    const m = $('editMessage');
    m.textContent = msg;
    m.className = `status${isError ? ' error' : ''}`;
    clearTimeout(showEditMessage.t);
    showEditMessage.t = setTimeout(() => { m.textContent = ''; }, 5000);
  };

  $('dupBtn').addEventListener('click', () => {
    const ids = [...selection.ids];
    if (!ids.length) return;
    const newIds = [];
    store.commit((p) => {
      for (const id of ids) {
        const f = findById(p, id);
        if (!f) continue;
        const c = duplicateLayer(f.layer, p);
        f.list.splice(f.index + 1, 0, c);
        newIds.push(c.id);
      }
    });
    selection.set(newIds, newIds[newIds.length - 1]);
  });
  $('delBtn').addEventListener('click', () => {
    if (!selection.ids.size) return;
    store.commit((p) => {
      for (const id of [...selection.ids]) {
        const f = findById(p, id);
        if (!f || f.layer.locked) continue;
        const removed = removeById(p, id);
        for (const l of removed.type === 'group' ? [removed, ...removed.children] : [removed]) if (isMask(l)) unlinkMask(p, l.id);
      }
    });
    selection.prune(P());
    selection.emit();
  });
  const moveSelected = (dir) => {
    if (!selection.ids.size) return;
    store.commit((p) => {
      const lists = [p.layers, ...p.layers.filter(isGroup).map((g) => g.children)];
      for (const arr of lists) {
        const idxs = arr.map((l, i) => (selection.ids.has(l.id) ? i : -1)).filter((i) => i >= 0);
        const order = dir > 0 ? idxs.reverse() : idxs;
        for (const i of order) {
          const j = i + dir;
          if (j < 0 || j >= arr.length || selection.ids.has(arr[j].id)) continue;
          [arr[i], arr[j]] = [arr[j], arr[i]];
        }
      }
    });
  };

  const groupable = () => {
    const sel = selection.selected(P());
    return sel.length >= 1 && sel.every((l) => !isGroup(l) && !isMask(l) && !l.locked && findById(P(), l.id)?.parent === null);
  };
  $('groupBtn').addEventListener('click', () => {
    if (!groupable()) return;
    let gid = null;
    store.commit((p) => { gid = groupLayers(p, [...selection.ids], measure)?.id; });
    if (gid) selection.only(gid);
  });
  $('ungroupBtn').addEventListener('click', async () => {
    const sel = selection.selected(P());
    if (sel.length !== 1 || !isGroup(sel[0]) || sel[0].locked) return;
    if (sel[0].animations.length && !(await window.__confirm('グループに設定したアニメーションは、解除すると失われます。よろしいですか？'))) return;
    let ids = [];
    store.commit((p) => { ids = ungroup(p, sel[0].id); });
    selection.set(ids, ids[ids.length - 1]);
  });
  $('upBtn').addEventListener('click', () => moveSelected(1));
  $('downBtn').addEventListener('click', () => moveSelected(-1));

  const list = $('layerList');
  let dragId = null;
  let lastNameClick = { id: null, t: 0 };
  function listRow(l, project, depth, displayOrder) {
    const parent = findById(project, l.id)?.parent;
    const li = el('li', {
      class: `layer-item${selection.has(l.id) ? ' is-selected' : ''}${l.visible ? '' : ' is-hidden'}${l.locked ? ' is-locked' : ''}${depth ? ' is-child' : ''}${isGroup(l) ? ' is-group' : ''}${isMask(l) ? ' is-mask' : ''}${parent && !parent.visible ? ' is-hidden' : ''}${l.clip && !isMask(l) ? ' is-clipped' : ''}`,
      draggable: 'true', 'data-id': l.id,
    });
    if (isGroup(l)) {
      const tg = el('button', { class: 'li-btn li-fold', title: l.collapsed ? '開く' : '閉じる' }, l.collapsed ? '▶' : '▼');
      tg.addEventListener('click', (e) => { e.stopPropagation(); store.update((p) => { const g = findLayer(p, l.id); g.collapsed = !g.collapsed; }); });
      li.append(tg);
    }
    const vis = el('button', { class: 'li-btn', title: l.visible ? (isMask(l) ? 'マスクを無効にする' : '非表示にする') : (isMask(l) ? 'マスクを有効にする' : '表示する'), html: l.visible ? ICON.eye : ICON.eyeOff });
    vis.addEventListener('click', (e) => { e.stopPropagation(); store.commit((p) => { const t = findLayer(p, l.id); t.visible = !t.visible; }); });
    const lock = el('button', { class: `li-btn${l.locked ? ' is-on' : ''}`, title: l.locked ? 'ロック解除' : 'ロック', html: l.locked ? ICON.lock : ICON.unlock });
    lock.addEventListener('click', (e) => { e.stopPropagation(); store.commit((p) => { const t = findLayer(p, l.id); t.locked = !t.locked; }); });
    const swatchColor = isMask(l) || isGroup(l) ? null : l.type === 'shape' ? ((l.fillOn ?? !!l.fill) && l.fill ? l.fill : l.stroke) : l.type === 'text' ? l.fill : null;
    const thumbText = isMask(l) ? 'M' : isGroup(l) ? 'G' : l.type === 'image' ? '画' : l.type === 'text' ? 'T' : '';
    const thumb = el('span', { class: `li-thumb t-${l.type}`, style: swatchColor ? `background:${swatchColor}` : '' }, thumbText);
    const name = el('span', { class: 'li-name', title: 'ダブルクリックで名前を変更' }, l.name);
    const startRename = () => {
      const input = el('input', { class: 'li-rename', value: l.name });
      name.replaceWith(input);
      input.focus(); input.select();
      let finished = false;
      const done = (save) => {
        if (finished) return;
        finished = true;
        if (save && input.value.trim() && input.value !== l.name) store.commit((p) => { findLayer(p, l.id).name = input.value.trim(); });
        else renderList(P());
      };
      input.addEventListener('click', (ev) => ev.stopPropagation());
      input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
      input.addEventListener('blur', () => done(true));
    };
    name.dataset.rename = '1';
    let badgeText = l.generated ? '生成' : TYPE_LABEL[l.type] || '';
    if (isMask(l)) {
      const targets = allLayers(project).filter((t) => t.maskIds?.includes(l.id)).map((t) => t.name);
      badgeText = targets.length ? `→ ${targets.length}件` : '未適用';
      li.title = targets.length ? `適用先：${targets.join('、')}` : 'このマスクを、効かせたいレイヤーの上へドラッグして関連付けます';
    }
    const badge = el('span', { class: `li-badge${l.generated ? ' gen' : ''}${isMask(l) ? ' mask' : ''}` }, badgeText);
    const extras = [];
    if (l.maskIds?.length) extras.push(el('span', { class: 'li-badge mask', title: 'マスクが関連付けられています' }, `M×${l.maskIds.length}`));
    if (l.shadow?.on) extras.push(el('span', { class: 'li-badge', title: 'ドロップシャドウ' }, '影'));
    if (l.clip && !isMask(l)) extras.unshift(el('span', { class: 'li-badge clip', title: '下のレイヤーでクリッピング' }, '↓クリップ'));
    li.append(vis, lock, thumb, name, ...extras, badge);

    li.addEventListener('click', (e) => {
      const now = performance.now();
      const onName = e.target === name;
      if (onName && lastNameClick.id === l.id && now - lastNameClick.t < 500 && !(e.ctrlKey || e.metaKey || e.shiftKey)) {
        lastNameClick = { id: null, t: 0 };
        startRename();
        return;
      }
      lastNameClick = onName ? { id: l.id, t: now } : { id: null, t: 0 };
      if (e.ctrlKey || e.metaKey) selection.toggle(l.id);
      else if (e.shiftKey && selection.anchor) {
        const ids = displayOrder.map((x) => x.id);
        const a = ids.indexOf(selection.anchor);
        const b = ids.indexOf(l.id);
        if (a < 0) { selection.only(l.id); return; }
        selection.set(ids.slice(Math.min(a, b), Math.max(a, b) + 1), selection.anchor);
      } else selection.only(l.id);
    });
    li.addEventListener('dragstart', (e) => { e.stopPropagation(); dragId = l.id; e.dataTransfer.effectAllowed = 'move'; li.classList.add('is-dragging'); });
    li.addEventListener('dragend', () => { dragId = null; list.querySelectorAll('.drop-before,.drop-after,.drop-into,.is-dragging').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'drop-into', 'is-dragging')); });
    const zone = (e) => {
      const dragged = dragId && findLayer(P(), dragId);
      if (!dragged || dragId === l.id) return null;
      const r = li.getBoundingClientRect();
      const y = (e.clientY - r.top) / r.height;
      const middle = y > 0.25 && y < 0.75;
      if (middle && isMask(dragged) && !isMask(l)) return 'link';
      if (middle && isGroup(l) && !isGroup(dragged) && !isMask(dragged)) return 'into';
      if (depth && (isGroup(dragged) || isMask(dragged))) return null;
      return y < 0.5 ? 'before' : 'after';
    };
    li.addEventListener('dragover', (e) => {
      const z = zone(e);
      if (!z) return;
      e.preventDefault();
      li.classList.toggle('drop-before', z === 'before');
      li.classList.toggle('drop-after', z === 'after');
      li.classList.toggle('drop-into', z === 'link' || z === 'into');
    });
    li.addEventListener('dragleave', () => li.classList.remove('drop-before', 'drop-after', 'drop-into'));
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const z = zone(e);
      const moving = dragId;
      if (!z) return;
      if (z === 'link') {
        editLayers([l.id], (t) => { t.maskIds = [...new Set([...(t.maskIds || []), moving])]; });
        showEditMessage(`「${findLayer(P(), moving).name}」を「${l.name}」に適用しました。`);
        return;
      }
      store.commit((p) => {
        const m = removeById(p, moving);
        markManual(m, p.output);
        if (z === 'into') { findLayer(p, l.id).children.push(m); return; }
        const f = findById(p, l.id);
        f.list.splice(z === 'before' ? f.index + 1 : f.index, 0, m);
      });
    });
    return li;
  }

  function renderList(project) {
    list.innerHTML = '';
    const display = [];
    for (const l of [...project.layers].reverse()) {
      display.push({ l, depth: 0 });
      if (isGroup(l) && !l.collapsed) for (const c of [...l.children].reverse()) display.push({ l: c, depth: 1 });
    }
    if (!display.length) list.append(el('li', { class: 'layer-empty' }, 'レイヤーがありません'));
    const order = display.map((d) => d.l);
    for (const { l, depth } of display) list.append(listRow(l, project, depth, order));
    const none = !selection.ids.size;
    $('dupBtn').disabled = $('delBtn').disabled = $('upBtn').disabled = $('downBtn').disabled = none;
    $('groupBtn').disabled = !groupable();
    const sel = selection.selected(project);
    $('ungroupBtn').disabled = !(sel.length === 1 && isGroup(sel[0]) && !sel[0].locked);
  }

  const props = $('props');
  let fontFamilies = [];

  function renderProps(project) {
    props.innerHTML = '';
    const sel = selection.selected(project);
    const o = project.output;
    if (!sel.length) {
      props.append(el('p', { class: 'hint' }, 'レイヤーを選択してください（一覧をクリック、またはプレビューの図形をクリック）。'));
      return;
    }
    if (sel.length > 1) { renderBulkProps(sel, project); return; }
    const l = sel[0];
    const ids = [l.id];
    const dis = l.locked;
    const set = (fn, key) => editLayers(ids, fn, key);
    const numProp = (label, prop, opts = {}) => {
      const u = unitsFor(prop, l, o);
      return row(label, numberInput(r1(l[prop] * u.k), (v) => set((t) => { t[prop] = v / u.k; }), { step: u.step, disabled: dis, ...opts }), unitSpan(u.unit));
    };
    if (l.generated) props.append(el('p', { class: 'hint gen-note' }, '生成レイヤーです。編集すると「手動」扱いになり、デザイン・モーション再生成やパレット変更でも残ります（全体再生成では置き換わります）。'));
    if (dis) props.append(el('p', { class: 'hint' }, 'ロック中です。一覧の鍵ボタンで解除できます。'));

    const isBg = l.type === 'shape' && l.shape === 'background';
    if (!isBg) {
      props.append(row('位置',
        el('span', { class: 'mini' }, 'X'), numberInput(Math.round(l.x * o.width), (v) => set((t) => { t.x = v / o.width; }), { disabled: dis }),
        el('span', { class: 'mini' }, 'Y'), numberInput(Math.round(l.y * o.height), (v) => set((t) => { t.y = v / o.height; }), { disabled: dis }),
        unitSpan('px')));
      props.append(numProp(l.shape === 'line' ? '角度' : '回転', 'rotation'));
      props.append(numProp('拡大率', 'scale', { min: 0 }));
    }
    props.append(numProp('不透明度', 'opacity', { min: 0, max: 100 }));
    if (!isMask(l)) {
      const f = findById(project, l.id);
      const below = f.list.slice(0, f.index).filter((x) => !isMask(x));
      props.append(row('クリッピング', checkInput(!!l.clip, (v) => set((t) => { t.clip = v; }), '下のレイヤーでクリッピング',
        { disabled: dis || (!below.length && !l.clip) })));
      if (!below.length) props.append(el('p', { class: 'hint' }, '一番下のレイヤーは、クリッピングのベースにしかなれません。'));
    }

    if (isGroup(l)) {
      props.append(el('p', { class: 'hint' }, `中身：${l.children.length} レイヤー。回転・拡大はグループ全体の範囲の中央を中心にします。中身は一覧から個別に選んで編集できます。`));
      renderLinkedMasks(l, project, dis);
      return;
    }
    if (isMask(l)) renderMaskProps(l, set, dis, project);
    if (l.type === 'shape') renderShapeProps(l, set, dis, o);
    if (l.type === 'text') renderTextProps(l, set, dis, o);
    if (l.type === 'image') renderImageProps(l, set, dis, o);
    if (!isMask(l)) {
      renderLinkedMasks(l, project, dis);
      renderShadowProps(l, set, dis, o);
    }
  }

  function renderMaskProps(l, set, dis, project) {
    props.append(el('h4', { class: 'sub-label' }, 'マスク'));
    props.append(row('反転', checkInput(!!l.invertMask, (v) => set((t) => { t.invertMask = v; }), '形の外側だけを残す', { disabled: dis })));
    const targets = allLayers(project).filter((t) => !isMask(t));
    const box = el('div', { class: 'mask-targets' });
    if (!targets.length) box.append(el('span', { class: 'hint inline' }, '適用できるレイヤーがありません'));
    for (const t of [...targets].reverse()) {
      const linked = !!t.maskIds?.includes(l.id);
      box.append(checkInput(linked, (v) => editLayers([t.id], (x) => {
        x.maskIds = v ? [...new Set([...(x.maskIds || []), l.id])] : (x.maskIds || []).filter((m) => m !== l.id);
      }), t.name, { disabled: dis || t.locked }));
    }
    props.append(row('適用先', box));
    props.append(el('p', { class: 'hint' }, '一覧でこのマスクを対象レイヤー（グループも可）の上へドラッグしても関連付けられます。複数のマスクを付けると、すべてのマスクの範囲が重なる部分だけ表示されます（AND）。'));
  }

  function renderLinkedMasks(l, project, dis) {
    if (!l.maskIds?.length) return;
    props.append(el('h4', { class: 'sub-label' }, 'マスク'));
    for (const mid of l.maskIds) {
      const m = getLayer(project, mid);
      if (!m) continue;
      props.append(row('',
        checkInput(m.visible, (v) => store.commit((p) => { getLayer(p, mid).visible = v; }), m.name, { disabled: dis || m.locked }),
        el('button', { class: 'btn small', disabled: dis, onclick: () => editLayers([l.id], (t) => { t.maskIds = t.maskIds.filter((x) => x !== mid); }) }, '解除'),
        el('button', { class: 'btn small', onclick: () => selection.only(mid) }, '選択')));
    }
  }

  function renderShadowProps(l, set, dis, o) {
    const U = Math.min(o.width, o.height);
    const sh = l.shadow || {};
    const on = !!sh.on;
    const ensure = (t) => { t.shadow = { on: false, color: '#000000', opacity: 0.5, x: 0.008, y: 0.008, blur: 0.012, spread: 0, ...(t.shadow || {}) }; return t.shadow; };
    props.append(el('h4', { class: 'sub-label' }, 'ドロップシャドウ'));
    props.append(row('影', checkInput(on, (v) => set((t) => { ensure(t).on = v; }), 'あり', { disabled: dis })));
    if (!on) return;
    const num = (label, key, k, unit, opts = {}) => row(label, numberInput(r1((sh[key] ?? 0) * k), (v) => set((t) => { ensure(t)[key] = v / k; }), { step: 0.5, disabled: dis, ...opts }), unitSpan(unit));
    props.append(row('色', colorInput(sh.color || '#000000', (v) => set((t) => { ensure(t).color = v; }, `shadow-${l.id}`), { disabled: dis })));
    props.append(num('不透明度', 'opacity', 100, '%', { min: 0, max: 100, step: 1 }));
    props.append(row('距離',
      el('span', { class: 'mini' }, 'X'), numberInput(r1((sh.x || 0) * U), (v) => set((t) => { ensure(t).x = v / U; }), { step: 0.5, disabled: dis }),
      el('span', { class: 'mini' }, 'Y'), numberInput(r1((sh.y || 0) * U), (v) => set((t) => { ensure(t).y = v / U; }), { step: 0.5, disabled: dis }),
      unitSpan('px')));
    props.append(num('ぼかし', 'blur', U, 'px', { min: 0 }));
    props.append(num('広がり', 'spread', U, 'px', { min: 0 }));
  }

  function paintRows(l, set, dis, o, { text = false } = {}) {
    const U = Math.min(o.width, o.height);
    const out = [];
    if (l.isMask) {
      if (text || isStrokeOnlyShape(l.shape)) {
        if (!text && l.shape !== 'line') out.push(row('線の太さ', numberInput(r1((l.strokeWidth || 0) * U), (v) => set((t) => { t.strokeWidth = v / U; }), { step: 0.5, min: 0, disabled: dis }), unitSpan('px')));
        return out;
      }
      const fOn = l.fillOn ?? !!l.fill;
      const sOn = l.strokeOn ?? !!l.stroke;
      out.push(row('形', selectInput([['fill', '塗りつぶし'], ['stroke', '枠線のみ（輪）'], ['both', '塗り＋枠線']], fOn && sOn ? 'both' : sOn ? 'stroke' : 'fill', (v) => set((t) => {
        t.fillOn = v !== 'stroke'; t.strokeOn = v !== 'fill'; t.fill = '#FFFFFF'; t.stroke = '#FFFFFF';
        if (t.strokeOn && !(t.strokeWidth > 0)) t.strokeWidth = 0.02;
      }), { disabled: dis })));
      if (sOn) out.push(row('枠線の太さ', numberInput(r1((l.strokeWidth || 0) * U), (v) => set((t) => { t.strokeWidth = v / U; }), { step: 0.5, min: 0, disabled: dis }), unitSpan('px')));
      return out;
    }
    const isLine = isStrokeOnlyShape(l.shape);
    if (!text && !isLine && l.shape !== 'background') {
      const fOn = l.fillOn ?? !!l.fill;
      const sOn = l.strokeOn ?? !!l.stroke;
      const mode = fOn && sOn ? 'both' : sOn ? 'stroke' : 'fill';
      out.push(row('塗り／枠線', selectInput([['fill', '塗りつぶしのみ'], ['stroke', '枠線のみ'], ['both', '塗りつぶし＋枠線']], mode, (v) => set((t) => {
        t.fillOn = v !== 'stroke';
        t.strokeOn = v !== 'fill';
        if (t.fillOn && !t.fill) t.fill = '#FFFFFF';
        if (t.strokeOn && !t.stroke) t.stroke = '#000000';
        if (t.strokeOn && !(t.strokeWidth > 0)) t.strokeWidth = 0.01;
      }), { disabled: dis })));
    }
    if (text) {
      out.push(row('文字色', colorInput(l.fill, (v) => set((t) => { t.fill = v; t.fillOn = true; }, `fill-${l.id}`), { disabled: dis })));
      out.push(row('縁取り', checkInput(l.strokeOn ?? !!l.stroke, (v) => set((t) => { t.strokeOn = v; if (!t.stroke) t.stroke = '#000000'; if (!(t.strokeWidth > 0)) t.strokeWidth = 0.008; }), 'あり', { disabled: dis }),
        colorInput(l.stroke, (v) => set((t) => { t.stroke = v; }, `stroke-${l.id}`), { disabled: dis }),
        numberInput(r1((l.strokeWidth || 0) * U), (v) => set((t) => { t.strokeWidth = v / U; }), { step: 0.5, min: 0, disabled: dis }), unitSpan('px')));
      return out;
    }
    const fOn = l.fillOn ?? !!l.fill;
    const sOn = l.strokeOn ?? !!l.stroke;
    if (fOn && !isLine) out.push(row('塗りつぶし色', colorInput(l.fill, (v) => set((t) => { t.fill = v; }, `fill-${l.id}`), { disabled: dis })));
    if ((sOn || isLine) && l.shape !== 'background') {
      out.push(row(isLine ? '線の色' : '枠線色', colorInput(l.stroke, (v) => set((t) => { t.stroke = v; t.strokeOn = true; }, `stroke-${l.id}`), { disabled: dis })));
      out.push(row(isLine ? '線の太さ' : '枠線の太さ', numberInput(r1((l.strokeWidth || 0) * U), (v) => set((t) => { t.strokeWidth = v / U; }), { step: 0.5, min: 0, disabled: dis }), unitSpan('px')));
      out.push(row('端の形', selectInput([['round', 'Round'], ['butt', 'Butt'], ['square', 'Square']], l.lineCap || 'round', (v) => set((t) => { t.lineCap = v; }), { disabled: dis })));
      if (!isLine) out.push(row('角の形', selectInput([['round', 'Round'], ['miter', 'Miter'], ['bevel', 'Bevel']], l.lineJoin || 'round', (v) => set((t) => { t.lineJoin = v; }), { disabled: dis })));
    }
    return out;
  }

  function renderShapeProps(l, set, dis, o) {
    const U = Math.min(o.width, o.height);
    props.append(el('h4', { class: 'sub-label' }, `図形：${shapeLabel(l.shape)}`));
    if (l.shape !== 'background') {
      const kinds = SHAPE_KINDS.filter((k) => k.id !== 'background').map((k) => [k.id, k.label]);
      props.append(row('図形の種類', selectInput(kinds, l.shape, (v) => set((t, p) => changeShapeKind(t, v, p.output)), { disabled: dis })));
    }
    if (l.shape === 'line') {
      props.append(row('長さ', numberInput(Math.round(l.w * U), (v) => set((t) => { t.w = Math.max(v, 0) / U; }), { min: 0, disabled: dis }), unitSpan('px')));
    } else if (PATH_SHAPES.includes(l.shape)) {
      props.append(row('大きさ', numberInput(Math.round(l.w * U), (v) => set((t) => { t.w = Math.max(v, 0) / U; }), { min: 0, disabled: dis }), unitSpan('px')));
    } else if (l.shape !== 'background') {
      if (canStretch(l)) {
        props.append(row('大きさ',
          el('span', { class: 'mini' }, '幅'), numberInput(Math.round(l.w * o.width), (v) => set((t) => { t.w = Math.max(v, 0) / o.width; }), { min: 0, disabled: dis }),
          el('span', { class: 'mini' }, '高さ'), numberInput(Math.round(l.h * o.height), (v) => set((t) => { t.h = Math.max(v, 0) / o.height; }), { min: 0, disabled: dis }),
          unitSpan('px')));
      } else {
        props.append(row(l.shape === 'circle' ? '直径' : '大きさ', numberInput(Math.round(l.w * U), (v) => set((t) => { t.w = Math.max(v, 0) / U; }), { min: 0, disabled: dis }), unitSpan('px')));
      }
    }
    if (l.shape === 'polygon') props.append(row('頂点数', numberInput(l.sides || 6, (v) => set((t) => { t.sides = Math.min(Math.max(Math.round(v), 3), 24); }), { min: 3, max: 24, disabled: dis })));
    if (l.shape === 'rect') {
      const maxR = Math.min(canStretch(l) ? l.w * o.width : l.w * U, canStretch(l) ? l.h * o.height : l.w * U) / 2;
      props.append(row('角丸', numberInput(r1((l.radius || 0) * U), (v) => set((t) => { t.radius = Math.min(Math.max(v, 0), maxR) / U; }), { min: 0, max: Math.floor(maxR), step: 1, disabled: dis }), unitSpan('px')));
    }
    paintRows(l, set, dis, o).forEach((r) => props.append(r));
  }

  function renderTextProps(l, set, dis, o) {
    const U = Math.min(o.width, o.height);
    props.append(el('h4', { class: 'sub-label' }, 'テキスト'));
    const ta = el('textarea', { rows: 3, disabled: dis }, l.text);
    ta.addEventListener('input', () => set((t) => {
      t.text = ta.value;
      const n = ta.value.split('\n').length;
      const last = t.lineSizes[t.lineSizes.length - 1] ?? 0.1;
      while (t.lineSizes.length < n) t.lineSizes.push(last);
      t.lineSizes.length = n;
    }, `text-${l.id}`));
    props.append(row('文字', ta));

    const fontCtrls = [];
    if (fontFamilies.length) {
      const fams = fontFamilies.includes(l.fontFamily) ? fontFamilies : [l.fontFamily, ...fontFamilies];
      const sel = selectInput(fams.map((f) => [f, f]), l.fontFamily, (v) => set((t) => { t.fontFamily = v; }), { disabled: dis });
      sel.classList.add('font-select');
      [...sel.options].forEach((o) => { o.style.fontFamily = `"${o.value}"`; });
      fontCtrls.push(sel);
    } else {
      const fontInput = el('input', { type: 'text', value: l.fontFamily, disabled: dis, placeholder: 'フォント名' });
      fontInput.addEventListener('change', () => set((t) => { t.fontFamily = fontInput.value.trim() || 'sans-serif'; }));
      fontCtrls.push(fontInput);
    }
    const loadBtn = el('button', { class: 'btn small', disabled: dis, title: 'PCに入っているフォントの一覧を読み込みます（初回は許可を求められます）' }, fontFamilies.length ? '再読み込み' : 'PCのフォント');
    loadBtn.addEventListener('click', loadLocalFonts);
    props.append(row('フォント', ...fontCtrls, loadBtn));
    props.append(row('太さ', selectInput([['normal', '標準'], ['bold', '太字']], l.fontWeight || 'normal', (v) => set((t) => { t.fontWeight = v; }), { disabled: dis })));
    props.append(row('行揃え', selectInput([['left', '左揃え'], ['center', '中央'], ['right', '右揃え']], l.align || 'center', (v) => set((t) => { t.align = v; }), { disabled: dis })));
    const lines = String(l.text).split('\n');
    const sizes = el('div', { class: 'line-sizes' });
    lines.forEach((line, i) => {
      sizes.append(el('div', { class: 'line-size' }, [
        el('span', { class: 'mini', title: line }, `${i + 1}行目`),
        numberInput(Math.round((l.lineSizes[i] ?? 0.1) * U), (v) => set((t) => { t.lineSizes[i] = Math.max(v, 1) / U; }), { min: 1, disabled: dis }),
        unitSpan('px'),
        el('span', { class: 'line-preview' }, line || '（空行）'),
      ]));
    });
    props.append(row('文字サイズ', sizes));
    props.append(row('行間', numberInput(l.lineHeight || 1.25, (v) => set((t) => { t.lineHeight = Math.min(Math.max(v, 0.5), 4); }), { step: 0.05, min: 0.5, max: 4, disabled: dis }), unitSpan('倍')));
    paintRows(l, set, dis, o, { text: true }).forEach((r) => props.append(r));
  }

  function renderImageProps(l, set, dis, o) {
    const U = Math.min(o.width, o.height);
    props.append(el('h4', { class: 'sub-label' }, '画像'));
    props.append(row('幅', numberInput(Math.round(l.w * U), (v) => set((t) => { t.w = Math.max(v, 1) / U; }), { min: 1, disabled: dis }), unitSpan('px'),
      el('span', { class: 'hint inline' }, `元画像 ${l.natW}×${l.natH}`)));
    props.append(row('反転',
      checkInput(!!l.flipX, (v) => set((t) => { t.flipX = v; }), '左右', { disabled: dis }),
      checkInput(!!l.flipY, (v) => set((t) => { t.flipY = v; }), '上下', { disabled: dis })));
    const replace = el('button', { class: 'btn small', disabled: dis }, '画像を差し替え…');
    replace.addEventListener('click', () => {
      const f = el('input', { type: 'file', accept: 'image/gif,image/jpeg,image/png,image/webp' });
      f.addEventListener('change', async () => {
        try {
          const info = await readImageFile(f.files[0]);
          set((t) => { t.src = info.src; t.natW = info.natW; t.natH = info.natH; });
        } catch (err) { showEditMessage(err.message, true); }
      });
      f.click();
    });
    props.append(row('', replace));
  }

  function renderBulkProps(sel, project) {
    const o = project.output;
    const U = Math.min(o.width, o.height);
    const ids = sel.filter((l) => !l.locked).map((l) => l.id);
    props.append(el('p', { class: 'hint' }, `${sel.length} 個のレイヤーを選択中。変更した項目をまとめて反映します（空欄は値がバラバラの項目）。プレビュー上でドラッグするとまとめて移動できます。`));
    const same = (fn) => { const v = sel.map(fn); return v.every((x) => x === v[0]) ? v[0] : ''; };
    const op = same((l) => Math.round(l.opacity * 100));
    props.append(row('不透明度', numberInput(op, (v) => editLayers(ids, (t) => { t.opacity = Math.min(Math.max(v, 0), 100) / 100; }), { min: 0, max: 100, placeholder: '—' }), unitSpan('%')));
    const rot = same((l) => r1(l.rotation || 0));
    props.append(row('回転', numberInput(rot, (v) => editLayers(ids, (t) => { if (!(t.type === 'shape' && t.shape === 'background')) t.rotation = v; }), { placeholder: '—' }), unitSpan('°')));
    const sc = same((l) => Math.round((l.scale ?? 1) * 100));
    props.append(row('拡大率', numberInput(sc, (v) => editLayers(ids, (t) => { t.scale = Math.max(v, 0) / 100; }), { min: 0, placeholder: '—' }), unitSpan('%')));
    const hasFill = sel.filter((l) => (l.type === 'shape' || l.type === 'text') && !isMask(l));
    if (hasFill.length) {
      props.append(row('塗り色・文字色', colorInput(same((l) => l.fill) || '#888888', (v) => editLayers(hasFill.filter((l) => !l.locked).map((l) => l.id), (t) => { t.fill = v; t.fillOn = true; }, `bulk-fill-${ids.join()}`))));
      props.append(row('枠線色・縁取り色', colorInput(same((l) => l.stroke) || '#888888', (v) => editLayers(hasFill.filter((l) => !l.locked).map((l) => l.id), (t) => { t.stroke = v; }, `bulk-stroke-${ids.join()}`))));
      const sw = same((l) => r1((l.strokeWidth || 0) * U));
      props.append(row('枠線の太さ', numberInput(sw, (v) => editLayers(hasFill.filter((l) => !l.locked).map((l) => l.id), (t) => { t.strokeWidth = Math.max(v, 0) / U; }), { step: 0.5, min: 0, placeholder: '—' }), unitSpan('px')));
    }
    const clipVals = sel.filter((l) => !isMask(l)).map((l) => !!l.clip);
    if (clipVals.length) {
      props.append(row('クリッピング',
        el('button', { class: 'btn small', onclick: () => editLayers(sel.filter((l) => !isMask(l)).map((l) => l.id), (t) => { t.clip = true; }) }, 'すべてON'),
        el('button', { class: 'btn small', onclick: () => editLayers(sel.filter((l) => !isMask(l)).map((l) => l.id), (t) => { t.clip = false; }) }, 'すべてOFF')));
    }
    props.append(row('表示',
      el('button', { class: 'btn small', onclick: () => store.commit((p) => p.layers.forEach((l) => { if (selection.has(l.id)) l.visible = true; })) }, 'すべて表示'),
      el('button', { class: 'btn small', onclick: () => store.commit((p) => p.layers.forEach((l) => { if (selection.has(l.id)) l.visible = false; })) }, 'すべて非表示'),
      el('button', { class: 'btn small', onclick: () => store.commit((p) => p.layers.forEach((l) => { if (selection.has(l.id)) l.locked = !l.locked; })) }, 'ロック切替')));
  }

  async function loadLocalFonts() {
    if (!('queryLocalFonts' in window)) {
      showEditMessage('このブラウザはPCのフォント一覧の取得に対応していません。フォント名を直接入力してください。', true);
      return;
    }
    try {
      const fonts = await window.queryLocalFonts();
      fontFamilies = [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b, 'ja'));
      showEditMessage(`${fontFamilies.length} 個のフォントを読み込みました。フォント欄の一覧から選べます。`);
      renderProps(P());
      onFontsLoaded?.();
    } catch {
      showEditMessage('フォントへのアクセスが許可されませんでした。フォント名を直接入力してください。', true);
    }
  }

  const animMenu = $('addAnimMenu');
  $('addAnimBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    const sel = selection.selected(P());
    if (sel.length !== 1) return;
    const l = sel[0];
    animMenu.innerHTML = '';
    ANIM_TYPES.filter((a) => (!a.only || a.only(l))
      && (!isGroup(l) || GROUP_ANIMS.includes(a.prop))
      && (!isMask(l) || !MASK_HIDDEN_ANIMS.includes(a.prop))
      && (l.type !== 'image' || !['fill', 'stroke', 'strokeWidth'].includes(a.prop))).forEach((a) => {
      animMenu.append(el('button', { onclick: () => { addAnimation(l.id, a.prop); toggleMenu(animMenu, false); } }, a.label));
    });
    toggleMenu(animMenu);
  });

  function addAnimation(id, prop) {
    const p = P();
    const l = findLayer(p, id);
    const o = p.output;
    const now = Math.min(getTime?.() ?? 0, o.duration);
    const start = r3(Math.min(now, Math.max(o.duration - 0.5, 0)));
    const end = r3(Math.min(start + 1, o.duration));
    let from;
    let to;
    switch (prop) {
      case 'position': from = [l.x, l.y]; to = [l.x + 0.1, l.y]; break;
      case 'scale': from = 0; to = l.scale ?? 1; break;
      case 'rotation': from = l.rotation || 0; to = (l.rotation || 0) + 90; break;
      case 'opacity': from = 0; to = l.opacity ?? 1; break;
      case 'fill': from = l.fill || '#FFFFFF'; to = p.palette.sub.color; break;
      case 'stroke': from = l.stroke || '#000000'; to = p.palette.accent.color; break;
      case 'strokeWidth': from = l.strokeWidth || 0.005; to = (l.strokeWidth || 0.005) * 2; break;
      case 'radius': from = 0; to = 0.05; break;
      case 'w': from = l.w; to = l.w * 1.5; break;
      case 'h': from = l.h; to = l.h * 1.5; break;
      default: from = 0; to = 1;
    }
    editLayers([id], (t) => {
      t.animations.push({ id: newId('a'), prop, start, end, from, to, easing: 'easeInOut', repeat: 'none', timeBase: 'sec' });
      if (prop === 'stroke' || prop === 'strokeWidth') t.strokeOn = true;
    });
  }

  function animValueInputs(l, a, which, o, setAnim, dis) {
    const v = a[which];
    if (a.prop === 'position') {
      return [
        el('span', { class: 'mini' }, 'X'), numberInput(Math.round(v[0] * o.width), (x) => setAnim((t) => { t[which] = [x / o.width, t[which][1]]; }), { disabled: dis }),
        el('span', { class: 'mini' }, 'Y'), numberInput(Math.round(v[1] * o.height), (y) => setAnim((t) => { t[which] = [t[which][0], y / o.height]; }), { disabled: dis }),
        unitSpan('px'),
      ];
    }
    if (a.prop === 'fill' || a.prop === 'stroke') {
      return [colorInput(v, (c) => setAnim((t) => { t[which] = c; }, `anim-${a.id}-${which}`), { disabled: dis })];
    }
    const u = unitsFor(a.prop, l, o) || { k: 1, unit: '', step: 0.01 };
    return [numberInput(r1(v * u.k), (x) => setAnim((t) => { t[which] = x / u.k; }), { step: u.step, disabled: dis }), unitSpan(u.unit)];
  }

  function renderAnims(project) {
    const box = $('animList');
    box.innerHTML = '';
    const sel = selection.selected(project);
    $('addAnimBtn').disabled = sel.length !== 1 || sel[0].locked;
    if (sel.length !== 1) {
      box.append(el('p', { class: 'hint' }, sel.length ? 'アニメーションは1つのレイヤーを選択したときに編集できます。' : 'レイヤーを選択してください。'));
      return;
    }
    const l = sel[0];
    const o = project.output;
    const dis = l.locked;
    if (!l.animations.length) box.append(el('p', { class: 'hint' }, 'アニメーションはありません。'));
    const sorted = [...l.animations].sort((a, b) => a.start - b.start);
    for (const a of sorted) {
      const sec = (v) => (a.timeBase === 'sec' ? v : timeAt(o, v));
      const setAnim = (fn, key) => editLayers([l.id], (t) => { const ta = t.animations.find((x) => x.id === a.id); if (ta) fn(ta, t); }, key);
      const del = el('button', { class: 'btn small danger-text', disabled: dis, title: '削除' }, '削除');
      del.addEventListener('click', () => editLayers([l.id], (t) => { t.animations = t.animations.filter((x) => x.id !== a.id); }));
      const card = el('div', { class: 'anim-card' }, [
        el('div', { class: 'anim-head' }, [el('strong', {}, PROP_LABEL[a.prop] || a.prop), del]),
        row('時間',
          numberInput(r3(sec(a.start)), (v) => setAnim((t) => { t.start = Math.max(0, v); }), { step: 0.05, min: 0, disabled: dis }),
          el('span', { class: 'mini' }, '〜'),
          numberInput(r3(sec(a.end)), (v) => setAnim((t) => { t.end = Math.max(0, v); }), { step: 0.05, min: 0, disabled: dis }),
          unitSpan('秒')),
        row('開始値', ...animValueInputs(l, a, 'from', o, setAnim, dis)),
        row('終了値', ...animValueInputs(l, a, 'to', o, setAnim, dis)),
        row('イージング', selectInput(EASING_OPTIONS, a.easing, (v) => setAnim((t) => { t.easing = v; }), { disabled: dis })),
        row('繰り返し', selectInput(REPEAT_OPTIONS, a.repeat || 'none', (v) => setAnim((t) => { t.repeat = v; }), { disabled: dis })),
      ]);
      box.append(card);
    }
  }

  function renderExportSections(project) {
    const box = $('exportSectionRows');
    box.innerHTML = '';
    const ranges = sectionRanges(project);
    const keep = project.edit.exportSections;
    const keptCount = SECTION_KEYS.filter((k) => ranges[k] && keep[k] !== false).length;
    for (const k of SECTION_KEYS) {
      const r = ranges[k];
      const len = r ? r[1] - r[0] : 0;
      const on = keep[k] !== false;
      const c = checkInput(on && !!r, (v) => store.commit((p) => { p.edit.exportSections[k] = v; }), `${SECTION_LABEL[k]}（${len.toFixed(2)} 秒）`,
        { disabled: !r || (on && keptCount <= 1) });
      box.append(c);
    }
    const total = SECTION_KEYS.reduce((s, k) => s + (ranges[k] && keep[k] !== false ? ranges[k][1] - ranges[k][0] : 0), 0);
    box.append(el('p', { class: 'summary small' }, `書き出す長さ：${total.toFixed(2)} 秒`));
  }

  function keepScroll(fn) {
    const panel = props.closest('.panel');
    const top = panel ? panel.scrollTop : 0;
    const inner = [...props.querySelectorAll('.mask-targets')].map((x) => x.scrollTop);
    const h = props.offsetHeight;
    props.style.minHeight = `${h}px`;
    fn();
    props.style.minHeight = '';
    props.querySelectorAll('.mask-targets').forEach((x, i) => { x.scrollTop = inner[i] || 0; });
    if (panel) panel.scrollTop = top;
  }

  function refresh(project) {
    selection.prune(project);
    renderList(project);
    const active = document.activeElement;
    const typing = active && (props.contains(active) || $('animList').contains(active)) && active.matches('input[type=text], input[type=number], textarea, input[type=color]');
    if (!typing) keepScroll(() => { renderProps(project); renderAnims(project); });
    renderExportSections(project);
    $('undoBtn').disabled = !store.undoStack.length;
    $('redoBtn').disabled = !store.redoStack.length;
  }
  props.addEventListener('focusout', () => setTimeout(() => {
    if (!props.contains(document.activeElement)) keepScroll(() => { renderProps(P()); renderAnims(P()); });
  }, 0));
  selection.subscribe(() => refresh(P()));

  return { refresh, addImageFiles };
}
