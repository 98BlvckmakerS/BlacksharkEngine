// AI behaviour trees (like Unreal's Behavior Trees). A tree file (*.bt.json) is attached to an object
// like a script; it is ticked every frame and moves / animates its object.
//
// File format (see docs/FORMAT.md):
// { format: "blackshark-behaviour-tree", version: 1,
//   blackboard: [{ name, type: "number|bool|string|object", value }],
//   nodes: [{ id, type, x, y, values: {...}, children: [childId, ...] }] }   // exactly one node of type "root"
// Statuses: "success", "failure", "running". Targets can be an object name, "$blackboardKey" or "x,y,z".

import * as THREE from 'three';
import { compare } from './visual-script.js';

const S = 'success', F = 'failure', R = 'running';
const OPS = ['==', '!=', '>', '>=', '<', '<=', 'is set', 'is not set'];
const f = (name, type, def, extra = {}) => ({ name, type, def, ...extra });
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();

export const BT_NODES = {
  root: { title: 'Root', cat: 'Root', children: 1, fields: [], tick: (bt, n) => (n.children?.[0] ? bt.tick(n.children[0]) : F), desc: 'Where the tree starts. Connect one node below it.' },

  // Composites
  selector: { title: 'Selector', cat: 'Composite', children: 'many', fields: [f('reactive', 'bool', true, { hint: 'Re-check higher-priority branches every frame' })],
    desc: 'Tries children left to right; succeeds on the first that succeeds.',
    tick: (bt, n, st) => {
      const kids = n.children || [];
      for (let i = n.values?.reactive !== false ? 0 : (st.i || 0); i < kids.length; i++) {
        const s = bt.tick(kids[i]);
        if (s === R) { if (st.i != null && st.i !== i) bt.halt(kids[st.i]); st.i = i; return R; }
        if (s === S) { if (st.i != null && st.i !== i) bt.halt(kids[st.i]); return S; }
      }
      return F;
    } },
  sequence: { title: 'Sequence', cat: 'Composite', children: 'many', fields: [f('reactive', 'bool', false, { hint: 'Re-check earlier children (conditions) every frame' })],
    desc: 'Runs children left to right; fails on the first that fails.',
    tick: (bt, n, st) => {
      const kids = n.children || [];
      for (let i = n.values?.reactive ? 0 : (st.i || 0); i < kids.length; i++) {
        const s = bt.tick(kids[i]);
        if (s === R) { if (st.i != null && st.i !== i) bt.halt(kids[st.i]); st.i = i; return R; }
        if (s === F) { if (st.i != null && st.i !== i) bt.halt(kids[st.i]); return F; }
      }
      return S;
    } },
  parallel: { title: 'Parallel', cat: 'Composite', children: 'many', fields: [f('succeedWhen', 'string', 'all', { options: ['all', 'one'] })],
    desc: 'Runs all children at once.',
    tick: (bt, n, st) => {
      st.done ||= {};
      let ok = 0, bad = 0;
      const kids = n.children || [];
      for (const k of kids) {
        if (st.done[k]) { st.done[k] === S ? ok++ : bad++; continue; }
        const s = bt.tick(k);
        if (s !== R) { st.done[k] = s; s === S ? ok++ : bad++; }
      }
      const one = n.values?.succeedWhen === 'one';
      if (one && ok) { kids.forEach((k) => bt.halt(k)); return S; }
      if (!one && bad) { kids.forEach((k) => bt.halt(k)); return F; }
      if (ok + bad === kids.length) return one ? F : S;
      return R;
    } },
  random: { title: 'Random Selector', cat: 'Composite', children: 'many', fields: [], desc: 'Tries children in a random order.',
    tick: (bt, n, st) => {
      st.order ||= [...(n.children || [])].sort(() => Math.random() - 0.5);
      for (let i = st.i || 0; i < st.order.length; i++) {
        const s = bt.tick(st.order[i]);
        if (s === R) { st.i = i; return R; }
        if (s === S) return S;
      }
      return F;
    } },

  // Decorators (one child)
  inverter: { title: 'Inverter', cat: 'Decorator', children: 1, fields: [], tick: (bt, n) => { const s = bt.tick(n.children?.[0]); return s === R ? R : s === S ? F : S; } },
  succeeder: { title: 'Always Succeed', cat: 'Decorator', children: 1, fields: [], tick: (bt, n) => (bt.tick(n.children?.[0]) === R ? R : S) },
  repeat: { title: 'Repeat', cat: 'Decorator', children: 1, fields: [f('times', 'number', 0, { hint: '0 = forever' })],
    tick: (bt, n, st) => {
      const s = bt.tick(n.children?.[0]);
      if (s === R) return R;
      st.n = (st.n || 0) + 1; bt.halt(n.children?.[0]);
      const times = +n.values?.times || 0;
      return times && st.n >= times ? S : R;
    } },
  retry: { title: 'Retry Until Success', cat: 'Decorator', children: 1, fields: [f('attempts', 'number', 3, { hint: '0 = forever' })],
    tick: (bt, n, st) => {
      const s = bt.tick(n.children?.[0]);
      if (s !== F) return s;
      st.n = (st.n || 0) + 1; bt.halt(n.children?.[0]);
      const max = +n.values?.attempts || 0;
      return max && st.n >= max ? F : R;
    } },
  cooldown: { title: 'Cooldown', cat: 'Decorator', children: 1, fields: [f('seconds', 'number', 2)], desc: 'After the child finishes, fail for a while.',
    tick: (bt, n) => {
      const mem = bt.memory(n);
      if (mem.until && bt.time < mem.until) return F;
      const s = bt.tick(n.children?.[0]);
      if (s !== R) mem.until = bt.time + (+n.values?.seconds || 0);
      return s;
    } },
  timeLimit: { title: 'Time Limit', cat: 'Decorator', children: 1, fields: [f('seconds', 'number', 5)],
    tick: (bt, n, st) => {
      st.t = (st.t || 0) + bt.dt;
      if (st.t > (+n.values?.seconds || 0)) { bt.halt(n.children?.[0]); return F; }
      return bt.tick(n.children?.[0]);
    } },
  guard: { title: 'Blackboard Guard', cat: 'Decorator', children: 1, fields: [f('key', 'string', 'alert'), f('op', 'string', '==', { options: OPS }), f('value', 'string', 'true')],
    desc: 'Only runs the child while the condition holds (stops it when it stops holding).',
    tick: (bt, n) => { if (!bt.check(n.values)) { bt.halt(n.children?.[0]); return F; } return bt.tick(n.children?.[0]); } },

  // Conditions
  checkBlackboard: { title: 'Check Blackboard', cat: 'Condition', children: 0, fields: [f('key', 'string', 'alert'), f('op', 'string', '==', { options: OPS }), f('value', 'string', 'true')], tick: (bt, n) => (bt.check(n.values) ? S : F) },
  inRange: { title: 'Target In Range', cat: 'Condition', children: 0, fields: [f('target', 'string', 'Player', { hint: 'name, $key or x,y,z' }), f('distance', 'number', 8)],
    tick: (bt, n) => { const d = bt.distanceTo(n.values?.target ?? 'Player'); return d <= (+(n.values?.distance ?? 8)) ? S : F; } },
  canSee: { title: 'Can See Target', cat: 'Condition', children: 0, fields: [f('target', 'string', 'Player'), f('range', 'number', 12), f('fov', 'number', 120, { hint: 'degrees' }), f('lineOfSight', 'bool', true, { hint: 'walls block view (needs physics)' })],
    tick: (bt, n) => bt.canSee(n.values || {}) ? S : F },
  chance: { title: 'Random Chance', cat: 'Condition', children: 0, fields: [f('percent', 'number', 50)], tick: (bt, n) => (Math.random() * 100 < (+(n.values?.percent ?? 50)) ? S : F) },

  // Actions
  wait: { title: 'Wait', cat: 'Action', children: 0, fields: [f('seconds', 'number', 1), f('random', 'number', 0, { hint: '± seconds' })],
    tick: (bt, n, st) => { st.left ??= (+(n.values?.seconds ?? 1)) + (Math.random() * 2 - 1) * (+n.values?.random || 0); st.left -= bt.dt; bt.stopMoving(); return st.left <= 0 ? S : R; } },
  moveTo: { title: 'Move To', cat: 'Action', children: 0, fields: [f('target', 'string', '0,0,0', { hint: 'name, $key or x,y,z' }), f('speed', 'number', 3), f('stopDistance', 'number', 0.5)],
    tick: (bt, n) => { const p = bt.positionOf(n.values?.target); if (!p) return F; const d = bt.moveToward(p, +(n.values?.speed ?? 3)); return d <= (+(n.values?.stopDistance ?? 0.5)) ? (bt.stopMoving(), S) : R; } },
  chase: { title: 'Chase', cat: 'Action', children: 0, fields: [f('target', 'string', 'Player'), f('speed', 'number', 3.5), f('stopDistance', 'number', 1.5), f('giveUpDistance', 'number', 20)],
    tick: (bt, n) => {
      const v = n.values || {}, p = bt.positionOf(v.target ?? 'Player');
      if (!p) return F;
      const d = bt.flatDistance(p);
      if (d > (+(v.giveUpDistance ?? 20))) { bt.stopMoving(); return F; }
      if (d <= (+(v.stopDistance ?? 1.5))) { bt.stopMoving(); bt.face(p); return S; }
      bt.moveToward(p, +(v.speed ?? 3.5)); return R;
    } },
  flee: { title: 'Flee', cat: 'Action', children: 0, fields: [f('target', 'string', 'Player'), f('speed', 'number', 4), f('safeDistance', 'number', 10)],
    tick: (bt, n) => {
      const v = n.values || {}, p = bt.positionOf(v.target ?? 'Player');
      if (!p) return S;
      if (bt.flatDistance(p) >= (+(v.safeDistance ?? 10))) { bt.stopMoving(); return S; }
      const me = bt.position(); const away = me.clone().sub(p).setY(0).normalize().multiplyScalar(5).add(me);
      bt.moveToward(away, +(v.speed ?? 4)); return R;
    } },
  wander: { title: 'Wander', cat: 'Action', children: 0, fields: [f('radius', 'number', 6, { hint: 'around the start point' }), f('speed', 'number', 1.5)],
    tick: (bt, n, st) => {
      const r = +(n.values?.radius ?? 6);
      if (!st.goal) { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r; st.goal = bt.home.clone().add(new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d)); st.t = 0; }
      st.t += bt.dt;
      const d = bt.moveToward(st.goal, +(n.values?.speed ?? 1.5));
      if (d < 0.4 || st.t > 12) { bt.stopMoving(); return S; }
      return R;
    } },
  patrol: { title: 'Patrol', cat: 'Action', children: 0, fields: [f('waypoints', 'string', 'Waypoint 1, Waypoint 2', { hint: 'object names, comma separated' }), f('speed', 'number', 2), f('stopDistance', 'number', 0.5)],
    desc: 'Walks to the next waypoint, then succeeds (wrap in Repeat to keep patrolling).',
    tick: (bt, n) => {
      const names = String(n.values?.waypoints || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!names.length) return F;
      const mem = bt.memory(n); mem.i ??= 0;
      const p = bt.positionOf(names[mem.i % names.length]);
      if (!p) { mem.i++; return F; }
      const d = bt.moveToward(p, +(n.values?.speed ?? 2));
      if (d <= (+(n.values?.stopDistance ?? 0.5))) { mem.i = (mem.i + 1) % names.length; bt.stopMoving(); return S; }
      return R;
    } },
  lookAt: { title: 'Look At', cat: 'Action', children: 0, fields: [f('target', 'string', 'Player'), f('turnSpeed', 'number', 360, { hint: 'degrees per second' })],
    tick: (bt, n) => { const p = bt.positionOf(n.values?.target ?? 'Player'); if (!p) return F; return bt.face(p, +(n.values?.turnSpeed ?? 360)) < 5 ? S : R; } },
  findTarget: { title: 'Find Nearest', cat: 'Action', children: 0, fields: [f('name', 'string', 'Coin', { hint: 'objects whose name starts with this' }), f('key', 'string', 'target', { hint: 'blackboard key to store it in' }), f('range', 'number', 30)],
    tick: (bt, n) => {
      const v = n.values || {}, prefix = String(v.name || ''), me = bt.position();
      let best = null, bd = +(v.range ?? 30);
      bt.game.scene.traverse((o) => { if (o === bt.object || !o.userData.blacksharkId || !o.parent || !o.visible || !o.name.startsWith(prefix)) return; const d = o.getWorldPosition(tmpA).distanceTo(me); if (d < bd) { bd = d; best = o; } });
      if (!best) return F;
      bt.bb[v.key || 'target'] = best; return S;
    } },
  playAnim: { title: 'Play Animation', cat: 'Action', children: 0, fields: [f('clip', 'string', 'Attack'), f('fade', 'number', 0.15), f('waitToFinish', 'bool', true), f('loop', 'bool', false)],
    tick: (bt, n, st) => {
      const anim = bt.object.userData.anim, v = n.values || {};
      if (!anim) return F;
      if (!st.started) {
        st.started = true;
        const a = anim.play(v.clip, { fade: +(v.fade ?? 0.15), loop: !!v.loop });
        st.action = a; st.t = 0;
        if (!a) return F;
        if (!v.waitToFinish || v.loop) return S;
      }
      st.t += bt.dt;
      const a = st.action, d = a?.getClip?.().duration || 0;
      return !a || st.t >= d ? S : R;
    } },
  setAnimParam: { title: 'Set Anim Param', cat: 'Action', children: 0, fields: [f('param', 'string', 'attacking'), f('value', 'string', 'true')], tick: (bt, n) => { bt.object.userData.anim?.set?.(n.values?.param, parseValue(n.values?.value)); return S; } },
  setBlackboard: { title: 'Set Blackboard', cat: 'Action', children: 0, fields: [f('key', 'string', 'alert'), f('value', 'string', 'true', { hint: 'number, true/false, text or $otherKey' })],
    tick: (bt, n) => { const raw = n.values?.value; bt.bb[n.values?.key] = typeof raw === 'string' && raw.startsWith('$') ? bt.bb[raw.slice(1)] : parseValue(raw); return S; } },
  stop: { title: 'Stop Moving', cat: 'Action', children: 0, fields: [], tick: (bt) => { bt.stopMoving(true); return S; } },
  sendEvent: { title: 'Send Event', cat: 'Action', children: 0, fields: [f('name', 'string', 'Attack'), f('target', 'string', '', { hint: 'empty = everyone' }), f('data', 'string', '')],
    tick: (bt, n) => { const v = n.values || {}; bt.game.sendEvent(v.name, parseValue(v.data), v.target ? bt.objectOf(v.target) : null); return S; } },
  spawnVfx: { title: 'Spawn VFX', cat: 'Action', children: 0, fields: [f('effect', 'string', 'assets/vfx/sparks.vfx.json', { asset: 'vfx' }), f('attach', 'bool', false)],
    tick: (bt, n) => { bt.game.vfx(n.values?.effect, n.values?.attach ? { parent: bt.object } : { position: bt.position() }); return S; } },
  playSound: { title: 'Play Sound', cat: 'Action', children: 0, fields: [f('sound', 'string', 'assets/audio/coin.mp3', { asset: 'audio' }), f('volume', 'number', 1)], tick: (bt, n) => { bt.game.sound(n.values?.sound, { volume: +(n.values?.volume ?? 1) }); return S; } },
  log: { title: 'Log', cat: 'Action', children: 0, fields: [f('message', 'string', 'Hello')], tick: (bt, n) => { bt.game.log(`[${bt.object.name}] ${n.values?.message ?? ''}`); return S; } },
  destroySelf: { title: 'Destroy Self', cat: 'Action', children: 0, fields: [], tick: (bt) => { bt.game.destroy(bt.object); return S; } },
};
for (const [type, d] of Object.entries(BT_NODES)) d.type = type;

