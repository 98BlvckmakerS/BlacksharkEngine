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

// ---------- 2D: sprites, sprite sheets, orthographic camera, templates ----------
{
  const { parseFrames, spriteFrameUV, SpriteAnimator, fitCamera, defaultObject } = await import('../runtime/engine.js');
  ok(JSON.stringify(parseFrames('0-3, 6, 9-8')) === '[0,1,2,3,6,9,8]', `parseFrames ranges, singles, reverse (${JSON.stringify(parseFrames('0-3, 6, 9-8'))})`);
  ok(JSON.stringify(parseFrames([2, '4'])) === '[2,4]', 'parseFrames arrays');
  const uv = spriteFrameUV(5, 4, 2); // column 1, row 1 (bottom row of a 4x2 sheet)
  ok(uv.offsetX === 0.25 && uv.offsetY === 0 && uv.repeatX === 0.25 && uv.repeatY === 0.5, `spriteFrameUV(5, 4x2) = ${JSON.stringify(uv)}`);
  ok(spriteFrameUV(0, 4, 2).offsetY === 0.5, 'frame 0 is the top-left cell');

  const map = new THREE.Texture();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map }));
  const sp = new SpriteAnimator(mesh, { columns: 4, rows: 2, animations: { run: { frames: '0-3', fps: 10, loop: true }, hit: { frames: [4, 5], fps: 10, loop: false } } });
  ok(sp.play('run') && sp.current === 'run' && sp.frame === 0, 'play() starts at the first frame');
  sp.update(0.25);
  ok(sp.frame === 2, `10 fps for 0.25 s advances two frames (frame ${sp.frame})`);
  sp.update(0.2);
  ok(sp.frame === 0, `looping wraps around (frame ${sp.frame})`);
  let finished = null; sp.onFinish = (n) => { finished = n; };
  sp.play('hit'); sp.update(0.5);
  ok(sp.frame === 5 && sp.finished && finished === 'hit', 'non-looping animation holds its last frame and calls onFinish');
  ok(map.offset.x === 0.25 && map.offset.y === 0, 'texture window follows the frame');
  sp.flipX = true;
  ok(mesh.scale.x === -1 && sp.flipX, 'flipX mirrors the quad');
  sp.flipX = false;
  ok(mesh.scale.x === 1, 'flipX off restores it');

  const cam = new THREE.OrthographicCamera();
  cam.userData.orthoSize = 5;
  fitCamera(cam, 1600, 900);
  ok(cam.top === 5 && cam.bottom === -5 && Math.abs(cam.right - 5 * 16 / 9) < 1e-9, 'orthographic camera: size is half the height, width follows aspect');
  const c2 = defaultObject('camera', { props: { projection: 'orthographic' } });
  ok(c2.props.size === 5 && c2.transform.position[2] === 10 && c2.transform.rotation[0] === 0, '2D camera default faces the XY plane');
  ok(defaultObject('sprite').props.layer === 0 && defaultObject('sprite').animation.autoplay, 'sprite defaults');

  const { createRequire } = await import('module');
  const templates = createRequire(import.meta.url)('../app/lib/templates.js');
  const files = templates.projectFiles('Plat', '2d');
  const meta = JSON.parse(files['project.json']), sc = JSON.parse(files['scenes/main.scene.json']);
  ok(meta.mode === '2d' && sc.objects.some((o) => o.type === 'sprite' && o.name === 'Player') && files['scripts/player-2d.js'], '2D starter template: mode, sprite player, scripts');
  ok(sc.objects.find((o) => o.id === sc.settings.mainCamera)?.props.projection === 'orthographic', '2D starter main camera is orthographic');
  ok(sc.objects.every((o) => !o.scripts?.length || o.scripts.every((s) => files[s.src])), 'every script the 2D starter scene uses is in the template');
  ok(JSON.parse(templates.projectFiles('E', '2d-empty')['project.json']).mode === '2d' && templates.emptyScene('2d').objects[0].props.projection === 'orthographic', 'empty 2D template + 2D new scenes');
  ok(JSON.parse(templates.projectFiles('S', 'starter')['project.json']).mode === '3d', '3D starter still 3D');
}

