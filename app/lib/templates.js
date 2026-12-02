// Files written into a brand new project.
const { GENRES, genreList, genreInput } = require('./genres');

const SCRIPT_API = `Scripts live in scripts/ and are attached to objects in the Inspector.
A script is an ES module whose default export is an object (or class) with any of:
  params: { speed: 5 }          // defaults, editable per object in the Inspector
  start()                       // once, when Play begins
  update(dt)                    // every frame (dt = seconds)
  lateUpdate(dt)                // after physics, good for cameras
  onCollision(other) / onCollisionEnd(other)
  onTriggerEnter(other) / onTriggerExit(other)   // physics.sensor = true objects
  onDestroy()
  onEvent(name, data)           // from game.sendEvent or a visual script / behaviour tree "Send Event"
No-code assets (edit them in the editor, or as JSON; see docs/FORMAT.md in the engine):
  scripts/*.vs.json             visual scripts (node graphs), attached like scripts
  scripts/*.bt.json             AI behaviour trees, attached like scripts (blackboard: this.object.userData.blackboard)
  assets/anim/*.anim.json       anim graphs: a model's animation.graph
  assets/vfx/*.vfx.json         particle effects: objects of type "vfx" (props.effect) or game.vfx()
Inside a script:
  this.object      the Three.js Object3D (position, rotation, scale, visible, children)
  this.rb          physics body helper (velocity, setVelocity, impulse, force, teleport) or null
  this.anim        animation helper for models (play('Run', { fade, loop, speed }), stop(), clips;
                   with an anim graph: set('speed', 3), trigger('jump'), get(name), current = state name)
  this.game        engine API: input, time, camera, scene, find(name), findAll(name), byId(id),
                   spawn(type, patch), destroy(obj), raycast(origin, dir, max), sound(src, opts),
                   ui.text(id, text, { x, y, size, color, center }), ui.remove(id), loadScene(path),
                   object.userData.rig (capsules with props.look 'mannequin'): rig.trigger('attack'|'punch'|'kick'|'hit'|'wave'|'cheer'), rig.aiming = true,
                   vfx(pathOrPreset, { position, parent, rotation, lookAt, scale }) (effect; presets: slash, fireSlash, impact, shockwave, lightningStrike, beam, magicCircle, healPillar, aura, energyOrb, portal, tornado, teleport, weaponTrail, explosion, sparks, dust...), sendEvent(name, data, target?) (calls onEvent(name, data)),
                   vars (shared state between scripts), log(...), THREE
  this.game.input  held('W'), pressed('Space'), released('E'), axis('A', 'D'),
                   mouse { x, y, dx, dy }, mouseHeld(0), clicked(0)
2D (project.json "mode": "2d"):
  Objects of type "sprite" are flat, unlit pictures (props.image) or coloured shapes (props.shape rect/circle).
  Size = image cell size / pixelsPerUnit (1 x 1 without an image); scale the object to resize. props.layer: higher draws on top.
  this.sprite      sprite helper: play('run', { restart, speed }), stop(), flipX, flipY, current, clips, setFrame(i),
                   onFinish = (name) => {} for non-looping animations. Animations live in props.animations
                   ({ run: { frames: "0-5", fps: 10, loop: true } }) on a sheet cut into props.columns x props.rows.
  Physics keeps bodies on the X/Y plane (rotation only around Z). this.rb.setVelocity(x, y, 0).
  The camera is orthographic (props.projection "orthographic", props.size = half the visible height).
  this.game.is2D, this.game.cameraSize (get/set zoom), this.game.mouseWorld, this.game.screenToWorld(x, y)
Input actions (project.json "input", edited in 🎮 Input): this.game.input.action("Jump") held, actionPressed / actionReleased, vector("Move") -> {x, y};
  input.device ("keyboard" | "gamepad" | "touch"), input.vibrate(0.6, 200). Gamepad/touch also press the action's first key.
Camera shake: this.game.shake(0.4, 0.35) (amount in units, seconds); this.game.shakeEnabled = false (e.g. an options menu); shakeStrength.
Graphics: scene settings.graphics.style "toon" | "stylized" | "realistic" (+ overrides); this.game.graphics = { bloom: false } at runtime.
Dialogue: await this.game.dialogue('assets/dialogue/intro.dialogue.json', { node, pause: true, skippable }) -> { end, vars }; this.game.dialogueActive`;

