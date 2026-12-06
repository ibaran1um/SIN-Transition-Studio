import {
  Output, BufferTarget, WebMOutputFormat, Mp4OutputFormat, CanvasSource, canEncodeVideo,
} from '../../vendor/mediabunny-1.46.0.min.mjs';
import { GIFEncoder, quantize, applyPalette } from '../../vendor/gifenc-1.0.3.esm.js';
import { zipSync } from '../../vendor/fflate-0.8.3.mjs';
import { renderFrame } from '../render.js';
import { ApngWriter, encodePNG } from './png.js';
import { exportFrames } from '../plan.js';
import { preloadImages } from '../assets.js';
import { FORMATS, MP4_BACKGROUNDS } from '../state.js';

export class ExportCancelled extends Error {}

const gifDelayMs = (i, fps) => (Math.round(((i + 1) * 100) / fps) - Math.round((i * 100) / fps)) * 10;

const tick = () => new Promise((r) => setTimeout(r, 0));

export function buildFilename(project) {
  const o = project.output;
  const fmt = FORMATS.find((f) => f.id === o.format);
  const suffix = o.format === 'png' ? '_png' : '';
  const sec = exportFrames(project).length / o.fps;
  return `transition_${o.width}x${o.height}_${o.fps}fps_${sec.toFixed(2).replace(/0$/, '')}s${suffix}.${fmt.ext}`;
}

export async function exportProject(project, { onProgress = () => {}, signal = { cancelled: false } } = {}) {
  const snapshot = structuredClone(project);
  const { width: W, height: H, fps, format } = snapshot.output;
  await preloadImages(snapshot);
  const plan = exportFrames(snapshot);
  const total = plan.length;
  if (!total) throw new Error('書き出す区間がありません。');
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: format === 'gif' || format === 'apng' || format === 'png' });

  const t0 = performance.now();
  const draw = (i) => renderFrame(ctx, snapshot, plan[i] / fps, W, H);
  const check = () => { if (signal.cancelled) throw new ExportCancelled('キャンセルしました'); };

  let blob;
  if (format === 'webm' || format === 'mp4') {
    const isWebm = format === 'webm';
    const codec = isWebm ? 'vp9' : 'avc';
    const bitrate = 5_000_000;
    const drawVideoFrame = (i) => {
      draw(i);
      if (!isWebm) {
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = (MP4_BACKGROUNDS.find((b) => b.id === snapshot.output.mp4Background) || MP4_BACKGROUNDS[0]).color;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
      }
    };
    const webCodecsOk = typeof VideoEncoder !== 'undefined' && await canEncodeVideo(codec, { width: W, height: H, bitrate }).catch(() => false);
    if (!webCodecsOk) {
      throw new Error(`このブラウザでは ${isWebm ? 'WebM' : 'MP4'} を書き出せません。Chrome 以外のブラウザは未対応・未確認です。Chrome の最新版をお使いください。`);
    } else {
      const output = new Output({
        format: isWebm ? new WebMOutputFormat() : new Mp4OutputFormat(),
        target: new BufferTarget(),
      });
      const source = new CanvasSource(canvas, { codec, bitrate, alpha: isWebm ? 'keep' : 'discard' });
      output.addVideoTrack(source, { frameRate: fps });
      await output.start();
      try {
        for (let i = 0; i < total; i++) {
          check();
          drawVideoFrame(i);
          await source.add(i / fps, 1 / fps);
          onProgress(i + 1, total);
        }
        await output.finalize();
      } catch (e) {
        await output.cancel().catch(() => {});
        throw e;
      }
      blob = new Blob([output.target.buffer], { type: isWebm ? 'video/webm' : 'video/mp4' });
    }
  } else if (format === 'gif') {
    const gif = GIFEncoder();
    for (let i = 0; i < total; i++) {
      check();
      draw(i);
      const { data } = ctx.getImageData(0, 0, W, H);
      const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true, clearAlpha: true, clearAlphaThreshold: 0 });
      const index = applyPalette(data, palette, 'rgba4444');
      const ti = palette.findIndex((p) => p[3] === 0);
      gif.writeFrame(index, W, H, {
        palette, delay: gifDelayMs(i, fps), transparent: ti >= 0, transparentIndex: Math.max(ti, 0), dispose: 2,
      });
      onProgress(i + 1, total);
      await tick();
    }
    gif.finish();
    blob = new Blob([gif.bytes()], { type: 'image/gif' });
  } else if (format === 'apng') {
    const apng = new ApngWriter(W, H, fps);
    for (let i = 0; i < total; i++) {
      check();
      draw(i);
      apng.addFrame(ctx.getImageData(0, 0, W, H).data);
      onProgress(i + 1, total);
      await tick();
    }
    blob = new Blob([apng.finish()], { type: 'image/apng' });
  } else if (format === 'png') {
    const files = {};
    const digits = String(total - 1).length < 4 ? 4 : String(total - 1).length;
    for (let i = 0; i < total; i++) {
      check();
      draw(i);
      files[`frame_${String(i).padStart(digits, '0')}.png`] = [encodePNG(ctx.getImageData(0, 0, W, H).data, W, H), { level: 0 }];
      onProgress(i + 1, total);
      await tick();
    }
    blob = new Blob([zipSync(files)], { type: 'application/zip' });
  } else {
    throw new Error(`未対応の形式です: ${format}`);
  }

  return { blob, filename: buildFilename(snapshot), ms: performance.now() - t0 };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
