// BlackShark Engine runtime.
// The same code runs inside the editor (Play mode) and in exported web builds.
// A scene is plain JSON (see docs/FORMAT.md); this file turns it into a Three.js
// scene, runs object scripts, physics (Rapier) and animations.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { VisualScript } from './visual-script.js';
import { BehaviourTree } from './behaviour-tree.js';
import { AnimController } from './anim-graph.js';
import { VFXSystem, loadVfx } from './vfx.js';
import { buildLook, LOOKS } from './builtin-models.js';
export { LOOKS };
import { DialogueRunner } from './dialogue.js';
import { Graphics, resolveGraphics, GRAPHICS_STYLES } from './graphics.js';
import { InputMapper } from './input-map.js';

export { THREE };
export { VisualScript, BehaviourTree, AnimController, VFXSystem, loadVfx, DialogueRunner, Graphics, resolveGraphics, GRAPHICS_STYLES };

// Camera shake: a sum of decaying shakes turned into a smooth noise offset (position + roll).
export class CameraShake {
  constructor() { this.enabled = true; this.strength = 1; this.shakes = []; this.t = 0; this._saved = null; }
  add(amount = 0.4, duration = 0.35, frequency = 18) { if (this.enabled && amount > 0) this.shakes.push({ amount, duration: Math.max(duration, 0.01), frequency, age: 0 }); }
  stop() { this.shakes.length = 0; }
  get active() { return this.shakes.length > 0; }
  update(dt) {
    this.t += dt;
    for (const s of this.shakes) s.age += dt;
    this.shakes = this.shakes.filter((s) => s.age < s.duration);
  }
  // offset in camera space: [x, y, roll]
  offset() {
    let x = 0, y = 0, r = 0;
    for (const s of this.shakes) {
      const k = s.amount * this.strength * (1 - s.age / s.duration) ** 2;
      const t = this.t * s.frequency;
      x += k * (Math.sin(t * 1.0) * 0.6 + Math.sin(t * 2.3 + 1.7) * 0.4);
      y += k * (Math.sin(t * 1.3 + 0.5) * 0.6 + Math.sin(t * 2.9 + 3.1) * 0.4);
      r += k * 0.08 * Math.sin(t * 0.9 + 2.2);
    }
    return [x, y, r];
  }
  // move the camera for one render, then restore()
  apply(cam) {
    if (!this.shakes.length || !cam) return;
    const [x, y, r] = this.offset();
    const scale = cam.isOrthographicCamera ? (cam.userData.orthoSize ?? 5) / 5 : 1;
    this._saved = [cam, cam.position.clone(), cam.quaternion.clone()];
    cam.translateX(x * scale); cam.translateY(y * scale); cam.rotateZ(r);
    cam.updateMatrixWorld();
  }
  restore() {
    if (!this._saved) return;
    const [cam, p, q] = this._saved;
    cam.position.copy(p); cam.quaternion.copy(q); cam.updateMatrixWorld();
    this._saved = null;
  }
}

const DEG = Math.PI / 180;
export const PRIMITIVES = ['box', 'sphere', 'cylinder', 'capsule', 'cone', 'torus', 'plane'];
export const OBJECT_TYPES = {
  sprite: 'Sprite', box: 'Box', sphere: 'Sphere', cylinder: 'Cylinder', capsule: 'Capsule', cone: 'Cone', torus: 'Torus',
  plane: 'Plane', model: 'Model', light: 'Light', camera: 'Camera', empty: 'Empty', vfx: 'VFX',
};

// 2D sprites: a flat, unlit picture (or a coloured rectangle / circle when there is no image).
export const SPRITE_DEFAULTS = {
  image: '', color: '#ffffff', shape: 'rect', pixelsPerUnit: 100, pixelArt: false,
  flipX: false, flipY: false, opacity: 1, layer: 0, columns: 1, rows: 1, frame: 0, animations: {},
};

// "0-3,6,8-9" or [0,1,2] -> [0,1,2,...]
export function parseFrames(frames) {
  if (Array.isArray(frames)) return frames.map((n) => Math.max(0, Math.floor(+n) || 0));
  const out = [];
  for (const part of String(frames ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) { const a = +m[1], b = +m[2]; for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) out.push(i); }
    else if (/^\d+$/.test(part)) out.push(+part);
  }
  return out;
}

// UV window of one cell of a sprite sheet (cells numbered left to right, top to bottom).
export function spriteFrameUV(frame, columns = 1, rows = 1) {
  const cols = Math.max(1, columns | 0), rws = Math.max(1, rows | 0);
  const i = ((frame | 0) % (cols * rws) + cols * rws) % (cols * rws);
  const c = i % cols, r = Math.floor(i / cols);
  return { offsetX: c / cols, offsetY: 1 - (r + 1) / rws, repeatX: 1 / cols, repeatY: 1 / rws };
}

// Plays named frame animations on a sprite: props.animations = { run: { frames: "0-5", fps: 10, loop: true } }.
export class SpriteAnimator {
  constructor(mesh, props) {
    this.mesh = mesh;
    this.props = props;
    this.animations = props.animations || {};
    this.columns = props.columns || 1; this.rows = props.rows || 1;
    this.anim = null; this.name = null; this.index = 0; this.time = 0; this.speed = 1; this.finished = false;
    this.onFinish = null;
    this._flipX = !!props.flipX; this._flipY = !!props.flipY;
    this.setFrame(props.frame || 0);
    this._applyFlip();
  }
  get clips() { return Object.keys(this.animations); }
  get current() { return this.name; }
  get flipX() { return this._flipX; }
  set flipX(v) { this._flipX = !!v; this._applyFlip(); }
  get flipY() { return this._flipY; }
  set flipY(v) { this._flipY = !!v; this._applyFlip(); }
  _applyFlip() { this.mesh.scale.x = Math.abs(this.mesh.scale.x) * (this._flipX ? -1 : 1); this.mesh.scale.y = Math.abs(this.mesh.scale.y) * (this._flipY ? -1 : 1); }
  setFrame(frame) {
    this.frame = frame;
    const map = this.mesh.material.map;
    if (!map) return;
    const uv = spriteFrameUV(frame, this.columns, this.rows);
    map.offset.set(uv.offsetX, uv.offsetY);
    map.repeat.set(uv.repeatX, uv.repeatY);
  }
  play(name, { restart = false, speed = 1, loop } = {}) {
    const a = this.animations[name] || Object.entries(this.animations).find(([k]) => k.toLowerCase() === String(name).toLowerCase())?.[1];
    if (!a) return false;
    if (this.name === name && !restart && !this.finished) { this.speed = speed; return true; }
    this.anim = { frames: parseFrames(a.frames), fps: a.fps ?? 10, loop: loop ?? (a.loop !== false) };
    if (!this.anim.frames.length) this.anim.frames = [0];
    this.name = name; this.index = 0; this.time = 0; this.speed = speed; this.finished = false;
    this.setFrame(this.anim.frames[0]);
    return true;
  }
  stop() { this.anim = null; this.name = null; }
  update(dt) {
    const a = this.anim;
    if (!a || this.finished || a.fps <= 0) return;
    this.time += dt * this.speed;
    const step = 1 / a.fps;
    while (this.time >= step) {
      this.time -= step;
      if (this.index + 1 < a.frames.length) this.index++;
      else if (a.loop) this.index = 0;
      else { this.finished = true; const cb = this.onFinish; if (cb) cb(this.name); break; }
    }
    this.setFrame(a.frames[this.index]);
  }
}

// Orthographic camera: props.size is half the visible height in units (like Unity's orthographic size).
export function fitCamera(cam, w, h) {
  const aspect = (w || 1) / (h || 1);
  if (cam.isOrthographicCamera) {
    const s = cam.userData.orthoSize ?? 5;
    cam.left = -s * aspect; cam.right = s * aspect; cam.top = s; cam.bottom = -s;
  } else if (cam.isPerspectiveCamera) cam.aspect = aspect;
  cam.updateProjectionMatrix();
}

export function uid() {
  return 'o_' + Math.random().toString(36).slice(2, 10);
}

