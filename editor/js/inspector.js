// Inspector: edit the selected object (or scene settings when nothing is selected).
import { state, on, emit, el, call, getObject, updateObject, updateSettings, deleteObject, duplicateObject, log } from './state.js';
import { PRIMITIVES, resolveGraphics } from '/runtime/engine.js';
import { createAsset, openAssetEditor, isScriptLike, VFX_PRESET_NAMES } from './assets.js';

let viewport;
let scriptFiles = [];
let modelFiles = [];
let animGraphFiles = [];
let vfxFiles = [];
let imageFiles = [];

export function initInspector(vp) {
  viewport = vp;
  const root = document.getElementById('inspector');
  const title = document.getElementById('inspector-title');

  const refreshFiles = async () => {
    if (!state.project) return;
    const files = await call('project:list', '.').catch(() => []);
    scriptFiles = files.filter((f) => isScriptLike(f.path)).map((f) => f.path);
    animGraphFiles = files.filter((f) => /\.anim\.json$/i.test(f.path)).map((f) => f.path);
    vfxFiles = files.filter((f) => /\.vfx\.json$/i.test(f.path)).map((f) => f.path);
    modelFiles = files.filter((f) => /\.(glb|gltf|fbx|obj)$/i.test(f.path)).map((f) => f.path);
    imageFiles = files.filter((f) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.path)).map((f) => f.path);
  };

  async function render() {
    const a = document.activeElement;
    if (root.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && ['text', 'number'].includes(a.type)))) return;
    root.innerHTML = '';
    if (!state.scene) return;
    const def = state.selection && getObject(state.selection);
    if (!def) { title.textContent = 'Scene settings'; root.append(sceneSettings()); return; }
    title.textContent = 'Inspector';
    root.append(objectPanel(def));
  }

  on('selection', render);
  on('scene', (info) => { if (!info?.transformOnly) render(); else updateTransformInputs(); });
  on('transform', updateTransformInputs);
  on('assetsChanged', async () => { await refreshFiles(); render(); });
  on('sceneOpened', async () => { await refreshFiles(); render(); });
  on('filesChanged', async (files) => { if (files?.some((f) => !f.startsWith('scenes/'))) { await refreshFiles(); render(); } });

  function updateTransformInputs() {
    const def = state.selection && getObject(state.selection);
    if (!def) return;
    for (const key of ['position', 'rotation', 'scale']) {
      const inputs = root.querySelectorAll(`[data-vec="${key}"] input`);
      inputs.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = fmt(def.transform[key][i]); });
    }
  }
}

const fmt = (n) => String(Math.round((n ?? 0) * 1000) / 1000);

function section(name, body, extra) {
  return el('div', { class: 'section' }, el('div', { class: 'sec-head' }, el('span', {}, name), extra || ''), el('div', { class: 'sec-body' }, body));
}
function field(label, input) { return el('div', { class: 'field' }, el('span', { title: label }, label), input); }

function text(value, onChange) {
  const i = el('input', { type: 'text', value: value ?? '' });
  i.addEventListener('change', () => onChange(i.value));
  return i;
}
function num(value, onChange, step = 0.1) {
  const i = el('input', { type: 'number', value: value ?? 0, step });
  i.addEventListener('change', () => onChange(parseFloat(i.value) || 0));
  return i;
}
function check(value, onChange) {
  const i = el('input', { type: 'checkbox' });
  i.checked = !!value;
  i.addEventListener('change', () => onChange(i.checked));
  return i;
}
function color(value, onChange) {
  const i = el('input', { type: 'color', value: value || '#ffffff' });
  i.addEventListener('change', () => onChange(i.value));
  return i;
}
function select(value, options, onChange) {
  const s = el('select', {}, options.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    const opt = el('option', { value: v }, l);
    if (String(v) === String(value ?? '')) opt.selected = true;
    return opt;
  }));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}
