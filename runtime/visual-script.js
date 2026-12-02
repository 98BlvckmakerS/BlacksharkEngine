// Visual scripting (node graphs, like Blueprints). A graph file (*.vs.json) is attached to an object
// exactly like a .js script. Event nodes start "exec" chains; data pins pull values from pure nodes.
//
// File format (see docs/FORMAT.md):
// { format: "blackshark-visual-script", version: 1,
//   variables: [{ name, type: "number|bool|string|vector|object|any", value }],
//   nodes: [{ id, type, x, y, values: { pinName: inlineValue } }],
//   links: [{ from: [nodeId, outPin], to: [nodeId, inPin] }] }

import * as THREE from 'three';

const DEG = Math.PI / 180;
export const PIN_TYPES = ['exec', 'number', 'bool', 'string', 'vector', 'object', 'any'];

const P = (name, type, def, extra = {}) => ({ name, type, ...(def !== undefined ? { def } : {}), ...extra });
const EXEC_IN = P('in', 'exec');
const THEN = P('then', 'exec');
const TARGET = P('target', 'object', '', { hint: 'self when empty (or type an object name)' });
const KEYS = ['W', 'A', 'S', 'D', 'Space', 'Shift', 'E', 'Q', 'F', 'R', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', '1', '2', '3'];
const OPS = ['==', '!=', '>', '>=', '<', '<='];

export function compare(a, b, op) {
  switch (op) {
    case '==': return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a == b; // eslint-disable-line eqeqeq
    case '!=': return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) >= 1e-6 : a != b; // eslint-disable-line eqeqeq
    case '>': return a > b; case '>=': return a >= b; case '<': return a < b; case '<=': return a <= b;
    default: return false;
  }
}

export function toVec(v) {
  if (v?.isVector3) return v.clone();
  if (Array.isArray(v)) return new THREE.Vector3(+v[0] || 0, +v[1] || 0, +v[2] || 0);
  if (typeof v === 'number') return new THREE.Vector3(v, v, v);
  if (v && typeof v === 'object' && 'x' in v) return new THREE.Vector3(+v.x || 0, +v.y || 0, +v.z || 0);
  if (typeof v === 'string' && v.includes(',')) return toVec(v.split(',').map(Number));
  return new THREE.Vector3();
}
function coerce(v, type) {
  switch (type) {
    case 'number': return typeof v === 'number' ? v : (v?.isVector3 ? v.length() : (parseFloat(v) || 0));
    case 'bool': return v === 'false' ? false : !!v;
    case 'string': return v == null ? '' : (v?.isVector3 ? `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})` : (v?.isObject3D ? v.name : String(v)));
    case 'vector': return toVec(v);
    default: return v;
  }
}
const vecOp = (a, b, f) => (a?.isVector3 || b?.isVector3)
  ? new THREE.Vector3(f(toVec(a).x, toVec(b).x), f(toVec(a).y, toVec(b).y), f(toVec(a).z, toVec(b).z))
  : f(+a || 0, +b || 0);
const math = (title, f, desc) => ({ title, cat: 'Math', in: [P('a', 'any', 0), P('b', 'any', 0)], out: [P('result', 'any')], pure: (vs, n) => ({ result: vecOp(vs.in(n, 'a'), vs.in(n, 'b'), f) }), desc });
const math1 = (title, f) => ({ title, cat: 'Math', in: [P('x', 'number', 0)], out: [P('result', 'number')], pure: (vs, n) => ({ result: f(vs.in(n, 'x')) }) });

