// VFX maker: edit *.vfx.json particle effects with a live preview.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { el, call, log, toast, on, state, getObject, addObject } from './state.js';
import { VFXSystem, VFX_PRESETS, VFX_TEXTURES, VFX_SHAPES, EMITTER_DEFAULTS, clearVfxCache, LAYER_TYPES, LAYER_DEFAULTS, layerDefaults } from '/runtime/vfx.js';

let ed = null;
export const isVfx = (p) => /\.vfx\.json$/i.test(p);

function modal() {
  let m = document.getElementById('vfx-modal');
  if (m) return m;
  m = el('div', { id: 'vfx-modal', class: 'modal hidden' },
    el('div', { class: 'modal-card wide-card' },
      el('div', { class: 'modal-head' },
        el('div', { class: 'row-gap' }, el('span', { class: 'ge-kind' }, 'VFX'), el('span', { id: 'vx-title' })),
        el('div', { class: 'row-gap' }, el('span', { id: 'vx-state', class: 'muted' }),
          el('button', { class: 'small', id: 'vx-place', title: 'Add this effect to the open scene' }, 'Place in scene'),
          el('button', { class: 'small', id: 'vx-undo' }, '↶'), el('button', { class: 'small', id: 'vx-redo' }, '↷'),
          el('button', { class: 'primary small', id: 'vx-save' }, 'Save (Ctrl+S)'), el('button', { class: 'small', id: 'vx-close' }, 'Close'))),
      el('div', { class: 'vx-body' },
        el('div', { class: 'ge-left', id: 'vx-left' }),
        el('div', { class: 'vx-center' }, el('canvas', { id: 'vx-canvas' }),
          el('div', { class: 'vx-bar' },
            el('button', { class: 'small', id: 'vx-restart' }, '⟲ Restart'), el('button', { class: 'small', id: 'vx-pause' }, '❚❚ Pause'),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'vx-move' }), 'Move emitter'),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'vx-dark', checked: true }), 'Dark background'),
            el('span', { id: 'vx-count', class: 'muted' }))),
        el('div', { class: 'ge-right', id: 'vx-right' }))));
  document.body.append(m);
  const $ = (id) => m.querySelector('#' + id);
  $('vx-save').addEventListener('click', () => ed?.save());
  $('vx-close').addEventListener('click', () => ed?.close());
  $('vx-undo').addEventListener('click', () => ed?.undo());
  $('vx-redo').addEventListener('click', () => ed?.redo());
  $('vx-restart').addEventListener('click', () => ed?.sys?.restart());
  $('vx-pause').addEventListener('click', () => { if (!ed) return; ed.paused = !ed.paused; $('vx-pause').textContent = ed.paused ? '▶ Resume' : '❚❚ Pause'; });
  $('vx-dark').addEventListener('change', (e) => ed?.setBackground(e.target.checked));
  $('vx-place').addEventListener('click', () => ed?.place());
  m.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); ed?.save(); }
    else if (ctrl && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? ed?.redo() : ed?.undo(); }
    else if (ctrl && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); ed?.redo(); }
    else if (e.key === 'Escape') ed?.close();
    e.stopPropagation();
  });
  on('filesChanged', async (files) => {
    if (!ed || !files.includes(ed.path)) return;
    const text = await call('project:readText', ed.path).catch(() => null);
    if (text == null || text === ed.savedText) return;
    if (!ed.dirty) { ed.load(text); toast(`${ed.path} changed on disk; reloaded`); }
  });
  return m;
}

export async function openVfxEditor(path) {
  if (ed && !ed.close()) return null;
  const text = await call('project:readText', path);
  const m = modal();
  m.classList.remove('hidden');
  m.querySelector('#vx-title').textContent = path;
  ed = new VfxEditor(path, m);
  ed.files = (await call('project:list', '.').catch(() => [])).map((f) => f.path);
  ed.load(text);
  return ed;
}

