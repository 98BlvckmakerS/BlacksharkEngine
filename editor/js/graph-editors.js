// Editors for graph assets: visual scripts (*.vs.json), behaviour trees (*.bt.json), anim graphs (*.anim.json).
// All three share one full-screen window: left = variables/palette, centre = node canvas, right = properties.
import { state, on, el, call, log, toast, getObject, updateObject } from './state.js';
import { GraphCanvas, popupMenu } from './graph-canvas.js';
import { NODES } from '/runtime/visual-script.js';
import { BT_NODES } from '/runtime/behaviour-tree.js';
import { CONDITION_OPS } from '/runtime/anim-graph.js';

let viewport = null;
export function initGraphEditors(vp) { viewport = vp; }

export const GRAPH_KIND = (p) => /\.vs\.json$/i.test(p) ? 'vs' : /\.bt\.json$/i.test(p) ? 'bt' : /\.anim\.json$/i.test(p) ? 'anim' : /\.dialogue\.json$/i.test(p) ? 'dlg' : null;
const KIND_NAME = { vs: 'Visual Script', bt: 'Behaviour Tree', anim: 'Anim Graph', dlg: 'Dialogue' };
const CAT_COLOR = {
  Events: '#c0392b', Flow: '#7f8c8d', Variables: '#8e44ad', Values: '#2c7a7b', Math: '#2f855a', Logic: '#38a169', Vectors: '#d69e2e',
  Objects: '#2b6cb0', Physics: '#dd6b20', Input: '#b83280', Animation: '#6b46c1', AI: '#c05621', Effects: '#d53f8c', UI: '#3182ce', Debug: '#4a5568', Scenes: '#319795',
  Root: '#4a5568', Composite: '#2b6cb0', Decorator: '#6b46c1', Condition: '#2f855a', Action: '#c05621',
};
const PIN_COLOR = { exec: '#ffffff', number: '#7bd389', bool: '#e5534b', string: '#f5a3d8', vector: '#f2c14e', object: '#5aa9e6', any: '#bbbbbb' };
const uid = (p) => p + Math.random().toString(36).slice(2, 8);
const fmtV = (v) => (Array.isArray(v) ? v.join(', ') : v?.isObject3D ? v.name : typeof v === 'object' && v ? JSON.stringify(v) : String(v ?? ''));

// ---------- the window ----------
let current = null;
function shell() {
  let m = document.getElementById('graph-modal');
  if (m) return m;
  m = el('div', { id: 'graph-modal', class: 'modal hidden' },
    el('div', { class: 'modal-card wide-card' },
      el('div', { class: 'modal-head' },
        el('div', { class: 'row-gap' }, el('span', { class: 'ge-kind', id: 'ge-kind' }), el('span', { id: 'ge-title' })),
        el('div', { class: 'row-gap' }, el('span', { id: 'ge-state', class: 'muted' }), el('span', { id: 'ge-extra', class: 'row-gap' }),
          el('button', { class: 'small', id: 'ge-undo', title: 'Ctrl+Z' }, '↶'), el('button', { class: 'small', id: 'ge-redo', title: 'Ctrl+Y' }, '↷'),
          el('button', { class: 'primary small', id: 'ge-save' }, 'Save (Ctrl+S)'), el('button', { class: 'small', id: 'ge-close' }, 'Close'))),
      el('div', { class: 'ge-body', id: 'ge-body' })));
  document.body.append(m);
  m.querySelector('#ge-save').addEventListener('click', () => current?.save());
  m.querySelector('#ge-close').addEventListener('click', () => current?.close());
  m.querySelector('#ge-undo').addEventListener('click', () => current?.undo());
  m.querySelector('#ge-redo').addEventListener('click', () => current?.redo());
  m.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); current?.save(); }
    else if (ctrl && e.key.toLowerCase() === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); e.shiftKey ? current?.redo() : current?.undo(); }
    else if (ctrl && e.key.toLowerCase() === 'y' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); current?.redo(); }
    else if (e.key === 'Escape' && !document.querySelector('.gc-popup')) current?.close();
    e.stopPropagation();
  });
  on('filesChanged', async (files) => {
    if (!current || !files.includes(current.path)) return;
    const text = await call('project:readText', current.path).catch(() => null);
    if (text == null || text === current.savedText) return;
    if (!current.dirty) { current.load(text); toast(`${current.path} changed on disk; reloaded`); }
    else document.getElementById('ge-state').textContent = 'changed on disk!';
  });
  return m;
}

export async function openGraphEditor(path) {
  const kind = GRAPH_KIND(path);
  if (!kind) throw new Error(`${path} is not a graph file`);
  if (current && !current.close()) return null;
  const text = await call('project:readText', path);
  const m = shell();
  const Dlg = kind === 'dlg' ? (await import('./dialogue-editor.js')).DialogueEditor : null;
  const ed = kind === 'vs' ? new VisualScriptEditor(path) : kind === 'bt' ? new BehaviourTreeEditor(path) : Dlg ? new Dlg(path) : new AnimGraphEditor(path);
  current = ed;
  m.classList.remove('hidden');
  document.getElementById('ge-kind').textContent = KIND_NAME[kind];
  document.getElementById('ge-title').textContent = path;
  await ed.mount(document.getElementById('ge-body'));
  ed.load(text);
  setTimeout(() => ed.canvas.frame(), 30);
  return ed;
}
export function currentGraphEditor() { return current; }
export function getViewport() { return viewport; }