// ---------- node catalogue ----------
export const NODES = {
  // Events
  'event.start': { title: 'On Start', cat: 'Events', in: [], out: [THEN], event: 'start', desc: 'Once when Play begins.' },
  'event.update': { title: 'On Update', cat: 'Events', in: [], out: [THEN, P('dt', 'number')], event: 'update', desc: 'Every frame. dt = seconds since last frame.' },
  'event.lateUpdate': { title: 'On Late Update', cat: 'Events', in: [], out: [THEN, P('dt', 'number')], event: 'lateUpdate', desc: 'Every frame after physics (cameras).' },
  'event.key': { title: 'On Key', cat: 'Events', in: [P('key', 'string', 'Space', { options: KEYS, field: true }), P('when', 'string', 'pressed', { options: ['pressed', 'released', 'held'], field: true })], out: [THEN], event: 'key', desc: 'When a key is pressed, released or held.' },
  'event.mouse': { title: 'On Mouse Click', cat: 'Events', in: [P('button', 'number', 0, { options: [0, 1, 2], field: true })], out: [THEN, P('x', 'number'), P('y', 'number')], event: 'mouse' },
  'event.every': { title: 'Every N Seconds', cat: 'Events', in: [P('seconds', 'number', 1, { field: true })], out: [THEN], event: 'every' },
  'event.collision': { title: 'On Collision', cat: 'Events', in: [], out: [THEN, P('other', 'object')], event: 'collision', desc: 'Physics bodies touched.' },
  'event.collisionEnd': { title: 'On Collision End', cat: 'Events', in: [], out: [THEN, P('other', 'object')], event: 'collisionEnd' },
  'event.triggerEnter': { title: 'On Trigger Enter', cat: 'Events', in: [], out: [THEN, P('other', 'object')], event: 'triggerEnter', desc: 'Something entered a "Trigger only" collider.' },
  'event.triggerExit': { title: 'On Trigger Exit', cat: 'Events', in: [], out: [THEN, P('other', 'object')], event: 'triggerExit' },
  'event.custom': { title: 'On Event', cat: 'Events', in: [P('name', 'string', 'MyEvent', { field: true })], out: [THEN, P('data', 'any')], event: 'custom', desc: 'Receives Send Event (from any script or graph).' },
  'event.destroy': { title: 'On Destroy', cat: 'Events', in: [], out: [THEN], event: 'destroy' },

  // Flow
  'flow.branch': { title: 'Branch', cat: 'Flow', in: [EXEC_IN, P('condition', 'bool', false)], out: [P('true', 'exec'), P('false', 'exec')], exec: (vs, n) => (vs.in(n, 'condition') ? 'true' : 'false') },
  'flow.sequence': { title: 'Sequence', cat: 'Flow', in: [EXEC_IN], out: [P('then 0', 'exec'), P('then 1', 'exec'), P('then 2', 'exec'), P('then 3', 'exec')], exec: () => ['then 0', 'then 1', 'then 2', 'then 3'] },
  'flow.forLoop': { title: 'For Loop', cat: 'Flow', in: [EXEC_IN, P('from', 'number', 0), P('to', 'number', 3)], out: [P('body', 'exec'), P('index', 'number'), P('completed', 'exec')],
    exec: (vs, n) => { const a = Math.round(vs.in(n, 'from')), b = Math.round(vs.in(n, 'to')); for (let i = a; i <= b && i - a < 10000; i++) { vs.out(n, 'index', i); vs.fire(n, 'body'); } return 'completed'; } },
  'flow.delay': { title: 'Delay', cat: 'Flow', in: [EXEC_IN, P('seconds', 'number', 1)], out: [THEN], exec: (vs, n) => { vs.after(vs.in(n, 'seconds'), n, 'then'); return null; }, desc: 'Continue after a number of seconds.' },
  'flow.doOnce': { title: 'Do Once', cat: 'Flow', in: [EXEC_IN, P('reset', 'exec')], out: [THEN], exec: (vs, n, pin) => { const st = vs.state(n); if (pin === 'reset') { st.done = false; return null; } if (st.done) return null; st.done = true; return 'then'; } },
  'flow.flipFlop': { title: 'Flip Flop', cat: 'Flow', in: [EXEC_IN], out: [P('A', 'exec'), P('B', 'exec'), P('isA', 'bool')], exec: (vs, n) => { const st = vs.state(n); st.a = !st.a; vs.out(n, 'isA', st.a); return st.a ? 'A' : 'B'; } },
  'flow.gate': { title: 'Gate', cat: 'Flow', in: [EXEC_IN, P('open', 'exec'), P('close', 'exec'), P('startOpen', 'bool', true, { field: true })], out: [THEN],
    exec: (vs, n, pin) => { const st = vs.state(n); st.open ??= !!vs.in(n, 'startOpen'); if (pin === 'open') st.open = true; else if (pin === 'close') st.open = false; else if (st.open) return 'then'; return null; } },
  'flow.cooldown': { title: 'Cooldown', cat: 'Flow', in: [EXEC_IN, P('seconds', 'number', 1)], out: [THEN, P('blocked', 'exec')], exec: (vs, n) => { const st = vs.state(n); const t = vs.game.time.elapsed; if (st.until && t < st.until) return 'blocked'; st.until = t + vs.in(n, 'seconds'); return 'then'; } },
  'flow.sendEvent': { title: 'Send Event', cat: 'Flow', in: [EXEC_IN, P('name', 'string', 'MyEvent'), P('target', 'object', '', { hint: 'empty = every script' }), P('data', 'any', '')], out: [THEN],
    exec: (vs, n) => { const t = vs.linked(n, 'target') || vs.raw(n, 'target') ? vs.target(n, 'target') : null; vs.game.sendEvent(vs.in(n, 'name'), vs.in(n, 'data'), t); return 'then'; } },

  // Variables
  'var.get': { title: 'Get Variable', cat: 'Variables', in: [P('name', 'string', '', { field: true, variable: true })], out: [P('value', 'any')], pure: (vs, n) => ({ value: vs.vars[n.values?.name] }) },
  'var.set': { title: 'Set Variable', cat: 'Variables', in: [EXEC_IN, P('name', 'string', '', { field: true, variable: true }), P('value', 'any', 0)], out: [THEN, P('value', 'any')],
    exec: (vs, n) => { const v = vs.in(n, 'value'); vs.vars[n.values?.name] = vs.varType(n.values?.name) ? coerce(v, vs.varType(n.values?.name)) : v; vs.out(n, 'value', vs.vars[n.values?.name]); return 'then'; } },
  'var.add': { title: 'Add To Variable', cat: 'Variables', in: [EXEC_IN, P('name', 'string', '', { field: true, variable: true }), P('amount', 'number', 1)], out: [THEN, P('value', 'number')],
    exec: (vs, n) => { const k = n.values?.name; vs.vars[k] = (+vs.vars[k] || 0) + vs.in(n, 'amount'); vs.out(n, 'value', vs.vars[k]); return 'then'; } },
  'var.getGlobal': { title: 'Get Game Var', cat: 'Variables', in: [P('name', 'string', 'score', { field: true })], out: [P('value', 'any')], pure: (vs, n) => ({ value: vs.game.vars[n.values?.name ?? 'score'] }), desc: 'game.vars: shared by every script.' },
  'var.setGlobal': { title: 'Set Game Var', cat: 'Variables', in: [EXEC_IN, P('name', 'string', 'score', { field: true }), P('value', 'any', 0)], out: [THEN], exec: (vs, n) => { vs.game.vars[n.values?.name ?? 'score'] = vs.in(n, 'value'); return 'then'; } },

  // Values
  'value.number': { title: 'Number', cat: 'Values', in: [P('value', 'number', 0, { field: true })], out: [P('out', 'number')], pure: (vs, n) => ({ out: vs.in(n, 'value') }) },
  'value.bool': { title: 'Boolean', cat: 'Values', in: [P('value', 'bool', true, { field: true })], out: [P('out', 'bool')], pure: (vs, n) => ({ out: vs.in(n, 'value') }) },
  'value.string': { title: 'Text', cat: 'Values', in: [P('value', 'string', '', { field: true })], out: [P('out', 'string')], pure: (vs, n) => ({ out: vs.in(n, 'value') }) },
  'value.vector': { title: 'Make Vector', cat: 'Values', in: [P('x', 'number', 0), P('y', 'number', 0), P('z', 'number', 0)], out: [P('vector', 'vector')], pure: (vs, n) => ({ vector: new THREE.Vector3(vs.in(n, 'x'), vs.in(n, 'y'), vs.in(n, 'z')) }) },
  'value.breakVector': { title: 'Break Vector', cat: 'Values', in: [P('vector', 'vector', [0, 0, 0])], out: [P('x', 'number'), P('y', 'number'), P('z', 'number')], pure: (vs, n) => { const v = vs.in(n, 'vector'); return { x: v.x, y: v.y, z: v.z }; } },
  'value.concat': { title: 'Join Text', cat: 'Values', in: [P('a', 'string', ''), P('b', 'string', '')], out: [P('text', 'string')], pure: (vs, n) => ({ text: vs.in(n, 'a') + vs.in(n, 'b') }) },
  'value.time': { title: 'Time', cat: 'Values', in: [], out: [P('elapsed', 'number'), P('dt', 'number'), P('frame', 'number')], pure: (vs) => ({ ...vs.game.time }) },
  'value.random': { title: 'Random', cat: 'Values', in: [P('min', 'number', 0), P('max', 'number', 1), P('whole', 'bool', false, { field: true })], out: [P('value', 'number')],
    pure: (vs, n) => { const a = vs.in(n, 'min'), b = vs.in(n, 'max'); return { value: vs.in(n, 'whole') ? Math.floor(a + Math.random() * (b - a + 1)) : a + Math.random() * (b - a) }; } },

  // Math & logic
  'math.add': math('Add', (a, b) => a + b, 'Numbers or vectors.'),
  'math.subtract': math('Subtract', (a, b) => a - b),
  'math.multiply': math('Multiply', (a, b) => a * b),
  'math.divide': math('Divide', (a, b) => (b === 0 ? 0 : a / b)),
  'math.min': math('Min', Math.min), 'math.max': math('Max', Math.max),
  'math.modulo': math('Modulo', (a, b) => (b === 0 ? 0 : ((a % b) + b) % b)),
  'math.power': math('Power', Math.pow),
  'math.abs': math1('Abs', Math.abs), 'math.sin': math1('Sin', Math.sin), 'math.cos': math1('Cos', Math.cos), 'math.sqrt': math1('Sqrt', (x) => Math.sqrt(Math.max(0, x))),
  'math.round': math1('Round', Math.round), 'math.floor': math1('Floor', Math.floor), 'math.negate': math1('Negate', (x) => -x),
  'math.clamp': { title: 'Clamp', cat: 'Math', in: [P('x', 'number', 0), P('min', 'number', 0), P('max', 'number', 1)], out: [P('result', 'number')], pure: (vs, n) => ({ result: THREE.MathUtils.clamp(vs.in(n, 'x'), vs.in(n, 'min'), vs.in(n, 'max')) }) },
  'math.lerp': { title: 'Lerp', cat: 'Math', in: [P('a', 'any', 0), P('b', 'any', 1), P('t', 'number', 0.5)], out: [P('result', 'any')], pure: (vs, n) => { const t = vs.in(n, 't'); return { result: vecOp(vs.in(n, 'a'), vs.in(n, 'b'), (a, b) => a + (b - a) * t) }; } },
  'math.compare': { title: 'Compare', cat: 'Logic', in: [P('a', 'any', 0), P('op', 'string', '>', { options: OPS, field: true }), P('b', 'any', 0)], out: [P('result', 'bool')], pure: (vs, n) => ({ result: compare(vs.in(n, 'a'), vs.in(n, 'b'), vs.in(n, 'op')) }) },
  'logic.and': { title: 'And', cat: 'Logic', in: [P('a', 'bool', false), P('b', 'bool', false)], out: [P('result', 'bool')], pure: (vs, n) => ({ result: vs.in(n, 'a') && vs.in(n, 'b') }) },
  'logic.or': { title: 'Or', cat: 'Logic', in: [P('a', 'bool', false), P('b', 'bool', false)], out: [P('result', 'bool')], pure: (vs, n) => ({ result: vs.in(n, 'a') || vs.in(n, 'b') }) },
  'logic.not': { title: 'Not', cat: 'Logic', in: [P('a', 'bool', false)], out: [P('result', 'bool')], pure: (vs, n) => ({ result: !vs.in(n, 'a') }) },
  'logic.select': { title: 'Select', cat: 'Logic', in: [P('condition', 'bool', false), P('ifTrue', 'any', 1), P('ifFalse', 'any', 0)], out: [P('result', 'any')], pure: (vs, n) => ({ result: vs.in(n, 'condition') ? vs.in(n, 'ifTrue') : vs.in(n, 'ifFalse') }) },

  // Vectors
  'vec.length': { title: 'Vector Length', cat: 'Vectors', in: [P('vector', 'vector', [0, 0, 0])], out: [P('length', 'number')], pure: (vs, n) => ({ length: vs.in(n, 'vector').length() }) },
  'vec.normalize': { title: 'Normalize', cat: 'Vectors', in: [P('vector', 'vector', [0, 0, 1])], out: [P('vector', 'vector')], pure: (vs, n) => ({ vector: vs.in(n, 'vector').normalize() }) },
  'vec.distance': { title: 'Distance', cat: 'Vectors', in: [P('a', 'vector', [0, 0, 0]), P('b', 'vector', [0, 0, 0])], out: [P('distance', 'number')], pure: (vs, n) => ({ distance: vs.in(n, 'a').distanceTo(vs.in(n, 'b')) }) },
  'vec.direction': { title: 'Direction To', cat: 'Vectors', in: [P('from', 'vector', [0, 0, 0]), P('to', 'vector', [0, 0, 1]), P('flat', 'bool', true, { field: true, hint: 'ignore height' })], out: [P('direction', 'vector')],
    pure: (vs, n) => { const d = vs.in(n, 'to').sub(vs.in(n, 'from')); if (vs.in(n, 'flat')) d.y = 0; return { direction: d.normalize() }; } },
  'vec.dot': { title: 'Dot', cat: 'Vectors', in: [P('a', 'vector', [0, 0, 0]), P('b', 'vector', [0, 0, 0])], out: [P('dot', 'number')], pure: (vs, n) => ({ dot: vs.in(n, 'a').dot(vs.in(n, 'b')) }) },
  'vec.cross': { title: 'Cross', cat: 'Vectors', in: [P('a', 'vector', [0, 0, 0]), P('b', 'vector', [0, 0, 0])], out: [P('cross', 'vector')], pure: (vs, n) => ({ cross: vs.in(n, 'a').cross(vs.in(n, 'b')) }) },

  // Objects
  'obj.self': { title: 'Self', cat: 'Objects', in: [], out: [P('object', 'object')], pure: (vs) => ({ object: vs.obj }) },
  'obj.find': { title: 'Find Object', cat: 'Objects', in: [P('name', 'string', 'Player')], out: [P('object', 'object'), P('found', 'bool')], pure: (vs, n) => { const o = vs.game.find(vs.in(n, 'name')); return { object: o, found: !!o }; } },
  'obj.getPosition': { title: 'Get Position', cat: 'Objects', in: [TARGET], out: [P('position', 'vector')], pure: (vs, n) => ({ position: vs.target(n)?.getWorldPosition(new THREE.Vector3()) || new THREE.Vector3() }) },
  'obj.setPosition': { title: 'Set Position', cat: 'Objects', in: [EXEC_IN, TARGET, P('position', 'vector', [0, 0, 0])], out: [THEN],
    exec: (vs, n) => { const o = vs.target(n), p = vs.in(n, 'position'); if (o) { if (o.userData.rb) o.userData.rb.teleport(p.x, p.y, p.z); else if (o.parent) { o.parent.worldToLocal(p); o.position.copy(p); } } return 'then'; } },
  'obj.translate': { title: 'Move By', cat: 'Objects', in: [EXEC_IN, TARGET, P('delta', 'vector', [0, 0, 0]), P('local', 'bool', false, { field: true, hint: 'relative to the object\'s facing' })], out: [THEN],
    exec: (vs, n) => { const o = vs.target(n), d = vs.in(n, 'delta'); if (o) { if (vs.in(n, 'local')) d.applyQuaternion(o.quaternion); o.position.add(d); } return 'then'; } },
  'obj.getRotation': { title: 'Get Rotation', cat: 'Objects', in: [TARGET], out: [P('degrees', 'vector')], pure: (vs, n) => { const o = vs.target(n); return { degrees: o ? new THREE.Vector3(o.rotation.x / DEG, o.rotation.y / DEG, o.rotation.z / DEG) : new THREE.Vector3() }; } },
  'obj.setRotation': { title: 'Set Rotation', cat: 'Objects', in: [EXEC_IN, TARGET, P('degrees', 'vector', [0, 0, 0])], out: [THEN], exec: (vs, n) => { const o = vs.target(n), r = vs.in(n, 'degrees'); o?.rotation.set(r.x * DEG, r.y * DEG, r.z * DEG); return 'then'; } },
  'obj.rotate': { title: 'Rotate By', cat: 'Objects', in: [EXEC_IN, TARGET, P('degrees', 'vector', [0, 90, 0])], out: [THEN], exec: (vs, n) => { const o = vs.target(n), r = vs.in(n, 'degrees'); if (o) { o.rotation.x += r.x * DEG; o.rotation.y += r.y * DEG; o.rotation.z += r.z * DEG; } return 'then'; } },
  'obj.lookAt': { title: 'Look At', cat: 'Objects', in: [EXEC_IN, TARGET, P('point', 'vector', [0, 0, 0]), P('flat', 'bool', true, { field: true, hint: 'only turn left/right' })], out: [THEN],
    exec: (vs, n) => { const o = vs.target(n), p = vs.in(n, 'point'); if (o) { if (vs.in(n, 'flat')) p.y = o.getWorldPosition(new THREE.Vector3()).y; o.lookAt(p); } return 'then'; } },
  'obj.getScale': { title: 'Get Scale', cat: 'Objects', in: [TARGET], out: [P('scale', 'vector')], pure: (vs, n) => ({ scale: vs.target(n)?.scale.clone() || new THREE.Vector3(1, 1, 1) }) },
  'obj.setScale': { title: 'Set Scale', cat: 'Objects', in: [EXEC_IN, TARGET, P('scale', 'vector', [1, 1, 1])], out: [THEN], exec: (vs, n) => { vs.target(n)?.scale.copy(vs.in(n, 'scale')); return 'then'; } },
  'obj.forward': { title: 'Forward Vector', cat: 'Objects', in: [TARGET], out: [P('forward', 'vector'), P('right', 'vector')], pure: (vs, n) => { const o = vs.target(n); const q = o ? o.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion(); return { forward: new THREE.Vector3(0, 0, 1).applyQuaternion(q), right: new THREE.Vector3(-1, 0, 0).applyQuaternion(q) }; } },
  'obj.setVisible': { title: 'Set Visible', cat: 'Objects', in: [EXEC_IN, TARGET, P('visible', 'bool', true)], out: [THEN], exec: (vs, n) => { const o = vs.target(n); if (o) o.visible = vs.in(n, 'visible'); return 'then'; } },
  'obj.name': { title: 'Get Name', cat: 'Objects', in: [TARGET], out: [P('name', 'string')], pure: (vs, n) => ({ name: vs.target(n)?.name || '' }) },
  'obj.isValid': { title: 'Is Valid', cat: 'Objects', in: [P('object', 'object', null)], out: [P('valid', 'bool')], pure: (vs, n) => { const o = vs.in(n, 'object'); return { valid: !!(o && o.parent) }; } },
  'obj.distance': { title: 'Distance Between', cat: 'Objects', in: [P('a', 'object', '', { hint: 'self when empty' }), P('b', 'object', 'Player')], out: [P('distance', 'number')],
    pure: (vs, n) => { const a = vs.target(n, 'a'), b = vs.target(n, 'b'); return { distance: a && b ? a.getWorldPosition(new THREE.Vector3()).distanceTo(b.getWorldPosition(new THREE.Vector3())) : Infinity }; } },
  'obj.spawn': { title: 'Spawn Object', cat: 'Objects', in: [EXEC_IN, P('type', 'string', 'box', { options: ['box', 'sphere', 'cylinder', 'capsule', 'cone', 'model', 'light', 'empty', 'vfx'], field: true }), P('name', 'string', 'Spawned'), P('position', 'vector', [0, 1, 0]), P('props', 'any', '', { hint: 'JSON, e.g. {"color":"#f00"}' }), P('physics', 'string', 'none', { options: ['none', 'dynamic', 'static', 'kinematic'], field: true })], out: [THEN, P('spawned', 'object')],
    exec: async (vs, n) => {
      let props = vs.in(n, 'props'); if (typeof props === 'string') { try { props = props ? JSON.parse(props) : {}; } catch { props = {}; } }
      const p = vs.in(n, 'position');
      const o = await vs.game.spawn(vs.in(n, 'type'), { name: vs.in(n, 'name'), transform: { position: [p.x, p.y, p.z] }, props: props || {}, physics: { body: vs.in(n, 'physics') } });
      vs.out(n, 'spawned', o); return 'then';
    } },
  'obj.destroy': { title: 'Destroy', cat: 'Objects', in: [EXEC_IN, TARGET], out: [THEN], exec: (vs, n) => { vs.game.destroy(vs.target(n)); return 'then'; } },

  // Physics
  'phys.setVelocity': { title: 'Set Velocity', cat: 'Physics', in: [EXEC_IN, TARGET, P('velocity', 'vector', [0, 0, 0]), P('keepY', 'bool', false, { field: true, hint: 'keep falling speed' })], out: [THEN],
    exec: (vs, n) => { const rb = vs.target(n)?.userData.rb, v = vs.in(n, 'velocity'); if (rb) rb.setVelocity(v.x, vs.in(n, 'keepY') ? rb.velocity.y : v.y, v.z); return 'then'; } },
  'phys.getVelocity': { title: 'Get Velocity', cat: 'Physics', in: [TARGET], out: [P('velocity', 'vector'), P('speed', 'number')], pure: (vs, n) => { const rb = vs.target(n)?.userData.rb; const v = rb ? rb.velocity.clone() : new THREE.Vector3(); return { velocity: v, speed: v.length() }; } },
  'phys.impulse': { title: 'Add Impulse', cat: 'Physics', in: [EXEC_IN, TARGET, P('impulse', 'vector', [0, 5, 0])], out: [THEN], exec: (vs, n) => { const v = vs.in(n, 'impulse'); vs.target(n)?.userData.rb?.impulse(v.x, v.y, v.z); return 'then'; } },
  'phys.force': { title: 'Add Force', cat: 'Physics', in: [EXEC_IN, TARGET, P('force', 'vector', [0, 0, 0])], out: [THEN], exec: (vs, n) => { const v = vs.in(n, 'force'); vs.target(n)?.userData.rb?.force(v.x, v.y, v.z); return 'then'; } },
  'phys.raycast': { title: 'Raycast', cat: 'Physics', in: [P('origin', 'vector', [0, 1, 0]), P('direction', 'vector', [0, -1, 0]), P('maxDistance', 'number', 100)], out: [P('hit', 'bool'), P('object', 'object'), P('distance', 'number')],
    pure: (vs, n) => { const h = vs.game.raycast(vs.in(n, 'origin'), vs.in(n, 'direction').normalize(), vs.in(n, 'maxDistance')); return { hit: !!h, object: h?.object || null, distance: h?.distance ?? -1 }; } },

  // Input
  'input.held': { title: 'Key Held', cat: 'Input', in: [P('key', 'string', 'W', { options: KEYS, field: true })], out: [P('held', 'bool')], pure: (vs, n) => ({ held: vs.game.input.held(vs.in(n, 'key')) }) },
  'input.pressed': { title: 'Key Pressed', cat: 'Input', in: [P('key', 'string', 'Space', { options: KEYS, field: true })], out: [P('pressed', 'bool')], pure: (vs, n) => ({ pressed: vs.game.input.pressed(vs.in(n, 'key')) }) },
  'input.axis': { title: 'Input Axis', cat: 'Input', in: [P('negative', 'string', 'A', { options: KEYS, field: true }), P('positive', 'string', 'D', { options: KEYS, field: true })], out: [P('value', 'number')], pure: (vs, n) => ({ value: vs.game.input.axis(vs.in(n, 'negative'), vs.in(n, 'positive')) }) },
  'input.move': { title: 'Move Input (WASD)', cat: 'Input', in: [], out: [P('vector', 'vector'), P('moving', 'bool')],
    pure: (vs) => { const i = vs.game.input; const v = new THREE.Vector3(i.axis('A', 'D') || i.axis('ArrowLeft', 'ArrowRight'), 0, i.axis('W', 'S') || i.axis('ArrowUp', 'ArrowDown')); if (v.lengthSq() > 1) v.normalize(); return { vector: v, moving: v.lengthSq() > 0 }; } },
  'input.mouse': { title: 'Mouse', cat: 'Input', in: [], out: [P('x', 'number'), P('y', 'number'), P('dx', 'number'), P('dy', 'number'), P('left', 'bool')], pure: (vs) => { const m = vs.game.input.mouse; return { x: m.x, y: m.y, dx: m.dx, dy: m.dy, left: vs.game.input.mouseHeld(0) }; } },

  // Animation
  'anim.play': { title: 'Play Animation', cat: 'Animation', in: [EXEC_IN, TARGET, P('clip', 'string', 'Run'), P('fade', 'number', 0.2), P('loop', 'bool', true, { field: true })], out: [THEN],
    exec: (vs, n) => { vs.target(n)?.userData.anim?.play(vs.in(n, 'clip'), { fade: vs.in(n, 'fade'), loop: vs.in(n, 'loop') }); return 'then'; } },
  'anim.setParam': { title: 'Set Anim Param', cat: 'Animation', in: [EXEC_IN, TARGET, P('param', 'string', 'speed'), P('value', 'any', 0)], out: [THEN], exec: (vs, n) => { vs.target(n)?.userData.anim?.set?.(vs.in(n, 'param'), vs.in(n, 'value')); return 'then'; }, desc: 'For models with an Anim Graph.' },
  'anim.trigger': { title: 'Anim Trigger', cat: 'Animation', in: [EXEC_IN, TARGET, P('trigger', 'string', 'jump')], out: [THEN], exec: (vs, n) => { vs.target(n)?.userData.anim?.trigger?.(vs.in(n, 'trigger')); return 'then'; } },
  'anim.state': { title: 'Anim State', cat: 'Animation', in: [TARGET], out: [P('state', 'string')], pure: (vs, n) => ({ state: vs.target(n)?.userData.anim?.current || '' }) },

  // AI
  'ai.setBlackboard': { title: 'Set Blackboard', cat: 'AI', in: [EXEC_IN, TARGET, P('key', 'string', 'target'), P('value', 'any', '')], out: [THEN], exec: (vs, n) => { const o = vs.target(n); if (o) (o.userData.blackboard ||= {})[vs.in(n, 'key')] = vs.in(n, 'value'); return 'then'; }, desc: 'Write to a behaviour tree agent\'s blackboard.' },
  'ai.getBlackboard': { title: 'Get Blackboard', cat: 'AI', in: [TARGET, P('key', 'string', 'target')], out: [P('value', 'any')], pure: (vs, n) => ({ value: vs.target(n)?.userData.blackboard?.[vs.in(n, 'key')] }) },

  // Effects, audio, UI, debug, scenes
  'vfx.spawn': { title: 'Spawn VFX', cat: 'Effects', in: [EXEC_IN, P('effect', 'string', 'assets/vfx/sparks.vfx.json', { asset: 'vfx' }), P('position', 'vector', [0, 0, 0]), P('attach', 'bool', false, { field: true, hint: 'follow self' })], out: [THEN],
    exec: (vs, n) => { vs.game.vfx(vs.in(n, 'effect'), vs.in(n, 'attach') ? { parent: vs.obj } : { position: vs.in(n, 'position') }); return 'then'; } },
  'camera.shake': { title: 'Camera Shake', cat: 'Effects', in: [EXEC_IN, P('amount', 'number', 0.4), P('duration', 'number', 0.35), P('frequency', 'number', 18)], out: [THEN],
    exec: (vs, n) => { vs.game.shake?.(vs.in(n, 'amount'), vs.in(n, 'duration'), vs.in(n, 'frequency')); return 'then'; } },
  'camera.shakeEnabled': { title: 'Set Camera Shake On/Off', cat: 'Effects', in: [EXEC_IN, P('on', 'bool', true)], out: [THEN],
    exec: (vs, n) => { if (vs.game.shake) vs.game.shakeEnabled = vs.in(n, 'on'); return 'then'; } },
  'dialogue.start': { title: 'Start Dialogue', cat: 'UI', in: [EXEC_IN, P('dialogue', 'string', 'assets/dialogue/intro.dialogue.json'), P('node', 'string', '')], out: [THEN],
    exec: (vs, n) => { vs.game.dialogue?.(vs.in(n, 'dialogue'), vs.in(n, 'node') ? { node: vs.in(n, 'node') } : {}).catch((e) => vs.game.log(e.message)); return 'then'; } },
  'audio.play': { title: 'Play Sound', cat: 'Effects', in: [EXEC_IN, P('sound', 'string', 'assets/audio/coin.mp3', { asset: 'audio' }), P('volume', 'number', 1), P('loop', 'bool', false, { field: true })], out: [THEN],
    exec: (vs, n) => { vs.game.sound(vs.in(n, 'sound'), { volume: vs.in(n, 'volume'), loop: vs.in(n, 'loop') }); return 'then'; } },
  'ui.text': { title: 'Show Text', cat: 'UI', in: [EXEC_IN, P('id', 'string', 'label'), P('text', 'string', 'Hello'), P('x', 'number', 20), P('y', 'number', 20), P('size', 'number', 24), P('color', 'string', '#ffffff'), P('center', 'bool', false, { field: true })], out: [THEN],
    exec: (vs, n) => { vs.game.ui.text(vs.in(n, 'id'), vs.in(n, 'text'), { x: vs.in(n, 'x'), y: vs.in(n, 'y'), size: vs.in(n, 'size'), color: vs.in(n, 'color'), center: vs.in(n, 'center') }); return 'then'; } },
  'ui.remove': { title: 'Remove Text', cat: 'UI', in: [EXEC_IN, P('id', 'string', 'label')], out: [THEN], exec: (vs, n) => { vs.game.ui.remove(vs.in(n, 'id')); return 'then'; } },
  'debug.print': { title: 'Print', cat: 'Debug', in: [EXEC_IN, P('value', 'any', 'Hello')], out: [THEN], exec: (vs, n) => { vs.game.log(coerce(vs.in(n, 'value'), 'string')); return 'then'; } },
  'scene.load': { title: 'Load Scene', cat: 'Scenes', in: [EXEC_IN, P('scene', 'string', 'scenes/main.scene.json', { asset: 'scene' })], out: [], exec: (vs, n) => { vs.game.loadScene(vs.in(n, 'scene')); return null; } },
  'comment': { title: 'Comment', cat: 'Debug', in: [P('text', 'string', 'Notes…', { field: true, multiline: true })], out: [], comment: true },
};
for (const [type, d] of Object.entries(NODES)) d.type = type;

