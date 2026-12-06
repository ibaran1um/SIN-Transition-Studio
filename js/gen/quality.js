import { renderAt, progressAt, transitionPointMs } from '../render.js';
import { sectionTiming } from './generator.js';
import { exportFrames } from '../plan.js';

let cvs = null;

function alphaStats(project, u) {
  const { width, height } = project.output;
  const scale = 480 / Math.max(width, height);
  const W = Math.max(2, Math.round(width * scale));
  const H = Math.max(2, Math.round(height * scale));
  if (!cvs) cvs = document.createElement('canvas');
  cvs.width = W;
  cvs.height = H;
  const ctx = cvs.getContext('2d', { willReadFrequently: true });
  renderAt(ctx, project, u, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  let opaque = 0;
  let clear = 0;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] >= 250) opaque++;
    if (d[i] <= 2) clear++;
  }
  const n = d.length / 4;
  return { opaqueRatio: opaque / n, clearRatio: clear / n };
}

export function checkQuality(project) {
  const T = sectionTiming(project.gen.sections);
  const frames = exportFrames(project);
  const keep = project.edit?.exportSections || {};
  const { fps } = project.output;
  const ms = transitionPointMs(project.output, frames.length);
  const at = (k) => progressAt(project.output, frames[Math.min(Math.max(k, 0), frames.length - 1)] / fps);
  const cut = alphaStats(project, at(Math.floor(frames.length / 2)));
  const first = alphaStats(project, at(0));
  const last = alphaStats(project, at(frames.length - 1));
  return [
    {
      label: `切り替えポイント（${ms} ms）で画面が覆われている`,
      ok: cut.opaqueRatio >= 0.999,
      note: cut.opaqueRatio >= 0.999 ? '' : `覆われている割合 ${(cut.opaqueRatio * 100).toFixed(1)}%。イン・アウトの比率を見直してください。`,
    },
    T.in > 0 && keep.in !== false
      ? { label: '最初のフレームが透明', ok: first.clearRatio >= 0.999 }
      : { label: '最初のフレームが透明', ok: null, note: T.in > 0 ? 'イン区間を書き出しから外しています' : 'イン区間なし（最初から表示）' },
    T.out > 0 && keep.out !== false
      ? { label: '最後のフレームが透明', ok: last.clearRatio >= 0.999, note: last.clearRatio >= 0.999 ? '' : '最後のフレームでまだ図形が残っています' }
      : { label: '最後のフレームが透明', ok: null, note: T.out > 0 ? 'アウト区間を書き出しから外しています' : 'アウト区間なし（最後まで表示）' },
  ];
}