export function describeBtNodes() {
  return Object.values(BT_NODES).map((d) => ({ type: d.type, title: d.title, category: d.cat, children: d.children,
    fields: d.fields.map(({ name, type, def, options, hint }) => ({ name, type, default: def, ...(options ? { options } : {}), ...(hint ? { hint } : {}) })), ...(d.desc ? { description: d.desc } : {}) }));
}

function parseValue(v) {
  if (typeof v !== 'string') return v;
  if (v === 'true') return true; if (v === 'false') return false;
  if (v.trim() !== '' && !isNaN(+v)) return +v;
  return v;
}

export function emptyBehaviourTree() {
  return {
    format: 'blackshark-behaviour-tree', version: 1,
    blackboard: [{ name: 'target', type: 'string', value: 'Player' }, { name: 'speed', type: 'number', value: 3.5 }],
    nodes: [
      { id: 'b_root', type: 'root', x: 360, y: 20, children: ['b_sel'] },
      { id: 'b_sel', type: 'selector', x: 340, y: 120, values: { reactive: true }, children: ['b_seq1', 'b_seq2'] },
      { id: 'b_seq1', type: 'sequence', x: 140, y: 230, children: ['b_see', 'b_chase'] },
      { id: 'b_see', type: 'inRange', x: 20, y: 340, values: { target: '$target', distance: 8 } },
      { id: 'b_chase', type: 'chase', x: 220, y: 340, values: { target: '$target', speed: 3.5, stopDistance: 1.5, giveUpDistance: 14 } },
      { id: 'b_seq2', type: 'sequence', x: 520, y: 230, children: ['b_wander', 'b_wait'] },
      { id: 'b_wander', type: 'wander', x: 440, y: 340, values: { radius: 6, speed: 1.5 } },
      { id: 'b_wait', type: 'wait', x: 640, y: 340, values: { seconds: 1.5, random: 0.5 } },
    ],
  };
}