function vec3(key, def) {
  const wrap = el('div', { class: 'vec', 'data-vec': key });
  [0, 1, 2].forEach((i) => {
    const inp = el('input', { type: 'number', step: key === 'rotation' ? 5 : 0.1, value: fmt(def.transform[key][i]) });
    inp.addEventListener('change', () => {
      const v = [...def.transform[key]];
      v[i] = parseFloat(inp.value) || 0;
      updateObject(def.id, { transform: { [key]: v } });
    });
    wrap.append(inp);
  });
  return wrap;
}

// Scene look: a style preset; any field you change overrides the preset.
function graphicsSection(s, up) {
  const g = s.graphics || {};
  const c = resolveGraphics(g);
  const set = (patch) => up({ graphics: patch });
  const pct = (v, key, step = 0.05) => num(Math.round(v * 100) / 100, (x) => set({ [key]: x }), step);
  const overridden = Object.keys(g).filter((k) => k !== 'style' && g[k] != null);
  const reset = overridden.length ? el('button', { class: 'small', title: 'Use the style preset values again', onclick: () => set(Object.fromEntries(overridden.map((k) => [k, null]))) }, 'Reset') : '';
  return section('Graphics', [
    field('Style', select(c.style, [['toon', 'Toon (flat, ink outlines)'], ['stylized', 'Stylized (soft light, bloom, rich colour)'], ['realistic', 'Realistic (AAA: sky, PBR, AO, filmic)']], (v) => set({ style: v, ...Object.fromEntries(overridden.map((k) => [k, null])) }))),
    field('Preview in editor', check(window.__viewport?.previewEffects !== false, (v) => { if (window.__viewport) window.__viewport.previewEffects = v; })),
    field('Tone mapping', select(c.toneMapping, [['none', 'None'], ['aces', 'ACES filmic'], ['agx', 'AgX'], ['neutral', 'Neutral'], ['cineon', 'Cineon'], ['linear', 'Linear']], (v) => set({ toneMapping: v }))),
    field('Exposure', pct(c.exposure, 'exposure')),
    field('Sky', check(c.sky, (v) => set({ sky: v }))),
    ...(c.sky ? [field('Sun height°', num(c.sunElevation ?? 35, (v) => set({ sunElevation: v }), 1)), field('Sun direction°', num(c.sunAzimuth ?? 140, (v) => set({ sunAzimuth: v }), 5))] : []),
    field('Environment light', select(c.environment, [['none', 'None'], ['room', 'Studio (soft room)'], ['sky', 'Sky']], (v) => set({ environment: v }))),
    field('Env. intensity', pct(c.envIntensity, 'envIntensity')),
    field('Ambient scale', pct(c.ambientScale, 'ambientScale')),
    field('Bloom', check(c.bloom, (v) => set({ bloom: v }))),
    ...(c.bloom ? [field('Bloom strength', pct(c.bloomStrength, 'bloomStrength')), field('Bloom threshold', pct(c.bloomThreshold, 'bloomThreshold'))] : []),
    field('Ambient occlusion', check(c.ao, (v) => set({ ao: v }))),
    field('Anti-aliasing', select(c.antialias, [['msaa', 'MSAA'], ['smaa', 'SMAA'], ['fxaa', 'FXAA (fast)'], ['none', 'None']], (v) => set({ antialias: v }))),
    field('Saturation', pct(c.saturation, 'saturation')),
    field('Contrast', pct(c.contrast, 'contrast')),
    field('Vignette', pct(c.vignette, 'vignette')),
    field('Shadows', select(c.shadows, [['soft', 'Soft'], ['hard', 'Hard'], ['off', 'Off']], (v) => set({ shadows: v }))),
    field('Shadow quality', select(c.shadowSize, [[1024, 'Low (1K)'], [2048, 'Medium (2K)'], [4096, 'High (4K)']], (v) => set({ shadowSize: +v }))),
    field('Materials', select(c.materials, [['as-is', 'As set per object'], ['standard', 'Realistic PBR (toon off, no outlines)']], (v) => set({ materials: v }))),
  ], reset);
}

