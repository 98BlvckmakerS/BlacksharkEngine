// Generic node-graph canvas used by the visual script, behaviour tree and anim graph editors.
// Modes:
//   flow  — left-to-right pins (visual scripts). Ports: data-port="in:<pin>" / "out:<pin>".
//   tree  — top-to-bottom (behaviour trees). Ports: "in" at the top, "out" at the bottom.
//   state — boxes joined by arrows (anim graph). Drag from the "out" handle onto another node.
// Mouse: left-drag empty = box select, right/middle-drag = pan, wheel = zoom, right-click = menu.

const SVGNS = 'http://www.w3.org/2000/svg';

export class GraphCanvas {
  constructor(host, opts) {
    this.host = host; this.o = opts; this.mode = opts.mode || 'flow';
    this.nodes = []; this.links = [];
    this.sel = new Set(); this.selLink = -1;
    this.pan = { x: 40, y: 40 }; this.zoom = 1;
    host.classList.add('gc', 'gc-' + this.mode);
    host.tabIndex = 0;
    this.world = document.createElement('div'); this.world.className = 'gc-world';
    this.svg = document.createElementNS(SVGNS, 'svg'); this.svg.classList.add('gc-wires');
    this.svg.innerHTML = '<defs><marker id="gc-arrow-' + this.mode + '" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker></defs>';
    this.wireLayer = document.createElementNS(SVGNS, 'g'); this.svg.append(this.wireLayer);
    this.temp = document.createElementNS(SVGNS, 'path'); this.temp.classList.add('gc-temp'); this.svg.append(this.temp);
    this.marquee = document.createElement('div'); this.marquee.className = 'gc-marquee hidden';
    this.world.append(this.svg);
    host.append(this.world, this.marquee);
    this.nodeEls = new Map();
    this._bind();
    this._apply();
  }

  setData(nodes, links) { this.nodes = nodes; this.links = links; this.render(); }