function claudeMd(name, mode = '3d') {
  return `# ${name}

This is a **BlackShark Engine** game project. BlackShark Engine is a desktop editor for browser games
built on Three.js and Rapier physics. Open this folder in BlackShark Engine to edit it visually.
${mode === '2d' ? '\nThis is a **2D** project (`"mode": "2d"` in project.json): sprites, an orthographic camera, and physics on the X/Y plane.\nx is right, y is up, z only orders things front to back (prefer props.layer for draw order).\n' : ''}
## Layout
- \`project.json\`: name, start scene, settings.
- \`scenes/*.scene.json\`: scenes as JSON (objects, transforms, props, physics, scripts).
- \`scripts/*.js\`: game logic attached to objects.
- \`assets/models\` (FBX, glTF/GLB, OBJ), \`assets/textures\` (PNG, JPG, TGA), \`assets/audio\`. Unity and Unreal imports land in \`assets/unity/<pack>\` and \`assets/unreal/<project>\`.
- \`ui/\`: reserved for UI layouts.
- \`build/web\`: exported game (git-ignored); deploy it as a static site (e.g. Render).

## Working on this project with Claude
When BlackShark Engine is open it exposes the \`blackshark-engine\` MCP tools (get_scene, add_object,
update_object, delete_object, play, get_console, screenshot, ...). Prefer those tools for scene
changes so the editor stays in sync; edit scripts in \`scripts/\` with normal file edits.
After changing gameplay, use \`play\` + \`get_console\` (and \`screenshot\`) to check it works.

Rotations in scene files are in degrees. Positions are metres, y is up.

## Script API
${SCRIPT_API}
`;
}

const SPIN = `// Spins an object. Attach to anything.
export default {
  params: { speed: 90, bob: 0.25 },
  start() { this.baseY = this.object.position.y; },
  update(dt) {
    this.object.rotation.y += this.speed * (Math.PI / 180) * dt;
    this.object.position.y = this.baseY + Math.sin(this.game.time.elapsed * 3) * this.bob;
  },
};
`;

const PLAYER = `// WASD / arrow keys to run, Space to jump. Needs a dynamic physics body with lockRotation.
export default {
  params: { speed: 6, jump: 6 },
  start() {
    this.game.vars.coins = 0;
    this.game.ui.text('coins', 'COINS: 0', { x: 20, y: 16, size: 28 });
    this.game.ui.text('help', 'WASD to run · SPACE to jump', { x: 20, bottom: 16, size: 16 });
  },
  update() {
    if (!this.rb) return;
    const input = this.game.input;
    const x = input.axis('A', 'D') || input.axis('left', 'right');
    const z = input.axis('W', 'S') || input.axis('up', 'down');
    const v = this.rb.velocity;
    const len = Math.hypot(x, z) || 1;
    this.rb.setVelocity((x / len) * this.speed, v.y, (z / len) * this.speed);
    const grounded = Math.abs(v.y) < 0.05;
    if (input.pressed('Space') && grounded) this.rb.impulse(0, this.jump, 0);
    if (this.object.position.y < -10) this.rb.teleport(0, 2, 0);
  },
  onTriggerEnter(other) {
    if (other.name.startsWith('Coin')) {
      this.game.destroy(other);
      this.game.vars.coins++;
      this.game.ui.text('coins', 'COINS: ' + this.game.vars.coins, { x: 20, y: 16, size: 28 });
    }
  },
};
`;

const FOLLOW = `// Smoothly follows a target object. Attach to the camera.
export default {
  params: { target: 'Player', offset: [0, 5, 9], smooth: 5 },
  start() { this.t = this.game.find(this.target); },
  lateUpdate(dt) {
    if (!this.t) return;
    const THREE = this.game.THREE;
    const want = new THREE.Vector3(...this.offset).add(this.t.position);
    this.object.position.lerp(want, 1 - Math.exp(-this.smooth * dt));
    this.object.lookAt(this.t.position.x, this.t.position.y + 1, this.t.position.z);
  },
};
`;

