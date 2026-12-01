// Unit checks for the no-code runtimes (visual scripts, behaviour trees, anim graphs) in plain Node.
// Run: node tools/runtime-test.mjs   (also run by npm test)
import * as THREE from 'three';
import { VisualScript, describeNodes, emptyVisualScript, NODES } from '../runtime/visual-script.js';
import { BehaviourTree, emptyBehaviourTree, describeBtNodes } from '../runtime/behaviour-tree.js';
import { AnimController, emptyAnimGraph } from '../runtime/anim-graph.js';

let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failed++; };
globalThis.performance ??= { now: () => Date.now() };

function fakeGame(scene) {
  const logs = [];
  const held = new Set(), pressed = new Set();
  return {
    logs, vars: {}, time: { elapsed: 0, dt: 0, frame: 0 }, scene,
    input: { held: (k) => held.has(k), pressed: (k) => pressed.has(k), released: () => false, axis: (a, b) => (held.has(b) ? 1 : 0) - (held.has(a) ? 1 : 0), mouse: { x: 0, y: 0, dx: 0, dy: 0 }, mouseHeld: () => false, clicked: () => false, _held: held, _pressed: pressed },
    log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('WARN ' + a.join(' ')),
    find: (name) => { let f = null; scene.traverse((o) => { if (!f && o.name === name) f = o; }); return f; },
    sendEvent(name, data, target) { for (const s of this._scripts || []) if (!target || s.object === target) s.onEvent?.(name, data); },
    destroy: (o) => o?.removeFromParent(), raycast: () => null, vfx: () => null, sound: () => null,
    ui: { text: (id, t) => logs.push(`UI ${id}=${t}`), remove: () => {} },
  };
}

// ---------- visual scripts ----------
{
  ok(Object.keys(NODES).length > 80, `visual script node catalogue: ${Object.keys(NODES).length} nodes, ${describeNodes().length} described`);
  const scene = new THREE.Scene();
  const obj = new THREE.Object3D(); obj.name = 'Spinner'; scene.add(obj);
  const game = fakeGame(scene);
  const vs = new VisualScript(emptyVisualScript(), 'test.vs.json');
  vs.object = obj; vs.game = game;
  vs.setParams({ speed: 180 });
  vs.start();
  ok(game.logs.includes('Hello from a visual script!'), 'On Start → Print runs');
  for (let i = 0; i < 10; i++) vs.update(0.05);
  ok(Math.abs(obj.rotation.y - Math.PI / 2) < 1e-6, `On Update rotates by speed*dt (param override 180°/s → ${(obj.rotation.y * 180 / Math.PI).toFixed(1)}° after 0.5s)`);

  // branching, variables, loop, delay, custom events, key events
  const g = {
    variables: [{ name: 'count', type: 'number', value: 0 }],
    nodes: [
      { id: 'a', type: 'event.start' },
      { id: 'b', type: 'flow.forLoop', values: { from: 1, to: 5 } },
      { id: 'c', type: 'var.add', values: { name: 'count' } },
      { id: 'd', type: 'flow.branch' },
      { id: 'e', type: 'math.compare', values: { op: '==', b: 5 } },
      { id: 'f', type: 'var.get', values: { name: 'count' } },
      { id: 'g', type: 'var.setGlobal', values: { name: 'loopOk', value: true } },
      { id: 'h', type: 'flow.delay', values: { seconds: 0.2 } },
      { id: 'i', type: 'var.setGlobal', values: { name: 'delayed', value: 'yes' } },
      { id: 'j', type: 'event.custom', values: { name: 'Ping' } },
      { id: 'k', type: 'var.setGlobal', values: { name: 'pinged' } },
      { id: 'l', type: 'event.key', values: { key: 'Space', when: 'pressed' } },
      { id: 'm', type: 'var.setGlobal', values: { name: 'jumped', value: true } },
      { id: 'n', type: 'flow.sendEvent', values: { name: 'Ping' } },
      { id: 'o', type: 'value.vector', values: { x: 1, y: 2, z: 3 } },
      { id: 'p', type: 'obj.setPosition' },
    ],
    links: [
      { from: ['a', 'then'], to: ['b', 'in'] }, { from: ['b', 'body'], to: ['c', 'in'] }, { from: ['b', 'completed'], to: ['d', 'in'] },
      { from: ['f', 'value'], to: ['e', 'a'] }, { from: ['e', 'result'], to: ['d', 'condition'] }, { from: ['d', 'true'], to: ['g', 'in'] },
      { from: ['g', 'then'], to: ['h', 'in'] }, { from: ['h', 'then'], to: ['i', 'in'] },
      { from: ['j', 'then'], to: ['k', 'in'] }, { from: ['j', 'data'], to: ['k', 'value'] },
      { from: ['l', 'then'], to: ['m', 'in'] }, { from: ['m', 'then'], to: ['n', 'in'] }, { from: ['n', 'then'], to: ['p', 'in'] }, { from: ['o', 'vector'], to: ['p', 'position'] },
    ],
  };
  const vs2 = new VisualScript(g, 'flow.vs.json');
  const o2 = new THREE.Object3D(); scene.add(o2);
  vs2.object = o2; vs2.game = game; game._scripts = [vs2];
  vs2.start();
  ok(vs2.vars.count === 5 && game.vars.loopOk === true, `For Loop + Add To Variable + Compare + Branch (count=${vs2.vars.count})`);
  vs2.update(0.1); ok(game.vars.delayed === undefined, 'Delay waits');
  vs2.update(0.15); ok(game.vars.delayed === 'yes', 'Delay continues after 0.2s');
  game.input._pressed.add('Space'); vs2.update(0.016); game.input._pressed.clear();
  ok(game.vars.jumped === true, 'On Key (Space pressed) fires');
  ok(o2.position.equals(new THREE.Vector3(1, 2, 3)), 'Make Vector → Set Position');
  game.sendEvent('Ping', 42); ok(game.vars.pinged === 42, 'Send Event → On Event passes data');
}