export class BehaviourTree {
  constructor(json, src = 'tree') {
    this.src = src; this.json = json;
    this.nodes = new Map((json.nodes || []).map((n) => [n.id, n]));
    this.root = (json.nodes || []).find((n) => n.type === 'root') || (json.nodes || [])[0];
    this.defaults = Object.fromEntries((json.blackboard || []).map((b) => [b.name, b.value]));
    this.states = new Map(); this.mem = new Map();
    this.debug = new Map(); // nodeId -> last status (editor shows it while playing)
    this.params = { ...this.defaults };
    this.time = 0; this.dt = 0; this.speedNow = 0;
  }
  setParams(p) { Object.assign(this.params, p || {}); }

  start() {
    this.bb = this.object.userData.blackboard = Object.assign({ ...this.params }, this.object.userData.blackboard || {});
    this.home = this.position().clone();
    if (!this.root) this.game.warn(`Behaviour tree ${this.src} has no root node`);
  }

  update(dt) {
    if (!this.root) return;
    this.dt = dt; this.time += dt; this.moved = false;
    this.debug.clear();
    const s = this.tick(this.root.id);
    if (s !== R) { this.halt(this.root.id); }
    if (!this.moved) this.stopMoving();
    const anim = this.object.userData.anim;
    if (anim?.has?.('speed')) anim.set('speed', this.speedNow);
  }