const PLAYER_2D = `// 2D platformer player: A/D or arrows to run, Space/W/Up to jump. Needs a dynamic body with lockRotation.
export default {
  params: { speed: 7, jump: 11, coyote: 0.1 },
  start() {
    this.game.vars.coins = 0;
    this.sinceGround = 0;
    this.game.ui.text('coins', 'COINS: 0', { x: 20, y: 16, size: 28 });
    this.game.ui.text('help', 'A/D or ←/→ to run · SPACE to jump', { x: 20, bottom: 16, size: 16 });
  },
  update(dt) {
    if (!this.rb) return;
    const input = this.game.input;
    const x = input.axis('A', 'D') || input.axis('left', 'right');
    const v = this.rb.velocity;
    this.rb.setVelocity(x * this.speed, v.y, 0);
    if (x && this.sprite) this.sprite.flipX = x < 0;
    // grounded when not moving vertically; a short "coyote time" makes jumps forgiving
    this.sinceGround = Math.abs(v.y) < 0.05 ? 0 : this.sinceGround + dt;
    const jump = input.pressed('Space') || input.pressed('W') || input.pressed('up');
    if (jump && this.sinceGround < this.coyote) { this.rb.setVelocity(v.x, this.jump, 0); this.sinceGround = 1; }
    if (this.object.position.y < -15) this.rb.teleport(0, 2, 0);
  },
  onTriggerEnter(other) {
    if (other.name.startsWith('Coin')) {
      this.game.destroy(other);
      this.game.vars.coins++;
      this.game.ui.text('coins', 'COINS: ' + this.game.vars.coins, { x: 20, y: 16, size: 28 });
    }
  },
};
`;

const FOLLOW_2D = `// 2D camera: smoothly follows a target on X/Y. Attach to the camera.
export default {
  params: { target: 'Player', offset: [0, 1.5], smooth: 5 },
  start() { this.t = this.game.find(this.target); },
  lateUpdate(dt) {
    if (!this.t) return;
    const k = 1 - Math.exp(-this.smooth * dt);
    this.object.position.x += (this.t.position.x + this.offset[0] - this.object.position.x) * k;
    this.object.position.y += (this.t.position.y + this.offset[1] - this.object.position.y) * k;
  },
};
`;

const BOB_2D = `// Bobs an object up and down and pulses its size. Attach to pickups.
export default {
  params: { bob: 0.15, speed: 3 },
  start() { this.baseY = this.object.position.y; this.baseScale = this.object.scale.clone(); this.phase = Math.random() * 6; },
  update() {
    const t = this.game.time.elapsed * this.speed + this.phase;
    this.object.position.y = this.baseY + Math.sin(t) * this.bob;
    const s = 1 + Math.sin(t * 2) * 0.08;
    this.object.scale.set(this.baseScale.x * s, this.baseScale.y * s, 1);
  },
};
`;

function obj(id, name, type, t, props = {}, extra = {}) {
  return {
    id, name, type, parent: null, visible: true,
    transform: { position: t[0] || [0, 0, 0], rotation: t[1] || [0, 0, 0], scale: t[2] || [1, 1, 1] },
    props, physics: { body: 'none' }, scripts: [], ...extra,
  };
}

function starterScene() {
  const prim = (color, outline = true) => ({ color, toon: true, outline, castShadow: true, receiveShadow: true });
  const objects = [
    obj('o_sun', 'Sun', 'light', [[6, 12, 6]], { kind: 'directional', color: '#fff4e0', intensity: 2.5, castShadow: true }),
    obj('o_camera', 'Main Camera', 'camera', [[0, 5, 9], [-25, 0, 0]], { fov: 60, near: 0.1, far: 1000 },
      { scripts: [{ src: 'scripts/follow-camera.js', params: { target: 'Player' } }] }),
    obj('o_ground', 'Ground', 'plane', [[0, 0, 0], [0, 0, 0], [30, 1, 30]], prim('#6b8f4e', false),
      { physics: { body: 'static' } }),
    obj('o_player', 'Player', 'capsule', [[0, 1.2, 0]], { ...prim('#f2c14e'), look: 'mannequin' },
      { physics: { body: 'dynamic', lockRotation: true, friction: 0.2 }, scripts: [{ src: 'scripts/player.js', params: {} }] }),
  ];
  const crates = [[3, 0.5, -2], [3, 1.5, -2], [-4, 0.5, -4], [-2.5, 0.5, 3]];
  crates.forEach((p, i) => objects.push(obj(`o_crate${i}`, `Crate ${i + 1}`, 'box', [p], prim('#b5651d'), { physics: { body: 'dynamic', mass: 1 } })));
  const coins = [[0, 1, -5], [5, 1, 3], [-5, 1, 2], [2, 3, -2]];
  coins.forEach((p, i) => objects.push(obj(`o_coin${i}`, `Coin ${i + 1}`, 'cylinder', [p, [90, 0, 0], [0.6, 0.12, 0.6]], prim('#ffd23f'),
    { physics: { body: 'kinematic', sensor: true }, scripts: [{ src: 'scripts/spin.js', params: {} }] })));
  return {
    format: 'blackshark-scene', version: 1, name: 'main',
    settings: { background: '#9fd3f0', ambientColor: '#ffffff', ambientIntensity: 1.2, gravity: -9.81, mainCamera: 'o_camera', fog: false, fogNear: 30, fogFar: 120 },
    objects,
  };
}