// Serialisable catalogue for the editor and Claude (MCP).
export function describeNodes() {
  return Object.values(NODES).map((d) => ({
    type: d.type, title: d.title, category: d.cat, kind: d.event ? 'event' : d.pure ? 'pure' : d.comment ? 'comment' : 'exec',
    inputs: d.in.map(({ name, type, def, options, field, hint }) => ({ name, type, ...(def !== undefined ? { default: def } : {}), ...(options ? { options } : {}), ...(field ? { inlineOnly: true } : {}), ...(hint ? { hint } : {}) })),
    outputs: d.out.map(({ name, type }) => ({ name, type })), ...(d.desc ? { description: d.desc } : {}),
  }));
}

export function emptyVisualScript() {
  return {
    format: 'blackshark-visual-script', version: 1,
    variables: [{ name: 'speed', type: 'number', value: 90 }],
    nodes: [
      { id: 'n1', type: 'event.start', x: 40, y: 40 },
      { id: 'n2', type: 'debug.print', x: 280, y: 40, values: { value: 'Hello from a visual script!' } },
      { id: 'n3', type: 'event.update', x: 40, y: 200 },
      { id: 'n4', type: 'obj.rotate', x: 760, y: 200 },
      { id: 'n5', type: 'var.get', x: 40, y: 380, values: { name: 'speed' } },
      { id: 'n6', type: 'math.multiply', x: 290, y: 330 },
      { id: 'n7', type: 'value.vector', x: 500, y: 330 },
    ],
    links: [
      { from: ['n1', 'then'], to: ['n2', 'in'] },
      { from: ['n3', 'then'], to: ['n4', 'in'] },
      { from: ['n5', 'value'], to: ['n6', 'a'] }, { from: ['n3', 'dt'], to: ['n6', 'b'] },
      { from: ['n6', 'result'], to: ['n7', 'y'] }, { from: ['n7', 'vector'], to: ['n4', 'degrees'] },
    ],
  };
}