function objectPanel(def) {
  const up = (patch) => updateObject(def.id, patch);
  const p = def.props || {};
  const frag = document.createDocumentFragment();

  frag.append(section('Object', [
    field('Name', text(def.name, (v) => up({ name: v }))),
    field('Type', el('span', {}, def.type)),
    field('Visible', check(def.visible !== false, (v) => up({ visible: v }))),
    field('Id', el('code', { class: 'muted' }, def.id)),
  ], el('div', { class: 'row-gap' },
    el('button', { class: 'small', onclick: () => duplicateObject(def.id), title: 'Ctrl+D' }, 'Duplicate'),
    el('button', { class: 'small danger', onclick: () => deleteObject(def.id) }, 'Delete'))));

  frag.append(section('Transform', [
    field('Position', vec3('position', def)),
    field('Rotation °', vec3('rotation', def)),
    field('Scale', vec3('scale', def)),
  ]));

  if (PRIMITIVES.includes(def.type) || def.type === 'model') {
    const rows = [];
    if (def.type === 'empty') {
    frag.append(section('Built-in model', [
      field('Model', select(p.look || '', [['', '(none)'], ['car', 'Car (detailed)'], ['plane', 'Plane (detailed)'], ['rifle', 'Rifle'], ['pistol', 'Pistol'], ['sword', 'Sword']], (v) => up({ props: { look: v } }))),
      ...(def.parent ? [field('Held in', select(p.hold || '', [['', '(not held)'], ['right', 'Right hand'], ['left', 'Left hand']], (v) => up({ props: { hold: v } })))] : []),
      ...(p.look ? [field('Color', color(p.color || '#e5534b', (v) => up({ props: { color: v } })))] : []),
    ]));
  }

  if (def.type === 'model') {
      rows.push(field('Model', select(p.model, [['', '(choose a model)'], ...modelFiles], (v) => up({ props: { model: v } }))));
      rows.push(field('Tint', el('div', { class: 'row-gap' }, check(p.tint, (v) => up({ props: { tint: v } })), color(p.color, (v) => up({ props: { color: v } })))));
    } else {
      rows.push(field('Color', color(p.color, (v) => up({ props: { color: v } }))));
    }
    if (def.type === 'capsule') rows.push(field('Shape', select(p.look || '', [['', 'Capsule'], ['mannequin', 'Humanoid mannequin (animated)']], (v) => up({ props: { look: v } }))));
    rows.push(field('Toon shading', check(p.toon, (v) => up({ props: { toon: v } }))));
    rows.push(field('Ink outline', check(p.outline, (v) => up({ props: { outline: v } }))));
    if (p.outline) rows.push(field('Outline width', num(p.outlineWidth ?? 0.03, (v) => up({ props: { outlineWidth: v } }), 0.01)));
    rows.push(field('Cast shadow', check(p.castShadow !== false, (v) => up({ props: { castShadow: v } }))));
    rows.push(field('Receive shadow', check(p.receiveShadow !== false, (v) => up({ props: { receiveShadow: v } }))));
    frag.append(section(def.type === 'model' ? 'Model' : 'Look', rows));
  }

  if (def.type === 'model') {
    const clips = viewport.clips(def.id);
    const a = def.animation || {};
    const extra = p.animationFiles || [];
    const extraRows = extra.map((f) => el('div', { class: 'row-gap', style: 'justify-content:space-between' },
      el('span', { class: 'muted', title: f }, '+ ' + f.split('/').pop()),
      el('button', { class: 'small danger', onclick: () => up({ props: { animationFiles: extra.filter((x) => x !== f) } }) }, '✕')));
    const addAnim = select('', [['', '+ Add animations from file…'], ...modelFiles.filter((f) => f !== p.model && !extra.includes(f))],
      (v) => { if (v) up({ props: { animationFiles: [...extra, v] } }); });
    const graphRow = field('Anim graph', el('div', { class: 'row-gap' },
      select(a.graph || '', [['', '(none: play one clip)'], ...animGraphFiles], (v) => up({ animation: { graph: v || null } })),
      a.graph ? el('button', { class: 'small', onclick: () => openAssetEditor(a.graph) }, 'Edit')
        : el('button', { class: 'small', title: 'Create an anim graph from this model\'s clips', onclick: async () => {
          const path = await createAsset('animGraph', (def.name || 'character').toLowerCase(), { clips });
          up({ animation: { graph: path } }); openAssetEditor(path);
        } }, 'New')));
    frag.append(section('Animation', [
      ...(clips.length ? [graphRow, ...(a.graph ? [el('div', { class: 'muted' }, 'The anim graph decides which clip plays. Scripts: this.anim.set("speed", 3), this.anim.trigger("jump").')] : [])] : []),
      ...(clips.length && !a.graph ? [
        field('Clip', select(a.clip || clips[0], clips, (v) => up({ animation: { clip: v } }))),
        field('Autoplay', check(a.autoplay !== false, (v) => up({ animation: { autoplay: v } }))),
        field('Loop', check(a.loop !== false, (v) => up({ animation: { loop: v } }))),
        el('div', { class: 'muted' }, `${clips.length} clip(s). Scripts can switch with this.anim.play('Name').`),
      ] : []),
      ...(!clips.length ? [el('div', { class: 'muted' }, p.model ? 'This model has no animations of its own.' : 'Choose a model first.')] : []),
      ...extraRows,
      ...(p.model ? [addAnim, el('div', { class: 'muted' }, 'Use animation-only FBX files (e.g. Mixamo “without skin”) made for the same skeleton.')] : []),
    ]));
    const mats = p.materials || {};
    if (Object.keys(mats).length) {
      frag.append(section('Materials', Object.entries(mats).map(([name, m]) => field(name, el('span', { class: 'muted', title: m.map || '' }, m.map ? m.map.split('/').pop() : (m.color || ''))))));
    }
  }

  if (def.type === 'sprite') frag.append(...spritePanel(def, up));

  if (def.type === 'vfx') {
    frag.append(section('Effect', [
      field('Effect file', select(p.effect || '', [['', '(choose an effect)'], ...vfxFiles], (v) => up({ props: { effect: v } }))),
      field('Play on start', check(p.autoplay !== false, (v) => up({ props: { autoplay: v } }))),
      el('div', { class: 'row-gap' },
        p.effect ? el('button', { class: 'small', onclick: () => openAssetEditor(p.effect) }, 'Open in VFX maker') : '',
        el('button', { class: 'small', onclick: async () => {
          const preset = VFX_PRESET_NAMES.includes(def.name?.toLowerCase()) ? def.name.toLowerCase() : 'fire';
          const path = await createAsset('vfx', def.name || 'effect', { preset });
          up({ props: { effect: path } }); openAssetEditor(path);
        } }, 'New effect')),
      el('div', { class: 'muted' }, 'Scale the object to scale the effect. Scripts: this.object.userData.vfx.restart() / stop(), or game.vfx(path, { position }).'),
    ]));
  }

  if (def.type === 'light') {
    frag.append(section('Light', [
      field('Kind', select(p.kind || 'directional', ['directional', 'point', 'spot', 'hemisphere', 'ambient'], (v) => up({ props: { kind: v } }))),
      field('Color', color(p.color, (v) => up({ props: { color: v } }))),
      field('Intensity', num(p.intensity ?? 1, (v) => up({ props: { intensity: v } }))),
      ...(p.kind === 'point' || p.kind === 'spot' ? [field('Distance', num(p.distance ?? 0, (v) => up({ props: { distance: v } }), 1))] : []),
      ...(p.kind === 'spot' ? [field('Angle °', num(p.angle ?? 30, (v) => up({ props: { angle: v } }), 1))] : []),
      field('Cast shadow', check(p.castShadow, (v) => up({ props: { castShadow: v } }))),
    ]));
  }

  if (def.type === 'camera') {
    const ortho = p.projection === 'orthographic';
    frag.append(section('Camera', [
      field('Projection', select(ortho ? 'orthographic' : 'perspective', [['perspective', 'Perspective (3D)'], ['orthographic', 'Orthographic (2D)']], (v) => up({ props: { projection: v, ...(v === 'orthographic' && p.size == null ? { size: 5 } : {}) } }))),
      ...(ortho
        ? [field('Size', num(p.size ?? 5, (v) => up({ props: { size: Math.max(v, 0.1) } }), 0.5)), el('div', { class: 'muted' }, 'Size is half the visible height in units. Scripts: game.cameraSize = 8 to zoom.')]
        : [field('Field of view', num(p.fov ?? 60, (v) => up({ props: { fov: v } }), 1))]),
      field('Near', num(p.near ?? 0.1, (v) => up({ props: { near: v } }), 0.05)),
      field('Far', num(p.far ?? 1000, (v) => up({ props: { far: v } }), 10)),
      field('Main camera', check(state.scene.settings.mainCamera === def.id, (v) => updateSettings({ mainCamera: v ? def.id : null }))),
    ]));
  }

  if (!['light', 'camera'].includes(def.type)) {
    const ph = def.physics || { body: 'none' };
    const rows = [field('Body', select(ph.body || 'none', [['none', 'None'], ['static', 'Static (walls, ground)'], ['dynamic', 'Dynamic (falls, pushed)'], ['kinematic', 'Kinematic (moved by script)']], (v) => up({ physics: { body: v } })))];
    if (ph.body && ph.body !== 'none') {
      const shapes = viewport.mode2d ? [['auto', 'auto'], ['box', 'box'], ['sphere', 'circle'], ['capsule', 'capsule']] : ['auto', 'box', 'sphere', 'capsule', 'cylinder'];
      rows.push(field('Shape', select(ph.shape || 'auto', shapes, (v) => up({ physics: { shape: v } }))));
      if (ph.body === 'dynamic') {
        rows.push(field('Mass', num(ph.mass ?? 1, (v) => up({ physics: { mass: v } }))));
        rows.push(field('Lock rotation', check(ph.lockRotation, (v) => up({ physics: { lockRotation: v } }))));
      }
      rows.push(field('Friction', num(ph.friction ?? 0.6, (v) => up({ physics: { friction: v } }), 0.05)));
      rows.push(field('Bounciness', num(ph.restitution ?? 0.1, (v) => up({ physics: { restitution: v } }), 0.05)));
      rows.push(field('Trigger only', check(ph.sensor, (v) => up({ physics: { sensor: v } }))));
    }
    frag.append(section('Physics', rows));
  }

  // Scripts
  const scripts = def.scripts || [];
  const list = scripts.map((s, idx) => {
    const ta = el('textarea', { spellcheck: 'false' }, JSON.stringify(s.params || {}, null, 1));
    ta.addEventListener('change', () => {
      try {
        const params = JSON.parse(ta.value || '{}');
        const next = scripts.map((x, j) => (j === idx ? { ...x, params } : x));
        up({ scripts: next });
      } catch { log('error', `Script params for ${s.src} are not valid JSON`); ta.style.borderColor = 'var(--red)'; }
    });
    const kind = /\.vs\.json$/i.test(s.src) ? ' · visual script' : /\.bt\.json$/i.test(s.src) ? ' · behaviour tree' : '';
    return el('div', { class: 'script-item' },
      el('div', { class: 'row-gap' }, el('b', {}, s.src.replace('scripts/', ''), el('span', { class: 'muted' }, kind)),
        el('div', { class: 'row-gap' },
          el('button', { class: 'small', onclick: () => openAssetEditor(s.src) }, 'Edit'),
          el('button', { class: 'small danger', onclick: () => up({ scripts: scripts.filter((_, j) => j !== idx) }) }, '✕'))),
      el('span', { class: 'muted' }, 'Params (JSON, overrides the script defaults)'), ta);
  });
  const addSel = select('', [['', '+ Attach script, visual script or AI…'], ...scriptFiles.filter((f) => !scripts.some((s) => s.src === f))], (v) => {
    if (v) up({ scripts: [...scripts, { src: v, params: {} }] });
  });
  const quick = el('div', { class: 'row-gap' },
    el('button', { class: 'small', title: 'New node graph attached to this object', onclick: async () => {
      const path = await createAsset('visualScript', (def.name || 'object').toLowerCase());
      up({ scripts: [...scripts, { src: path, params: {} }] }); openAssetEditor(path);
    } }, '+ New visual script'),
    el('button', { class: 'small', title: 'New AI behaviour tree attached to this object', onclick: async () => {
      const path = await createAsset('behaviourTree', (def.name || 'enemy').toLowerCase() + '-ai');
      const patch = { scripts: [...scripts, { src: path, params: {} }] };
      if (!def.physics?.body || def.physics.body === 'none') patch.physics = { body: 'dynamic', lockRotation: true, shape: 'capsule' };
      up(patch); openAssetEditor(path);
    } }, '+ New AI'));
  frag.append(section('Scripts', [...list, addSel, quick]));
  return frag;
}