const sprite = (props) => ({ image: '', color: '#ffffff', shape: 'rect', pixelsPerUnit: 100, pixelArt: false, flipX: false, flipY: false, opacity: 1, layer: 0, columns: 1, rows: 1, frame: 0, animations: {}, ...props });
const camera2d = (extra = {}) => obj('o_camera', 'Main Camera', 'camera', [[0, 1.5, 10]], { projection: 'orthographic', size: 6, near: 0.1, far: 1000 }, extra);
const settings2d = { background: '#1b1d2b', ambientColor: '#ffffff', ambientIntensity: 1.2, gravity: -25, mainCamera: 'o_camera', fog: false, fogNear: 30, fogFar: 120 };

function starterScene2d() {
  const objects = [
    camera2d({ scripts: [{ src: 'scripts/follow-camera-2d.js', params: { target: 'Player' } }] }),
    obj('o_sky', 'Sky Glow', 'sprite', [[0, 4, -5], [0, 0, 0], [80, 14, 1]], sprite({ color: '#2b2f4a', layer: -10 })),
    obj('o_ground', 'Ground', 'sprite', [[0, -3, 0], [0, 0, 0], [40, 1, 1]], sprite({ color: '#46c37b', layer: 0 }), { physics: { body: 'static', friction: 0.2 } }),
    obj('o_player', 'Player', 'sprite', [[0, 0, 0], [0, 0, 0], [0.8, 1.2, 1]], sprite({ color: '#f2c14e', layer: 5 }),
      { physics: { body: 'dynamic', lockRotation: true, friction: 0, mass: 1 }, scripts: [{ src: 'scripts/player-2d.js', params: {} }] }),
  ];
  // jump peaks ~2.4 units (jump 11, gravity -25), so each step up is at most 2
  const plats = [[5, -0.5, 4], [10, 1.5, 3], [-6, -0.75, 3], [15, 3.5, 4]];
  plats.forEach(([x, y, w], i) => objects.push(obj(`o_plat${i}`, `Platform ${i + 1}`, 'sprite', [[x, y, 0], [0, 0, 0], [w, 0.5, 1]], sprite({ color: '#8b6fd6', layer: 0 }), { physics: { body: 'static', friction: 0.2 } })));
  const crates = [[-3, -2], [-3, -1]];
  crates.forEach(([x, y], i) => objects.push(obj(`o_crate${i}`, `Crate ${i + 1}`, 'sprite', [[x, y, 0]], sprite({ color: '#b5651d', layer: 1 }), { physics: { body: 'dynamic', mass: 1 } })));
  const coins = [[5, 0.6], [10, 2.6], [-6, 0.3], [15, 4.6], [2, -1.8]];
  coins.forEach(([x, y], i) => objects.push(obj(`o_coin${i}`, `Coin ${i + 1}`, 'sprite', [[x, y, 0], [0, 0, 0], [0.5, 0.5, 1]], sprite({ color: '#ffd23f', shape: 'circle', layer: 2 }),
    { physics: { body: 'kinematic', sensor: true }, scripts: [{ src: 'scripts/bob.js', params: {} }] })));
  return { format: 'blackshark-scene', version: 1, name: 'main', settings: { ...settings2d }, objects };
}

function emptyScene2d() {
  return {
    format: 'blackshark-scene', version: 1, name: 'main', settings: { ...settings2d, gravity: -9.81 },
    objects: [
      camera2d(),
      obj('o_ground', 'Ground', 'sprite', [[0, -3, 0], [0, 0, 0], [20, 1, 1]], sprite({ color: '#46c37b' }), { physics: { body: 'static' } }),
    ],
  };
}