  onDestroy() { this.stopMoving(true); }

  // --- core ---
  tick(id) {
    const n = this.nodes.get(id);
    if (!n) return F;
    const d = BT_NODES[n.type];
    if (!d) { this.debug.set(id, F); return F; }
    const st = this.states.get(id) || this.states.set(id, {}).get(id);
    let s;
    try { s = d.tick(this, n, st); }
    catch (e) { throw new Error(`behaviour tree node "${d.title}" (${id}): ${e.message}`); }
    this.debug.set(id, s);
    if (s !== R) this.halt(id);
    return s;
  }
  halt(id) {
    if (!id) return;
    const n = this.nodes.get(id);
    this.states.delete(id);
    for (const c of n?.children || []) if (this.states.has(c) || this.nodes.get(c)?.children?.length) this.halt(c);
  }
  memory(n) { return this.mem.get(n.id) || this.mem.set(n.id, {}).get(n.id); }

  check(v = {}) {
    const val = this.bb[v.key];
    if (v.op === 'is set') return val != null && val !== '' && val !== false;
    if (v.op === 'is not set') return val == null || val === '' || val === false;
    const want = typeof v.value === 'string' && v.value.startsWith('$') ? this.bb[v.value.slice(1)] : parseValue(v.value);
    const a = typeof val === 'boolean' ? +val : val, b = typeof want === 'boolean' ? +want : want;
    return compare(a, b, v.op || '==');
  }

