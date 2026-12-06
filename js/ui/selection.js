import { allLayers } from '../tree.js';
export const selection = {
  ids: new Set(),
  anchor: null,
  listeners: new Set(),
  emit() { this.listeners.forEach((fn) => fn()); },
  subscribe(fn) { this.listeners.add(fn); },
  only(id) {
    if (this.ids.size === (id ? 1 : 0) && (!id || this.ids.has(id))) { this.anchor = id; return; }
    this.ids = new Set(id ? [id] : []); this.anchor = id; this.emit();
  },
  set(ids, anchor = this.anchor) { this.ids = new Set(ids); this.anchor = anchor; this.emit(); },
  toggle(id) {
    if (this.ids.has(id)) this.ids.delete(id); else this.ids.add(id);
    this.anchor = id;
    this.emit();
  },
  clear() { this.ids.clear(); this.anchor = null; this.emit(); },
  has(id) { return this.ids.has(id); },
  prune(project) {
    const exist = new Set(allLayers(project).map((l) => l.id));
    let changed = false;
    for (const id of [...this.ids]) if (!exist.has(id)) { this.ids.delete(id); changed = true; }
    if (this.anchor && !exist.has(this.anchor)) this.anchor = null;
    return changed;
  },
  selected(project) { return allLayers(project).filter((l) => this.ids.has(l.id)); },
};
