// Editor state: open project, open scene, selection, undo/redo, console, events.
import { defaultObject, deepMerge, clone, uid } from '/runtime/engine.js';

export const api = window.blackshark;
export const call = (ch, ...a) => api.call(ch, ...a);

const listeners = new Map();
export function on(evt, fn) { (listeners.get(evt) || listeners.set(evt, new Set()).get(evt)).add(fn); return () => listeners.get(evt).delete(fn); }
export function emit(evt, data) { for (const fn of listeners.get(evt) || []) { try { fn(data); } catch (e) { console.error(e); } } }

export const state = {
  project: null,      // { root, meta }
  scenePath: null,
  scene: null,
  savedText: null,    // last text written/read for the open scene (to spot outside edits)
  selection: null,
  dirty: false,
  playing: false,
  logs: [],
};

// ---------- console ----------
export function log(level, ...parts) {
  const msg = parts.map((p) => (typeof p === 'string' ? p : (p?.message || JSON.stringify(p)))).join(' ');
  const entry = { t: Date.now(), level, msg };
  state.logs.push(entry);
  if (state.logs.length > 800) state.logs.splice(0, state.logs.length - 800);
  emit('log', entry);
  if (level === 'error') console.error(msg);
  call('app:log', `${level}: ${msg}`).catch(() => {});
}

export function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast' + (isError ? ' error' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), isError ? 6000 : 2600);
}

// ---------- undo ----------
const undoStack = [], redoStack = [];
function snapshot() { return JSON.stringify(state.scene); }
export function pushUndo() {
  undoStack.push(snapshot());
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
}
export function undo() {
  if (!undoStack.length || state.playing) return;
  redoStack.push(snapshot());
  state.scene = JSON.parse(undoStack.pop());
  if (state.selection && !getObject(state.selection)) state.selection = null;
  markDirty(); emit('scene', { all: true }); emit('selection', state.selection);
}
export function redo() {
  if (!redoStack.length || state.playing) return;
  undoStack.push(snapshot());
  state.scene = JSON.parse(redoStack.pop());
  markDirty(); emit('scene', { all: true }); emit('selection', state.selection);
}

export function markDirty(v = true) { state.dirty = v; emit('dirty', v); }

// ---------- scene ops ----------
export function getObject(id) { return state.scene?.objects.find((o) => o.id === id) || null; }
export function childrenOf(id) { return state.scene.objects.filter((o) => (o.parent || null) === (id || null)); }
function descendants(id) {
  const out = [];
  const walk = (pid) => { for (const c of childrenOf(pid)) { out.push(c.id); walk(c.id); } };
  walk(id);
  return out;
}

export function addObject(type, extra = {}, { select = true } = {}) {
  pushUndo();
  const def = defaultObject(type, extra);
  if (extra.id && getObject(extra.id)) def.id = uid();
  if (def.parent && !getObject(def.parent)) def.parent = null;
  state.scene.objects.push(def);
  if (type === 'camera' && !state.scene.settings.mainCamera) state.scene.settings.mainCamera = def.id;
  markDirty(); emit('scene', { ids: [def.id] });
  if (select) selectObject(def.id);
  return def;
}

export function updateObject(id, patch, { undoable = true, quiet = false } = {}) {
  const def = getObject(id);
  if (!def) throw new Error(`No object with id ${id}`);
  if (undoable) pushUndo();
  const keepId = def.id;
  deepMerge(def, patch);
  def.id = keepId;
  if (def.parent === def.id || (def.parent && descendants(def.id).includes(def.parent))) def.parent = null;
  markDirty();
  if (!quiet) emit('scene', { ids: [id] });
  return def;
}

export function setParent(id, parentId) {
  if (id === parentId || (parentId && descendants(id).includes(parentId))) return;
  updateObject(id, { parent: parentId || null });
}

export function deleteObject(id) {
  if (!getObject(id)) throw new Error(`No object with id ${id}`);
  pushUndo();
  const gone = new Set([id, ...descendants(id)]);
  state.scene.objects = state.scene.objects.filter((o) => !gone.has(o.id));
  if (gone.has(state.scene.settings.mainCamera)) state.scene.settings.mainCamera = null;
  if (gone.has(state.selection)) selectObject(null);
  markDirty(); emit('scene', { removed: [...gone] });
  return [...gone];
}

export function duplicateObject(id) {
  const src = getObject(id);
  if (!src) return null;
  pushUndo();
  const map = new Map();
  const ids = [id, ...descendants(id)];
  for (const oid of ids) map.set(oid, uid());
  const copies = ids.map((oid) => {
    const c = clone(getObject(oid));
    c.id = map.get(oid);
    c.parent = oid === id ? src.parent : map.get(c.parent);
    if (oid === id) { c.name = src.name + ' copy'; c.transform.position[0] += 1; }
    return c;
  });
  state.scene.objects.push(...copies);
  markDirty(); emit('scene', { ids: copies.map((c) => c.id) });
  selectObject(copies[0].id);
  return copies[0];
}

export function updateSettings(patch) {
  pushUndo();
  deepMerge(state.scene.settings, patch);
  markDirty(); emit('scene', { settings: true });
  return state.scene.settings;
}

export function selectObject(id) {
  state.selection = id && getObject(id) ? id : null;
  emit('selection', state.selection);
}

// ---------- files ----------
export async function openScene(path) {
  const text = await call('project:readText', path);
  const scene = JSON.parse(text);
  if (!Array.isArray(scene.objects)) throw new Error(`${path} is not a BlackShark scene`);
  scene.settings ||= {};
  state.scenePath = path; state.scene = scene; state.savedText = text;
  state.selection = null; undoStack.length = 0; redoStack.length = 0;
  markDirty(false);
  localStorage.setItem('lastScene:' + state.project.root, path);
  emit('sceneOpened', path); emit('scene', { all: true }); emit('selection', null);
}

export async function saveScene() {
  if (!state.scene) return null;
  const text = JSON.stringify(state.scene, null, 2) + '\n';
  await call('project:writeText', state.scenePath, text);
  state.savedText = text;
  markDirty(false);
  emit('saved', state.scenePath);
  return state.scenePath;
}

export async function newScene(path) {
  if (!/\.scene\.json$/.test(path)) path = path.replace(/\.json$/, '') + '.scene.json';
  if (!path.startsWith('scenes/')) path = 'scenes/' + path.replace(/^\/+/, '');
  if (await call('project:exists', path)) throw new Error(`${path} already exists`);
  const scene = await call('project:emptyScene');
  scene.name = path.split('/').pop().replace('.scene.json', '');
  await call('project:writeText', path, JSON.stringify(scene, null, 2) + '\n');
  if (state.dirty) await saveScene();
  await openScene(path);
  return path;
}

export function promptText(title, value = '') {
  return new Promise((resolve) => {
    const modal = document.getElementById('prompt-modal');
    const input = document.getElementById('prompt-input');
    document.getElementById('prompt-title').textContent = title;
    input.value = value;
    modal.classList.remove('hidden');
    input.focus(); input.select();
    const done = (v) => { modal.classList.add('hidden'); cleanup(); resolve(v); };
    const ok = () => done(input.value.trim() || null);
    const cancel = () => done(null);
    const key = (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') cancel(); };
    const okBtn = document.getElementById('prompt-ok'), cBtn = document.getElementById('prompt-cancel');
    okBtn.addEventListener('click', ok); cBtn.addEventListener('click', cancel); input.addEventListener('keydown', key);
    function cleanup() { okBtn.removeEventListener('click', ok); cBtn.removeEventListener('click', cancel); input.removeEventListener('keydown', key); }
  });
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