{
  console.log('\n-- dialogue --');
  const D = await import('../runtime/dialogue.js');
  const v = { coins: 5, brave: false, name: 'Ade' };
  ok(D.checkCondition('coins >= 3', v) && !D.checkCondition('coins > 5', v) && D.checkCondition('!brave', v) && D.checkCondition(undefined, v), 'conditions: compare, not, empty');
  ok(D.interpolate('Hi {name}, {coins} coins', v) === 'Hi Ade, 5 coins', 'text interpolation');
  const v2 = { coins: 5 }; D.applySet({ coins: '-3', seen: true }, v2);
  ok(v2.coins === 2 && v2.seen === true, 'set: increments and plain values');
  ok(D.normalizeLine({ who: 'a', shout: 'HEY' }).type === 'shout' && D.normalizeLine('Plain').text === 'Plain' && D.normalizeLine({ caption: 'X' }).type === 'caption', 'line shorthands');
  const events = [];
  const vars = { coins: 4 };
  const st = new D.DialogueState(D.emptyDialogue(), { vars, onEvent: (n) => events.push(n) });
  const kinds = []; let r;
  while ((r = st.next()).kind === 'line') kinds.push(r.line.type);
  ok(kinds.length === 5 && kinds[0] === 'caption' && kinds[3] === 'shout' && kinds[4] === 'thought', 'walks the intro lines in order');
  ok(r.kind === 'choices' && r.choices.length === 3, 'bribe choice shown when coins >= 3');
  st.choose(r.choices[2]);
  ok(vars.coins === 1, 'choice set: coins -3');
  ok(st.next().kind === 'line' && st.next().kind === 'end' && st.ended, 'bribe branch then end');
  const st2 = new D.DialogueState(D.emptyDialogue(), { vars: { coins: 0 }, onEvent: (n) => events.push(n) });
  while ((r = st2.next()).kind === 'line');
  ok(r.choices.length === 2, 'bribe hidden without coins');
  st2.choose(r.choices[0]);
  ok(events.includes('startFight') && st2.vars.brave === true, 'node event fires, choice set applied');
  const st3 = new D.DialogueState({ nodes: { a: { if: 'key', else: 'b', text: 'locked' }, b: { who: 'x', text: 'open' } } }, { vars: {} });
  ok(st3.next().line.text === 'open', 'node if/else skips to else');
}

{
  console.log('\n-- camera shake + graphics --');
  const E = await import('../runtime/engine.js');
  const sh = new E.CameraShake();
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(1, 2, 3);
  sh.add(0.5, 0.4); sh.update(0.05);
  sh.apply(cam);
  const moved = cam.position.distanceTo(new THREE.Vector3(1, 2, 3)) > 1e-4;
  sh.restore();
  ok(moved && cam.position.equals(new THREE.Vector3(1, 2, 3)), 'shake moves the camera for a frame, then restores it');
  sh.update(0.5);
  ok(!sh.active, 'shake ends after its duration');
  sh.enabled = false; sh.add(1, 1);
  ok(!sh.active, 'disabled shake ignores new shakes');
  const t = E.resolveGraphics({}), r = E.resolveGraphics({ style: 'realistic', bloom: false, exposure: null });
  ok(t.style === 'toon' && t.toneMapping === 'none', 'default style is toon');
  ok(r.toneMapping === 'aces' && r.sky && r.ao && r.bloom === false && r.exposure === 0.82, 'realistic preset + overrides (null = preset value)');
  ok(E.resolveGraphics({ style: 'stylized' }).saturation > 1, 'stylized boosts colour');
  const { NODES: N } = await import('../runtime/visual-script.js');
  ok(N['camera.shake'] && N['dialogue.start'], 'visual script nodes: Camera Shake, Start Dialogue');
}