function spritePanel(def, up) {
  const p = def.props || {};
  const anims = p.animations || {};
  const names = Object.keys(anims);
  const a = def.animation || {};
  const look = [
    field('Image', select(p.image || '', [['', '(none: coloured shape)'], ...(p.image && !imageFiles.includes(p.image) ? [p.image] : []), ...imageFiles], (v) => up({ props: { image: v, ...(v && (!p.color || p.color === '#5aa9e6') ? { color: '#ffffff' } : {}) } }))),
    ...(!p.image ? [field('Shape', select(p.shape || 'rect', [['rect', 'Rectangle'], ['circle', 'Circle']], (v) => up({ props: { shape: v } })))] : []),
    field(p.image ? 'Tint' : 'Color', color(p.color || '#ffffff', (v) => up({ props: { color: v } }))),
    field('Opacity', num(p.opacity ?? 1, (v) => up({ props: { opacity: Math.min(1, Math.max(0, v)) } }), 0.05)),
    field('Layer', num(p.layer ?? 0, (v) => up({ props: { layer: Math.round(v) } }), 1)),
    field('Flip X / Y', el('div', { class: 'row-gap' }, check(p.flipX, (v) => up({ props: { flipX: v } })), check(p.flipY, (v) => up({ props: { flipY: v } })))),
    ...(p.image ? [
      field('Pixels per unit', num(p.pixelsPerUnit ?? 100, (v) => up({ props: { pixelsPerUnit: Math.max(v, 1) } }), 1)),
      field('Pixel art', check(p.pixelArt, (v) => up({ props: { pixelArt: v } }))),
    ] : []),
    el('div', { class: 'muted' }, 'Higher layers draw on top. Scale the object to resize it.'),
  ];
  const sheet = p.image ? [
    field('Columns', num(p.columns ?? 1, (v) => up({ props: { columns: Math.max(1, Math.round(v)) } }), 1)),
    field('Rows', num(p.rows ?? 1, (v) => up({ props: { rows: Math.max(1, Math.round(v)) } }), 1)),
    field('Still frame', num(p.frame ?? 0, (v) => up({ props: { frame: Math.max(0, Math.round(v)) } }), 1)),
  ] : [];
  const animText = el('textarea', { spellcheck: 'false', rows: 5 }, JSON.stringify(anims, null, 1));
  animText.addEventListener('change', () => {
    try {
      const next = JSON.parse(animText.value || '{}');
      if (typeof next !== 'object' || Array.isArray(next)) throw new Error('not an object');
      // replace (not merge) so removed animations go away; one undo step
      updateObject(def.id, { props: { animations: null } }, { quiet: true });
      updateObject(def.id, { props: { animations: next } }, { undoable: false });
    } catch { log('error', 'Sprite animations must be JSON like {"run": {"frames": "0-5", "fps": 10, "loop": true}}'); animText.style.borderColor = 'var(--red)'; }
  });
  const animRows = p.image ? [
    ...(names.length ? [
      field('Play', select(a.clip && anims[a.clip] ? a.clip : names[0], names, (v) => up({ animation: { clip: v } }))),
      field('Autoplay', check(a.autoplay !== false, (v) => up({ animation: { autoplay: v } }))),
    ] : []),
    el('span', { class: 'muted' }, 'Animations: name → frames ("0-5" or [0,1,2]), fps, loop'),
    animText,
    el('div', { class: 'row-gap' }, el('button', { class: 'small', onclick: () => {
      const n = Math.max(1, (p.columns || 1) * (p.rows || 1));
      const next = { ...anims, [names.includes('idle') ? 'anim' + (names.length + 1) : 'idle']: { frames: n > 1 ? `0-${n - 1}` : '0', fps: 10, loop: true } };
      up({ props: { animations: next } });
    } }, '+ Animation from all frames')),
    el('div', { class: 'muted' }, "Scripts: this.sprite.play('run'), this.sprite.flipX = true, this.sprite.current"),
  ] : [];
  return [section('Sprite', look), ...(p.image ? [section('Sprite sheet', [...sheet, ...animRows])] : [])];
}