// ---------- interpreter ----------
export class VisualScript {
  constructor(graph, src = 'graph') {
    this.src = src;
    this.graph = graph;
    this.nodes = new Map((graph.nodes || []).filter((n) => NODES[n.type]).map((n) => [n.id, n]));
    for (const n of graph.nodes || []) if (!NODES[n.type]) console.warn(`[visual script ${src}] unknown node type ${n.type}`);
    this.linkTo = new Map(); this.linkFrom = new Map();
    for (const l of graph.links || []) {
      if (!this.nodes.has(l.from[0]) || !this.nodes.has(l.to[0])) continue;
      this.linkTo.set(l.to.join(':'), { node: l.from[0], pin: l.from[1] });
      const k = l.from.join(':');
      (this.linkFrom.get(k) || this.linkFrom.set(k, []).get(k)).push({ node: l.to[0], pin: l.to[1] });
    }
    this.byEvent = new Map();
    for (const n of this.nodes.values()) { const ev = NODES[n.type].event; if (ev) (this.byEvent.get(ev) || this.byEvent.set(ev, []).get(ev)).push(n); }
    this.vars = {}; this.varTypes = {};
    for (const v of graph.variables || []) { this.vars[v.name] = v.type === 'vector' ? toVec(v.value) : v.value; this.varTypes[v.name] = v.type; }
    this.outs = new Map(); this.states = new Map(); this.timers = []; this.cache = new Map();
    this.debug = new Map(); // nodeId -> time last run (editor highlights these while playing)
    this.params = Object.fromEntries((graph.variables || []).map((v) => [v.name, v.value]));
  }