// ---------- shared base ----------
export class GraphEditor {
  constructor(path) { this.path = path; this.dirty = false; this.history = []; this.future = []; this.files = []; }
  async mount(body) {
    body.innerHTML = '';
    this.left = el('div', { class: 'ge-left' });
    this.host = el('div', { class: 'ge-canvas' });
    this.right = el('div', { class: 'ge-right' });
    this.hint = el('div', { class: 'ge-hint' }, 'Right-click: add node · drag from a pin to connect · right/middle-drag: pan · wheel: zoom · Del: delete · Ctrl+D: duplicate · F: frame');
    body.append(this.left, el('div', { class: 'ge-center' }, this.host, this.hint), this.right);
    this.files = (await call('project:list', '.').catch(() => [])).map((f) => f.path);
    this.canvas = new GraphCanvas(this.host, this.canvasOptions());
    this.host.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/bs-node')) e.preventDefault(); });
    this.host.addEventListener('drop', (e) => {
      const t = e.dataTransfer.getData('text/bs-node');
      if (!t) return;
      e.preventDefault();
      const p = this.canvas.toWorld(e.clientX, e.clientY);
      this.addNode(t, p.x, p.y);
    });
    clearInterval(this._live);
    this._live = setInterval(() => this.live(), 150);
    const extra = document.getElementById('ge-extra');
    extra.innerHTML = '';
    extra.append(el('button', { class: 'small', title: 'Use this on the object selected in the scene', onclick: () => this.attachToSelected() }, 'Attach to selected object'));
  }
  load(text) {
    this.savedText = text;
    try { this.data = JSON.parse(text); } catch (e) { toast(`${this.path} is not valid JSON: ${e.message}`, true); this.data = this.empty(); }
    this.normalize();
    this.history = []; this.future = [];
    this.setDirty(false);
    this.redraw();
  }
  setDirty(d) { this.dirty = d; document.getElementById('ge-state').textContent = d ? 'unsaved' : 'saved'; }
  snapshot() { return JSON.stringify(this.data); }
  // Call before a change.
  checkpoint() { this.history.push(this.snapshot()); if (this.history.length > 200) this.history.shift(); this.future = []; }
  changed(redraw = true) { this.setDirty(true); if (redraw) this.redraw(); }
  undo() { if (!this.history.length) return; this.future.push(this.snapshot()); this.data = JSON.parse(this.history.pop()); this.normalize(); this.changed(); }
  redo() { if (!this.future.length) return; this.history.push(this.snapshot()); this.data = JSON.parse(this.future.pop()); this.normalize(); this.changed(); }
  async save() {
    this.beforeSave?.();
    const text = JSON.stringify(this.data, null, 2) + '\n';
    try {
      await call('project:writeText', this.path, text);
      this.savedText = text; this.setDirty(false);
      log('info', `Saved ${this.path}`);
      if (state.playing) log('info', 'Graph saved: press Stop and Play to run the new version.');
    } catch (e) { toast(e.message, true); }
  }
  close() {
    if (this.dirty && !confirm(`Close ${this.path} without saving?`)) return false;
    clearInterval(this._live);
    document.getElementById('graph-modal').classList.add('hidden');
    document.querySelectorAll('.gc-popup').forEach((p) => p.remove());
    current = null;
    return true;
  }
  redraw() { this.canvas.setData(this.viewNodes(), this.viewLinks()); this.drawLeft(); this.drawRight(); }
  filesWith(re) { return this.files.filter((f) => re.test(f)); }
  // the running instances of this asset (Play mode)
  instances() {
    const rt = viewport?.runtime;
    if (!rt?.scripts) return [];
    return rt.scripts.filter((s) => s.src === this.path && s.alive).map((s) => s.inst);
  }
  pickInstance(list) {
    const selDef = state.selection && getObject(state.selection);
    return list.find((i) => i.object?.userData.blacksharkId === selDef?.id) || list[0];
  }
  attachToSelected() {
    const def = state.selection && getObject(state.selection);
    if (!def) return toast('Select an object in the scene first', true);
    const scripts = def.scripts || [];
    if (scripts.some((s) => s.src === this.path)) return toast(`Already attached to ${def.name}`);
    updateObject(def.id, { scripts: [...scripts, { src: this.path, params: {} }] });
    toast(`Attached to ${def.name}`);
  }
  usedBy() { return (state.scene?.objects || []).filter((o) => (o.scripts || []).some((s) => s.src === this.path) || o.animation?.graph === this.path); }
}

// small form helpers
export function input(type, value, onChange, attrs = {}) {
  const i = el('input', { type, ...attrs });
  if (type === 'checkbox') { i.checked = !!value; i.addEventListener('change', () => onChange(i.checked)); }
  else { i.value = value ?? ''; i.addEventListener('change', () => onChange(type === 'number' ? (parseFloat(i.value) || 0) : i.value)); }
  i.addEventListener('keydown', (e) => e.stopPropagation());
  return i;
}
export function selectBox(value, options, onChange) {
  const s = el('select', {}, options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; const opt = el('option', { value: v }, l); if (String(v) === String(value ?? '')) opt.selected = true; return opt; }));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}
export function row(label, control) { return el('label', { class: 'ge-row' }, el('span', {}, label), control); }
export function assetPicker(value, files, onChange, placeholder = '') {
  const wrap = el('div', { class: 'ge-asset' });
  const i = input('text', value, onChange, { placeholder, list: '' });
  const id = 'dl' + Math.random().toString(36).slice(2, 7);
  i.setAttribute('list', id);
  wrap.append(i, el('datalist', { id }, files.map((f) => el('option', { value: f }))));
  return wrap;
}

// ==================================================================================
// Visual scripts
// ==================================================================================
const pinCompatible = (a, b) => {
  if (a === 'exec' || b === 'exec') return a === b;
  return a === b || a === 'any' || b === 'any' || b === 'string' || (a === 'number' && b === 'bool') || (a === 'bool' && b === 'number');
};

class VisualScriptEditor extends GraphEditor {
  empty() { return { format: 'blackshark-visual-script', version: 1, variables: [], nodes: [], links: [] }; }
  normalize() { const d = this.data; d.variables ||= []; d.nodes ||= []; d.links ||= []; for (const n of d.nodes) { n.values ||= {}; n.x ??= 0; n.y ??= 0; } }
  viewNodes() { return this.data.nodes; }
  viewLinks() { return this.data.links; }
  linked(id, pin) { return this.data.links.some((l) => l.to[0] === id && l.to[1] === pin); }

  canvasOptions() {
    return {
      mode: 'flow',
      renderNode: (n, root) => this.renderNode(n, root),
      linkColor: (l) => { const src = this.data.nodes.find((n) => n.id === l.from[0]); const pin = NODES[src?.type]?.out.find((p) => p.name === l.from[1]); return PIN_COLOR[pin?.type] || '#bbb'; },
      onSelect: () => this.drawRight(),
      onMoved: () => { this.changed(false); },
      onConnect: (a, b) => this.connect(a, b),
      onDelete: (ids, li) => this.remove(ids, li),
      onDuplicate: (ids) => this.duplicate(ids),
      onBackgroundMenu: (ev, pos, from) => this.addMenu(ev, pos, from),
      onNodeMenu: (ev, id) => popupMenu(ev, [{ label: 'Duplicate', act: 'dup' }, { label: 'Delete', act: 'del' }, { label: 'Disconnect all pins', act: 'cut' }], { search: false, onPick: (it) => {
        const ids = this.canvas.sel.size ? [...this.canvas.sel] : [id];
        if (it.act === 'dup') this.duplicate(ids); else if (it.act === 'del') this.remove(ids, -1);
        else { this.checkpoint(); this.data.links = this.data.links.filter((l) => !ids.includes(l.from[0]) && !ids.includes(l.to[0])); this.changed(); }
      } }),
    };
  }

