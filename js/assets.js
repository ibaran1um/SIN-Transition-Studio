import { allLayers } from './tree.js';
const cache = new Map();
let onLoaded = () => {};

export function setImageLoadedHandler(fn) { onLoaded = fn; }

export function getImage(src) {
  if (!src) return null;
  let e = cache.get(src);
  if (!e) {
    const img = new Image();
    e = { img, ready: false, promise: null };
    e.promise = new Promise((resolve) => {
      img.onload = () => { e.ready = true; resolve(img); onLoaded(); };
      img.onerror = () => resolve(null);
    });
    img.src = src;
    cache.set(src, e);
  }
  return e.ready ? e.img : null;
}

export async function preloadImages(project) {
  const srcs = allLayers(project).filter((l) => l.type === 'image' && l.src).map((l) => l.src);
  await Promise.all(srcs.map((s) => { getImage(s); return cache.get(s).promise; }));
}

export const IMAGE_LIMIT_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES = ['image/gif', 'image/jpeg', 'image/png', 'image/webp'];

export async function readImageFile(file) {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error('対応形式は GIF・JPG・PNG・WebP です。');
  if (file.size > IMAGE_LIMIT_BYTES) throw new Error(`画像は5MBまでです（${(file.size / 1024 / 1024).toFixed(1)}MB）。`);
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('画像を読み込めませんでした。'));
    r.readAsDataURL(file);
  });
  let src = dataUrl;
  if (file.type === 'image/gif' || file.type === 'image/webp') {
    const img = await loadImg(dataUrl);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    src = c.toDataURL('image/png');
  }
  const img = await loadImg(src);
  return { src, natW: img.naturalWidth, natH: img.naturalHeight };
}

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('画像を読み込めませんでした。'));
    img.src = src;
  });
}