function sceneSettings() {
  const s = state.scene.settings;
  const up = (patch) => updateSettings(patch);
  const cams = state.scene.objects.filter((o) => o.type === 'camera');
  const frag = document.createDocumentFragment();
  const meta = state.project?.meta || {};
  frag.append(section('Project', [
    field('Mode', select(meta.mode === '2d' ? '2d' : '3d', [['3d', '3D'], ['2d', '2D (sprites, flat physics)']], async (v) => {
      const next = { ...meta, mode: v };
      await call('project:saveMeta', next);
      state.project.meta = next;
      emit('projectMode', v);
      log('info', `Project is now in ${v.toUpperCase()} mode.${v === '2d' && !cams.some((c) => c.props?.projection === 'orthographic') ? ' Tip: set the main camera\'s Projection to Orthographic (2D).' : ''}`);
      emit('selection', state.selection);
    })),
    el('div', { class: 'muted' }, '2D: orthographic scene view, sprites, and physics that stays on the X/Y plane.'),
  ]));
  frag.append(section('Scene', [
    field('File', el('code', { class: 'muted' }, state.scenePath)),
    field('Background', color(s.background, (v) => up({ background: v }))),
    field('Ambient color', color(s.ambientColor, (v) => up({ ambientColor: v }))),
    field('Ambient light', num(s.ambientIntensity ?? 1.2, (v) => up({ ambientIntensity: v }))),
    field('Gravity', num(s.gravity ?? -9.81, (v) => up({ gravity: v }), 0.5)),
    field('Main camera', select(s.mainCamera || '', [['', '(first camera)'], ...cams.map((c) => [c.id, c.name])], (v) => up({ mainCamera: v || null }))),
    field('Fog', check(s.fog, (v) => up({ fog: v }))),
    ...(s.fog ? [field('Fog near', num(s.fogNear ?? 30, (v) => up({ fogNear: v }), 1)), field('Fog far', num(s.fogFar ?? 120, (v) => up({ fogFar: v }), 1))] : []),
  ]));
  frag.append(graphicsSection(s, up));
  const sh = s.cameraShake || {};
  const upShake = (patch) => up({ cameraShake: { ...sh, ...patch } });
  frag.append(section('Camera shake', [
    field('Enabled', check(sh.enabled !== false, (v) => upShake({ enabled: v }))),
    field('Strength', num(sh.strength ?? 1, (v) => upShake({ strength: Math.max(0, v) }))),
    field('Shake on impacts', check(sh.onImpact, (v) => upShake({ onImpact: v }))),
    ...(sh.onImpact ? [field('Impact speed', num(sh.impactThreshold ?? 6, (v) => upShake({ impactThreshold: v }), 0.5))] : []),
    el('div', { class: 'muted' }, 'Scripts: this.game.shake(0.4, 0.35). Players can turn it off: this.game.shakeEnabled = false. Visual scripts: Camera Shake node.'),
  ]));
  const inp = state.project?.meta?.input;
  const devs = inp ? Object.entries(inp.devices || {}).filter(([, v]) => v).map(([k]) => ({ keyboard: '⌨ Keyboard', gamepad: '🎮 Gamepad', touch: '📱 Touch' }[k])).join(' · ') : 'Default (keyboard & mouse + gamepad)';
  frag.append(section('Input', [el('div', { class: 'muted' }, devs + (inp ? ` · ${inp.actions?.length || 0} actions` : '')),
    el('button', { onclick: async () => (await import('./input-editor.js')).openInputSetup() }, '🎮 Open input setup…')]));
  frag.append(el('div', { class: 'empty-note' }, 'Select an object to edit it. Add objects with “+ Add” or drag models from Assets into the scene.'));
  return frag;
}