const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);
export function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }
export function deepMerge(target, patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (isPlain(v) && isPlain(target[k])) deepMerge(target[k], v);
    else target[k] = clone(v);
  }
  return target;
}

// ---------- object definitions ----------

export function defaultObject(type, extra = {}) {
  const def = {
    id: uid(), name: OBJECT_TYPES[type] || type, type, parent: null, visible: true,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    props: {}, physics: { body: 'none' }, scripts: [],
  };
  if (PRIMITIVES.includes(type)) {
    def.props = { color: '#e8a33d', toon: true, outline: true, castShadow: true, receiveShadow: true };
    if (type !== 'plane') def.transform.position = [0, type === 'capsule' ? 1 : 0.5, 0];
  }
  if (type === 'plane') {
    def.name = 'Ground';
    def.transform.scale = [20, 1, 20];
    Object.assign(def.props, { color: '#6b8f4e', outline: false, castShadow: false });
  }
  if (type === 'model') {
    def.props = { model: '', toon: false, outline: false, castShadow: true, receiveShadow: true };
    def.animation = { clip: '', autoplay: true, loop: true };
  }
  if (type === 'sprite') {
    def.props = { ...clone(SPRITE_DEFAULTS), color: '#5aa9e6' };
    def.animation = { clip: '', autoplay: true };
  }
  if (type === 'vfx') {
    def.props = { effect: '', autoplay: true };
    def.transform.position = [0, 0.5, 0];
  }
  if (type === 'light') {
    def.name = 'Sun';
    def.props = { kind: 'directional', color: '#ffffff', intensity: 2.5, castShadow: true };
    def.transform.position = [6, 12, 6];
  }
  if (type === 'camera') {
    def.name = 'Main Camera';
    def.props = { fov: 60, near: 0.1, far: 1000 };
    def.transform.position = [0, 5, 12];
    def.transform.rotation = [-18, 0, 0];
    if (extra.props?.projection === 'orthographic') {
      def.props = { projection: 'orthographic', size: 5, near: 0.1, far: 1000 };
      def.transform.position = [0, 0, 10];
      def.transform.rotation = [0, 0, 0];
    }
  }
  return deepMerge(def, extra);
}

export function defaultScene(name = 'main', mode = '3d') {
  return {
    format: 'blackshark-scene', version: 1, name,
    settings: {
      background: mode === '2d' ? '#1b1d2b' : '#9fd3f0', ambientColor: '#ffffff', ambientIntensity: 1.2,
      gravity: -9.81, mainCamera: null, fog: false, fogNear: 30, fogFar: 120,
    },
    objects: [],
  };
}

// ---------- materials / meshes ----------

// ---------- model loading: glTF / GLB, FBX, OBJ (+MTL); TGA textures ----------
export const MODEL_EXT = /\.(glb|gltf|fbx|obj)$/i;
const manager = new THREE.LoadingManager();
manager.addHandler(/\.tga$/i, new TGALoader(manager));
const loaders = {
  gltf: new GLTFLoader(manager), glb: null, fbx: new FBXLoader(manager), obj: null,
};
loaders.glb = loaders.gltf;
const modelCache = new Map();
const textureCache = new Map();
const extOf = (url) => (new URL(url, 'http://x/').pathname.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

async function loadObj(url) {
  const obj = new OBJLoader(manager);
  const mtlUrl = url.replace(/\.obj(\?.*)?$/i, '.mtl');
  try {
    const res = await fetch(mtlUrl);
    if (res.ok) {
      const mtl = new MTLLoader(manager).parse(await res.text(), mtlUrl.slice(0, mtlUrl.lastIndexOf('/') + 1));
      mtl.preload();
      obj.setMaterials(mtl);
    }
  } catch { /* no .mtl next to the .obj */ }
  return obj.loadAsync(url);
}

// Returns { scene, animations } whatever the file type.
async function loadModelUncached(url) {
  const ext = extOf(url);
  if (ext === 'glb' || ext === 'gltf') { const g = await loaders.gltf.loadAsync(url); return { scene: g.scene, animations: g.animations || [] }; }
  if (ext === 'fbx') {
    const g = await loaders.fbx.loadAsync(url);
    // FBXLoader stands Z-up files (Unreal, 3ds Max) upright by rotating the root it returns, but an
    // animated root bone would overwrite that rotation. Move it onto a wrapper the clips don't touch.
    const wrap = new THREE.Group();
    wrap.name = g.name || 'fbx';
    wrap.rotation.copy(g.rotation);
    g.rotation.set(0, 0, 0);
    wrap.add(g);
    return { scene: wrap, animations: g.animations || [] };
  }
  if (ext === 'obj') { const g = await loadObj(url); return { scene: g, animations: [] }; }
  throw new Error(`Unsupported model type ".${ext}" (use .glb, .gltf, .fbx or .obj)`);
}
export function loadModel(url) {
  if (!modelCache.has(url)) modelCache.set(url, loadModelUncached(url).catch((e) => { modelCache.delete(url); throw e; }));
  return modelCache.get(url);
}
export const loadGLTF = loadModel;
export function clearModelCache(url) { url ? modelCache.delete(url) : modelCache.clear(); textureCache.clear(); }

// Animation clips from other files (e.g. Mixamo "without skin" FBX). Generic clip names get the file name.
export async function loadAnimationFiles(paths, baseUrl, log) {
  const clips = [];
  for (const p of paths || []) {
    try {
      const m = await loadModel(new URL(p, baseUrl).href);
      const base = p.split('/').pop().replace(/\.[^.]+$/, '');
      m.animations.forEach((c, i) => {
        const clip = c.clone();
        if (!clip.name || /^(mixamo\.com|take 001|animation|armature\|.*mixamo.*|default)$/i.test(clip.name) || m.animations.length === 1) clip.name = m.animations.length > 1 ? `${base}_${i}` : base;
        clips.push(clip);
      });
    } catch (e) { log?.('error', `Could not load animations from ${p}: ${e.message || e}`); }
  }
  return clips;
}

export function loadTexture(url) {
  if (!textureCache.has(url)) {
    const p = (extOf(url) === 'tga' ? new TGALoader(manager) : new THREE.TextureLoader(manager)).loadAsync(url).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = extOf(url) === 'tga' ? false : t.flipY; return t; });
    textureCache.set(url, p.catch((e) => { textureCache.delete(url); throw e; }));
  }
  return textureCache.get(url);
}

// props.materials: { "<material name>" | "*": { map: "assets/x.png", color: "#hex" } }
async function applyMaterialOverrides(root, overrides, baseUrl, log) {
  if (!overrides || !Object.keys(overrides).length) return;
  const jobs = [];
  root.traverse((m) => {
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    mats.forEach((mat) => {
      const o = overrides[mat.name] || overrides[mat.name?.replace(/\.\d+$/, '')] || overrides['*'];
      if (!o) return;
      if (o.color && mat.color) mat.color.set(o.color);
      if (o.map) jobs.push(loadTexture(new URL(o.map, baseUrl).href).then((t) => { mat.map = t; if (mat.color && !o.color) mat.color.set('#ffffff'); mat.needsUpdate = true; })
        .catch((e) => log?.('warn', `Texture ${o.map}: ${e.message || e}`)));
    });
  });
  await Promise.all(jobs);
}

let toonGradient;
function getToonGradient() {
  if (!toonGradient) {
    toonGradient = new THREE.DataTexture(new Uint8Array([80, 170, 255]), 3, 1, THREE.RedFormat);
    toonGradient.minFilter = toonGradient.magFilter = THREE.NearestFilter;
    toonGradient.needsUpdate = true;
  }
  return toonGradient;
}

export function makeMaterial(props = {}) {
  const color = new THREE.Color(props.color || '#cccccc');
  const m = props.toon ? new THREE.MeshToonMaterial({ color, gradientMap: getToonGradient() })
    : new THREE.MeshStandardMaterial({ color, roughness: props.roughness ?? 0.7, metalness: props.metalness ?? 0 });
  // glow (pairs with bloom in the stylized / realistic graphics styles)
  if (props.emissive) { m.emissive.set(props.emissive); m.emissiveIntensity = props.emissiveIntensity ?? 1; }
  if (props.opacity != null && props.opacity < 1) { m.transparent = true; m.opacity = props.opacity; m.depthWrite = props.opacity > 0.5; }
  return m;
}