  setParams(p) { for (const [k, v] of Object.entries(p || {})) if (k in this.vars) this.vars[k] = this.varTypes[k] === 'vector' ? toVec(v) : v; }

  // --- helpers used by node implementations ---
  get obj() { return this.object; }
  varType(name) { return this.varTypes[name]; }
  state(n) { return this.states.get(n.id) || this.states.set(n.id, {}).get(n.id); }
  out(n, pin, v) { (this.outs.get(n.id) || this.outs.set(n.id, {}).get(n.id))[pin] = v; }
  linked(n, pin) { return this.linkTo.has(n.id + ':' + pin); }
  raw(n, pin) { return n.values?.[pin]; }
  spec(n, pin) { return NODES[n.type].in.find((p) => p.name === pin); }
  in(n, pin) {
    const spec = this.spec(n, pin) || { type: 'any' };
    const l = this.linkTo.get(n.id + ':' + pin);
    let v;
    if (l) {
      const src = this.nodes.get(l.node), d = NODES[src.type];
      if (d.pure) {
        let r = this.cache.get(src.id);
        if (!r) { r = d.pure(this, src) || {}; this.cache.set(src.id, r); }
        v = r[l.pin];
      } else v = this.outs.get(src.id)?.[l.pin];
    } else v = n.values?.[pin] ?? spec.def;
    return coerce(v, spec.type);
  }
  target(n, pin = 'target') {
    if (this.linked(n, pin)) { const v = this.in(n, pin); return v?.isObject3D ? v : (typeof v === 'string' && v ? this.game.find(v) : null); }
    const name = n.values?.[pin] ?? this.spec(n, pin)?.def;
    return name ? this.game.find(name) : this.object;
  }
  after(seconds, n, pin) { this.timers.push({ left: Math.max(0, +seconds || 0), n, pin }); }