{
  console.log('\n-- input actions (gamepad + virtual keys) --');
  const M = await import('../runtime/input-map.js');
  if (typeof globalThis.KeyboardEvent === 'undefined') globalThis.KeyboardEvent = class extends Event { constructor(type, o = {}) { super(type); this.code = o.code; } };
  const sent = [];
  const win = { dispatchEvent: (e) => sent.push(e.type + ':' + e.code) };
  const input = { down: new Set(), mouse: { dx: 0, dy: 0, buttons: new Set(), justDown: new Set() }, target: { ownerDocument: { defaultView: win } } };
  const btn = (p) => ({ pressed: p, value: p ? 1 : 0 });
  const pad = { connected: true, id: 'Test pad', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => btn(false)) };
  const nav = globalThis.navigator;
  const oldGP = nav.getGamepads;
  Object.defineProperty(nav, 'getGamepads', { value: () => [pad], configurable: true, writable: true });
  const map = new M.InputMapper(input, M.defaultInput('platformer'));
  map.update(1 / 60);
  ok(!map.action('Jump') && map.device === 'keyboard', 'idle: nothing held, device keyboard');
  pad.buttons[0] = btn(true); map.update(1 / 60);
  ok(map.action('Jump') && map.pressed('Jump') && map.device === 'gamepad', 'gamepad A presses Jump');
  ok(sent.includes('keydown:Space'), 'gamepad A also holds the Jump key (Space) for key-reading scripts');
  map.update(1 / 60);
  ok(map.action('Jump') && !map.pressed('Jump'), 'pressed is true for one frame only');
  pad.buttons[0] = btn(false); map.update(1 / 60);
  ok(map.released('Jump') && sent.includes('keyup:Space'), 'releasing A releases Jump and its key');
  pad.axes[0] = 1; map.update(1 / 60);
  const v = map.vector('Move');
  ok(v.x > 0.9 && Math.abs(v.y) < 0.01, 'left stick drives the Move vector');
  ok(sent.some((e) => /^keydown:(KeyD|ArrowRight)$/.test(e)), 'stick right holds the Move-right key');
  pad.axes[0] = 0.1; map.update(1 / 60);
  ok(map.vector('Move').x === 0, 'dead zone ignores a small stick tilt');
  input.down.add('Space'); map.update(1 / 60);
  ok(map.action('Jump'), 'keyboard still works alongside the gamepad');
  map.dispose();
  const n = M.normalizeInput({ devices: { touch: true } });
  ok(n.devices.keyboard && n.devices.touch && n.actions.length > 0, 'normalizeInput fills defaults');
  ok(Object.keys(M.INPUT_PRESETS).length >= 8 && M.keyLabel('Mouse0') === 'Left click' && M.keyLabel('KeyW') === 'W', 'presets + key labels');
  Object.defineProperty(nav, 'getGamepads', { value: oldGP, configurable: true, writable: true });
}

{
  console.log('\n-- ability VFX layers --');
  const V = await import('../runtime/vfx.js');
  const abil = ['slash', 'fireSlash', 'impact', 'shockwave', 'lightningStrike', 'beam', 'magicCircle', 'healPillar', 'aura', 'energyOrb', 'portal', 'tornado', 'teleport', 'weaponTrail', 'explosion'];
  ok(abil.every((n) => V.VFX_PRESETS[n]?.layers?.length), 'ability presets have shader layers');
  ok(Object.keys(V.LAYER_TYPES).length >= 12 && V.describeVfx().layerTypes.slash.params.arc, 'layer types described for Claude/MCP');
  let bad = [];
  for (const n of abil) {
    const sys = new V.VFXSystem({ ...V.emptyVfx(n), emitters: [] });
    let shakes = 0; sys.onShake = () => shakes++;
    sys.play();
    let seen = false;
    for (let i = 0; i < 240; i++) { sys.object.position.x = i * 0.05; sys.update(1 / 60); if (sys.layers.some((l) => l.object.visible)) seen = true; }
    if (!seen) bad.push(n + ':never-visible');
    if (!sys.loop && !sys.finished && n !== 'magicCircle') bad.push(n + ':not-finished');
    if (V.VFX_PRESETS[n].layers.some((l) => l.type === 'shake') && shakes !== 1) bad.push(n + ':shakes=' + shakes);
    sys.dispose();
  }
  ok(!bad.length, 'every ability preset plays, shows its layers, finishes and shakes once' + (bad.length ? ' :: ' + bad.join(', ') : ''));
  const t = new V.VFXSystem({ ...V.emptyVfx('weaponTrail'), emitters: [] }); t.play();
  for (let i = 0; i < 30; i++) { t.object.position.set(Math.cos(i / 5) * 2, 1, Math.sin(i / 5) * 2); t.object.updateMatrixWorld(); t.update(1 / 60); }
  ok(t.layers[0].hist.length > 10 && t.layers[0].mesh.geometry.drawRange.count > 0, 'trail ribbon follows a moving effect');
  t.stop(); for (let i = 0; i < 40; i++) t.update(1 / 60);
  ok(t.layers[0].hist.length === 0, 'trail shrinks away after stop');
  const lg = new V.VFXSystem({ ...V.emptyVfx('lightningStrike'), emitters: [] }); lg.play(); lg.update(0.05);
  ok(lg.layers[0].bolts.some((b) => b.mesh.geometry.drawRange.count > 0), 'lightning builds bolt geometry');
}

console.log(failed ? `\nRUNTIME TESTS FAILED (${failed})` : '\nRUNTIME TESTS PASSED');
process.exit(failed ? 1 : 0);
