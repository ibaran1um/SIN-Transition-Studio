import { sectionTiming } from './gen/generator.js';
import { progressAt } from './render.js';

export const SECTION_KEYS = ['in', 'main', 'out'];

export function sectionOf(T, u) {
  if (T.in > 0 && u < T.inEnd) return 'in';
  if (T.out > 0 && u >= T.outStart) return 'out';
  return 'main';
}

export function sectionRanges(project) {
  const T = sectionTiming(project.gen.sections);
  const { duration, fps } = project.output;
  const n = Math.round(duration * fps);
  const ranges = { in: null, main: null, out: null };
  for (let i = 0; i < n; i++) {
    const k = sectionOf(T, progressAt(project.output, i / fps));
    const r = ranges[k] || (ranges[k] = [i / fps, i / fps]);
    r[1] = (i + 1) / fps;
  }
  return ranges;
}

export function exportFrames(project) {
  const T = sectionTiming(project.gen.sections);
  const keep = project.edit?.exportSections || { in: true, main: true, out: true };
  const { duration, fps } = project.output;
  const n = Math.round(duration * fps);
  const frames = [];
  for (let i = 0; i < n; i++) {
    if (keep[sectionOf(T, progressAt(project.output, i / fps))] !== false) frames.push(i);
  }
  return frames;
}