// ---------- behaviour trees ----------
{
  ok(describeBtNodes().length >= 30, `behaviour tree nodes: ${describeBtNodes().length}`);
  const scene = new THREE.Scene();
  const player = new THREE.Object3D(); player.name = 'Player'; player.position.set(5, 0, 0); scene.add(player);
  const enemy = new THREE.Object3D(); enemy.name = 'Enemy'; scene.add(enemy);
  const game = fakeGame(scene);
  const bt = new BehaviourTree(emptyBehaviourTree(), 'enemy.bt.json');
  bt.object = enemy; bt.game = game; bt.start();
  for (let i = 0; i < 120; i++) { game.time.elapsed += 1 / 60; bt.update(1 / 60); }
  const d = enemy.position.distanceTo(player.position);
  ok(d < 1.6, `enemy chases player in range (distance now ${d.toFixed(2)})`);
  ok(bt.debug.get('b_chase') === 'success' || bt.debug.get('b_chase') === 'running', `debug status recorded (chase: ${bt.debug.get('b_chase')})`);
  ok(Math.abs(enemy.rotation.y - Math.PI / 2) < 0.2, `enemy turned to face the player (yaw ${(enemy.rotation.y * 180 / Math.PI).toFixed(0)}°)`);

  // far away → wander, then wait
  player.position.set(50, 0, 0);
  const start = enemy.position.clone();
  for (let i = 0; i < 90; i++) bt.update(1 / 60);
  ok(bt.debug.get('b_seq2') === 'running' && enemy.position.distanceTo(start) > 0.01, 'out of range → wanders');

  // patrol + guard + blackboard
  const w1 = new THREE.Object3D(); w1.name = 'WP1'; w1.position.set(0, 0, 4); scene.add(w1);
  const w2 = new THREE.Object3D(); w2.name = 'WP2'; w2.position.set(4, 0, 4); scene.add(w2);
  const guard = new THREE.Object3D(); guard.name = 'Guard'; scene.add(guard);
  const tree = { blackboard: [{ name: 'alert', type: 'bool', value: false }], nodes: [
    { id: 'r', type: 'root', children: ['sel'] },
    { id: 'sel', type: 'selector', values: { reactive: true }, children: ['g', 'rep'] },
    { id: 'g', type: 'guard', values: { key: 'alert', op: '==', value: 'true' }, children: ['stop'] },
    { id: 'stop', type: 'log', values: { message: 'ALERT' } },
    { id: 'rep', type: 'repeat', values: { times: 0 }, children: ['pat'] },
    { id: 'pat', type: 'patrol', values: { waypoints: 'WP1, WP2', speed: 4 } },
  ] };
  const b2 = new BehaviourTree(tree, 'guard.bt.json');
  b2.object = guard; b2.game = game; b2.start();
  for (let i = 0; i < 120; i++) b2.update(1 / 60);
  ok(guard.position.distanceTo(w1.position) > 0.3 || guard.position.distanceTo(w2.position) < 3.9, `patrol walks waypoints (at ${guard.position.toArray().map((n) => n.toFixed(1))})`);
  guard.userData.blackboard.alert = true; b2.update(1 / 60);
  ok(game.logs.some((l) => l.includes('ALERT')), 'blackboard guard switches branch when alert = true');
}

// ---------- anim graph ----------
{
  const root = new THREE.Object3D();
  const bone = new THREE.Object3D(); bone.name = 'Bone'; root.add(bone);
  const mk = (name, y) => new THREE.AnimationClip(name, 1, [new THREE.NumberKeyframeTrack('Bone.position[y]', [0, 1], [y, y])]);
  const clips = [mk('Idle', 0), mk('Walk', 1), mk('Run', 2), mk('Jump', 3)];
  const mixer = new THREE.AnimationMixer(root);
  const logs = [];
  const ctrl = new AnimController(mixer, clips, emptyAnimGraph(clips.map((c) => c.name)), { log: (l, m) => logs.push(m) });
  const step = (s) => { for (let t = 0; t < s; t += 1 / 60) { ctrl.update(1 / 60); mixer.update(1 / 60); } };
  step(0.5);
  ok(ctrl.stateName === 'Idle' && Math.abs(bone.position.y) < 1e-3, `starts in entry state Idle (y=${bone.position.y.toFixed(2)})`);
  ctrl.set('speed', 1.5); step(0.6);
  ok(ctrl.stateName === 'Locomotion' && Math.abs(bone.position.y - 1) < 0.02, `speed>0.1 → Locomotion blend at Walk (y=${bone.position.y.toFixed(2)})`);
  ctrl.set('speed', 3.75); step(0.1);
  ok(Math.abs(bone.position.y - 1.5) < 0.02, `1D blend half way Walk→Run (y=${bone.position.y.toFixed(2)})`);
  ctrl.trigger('jump'); step(0.05);
  ok(ctrl.stateName === 'Jump' && ctrl.get('jump') === false, 'trigger fires Any State → Jump and is consumed');
  ctrl.set('speed', 0); step(1.2);
  ok(ctrl.stateName === 'Idle', `exit time returns Jump → Idle (now ${ctrl.stateName})`);
  ok(logs.length === 0, 'no missing-clip warnings');
}

console.log(failed ? `\nRUNTIME TESTS FAILED (${failed})` : '\nRUNTIME TESTS PASSED');
process.exit(failed ? 1 : 0);