  renderNode(n, root) {
    const d = NODES[n.type];
    if (!d) { root.classList.add('gn-missing'); root.append(el('div', { class: 'gn-head' }, `Unknown node: ${n.type}`)); return; }
    const kind = d.event ? 'event' : d.pure ? 'pure' : d.comment ? 'comment' : 'exec';
    root.classList.add('gn-' + kind);
    root.style.setProperty('--cat', CAT_COLOR[d.cat] || '#555');
    const title = (n.type === 'var.get' || n.type === 'var.set' || n.type === 'var.add') && n.values?.name ? `${d.title.replace('Variable', '')} ${n.values.name}`.replace(/\s+/g, ' ') : d.title;
    root.append(el('div', { class: 'gn-head', title: d.desc || '' }, title));
    if (d.comment) {
      const ta = el('textarea', { class: 'gn-comment' }, n.values?.text || 'Notes…');
      ta.addEventListener('change', () => { this.checkpoint(); n.values.text = ta.value; this.changed(false); });
      ta.addEventListener('keydown', (e) => e.stopPropagation());
      root.append(ta); return;
    }
    const body = el('div', { class: 'gn-body' });
    const ins = el('div', { class: 'gn-col' }), outs = el('div', { class: 'gn-col out' });
    for (const p of d.in) {
      const r = el('div', { class: 'gn-pin' });
      if (!p.field) r.append(el('span', { class: `gn-port pt-${p.type}`, 'data-port': 'in:' + p.name, style: `--pc:${PIN_COLOR[p.type]}` }));
      if (p.type !== 'exec' || p.name !== 'in') r.append(el('span', { class: 'gn-label' }, p.name));
      if (p.type !== 'exec' && (p.field || !this.linked(n.id, p.name))) r.append(this.inline(n, p));
      ins.append(r);
    }
    for (const p of d.out) {
      const r = el('div', { class: 'gn-pin out' });
      if (!(p.type === 'exec' && p.name === 'then')) r.append(el('span', { class: 'gn-label' }, p.name));
      r.append(el('span', { class: `gn-port pt-${p.type}`, 'data-port': 'out:' + p.name, style: `--pc:${PIN_COLOR[p.type]}` }));
      outs.append(r);
    }
    body.append(ins, outs);
    root.append(body);
  }

  inline(n, p, wide = false) {
    const v = n.values?.[p.name] ?? p.def;
    const set = (val) => { this.checkpoint(); n.values[p.name] = val; this.changed(false); if (p.variable) this.canvas.refreshNode(n.id); };
    let c;
    if (p.variable) c = selectBox(v, [['', '(choose)'], ...this.data.variables.map((x) => x.name)], set);
    else if (p.options) c = selectBox(v, p.options.map(String), (x) => set(typeof p.def === 'number' ? +x : x));
    else if (p.type === 'bool') c = input('checkbox', v === true || v === 'true', set);
    else if (p.type === 'number') c = input('number', v, set, { step: 'any' });
    else if (p.type === 'vector') {
      const arr = Array.isArray(v) ? v : [0, 0, 0];
      c = el('span', { class: 'gn-vec' }, [0, 1, 2].map((i) => input('number', arr[i], (x) => { const a = [...(Array.isArray(n.values[p.name]) ? n.values[p.name] : arr)]; a[i] = x; set(a); }, { step: 'any' })));
    } else if (p.asset) c = assetPicker(v, this.filesWith(p.asset === 'vfx' ? /\.vfx\.json$/ : p.asset === 'audio' ? /\.(mp3|ogg|wav|m4a)$/i : /\.scene\.json$/), set);
    else c = input('text', fmtV(v), set, { placeholder: p.type === 'object' ? 'self' : '' });
    c.classList?.add(wide ? 'ge-wide' : 'gn-inline');
    return c;
  }

  connect(a, b) {
    if (a.port.startsWith('in:')) [a, b] = [b, a];
    if (!a.port.startsWith('out:') || !b.port.startsWith('in:')) return;
    const an = this.data.nodes.find((n) => n.id === a.node), bn = this.data.nodes.find((n) => n.id === b.node);
    const op = NODES[an.type]?.out.find((p) => 'out:' + p.name === a.port), ip = NODES[bn.type]?.in.find((p) => 'in:' + p.name === b.port);
    if (!op || !ip) return;
    if (!pinCompatible(op.type, ip.type)) return toast(`Can't connect ${op.type} to ${ip.type}`, true);
    this.checkpoint();
    const from = [a.node, op.name], to = [b.node, ip.name];
    // data inputs take one link; exec outputs drive one chain
    this.data.links = this.data.links.filter((l) => !(ip.type !== 'exec' && l.to[0] === to[0] && l.to[1] === to[1]) && !(op.type === 'exec' && l.from[0] === from[0] && l.from[1] === from[1]));
    this.data.links.push({ from, to });
    this.changed();
  }

  addNode(type, x, y, from = null) {
    const d = NODES[type];
    if (!d) return null;
    this.checkpoint();
    const n = { id: uid('n'), type, x: Math.round(x), y: Math.round(y), values: {} };
    if (type.startsWith('var.') && !type.includes('Global') && this.data.variables[0]) n.values.name = this.data.variables[0].name;
    this.data.nodes.push(n);
    if (from) {
      const an = this.data.nodes.find((q) => q.id === from.node);
      const isOut = from.port.startsWith('out:');
      const pin = (isOut ? NODES[an.type].out : NODES[an.type].in).find((p) => (isOut ? 'out:' : 'in:') + p.name === from.port);
      const match = (isOut ? d.in : d.out).find((p) => !p.field && (isOut ? pinCompatible(pin.type, p.type) : pinCompatible(p.type, pin.type)));
      if (match) {
        const l = isOut ? { from: [from.node, pin.name], to: [n.id, match.name] } : { from: [n.id, match.name], to: [from.node, pin.name] };
        this.data.links = this.data.links.filter((x) => !(pin.type !== 'exec' && !isOut && x.to[0] === from.node && x.to[1] === pin.name)
          && !(pin.type === 'exec' && isOut && x.from[0] === from.node && x.from[1] === pin.name));
        this.data.links.push(l);
      }
    }
    this.changed();
    this.canvas.select([n.id]);
    return n;
  }

  addMenu(ev, pos, from) {
    let items = Object.values(NODES).map((d) => ({ label: d.title, group: d.cat, type: d.type, hint: d.desc, keywords: d.type }));
    if (from) {
      const an = this.data.nodes.find((q) => q.id === from.node);
      const isOut = from.port.startsWith('out:');
      const pin = (isOut ? NODES[an.type].out : NODES[an.type].in).find((p) => (isOut ? 'out:' : 'in:') + p.name === from.port);
      items = items.filter((it) => { const d = NODES[it.type]; return (isOut ? d.in : d.out).some((p) => !p.field && (isOut ? pinCompatible(pin.type, p.type) : pinCompatible(p.type, pin.type))); });
    }
    items.sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
    popupMenu(ev, items, { title: from ? 'Add connected node' : 'Add node', onPick: (it) => this.addNode(it.type, pos.x, pos.y, from) });
  }

