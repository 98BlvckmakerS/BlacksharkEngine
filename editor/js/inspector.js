// Inspector: edit the selected object (or scene settings when nothing is selected).
import { state, on, el, call, getObject, updateObject, updateSettings, deleteObject, duplicateObject, log } from './state.js';
import { PRIMITIVES } from '/runtime/engine.js';
import { createAsset, openAssetEditor, isScriptLike, VFX_PRESET_NAMES } from './assets.js';

let viewport;
let scriptFiles = [];
let modelFiles = [];
let animGraphFiles = [];
let vfxFiles = [];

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
    if (def.type === 'model') {
      rows.push(field('Model', select(p.model, [['', '(choose a model)'], ...modelFiles], (v) => up({ props: { model: v } }))));
      rows.push(field('Tint', el('div', { class: 'row-gap' }, check(p.tint, (v) => up({ props: { tint: v } })), color(p.color, (v) => up({ props: { color: v } })))));
    } else {
      rows.push(field('Color', color(p.color, (v) => up({ props: { color: v } }))));
    }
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
    frag.append(section('Camera', [
      field('Field of view', num(p.fov ?? 60, (v) => up({ props: { fov: v } }), 1)),
      field('Near', num(p.near ?? 0.1, (v) => up({ props: { near: v } }), 0.05)),
      field('Far', num(p.far ?? 1000, (v) => up({ props: { far: v } }), 10)),
      field('Main camera', check(state.scene.settings.mainCamera === def.id, (v) => updateSettings({ mainCamera: v ? def.id : null }))),
    ]));
  }

  if (!['light', 'camera'].includes(def.type)) {
    const ph = def.physics || { body: 'none' };
    const rows = [field('Body', select(ph.body || 'none', [['none', 'None'], ['static', 'Static (walls, ground)'], ['dynamic', 'Dynamic (falls, pushed)'], ['kinematic', 'Kinematic (moved by script)']], (v) => up({ physics: { body: v } })))];
    if (ph.body && ph.body !== 'none') {
      rows.push(field('Shape', select(ph.shape || 'auto', ['auto', 'box', 'sphere', 'capsule', 'cylinder'], (v) => up({ physics: { shape: v } }))));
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

function sceneSettings() {
  const s = state.scene.settings;
  const up = (patch) => updateSettings(patch);
  const cams = state.scene.objects.filter((o) => o.type === 'camera');
  const frag = document.createDocumentFragment();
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
  frag.append(el('div', { class: 'empty-note' }, 'Select an object to edit it. Add objects with “+ Add” or drag models from Assets into the scene.'));
  return frag;
}