function toToon(mat) {
  const m = new THREE.MeshToonMaterial({ gradientMap: getToonGradient() });
  if (mat.color) m.color.copy(mat.color);
  if (mat.map) m.map = mat.map;
  m.transparent = mat.transparent; m.opacity = mat.opacity; m.alphaTest = mat.alphaTest;
  return m;
}

function primitiveGeometry(type) {
  switch (type) {
    case 'box': return new THREE.BoxGeometry(1, 1, 1);
    case 'sphere': return new THREE.SphereGeometry(0.5, 32, 16);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
    case 'capsule': return new THREE.CapsuleGeometry(0.5, 1, 8, 16);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 32);
    case 'torus': return new THREE.TorusGeometry(0.5, 0.12, 16, 48);
    case 'plane': return new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  }
  return new THREE.BoxGeometry(1, 1, 1);
}

// A built-in detailed model (mannequin, car, plane) as the object's look. Body parts share the object's material,
// so scripts that recolour or flash this.object.material still work.
function addLook(obj, p, scale) {
  const look = buildLook(p.look, obj.material || makeMaterial(p), { arms: !!p.arms });
  if (!look) return;
  look.userData.lookModel = true;
  obj.add(look);
  look.traverse((m) => { if (!m.isMesh) return; m.castShadow = p.castShadow !== false; m.receiveShadow = p.receiveShadow !== false; });
  if (p.outline) { const ms = []; look.traverse((m) => { if (m.isMesh && !m.material.transparent) ms.push(m); }); ms.forEach((m) => addOutline(m, (p.outlineWidth ?? 0.03) * 0.7, avg(scale))); }
  if (look.userData.rig) obj.userData.rig = look.userData.rig;
}