  remove(ids, li) {
    if (!ids.length && li < 0) return;
    this.checkpoint();
    if (ids.length) {
      this.data.nodes = this.data.nodes.filter((n) => !ids.includes(n.id));
      this.data.links = this.data.links.filter((l) => !ids.includes(l.from[0]) && !ids.includes(l.to[0]));
    } else this.data.links.splice(li, 1);
    this.canvas.sel.clear(); this.canvas.selLink = -1;
    this.changed();
  }
  duplicate(ids) {
    if (!ids.length) return;
    this.checkpoint();
    const map = new Map();
    for (const id of ids) { const n = this.data.nodes.find((x) => x.id === id); const c = JSON.parse(JSON.stringify(n)); c.id = uid('n'); c.x += 32; c.y += 32; map.set(id, c.id); this.data.nodes.push(c); }
    for (const l of [...this.data.links]) if (map.has(l.from[0]) && map.has(l.to[0])) this.data.links.push({ from: [map.get(l.from[0]), l.from[1]], to: [map.get(l.to[0]), l.to[1]] });
    this.changed();
    this.canvas.select([...map.values()]);
  }

  drawLeft() {
    const L = this.left; L.innerHTML = '';
    const vars = this.data.variables;
    L.append(el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Variables'),
      el('button', { class: 'small', onclick: () => { this.checkpoint(); let i = vars.length + 1; while (vars.some((v) => v.name === 'var' + i)) i++; vars.push({ name: 'var' + i, type: 'number', value: 0 }); this.changed(); } }, '+ Add')),
    vars.length ? vars.map((v, idx) => el('div', { class: 'ge-var' },
      input('text', v.name, (x) => { const name = x.trim().replace(/\s+/g, '_'); if (!name) return; this.checkpoint(); for (const n of this.data.nodes) if (n.values?.name === v.name && n.type.startsWith('var.') && !n.type.includes('Global')) n.values.name = name; v.name = name; this.changed(); }),
      selectBox(v.type, ['number', 'bool', 'string', 'vector', 'object', 'any'], (t) => { this.checkpoint(); v.type = t; v.value = t === 'number' ? 0 : t === 'bool' ? false : t === 'vector' ? [0, 0, 0] : ''; this.changed(); }),
      v.type === 'bool' ? input('checkbox', v.value, (x) => { this.checkpoint(); v.value = x; this.changed(false); })
        : input(v.type === 'number' ? 'number' : 'text', fmtV(v.value), (x) => { this.checkpoint(); v.value = v.type === 'vector' ? String(x).split(',').map(Number) : x; this.changed(false); }, { step: 'any', title: v.type === 'vector' ? 'x, y, z' : '' }),
      el('button', { class: 'small danger', title: 'Delete variable', onclick: () => { this.checkpoint(); vars.splice(idx, 1); this.changed(); } }, '✕')))
      : el('div', { class: 'muted small-note' }, 'Variables are per object and show up as script params in the Inspector.')));
    // palette
    const search = input('text', '', () => {}, { placeholder: 'Search nodes…' });
    const list = el('div', { class: 'ge-palette' });
    const draw = () => {
      list.innerHTML = '';
      const q = search.value.toLowerCase();
      let group = null;
      for (const d of Object.values(NODES).sort((a, b) => a.cat.localeCompare(b.cat))) {
        if (q && !(d.title + d.cat + d.type).toLowerCase().includes(q)) continue;
        if (d.cat !== group) { group = d.cat; list.append(el('div', { class: 'ge-pal-group', style: `--cat:${CAT_COLOR[group]}` }, group)); }
        const item = el('div', { class: 'ge-pal-item', draggable: 'true', title: d.desc || d.type }, d.title);
        item.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/bs-node', d.type));
        item.addEventListener('dblclick', () => { const c = this.canvas.center(); this.addNode(d.type, c.x - 80, c.y - 30); });
        list.append(item);
      }
    };
    search.addEventListener('input', draw);
    draw();
    L.append(el('div', { class: 'ge-sec grow' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Nodes'), el('span', { class: 'muted' }, 'drag or double-click')), search, list));
  }

  drawRight() {
    const R = this.right; R.innerHTML = '';
    const ids = [...(this.canvas?.sel || [])];
    if (ids.length === 1) {
      const n = this.data.nodes.find((x) => x.id === ids[0]);
      const d = NODES[n?.type];
      if (n && d) {
        R.append(el('h3', {}, d.title), el('div', { class: 'muted' }, d.desc || `${d.cat} node`), el('code', { class: 'muted' }, `${n.type} · ${n.id}`));
        const fields = d.in.filter((p) => p.type !== 'exec');
        if (fields.length) R.append(el('h4', {}, 'Inputs'), ...fields.map((p) => row(p.name + (p.hint ? ` (${p.hint})` : ''), this.linked(n.id, p.name) ? el('span', { class: 'muted' }, 'connected') : this.inline(n, p, true))));
        if (d.out.length) R.append(el('h4', {}, 'Outputs'), el('div', { class: 'muted' }, d.out.map((p) => `${p.name}: ${p.type}`).join(' · ')));
        R.append(el('div', { class: 'row-gap', style: 'margin-top:10px' }, el('button', { class: 'small', onclick: () => this.duplicate(ids) }, 'Duplicate'), el('button', { class: 'small danger', onclick: () => this.remove(ids, -1) }, 'Delete')));
        return;
      }
    }
    if (ids.length > 1) { R.append(el('h3', {}, `${ids.length} nodes`), el('button', { class: 'small danger', onclick: () => this.remove(ids, -1) }, 'Delete')); return; }
    if (this.canvas?.selLink >= 0) {
      const l = this.data.links[this.canvas.selLink];
      R.append(el('h3', {}, 'Connection'), el('div', { class: 'muted' }, `${l.from.join('.')} → ${l.to.join('.')}`), el('button', { class: 'small danger', onclick: () => this.remove([], this.canvas.selLink) }, 'Delete connection'));
      return;
    }
    R.append(el('h3', {}, 'Visual Script'),
      el('p', { class: 'muted' }, 'Start from an event (On Start, On Update, On Key, On Collision…), drag from its white exec pin to add actions. Coloured pins pass values.'),
      el('p', { class: 'muted' }, 'Attach this file to an object like a script (Inspector → Scripts, or drag it onto the object). While playing, nodes that run light up.'),
      el('h4', {}, 'Used by'), this.usedList());
  }
  usedList() { const u = this.usedBy(); return u.length ? el('div', {}, u.map((o) => el('div', {}, '• ' + o.name))) : el('div', { class: 'muted' }, 'No object in this scene yet.'); }

  live() {
    const inst = this.pickInstance(this.instances());
    const map = new Map();
    if (inst?.debug) { const now = performance.now(); for (const [id, t] of inst.debug) if (now - t < 300) map.set(id, 'fired'); }
    this.canvas.setStatus(map);
  }
}

// ==================================================================================
// Behaviour trees
// ==================================================================================
class BehaviourTreeEditor extends GraphEditor {
  empty() { return { format: 'blackshark-behaviour-tree', version: 1, blackboard: [], nodes: [{ id: 'b_root', type: 'root', x: 300, y: 20, children: [] }] }; }
  normalize() {
    const d = this.data; d.blackboard ||= []; d.nodes ||= [];
    if (!d.nodes.some((n) => n.type === 'root')) d.nodes.unshift({ id: 'b_root', type: 'root', x: 300, y: 20, children: [] });
    for (const n of d.nodes) { n.values ||= {}; n.children ||= []; n.x ??= 0; n.y ??= 0; }
  }
  viewNodes() { return this.data.nodes; }
  viewLinks() { const out = []; for (const n of this.data.nodes) for (const c of n.children || []) out.push({ from: [n.id, 'out'], to: [c, 'in'] }); return out; }
  node(id) { return this.data.nodes.find((n) => n.id === id); }
  parentOf(id) { return this.data.nodes.find((n) => n.children?.includes(id)); }
  sortChildren() { for (const n of this.data.nodes) if (n.children?.length > 1) n.children.sort((a, b) => (this.node(a)?.x ?? 0) - (this.node(b)?.x ?? 0)); }
  beforeSave() { this.sortChildren(); }

  canvasOptions() {
    return {
      mode: 'tree',
      renderNode: (n, root) => this.renderNode(n, root),
      onSelect: () => this.drawRight(),
      onMoved: () => { this.sortChildren(); this.changed(); },
      onConnect: (a, b) => this.connect(a, b),
      onDelete: (ids, li) => this.remove(ids, li),
      onDuplicate: (ids) => this.duplicate(ids),
      onBackgroundMenu: (ev, pos, from) => this.addMenu(ev, pos, from),
      onNodeMenu: (ev, id) => popupMenu(ev, [{ label: 'Duplicate', act: 'dup' }, { label: 'Delete', act: 'del' }, { label: 'Detach from parent', act: 'cut' }], { search: false, onPick: (it) => {
        if (it.act === 'dup') this.duplicate([id]); else if (it.act === 'del') this.remove([id], -1);
        else { const p = this.parentOf(id); if (p) { this.checkpoint(); p.children = p.children.filter((c) => c !== id); this.changed(); } }
      } }),
    };
  }

  summary(n, d) {
    const v = n.values || {};
    return d.fields.filter((f) => v[f.name] !== undefined && v[f.name] !== '').slice(0, 4).map((f) => `${f.name}: ${fmtV(v[f.name])}`).join('\n');
  }

  renderNode(n, root) {
    const d = BT_NODES[n.type];
    if (!d) { root.classList.add('gn-missing'); root.append(el('div', { class: 'gn-head' }, `Unknown: ${n.type}`)); return; }
    root.classList.add('gn-bt', 'gn-bt-' + d.cat.toLowerCase());
    root.style.setProperty('--cat', CAT_COLOR[d.cat] || '#555');
    if (n.type !== 'root') root.append(el('span', { class: 'gn-port gn-tport top', 'data-port': 'in' }));
    const p = this.parentOf(n.id);
    const idx = p && p.children.length > 1 ? el('span', { class: 'gn-order' }, String(p.children.indexOf(n.id) + 1)) : '';
    root.append(el('div', { class: 'gn-head', title: d.desc || '' }, idx, el('span', { class: 'gn-cat' }, d.cat), ' ', d.title));
    const s = this.summary(n, d);
    if (s) root.append(el('div', { class: 'gn-sum' }, s));
    if (d.children) root.append(el('span', { class: 'gn-port gn-tport bottom', 'data-port': 'out' }));
  }

  isDescendant(of, id) { const n = this.node(of); return !!n && (n.children || []).some((c) => c === id || this.isDescendant(c, id)); }
  connect(a, b) {
    if (a.port === 'in') [a, b] = [b, a];
    if (a.port !== 'out' || b.port !== 'in') return;
    const parent = this.node(a.node), child = this.node(b.node);
    const pd = BT_NODES[parent?.type];
    if (!parent || !child || !pd?.children || child.type === 'root') return;
    if (a.node === b.node || this.isDescendant(b.node, a.node)) return toast('That would make a loop', true);
    this.checkpoint();
    for (const n of this.data.nodes) n.children = (n.children || []).filter((c) => c !== b.node);
    if (pd.children === 1) parent.children = [b.node]; else parent.children.push(b.node);
    this.sortChildren();
    this.changed();
  }
  addNode(type, x, y, from = null) {
    const d = BT_NODES[type];
    if (!d || type === 'root') return null;
    this.checkpoint();
    const n = { id: uid('b'), type, x: Math.round(x), y: Math.round(y), values: Object.fromEntries(d.fields.map((f) => [f.name, f.def])), children: [] };
    this.data.nodes.push(n);
    if (from) {
      if (from.port === 'out') { const p = this.node(from.node), pd = BT_NODES[p.type]; if (pd.children === 1) p.children = [n.id]; else p.children.push(n.id); }
      else if (d.children) { for (const q of this.data.nodes) q.children = q.children.filter((c) => c !== from.node); n.children = [from.node]; }
      this.sortChildren();
    }
    this.changed();
    this.canvas.select([n.id]);
    return n;
  }
  addMenu(ev, pos, from) {
    let items = Object.values(BT_NODES).filter((d) => d.type !== 'root').map((d) => ({ label: d.title, group: d.cat, type: d.type, hint: d.desc }));
    if (from?.port === 'in') items = items.filter((it) => BT_NODES[it.type].children);
    const order = ['Composite', 'Decorator', 'Condition', 'Action'];
    items.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
    popupMenu(ev, items, { title: 'Add node', onPick: (it) => this.addNode(it.type, pos.x - 70, pos.y - 10, from) });
  }
  remove(ids, li) {
    if (li >= 0 && !ids.length) {
      const l = this.viewLinks()[li]; this.checkpoint();
      const p = this.node(l.from[0]); p.children = p.children.filter((c) => c !== l.to[0]);
      this.canvas.selLink = -1; this.changed(); return;
    }
    ids = ids.filter((id) => this.node(id)?.type !== 'root');
    if (!ids.length) return;
    this.checkpoint();
    this.data.nodes = this.data.nodes.filter((n) => !ids.includes(n.id));
    for (const n of this.data.nodes) n.children = n.children.filter((c) => !ids.includes(c));
    this.canvas.sel.clear();
    this.changed();
  }
  duplicate(ids) {
    ids = ids.filter((id) => this.node(id)?.type !== 'root');
    if (!ids.length) return;
    this.checkpoint();
    const map = new Map(ids.map((id) => [id, uid('b')]));
    for (const id of ids) {
      const c = JSON.parse(JSON.stringify(this.node(id)));
      c.id = map.get(id); c.x += 40; c.y += 40;
      c.children = c.children.filter((k) => map.has(k)).map((k) => map.get(k));
      this.data.nodes.push(c);
    }
    this.changed();
    this.canvas.select([...map.values()]);
  }

  fieldControl(n, f) {
    const v = n.values?.[f.name] ?? f.def;
    const set = (x) => { this.checkpoint(); n.values[f.name] = x; this.changed(false); this.canvas.refreshNode(n.id); };
    if (f.type === 'bool') return input('checkbox', v, set);
    if (f.options) return selectBox(v, f.options, set);
    if (f.type === 'number') return input('number', v, set, { step: 'any' });
    if (f.asset) return assetPicker(v, this.filesWith(f.asset === 'vfx' ? /\.vfx\.json$/ : /\.(mp3|ogg|wav|m4a)$/i), set);
    const keys = this.data.blackboard.map((b) => b.name);
    if (f.name === 'key') return assetPicker(v, keys, set);
    return input('text', v, set);
  }

  drawLeft() {
    const L = this.left; L.innerHTML = '';
    const bb = this.data.blackboard;
    L.append(el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Blackboard'),
      el('button', { class: 'small', onclick: () => { this.checkpoint(); bb.push({ name: 'key' + (bb.length + 1), type: 'string', value: '' }); this.changed(); } }, '+ Add')),
    bb.length ? bb.map((b, i) => el('div', { class: 'ge-var' },
      input('text', b.name, (x) => { this.checkpoint(); b.name = x.trim(); this.changed(); }),
      selectBox(b.type, ['string', 'number', 'bool'], (t) => { this.checkpoint(); b.type = t; this.changed(); }),
      b.type === 'bool' ? input('checkbox', b.value, (x) => { this.checkpoint(); b.value = x; this.changed(false); }) : input(b.type === 'number' ? 'number' : 'text', b.value, (x) => { this.checkpoint(); b.value = x; this.changed(false); }, { step: 'any' }),
      el('button', { class: 'small danger', onclick: () => { this.checkpoint(); bb.splice(i, 1); this.changed(); } }, '✕')))
      : el('div', { class: 'muted small-note' }, 'Memory for this AI. Use "$key" in node fields to read it.'),
    el('div', { class: 'muted small-note' }, 'Each agent gets its own copy. Params in the Inspector override these.')));
    const list = el('div', { class: 'ge-palette' });
    let group = null;
    for (const d of Object.values(BT_NODES)) {
      if (d.type === 'root') continue;
      if (d.cat !== group) { group = d.cat; list.append(el('div', { class: 'ge-pal-group', style: `--cat:${CAT_COLOR[group]}` }, group)); }
      const item = el('div', { class: 'ge-pal-item', draggable: 'true', title: d.desc || '' }, d.title);
      item.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/bs-node', d.type));
      item.addEventListener('dblclick', () => { const c = this.canvas.center(); this.addNode(d.type, c.x - 70, c.y); });
      list.append(item);
    }
    L.append(el('div', { class: 'ge-sec grow' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Nodes'), el('span', { class: 'muted' }, 'drag or double-click')), list));
  }

  drawRight() {
    const R = this.right; R.innerHTML = '';
    const ids = [...(this.canvas?.sel || [])];
    if (ids.length === 1) {
      const n = this.node(ids[0]), d = BT_NODES[n?.type];
      if (n && d) {
        R.append(el('h3', {}, d.title), el('div', { class: 'muted' }, d.desc || `${d.cat}${d.children === 'many' ? ' · runs children left to right' : d.children === 1 ? ' · one child' : ''}`));
        if (d.fields.length) R.append(el('h4', {}, 'Settings'), ...d.fields.map((f) => row(f.name + (f.hint ? ` (${f.hint})` : ''), this.fieldControl(n, f))));
        if (n.type !== 'root') R.append(el('div', { class: 'row-gap', style: 'margin-top:10px' }, el('button', { class: 'small', onclick: () => this.duplicate(ids) }, 'Duplicate'), el('button', { class: 'small danger', onclick: () => this.remove(ids, -1) }, 'Delete')));
        return;
      }
    }
    R.append(el('h3', {}, 'Behaviour Tree'),
      el('p', { class: 'muted' }, 'Runs from Root every frame. Selectors try children left to right until one succeeds; Sequences run children until one fails. Order = left-to-right position.'),
      el('p', { class: 'muted' }, 'Targets can be an object name (Player), a blackboard key ($target) or a point (x,y,z). Attach the file to an enemy like a script. While playing: yellow = running, green = success, red = failure.'),
      el('div', { class: 'muted' }, 'Movement uses the object\'s physics body (Dynamic, lock rotation) or moves it directly. If its anim graph has a "speed" parameter it is set automatically.'),
      el('h4', {}, 'Used by'), VisualScriptEditor.prototype.usedList.call(this));
  }

  live() {
    const inst = this.pickInstance(this.instances());
    this.canvas.setStatus(inst?.debug ? new Map(inst.debug) : new Map());
  }
}

// ==================================================================================
// Anim graphs (state machines)
// ==================================================================================
class AnimGraphEditor extends GraphEditor {
  empty() { return { format: 'blackshark-anim-graph', version: 1, params: [], entry: null, states: [], transitions: [], any: { x: 40, y: 300 } }; }
  normalize() { const d = this.data; d.params ||= []; d.states ||= []; d.transitions ||= []; d.any ||= { x: 40, y: 300 }; if (!d.entry && d.states[0]) d.entry = d.states[0].id; }
  viewNodes() { return [...this.data.states, { id: 'any', name: 'Any State', x: this.data.any.x, y: this.data.any.y, isAny: true }]; }
  viewLinks() { return this.data.transitions.map((t) => ({ from: [t.from, 'out'], to: [t.to, 'in'] })); }
  state(id) { return this.data.states.find((s) => s.id === id); }

  async mount(body) {
    await super.mount(body);
    this.clips = [];
    const used = this.usedBy()[0];
    const model = used?.props?.model || this.data?.previewModel;
    if (model) this.loadClips(model);
  }
  load(text) { super.load(text); if (this.data.previewModel && !this.clips?.length) this.loadClips(this.data.previewModel); }
  async loadClips(model) {
    try { const info = await viewport.modelInfo(model); const def = this.usedBy().find((o) => o.props?.model === model); const extra = []; for (const f of def?.props?.animationFiles || []) { try { extra.push(...(await viewport.modelInfo(f)).clips); } catch { /* skip */ } } this.clips = [...info.clips, ...extra].map((c) => c.name); this.clipModel = model; this.drawLeft(); this.drawRight(); }
    catch (e) { log('warn', `Could not read clips from ${model}: ${e.message}`); }
  }

  canvasOptions() {
    return {
      mode: 'state',
      renderNode: (n, root) => this.renderNode(n, root),
      onSelect: () => this.drawRight(),
      onMoved: (ids) => { if (ids.includes('any')) { const v = this.canvas.nodes.find((x) => x.id === 'any'); this.data.any = { x: v.x, y: v.y }; } this.changed(false); },
      onConnect: (a, b) => this.connect(a.node, b.node),
      onDelete: (ids, li) => this.remove(ids, li),
      onDuplicate: (ids) => this.duplicate(ids),
      onBackgroundMenu: (ev, pos, from) => popupMenu(ev, [{ label: 'New state (one clip)', act: 'clip' }, { label: 'New blend state (blend by a parameter)', act: 'blend' }], { search: false, onPick: (it) => {
        const s = this.addState(it.act, pos.x - 70, pos.y - 25);
        if (from && s) this.connect(from.node, s.id);
      } }),
      onNodeMenu: (ev, id) => id === 'any' ? null : popupMenu(ev, [{ label: 'Set as entry state', act: 'entry' }, { label: 'Duplicate', act: 'dup' }, { label: 'Delete', act: 'del' }], { search: false, onPick: (it) => {
        if (it.act === 'entry') { this.checkpoint(); this.data.entry = id; this.changed(); } else if (it.act === 'dup') this.duplicate([id]); else this.remove([id], -1);
      } }),
    };
  }

  renderNode(n, root) {
    root.classList.add('gn-state');
    if (n.isAny) { root.classList.add('gn-any'); root.append(el('div', { class: 'gn-head' }, 'Any State'), el('div', { class: 'gn-sum' }, 'transitions from here can fire from every state'), el('span', { class: 'gn-handle', 'data-port': 'out', title: 'Drag to a state to add a transition' })); return; }
    if (this.data.entry === n.id) root.classList.add('gn-entry');
    root.append(el('div', { class: 'gn-head' }, this.data.entry === n.id ? el('span', { class: 'gn-badge' }, 'ENTRY') : '', n.name || 'State'));
    root.append(el('div', { class: 'gn-sum' }, n.kind === 'blend' ? `blend by ${n.param || '?'}: ${(n.clips || []).map((c) => `${c.clip}@${c.at}`).join(', ')}` : `${n.clip || '(no clip)'}${n.loop === false ? ' · once' : ''}${n.speed && n.speed !== 1 ? ` · ×${n.speed}` : ''}`));
    root.append(el('span', { class: 'gn-handle', 'data-port': 'out', title: 'Drag to another state to add a transition' }));
  }

  addState(kind, x, y) {
    this.checkpoint();
    const s = kind === 'blend'
      ? { id: uid('s'), name: 'Blend', kind: 'blend', param: this.data.params.find((p) => p.type === 'float')?.name || 'speed', clips: (this.clips || []).slice(0, 2).map((c, i) => ({ clip: c, at: i * 4 })), loop: true, x: Math.round(x), y: Math.round(y) }
      : { id: uid('s'), name: 'State ' + (this.data.states.length + 1), clip: this.clips?.[0] || '', speed: 1, loop: true, x: Math.round(x), y: Math.round(y) };
    this.data.states.push(s);
    if (!this.data.entry) this.data.entry = s.id;
    this.changed();
    this.canvas.select([s.id]);
    return s;
  }
  connect(from, to) {
    if (to === 'any' || from === to) return;
    if (this.data.transitions.some((t) => t.from === from && t.to === to)) return toast('That transition already exists');
    this.checkpoint();
    this.data.transitions.push({ from, to, fade: 0.2, conditions: [] });
    this.changed();
    this.canvas.selectLink(this.data.transitions.length - 1);
  }
  remove(ids, li) {
    if (li >= 0 && !ids.length) { this.checkpoint(); this.data.transitions.splice(li, 1); this.canvas.selLink = -1; this.changed(); return; }
    ids = ids.filter((id) => id !== 'any');
    if (!ids.length) return;
    this.checkpoint();
    this.data.states = this.data.states.filter((s) => !ids.includes(s.id));
    this.data.transitions = this.data.transitions.filter((t) => !ids.includes(t.from) && !ids.includes(t.to));
    if (ids.includes(this.data.entry)) this.data.entry = this.data.states[0]?.id || null;
    this.canvas.sel.clear();
    this.changed();
  }
  duplicate(ids) {
    ids = ids.filter((id) => id !== 'any');
    if (!ids.length) return;
    this.checkpoint();
    const made = [];
    for (const id of ids) { const c = JSON.parse(JSON.stringify(this.state(id))); c.id = uid('s'); c.name += ' copy'; c.x += 40; c.y += 40; this.data.states.push(c); made.push(c.id); }
    this.changed(); this.canvas.select(made);
  }

  clipSelect(value, set) { const opts = [...new Set([...(this.clips || []), ...(value ? [value] : [])])]; return opts.length ? selectBox(value, [['', '(choose clip)'], ...opts], set) : input('text', value, set, { placeholder: 'clip name' }); }

  drawLeft() {
    const L = this.left; L.innerHTML = '';
    const ps = this.data.params;
    L.append(el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Parameters'),
      el('button', { class: 'small', onclick: () => { this.checkpoint(); ps.push({ name: 'param' + (ps.length + 1), type: 'float', value: 0 }); this.changed(); } }, '+ Add')),
    ps.length ? ps.map((p, i) => el('div', { class: 'ge-var' },
      input('text', p.name, (x) => { const name = x.trim(); if (!name) return; this.checkpoint(); for (const t of this.data.transitions) for (const c of t.conditions || []) if (c.param === p.name) c.param = name; for (const s of this.data.states) if (s.param === p.name) s.param = name; p.name = name; this.changed(); }),
      selectBox(p.type, ['float', 'bool', 'trigger'], (t) => { this.checkpoint(); p.type = t; p.value = t === 'float' ? 0 : false; this.changed(); }),
      p.type === 'trigger' ? el('span', { class: 'muted' }, 'trigger') : p.type === 'bool' ? input('checkbox', p.value, (x) => { this.checkpoint(); p.value = x; this.changed(false); }) : input('number', p.value, (x) => { this.checkpoint(); p.value = x; this.changed(false); }, { step: 'any' }),
      el('button', { class: 'small danger', onclick: () => { this.checkpoint(); ps.splice(i, 1); this.changed(); } }, '✕')))
      : el('div', { class: 'muted small-note' }, 'Scripts set these: this.anim.set("speed", 3), this.anim.trigger("jump").')));
    const models = this.filesWith(/\.(glb|gltf|fbx|obj)$/i);
    L.append(el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Clips from model')),
      selectBox(this.clipModel || this.data.previewModel || '', [['', '(choose a model)'], ...models], (m) => { this.data.previewModel = m || undefined; this.setDirty(true); if (m) this.loadClips(m); }),
      el('div', { class: 'ge-cliplist' }, (this.clips || []).length ? this.clips.map((c) => el('div', { class: 'muted' }, '▸ ' + c)) : el('div', { class: 'muted small-note' }, 'Pick the model (or attach this graph to a model first) to choose clips from a list.'))));
  }

  drawRight() {
    const R = this.right; R.innerHTML = '';
    const ids = [...(this.canvas?.sel || [])];
    const set = (obj, k, redraw = true) => (v) => { this.checkpoint(); obj[k] = v; this.changed(false); if (redraw) { this.canvas.render(); this.drawRight(); } };
    if (ids.length === 1 && ids[0] !== 'any') {
      const s = this.state(ids[0]);
      if (!s) return;
      R.append(el('h3', {}, s.kind === 'blend' ? 'Blend state' : 'State'),
        row('Name', input('text', s.name, set(s, 'name'))),
        row('Entry state', input('checkbox', this.data.entry === s.id, (v) => { if (v) { this.checkpoint(); this.data.entry = s.id; this.changed(); } })),
        row('Loop', input('checkbox', s.loop !== false, set(s, 'loop'))),
        row('Speed', input('number', s.speed ?? 1, set(s, 'speed'), { step: 0.05 })));
      if (s.kind === 'blend') {
        R.append(row('Blend by', selectBox(s.param, this.data.params.filter((p) => p.type === 'float').map((p) => p.name), set(s, 'param'))), el('h4', {}, 'Clips (threshold = parameter value)'));
        (s.clips ||= []).forEach((c, i) => R.append(el('div', { class: 'ge-var' }, this.clipSelect(c.clip, (v) => { this.checkpoint(); c.clip = v; this.changed(); }), input('number', c.at, (v) => { this.checkpoint(); c.at = v; this.changed(); }, { step: 'any', title: 'parameter value where this clip is fully on' }), el('button', { class: 'small danger', onclick: () => { this.checkpoint(); s.clips.splice(i, 1); this.changed(); } }, '✕'))));
        R.append(el('button', { class: 'small', onclick: () => { this.checkpoint(); s.clips.push({ clip: this.clips?.[0] || '', at: (s.clips.at(-1)?.at ?? -1) + 1 }); this.changed(); } }, '+ Add clip'));
      } else R.append(row('Clip', this.clipSelect(s.clip, set(s, 'clip'))));
      R.append(el('h4', {}, 'Transitions'), ...this.data.transitions.map((t, i) => (t.from === s.id || t.to === s.id) ? el('div', { class: 'ge-link', onclick: () => this.canvas.selectLink(i) }, `${this.label(t.from)} → ${this.label(t.to)}`) : null).filter(Boolean),
        el('div', { class: 'row-gap', style: 'margin-top:10px' }, el('button', { class: 'small', onclick: () => this.duplicate(ids) }, 'Duplicate'), el('button', { class: 'small danger', onclick: () => this.remove(ids, -1) }, 'Delete')));
      return;
    }
    if (this.canvas?.selLink >= 0) {
      const t = this.data.transitions[this.canvas.selLink];
      if (!t) return;
      const conds = (t.conditions ||= []);
      R.append(el('h3', {}, 'Transition'), el('div', { class: 'muted' }, `${this.label(t.from)} → ${this.label(t.to)}`),
        row('Blend time (s)', input('number', t.fade ?? 0.2, set(t, 'fade', false), { step: 0.05 })),
        row('Wait for exit time', input('checkbox', t.exitTime != null, (v) => { this.checkpoint(); t.exitTime = v ? 0.9 : null; this.changed(); })),
        ...(t.exitTime != null ? [row('Exit at (0–1 of clip)', input('number', t.exitTime, set(t, 'exitTime', false), { step: 0.05, min: 0, max: 1 }))] : []),
        el('h4', {}, 'Conditions (all must be true)'),
        ...conds.map((c, i) => {
          const p = this.data.params.find((x) => x.name === c.param);
          const ops = p?.type === 'trigger' ? ['set'] : p?.type === 'bool' ? ['true', 'false'] : ['>', '<', '>=', '<=', '==', '!='];
          return el('div', { class: 'ge-var' },
            selectBox(c.param, this.data.params.map((x) => x.name), (v) => { this.checkpoint(); c.param = v; const np = this.data.params.find((x) => x.name === v); c.op = np?.type === 'trigger' ? 'set' : np?.type === 'bool' ? 'true' : '>'; this.changed(); }),
            selectBox(c.op, ops.filter((o) => CONDITION_OPS.includes(o)), (v) => { this.checkpoint(); c.op = v; this.changed(); }),
            ['>', '<', '>=', '<=', '==', '!='].includes(c.op) ? input('number', c.value ?? 0, (v) => { this.checkpoint(); c.value = v; this.changed(false); }, { step: 'any' }) : el('span'),
            el('button', { class: 'small danger', onclick: () => { this.checkpoint(); conds.splice(i, 1); this.changed(); } }, '✕'));
        }),
        el('button', { class: 'small', disabled: !this.data.params.length, onclick: () => { const p = this.data.params[0]; this.checkpoint(); conds.push({ param: p.name, op: p.type === 'trigger' ? 'set' : p.type === 'bool' ? 'true' : '>', value: 0 }); this.changed(); } }, '+ Add condition'),
        !conds.length && t.exitTime == null ? el('div', { class: 'muted small-note' }, 'No conditions: fires straight away. Add a condition or exit time.') : '',
        el('div', { style: 'margin-top:10px' }, el('button', { class: 'small danger', onclick: () => this.remove([], this.canvas.selLink) }, 'Delete transition')));
      return;
    }
    R.append(el('h3', {}, 'Anim Graph'),
      el('p', { class: 'muted' }, 'States play clips. Drag from a state\'s right-hand dot to another state to add a transition, then give it conditions on parameters. Right-click empty space to add states.'),
      el('p', { class: 'muted' }, 'Use it on a model: Inspector → Animation → Anim graph. While playing, the active state is highlighted.'),
      el('h4', {}, 'Used by'), VisualScriptEditor.prototype.usedList.call(this));
  }
  label(id) { return id === 'any' ? 'Any State' : this.state(id)?.name || id; }

  attachToSelected() {
    const def = state.selection && getObject(state.selection);
    if (!def || def.type !== 'model') return toast('Select a model in the scene first', true);
    updateObject(def.id, { animation: { graph: this.path } });
    toast(`${def.name} now uses ${this.path}`);
    if (def.props?.model) this.loadClips(def.props.model);
  }
  usedBy() { return (state.scene?.objects || []).filter((o) => o.animation?.graph === this.path); }

  live() {
    const rt = viewport?.runtime;
    const map = new Map();
    for (const c of rt?.controllers || []) if (c.src === this.path && c.current) map.set(c.current.def.id, 'running');
    this.canvas.setStatus(map);
  }
}
