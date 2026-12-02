// Scene view: renders the open scene, picking, move/rotate/scale gizmo, drag-and-drop, Play mode.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { buildObject, attachChild, applyTransform, applySceneSettings, readTransform, GameRuntime, loadGLTF, clearModelCache, fitCamera, Graphics } from '/runtime/engine.js';
import { clearVfxCache } from '/runtime/vfx.js';
import { state, on, emit, log, getObject, selectObject, updateObject, pushUndo, markDirty, addObject } from './state.js';

const ICONS = { light: 0xffd23f, camera: 0x5aa9e6, empty: 0xbbbbbb, model: 0xff66cc, vfx: 0xff8a3d };

export class Viewport {
  constructor() {
    this.container = document.getElementById('viewport');
    this.canvas = document.getElementById('canvas');
    this.uiRoot = document.getElementById('game-ui');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.graphics = new Graphics(r);

    this.scene = new THREE.Scene();
    this.root = new THREE.Group(); this.root.name = '__root';
    this.scene.add(this.root);
    this.helpers = new THREE.Group(); this.helpers.name = '__helpers';
    this.scene.add(this.helpers);
    const grid = this.grid3d = new THREE.GridHelper(100, 100, 0x555566, 0x33333d);
    grid.material.transparent = true; grid.material.opacity = 0.55; grid.position.y = 0.001;
    this.helpers.add(grid);
    // 2D: the grid stands on the XY plane, behind the sprites
    const grid2d = this.grid2d = new THREE.GridHelper(200, 200, 0x555566, 0x2c2c36);
    grid2d.rotation.x = Math.PI / 2; grid2d.position.z = -50; grid2d.visible = false;
    grid2d.material.transparent = true; grid2d.material.opacity = 0.5; grid2d.material.depthWrite = false; grid2d.renderOrder = -1000;
    this.helpers.add(grid2d);
    const axes = this.axes2d = new THREE.Group();
    const line = (a, b, c) => new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.6 }));
    axes.add(line([-100, 0, -49], [100, 0, -49], 0xe5534b), line([0, -100, -49], [0, 100, -49], 0x46c37b));
    axes.visible = false;
    this.helpers.add(axes);

    this.camera3d = new THREE.PerspectiveCamera(55, 1, 0.05, 3000);
    this.camera3d.position.set(10, 9, 14);
    this.camera2d = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    this.camera2d.userData.orthoSize = 7;
    this.camera2d.position.set(0, 0, 500);
    this.camera = this.camera3d;
    this.mode2d = false;
    this._makeOrbit();

    this.gizmo = new TransformControls(this.camera, this.canvas);
    this.gizmo.setSize(0.9);
    this.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !e.value;
      if (e.value) { pushUndo(); this._dragging = true; }
      else { this._dragging = false; this._justDragged = performance.now(); markDirty(); emit('scene', { ids: [state.selection], transformOnly: true }); }
    });
    this.gizmo.addEventListener('objectChange', () => {
      const obj = this.gizmo.object;
      if (!obj) return;
      updateObject(obj.userData.blacksharkId, { transform: readTransform(obj) }, { undoable: false, quiet: true });
      emit('transform', obj.userData.blacksharkId);
    });

    this.selBox = new THREE.BoxHelper(undefined, 0xf2c14e);
    this.selBox.visible = false;
    this.helpers.add(this.selBox);

    this.objects = new Map();   // id -> Object3D
    this.keys = new Map();      // id -> build key
    this.mixers = new Map();
    this._sync = Promise.resolve();
    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();

    this._bindInput();
    new ResizeObserver(() => this.resize()).observe(this.container);
    this.resize();
    on('scene', (info) => this.requestSync(info));
    on('selection', (id) => this._onSelect(id));
    on('sceneOpened', () => { this.clearAll(); this.set2D(state.project?.meta?.mode === '2d'); this.frameAll(); });
    on('projectMode', (mode) => { this.set2D(mode === '2d'); this.frameAll(); });
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _makeOrbit() {
    const target = this.orbit?.target.clone();
    this.orbit?.dispose();
    const o = this.orbit = new OrbitControls(this.camera, this.canvas);
    o.enableDamping = true; o.dampingFactor = 0.15;
    if (this.mode2d) {
      o.enableRotate = false;
      o.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
      o.minZoom = 0.05; o.maxZoom = 40;
      o.target.set(target ? target.x : 0, target ? target.y : 0, 0);
      this.camera.position.set(o.target.x, o.target.y, 500);
    } else {
      o.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
      o.target.set(0, 0.5, 0);
    }
    o.update();
  }

  // 2D mode: orthographic front view, pan with right/middle drag, gizmo limited to X/Y (rotate around Z).
  set2D(on) {
    on = !!on;
    if (on === this.mode2d) return;
    this.mode2d = on;
    this.camera = on ? this.camera2d : this.camera3d;
    if (on) this.camera2d.zoom = 1;
    this._makeOrbit();
    this.gizmo.camera = this.camera;
    this.grid3d.visible = !on; this.grid2d.visible = on; this.axes2d.visible = on;
    this.container.classList.toggle('mode-2d', on);
    const hint = document.getElementById('vp-hint');
    if (hint) hint.textContent = on
      ? '2D · Right- or middle-drag to pan · Scroll to zoom · W/E/R move/rotate/scale · F focus · Del delete'
      : 'Right-drag to orbit · Middle-drag to pan · Scroll to zoom · W/E/R move/rotate/scale · F focus · Del delete';
    this._applyGizmoAxes();
    this.resize();
    this.keys.clear(); this.requestSync();
  }

  _applyGizmoAxes() {
    const g = this.gizmo, m = g.mode;
    if (!this.mode2d) { g.showX = g.showY = g.showZ = true; return; }
    g.showX = m !== 'rotate'; g.showY = m !== 'rotate'; g.showZ = m === 'rotate';
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    fitCamera(this.camera, w, h);
  }

  _loop() {
    requestAnimationFrame(this._loop);
    if (state.playing) return;
    const dt = this.clock.getDelta();
    for (const m of this.mixers.values()) m.update(dt);
    // preview particle effects while editing
    for (const o of this.objects.values()) {
      const v = o.userData.vfx;
      if (!v) continue;
      v.update(dt);
      if (v.finished) { v._wait = (v._wait || 0) + dt; if (v._wait > 0.8) { v._wait = 0; v.restart(); } }
    }
    // preview sprite animations while editing
    for (const o of this.objects.values()) o.userData.sprite?.update(dt);
    this.orbit.update();
    if (this.selBox.visible && this.selected) this.selBox.setFromObject(this.selected);
    if (this.previewEffects === false) this.renderer.render(this.scene, this.camera);
    else this.graphics.render(this.scene, this.camera);
  }

  clearAll() {
    for (const o of this.objects.values()) o.removeFromParent();
    this.objects.clear(); this.keys.clear(); this.mixers.clear();
    this.gizmo.detach(); this.selBox.visible = false; this.selected = null;
  }

  requestSync(info = {}) {
    this._sync = this._sync.then(() => this.sync(info)).catch((e) => log('error', 'Viewport: ' + e.message));
    return this._sync;
  }

  whenSynced() { return this._sync; }

  async sync(info = {}) {
    const sc = state.scene;
    if (!sc) { this.clearAll(); return; }
    applySceneSettings(this.scene, sc.settings);
    const ctx = { baseUrl: 'blackshark://project/', log: (l, m) => log(l, m) };
    const alive = new Set(sc.objects.map((d) => d.id));
    for (const [id, obj] of this.objects) {
      if (!alive.has(id)) { obj.removeFromParent(); this.objects.delete(id); this.keys.delete(id); this.mixers.delete(id); }
    }
    const rebuild = [];
    for (const def of sc.objects) {
      const { transform, parent, name, ...rest } = def;
      const key = JSON.stringify(rest);
      if (!this.objects.has(def.id) || this.keys.get(def.id) !== key) rebuild.push([def, key]);
    }
    const built = await Promise.all(rebuild.map(([def]) => buildObject(def, ctx)));
    rebuild.forEach(([def, key], i) => {
      const old = this.objects.get(def.id);
      const obj = built[i];
      this._decorate(obj, def);
      if (old) {
        for (const child of [...old.children]) if (child.userData.blacksharkId) obj.add(child);
        old.removeFromParent();
      }
      this.objects.set(def.id, obj);
      this.keys.set(def.id, key);
    });
    for (const def of sc.objects) {
      const obj = this.objects.get(def.id);
      if (!obj) continue;
      const parent = (def.parent && this.objects.get(def.parent)) || this.root;
      attachChild(parent, obj, def);
      if (!this._dragging || def.id !== state.selection) applyTransform(obj, def.transform);
      obj.name = def.name;
      obj.userData.def = def;
    }
    this._applyGraphics();
    this._onSelect(state.selection);
  }

  // The scene's look (style, sky, tone mapping, post effects) is previewed in the editor too.
  _applyGraphics() {
    if (!state.scene || state.playing) return;
    try { this.graphics.apply(this.scene, this.camera, state.scene.settings?.graphics); }
    catch (e) { log('warn', 'Graphics: ' + e.message); }
  }

  // Editor-only helpers: icons for lights/cameras/empties, model preview animation.
  _decorate(obj, def) {
    const color = ICONS[def.type];
    const sp = obj.userData.sprite;
    if (sp && def.animation?.autoplay !== false && sp.clips.length) sp.play(def.animation?.clip && sp.animations[def.animation.clip] ? def.animation.clip : sp.clips[0]);
    // 2D: show what an orthographic camera sees (16:9 frame)
    if (def.type === 'camera' && def.props?.projection === 'orthographic') {
      const s = def.props.size ?? 5, w = s * 16 / 9;
      const frame = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-w, -s], [w, -s], [w, s], [-w, s]].map(([x, y]) => new THREE.Vector3(x, y, 0))),
        new THREE.LineBasicMaterial({ color: ICONS.camera, transparent: true, opacity: 0.8 }));
      frame.userData.editorIcon = true;
      frame.raycast = () => {};
      obj.add(frame);
    }
    if (def.type === 'light' || def.type === 'camera' || def.type === 'empty' || def.type === 'vfx' || (def.type === 'model' && !def.props?.model)) {
      const geo = def.type === 'camera' ? new THREE.ConeGeometry(0.25, 0.5, 4).rotateX(-Math.PI / 2)
        : def.type === 'light' ? new THREE.OctahedronGeometry(0.28) : def.type === 'vfx' ? new THREE.IcosahedronGeometry(0.22, 0) : new THREE.BoxGeometry(0.3, 0.3, 0.3);
      const icon = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, wireframe: def.type !== 'light' }));
      icon.userData.editorIcon = true;
      obj.add(icon);
    }
    this.mixers.delete(def.id);
    const clips = obj.userData.animations;
    if (clips?.length && def.animation?.autoplay !== false) {
      const mixer = new THREE.AnimationMixer(obj);
      const clip = THREE.AnimationClip.findByName(clips, def.animation?.clip) || clips[0];
      mixer.clipAction(clip).play();
      this.mixers.set(def.id, mixer);
    }
  }

  _onSelect(id) {
    const obj = id && this.objects.get(id);
    this.selected = obj || null;
    if (obj && !state.playing) {
      this.gizmo.attach(obj);
      this.selBox.visible = true;
      this.selBox.setFromObject(obj);
    } else {
      this.gizmo.detach();
      this.selBox.visible = false;
    }
  }

  setMode(mode) { this.gizmo.setMode(mode); this._applyGizmoAxes(); emit('gizmoMode', mode); }
  setSnap(on) {
    this.gizmo.setTranslationSnap(on ? 0.5 : null);
    this.gizmo.setRotationSnap(on ? THREE.MathUtils.degToRad(15) : null);
    this.gizmo.setScaleSnap(on ? 0.25 : null);
  }

  _ndc(e) {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  pick(e) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const hits = this.raycaster.intersectObjects([...this.root.children], true);
    // 2D: everything is the same distance away, so the sprite drawn on top (highest layer, then nearest z) wins
    if (this.mode2d) hits.sort((a, b) => (b.object.renderOrder - a.object.renderOrder) || (a.distance - b.distance));
    for (const h of hits) {
      let o = h.object;
      if (o.userData.outline || (o.isPoints && o.userData.vfxInternal)) continue;
      while (o && !o.userData.blacksharkId) o = o.parent;
      if (o) return { id: o.userData.blacksharkId, point: h.point };
    }
    return null;
  }

  groundPoint(e) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    if (this.mode2d) {
      const p = new THREE.Vector3();
      return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), p) ? p : new THREE.Vector3();
    }
    const hit = this.pick(e);
    if (hit) return hit.point;
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : new THREE.Vector3();
  }

  _bindInput() {
    let down = null;
    this.canvas.addEventListener('pointerdown', (e) => { if (e.button === 0) down = { x: e.clientX, y: e.clientY }; this.canvas.focus(); });
    this.canvas.addEventListener('pointerup', (e) => {
      if (state.playing || e.button !== 0 || !down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4;
      down = null;
      if (moved || this._dragging || performance.now() - (this._justDragged || 0) < 120 || this.gizmo.axis) return;
      const hit = this.pick(e);
      selectObject(hit ? hit.id : null);
    });
    this.canvas.addEventListener('dblclick', () => { if (state.selection) this.focus(state.selection); });
    this.container.addEventListener('dragover', (e) => { if (state.playing) return; e.preventDefault(); this.container.classList.add('dragover'); });
    this.container.addEventListener('dragleave', () => this.container.classList.remove('dragover'));
    this.container.addEventListener('drop', async (e) => {
      e.preventDefault();
      this.container.classList.remove('dragover');
      if (state.playing) return;
      const asset = e.dataTransfer.getData('text/blackshark-asset');
      if (asset) return this.dropAsset(asset, e);
      // files from Explorer: import, then place models
      const files = [...e.dataTransfer.files].map((f) => window.blackshark.pathForFile(f)).filter(Boolean);
      if (files.length) {
        const { call } = await import('./state.js');
        const imported = await call('project:importPaths', files);
        emit('assetsChanged');
        for (const p of imported) if (/\.(glb|gltf|fbx|obj)$/i.test(p) || (this.mode2d && /\.(png|jpe?g|webp|gif|bmp)$/i.test(p))) await this.dropAsset(p, e);
      }
    });
  }

  async dropAsset(path, e) {
    const p = this.groundPoint(e);
    const pos = [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)];
    if (/\.(glb|gltf|fbx|obj)$/i.test(path)) {
      const name = path.split('/').pop().replace(/\.(glb|gltf|fbx|obj)$/i, '');
      const d = await this.modelDefaults(path);
      addObject('model', { name, props: { model: path, ...d.props }, transform: { position: pos, scale: d.scale } });
      log('info', `Added model ${path}`);
    } else if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(path)) {
      if (this.mode2d) pos[2] = 0;
      addObject('sprite', { name: path.split('/').pop().replace(/\.[^.]+$/, ''), props: { image: path, color: '#ffffff' }, transform: { position: pos } });
      log('info', `Added sprite ${path}`);
    } else if (/\.vfx\.json$/i.test(path)) {
      addObject('vfx', { name: path.split('/').pop().replace(/\.vfx\.json$/i, ''), props: { effect: path, autoplay: true }, transform: { position: pos } });
      log('info', `Added effect ${path}`);
    } else if (/\.anim\.json$/i.test(path)) {
      const hit = this.pick(e);
      const def = hit && getObject(hit.id);
      if (!def || def.type !== 'model') return log('warn', 'Drop an anim graph onto a model to use it.');
      updateObject(def.id, { animation: { graph: path } });
      selectObject(def.id);
      log('info', `${def.name} now uses anim graph ${path}`);
    } else if (/\.(js|vs\.json|bt\.json)$/i.test(path)) {
      const hit = this.pick(e);
      if (!hit) return log('warn', 'Drop a script onto an object to attach it.');
      const def = getObject(hit.id);
      updateObject(hit.id, { scripts: [...(def.scripts || []), { src: path, params: {} }] });
      selectObject(hit.id);
      log('info', `Attached ${path} to ${def.name}`);
    } else if (/\.scene\.json$/i.test(path)) {
      emit('openSceneRequest', path);
    }
  }

  focus(id) {
    const obj = this.objects.get(id);
    if (!obj) return;
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.isEmpty() ? obj.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
    const size = box.isEmpty() ? 2 : Math.max(box.getSize(new THREE.Vector3()).length(), 1);
    if (this.mode2d) return this._look2d(c, size * 1.2);
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, size * 1.6 + 1);
  }

  frameAll() {
    setTimeout(() => {
      // 2D: start on what the main orthographic camera sees
      const camDef = this.mode2d && (state.scene?.objects.find((o) => o.id === state.scene.settings?.mainCamera) || state.scene?.objects.find((o) => o.type === 'camera'));
      if (camDef?.props?.projection === 'orthographic') {
        const p = camDef.transform.position;
        return this._look2d(new THREE.Vector3(p[0], p[1], 0), (camDef.props.size ?? 5) * 2 * 1.25);
      }
      const box = new THREE.Box3();
      // camera frames are editor helpers: leave them out so a big camera view doesn't zoom everything out
      this.root.traverse((o) => { if (o.isMesh && !o.userData.editorIcon && !o.userData.outline) box.expandByObject(o, false); });
      if (box.isEmpty()) box.setFromObject(this.root);
      if (box.isEmpty()) { if (this.mode2d) this._look2d(new THREE.Vector3(), 14); return; }
      const c = box.getCenter(new THREE.Vector3()), s = Math.min(box.getSize(new THREE.Vector3()).length(), 60);
      if (this.mode2d) { const sz = box.getSize(new THREE.Vector3()); return this._look2d(c, Math.min(Math.max(sz.y, sz.x * 9 / 16, 4) * 1.15, 200)); }
      this.orbit.target.copy(c);
      this.camera.position.copy(c).add(new THREE.Vector3(0.55, 0.5, 0.75).multiplyScalar(s * 0.9 + 4));
    }, 300);
  }

  // 2D: centre the view on c with about `height` units visible top to bottom
  _look2d(c, height) {
    this.orbit.target.set(c.x, c.y, 0);
    this.camera.position.set(c.x, c.y, 500);
    this.camera.zoom = (this.camera.userData.orthoSize * 2) / Math.max(height, 0.5);
    this.camera.updateProjectionMatrix();
    this.orbit.update();
  }

  clips(id) { return (this.objects.get(id)?.userData.animations || []).map((c) => c.name); }

  async modelInfo(path) {
    const gltf = await loadGLTF(new URL(path, 'blackshark://project/').href);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const size = box.getSize(new THREE.Vector3());
    const materials = new Set();
    gltf.scene.traverse((m) => { if (m.isMesh) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => materials.add(x.name)); });
    return { path, clips: gltf.animations.map((a) => ({ name: a.name, seconds: +a.duration.toFixed(2) })), size: size.toArray().map((n) => +n.toFixed(3)), materials: [...materials] };
  }

  // Sensible defaults when a model is placed: fix centimetre-sized models (Unreal, Mixamo, Unity FBX
  // exported at 100x) and apply textures found by the Unity/Unreal importers (<model>.materials.json).
  async modelDefaults(path) {
    const out = { props: {}, scale: [1, 1, 1] };
    try {
      const info = await this.modelInfo(path);
      const h = Math.max(...info.size);
      if (h > 30) out.scale = [0.01, 0.01, 0.01];
    } catch (e) { log('warn', `Could not read ${path}: ${e.message}`); }
    try {
      const { call } = await import('./state.js');
      const side = `${path}.materials.json`;
      if (await call('project:exists', side)) out.props.materials = JSON.parse(await call('project:readText', side));
    } catch { /* no sidecar */ }
    return out;
  }

  reloadVfx() { clearVfxCache(); for (const [id] of this.keys) if (getObject(id)?.type === 'vfx') this.keys.set(id, ''); this.requestSync(); }

  reloadModel(path) { clearModelCache(new URL(path, 'blackshark://project/').href); for (const id of this.keys.keys()) this.keys.set(id, ''); this.requestSync(); }

  // ---------- Play mode ----------
  async play() {
    if (state.playing) return;
    state.playing = true;
    this.gizmo.detach(); this.selBox.visible = false;
    this.container.classList.add('playing');
    document.getElementById('vp-playing').classList.remove('hidden');
    emit('playState', true);
    this.runtime = new GameRuntime({
      renderer: this.renderer, canvas: this.canvas, uiRoot: this.uiRoot, baseUrl: 'blackshark://project/',
      log: (level, ...m) => log(level, ...m), project: { ...(state.project?.meta || {}), cacheBust: true },
    });
    try { await this.runtime.start(state.scene); this.canvas.focus(); }
    catch (e) { log('error', 'Play failed: ' + (e.stack || e.message)); this.stop(); }
  }

  stop() {
    if (!state.playing) return;
    try { this.runtime?.stop(); } catch (e) { log('error', e.message); }
    this.runtime = null;
    state.playing = false;
    this.uiRoot.innerHTML = '';
    this.container.classList.remove('playing');
    document.getElementById('vp-playing').classList.add('hidden');
    this.resize();
    this._applyGraphics();
    this._onSelect(state.selection);
    emit('playState', false);
    log('info', '■ Stopped');
  }
}