// Ink outline: a back-face hull pushed out along the normals (works on skinned meshes too).
function addOutline(mesh, width, avgScale) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x141414, side: THREE.BackSide });
  const w = (width ?? 0.03) / Math.max(avgScale, 0.0001);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\ntransformed += normalize(normal) * ${w.toFixed(5)};`);
  };
  let hull;
  if (mesh.isSkinnedMesh) {
    hull = new THREE.SkinnedMesh(mesh.geometry, mat);
    hull.bind(mesh.skeleton, mesh.bindMatrix);
  } else {
    hull = new THREE.Mesh(mesh.geometry, mat);
  }
  hull.userData.outline = true;
  hull.raycast = () => {};
  mesh.add(hull);
}

const avg = (s) => (Math.abs(s[0]) + Math.abs(s[1]) + Math.abs(s[2])) / 3;

export function applyTransform(obj, t = {}) {
  const p = t.position || [0, 0, 0], r = t.rotation || [0, 0, 0], s = t.scale || [1, 1, 1];
  obj.position.set(p[0], p[1], p[2]);
  obj.rotation.set(r[0] * DEG, r[1] * DEG, r[2] * DEG);
  obj.scale.set(s[0], s[1], s[2]);
}
export function readTransform(obj) {
  const r = (n) => Math.round(n * 1000) / 1000;
  return {
    position: obj.position.toArray().map(r),
    rotation: [obj.rotation.x, obj.rotation.y, obj.rotation.z].map((a) => r(a / DEG)),
    scale: obj.scale.toArray().map(r),
  };
}

// Build one Three.js object from a definition (children are attached by buildSceneGraph).
export async function buildObject(def, ctx = {}) {
  const p = def.props || {};
  const scale = def.transform?.scale || [1, 1, 1];
  let obj;
  if (PRIMITIVES.includes(def.type)) {
    const lookModel = p.look && LOOKS[def.type]?.includes(p.look);
    obj = new THREE.Mesh(lookModel ? new THREE.BufferGeometry() : primitiveGeometry(def.type), makeMaterial(p));
    obj.castShadow = p.castShadow !== false;
    obj.receiveShadow = p.receiveShadow !== false;
    if (lookModel) addLook(obj, p, scale);
    else if (p.outline) addOutline(obj, p.outlineWidth, avg(scale));
  } else if (def.type === 'model') {
    obj = new THREE.Group();
    obj.userData.animations = [];
    if (p.model) {
      try {
        const gltf = await loadModel(new URL(p.model, ctx.baseUrl).href);
        const inst = cloneSkinned(gltf.scene);
        inst.traverse((m) => {
          if (!m.isMesh) return;
          m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
        });
        await applyMaterialOverrides(inst, p.materials, ctx.baseUrl, ctx.log);
        inst.traverse((m) => {
          if (!m.isMesh) return;
          m.castShadow = p.castShadow !== false;
          m.receiveShadow = p.receiveShadow !== false;
          if (p.toon) m.material = Array.isArray(m.material) ? m.material.map(toToon) : toToon(m.material);
          if (p.color && p.tint) m.material.color?.set(p.color);
        });
        if (p.outline) {
          const meshes = [];
          inst.traverse((m) => { if (m.isMesh) meshes.push(m); });
          meshes.forEach((m) => addOutline(m, p.outlineWidth, avg(scale)));
        }
        obj.add(inst);
        const extra = await loadAnimationFiles(p.animationFiles, ctx.baseUrl, ctx.log);
        obj.userData.animations = [...(gltf.animations || []), ...extra];
      } catch (e) {
        ctx.log?.('error', `Could not load model "${p.model}" for ${def.name}: ${e.message || e}`);
        const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
          new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: true }));
        obj.add(box);
      }
    }
  } else if (def.type === 'light') {
    const color = new THREE.Color(p.color || '#ffffff');
    const i = p.intensity ?? 1;
    switch (p.kind) {
      case 'point': obj = new THREE.PointLight(color, i * 10, p.distance ?? 0, 2); break;
      case 'spot': obj = new THREE.SpotLight(color, i * 10, p.distance ?? 0, (p.angle ?? 30) * DEG, 0.3, 2); break;
      case 'hemisphere': obj = new THREE.HemisphereLight(color, new THREE.Color(p.groundColor || '#445533'), i); break;
      case 'ambient': obj = new THREE.AmbientLight(color, i); break;
      default: obj = new THREE.DirectionalLight(color, i);
    }
    if (p.castShadow && obj.shadow) {
      obj.castShadow = true;
      obj.shadow.mapSize.set(2048, 2048);
      obj.shadow.bias = -0.0005;
      const c = obj.shadow.camera;
      if (c.isOrthographicCamera) { const r = p.shadowRange ?? 30; c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.far = 200; }
    }
  } else if (def.type === 'vfx') {
    obj = new THREE.Group();
    if (p.effect) {
      try {
        const json = await loadVfx(p.effect, ctx.baseUrl, { fresh: !!ctx.freshVfx });
        const sys = new VFXSystem(json, { baseUrl: ctx.baseUrl });
        obj.add(sys.object);
        obj.userData.vfx = sys;
        if (p.autoplay !== false) sys.play();
      } catch (e) { ctx.log?.('error', `Could not load effect "${p.effect}" for ${def.name}: ${e.message || e}`); }
    }
  } else if (def.type === 'sprite') {
    obj = await buildSprite(def, ctx);
  } else if (def.type === 'camera') {
    if (p.projection === 'orthographic') {
      obj = new THREE.OrthographicCamera(-1, 1, 1, -1, p.near ?? 0.1, p.far ?? 1000);
      obj.userData.orthoSize = p.size ?? 5;
      fitCamera(obj, 16, 9);
    } else obj = new THREE.PerspectiveCamera(p.fov ?? 60, 1, p.near ?? 0.1, p.far ?? 1000);
  } else {
    obj = new THREE.Group();
    if (def.type === 'empty' && p.look && LOOKS.empty.includes(p.look)) addLook(obj, p, scale);
  }
  obj.name = def.name || def.type;
  obj.userData.blacksharkId = def.id;
  obj.userData.def = def;
  obj.visible = def.visible !== false;
  applyTransform(obj, def.transform);
  return obj;
}

// A sprite is a Group (transform, physics) holding the quad mesh (flip, frames).
// Its size in units is the image cell size / pixelsPerUnit, or 1 x 1 without an image; scale the object to resize.
async function buildSprite(def, ctx) {
  const p = { ...SPRITE_DEFAULTS, ...(def.props || {}) };
  const obj = new THREE.Group();
  let map = null, w = 1, h = 1;
  if (p.image) {
    try {
      const base = await loadTexture(new URL(p.image, ctx.baseUrl).href);
      map = base.clone();
      map.colorSpace = THREE.SRGBColorSpace;
      if (p.pixelArt) { map.magFilter = THREE.NearestFilter; map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; }
      map.needsUpdate = true;
      const img = base.image;
      const ppu = p.pixelsPerUnit > 0 ? p.pixelsPerUnit : 100;
      w = (img?.width || 100) / Math.max(1, p.columns | 0) / ppu;
      h = (img?.height || 100) / Math.max(1, p.rows | 0) / ppu;
    } catch (e) { ctx.log?.('error', `Could not load sprite image "${p.image}" for ${def.name}: ${e.message || e}`); }
  }
  const geo = !map && p.shape === 'circle' ? new THREE.CircleGeometry(0.5, 40) : new THREE.PlaneGeometry(w, h);
  const mat = new THREE.MeshBasicMaterial({
    map, color: new THREE.Color(p.color || '#ffffff'), transparent: true, opacity: p.opacity ?? 1,
    alphaTest: map ? 0.01 : 0, side: THREE.DoubleSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = p.layer || 0;
  mesh.userData.spriteMesh = true;
  obj.add(mesh);
  obj.userData.spriteSize = [w, h];
  obj.userData.sprite = new SpriteAnimator(mesh, p);
  return obj;
}

// Parent an object. A child with props.hold ('right' / 'left') of a mannequin goes into that hand.
export function attachChild(parent, obj, def) {
  const hold = def?.props?.hold;
  const rig = parent?.userData?.rig;
  if (hold && rig) {
    const sock = rig.socket(hold);
    if (obj.parent !== sock) sock.add(obj);
    if (hold !== 'left' || !rig.hold) rig.hold = ['sword', 'pistol', 'rifle'].includes(def.props.look) ? def.props.look : 'item';
    return;
  }
  if (obj.parent !== parent) parent.add(obj);
}

// Build every object of a scene and parent them. Returns Map<id, Object3D>.
export async function buildSceneGraph(scene, root, ctx = {}) {
  const map = new Map();
  const built = await Promise.all(scene.objects.map((d) => buildObject(d, ctx)));
  scene.objects.forEach((d, i) => map.set(d.id, built[i]));
  for (const d of scene.objects) {
    const obj = map.get(d.id);
    const parent = d.parent && map.get(d.parent);
    attachChild(parent || root, obj, d);
  }
  return map;
}

export function applySceneSettings(threeScene, settings = {}) {
  threeScene.background = new THREE.Color(settings.background || '#9fd3f0');
  let amb = threeScene.getObjectByName('__ambient');
  if (!amb) { amb = new THREE.HemisphereLight(0xffffff, 0x667755, 1); amb.name = '__ambient'; threeScene.add(amb); }
  amb.color.set(settings.ambientColor || '#ffffff');
  amb.intensity = settings.ambientIntensity ?? 1.2;
  threeScene.fog = settings.fog ? new THREE.Fog(threeScene.background, settings.fogNear ?? 30, settings.fogFar ?? 120) : null;
}

// ---------- input ----------

const KEY_ALIASES = { space: 'Space', enter: 'Enter', shift: 'ShiftLeft', ctrl: 'ControlLeft', escape: 'Escape', esc: 'Escape',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', tab: 'Tab' };
function keyCode(k) {
  if (!k) return k;
  if (k.length === 1) return /[0-9]/.test(k) ? 'Digit' + k : 'Key' + k.toUpperCase();
  return KEY_ALIASES[k.toLowerCase()] || k;
}

export class Input {
  constructor(target) {
    this.target = target;
    this.down = new Set(); this.justDown = new Set(); this.justUp = new Set();
    this.mouse = { x: 0, y: 0, dx: 0, dy: 0, buttons: new Set(), justDown: new Set(), wheel: 0 };
    const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName) || e.target?.isContentEditable;
    this._kd = (e) => { if (typing(e)) return; if (!this.down.has(e.code)) this.justDown.add(e.code); this.down.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); };
    this._ku = (e) => { this.down.delete(e.code); this.justUp.add(e.code); };
    this._blur = () => this.down.clear();
    this._mm = (e) => { const r = target.getBoundingClientRect(); this.mouse.x = (e.clientX - r.left) / r.width * 2 - 1;
      this.mouse.y = -((e.clientY - r.top) / r.height * 2 - 1); this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; };
    this._md = (e) => {
      if (e.clientX != null && e.isTrusted) { const r = target.getBoundingClientRect(); this.mouse.x = (e.clientX - r.left) / r.width * 2 - 1; this.mouse.y = -((e.clientY - r.top) / r.height * 2 - 1); }
      this.mouse.buttons.add(e.button); this.mouse.justDown.add(e.button);
    };
    this._mu = (e) => this.mouse.buttons.delete(e.button);
    this._wh = (e) => { this.mouse.wheel += e.deltaY; };
    window.addEventListener('keydown', this._kd); window.addEventListener('keyup', this._ku);
    window.addEventListener('blur', this._blur);
    target.addEventListener('pointermove', this._mm); target.addEventListener('pointerdown', this._md);
    window.addEventListener('pointerup', this._mu); target.addEventListener('wheel', this._wh, { passive: true });
  }
  held(k) { return this.down.has(keyCode(k)); }
  pressed(k) { return this.justDown.has(keyCode(k)); }
  released(k) { return this.justUp.has(keyCode(k)); }
  axis(neg, pos) { return (this.held(pos) ? 1 : 0) - (this.held(neg) ? 1 : 0); }
  mouseHeld(b = 0) { return this.mouse.buttons.has(b); }
  clicked(b = 0) { return this.mouse.justDown.has(b); }
  // Mouse look: lockPointer() on a click (browsers need a user gesture). mouse.dx/dy keep working while locked.
  lockPointer() { if (this.virtualLook) return; if (document.pointerLockElement !== this.target) this.target.requestPointerLock?.()?.catch?.(() => {}); }
  unlockPointer() { if (document.pointerLockElement) document.exitPointerLock(); }
  // true while the mouse is captured, or while a gamepad / touch screen is steering (no mouse to capture)
  get pointerLocked() { return document.pointerLockElement === this.target || !!this.virtualLook; }
  // Input actions (project.json "input"; edit them in Input Setup). Work for keyboard, gamepad and touch.
  action(name) { return this.mapper?.action(name) ?? false; }
  actionPressed(name) { return this.mapper?.pressed(name) ?? false; }
  actionReleased(name) { return this.mapper?.released(name) ?? false; }
  vector(name) { return this.mapper?.vector(name) ?? { x: 0, y: 0 }; }
  get device() { return this.mapper?.device || 'keyboard'; }
  get gamepad() { return this.mapper?.pad || null; }
  vibrate(strength, ms) { this.mapper?.vibrate(strength, ms); }
  endFrame() { this.justDown.clear(); this.justUp.clear(); this.mouse.justDown.clear(); this.mouse.dx = this.mouse.dy = 0; this.mouse.wheel = 0; }
  dispose() {
    this.unlockPointer();
    window.removeEventListener('keydown', this._kd); window.removeEventListener('keyup', this._ku);
    window.removeEventListener('blur', this._blur);
    this.target.removeEventListener('pointermove', this._mm); this.target.removeEventListener('pointerdown', this._md);
    window.removeEventListener('pointerup', this._mu); this.target.removeEventListener('wheel', this._wh);
  }
}

// ---------- physics ----------

let RAPIER = null;
async function getRapier() {
  if (!RAPIER) {
    const mod = await import('@dimforge/rapier3d-compat');
    RAPIER = mod.default || mod;
    await RAPIER.init();
  }
  return RAPIER;
}

// ---------- runtime ----------

// Base class scripts may extend (optional: plain objects work too).
export class Behaviour {}

export class GameRuntime {
  constructor({ renderer, canvas, uiRoot, baseUrl, log, project }) {
    this.renderer = renderer;
    this.canvas = canvas || renderer.domElement;
    this.uiRoot = uiRoot;
    this.baseUrl = new URL(baseUrl || './', location.href).href;
    this.project = project || {};
    this._log = log || ((level, ...a) => console[level === 'error' ? 'error' : 'log'](...a));
    this.running = false;
    this.vars = {};
  }

  log(level, ...args) { this._log(level, ...args.map((a) => (typeof a === 'string' ? a : safeJson(a)))); }

  async start(sceneJson) {
    this.stop();
    this.sceneJson = clone(sceneJson);
    this._stamp = Date.now(); // one cache-buster per Play session: edited files reload, spawns reuse modules
    const scene = this.scene = new THREE.Scene();
    applySceneSettings(scene, this.sceneJson.settings);
    this.objects = await buildSceneGraph(this.sceneJson, scene, { baseUrl: this.baseUrl, log: (l, m) => this.log(l, m) });

    // camera
    const camId = this.sceneJson.settings?.mainCamera;
    let cam = camId && this.objects.get(camId);
    if (!cam?.isCamera) cam = [...this.objects.values()].find((o) => o.isCamera);
    if (!cam) { cam = new THREE.PerspectiveCamera(60, 1, 0.1, 1000); cam.position.set(0, 5, 12); cam.lookAt(0, 0, 0); scene.add(cam); }
    this.camera = cam;

    this.graphics = this.graphics || new Graphics(this.renderer);
    this.graphics.apply(scene, cam, this.sceneJson.settings?.graphics);
    const shakeCfg = this.sceneJson.settings?.cameraShake || {};
    this.shake = new CameraShake();
    this.shake.enabled = shakeCfg.enabled !== false;
    this.shake.strength = shakeCfg.strength ?? 1;
    this._impactShake = shakeCfg.onImpact ? (shakeCfg.impactThreshold ?? 6) : 0;

    this.input = new Input(this.canvas);
    this.inputMap = new InputMapper(this.input, this.project.input, { uiRoot: this.uiRoot, showTouch: this.project.showTouch });
    this.time = { elapsed: 0, dt: 0, frame: 0 };
    this.scripts = [];
    this.mixers = [];
    this.controllers = [];
    this.vfx = [];
    this.sprites = [];
    this.dialogues = [];
    this.ui = new UI(this.uiRoot);
    this.game = this._makeApi();

    for (const obj of this.objects.values()) { await this._setupAnimation(obj); this._setupSprite(obj); if (obj.userData.vfx) { obj.userData.vfx.onShake = (a, d) => this.shake?.add(a, d); this.vfx.push(obj.userData.vfx); } }
    await this._setupPhysics();
    for (const def of this.sceneJson.objects) await this._attachScripts(this.objects.get(def.id), def);

    this.running = true;
    for (const s of [...this.scripts]) this._call(s, 'start');
    this._last = performance.now();
    this._acc = 0;
    const loop = (t) => { if (!this.running) return; this._raf = requestAnimationFrame(loop); this._frame(t); };
    this._raf = requestAnimationFrame(loop);
    this._resize();
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.canvas);
    this.log('info', `▶ Playing scene "${this.sceneJson.name}"`);
  }

  stop() {
    if (!this.scene) return;
    if (this.running) for (const s of this.scripts || []) this._call(s, 'onDestroy');
    for (const d of this.dialogues || []) d.end();
    this.running = false;
    cancelAnimationFrame(this._raf);
    this._ro?.disconnect();
    this.inputMap?.dispose();
    this.input?.dispose();
    this.ui?.clear();
    this.world?.free?.();
    this.world = null;
    this.shake?.restore();
    this.graphics?.dispose();
    this.graphics = null;
    this.scene = null;
  }

  // 2D mode: project.json "mode": "2d" (or scene settings.mode). Physics then keeps bodies on the XY plane.
  get is2D() { return this.project?.mode === '2d' || this.sceneJson?.settings?.mode === '2d'; }

  _resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this._size = [w, h];
    if (this.camera) fitCamera(this.camera, w, h);
  }

  _setupSprite(obj) {
    const sp = obj.userData.sprite;
    if (!sp) return;
    this.sprites.push(sp);
    const a = obj.userData.def?.animation;
    if (a?.autoplay !== false && sp.clips.length) sp.play(a?.clip && sp.animations[a.clip] ? a.clip : sp.clips[0]);
  }

  _frame(t) {
    const dt = Math.min((t - this._last) / 1000, 0.05);
    this._last = t;
    this.time.dt = dt; this.time.elapsed += dt; this.time.frame++;
    this.inputMap.update(dt);
    // an open dialogue (pause: true, the default) freezes scripts and physics; animations and effects keep playing
    const paused = this.dialogues.some((d) => !d.done && d.opts.pause !== false);
    if (!paused) {
      for (const s of this.scripts) this._call(s, 'update', dt);
      if (this.world) {
        this._acc += dt;
        const step = 1 / 60;
        let n = 0;
        while (this._acc >= step && n < 4) { this._physicsStep(); this._acc -= step; n++; }
      }
      for (const s of this.scripts) this._call(s, 'lateUpdate', dt);
    }
    for (const d of this.dialogues) d.update(dt);
    if (this.dialogues.length) this.dialogues = this.dialogues.filter((d) => !d.done);
    for (const c of this.controllers) { try { c.update(dt); } catch (e) { this.log('error', `${c.src}: ${e.message}`); this.controllers = this.controllers.filter((x) => x !== c); } }
    for (const m of this.mixers) m.update(dt);
    for (const sp of this.sprites) sp.update(dt);
    this.scene.traverse((o) => { if (o.userData.rig && o.visible) { const b = o.userData._body; let v = null; try { v = b && b.isValid?.() !== false ? b.linvel() : null; } catch { v = null; } o.userData.rig.update(dt, o, v); } });
    for (let i = this.vfx.length - 1; i >= 0; i--) {
      const v = this.vfx[i];
      v.update(dt);
      if (v.autoDispose && v.finished) { v.dispose(); this.vfx.splice(i, 1); }
    }
    this.input.endFrame();
    if (!this._size || this._size[0] !== this.canvas.clientWidth || this._size[1] !== this.canvas.clientHeight || this._fitted !== this.camera) { this._resize(); this._fitted = this.camera; }
    this.shake.update(dt);
    this.shake.apply(this.camera);
    this.graphics.render(this.scene, this.camera);
    this.shake.restore();
  }

  _call(s, fn, ...args) {
    if (!s.alive || typeof s.inst[fn] !== 'function') return;
    try { s.inst[fn](...args); } catch (e) {
      s.alive = false;
      this.log('error', `Script ${s.src} on "${s.obj.name}" crashed in ${fn}(): ${e.message}\n${(e.stack || '').split('\n').slice(1, 3).join('\n')}`);
    }
  }

  async _attachScripts(obj, def) {
    for (const sc of def.scripts || []) {
      if (!sc.src) continue;
      try {
        const url = new URL(sc.src, this.baseUrl).href + (this.project.cacheBust ? `?v=${this._stamp}` : '');
        if (/\.(vs|bt)\.json$/i.test(sc.src)) {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = await res.json();
          const inst = /\.vs\.json$/i.test(sc.src) ? new VisualScript(json, sc.src) : new BehaviourTree(json, sc.src);
          inst.setParams(clone(sc.params || {}));
          inst.object = obj; inst.game = this.game; inst.THREE = THREE;
          inst.rb = obj.userData.rb || null; inst.anim = obj.userData.anim || null; inst.sprite = obj.userData.sprite || null;
          const s = { inst, obj, src: sc.src, alive: true, graph: true };
          this.scripts.push(s);
          (obj.userData.scripts ||= []).push(s);
          continue;
        }
        const mod = await import(url);
        const Def = mod.default;
        if (!Def) throw new Error('script has no "export default"');
        const inst = typeof Def === 'function' ? new Def() : Object.create(Def);
        const defaults = (typeof Def === 'function' ? Def.params : Def.params) || {};
        Object.assign(inst, clone(defaults), clone(sc.params || {}));
        inst.object = obj; inst.game = this.game; inst.THREE = THREE;
        inst.rb = obj.userData.rb || null;
        inst.anim = obj.userData.anim || null;
        inst.sprite = obj.userData.sprite || null;
        const s = { inst, obj, src: sc.src, alive: true };
        this.scripts.push(s);
        (obj.userData.scripts ||= []).push(s);
      } catch (e) {
        this.log('error', `Could not load script ${sc.src} on "${def.name}": ${e.message}`);
      }
    }
  }

  async _setupAnimation(obj) {
    const clips = obj.userData.animations;
    if (!clips?.length) return;
    const mixer = new THREE.AnimationMixer(obj);
    this.mixers.push(mixer);
    let current = null;
    const a = obj.userData.def.animation;
    let ctrl = null;
    if (a?.graph) {
      try {
        const res = await fetch(new URL(a.graph, this.baseUrl).href + (this.project.cacheBust ? `?v=${this._stamp}` : ''));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        ctrl = new AnimController(mixer, clips, await res.json(), { log: (l, m) => this.log(l, m), src: a.graph });
        this.controllers.push(ctrl);
      } catch (e) { this.log('error', `Could not load anim graph "${a.graph}" for ${obj.name}: ${e.message}`); }
    }
    const anim = obj.userData.anim = {
      clips: clips.map((c) => c.name),
      controller: ctrl,
      set: (k, v) => ctrl?.set(k, v),
      get: (k) => ctrl?.get(k),
      trigger: (k) => ctrl?.trigger(k),
      has: (k) => !!ctrl?.has(k),
      play(name, { fade = 0.2, loop = true, speed = 1 } = {}) {
        if (ctrl && ctrl.goto(name, fade)) return ctrl.current?.actions[0]?.action || null;
        const clip = THREE.AnimationClip.findByName(clips, name) || clips.find((c) => c.name.toLowerCase().includes(String(name).toLowerCase()));
        if (!clip) return null;
        const action = mixer.clipAction(clip);
        if (current === action) return action;
        action.reset(); action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        action.clampWhenFinished = !loop; action.timeScale = speed;
        action.play();
        if (current) current.crossFadeTo(action, fade, false);
        current = action;
        return action;
      },
      stop() { mixer.stopAllAction(); current = null; },
      get current() { return ctrl ? ctrl.stateName : (current?.getClip().name || null); },
    };
    if (ctrl) return;
    if (a?.autoplay !== false) anim.play(a?.clip || clips[0].name, { loop: a?.loop !== false });
  }

  async _setupPhysics() {
    const needs = this.sceneJson.objects.some((d) => d.physics && d.physics.body && d.physics.body !== 'none');
    if (!needs) return;
    const R = await getRapier();
    this.R = R;
    this.world = new R.World({ x: 0, y: this.sceneJson.settings?.gravity ?? -9.81, z: 0 });
    this.eventQueue = new R.EventQueue(true);
    this.colliderOwner = new Map();
    this.bodies = [];
    this.scene.updateMatrixWorld(true);
    for (const def of this.sceneJson.objects) {
      const ph = def.physics;
      if (!ph || !ph.body || ph.body === 'none') continue;
      this._addBody(this.objects.get(def.id), def);
    }
  }

  _addBody(obj, def) {
    const R = this.R, ph = def.physics;
    obj.updateWorldMatrix(true, true);
    const pos = obj.getWorldPosition(new THREE.Vector3());
    const quat = obj.getWorldQuaternion(new THREE.Quaternion());
    const ws = obj.getWorldScale(new THREE.Vector3());
    let bd = ph.body === 'static' ? R.RigidBodyDesc.fixed()
      : ph.body === 'kinematic' ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic();
    bd = bd.setTranslation(pos.x, pos.y, pos.z).setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
    if (ph.lockRotation) bd = bd.lockRotations();
    else if (this.is2D) bd = bd.enabledRotations(false, false, true); // 2D: spin only around Z
    if (this.is2D || this.sceneJson.settings?.lockZ) bd = bd.enabledTranslations(true, true, false);  // 2D / 2.5D: stay on the XY plane
    if (!this.is2D && !ph.lockRotation && this.sceneJson.settings?.lockZ) bd = bd.enabledRotations(false, false, true);
    if (ph.ccd) bd = bd.setCcdEnabled(true);
    if (ph.linearDamping) bd = bd.setLinearDamping(ph.linearDamping);
    const body = this.world.createRigidBody(bd);

    let shape = ph.shape && ph.shape !== 'auto' ? ph.shape : ({ sphere: 'sphere', capsule: 'capsule', cylinder: 'cylinder', cone: 'cone' }[def.type] || 'box');
    const s = [Math.abs(ws.x), Math.abs(ws.y), Math.abs(ws.z)];
    let half = [s[0] / 2, s[1] / 2, s[2] / 2], offset = [0, 0, 0];
    if (def.type === 'capsule') half[1] = s[1]; // the capsule mesh is 2 units tall at scale 1 (radius 0.5 + body 1)
    if (def.type === 'plane') half = [s[0] / 2, 0.05, s[2] / 2], offset = [0, -0.05, 0];
    if (def.type === 'sprite') {
      const [sw, sh] = obj.userData.spriteSize || [1, 1];
      half = [sw * s[0] / 2, sh * s[1] / 2, 0];
      half[2] = Math.max(Math.min(half[0], half[1]), 0.01); // depth: keeps ball / capsule radii from the X/Y size
      if (!ph.shape || ph.shape === 'auto') shape = def.props?.shape === 'circle' && !def.props?.image ? 'sphere' : 'box';
    }
    if (def.type === 'model' || def.type === 'empty') {
      const box = new THREE.Box3().setFromObject(obj);
      if (!box.isEmpty()) {
        const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
        half = [size.x / 2, size.y / 2, size.z / 2];
        offset = [c.x - pos.x, c.y - pos.y, c.z - pos.z];
      }
    }
    let cd;
    const r = Math.max(half[0], half[2]);
    switch (shape) {
      case 'sphere': cd = R.ColliderDesc.ball(Math.max(...half)); break;
      case 'capsule': cd = R.ColliderDesc.capsule(Math.max(half[1] - r, 0.01), r); break;
      case 'cylinder': cd = R.ColliderDesc.cylinder(half[1], r); break;
      case 'cone': cd = R.ColliderDesc.cone(half[1], r); break;
      default: cd = R.ColliderDesc.cuboid(half[0], half[1], half[2]);
    }
    cd = cd.setTranslation(...offset).setFriction(ph.friction ?? 0.6).setRestitution(ph.restitution ?? 0.1);
    if (ph.mass) cd = cd.setMass(ph.mass);
    if (ph.sensor) cd = cd.setSensor(true);
    cd = cd.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(cd, body);
    this.colliderOwner.set(collider.handle, obj);
    this.bodies.push({ obj, body, kind: ph.body });
    obj.userData._body = body;
    const v = new THREE.Vector3();
    const rt = this;
    obj.userData.rb = {
      body, collider,
      get velocity() { const l = body.linvel(); return v.set(l.x, l.y, l.z); },
      setVelocity(x, y, z) { body.setLinvel({ x, y, z }, true); },
      impulse(x, y, z) { body.applyImpulse({ x, y, z }, true); },
      force(x, y, z) { body.addForce({ x, y, z }, true); },
      teleport(x, y, z) { body.setTranslation({ x, y, z }, true); body.setLinvel({ x: 0, y: 0, z: 0 }, true); },
      setAngularVelocity(x, y, z) { body.setAngvel({ x, y, z }, true); },
      get angularVelocity() { const a = body.angvel(); return new THREE.Vector3(a.x, a.y, a.z); },
      // Turn the body (and object) to face a yaw in degrees, or to a THREE.Quaternion / Euler. Works with lockRotation.
      setYaw(deg) { const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deg * Math.PI / 180); body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true); obj.quaternion.copy(q); },
      setRotation(r) { const q = r.isQuaternion ? r : new THREE.Quaternion().setFromEuler(r.isEuler ? r : new THREE.Euler(...r.map((d) => d * Math.PI / 180))); body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true); obj.quaternion.copy(q); },
      get grounded() { return rt._grounded(obj, body); },
    };
  }

  _physicsStep() {
    const tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), m = new THREE.Matrix4(), inv = new THREE.Matrix4();
    for (const b of this.bodies) {
      if (b.kind !== 'kinematic') continue;
      b.obj.updateWorldMatrix(true, false);
      b.obj.getWorldPosition(tmpP); b.obj.getWorldQuaternion(tmpQ);
      b.body.setNextKinematicTranslation(tmpP); b.body.setNextKinematicRotation(tmpQ);
    }
    this.world.step(this.eventQueue);
    for (const b of this.bodies) {
      if (b.kind !== 'dynamic' || !b.obj.parent) continue;
      const t = b.body.translation(), q = b.body.rotation();
      tmpP.set(t.x, t.y, t.z); tmpQ.set(q.x, q.y, q.z, q.w);
      if (b.obj.parent === this.scene) { b.obj.position.copy(tmpP); b.obj.quaternion.copy(tmpQ); }
      else {
        m.compose(tmpP, tmpQ, b.obj.getWorldScale(new THREE.Vector3()));
        inv.copy(b.obj.parent.matrixWorld).invert();
        m.premultiply(inv).decompose(b.obj.position, b.obj.quaternion, new THREE.Vector3());
      }
    }
    this.eventQueue.drainCollisionEvents((h1, h2, started) => {
      const a = this.colliderOwner.get(h1), b = this.colliderOwner.get(h2);
      if (!a || !b) return;
      const sensor = this.world.getCollider(h1)?.isSensor() || this.world.getCollider(h2)?.isSensor();
      const fn = sensor ? (started ? 'onTriggerEnter' : 'onTriggerExit') : (started ? 'onCollision' : 'onCollisionEnd');
      if (started && !sensor && this._impactShake) {
        const va = a.userData.rb?.velocity, vb = b.userData.rb?.velocity;
        const rel = Math.hypot((va?.x || 0) - (vb?.x || 0), (va?.y || 0) - (vb?.y || 0), (va?.z || 0) - (vb?.z || 0));
        if (rel > this._impactShake) this.shake.add(Math.min(0.08 * (rel - this._impactShake + 1), 0.6), 0.3);
      }
      for (const s of a.userData.scripts || []) this._call(s, fn, b);
      for (const s of b.userData.scripts || []) this._call(s, fn, a);
    });
  }

  // A short ray down from the bottom of a body: true when standing on something.
  _grounded(obj, body) {
    if (!this.world) return false;
    const box = new THREE.Box3().setFromObject(obj);
    const p = body.translation();
    const down = { x: 0, y: -1, z: 0 };
    const from = { x: p.x, y: box.isEmpty() ? p.y : box.min.y + 0.05, z: p.z };
    const hit = this.world.castRay(new this.R.Ray(from, down), 0.15, true, this.R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, body);
    return !!hit;
  }

  // Screen position (CSS px in the UI layer) just above an object's top, for speech bubbles.
  _screenPoint(name, offset = 0.2) {
    let obj = null;
    this.scene?.traverse((o) => { if (!obj && o.name === name && o.userData.blacksharkId) obj = o; });
    if (!obj || !this.camera || !this.uiRoot) return null;
    const box = new THREE.Box3().setFromObject(obj);
    const p = box.isEmpty() ? obj.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
    p.y += offset;
    p.project(this.camera);
    if (p.z > 1) return null;
    return { x: (p.x + 1) / 2 * this.uiRoot.clientWidth, y: (1 - p.y) / 2 * this.uiRoot.clientHeight };
  }

  _makeApi() {
    const rt = this;
    return {
      THREE,
      get scene() { return rt.scene; },
      get camera() { return rt.camera; },
      set camera(c) { rt.camera = c; rt._resize(); },
      get is2D() { return rt.is2D; },
      // 2D zoom: half the visible height in units (orthographic cameras).
      get cameraSize() { return rt.camera?.userData.orthoSize ?? null; },
      set cameraSize(s) { if (rt.camera?.isOrthographicCamera) { rt.camera.userData.orthoSize = s; rt._resize(); } },
      // Screen point (NDC -1..1, e.g. input.mouse) -> world point on the z = 0 plane.
      screenToWorld(x, y) {
        const v = new THREE.Vector3(x, y, 0.5).unproject(rt.camera);
        if (rt.camera.isOrthographicCamera) return v.setZ(0);
        const o = rt.camera.getWorldPosition(new THREE.Vector3()), d = v.sub(o).normalize();
        return Math.abs(d.z) < 1e-6 ? o : o.addScaledVector(d, -o.z / d.z);
      },
      get mouseWorld() { return this.screenToWorld(rt.input.mouse.x, rt.input.mouse.y); },
      // Ray from the camera through a screen point (default: the mouse). { origin, direction } (THREE.Vector3s)
      pointerRay(x = rt.input.mouse.x, y = rt.input.mouse.y) {
        const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(x, y), rt.camera);
        return { origin: r.ray.origin.clone(), direction: r.ray.direction.clone() };
      },
      // Physics object under the mouse: { object, point, normal, distance } or null.
      pick(maxDist = 500, opts) { const { origin, direction } = this.pointerRay(); return this.raycast(origin, direction, maxDist, opts); },
      // Where the mouse ray meets the flat plane y = height (top-down aiming).
      groundPoint(height = 0) {
        const { origin, direction } = this.pointerRay();
        if (Math.abs(direction.y) < 1e-6) return null;
        const t = (height - origin.y) / direction.y;
        return t > 0 ? origin.addScaledVector(direction, t) : null;
      },
      get input() { return rt.input; },
      get time() { return rt.time; },
      get project() { return rt.project; },
      vars: rt.vars,
      ui: rt.ui,
      log: (...a) => rt.log('info', ...a),
      warn: (...a) => rt.log('warn', ...a),
      find: (name) => { let f = null; rt.scene.traverse((o) => { if (!f && o.name === name && o.userData.blacksharkId) f = o; }); return f; },
      findAll: (name) => { const r = []; rt.scene.traverse((o) => { if (o.name === name && o.userData.blacksharkId) r.push(o); }); return r; },
      byId: (id) => rt.objects.get(id) || null,
      async spawn(type, patch = {}) {
        const def = defaultObject(type, patch);
        const obj = await buildObject(def, { baseUrl: rt.baseUrl, log: (l, m) => rt.log(l, m) });
        rt.scene.add(obj);
        rt.objects.set(def.id, obj);
        rt.graphics?.styleObjects(obj);
        await rt._setupAnimation(obj);
        rt._setupSprite(obj);
        if (obj.userData.vfx) { obj.userData.vfx.onShake = (a, d) => rt.shake?.add(a, d); rt.vfx.push(obj.userData.vfx); }
        if (rt.world && def.physics?.body && def.physics.body !== 'none') rt._addBody(obj, def);
        else if (!rt.world && def.physics?.body && def.physics.body !== 'none') { rt.sceneJson.objects.push(def); await rt._setupPhysics(); }
        const before = rt.scripts.length;
        await rt._attachScripts(obj, def);
        for (const s of rt.scripts.slice(before)) rt._call(s, 'start');
        return obj;
      },
      destroy(obj) {
        if (!obj) return;
        for (const s of obj.userData.scripts || []) { rt._call(s, 'onDestroy'); s.alive = false; }
        const rb = obj.userData.rb;
        if (rb && rt.world) { rt.colliderOwner.delete(rb.collider.handle); rt.world.removeRigidBody(rb.body); rt.bodies = rt.bodies.filter((b) => b.obj !== obj); }
        rt.scripts = rt.scripts.filter((s) => s.obj !== obj);
        obj.traverse((o) => { if (o.userData.vfx) { o.userData.vfx.dispose(); rt.vfx = rt.vfx.filter((v) => v !== o.userData.vfx); } });
        obj.traverse((o) => { if (o.userData.sprite) rt.sprites = rt.sprites.filter((sp) => sp !== o.userData.sprite); });
        obj.removeFromParent();
        rt.objects.delete(obj.userData.blacksharkId);
      },
      // Physics ray. opts.exclude: an object (its body is skipped, e.g. the shooter). Sensors are skipped.
      // Returns { object, distance, point, normal } or null.
      raycast(origin, dir, maxDist = 100, opts = {}) {
        if (!rt.world) return null;
        const d = new THREE.Vector3(dir.x ?? dir[0], dir.y ?? dir[1], dir.z ?? dir[2]).normalize();
        const o = { x: origin.x ?? origin[0], y: origin.y ?? origin[1], z: origin.z ?? origin[2] };
        const ray = new rt.R.Ray(o, d);
        const skip = opts.exclude?.userData?.rb?.body;
        const hit = rt.world.castRayAndGetNormal(ray, maxDist, true, rt.R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, skip);
        if (!hit) return null;
        const dist = hit.timeOfImpact ?? hit.toi;
        return { object: rt.colliderOwner.get(hit.collider.handle) || null, distance: dist,
          point: new THREE.Vector3(o.x, o.y, o.z).addScaledVector(d, dist), normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z) };
      },
      // Spawn a particle effect. Non-looping effects remove themselves when done. Returns the VFXSystem.
      async vfx(src, { position, parent, loop, rotation, lookAt, scale } = {}) {
        if (!src) return null;
        try {
          const json = await loadVfx(src, rt.baseUrl);
          const sys = new VFXSystem(loop === undefined ? json : { ...json, loop }, { baseUrl: rt.baseUrl });
          if (parent?.isObject3D) parent.add(sys.object);
          else { rt.scene.add(sys.object); if (position) sys.object.position.copy(position.isVector3 ? position : new THREE.Vector3(...position)); }
          const o = sys.object;
          if (rotation) { if (rotation.isEuler) o.rotation.copy(rotation); else if (rotation.isQuaternion) o.quaternion.copy(rotation); else o.rotation.set(...rotation.map((d) => d * Math.PI / 180)); }
          if (lookAt) { o.updateWorldMatrix(true, false); const t = lookAt.isVector3 ? lookAt : new THREE.Vector3(...lookAt); const w = o.getWorldPosition(new THREE.Vector3()); if (t.distanceToSquared(w) > 1e-6) { const m = new THREE.Matrix4().lookAt(t, w, new THREE.Vector3(0, 1, 0)); o.quaternion.setFromRotationMatrix(m); } }
          if (scale) o.scale.setScalar(scale);
          sys.autoDispose = !sys.loop;
          sys.onShake = (a, d) => rt.shake?.add(a, d);
          sys.play(); rt.vfx.push(sys);
          return sys;
        } catch (e) { rt.log('error', `Could not spawn effect ${src}: ${e.message}`); return null; }
      },
      // Comic / visual-novel dialogue. src: a .dialogue.json path or the JSON itself.
      // opts: { node, pause (default true), speed, skippable }. Resolves { end, vars, path } when it closes.
      async dialogue(src, opts = {}) {
        let json = src;
        if (typeof src === 'string') {
          const res = await fetch(new URL(src, rt.baseUrl).href + (rt.project.cacheBust ? `?v=${rt._stamp}` : ''));
          if (!res.ok) throw new Error(`Could not load dialogue ${src} (HTTP ${res.status})`);
          json = await res.json();
        }
        const game = this;
        const runner = new DialogueRunner({
          uiRoot: rt.uiRoot, baseUrl: rt.baseUrl, vars: rt.vars,
          sendEvent: (n, d) => game.sendEvent(n, d), sound: (s) => game.sound(s),
          locate: (name, offset) => rt._screenPoint(name, offset),
        }, json, opts);
        runner.src = typeof src === 'string' ? src : opts.src || null;
        rt.dialogues.push(runner);
        return runner.finished;
      },
      get dialogueActive() { return rt.dialogues.some((d) => !d.done); },
      // Camera shake: amount in world units (0.1 small bump, 0.5 big hit), duration in seconds.
      shake(amount = 0.4, duration = 0.35, frequency = 18) { rt.shake.add(amount, duration, frequency); },
      get shakeEnabled() { return rt.shake.enabled; },
      set shakeEnabled(on) { rt.shake.enabled = !!on; if (!on) rt.shake.stop(); },
      get shakeStrength() { return rt.shake.strength; },
      set shakeStrength(s) { rt.shake.strength = Math.max(0, +s || 0); },
      // Graphics: game.graphics = { style: 'realistic', bloom: true, ... } (merged with the scene's settings)
      get graphics() { return { ...rt.graphics.cfg }; },
      set graphics(g) { rt.sceneJson.settings.graphics = { ...(rt.sceneJson.settings.graphics || {}), ...g }; rt.graphics.apply(rt.scene, rt.camera, rt.sceneJson.settings.graphics); },
      // Custom events: every script / graph with onEvent(name, data) gets it (or only target's scripts).
      sendEvent(name, data, target) {
        const list = target ? (target.userData?.scripts || []) : [...rt.scripts];
        for (const s of list) rt._call(s, 'onEvent', name, data);
      },
      sound(src, { volume = 1, loop = false } = {}) {
        const a = new Audio(new URL(src, rt.baseUrl).href); a.volume = volume; a.loop = loop; a.play().catch(() => {}); return a;
      },
      async loadScene(path) {
        const res = await fetch(new URL(path, rt.baseUrl).href);
        const json = await res.json();
        setTimeout(() => rt.start(json), 0);
      },
    };
  }
}

// Minimal HUD helper: game.ui.text('score', 'Score: 10', { x: 20, y: 20 })
class UI {
  constructor(root) { this.root = root; this.els = new Map(); }
  text(id, text, o = {}) {
    if (!this.root) return null;
    let el = this.els.get(id);
    if (!el) { el = document.createElement('div'); el.className = 'blackshark-ui'; this.root.appendChild(el); this.els.set(id, el); }
    el.textContent = text;
    Object.assign(el.style, {
      position: 'absolute', left: px(o.x), top: px(o.y), right: px(o.right), bottom: px(o.bottom),
      fontSize: (o.size || 22) + 'px', color: o.color || '#fff', fontWeight: o.weight || '800',
      fontFamily: o.font || '"Bangers", "Impact", system-ui, sans-serif', letterSpacing: '0.5px',
      textShadow: '2px 2px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000',
      background: o.background || '', padding: o.background ? '4px 10px' : '', pointerEvents: 'none',
      transform: o.center ? 'translateX(-50%)' : '',
    });
    return el;
  }
  // A bar (health, stamina, progress). value 0..1. o: x, y, right, bottom, width, height, color, back, center
  bar(id, value, o = {}) {
    if (!this.root) return null;
    let el = this.els.get(id);
    if (!el || !el.firstChild) { el?.remove(); el = document.createElement('div'); el.className = 'blackshark-ui'; el.append(document.createElement('div')); this.root.appendChild(el); this.els.set(id, el); }
    Object.assign(el.style, { position: 'absolute', left: px(o.x), top: px(o.y), right: px(o.right), bottom: px(o.bottom),
      width: (o.width || 220) + 'px', height: (o.height || 14) + 'px', background: o.back || 'rgba(0,0,0,.55)', border: '2px solid #000',
      boxShadow: '2px 2px 0 #000', pointerEvents: 'none', transform: o.center ? 'translateX(-50%)' : '' });
    Object.assign(el.firstChild.style, { height: '100%', width: Math.max(0, Math.min(1, value)) * 100 + '%', background: o.color || '#e5534b', transition: 'width .12s' });
    return el;
  }
  remove(id) { this.els.get(id)?.remove(); this.els.delete(id); }
  clear() { for (const el of this.els.values()) el.remove(); this.els.clear(); }
}

function px(v) { return v == null ? '' : typeof v === 'number' ? v + 'px' : String(v); }

function safeJson(v) {
  try { if (v instanceof Error) return v.message; if (v?.isVector3) return `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`; return JSON.stringify(v); }
  catch { return String(v); }
}