  // ---------- coordinates ----------
  _apply() {
    this.world.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`;
    this.host.style.backgroundPosition = `${this.pan.x}px ${this.pan.y}px`;
    this.host.style.backgroundSize = `${24 * this.zoom}px ${24 * this.zoom}px`;
  }
  toWorld(cx, cy) { const r = this.host.getBoundingClientRect(); return { x: (cx - r.left - this.pan.x) / this.zoom, y: (cy - r.top - this.pan.y) / this.zoom }; }
  center() { const r = this.host.getBoundingClientRect(); return this.toWorld(r.left + r.width / 2, r.top + r.height / 2); }
  _portPos(el, side) {
    const r = el.getBoundingClientRect();
    const x = side === 'left' ? r.left : side === 'right' ? r.right : r.left + r.width / 2;
    const y = side === 'top' ? r.top : side === 'bottom' ? r.bottom : r.top + r.height / 2;
    return this.toWorld(x, y);
  }

  frame() {
    if (!this.nodes.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of this.nodes) {
      const el = this.nodeEls.get(n.id); const w = el?.offsetWidth || 160, h = el?.offsetHeight || 60;
      x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + w); y1 = Math.max(y1, n.y + h);
    }
    const r = this.host.getBoundingClientRect();
    this.zoom = Math.max(0.3, Math.min(1.2, Math.min((r.width - 80) / (x1 - x0 || 1), (r.height - 80) / (y1 - y0 || 1))));
    this.pan.x = (r.width - (x1 - x0) * this.zoom) / 2 - x0 * this.zoom;
    this.pan.y = (r.height - (y1 - y0) * this.zoom) / 2 - y0 * this.zoom;
    this._apply();
  }

  // ---------- rendering ----------
  render() {
    for (const el of this.nodeEls.values()) el.remove();
    this.nodeEls.clear();
    for (const n of this.nodes) {
      const el = document.createElement('div');
      el.className = 'gn';
      el.dataset.node = n.id;
      this.o.renderNode(n, el);
      el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
      if (this.sel.has(n.id)) el.classList.add('selected');
      this.world.append(el);
      this.nodeEls.set(n.id, el);
    }
    this.redrawLinks();
  }
  refreshNode(id) {
    const n = this.nodes.find((x) => x.id === id), old = this.nodeEls.get(id);
    if (!n || !old) return this.render();
    const el = document.createElement('div');
    el.className = old.className; el.dataset.node = id;
    this.o.renderNode(n, el);
    el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
    old.replaceWith(el); this.nodeEls.set(id, el);
    this.redrawLinks();
  }
  setNodeClass(id, cls, on) { this.nodeEls.get(id)?.classList.toggle(cls, on); }
  setStatus(map) { // id -> status class or null
    for (const [id, el] of this.nodeEls) {
      const s = map.get(id) || '';
      if (el.dataset.status !== s) { el.dataset.status = s; }
    }
    this.wireLayer.querySelectorAll('[data-to]').forEach((p) => p.classList.toggle('live', !!map.get(p.dataset.to) && !!map.get(p.dataset.from)));
  }

  _port(nodeId, port) { return this.nodeEls.get(nodeId)?.querySelector(`[data-port="${CSS.escape(port)}"]`); }

  _endpoints(l) {
    if (this.mode === 'state') {
      const a = this.nodeEls.get(l.from[0]), b = this.nodeEls.get(l.to[0]);
      if (!a || !b) return null;
      const c = (el) => this._portPos(el, 'center');
      return { a: c(a), b: c(b), aEl: a, bEl: b };
    }
    // flow links store bare pin names; their port elements are tagged "out:<pin>" / "in:<pin>"
    const fromPort = this.mode === 'flow' ? 'out:' + l.from[1] : l.from[1];
    const toPort = this.mode === 'flow' ? 'in:' + l.to[1] : l.to[1];
    const fp = this._port(l.from[0], fromPort), tp = this._port(l.to[0], toPort);
    if (!fp || !tp) return null;
    return { a: this._portPos(fp, 'center'), b: this._portPos(tp, 'center') };
  }
  _path(a, b) {
    if (this.mode === 'tree') { const dy = Math.max(30, Math.abs(b.y - a.y) / 2); return `M${a.x},${a.y} C${a.x},${a.y + dy} ${b.x},${b.y - dy} ${b.x},${b.y}`; }
    const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
    return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
  }
  redrawLinks() {
    this.wireLayer.innerHTML = '';
    this.links.forEach((l, i) => {
      const e = this._endpoints(l);
      if (!e) return;
      let d;
      if (this.mode === 'state') {
        // straight arrow, offset sideways when there is a link back the other way
        const back = this.links.some((m) => m.from[0] === l.to[0] && m.to[0] === l.from[0]);
        const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, len = Math.hypot(dx, dy) || 1;
        const ox = back ? (-dy / len) * 9 : 0, oy = back ? (dx / len) * 9 : 0;
        const clip = (el, p, q) => { // shorten to the box edge
          const w = el.offsetWidth / 2 + 6, h = el.offsetHeight / 2 + 6;
          const t = Math.min(w / Math.abs(q.x - p.x || 1e-6), h / Math.abs(q.y - p.y || 1e-6), 1);
          return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
        };
        const a = clip(e.aEl, { x: e.a.x + ox, y: e.a.y + oy }, { x: e.b.x + ox, y: e.b.y + oy });
        const b = clip(e.bEl, { x: e.b.x + ox, y: e.b.y + oy }, { x: e.a.x + ox, y: e.a.y + oy });
        d = `M${a.x},${a.y} L${(a.x + b.x) / 2},${(a.y + b.y) / 2} L${b.x},${b.y}`;
      } else d = this._path(e.a, e.b);
      const hit = document.createElementNS(SVGNS, 'path');
      hit.setAttribute('d', d); hit.classList.add('gc-hit');
      const p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', d); p.classList.add('gc-wire');
      p.dataset.from = l.from[0]; p.dataset.to = l.to[0];
      const color = this.o.linkColor?.(l);
      if (color) p.style.stroke = color;
      if (this.mode === 'state') p.setAttribute('marker-mid', `url(#gc-arrow-${this.mode})`);
      if (i === this.selLink) p.classList.add('selected');
      const pick = (ev) => { ev.stopPropagation(); this.selectLink(i); };
      hit.addEventListener('pointerdown', pick);
      this.wireLayer.append(hit, p);
    });
  }

  select(ids, add = false) {
    if (!add) this.sel.clear();
    for (const id of ids) this.sel.add(id);
    this.selLink = -1;
    for (const [id, el] of this.nodeEls) el.classList.toggle('selected', this.sel.has(id));
    this.redrawLinks();
    this.o.onSelect?.([...this.sel], -1);
  }
  selectLink(i) {
    this.sel.clear(); this.selLink = i;
    for (const el of this.nodeEls.values()) el.classList.remove('selected');
    this.redrawLinks();
    this.o.onSelect?.([], i);
  }

  // ---------- interaction ----------
  _bind() {
    const h = this.host;
    h.addEventListener('wheel', (e) => {
      e.preventDefault();
      const before = this.toWorld(e.clientX, e.clientY);
      this.zoom = Math.max(0.25, Math.min(2, this.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
      const r = h.getBoundingClientRect();
      this.pan.x = e.clientX - r.left - before.x * this.zoom;
      this.pan.y = e.clientY - r.top - before.y * this.zoom;
      this._apply();
    }, { passive: false });
    h.addEventListener('contextmenu', (e) => e.preventDefault());

    h.addEventListener('pointerdown', (e) => {
      if (e.target.closest('input, select, textarea, button, .gn-noDrag')) return;
      h.focus({ preventScroll: true });
      const portEl = e.target.closest('[data-port]');
      const nodeEl = e.target.closest('.gn');
      if (e.button === 0 && portEl && nodeEl) return this._dragWire(e, nodeEl.dataset.node, portEl.dataset.port, portEl);
      if (e.button === 0 && nodeEl) return this._dragNodes(e, nodeEl.dataset.node);
      if (e.button === 0) return this._marqueeDrag(e);
      if (e.button === 1 || e.button === 2) return this._panDrag(e);
    });

    h.addEventListener('keydown', (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); this.o.onDelete?.([...this.sel], this.selLink); }
      else if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); e.stopPropagation(); this.o.onDuplicate?.([...this.sel]); }
      else if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); this.select(this.nodes.map((n) => n.id)); }
      else if (e.key === 'f' || e.key === 'F') this.frame();
    });
  }

  _track(e, move, up) {
    const id = e.pointerId;
    const mv = (ev) => { if (ev.pointerId === id) move(ev); };
    const end = (ev) => { if (ev.pointerId !== id) return; window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); up(ev); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', end);
  }

  _panDrag(e) {
    const sx = e.clientX, sy = e.clientY, px = this.pan.x, py = this.pan.y;
    let moved = false;
    this._track(e, (ev) => {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) moved = true;
      this.pan.x = px + ev.clientX - sx; this.pan.y = py + ev.clientY - sy; this._apply();
    }, (ev) => {
      if (moved || e.button !== 2) return;
      const nodeEl = ev.target.closest?.('.gn');
      if (nodeEl) { if (!this.sel.has(nodeEl.dataset.node)) this.select([nodeEl.dataset.node]); this.o.onNodeMenu?.(ev, nodeEl.dataset.node); }
      else this.o.onBackgroundMenu?.(ev, this.toWorld(ev.clientX, ev.clientY), null);
    });
  }

  _marqueeDrag(e) {
    const s = this.toWorld(e.clientX, e.clientY), r = this.host.getBoundingClientRect();
    const add = e.shiftKey || e.ctrlKey;
    let moved = false;
    this._track(e, (ev) => {
      moved = true;
      const x0 = Math.min(e.clientX, ev.clientX) - r.left, y0 = Math.min(e.clientY, ev.clientY) - r.top;
      Object.assign(this.marquee.style, { left: x0 + 'px', top: y0 + 'px', width: Math.abs(ev.clientX - e.clientX) + 'px', height: Math.abs(ev.clientY - e.clientY) + 'px' });
      this.marquee.classList.remove('hidden');
    }, (ev) => {
      this.marquee.classList.add('hidden');
      if (!moved) { this.select([]); return; }
      const t = this.toWorld(ev.clientX, ev.clientY);
      const x0 = Math.min(s.x, t.x), x1 = Math.max(s.x, t.x), y0 = Math.min(s.y, t.y), y1 = Math.max(s.y, t.y);
      const hit = this.nodes.filter((n) => { const el = this.nodeEls.get(n.id); return n.x < x1 && n.x + el.offsetWidth > x0 && n.y < y1 && n.y + el.offsetHeight > y0; }).map((n) => n.id);
      this.select(hit, add);
    });
  }

  _dragNodes(e, id) {
    if (e.shiftKey || e.ctrlKey) { this.sel.has(id) ? this.sel.delete(id) : this.sel.add(id); this.select([...this.sel]); return; }
    if (!this.sel.has(id)) this.select([id]);
    const start = this.toWorld(e.clientX, e.clientY);
    const orig = new Map([...this.sel].map((sid) => { const n = this.nodes.find((x) => x.id === sid); return [sid, { x: n.x, y: n.y }]; }));
    let moved = false;
    this._track(e, (ev) => {
      const p = this.toWorld(ev.clientX, ev.clientY);
      const dx = p.x - start.x, dy = p.y - start.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      for (const [sid, o] of orig) {
        const n = this.nodes.find((x) => x.id === sid);
        n.x = Math.round((o.x + dx) / 8) * 8; n.y = Math.round((o.y + dy) / 8) * 8;
        const el = this.nodeEls.get(sid); el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
      }
      this.redrawLinks();
    }, () => { if (moved) this.o.onMoved?.([...orig.keys()]); });
  }

  _dragWire(e, nodeId, port, portEl) {
    const startSide = this.mode === 'state' ? 'center' : 'center';
    const a = this._portPos(portEl, startSide);
    const fromOut = port.startsWith('out');
    this._track(e, (ev) => {
      const b = this.toWorld(ev.clientX, ev.clientY);
      this.temp.setAttribute('d', this.mode === 'state' ? `M${a.x},${a.y} L${b.x},${b.y}` : fromOut ? this._path(a, b) : this._path(b, a));
      this.temp.style.display = '';
    }, (ev) => {
      this.temp.style.display = 'none';
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const from = { node: nodeId, port };
      if (this.mode === 'state') {
        const t = under?.closest?.('.gn');
        if (t && t.dataset.node !== nodeId) this.o.onConnect?.(from, { node: t.dataset.node, port: 'in' });
        else if (!t || !this.host.contains(t)) this.o.onBackgroundMenu?.(ev, this.toWorld(ev.clientX, ev.clientY), from);
        return;
      }
      const tp = under?.closest?.('[data-port]'), tn = under?.closest?.('.gn');
      if (tp && tn && this.host.contains(tn)) {
        if (tn.dataset.node === nodeId) return;
        this.o.onConnect?.(from, { node: tn.dataset.node, port: tp.dataset.port });
      } else if (tn && (this.mode === 'tree' || this.o.dropOnNode) && tn.dataset.node !== nodeId) {
        this.o.onConnect?.(from, { node: tn.dataset.node, port: fromOut ? 'in' : 'out' });
      } else if (!tn && this.host.contains(under)) {
        this.o.onBackgroundMenu?.(ev, this.toWorld(ev.clientX, ev.clientY), from);
      }
    });
  }
}