class VfxEditor {
  constructor(path, m) {
    this.path = path; this.m = m; this.sel = 0; this.dirty = false; this.history = []; this.future = []; this.paused = false;
    const canvas = m.querySelector('#vx-canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
    this.camera.position.set(4, 3, 6);
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.target.set(0, 1, 0); this.orbit.enableDamping = true; this.orbit.update();
    const grid = new THREE.GridHelper(20, 20, 0x555566, 0x2b2b35); this.scene.add(grid);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1));
    this.anchor = new THREE.Group(); this.scene.add(this.anchor);
    const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0xf2c14e, wireframe: true }));
    this.anchor.add(marker);
    this.setBackground(true);
    this.clock = new THREE.Clock();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement);
    const loop = () => { if (this.closed) return; this.raf = requestAnimationFrame(loop); this.frame(); };
    this.raf = requestAnimationFrame(loop);
  }
  setBackground(dark) { this.scene.background = new THREE.Color(dark ? '#101016' : '#8fb8d8'); }
  resize() {
    const c = this.renderer.domElement, p = c.parentElement;
    const w = p.clientWidth, h = p.clientHeight - 36;
    this.renderer.setSize(w, Math.max(50, h), false);
    c.style.width = w + 'px'; c.style.height = Math.max(50, h) + 'px';
    this.camera.aspect = w / Math.max(50, h); this.camera.updateProjectionMatrix();
  }
  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.orbit.update();
    if (this.m.querySelector('#vx-move').checked) { const t = performance.now() / 1000; this.anchor.position.set(Math.cos(t) * 2, 0.5, Math.sin(t) * 2); }
    else this.anchor.position.set(0, 0.5, 0);
    if (this.sys && !this.paused) {
      this.sys.update(dt);
      if (this.sys.finished) { this._wait = (this._wait || 0) + dt; if (this._wait > 0.6) { this._wait = 0; this.sys.restart(); } }
    }
    this.m.querySelector('#vx-count').textContent = this.sys ? `${this.sys.alive} particles · ${this.sys.time.toFixed(1)}s` : '';
    this.renderer.render(this.scene, this.camera);
  }

  load(text) {
    this.savedText = text;
    try { this.data = JSON.parse(text); } catch (e) { toast(`${this.path} is not valid JSON: ${e.message}`, true); this.data = { format: 'blackshark-vfx', version: 1, duration: 2, loop: true, emitters: [] }; }
    this.data.emitters ||= [];
    this.data.layers ||= [];
    this.selKind = 'emitter';
    this.history = []; this.future = [];
    this.setDirty(false);
    this.rebuild(); this.draw();
  }
  setDirty(d) { this.dirty = d; this.m.querySelector('#vx-state').textContent = d ? 'unsaved' : 'saved'; }
  checkpoint() { this.history.push(JSON.stringify(this.data)); if (this.history.length > 200) this.history.shift(); this.future = []; }
  changed(full = false) { this.setDirty(true); this.rebuild(); if (full === 'left') this.drawLeft(); else if (full) this.draw(); }
  undo() { if (!this.history.length) return; this.future.push(JSON.stringify(this.data)); this.data = JSON.parse(this.history.pop()); this.changed(true); }
  redo() { if (!this.future.length) return; this.history.push(JSON.stringify(this.data)); this.data = JSON.parse(this.future.pop()); this.changed(true); }
  rebuild() {
    this.sys?.dispose();
    this.sys = new VFXSystem(this.data, { baseUrl: 'blackshark://project/' });
    this.anchor.add(this.sys.object);
    this.sys.play();
  }
  async save() {
    const text = JSON.stringify(this.data, null, 2) + '\n';
    try { await call('project:writeText', this.path, text); this.savedText = text; this.setDirty(false); clearVfxCache(); log('info', `Saved ${this.path}`); }
    catch (e) { toast(e.message, true); }
  }
  close() {
    if (this.dirty && !confirm(`Close ${this.path} without saving?`)) return false;
    this.closed = true; cancelAnimationFrame(this.raf); this.ro.disconnect();
    this.sys?.dispose(); this.renderer.dispose();
    this.m.classList.add('hidden');
    ed = null;
    return true;
  }
  async place() {
    if (!state.scene) return;
    if (this.dirty) await this.save();
    const sel = state.selection && getObject(state.selection);
    const pos = sel ? [...sel.transform.position] : [0, 0.5, 0];
    addObject('vfx', { name: this.path.split('/').pop().replace('.vfx.json', ''), props: { effect: this.path, autoplay: true }, transform: { position: pos } });
    toast('Added to the scene');
  }

  // ---------- UI ----------
  draw() { this.drawLeft(); this.drawRight(); }

  drawLeft() {
    const L = this.m.querySelector('#vx-left'); L.innerHTML = '';
    const ems = this.data.emitters;
    L.append(el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Emitters'),
      el('button', { class: 'small', onclick: () => { this.checkpoint(); ems.push({ ...JSON.parse(JSON.stringify(EMITTER_DEFAULTS)), name: 'Emitter ' + (ems.length + 1) }); this.sel = ems.length - 1; this.changed(true); } }, '+ Add')),
    ...ems.map((e, i) => {
      const cb = el('input', { type: 'checkbox', title: 'Enabled' }); cb.checked = e.enabled !== false;
      cb.addEventListener('change', () => { this.checkpoint(); e.enabled = cb.checked; this.changed(); });
      cb.addEventListener('click', (ev) => ev.stopPropagation());
      return el('div', { class: 'vx-em' + (i === this.sel && this.selKind === 'emitter' ? ' active' : ''), onclick: () => { this.sel = i; this.selKind = 'emitter'; this.draw(); } },
        cb, el('span', { class: 'vx-swatch', style: `background:linear-gradient(90deg, ${e.palette?.[0] || e.colorStart}, ${e.palette?.[1] || e.colorEnd})` }), el('span', { class: 'grow' }, e.name || 'Emitter'),
        el('button', { class: 'small', title: 'Duplicate', onclick: (ev) => { ev.stopPropagation(); this.checkpoint(); ems.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(e)), name: e.name + ' copy' }); this.sel = i + 1; this.changed(true); } }, '⧉'),
        el('button', { class: 'small danger', title: 'Delete', onclick: (ev) => { ev.stopPropagation(); this.checkpoint(); ems.splice(i, 1); this.sel = Math.max(0, Math.min(this.sel, ems.length - 1)); this.changed(true); } }, '✕'));
    }),
    !ems.length ? el('div', { class: 'muted small-note' }, 'No emitters. Add one or load a preset.') : ''));
    const lys = this.data.layers ||= [];
    const addSel = el('select', {}, el('option', { value: '' }, '+ Add…'), Object.entries(LAYER_TYPES).map(([k, t]) => el('option', { value: k, title: t.desc }, t.label)));
    addSel.addEventListener('change', () => { if (!addSel.value) return; this.checkpoint(); const l = layerDefaults(addSel.value); l.name = LAYER_TYPES[addSel.value].label; lys.push(l); this.selKind = 'layer'; this.selL = lys.length - 1; this.changed(true); });
    L.append(el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', { title: 'Shader shapes: slashes, rings, magic circles, beams, lightning…' }, 'Layers'), addSel),
      ...lys.map((l, i) => {
        const cb = el('input', { type: 'checkbox', title: 'Enabled' }); cb.checked = l.enabled !== false;
        cb.addEventListener('change', () => { this.checkpoint(); l.enabled = cb.checked; this.changed(); });
        cb.addEventListener('click', (ev) => ev.stopPropagation());
        return el('div', { class: 'vx-em' + (this.selKind === 'layer' && i === this.selL ? ' active' : ''), onclick: () => { this.selKind = 'layer'; this.selL = i; this.draw(); } },
          cb, el('span', { class: 'vx-swatch', style: `background:linear-gradient(90deg, ${l.color2 || '#3fa9ff'}, ${l.color || '#ffffff'})` }), el('span', { class: 'grow' }, (l.name || LAYER_TYPES[l.type]?.label || l.type) + ' · ' + l.type),
          el('button', { class: 'small', title: 'Duplicate', onclick: (ev) => { ev.stopPropagation(); this.checkpoint(); lys.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(l)), name: (l.name || l.type) + ' copy' }); this.selKind = 'layer'; this.selL = i + 1; this.changed(true); } }, '⧉'),
          el('button', { class: 'small danger', title: 'Delete', onclick: (ev) => { ev.stopPropagation(); this.checkpoint(); lys.splice(i, 1); this.selL = Math.max(0, Math.min(this.selL || 0, lys.length - 1)); if (!lys.length) this.selKind = 'emitter'; this.changed(true); } }, '✕'));
      }),
      !lys.length ? el('div', { class: 'muted small-note' }, 'Layers are shader shapes: slash arcs, shockwaves, magic circles, beams, pillars, lightning, trails, light flashes, camera shake.') : ''));
    const names = Object.keys(VFX_PRESETS);
    L.append(el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Presets')),
      el('div', { class: 'vx-presets' }, names.map((n) => el('button', { class: 'small', title: 'Replace this effect with the preset', onclick: () => {
        if ((this.data.emitters.length || this.data.layers?.length) && !confirm(`Replace this effect with the "${n}" preset?`)) return;
        this.checkpoint();
        const p = JSON.parse(JSON.stringify(VFX_PRESETS[n]));
        Object.assign(this.data, { duration: p.duration, loop: p.loop, emitters: p.emitters, layers: p.layers || [] });
        this.sel = 0; this.selL = 0; this.selKind = p.emitters.length ? 'emitter' : 'layer'; this.changed(true);
      } }, n))),
      el('div', { class: 'muted small-note' }, 'Add a preset\'s emitters and layers to this effect:'),
      (() => { const s = el('select', {}, el('option', { value: '' }, '+ Add parts of a preset…'), names.map((n) => el('option', { value: n }, n))); s.addEventListener('change', () => { if (!s.value) return; this.checkpoint(); const pr = JSON.parse(JSON.stringify(VFX_PRESETS[s.value])); this.data.emitters.push(...pr.emitters); (this.data.layers ||= []).push(...(pr.layers || [])); this.sel = Math.max(0, this.data.emitters.length - 1); this.changed(true); }); return s; })()));
  }

  drawRight() {
    const R = this.m.querySelector('#vx-right'); R.innerHTML = '';
    const d = this.data;
    const setD = (k) => (v) => { this.checkpoint(); d[k] = v; this.changed(); };
    R.append(el('h3', {}, 'Effect'),
      row('Duration (s)', num(d.duration ?? 2, setD('duration'), 0.1)),
      row('Loop', check(d.loop !== false, setD('loop'))),
      el('div', { class: 'muted small-note' }, 'Non-looping effects spawned with game.vfx() remove themselves when finished.'));
    if (this.selKind === 'layer') return this.drawLayer(R);
    const e = d.emitters[this.sel];
    if (!e) return;
    const g = (k) => e[k] ?? EMITTER_DEFAULTS[k];
    const set = (k, full = false) => (v) => { this.checkpoint(); e[k] = v; this.changed(full); };
    const textures = [...VFX_TEXTURES, ...this.files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f))];
    const group = (title, ...rows) => el('details', { class: 'vx-group', open: true }, el('summary', {}, title), ...rows);
    R.append(
      el('h3', {}, 'Emitter'),
      row('Name', text(g('name'), set('name', 'left'))),
      group('Emission',
        row('Rate (per second)', num(g('rate'), set('rate'), 1)),
        row('Max particles', num(g('maxParticles'), set('maxParticles'), 10)),
        row('Start delay (s)', num(g('delay'), set('delay'), 0.05)),
        el('div', { class: 'ge-row' }, el('span', {}, 'Bursts (time → count)'),
          el('div', {}, ...(e.bursts || []).map((b, i) => el('div', { class: 'ge-var' },
            num(b.time, (v) => { this.checkpoint(); b.time = v; this.changed(); }, 0.05), num(b.count, (v) => { this.checkpoint(); b.count = v; this.changed(); }, 1),
            el('button', { class: 'small danger', onclick: () => { this.checkpoint(); e.bursts.splice(i, 1); this.changed(true); } }, '✕'))),
          el('button', { class: 'small', onclick: () => { this.checkpoint(); (e.bursts ||= []).push({ time: 0, count: 20 }); this.changed(true); } }, '+ Burst')))),
      group('Shape',
        row('Shape', select(g('shape'), VFX_SHAPES, set('shape', true))),
        ...(['sphere', 'hemisphere', 'cone', 'circle', 'ring'].includes(g('shape')) ? [row('Radius', num(g('radius'), set('radius'), 0.05))] : []),
        ...(g('shape') === 'cone' ? [row('Angle °', num(g('angle'), set('angle'), 1))] : []),
        ...(g('shape') === 'box' ? [row('Box size', vec(g('box'), set('box')))] : []),
        row('Direction', vec(g('direction'), set('direction'))),
        row('World space', check(g('worldSpace'), set('worldSpace')))),
      group('Motion',
        row('Lifetime (s) min/max', range(g('lifetime'), set('lifetime'), 0.05)),
        row('Speed min/max', range(g('speed'), set('speed'), 0.1)),
        row('Gravity (Y)', num(g('gravity'), set('gravity'), 0.1)),
        row('Drag', num(g('drag'), set('drag'), 0.1)),
        row('Noise / swirl', num(g('noise'), set('noise'), 0.1)),
        row('Spin °/s min/max', range(g('spin'), set('spin'), 5)),
        row('Random rotation', check(g('randomRotation'), set('randomRotation')))),
      group('Look',
        row('Texture', select(g('texture'), textures, set('texture'))),
        row('Blending', select(g('blending'), [['additive', 'Additive (glow)'], ['normal', 'Normal (smoke, dust)']], set('blending'))),
        row('Size start/end', range(g('size'), set('size'), 0.05)),
        row('Size random ±', num(g('sizeRandom'), set('sizeRandom'), 0.05)),
        row('Color start', color(g('colorStart'), set('colorStart', 'left'))),
        row('Color end', color(g('colorEnd'), set('colorEnd', 'left'))),
        row('Palette (random per particle)', text((g('palette') || []).join(', '), (v) => set('palette', 'left')(v.split(',').map((s) => s.trim()).filter(Boolean)), '#ff0000, #00ff00 (overrides colors)')),
        row('Opacity start', num(g('alphaStart'), set('alphaStart'), 0.05)),
        row('Opacity end', num(g('alphaEnd'), set('alphaEnd'), 0.05)),
        row('Fade in (part of life)', num(g('fadeIn'), set('fadeIn'), 0.05))));
  }
  drawLayer(R) {
    const l = this.data.layers[this.selL];
    if (!l) return;
    const T = LAYER_TYPES[l.type] || { params: {} };
    const dflt = { ...LAYER_DEFAULTS, ...T.params };
    const g = (k) => l[k] ?? dflt[k];
    const set = (k, full = false) => (v) => { this.checkpoint(); l[k] = v; this.changed(full); };
    const group = (title, ...rows) => el('details', { class: 'vx-group', open: true }, el('summary', {}, title), ...rows);
    const label = (k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
    const param = (k) => {
      const v = g(k);
      if (typeof v === 'boolean') return row(label(k), check(v, set(k)));
      if (Array.isArray(v)) return row(label(k), vec(v, set(k)));
      return row(label(k) + (k === 'arc' ? ' °' : ''), num(v, set(k), Math.abs(v) >= 5 ? 1 : 0.05));
    };
    const noLook = l.type === 'shake' || l.type === 'light';
    R.append(
      el('h3', {}, `Layer · ${T.label || l.type}`),
      el('div', { class: 'muted small-note' }, T.desc || ''),
      row('Name', text(g('name'), set('name', 'left'))),
      group('Timing',
        row('Start delay (s)', num(g('delay'), set('delay'), 0.02)),
        ...(l.type === 'trail' ? [] : [row('Life (s)', num(g('life'), set('life'), 0.05))]),
        ...(noLook || l.type === 'trail' ? [] : [row('Fade in (part of life)', num(g('fadeIn'), set('fadeIn'), 0.05)), row('Fade out (part of life)', num(g('fadeOut'), set('fadeOut'), 0.05))])),
      group('Shape', ...Object.keys(T.params || {}).map(param)),
      ...(l.type === 'shake' ? [] : [group('Transform',
        row('Position', vec(g('position'), set('position'))),
        row('Rotation °', vec(g('rotation'), set('rotation'))),
        row('Random rotation ±°', vec(g('randomRotation'), set('randomRotation'))),
        row('Spin °/s', num(g('spin'), set('spin'), 5)),
        row('Scale start/end', range(g('scale'), set('scale'), 0.05)),
        row('Ease', select(g('ease'), ['out', 'linear', 'in', 'inout', 'punch'], set('ease'))))]),
      ...(l.type === 'shake' ? [] : [group('Look',
        ...(l.type === 'light' ? [] : [row('Core colour', color(g('color'), set('color', 'left')))]),
        row(l.type === 'light' ? 'Light colour' : 'Glow colour', color(g('color2'), set('color2', 'left'))),
        row('Intensity', num(g('intensity'), set('intensity'), 0.1)),
        ...(l.type === 'light' ? [] : [
          row('Opacity', num(g('opacity'), set('opacity'), 0.05)),
          row('Blending', select(g('blending'), [['additive', 'Additive (glow)'], ['normal', 'Normal']], set('blending'))),
          row('Noise / breakup', num(g('noise'), set('noise'), 0.05)),
          row('Noise scale', num(g('noiseScale'), set('noiseScale'), 0.1)),
          row('Noise scroll u/v', range(g('scroll'), set('scroll'), 0.1))]))]));
  }
}