  fire(n, pin) {
    for (const t of this.linkFrom.get(n.id + ':' + pin) || []) this.run(this.nodes.get(t.node), t.pin);
  }
  run(n, pin = 'in') {
    if (++this.steps > 50000) throw new Error('visual script ran more than 50,000 nodes in one frame (endless loop?)');
    const d = NODES[n.type];
    if (!d.exec) return;
    this.cache.clear();
    this.debug.set(n.id, performance.now());
    let next;
    try { next = d.exec(this, n, pin); }
    catch (e) { throw new Error(`node "${d.title}" (${n.id}): ${e.message}`); }
    if (next && typeof next.then === 'function') {
      next.then((p) => { this.steps = 0; if (p) [].concat(p).forEach((x) => this.fire(n, x)); })
        .catch((e) => this.game.log(`Visual script ${this.src}: node "${d.title}" failed: ${e.message}`));
    } else if (next) for (const p of [].concat(next)) this.fire(n, p);
  }
  emit(event, outs = {}, filter) {
    this.steps = 0;
    for (const n of this.byEvent.get(event) || []) {
      if (filter && !filter(n)) continue;
      this.debug.set(n.id, performance.now());
      for (const [k, v] of Object.entries(outs)) this.out(n, k, v);
      this.cache.clear();
      this.fire(n, 'then');
    }
  }