// Floating searchable menu (used for "add node").
export function popupMenu(ev, items, { title = '', onPick, search = true } = {}) {
  document.querySelectorAll('.gc-popup').forEach((p) => p.remove());
  const box = document.createElement('div');
  box.className = 'gc-popup';
  const input = document.createElement('input');
  input.placeholder = 'Search…';
  const list = document.createElement('div'); list.className = 'gc-popup-list';
  if (title) { const t = document.createElement('div'); t.className = 'gc-popup-title'; t.textContent = title; box.append(t); }
  if (search) box.append(input);
  box.append(list);
  let active = 0, shown = [];
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    shown = items.filter((it) => !q || (it.label + ' ' + (it.group || '') + ' ' + (it.keywords || '')).toLowerCase().includes(q));
    list.innerHTML = '';
    let group = null;
    shown.forEach((it, i) => {
      if (it.group && it.group !== group) { group = it.group; const g = document.createElement('div'); g.className = 'gc-popup-group'; g.textContent = group; list.append(g); }
      const b = document.createElement('button');
      b.textContent = it.label;
      if (it.hint) b.title = it.hint;
      if (i === active) b.classList.add('active');
      b.addEventListener('click', () => { close(); onPick(it); });
      list.append(b);
    });
  };
  const close = () => { box.remove(); window.removeEventListener('pointerdown', outside, true); };
  const outside = (e) => { if (!box.contains(e.target)) close(); };
  input.addEventListener('input', () => { active = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowDown') { active = Math.min(shown.length - 1, active + 1); draw(); }
    if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); draw(); }
    if (e.key === 'Enter' && shown[active]) { const it = shown[active]; close(); onPick(it); }
  });
  document.body.append(box);
  const x = Math.min(ev.clientX, innerWidth - 270), y = Math.min(ev.clientY, innerHeight - 380);
  box.style.left = x + 'px'; box.style.top = y + 'px';
  draw();
  setTimeout(() => window.addEventListener('pointerdown', outside, true), 0);
  if (search) input.focus();
  return close;
}