// form helpers
const stop = (i) => { i.addEventListener('keydown', (e) => e.stopPropagation()); return i; };
function row(label, control) { return el('label', { class: 'ge-row' }, el('span', {}, label), control); }
function num(v, onChange, step = 0.1) { const i = el('input', { type: 'number', step, value: v ?? 0 }); i.addEventListener('change', () => onChange(parseFloat(i.value) || 0)); return stop(i); }
function text(v, onChange, placeholder = '') { const i = el('input', { type: 'text', value: v ?? '', placeholder }); i.addEventListener('change', () => onChange(i.value)); return stop(i); }
function check(v, onChange) { const i = el('input', { type: 'checkbox' }); i.checked = !!v; i.addEventListener('change', () => onChange(i.checked)); return i; }
function color(v, onChange) { const i = el('input', { type: 'color', value: v || '#ffffff' }); i.addEventListener('input', () => onChange(i.value)); return i; }
function select(v, options, onChange) {
  const s = el('select', {}, options.map((o) => { const [val, l] = Array.isArray(o) ? o : [o, o]; const opt = el('option', { value: val }, l); if (String(val) === String(v)) opt.selected = true; return opt; }));
  s.addEventListener('change', () => onChange(s.value)); return s;
}
function range(v, onChange, step) {
  const a = Array.isArray(v) ? v : [v, v];
  return el('div', { class: 'vx-pair' }, num(a[0], (x) => onChange([x, a[1]]), step), num(a[1], (x) => onChange([a[0], x]), step));
}
function vec(v, onChange) {
  const a = Array.isArray(v) ? v : [0, 1, 0];
  return el('div', { class: 'vec' }, [0, 1, 2].map((i) => num(a[i], (x) => { const b = [...a]; b[i] = x; onChange(b); }, 0.1)));
}