  // --- targets & movement helpers ---
  objectOf(t) {
    if (t?.isObject3D) return t.parent ? t : null;
    if (typeof t !== 'string' || !t) return null;
    if (t.startsWith('$')) return this.objectOf(this.bb[t.slice(1)]);
    return this.game.find(t);
  }
  positionOf(t) {
    if (t?.isVector3) return t;
    if (Array.isArray(t)) return new THREE.Vector3(...t);
    if (typeof t === 'string' && t.startsWith('$')) return this.positionOf(this.bb[t.slice(1)]);
    if (typeof t === 'string' && /^\s*-?[\d.]+\s*,\s*-?[\d.]+\s*,\s*-?[\d.]+\s*$/.test(t)) return new THREE.Vector3(...t.split(',').map(Number));
    const o = this.objectOf(t);
    return o ? o.getWorldPosition(new THREE.Vector3()) : null;
  }
  position() { return this.object.getWorldPosition(new THREE.Vector3()); }
  flatDistance(p) { const me = this.position(); return Math.hypot(p.x - me.x, p.z - me.z); }
  distanceTo(t) { const p = this.positionOf(t); return p ? this.flatDistance(p) : Infinity; }

  canSee({ target = 'Player', range = 12, fov = 120, lineOfSight = true }) {
    const o = this.objectOf(target), p = this.positionOf(target);
    if (!p) return false;
    const me = this.position();
    const to = tmpA.copy(p).sub(me); const dist = to.length();
    if (dist > +range) return false;
    const fwd = tmpB.set(0, 0, 1).applyQuaternion(this.object.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
    const flat = to.clone().setY(0).normalize();
    if (+fov < 360 && fwd.angleTo(flat) > (+fov / 2) * Math.PI / 180) return false;
    if (lineOfSight && this.game.raycast) {
      const origin = me.clone().add(new THREE.Vector3(0, 0.8, 0));
      const dir = p.clone().add(new THREE.Vector3(0, 0.8, 0)).sub(origin);
      const len = dir.length(); dir.normalize();
      const hit = this.game.raycast(origin.addScaledVector(dir, 0.6), dir, len);
      if (hit && hit.object && hit.object !== o && hit.object !== this.object && hit.distance < len - 1) return false;
    }
    return true;
  }

  // Returns the remaining flat distance to the point.
  moveToward(p, speed) {
    const me = this.position();
    const dir = new THREE.Vector3(p.x - me.x, 0, p.z - me.z);
    const dist = dir.length();
    if (dist < 1e-3) return 0;
    dir.divideScalar(dist);
    const step = Math.min(speed * this.dt, dist);
    const rb = this.object.userData.rb;
    if (rb && rb.body.isDynamic()) rb.setVelocity(dir.x * speed, rb.velocity.y, dir.z * speed);
    else {
      const target = me.addScaledVector(dir, step);
      if (this.object.parent) this.object.parent.worldToLocal(target);
      this.object.position.copy(target);
    }
    this.face(p, 540);
    this.moved = true; this.speedNow = speed;
    return dist - (rb ? 0 : step);
  }
  // Turn toward a point; returns the remaining angle in degrees.
  face(p, turnSpeed = 540) {
    const me = this.position();
    const want = Math.atan2(p.x - me.x, p.z - me.z);
    const o = this.object;
    const q = o.getWorldQuaternion(new THREE.Quaternion());
    const cur = new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
    let diff = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
    const max = (turnSpeed * Math.PI / 180) * this.dt;
    const yaw = cur + THREE.MathUtils.clamp(diff, -max, max);
    const rb = o.userData.rb;
    const nq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
    if (rb && rb.body.isDynamic()) rb.body.setRotation({ x: nq.x, y: nq.y, z: nq.z, w: nq.w }, true);
    else o.rotation.y = yaw - (o.parent ? new THREE.Euler().setFromQuaternion(o.parent.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y : 0);
    diff = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
    return Math.abs(diff) * 180 / Math.PI;
  }
  stopMoving(force = false) {
    if (this.moved && !force) return;
    this.speedNow = 0;
    const rb = this.object.userData.rb;
    if (rb && rb.body.isDynamic()) { const v = rb.velocity; if (Math.abs(v.x) + Math.abs(v.z) > 0.01) rb.setVelocity(v.x * 0.5, v.y, v.z * 0.5); }
  }
}
