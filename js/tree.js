export function allLayers(project) {
  const out = [];
  for (const l of project.layers) {
    out.push(l);
    if (l.type === 'group') out.push(...l.children);
  }
  return out;
}

export function findById(project, id) {
  for (let i = 0; i < project.layers.length; i++) {
    const l = project.layers[i];
    if (l.id === id) return { layer: l, parent: null, list: project.layers, index: i };
    if (l.type === 'group') {
      const j = l.children.findIndex((c) => c.id === id);
      if (j >= 0) return { layer: l.children[j], parent: l, list: l.children, index: j };
    }
  }
  return null;
}

export const getLayer = (project, id) => findById(project, id)?.layer || null;

export function removeById(project, id) {
  const f = findById(project, id);
  if (!f) return null;
  f.list.splice(f.index, 1);
  return f.layer;
}

export function unlinkMask(project, maskId) {
  for (const l of allLayers(project)) {
    if (l.maskIds?.includes(maskId)) l.maskIds = l.maskIds.filter((m) => m !== maskId);
  }
}

export const isMask = (l) => !!l?.isMask;
export const isGroup = (l) => l?.type === 'group';