function emptyScene(mode) {
  if (mode === '2d') return emptyScene2d();
  return {
    format: 'blackshark-scene', version: 1, name: 'main',
    settings: { background: '#9fd3f0', ambientColor: '#ffffff', ambientIntensity: 1.2, gravity: -9.81, mainCamera: 'o_camera', fog: false, fogNear: 30, fogFar: 120 },
    objects: [
      obj('o_sun', 'Sun', 'light', [[6, 12, 6]], { kind: 'directional', color: '#ffffff', intensity: 2.5, castShadow: true }),
      obj('o_camera', 'Main Camera', 'camera', [[0, 5, 12], [-18, 0, 0]], { fov: 60, near: 0.1, far: 1000 }),
      obj('o_ground', 'Ground', 'plane', [[0, 0, 0], [0, 0, 0], [20, 1, 20]], { color: '#6b8f4e', toon: true, outline: false, castShadow: false, receiveShadow: true }, { physics: { body: 'static' } }),
    ],
  };
}

// templates: "starter", "empty" (3D), "2d" (2D platformer starter), "2d-empty", or a genre id from genres.js
function projectFiles(name, template) {
  const genre = GENRES[template];
  const mode = genre ? genre.mode : String(template || '').startsWith('2d') ? '2d' : '3d';
  const starter = !genre && template !== 'empty' && template !== '2d-empty';
  const scene = genre ? genre.scene() : mode === '2d' ? (starter ? starterScene2d() : emptyScene2d()) : (starter ? starterScene() : emptyScene());
  const files = {
    'project.json': JSON.stringify({
      format: 'blackshark-project', version: 1, name, engine: 'blackshark-engine',
      startScene: 'scenes/main.scene.json', mode, ...(genre ? { input: genreInput(genre) } : {}),
      build: { title: name },
    }, null, 2) + '\n',
    'scenes/main.scene.json': JSON.stringify(scene, null, 2) + '\n',
    'CLAUDE.md': claudeMd(name, mode),
    'README.md': `# ${name}\n\nA game made with BlackShark Engine. Open this folder in BlackShark Engine to edit it.\n\nBuild: **Build → Export web** writes \`build/web\`, a static site you can host on Render or itch.io.\n`,
    '.gitignore': '.blackshark/\nbuild/\nnode_modules/\n*.log\n',
    '.gitattributes': ['*.glb', '*.fbx', '*.png', '*.jpg', '*.jpeg', '*.webp', '*.hdr', '*.ktx2', '*.mp3', '*.ogg', '*.wav', '*.m4a', '*.bin']
      .map((p) => `${p} filter=lfs diff=lfs merge=lfs -text`).join('\n') + '\n',
  };
  if (genre) {
    Object.assign(files, genre.files({ PLAYER_2D, FOLLOW_2D, BOB_2D }));
    files['README.md'] = `# ${name}

${genre.label}: ${genre.desc}

Made with BlackShark Engine. Open this folder in BlackShark Engine to edit it.

Build: **Build → Export web** writes \`build/web\`, a static site you can host on Render or itch.io.
`;
  } else if (mode === '2d') {
    files['scripts/bob.js'] = BOB_2D;
    if (starter) {
      files['scripts/player-2d.js'] = PLAYER_2D;
      files['scripts/follow-camera-2d.js'] = FOLLOW_2D;
    }
  } else if (starter) {
    files['scripts/spin.js'] = SPIN;
    files['scripts/player.js'] = PLAYER;
    files['scripts/follow-camera.js'] = FOLLOW;
  } else {
    files['scripts/spin.js'] = SPIN;
  }
  return files;
}

const NEW_SCRIPT = (name) => `// ${name}
export default {
  params: { speed: 1 },
  start() {
    // runs once when Play starts
  },
  update(dt) {
    // runs every frame; this.object is the Three.js object
  },
};
`;

// Every template the New Project dialog offers, grouped.
function templateList() {
  return [
    { id: 'starter', group: 'Basic', label: '3D starter', desc: 'A player, crates and coins.', mode: '3d' },
    { id: 'empty', group: 'Basic', label: 'Empty 3D scene', desc: 'Ground, light and camera.', mode: '3d' },
    { id: '2d', group: 'Basic', label: '2D platformer', desc: 'Run, jump, coins, platforms.', mode: '2d' },
    { id: '2d-empty', group: 'Basic', label: 'Empty 2D scene', desc: 'Orthographic camera and a floor.', mode: '2d' },
    ...genreList(),
  ];
}

module.exports = { projectFiles, claudeMd, NEW_SCRIPT, SCRIPT_API, emptyScene, templateList };