  // --- script hooks (called by the runtime like a .js script) ---
  start() { this.emit('start'); }
  update(dt) {
    this.steps = 0;
    if (this.timers.length) {
      const due = [];
      this.timers = this.timers.filter((t) => { t.left -= dt; if (t.left <= 0) { due.push(t); return false; } return true; });
      for (const t of due) this.fire(t.n, t.pin);
    }
    const input = this.game.input;
    this.emit('key', {}, (n) => {
      const k = n.values?.key ?? 'Space', w = n.values?.when ?? 'pressed';
      return w === 'held' ? input.held(k) : w === 'released' ? input.released(k) : input.pressed(k);
    });
    if (this.byEvent.has('mouse')) this.emit('mouse', { x: input.mouse.x, y: input.mouse.y }, (n) => input.clicked(+(n.values?.button ?? 0)));
    if (this.byEvent.has('every')) {
      for (const n of this.byEvent.get('every')) {
        const st = this.state(n); st.t = (st.t || 0) + dt;
        const every = Math.max(0.01, +(n.values?.seconds ?? 1));
        if (st.t >= every) { st.t -= every; this.emit('every', {}, (x) => x === n); }
      }
    }
    this.emit('update', { dt });
  }
  lateUpdate(dt) { this.emit('lateUpdate', { dt }); }
  onCollision(other) { this.emit('collision', { other }); }
  onCollisionEnd(other) { this.emit('collisionEnd', { other }); }
  onTriggerEnter(other) { this.emit('triggerEnter', { other }); }
  onTriggerExit(other) { this.emit('triggerExit', { other }); }
  onEvent(name, data) { this.emit('custom', { data }, (n) => (n.values?.name ?? 'MyEvent') === name); }
  onDestroy() { this.emit('destroy'); }
}
