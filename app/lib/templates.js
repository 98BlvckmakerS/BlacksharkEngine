// Files written into a brand new project.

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
                   vfx(path, { position, parent }) (particle effect), sendEvent(name, data, target?) (calls onEvent(name, data)),
                   vars (shared state between scripts), log(...), THREE
  this.game.input  held('W'), pressed('Space'), released('E'), axis('A', 'D'),
                   mouse { x, y, dx, dy }, mouseHeld(0), clicked(0)`;

function claudeMd(name) {
  return `# ${name}

This is a **BlackShark Engine** game project. BlackShark Engine is a desktop editor for browser games
built on Three.js and Rapier physics. Open this folder in BlackShark Engine to edit it visually.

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
    obj('o_player', 'Player', 'capsule', [[0, 1.2, 0]], prim('#f2c14e'),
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

function emptyScene() {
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

function projectFiles(name, template) {
  const starter = template !== 'empty';
  const files = {
    'project.json': JSON.stringify({
      format: 'blackshark-project', version: 1, name, engine: 'blackshark-engine',
      startScene: 'scenes/main.scene.json', mode: '3d',
      build: { title: name },
    }, null, 2) + '\n',
    'scenes/main.scene.json': JSON.stringify(starter ? starterScene() : emptyScene(), null, 2) + '\n',
    'CLAUDE.md': claudeMd(name),
    'README.md': `# ${name}\n\nA game made with BlackShark Engine. Open this folder in BlackShark Engine to edit it.\n\nBuild: **Build → Export web** writes \`build/web\`, a static site you can host on Render or itch.io.\n`,
    '.gitignore': '.blackshark/\nbuild/\nnode_modules/\n*.log\n',
    '.gitattributes': ['*.glb', '*.fbx', '*.png', '*.jpg', '*.jpeg', '*.webp', '*.hdr', '*.ktx2', '*.mp3', '*.ogg', '*.wav', '*.m4a', '*.bin']
      .map((p) => `${p} filter=lfs diff=lfs merge=lfs -text`).join('\n') + '\n',
  };
  if (starter) {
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

module.exports = { projectFiles, claudeMd, NEW_SCRIPT, SCRIPT_API, emptyScene };
