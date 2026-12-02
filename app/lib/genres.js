// Genre templates for new projects: a playable scene + the scripts it needs.
// Each genre: { label, group, mode, desc, scene(), scripts: { 'scripts/x.js': source }, extra files }.
// Scripts only use the public script API (SCRIPT_API in templates.js), so they double as examples.

// ---------- scene helpers ----------
function obj(id, name, type, t, props = {}, extra = {}) {
  if (type === 'capsule' && props.look === undefined) props = { ...props, look: 'mannequin' }; // humanoid instead of a plain capsule
  return {
    id, name, type, parent: null, visible: true,
    transform: { position: t[0] || [0, 0, 0], rotation: t[1] || [0, 0, 0], scale: t[2] || [1, 1, 1] },
    props, physics: { body: 'none' }, scripts: [], ...extra,
  };
}
const mat = (color, o = {}) => ({ color, toon: true, outline: true, castShadow: true, receiveShadow: true, ...o });
const flat = (color, o = {}) => mat(color, { outline: false, ...o });
const sc = (src, params = {}) => ({ src, params });
const stat = (o = {}) => ({ physics: { body: 'static', ...o } });
const dyn = (o = {}) => ({ physics: { body: 'dynamic', ...o } });
const sun = (pos = [8, 14, 6], intensity = 2.6) => obj('o_sun', 'Sun', 'light', [pos], { kind: 'directional', color: '#fff2dd', intensity, castShadow: true });
const camera = (pos, rot = [0, 0, 0], scripts = [], fov = 60) => obj('o_camera', 'Main Camera', 'camera', [pos, rot], { fov, near: 0.1, far: 2000 }, { scripts });
const ground = (size = 60, color = '#6b8f4e', id = 'o_ground') => obj(id, 'Ground', 'plane', [[0, 0, 0], [0, 0, 0], [size, 1, size]], flat(color, { castShadow: false }), stat({ friction: 0.8 }));
function scene(objects, settings = {}, name = 'main') {
  return {
    format: 'blackshark-scene', version: 1, name,
    settings: { background: '#9fd3f0', ambientColor: '#ffffff', ambientIntensity: 1.2, gravity: -9.81, mainCamera: 'o_camera', fog: false, fogNear: 30, fogFar: 120, ...settings },
    objects,
  };
}
// 2D
const sprite = (props) => ({ image: '', color: '#ffffff', shape: 'rect', pixelsPerUnit: 100, pixelArt: false, flipX: false, flipY: false, opacity: 1, layer: 0, columns: 1, rows: 1, frame: 0, animations: {}, ...props });
const sp = (id, name, pos, scale, props, extra) => obj(id, name, 'sprite', [[pos[0], pos[1], 0], [0, 0, 0], [scale[0], scale[1], 1]], sprite(props), extra);
const cam2d = (size = 6, scripts = [], pos = [0, 1.5]) => obj('o_camera', 'Main Camera', 'camera', [[pos[0], pos[1], 10]], { projection: 'orthographic', size, near: 0.1, far: 1000 }, { scripts });
const scene2d = (objects, settings = {}) => scene(objects, { background: '#1b1d2b', gravity: -25, ...settings });

// ---------- shared scripts ----------
const LIB_MATH = `const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const lerpAngle = (a, b, t) => { let d = ((b - a + 540) % 360) - 180; return a + d * t; };`;

const ORBIT_CAMERA = `// Third-person orbit camera. Click to capture the mouse (Esc frees it), or hold the right button. Wheel zooms.
// Shares its yaw in game.vars.camYaw so the player can move relative to the camera.
${LIB_MATH}
export default {
  params: { target: 'Player', distance: 7, height: 1.6, sensitivity: 0.22, smooth: 14, minPitch: -15, maxPitch: 70 },
  start() {
    this.t = this.game.find(this.target);
    this.yaw = 0; this.pitch = 18;
    this.game.vars.camYaw = 0;
    this.game.ui.text('look-help', 'CLICK to look around · ESC frees the mouse', { right: 16, bottom: 16, size: 14 });
  },
  update() {
    const input = this.game.input;
    if (input.clicked(0) && !input.pointerLocked) input.lockPointer();
    if (input.pointerLocked || input.mouseHeld(2)) {
      this.yaw -= input.mouse.dx * this.sensitivity;
      this.pitch = clamp(this.pitch + input.mouse.dy * this.sensitivity, this.minPitch, this.maxPitch);
    }
    if (input.mouse.wheel) this.distance = clamp(this.distance + input.mouse.wheel * 0.01, 3, 16);
    this.game.vars.camYaw = this.yaw;
  },
  lateUpdate(dt) {
    if (!this.t) return;
    const THREE = this.game.THREE;
    const y = THREE.MathUtils.degToRad(this.yaw), p = THREE.MathUtils.degToRad(this.pitch);
    const focus = this.t.position.clone(); focus.y += this.height;
    const back = new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
    // keep the camera in front of walls
    const hit = this.game.raycast(focus, back, this.distance, { exclude: this.t });
    const dist = hit ? Math.max(hit.distance - 0.3, 1) : this.distance;
    const want = focus.clone().addScaledVector(back, dist);
    this.object.position.lerp(want, 1 - Math.exp(-this.smooth * dt));
    this.object.lookAt(focus);
  },
};
`;

const FOLLOW = `// Follows a target from a fixed offset (top-down, side-on or chase views). Attach to the camera.
export default {
  params: { target: 'Player', offset: [0, 14, 10], lookOffset: [0, 0, 0], smooth: 6 },
  start() { this.t = this.game.find(this.target); },
  lateUpdate(dt) {
    if (!this.t) return;
    const THREE = this.game.THREE;
    const want = new THREE.Vector3(...this.offset).add(this.t.position);
    this.object.position.lerp(want, 1 - Math.exp(-this.smooth * dt));
    this.object.lookAt(new THREE.Vector3(...this.lookOffset).add(this.t.position));
  },
};
`;

const SPIN = `// Spins and bobs an object. Attach to pickups.
export default {
  params: { speed: 120, bob: 0.2 },
  start() { this.baseY = this.object.position.y; this.phase = Math.random() * 6; },
  update(dt) {
    this.object.rotation.y += this.speed * Math.PI / 180 * dt;
    this.object.position.y = this.baseY + Math.sin(this.game.time.elapsed * 3 + this.phase) * this.bob;
  },
};
`;

const MOVER = `// Moves back and forth (kinematic platforms, doors, saws). Give the object a Kinematic body to carry the player.
export default {
  params: { offset: [0, 0, 6], period: 4, phase: 0 },
  start() { this.from = this.object.position.clone(); },
  update() {
    const t = (this.game.time.elapsed / this.period + this.phase) * Math.PI * 2;
    const k = 0.5 - Math.cos(t) * 0.5;
    this.object.position.set(this.from.x + this.offset[0] * k, this.from.y + this.offset[1] * k, this.from.z + this.offset[2] * k);
  },
};
`;

// Player with health, used by shooters and melee. Other scripts deal damage with
// game.sendEvent('damage', { amount, from }, player).
const HEALTH_HUD = `
function hud(self) {
  const g = self.game;
  g.ui.bar('hp', self.hp / self.maxHp, { x: 20, y: 18, width: 240, height: 16, color: '#e5534b' });
  g.ui.text('hp-label', 'HP', { x: 268, y: 12, size: 20 });
  g.ui.text('score', 'SCORE ' + (g.vars.score || 0), { right: 20, y: 12, size: 26 });
}
function hurt(self, d, onDeath) {
  if (self.dead || self.invulnerable > 0) return;
  self.hp -= d.amount;
  self.game.shake(0.25, 0.25);
  self.game.ui.text('hurt', ' ', { x: 0, y: 0, right: 0, bottom: 0, background: 'rgba(229,83,75,.3)' });
  setTimeout(() => self.game.ui.remove('hurt'), 120);
  hud(self);
  if (self.hp <= 0) { self.dead = true; onDeath(); }
}
function gameOver(self, text = 'YOU DIED') {
  const g = self.game;
  g.ui.text('over', text, { x: '50%', y: '38%', size: 64, center: true, color: '#e5534b' });
  g.ui.text('over2', 'Press R to restart', { x: '50%', y: '52%', size: 24, center: true });
  g.input.unlockPointer();
}`;

const ENEMY = `// Enemy: chases the target, winds up (flashes) and hits when close. Takes 'damage' events.
// Works for 3D (capsules) and the top-down shooter. Needs a dynamic body with lockRotation.
export default {
  params: { target: 'Player', speed: 3, health: 60, damage: 12, range: 1.7, windup: 0.45, cooldown: 1.1, sight: 40, points: 10 },
  start() {
    this.hp = this.health; this.cool = Math.random(); this.wind = 0; this.flash = 0;
    const g = this.game;
    g.vars.enemies = g.vars.enemies || new Set();
    g.vars.enemies.add(this.object);
    this.mat = this.object.material || null;
  },
  update(dt) {
    if (this.dead || !this.rb) return;
    const g = this.game, t = this.t || (this.t = g.find(this.target));
    this.cool -= dt;
    if (this.flash > 0 && (this.flash -= dt) <= 0) this.mat?.emissive?.setScalar(0);
    if (!t || g.vars.playerDead) { const v = this.rb.velocity; this.rb.setVelocity(0, v.y, 0); return; }
    const dx = t.position.x - this.object.position.x, dz = t.position.z - this.object.position.z;
    const dist = Math.hypot(dx, dz);
    const v = this.rb.velocity;
    if (this.wind > 0) {
      this.rb.setVelocity(0, v.y, 0);
      if ((this.wind -= dt) <= 0) {
        this.mat?.emissive?.setScalar(0);
        if (dist < this.range + 0.4) g.sendEvent('damage', { amount: this.damage, from: this.object }, t);
        this.cool = this.cooldown;
      }
      return;
    }
    if (dist < this.range && this.cool <= 0) { this.wind = this.windup; this.mat?.emissive?.set('#ff3b30'); this.object.userData.rig?.trigger('punch', this.windup + 0.2); return; }
    if (dist < this.sight && dist > this.range * 0.8) {
      this.rb.setVelocity(dx / dist * this.speed, v.y, dz / dist * this.speed);
      this.rb.setYaw(Math.atan2(dx, dz) * 180 / Math.PI);
    } else this.rb.setVelocity(0, v.y, 0);
  },
  onEvent(name, d) {
    if (name !== 'damage' || this.dead) return;
    const g = this.game;
    this.hp -= d.amount;
    this.mat?.emissive?.set('#ffffff'); this.flash = 0.08; this.wind = 0; this.object.userData.rig?.trigger('hit');
    if (d.dir && this.rb) this.rb.impulse(d.dir.x * (d.knockback ?? 4), 1.5, d.dir.z * (d.knockback ?? 4));
    if (this.hp > 0) return;
    this.dead = true;
    g.vars.enemies?.delete(this.object);
    g.vars.score = (g.vars.score || 0) + this.points;
    g.vfx('explosion', { position: this.object.position.clone() });
    g.shake(0.2, 0.25);
    g.sendEvent('enemyDied', { object: this.object });
    g.destroy(this.object);
  },
};
`;

const SPAWNER = `// Spawns enemies around this object in waves that grow. Attach to an Empty.
export default {
  params: { every: 2.2, max: 8, radius: 16, first: 1, color: '#d64545', health: 50, speed: 3.4 },
  start() { this.timer = this.first; this.wave = 1; this.spawned = 0; this.game.vars.wave = 1; },
  update(dt) {
    const g = this.game;
    if (g.vars.playerDead) return;
    const alive = g.vars.enemies ? g.vars.enemies.size : 0;
    if ((this.timer -= dt) > 0 || alive >= this.max + this.wave) return;
    this.timer = Math.max(0.5, this.every - this.wave * 0.12);
    const a = Math.random() * Math.PI * 2, c = this.object.position;
    g.spawn('capsule', {
      name: 'Enemy', transform: { position: [c.x + Math.cos(a) * this.radius, 1.1, c.z + Math.sin(a) * this.radius] },
      props: { color: this.color, toon: true, outline: true, castShadow: true, look: 'mannequin' },
      physics: { body: 'dynamic', lockRotation: true, friction: 0.1 },
      scripts: [{ src: 'scripts/enemy.js', params: { health: this.health + this.wave * 5, speed: this.speed + this.wave * 0.1, range: 1.5 } }],
    });
    if (++this.spawned % 6 === 0) { this.wave++; g.vars.wave = this.wave; g.ui.text('wave', 'WAVE ' + this.wave, { x: '50%', y: 14, size: 30, center: true }); }
  },
};
`;

// ---------- 3D: third-person adventure ----------
const TP_PLAYER = `// Third-person player: WASD moves relative to the camera, SHIFT runs, SPACE jumps (twice in the air).
// Needs a dynamic body with lockRotation. Touch "Coin…" to collect, "Checkpoint…" to save, "Spikes…" to respawn, "Goal" to win.
${LIB_MATH}
export default {
  params: { speed: 6, run: 1.6, jump: 7.5, turn: 14, airJumps: 1 },
  start() {
    const g = this.game;
    this.spawn = this.object.position.clone();
    this.yaw = 0; this.jumps = 0;
    g.vars.coins = 0;
    this.hud();
    g.ui.text('help', 'WASD move · SHIFT run · SPACE jump (double jump!)', { x: 20, bottom: 16, size: 16 });
  },
  hud() { this.game.ui.text('coins', 'COINS: ' + this.game.vars.coins, { x: 20, y: 16, size: 28 }); },
  update(dt) {
    if (!this.rb || this.won) return;
    const g = this.game, input = g.input, THREE = g.THREE;
    const x = input.axis('A', 'D') || input.axis('left', 'right');
    const z = input.axis('S', 'W') || input.axis('down', 'up');
    const cy = THREE.MathUtils.degToRad(g.vars.camYaw || 0);
    const move = new THREE.Vector3(-Math.sin(cy) * z + Math.cos(cy) * x, 0, -Math.cos(cy) * z - Math.sin(cy) * x);
    if (move.lengthSq() > 1) move.normalize();
    const v = this.rb.velocity, vy = v.y;
    const speed = this.speed * (input.held('shift') ? this.run : 1);
    this.rb.setVelocity(move.x * speed, vy, move.z * speed);
    if (move.lengthSq() > 0.01) {
      this.yaw = lerpAngle(this.yaw, Math.atan2(move.x, move.z) * 180 / Math.PI, 1 - Math.exp(-this.turn * dt));
      this.rb.setYaw(this.yaw);
    }
    const grounded = vy < 0.5 && this.rb.grounded;
    if (grounded) this.jumps = 0;
    if (input.pressed('Space') && (grounded || this.jumps <= this.airJumps)) {
      this.rb.setVelocity(move.x * speed, this.jump, move.z * speed);
      this.jumps = grounded ? 1 : this.jumps + 1;
      if (!grounded) this.game.vfx('dust', { position: this.object.position.clone() });
    }
    if (this.object.position.y < -15) this.respawn();
  },
  respawn() {
    const p = this.game.vars.checkpoint || this.spawn;
    this.rb.teleport(p.x, p.y + 1, p.z);
    this.game.shake(0.3, 0.3);
  },
  onTriggerEnter(other) {
    const g = this.game, n = other.name;
    if (n.startsWith('Coin')) {
      g.vfx('coinSparkle', { position: other.position.clone() });
      g.destroy(other);
      g.vars.coins++; this.hud();
    } else if (n.startsWith('Checkpoint')) {
      if (g.vars.checkpoint?.equals(other.position)) return;
      g.vars.checkpoint = other.position.clone();
      g.vfx('magic', { position: other.position.clone() });
      g.ui.text('toast', 'CHECKPOINT', { x: '50%', y: 60, size: 30, center: true });
      setTimeout(() => g.ui.remove('toast'), 1200);
    } else if (n.startsWith('Spikes') || n.startsWith('Lava')) this.respawn();
    else if (n === 'Goal' && !this.won) {
      this.won = true;
      g.vfx('confetti', { position: other.position.clone() });
      g.ui.text('win', 'YOU WIN!  ' + g.vars.coins + ' COINS', { x: '50%', y: '40%', size: 60, center: true, color: '#ffd23f' });
    }
  },
};
`;

function thirdPersonScene({ platformer = false } = {}) {
  const o = [
    sun(),
    camera([0, 4, 8], [-15, 0, 0], [sc('scripts/orbit-camera.js', { target: 'Player' })]),
    ground(platformer ? 24 : 80, '#6b8f4e'),
    obj('o_player', 'Player', 'capsule', [[0, 1.2, 0]], mat('#f2c14e'), { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/player.js')] }),
  ];
  const coin = (i, p) => obj(`o_coin${i}`, `Coin ${i + 1}`, 'cylinder', [p, [90, 0, 0], [0.6, 0.12, 0.6]], mat('#ffd23f', { castShadow: false }),
    { physics: { body: 'kinematic', sensor: true }, scripts: [sc('scripts/spin.js')] });
  if (!platformer) {
    // a small valley: rocks, trees, ramps and coins
    [[8, -6, 3], [-10, -3, 2.2], [5, 12, 2.6], [-14, 10, 3.4], [16, 4, 2]].forEach(([x, z, s], i) =>
      o.push(obj(`o_rock${i}`, `Rock ${i + 1}`, 'sphere', [[x, s * 0.35, z], [0, i * 40, 0], [s, s * 0.8, s]], mat('#8a8f99'), stat())));
    [[-6, -12], [12, -14], [-18, -4], [20, 12], [-4, 18], [3, -20]].forEach(([x, z], i) => {
      o.push(obj(`o_trunk${i}`, `Tree ${i + 1}`, 'cylinder', [[x, 1.2, z], [0, 0, 0], [0.5, 2.4, 0.5]], mat('#7a5230'), stat()));
      o.push(obj(`o_leaves${i}`, `Leaves ${i + 1}`, 'cone', [[x, 3.6, z], [0, 0, 0], [3, 3.6, 3]], mat('#3f8f4a'), stat()));
    });
    o.push(obj('o_ramp', 'Ramp', 'box', [[0, 0.9, -10], [-18, 0, 0], [5, 0.4, 7]], mat('#c0a070'), stat()));
    o.push(obj('o_ledge', 'Ledge', 'box', [[0, 2, -16.5], [0, 0, 0], [6, 0.6, 5]], mat('#c0a070'), stat()));
    [[0, 1, -5], [5, 1, 3], [-5, 1, 2], [0, 3.2, -16], [-14, 1, 14], [14, 1, -6], [9, 1, 9]].forEach((p, i) => o.push(coin(i, p)));
    o.push(obj('o_goal', 'Goal', 'cylinder', [[-14, 1.5, -18], [0, 0, 0], [1.2, 3, 1.2]], mat('#46c37b', { castShadow: false }), { physics: { body: 'static', sensor: true } }));
    return scene(o, { graphics: { style: 'stylized' }, fog: true, fogNear: 40, fogFar: 140 });
  }
  // platformer course: floating platforms, a moving platform, spikes, checkpoints, goal
  const plats = [[0, 2, -14, 5, 5], [0, 4, -22, 4, 4], [7, 5.5, -27, 4, 4], [14, 7, -27, 4, 4], [24, 8.5, -27, 5, 5], [24, 10, -40, 4, 4], [24, 12, -50, 6, 6]];
  plats.forEach(([x, y, z, w, d], i) => o.push(obj(`o_plat${i}`, `Platform ${i + 1}`, 'box', [[x, y, z], [0, 0, 0], [w, 0.6, d]], mat(i % 2 ? '#8b6fd6' : '#5aa9e6'), stat())));
  o.push(obj('o_mover', 'Moving Platform', 'box', [[24, 9, -32], [0, 0, 0], [3.5, 0.5, 3.5]], mat('#f28c38'), { physics: { body: 'kinematic', friction: 1 }, scripts: [sc('scripts/mover.js', { offset: [0, 0, -4], period: 3.5 })] }));
  o.push(obj('o_spikes', 'Spikes', 'box', [[0, 0.3, -7], [0, 0, 0], [5, 0.6, 1.2]], mat('#d64545'), { physics: { body: 'static', sensor: true } }));
  o.push(obj('o_lava', 'Lava', 'plane', [[12, 0.05, -30], [0, 0, 0], [60, 1, 60]], flat('#ff5a1f', { castShadow: false, toon: false }), { physics: { body: 'static', sensor: true } }));
  o.push(obj('o_cp1', 'Checkpoint 1', 'cylinder', [[14, 8.2, -27], [0, 0, 0], [0.5, 1.6, 0.5]], mat('#46c37b'), { physics: { body: 'static', sensor: true } }));
  [[0, 3.2, -14], [0, 5.2, -22], [7, 6.7, -27], [14, 9.4, -27], [24, 9.7, -27], [24, 11.2, -40]].forEach((p, i) => o.push(coin(i, p)));
  o.push(obj('o_goal', 'Goal', 'cylinder', [[24, 14, -51], [0, 0, 0], [1, 3.4, 1]], mat('#ffd23f', { castShadow: false }), { physics: { body: 'static', sensor: true }, scripts: [sc('scripts/spin.js', { bob: 0 })] }));
  return scene(o, { graphics: { style: 'toon' }, background: '#8fd0ff' });
}

// ---------- 3D: first-person shooter ----------
const FPS_PLAYER = `// First-person shooter. Click to play (captures the mouse). WASD move, SHIFT sprint, SPACE jump,
// left click shoot (hold for auto), R reload. Hits send 'damage' events to whatever they hit.
${LIB_MATH}
${HEALTH_HUD}
export default {
  params: { speed: 5.5, sprint: 1.6, jump: 6, sensitivity: 0.12, eye: 0.65, fireRate: 9, damage: 22, magazine: 30, reloadTime: 1.2, health: 100 },
  start() {
    const g = this.game;
    this.cam = g.camera; this.cam.rotation.order = 'YXZ';
    this.yaw = this.object.rotation.y * 180 / Math.PI; this.pitch = 0; this.recoil = 0;
    this.cool = 0; this.ammo = this.magazine; this.reloading = 0;
    this.hp = this.maxHp = this.health; this.invulnerable = 0;
    g.vars.score = 0;
    g.ui.text('cross', '+', { x: '50%', y: '50%', size: 30, center: true });
    g.ui.text('help', 'CLICK to play · WASD · SHIFT sprint · SPACE jump · R reload · ESC frees the mouse', { x: 20, bottom: 16, size: 15 });
    this.ammoHud(); hud(this);
    // view model: a rifle with gloved hands, held in front of the camera
    this.gun = null; this.bob = 0; this.kick = 0;
    g.spawn('empty', { name: 'View Gun', props: { look: 'rifle', arms: true, color: '#3a3f47' } }).then((gun) => {
      this.cam.add(gun); gun.rotation.set(0, Math.PI, 0);
      gun.traverse((m) => { if (m.isMesh) m.castShadow = false; });
      this.gun = gun;
    });
  },
  ammoHud() { this.game.ui.text('ammo', this.reloading > 0 ? 'RELOADING…' : this.ammo + ' / ' + this.magazine, { right: 24, bottom: 20, size: 34 }); },
  update(dt) {
    const g = this.game, input = g.input;
    if (this.dead) { if (input.pressed('R')) g.loadScene('scenes/main.scene.json'); return; }
    if (!this.rb) return;
    if (input.pointerLocked) {
      this.yaw -= input.mouse.dx * this.sensitivity;
      this.pitch = clamp(this.pitch - input.mouse.dy * this.sensitivity, -85, 85);
    } else if (input.clicked(0)) { input.lockPointer(); return; }
    const y = this.yaw * Math.PI / 180;
    const x = input.axis('A', 'D'), z = input.axis('S', 'W');
    let mx = -Math.sin(y) * z + Math.cos(y) * x, mz = -Math.cos(y) * z - Math.sin(y) * x;
    const len = Math.hypot(mx, mz) || 1; if (len > 1) { mx /= len; mz /= len; }
    const speed = this.speed * (input.held('shift') && z > 0 ? this.sprint : 1);
    const v = this.rb.velocity, vy = v.y;
    this.rb.setVelocity(mx * speed, vy, mz * speed);
    if (input.pressed('Space') && vy < 0.5 && this.rb.grounded) this.rb.setVelocity(mx * speed, this.jump, mz * speed);
    this.cool -= dt; this.invulnerable -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 12);
    if (this.reloading > 0 && (this.reloading -= dt) <= 0) { this.ammo = this.magazine; this.ammoHud(); }
    if (input.pressed('R') && this.reloading <= 0 && this.ammo < this.magazine) { this.reloading = this.reloadTime; this.ammoHud(); }
    if (input.pointerLocked && input.mouseHeld(0) && this.cool <= 0 && this.reloading <= 0) {
      if (this.ammo > 0) this.fire();
      else { this.reloading = this.reloadTime; this.ammoHud(); }
    }
    if (this.object.position.y < -20) this.rb.teleport(0, 2, 0);
  },
  lateUpdate(dt) {
    this.cam.position.copy(this.object.position); this.cam.position.y += this.eye;
    this.cam.rotation.set((this.pitch + this.recoil) * Math.PI / 180, this.yaw * Math.PI / 180, 0);
    if (this.gun && this.rb) {
      // walk bob, recoil kick and a reload dip
      const v = this.rb.velocity, sp = Math.min(1, Math.hypot(v.x, v.z) / this.speed);
      this.bob += dt * (6 + sp * 6) * (sp > 0.1 ? 1 : 0.15);
      this.kick = Math.max(0, this.kick - dt * 9);
      const r = this.reloading > 0 ? Math.sin(Math.min(1, 1 - this.reloading / this.reloadTime) * Math.PI) : 0;
      this.gun.position.set(0.16 + Math.sin(this.bob) * 0.012 * sp, -0.19 + Math.abs(Math.cos(this.bob)) * 0.012 * sp - r * 0.18, -0.52 + this.kick * 0.05);
      this.gun.rotation.set(-this.kick * 0.08 - r * 0.6, Math.PI, r * 0.4);
    }
  },
  fire() {
    const g = this.game, THREE = g.THREE;
    this.cool = 1 / this.fireRate; this.ammo--; this.ammoHud();
    this.recoil = Math.min(this.recoil + 1.2, 6);
    g.shake(0.04, 0.08, 30);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion);
    dir.x += (Math.random() - 0.5) * 0.01; dir.y += (Math.random() - 0.5) * 0.01;
    const mz = this.gun?.getObjectByName('Muzzle');
    const muzzle = mz ? mz.getWorldPosition(new THREE.Vector3()) : this.cam.position.clone().addScaledVector(dir, 0.8).add(new THREE.Vector3(0, -0.15, 0));
    this.kick = 1;
    g.vfx('muzzleFlash', { position: muzzle });
    const hit = g.raycast(this.cam.position, dir, 200, { exclude: this.object });
    if (!hit) return;
    g.vfx('sparks', { position: hit.point });
    if (hit.object) {
      g.sendEvent('damage', { amount: this.damage, point: hit.point, dir, knockback: 2 }, hit.object);
      if (hit.object.userData.rb && !hit.object.userData.scripts?.length) hit.object.userData.rb.impulse(dir.x * 2, dir.y * 2, dir.z * 2);
    }
  },
  onEvent(name, d) {
    if (name === 'damage') hurt(this, d, () => { this.game.vars.playerDead = true; gameOver(this); });
  },
};
`;

const TARGET = `// Shooting target: flashes when hit, explodes and scores when its health runs out, then pops back up.
export default {
  params: { health: 60, points: 5, respawn: 4 },
  start() { this.hp = this.health; this.flash = 0; this.home = this.object.position.clone(); },
  update(dt) {
    if (this.flash > 0 && (this.flash -= dt) <= 0) this.object.material?.emissive?.setScalar(0);
    if (this.down > 0 && (this.down -= dt) <= 0) { this.object.visible = true; this.hp = this.health; this.object.position.copy(this.home); }
  },
  onEvent(name, d) {
    if (name !== 'damage' || !this.object.visible) return;
    const g = this.game;
    this.hp -= d.amount; this.flash = 0.07;
    this.object.material?.emissive?.set('#ffffff');
    if (this.hp > 0) return;
    g.vfx('explosion', { position: this.object.position.clone() });
    g.shake(0.15, 0.2);
    g.vars.score = (g.vars.score || 0) + this.points;
    g.ui.text('score', 'SCORE ' + g.vars.score, { right: 20, y: 12, size: 26 });
    this.object.visible = false; this.object.position.y -= 100; this.down = this.respawn;
  },
};
`;

function fpsScene() {
  const o = [
    sun([10, 18, 4], 3),
    camera([0, 1.8, 10]),
    ground(70, '#7d7a70'),
    obj('o_player', 'Player', 'capsule', [[0, 1.1, 10]], flat('#4a6fa5', { castShadow: false, look: '' }), { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/fps-player.js')] }),
  ];
  // arena walls
  [[0, -30, 60, 1], [0, 30, 60, 1], [-30, 0, 1, 60], [30, 0, 1, 60]].forEach(([x, z, w, d], i) =>
    o.push(obj(`o_wall${i}`, `Wall ${i + 1}`, 'box', [[x, 2, z], [0, 0, 0], [w, 4, d]], flat('#a39e93'), stat())));
  // cover: crates and pillars
  [[-6, -2], [5, -6], [-10, -12], [9, 2], [0, -16], [14, -14], [-15, 4]].forEach(([x, z], i) =>
    o.push(obj(`o_cover${i}`, `Crate ${i + 1}`, 'box', [[x, 0.75, z], [0, i * 23, 0], [1.5, 1.5, 1.5]], mat('#a0703c', { outline: false, roughness: 0.8 }), dyn({ mass: 4 }))));
  [[-18, -20], [18, -20], [-18, 18], [18, 18]].forEach(([x, z], i) =>
    o.push(obj(`o_pillar${i}`, `Pillar ${i + 1}`, 'cylinder', [[x, 3, z], [0, 0, 0], [2, 6, 2]], flat('#c9c3b5'), stat())));
  // targets
  [[-8, -22], [-3, -24], [3, -24], [8, -22], [-20, -8], [20, -8]].forEach(([x, z], i) =>
    o.push(obj(`o_target${i}`, `Target ${i + 1}`, 'box', [[x, 1.6, z], [0, 0, 0], [1.2, 1.2, 0.3]], flat('#e5534b', { toon: false }), { physics: { body: 'kinematic' }, scripts: [sc('scripts/target.js')] })));
  // a few enemies that walk at you
  [[-12, -18], [12, -18], [0, -26]].forEach(([x, z], i) =>
    o.push(obj(`o_enemy${i}`, `Enemy ${i + 1}`, 'capsule', [[x, 1.1, z]], flat('#d64545', { toon: false }), { ...dyn({ lockRotation: true, friction: 0.1 }), scripts: [sc('scripts/enemy.js', { speed: 2.4, damage: 10, sight: 30, health: 70 })] })));
  return scene(o, { graphics: { style: 'realistic' }, fog: true, fogNear: 40, fogFar: 160, cameraShake: { enabled: true, strength: 1 } });
}

// ---------- 3D: third-person shooter ----------
const TPS_PLAYER = `// Third-person shooter: over-the-shoulder camera. Click to play (captures the mouse).
// WASD move, SHIFT sprint, SPACE jump, hold RIGHT click to aim, LEFT click shoot (hold for auto), R reload, Q swap shoulder.
// The rifle is a child of the Player with props.hold = 'right', so it sits in the mannequin's hand.
${LIB_MATH}
${HEALTH_HUD}
export default {
  params: { speed: 4.5, sprint: 1.6, jump: 6, sensitivity: 0.16, distance: 3.6, aimDistance: 1.7, shoulder: 0.65, height: 1.55,
    fireRate: 8, damage: 20, magazine: 30, reloadTime: 1.4, health: 100, fov: 60, aimFov: 42 },
  start() {
    const g = this.game;
    this.cam = g.camera; this.cam.rotation.order = 'YXZ';
    this.yaw = this.object.rotation.y * 180 / Math.PI; this.pitch = 5; this.side = 1; this.camDist = this.distance;
    this.facing = this.yaw; this.cool = 0; this.ammo = this.magazine; this.reloading = 0; this.recoil = 0;
    this.hp = this.maxHp = this.health; this.invulnerable = 0;
    this.rig = this.object.userData.rig;
    g.vars.score = 0;
    g.ui.text('cross', '+', { x: '50%', y: '50%', size: 30, center: true });
    g.ui.text('help', 'CLICK to play · WASD · SHIFT sprint · RIGHT CLICK aim · LEFT CLICK shoot · R reload · Q shoulder', { x: 20, bottom: 16, size: 15 });
    this.ammoHud(); hud(this);
  },
  ammoHud() { this.game.ui.text('ammo', this.reloading > 0 ? 'RELOADING…' : this.ammo + ' / ' + this.magazine, { right: 24, bottom: 20, size: 34 }); },
  update(dt) {
    const g = this.game, input = g.input;
    if (this.dead) { if (input.pressed('R')) g.loadScene('scenes/main.scene.json'); return; }
    if (!this.rb) return;
    if (input.pointerLocked) {
      const k = this.aiming ? 0.6 : 1;
      this.yaw -= input.mouse.dx * this.sensitivity * k;
      this.pitch = clamp(this.pitch + input.mouse.dy * this.sensitivity * k, -60, 70);
    } else if (input.clicked(0)) { input.lockPointer(); return; }
    if (input.pressed('Q')) this.side = -this.side;
    this.aiming = input.mouseHeld(2) || input.action('Aim');
    if (this.rig) this.rig.aiming = this.aiming || this.cool > -0.4;
    const y = this.yaw * Math.PI / 180;
    const x = input.axis('A', 'D'), z = input.axis('S', 'W');
    let mx = Math.sin(y) * z - Math.cos(y) * x, mz = Math.cos(y) * z + Math.sin(y) * x;
    const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
    const sprint = input.held('shift') && z > 0 && !this.aiming;
    const speed = this.speed * (sprint ? this.sprint : this.aiming ? 0.6 : 1);
    const v = this.rb.velocity;
    this.rb.setVelocity(mx * speed, v.y, mz * speed);
    if (input.pressed('Space') && v.y < 0.5 && this.rb.grounded) this.rb.setVelocity(mx * speed, this.jump, mz * speed);
    // face the camera direction while aiming or shooting, otherwise the way you walk
    const want = this.aiming || this.cool > -0.4 ? this.yaw : (len > 0.1 ? Math.atan2(mx, mz) * 180 / Math.PI : this.facing);
    this.facing = lerpAngle(this.facing, want, 1 - Math.exp(-14 * dt));
    this.rb.setYaw(this.facing);
    this.cool -= dt; this.invulnerable -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 10);
    if (this.reloading > 0 && (this.reloading -= dt) <= 0) { this.ammo = this.magazine; this.ammoHud(); }
    if (input.pressed('R') && this.reloading <= 0 && this.ammo < this.magazine) { this.reloading = this.reloadTime; this.ammoHud(); }
    if (input.pointerLocked && input.mouseHeld(0) && this.cool <= 0 && this.reloading <= 0) {
      if (this.ammo > 0) this.fire(); else { this.reloading = this.reloadTime; this.ammoHud(); }
    }
    if (this.object.position.y < -20) this.rb.teleport(0, 2, 10);
  },
  lateUpdate(dt) {
    const THREE = this.game.THREE;
    this.camDist += ((this.aiming ? this.aimDistance : this.distance) - this.camDist) * Math.min(1, dt * 10);
    const y = this.yaw * Math.PI / 180, p = (this.pitch - this.recoil) * Math.PI / 180;
    const back = new THREE.Vector3(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
    const right = new THREE.Vector3(-Math.cos(y), 0, Math.sin(y));
    const pivot = this.object.position.clone().add(new THREE.Vector3(0, this.height - 1, 0)).addScaledVector(right, this.shoulder * this.side);
    // pull the camera in front of walls
    let dist = this.camDist;
    const hit = this.game.raycast(pivot, back, dist + 0.3, { exclude: this.object });
    if (hit) dist = Math.max(0.4, hit.distance - 0.3);
    this.cam.position.copy(pivot).addScaledVector(back, dist);
    this.cam.rotation.set(-p, y + Math.PI, 0);
    this.cam.fov += ((this.aiming ? this.aimFov : this.fov) - this.cam.fov) * Math.min(1, dt * 10);
    this.cam.updateProjectionMatrix();
  },
  fire() {
    const g = this.game, THREE = g.THREE;
    this.cool = 1 / this.fireRate; this.ammo--; this.ammoHud();
    this.recoil = Math.min(this.recoil + (this.aiming ? 0.7 : 1.3), 6);
    g.shake(0.03, 0.07, 30);
    // aim at what is under the crosshair, then shoot from the muzzle toward it
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion);
    const spread = this.aiming ? 0.004 : 0.02;
    camDir.x += (Math.random() - 0.5) * spread; camDir.y += (Math.random() - 0.5) * spread; camDir.normalize();
    const aimHit = g.raycast(this.cam.position, camDir, 200, { exclude: this.object });
    const target = aimHit ? aimHit.point : this.cam.position.clone().addScaledVector(camDir, 200);
    const mz = this.object.getObjectByName('Muzzle');
    const from = mz ? mz.getWorldPosition(new THREE.Vector3()) : this.object.position.clone().add(new THREE.Vector3(0, 0.4, 0));
    const dir = target.clone().sub(from).normalize();
    const hit = g.raycast(from, dir, 200, { exclude: this.object });
    const end = hit ? hit.point : from.clone().addScaledVector(dir, 200);
    g.vfx('muzzleFlash', { position: from });
    // tracer: a thin beam layer from the muzzle to the hit point
    g.vfx({ duration: 0.1, loop: false, emitters: [], layers: [{ type: 'beam', radius: 0.025, length: from.distanceTo(end), grow: 0.02, life: 0.07, color: '#fff6d0', color2: '#ffb347', intensity: 2, noise: 0, fadeIn: 0, fadeOut: 0.8 }] }, { position: from, lookAt: end });
    if (!hit) return;
    g.vfx('impact', { position: hit.point, scale: 0.35 });
    if (hit.object) {
      g.sendEvent('damage', { amount: this.damage, point: hit.point, dir, knockback: 2 }, hit.object);
      if (hit.object.userData.rb && !hit.object.userData.scripts?.length) hit.object.userData.rb.impulse(dir.x * 2, dir.y * 2, dir.z * 2);
    }
  },
  onEvent(name, d) {
    if (name === 'damage') hurt(this, d, () => { this.game.vars.playerDead = true; this.rig?.trigger('hit', 0.6); gameOver(this); });
  },
};
`;

function tpsScene() {
  const s = fpsScene();
  const p = s.objects.find((o) => o.id === 'o_player');
  p.props = mat('#5aa9e6', { look: 'mannequin' });
  p.transform.position = [0, 1.2, 10];
  p.scripts = [sc('scripts/tps-player.js')];
  s.objects.splice(s.objects.indexOf(p) + 1, 0, { ...obj('o_rifle', 'Rifle', 'empty', [[0, 0, 0]], { look: 'rifle', hold: 'right', color: '#4a5058' }), parent: 'o_player' });
  s.settings.graphics = { style: 'stylized' };
  return s;
}

// ---------- 3D: top-down shooter ----------
const TOPDOWN_PLAYER = `// Top-down twin-stick shooter: WASD move, the mouse aims, hold left click to fire, SPACE dashes.
${HEALTH_HUD}
export default {
  params: { speed: 8, fireRate: 7, bulletSpeed: 26, damage: 20, dash: 18, health: 100 },
  start() {
    const g = this.game;
    this.cool = 0; this.dashCool = 0; this.invulnerable = 0;
    this.hp = this.maxHp = this.health; g.vars.score = 0;
    hud(this);
    g.ui.text('help', 'WASD move · MOUSE aim · HOLD CLICK fire · SPACE dash', { x: 20, bottom: 16, size: 15 });
  },
  update(dt) {
    const g = this.game, input = g.input;
    if (this.dead) { if (input.pressed('R')) g.loadScene('scenes/main.scene.json'); return; }
    if (!this.rb) return;
    const x = input.axis('A', 'D'), z = input.axis('W', 'S');
    const len = Math.hypot(x, z) || 1;
    const v = this.rb.velocity;
    this.cool -= dt; this.dashCool -= dt; this.invulnerable -= dt;
    if (this.dashing > 0) this.dashing -= dt;
    else this.rb.setVelocity(x / len * this.speed, v.y, z / len * this.speed);
    // aim: right stick on a gamepad, nearest enemy on touch, otherwise the mouse
    const stick = input.vector('Aim');
    let aim = null;
    if (input.device === 'gamepad' && Math.hypot(stick.x, stick.y) > 3) aim = new g.THREE.Vector3(stick.x, 0, -stick.y);
    else if (input.device === 'touch') {
      let best = 1e9;
      for (const e of g.vars.enemies || []) { const d = e.position.distanceTo(this.object.position); if (d < best) { best = d; aim = e.position.clone().sub(this.object.position); } }
    } else { const p = g.groundPoint(this.object.position.y); if (p) aim = p.sub(this.object.position); }
    if (aim && aim.setY(0).lengthSq() > 1e-4) {
      this.aim = aim.normalize();
      this.rb.setYaw(Math.atan2(this.aim.x, this.aim.z) * 180 / Math.PI);
    }
    if (input.pressed('Space') && this.dashCool <= 0 && (x || z)) {
      this.rb.setVelocity(x / len * this.dash, 0, z / len * this.dash);
      this.dashing = 0.18; this.dashCool = 0.8; this.invulnerable = 0.25;
      g.vfx('dust', { position: this.object.position.clone() });
    }
    if (input.mouseHeld(0) && this.cool <= 0 && this.aim) this.fire();
  },
  fire() {
    const g = this.game, p = this.object.position, d = this.aim;
    this.cool = 1 / this.fireRate;
    g.shake(0.03, 0.06, 30);
    g.spawn('sphere', {
      name: 'Bullet', transform: { position: [p.x + d.x * 0.9, p.y + 0.2, p.z + d.z * 0.9], scale: [0.22, 0.22, 0.22] },
      props: { color: '#ffe066', toon: false, outline: false, castShadow: false },
      scripts: [{ src: 'scripts/bullet.js', params: { dir: [d.x, 0, d.z], speed: this.bulletSpeed, damage: this.damage, owner: 'Player' } }],
    });
  },
  onEvent(name, d) {
    if (name === 'damage') hurt(this, d, () => { this.game.vars.playerDead = true; gameOver(this); });
    if (name === 'enemyDied') hud(this);
  },
};
`;

const BULLET = `// A projectile with no physics body: each frame it casts a ray along its path, so it never tunnels through things.
export default {
  params: { dir: [0, 0, -1], speed: 26, damage: 20, life: 1.6, owner: 'Player' },
  start() { this.d = new this.game.THREE.Vector3(...this.dir).normalize(); this.object.material?.emissive?.set('#ffcc33'); },
  update(dt) {
    const g = this.game, step = this.speed * dt;
    if ((this.life -= dt) <= 0) return g.destroy(this.object);
    const hit = g.raycast(this.object.position, this.d, step);
    if (hit && hit.object?.name !== this.owner) {
      g.vfx('sparks', { position: hit.point });
      if (hit.object) g.sendEvent('damage', { amount: this.damage, dir: this.d, point: hit.point }, hit.object);
      return g.destroy(this.object);
    }
    this.object.position.addScaledVector(this.d, step);
  },
};
`;

function topdownScene() {
  const o = [
    sun([6, 20, 8], 2.8),
    camera([0, 18, 11], [-58, 0, 0], [sc('scripts/follow-camera.js', { target: 'Player', offset: [0, 18, 11], smooth: 8 })], 50),
    ground(50, '#3d4a5c'),
    obj('o_player', 'Player', 'capsule', [[0, 1.1, 0]], mat('#5aa9e6'), { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/topdown-player.js')] }),
    obj('o_gun', 'Gun', 'box', [[0, 0.2, 0.55], [0, 0, 0], [0.25, 0.25, 0.7]], flat('#222831')),
    obj('o_spawner', 'Enemy Spawner', 'empty', [[0, 0, 0]], {}, { scripts: [sc('scripts/spawner.js', { radius: 18 })] }),
  ];
  o[4].parent = 'o_player';
  [[0, -25, 50, 1], [0, 25, 50, 1], [-25, 0, 1, 50], [25, 0, 1, 50]].forEach(([x, z, w, d], i) =>
    o.push(obj(`o_wall${i}`, `Wall ${i + 1}`, 'box', [[x, 1, z], [0, 0, 0], [w, 2, d]], mat('#2a3444'), stat())));
  [[-7, -6], [7, 6], [-8, 8], [8, -8], [0, 12], [0, -12]].forEach(([x, z], i) =>
    o.push(obj(`o_block${i}`, `Block ${i + 1}`, 'box', [[x, 1, z], [0, 45 * (i % 2), 0], [2.5, 2, 2.5]], mat('#8b6fd6'), stat())));
  return scene(o, { background: '#10131a', graphics: { style: 'stylized', bloomStrength: 0.6 } });
}

// ---------- 3D: melee / sword combat ----------
const MELEE_PLAYER = `// Melee combat: WASD move (camera relative), click = sword combo (3 hits), right click = spin attack,
// SHIFT = dodge roll (brief invincibility), SPACE jump. Uses the orbit camera.
${LIB_MATH}
${HEALTH_HUD}
const COMBO = [
  { from: -70, to: 80, time: 0.22, damage: 18, reach: 2.4, arc: 110 },
  { from: 80, to: -70, time: 0.22, damage: 18, reach: 2.4, arc: 110 },
  { from: -120, to: 120, time: 0.32, damage: 34, reach: 2.8, arc: 150, lunge: 7 },
];
export default {
  params: { speed: 6, jump: 7, health: 120, dodge: 13 },
  start() {
    const g = this.game;
    this.pivot = g.find('Sword Pivot');
    this.yaw = 0; this.attack = null; this.combo = 0; this.comboTimer = 0; this.invulnerable = 0; this.dodgeCool = 0;
    this.hp = this.maxHp = this.health; g.vars.score = 0;
    hud(this);
    g.ui.text('help', 'CLICK attack (combo) · RIGHT CLICK spin · SHIFT dodge · SPACE jump', { x: 20, bottom: 16, size: 15 });
  },
  update(dt) {
    const g = this.game, input = g.input, THREE = g.THREE;
    if (this.dead) { if (input.pressed('R')) g.loadScene('scenes/main.scene.json'); return; }
    if (!this.rb) return;
    this.invulnerable -= dt; this.dodgeCool -= dt; this.comboTimer -= dt;
    const x = input.axis('A', 'D'), z = input.axis('S', 'W');
    const cy = THREE.MathUtils.degToRad(g.vars.camYaw || 0);
    const move = new THREE.Vector3(-Math.sin(cy) * z + Math.cos(cy) * x, 0, -Math.cos(cy) * z - Math.sin(cy) * x);
    if (move.lengthSq() > 1) move.normalize();
    const v = this.rb.velocity, vy = v.y;
    if (this.rolling > 0) { this.rolling -= dt; this.object.rotation.x = 0; }
    else {
      const slow = this.attack ? 0.25 : 1;
      this.rb.setVelocity(move.x * this.speed * slow, vy, move.z * this.speed * slow);
      if (move.lengthSq() > 0.01 && !this.attack) { this.yaw = lerpAngle(this.yaw, Math.atan2(move.x, move.z) * 180 / Math.PI, 1 - Math.exp(-14 * dt)); this.rb.setYaw(this.yaw); }
    }
    if (input.pressed('Space') && vy < 0.5 && this.rb.grounded) this.rb.setVelocity(v.x, this.jump, v.z);
    if (input.pressed('shift') && this.dodgeCool <= 0) {
      const d = move.lengthSq() > 0.01 ? move : this.forward();
      this.rb.setVelocity(d.x * this.dodge, vy, d.z * this.dodge);
      this.rolling = 0.28; this.invulnerable = 0.35; this.dodgeCool = 0.6; this.attack = null;
      g.vfx('dust', { position: this.object.position.clone() });
    }
    const clicked = input.pointerLocked ? input.clicked(0) : false;
    if (!this.attack && this.rolling <= 0) {
      if (clicked) this.startAttack(this.comboTimer > 0 ? (this.combo + 1) % COMBO.length : 0);
      else if (input.clicked(2)) this.startAttack(-1);
    } else if (clicked && this.attack) this.queued = true;
    this.swing(dt);
  },
  forward() { const y = this.yaw * Math.PI / 180; return new this.game.THREE.Vector3(Math.sin(y), 0, Math.cos(y)); },
  startAttack(i) {
    const spin = i < 0;
    this.combo = spin ? 0 : i;
    this.attack = spin ? { from: 0, to: 360, time: 0.45, damage: 26, reach: 3, arc: 360 } : COMBO[i];
    this.t = 0; this.hitDone = false; this.queued = false;
    if (this.attack.lunge) { const f = this.forward(); this.rb.impulse(f.x * this.attack.lunge, 0, f.z * this.attack.lunge); }
    this.object.userData.rig?.trigger('attack', this.attack.time);
    const p = this.object.position;
    this.game.vfx(spin ? 'shockwave' : 'slash', { position: [p.x, p.y - 1.1, p.z], rotation: [0, this.yaw + (spin ? 0 : (this.combo % 2 ? 25 : -25)), 0], scale: spin ? 0.7 : 1 });
  },
  swing(dt) {
    const a = this.attack;
    if (!a) { if (this.pivot) this.pivot.rotation.y += (0 - this.pivot.rotation.y) * Math.min(1, dt * 10); return; }
    this.t += dt;
    const k = Math.min(this.t / a.time, 1), e = 1 - (1 - k) ** 3;
    if (this.pivot) this.pivot.rotation.y = (a.from + (a.to - a.from) * e) * Math.PI / 180;
    if (!this.hitDone && k > 0.45) { this.hitDone = true; this.hit(a); }
    if (k >= 1) {
      this.attack = null; this.comboTimer = 0.45;
      if (this.queued) { this.queued = false; this.startAttack((this.combo + 1) % COMBO.length); }
    }
  },
  hit(a) {
    const g = this.game, me = this.object.position, f = this.forward();
    let hits = 0;
    for (const e of [...(g.vars.enemies || [])]) {
      const d = e.position.clone().sub(me); d.y = 0;
      const dist = d.length();
      if (dist > a.reach) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, d.normalize().dot(f)))) * 180 / Math.PI;
      if (ang > a.arc / 2) continue;
      hits++;
      g.sendEvent('damage', { amount: a.damage, dir: d, knockback: a === COMBO[2] ? 9 : 5 }, e);
      g.vfx('impact', { position: e.position.clone().add(new g.THREE.Vector3(0, 0.4, 0)) });
    }
    if (hits) g.shake(0.12 + hits * 0.05, 0.18);
  },
  onEvent(name, d) {
    if (name === 'damage' && this.rolling <= 0) hurt(this, d, () => { this.game.vars.playerDead = true; gameOver(this); });
    if (name === 'enemyDied') {
      hud(this);
      if (!this.game.vars.enemies?.size) this.game.ui.text('win', 'ARENA CLEARED!', { x: '50%', y: '38%', size: 60, center: true, color: '#ffd23f' });
    }
  },
};
`;

function meleeScene() {
  const o = [
    sun([10, 16, 6], 2.6),
    camera([0, 4, 8], [-15, 0, 0], [sc('scripts/orbit-camera.js', { target: 'Player', distance: 6.5 })]),
    obj('o_ground', 'Arena Floor', 'cylinder', [[0, -0.5, 0], [0, 0, 0], [40, 1, 40]], flat('#a68a64', { castShadow: false }), stat({ friction: 0.8 })),
    obj('o_player', 'Player', 'capsule', [[0, 1.2, 4]], mat('#5aa9e6'), { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/melee-player.js')] }),
    obj('o_sword', 'Sword', 'empty', [[0, 0, 0]], { look: 'sword', hold: 'right', color: '#7a4a2a' }), // held in the right hand
  ];
  o[4].parent = 'o_player';
  // pillars around the ring
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    o.push(obj(`o_pillar${i}`, `Pillar ${i + 1}`, 'cylinder', [[Math.cos(a) * 19, 3, Math.sin(a) * 19], [0, 0, 0], [1.6, 6, 1.6]], mat('#cfc6b4'), stat()));
  }
  [[-5, -6], [5, -6], [0, -10], [-9, 0], [9, 0]].forEach(([x, z], i) =>
    o.push(obj(`o_enemy${i}`, `Enemy ${i + 1}`, 'capsule', [[x, 1.2, z]], mat(i === 2 ? '#7a2e8f' : '#d64545'),
      { ...dyn({ lockRotation: true, friction: 0.1 }), scripts: [sc('scripts/enemy.js', i === 2 ? { speed: 2.4, health: 160, damage: 22, range: 2, windup: 0.7, points: 50 } : { speed: 3.2, health: 60, damage: 10 })] })));
  return scene(o, { background: '#2a2238', graphics: { style: 'stylized', bloomStrength: 0.45 }, fog: true, fogNear: 25, fogFar: 70, cameraShake: { enabled: true, strength: 1.2 } });
}

// ---------- 3D: racing ----------
const CAR = `// Arcade car: W/↑ throttle, S/↓ brake + reverse, A/D steer, SPACE handbrake (drift).
// Lap timing: drive through "Checkpoint 0", "Checkpoint 1", … in order. Put this on an Empty whose children are the car body.
${LIB_MATH}
export default {
  params: { maxSpeed: 32, accel: 18, brake: 30, reverse: 10, steer: 95, grip: 7, driftGrip: 1.6, laps: 3, checkpoints: 4 },
  start() {
    const g = this.game;
    this.yaw = this.object.rotation.y * 180 / Math.PI; this.speed = 0;
    this.lap = 1; this.next = 1; this.lapTime = 0; this.best = null; this.total = 0;
    this.countdown = 3.5; this.finished = false;
    this.wheels = []; this.object.traverse((c) => { if (c.name.startsWith('Wheel')) this.wheels.push(c); });
    g.ui.text('help', 'W/S throttle & brake · A/D steer · SPACE drift', { x: 20, bottom: 16, size: 15 });
  },
  forward() { const y = this.yaw * Math.PI / 180; return new this.game.THREE.Vector3(Math.sin(y), 0, Math.cos(y)); },
  update(dt) {
    const g = this.game, input = g.input;
    if (!this.rb) return;
    if (this.countdown > 0) {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown - 0.5);
      g.ui.text('count', n > 0 ? String(n) : 'GO!', { x: '50%', y: '30%', size: 90, center: true, color: n > 0 ? '#ffd23f' : '#46c37b' });
      if (this.countdown <= 0) g.ui.remove('count');
      if (this.countdown > 0.5) return;
    }
    const throttle = this.finished ? 0 : (input.axis('S', 'W') || input.axis('down', 'up'));
    const steer = -(input.axis('A', 'D') || input.axis('left', 'right'));
    const drift = input.held('Space');
    if (throttle > 0) this.speed += this.accel * dt;
    else if (throttle < 0) this.speed -= (this.speed > 0 ? this.brake : this.accel * 0.6) * dt;
    else this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 6 * dt);
    this.speed = clamp(this.speed, -this.reverse, this.maxSpeed);
    const steerAmt = this.steer * clamp(Math.abs(this.speed) / 10, 0, 1) * (drift ? 1.35 : 1) * Math.sign(this.speed || 1);
    this.yaw += steer * steerAmt * dt;
    this.rb.setYaw(this.yaw);
    // velocity slides towards the heading: low grip = drift
    const v = this.rb.velocity, want = this.forward().multiplyScalar(this.speed);
    const k = 1 - Math.exp(-(drift ? this.driftGrip : this.grip) * dt);
    this.rb.setVelocity(v.x + (want.x - v.x) * k, v.y, v.z + (want.z - v.z) * k);
    for (const w of this.wheels) { w.rotation.x += this.speed * dt * 2; }
    if (drift && Math.abs(this.speed) > 12 && Math.random() < 0.3) g.vfx('dust', { position: this.object.position.clone() });
    if (!this.finished) { this.lapTime += dt; this.total += dt; }
    g.ui.text('speed', Math.round(Math.abs(this.speed) * 3.6) + ' KM/H', { right: 24, bottom: 20, size: 40 });
    g.ui.text('lap', 'LAP ' + Math.min(this.lap, this.laps) + '/' + this.laps + '   ' + this.lapTime.toFixed(2) + 's' + (this.best ? '   BEST ' + this.best.toFixed(2) + 's' : ''), { x: 20, y: 16, size: 26 });
    if (this.object.position.y < -10) { this.rb.teleport(0, 1, 0); this.speed = 0; }
  },
  onCollision(other) {
    if (Math.abs(this.speed) > 12) { this.game.shake(Math.min(Math.abs(this.speed) / 60, 0.5), 0.3); this.speed *= 0.5; }
  },
  onTriggerEnter(other) {
    const m = /^Checkpoint (\\d+)/.exec(other.name);
    if (!m || this.finished) return;
    const i = +m[1], g = this.game;
    if (i !== this.next % this.checkpoints) return;
    if (i === 0) {
      this.best = this.best == null ? this.lapTime : Math.min(this.best, this.lapTime);
      this.lap++; this.lapTime = 0;
      if (this.lap > this.laps) {
        this.finished = true;
        g.vfx('confetti', { position: this.object.position.clone() });
        g.ui.text('done', 'FINISH!  ' + this.total.toFixed(2) + 's', { x: '50%', y: '35%', size: 64, center: true, color: '#ffd23f' });
      } else g.ui.text('done', this.lap === this.laps ? 'FINAL LAP' : 'LAP ' + this.lap, { x: '50%', y: '30%', size: 50, center: true });
      setTimeout(() => !this.finished && g.ui.remove('done'), 1500);
    }
    this.next = i + 1;
  },
};
`;

const CHASE_CAMERA = `// Chase camera for vehicles: sits behind and above the target's heading, with lag.
export default {
  params: { target: 'Car', distance: 8, height: 3, look: 1.5, smooth: 5, fovBoost: 12 },
  start() { this.t = this.game.find(this.target); this.baseFov = this.object.fov; },
  lateUpdate(dt) {
    if (!this.t) return;
    const THREE = this.game.THREE;
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.t.quaternion); fwd.y = 0; fwd.normalize();
    const want = this.t.position.clone().addScaledVector(fwd, -this.distance); want.y += this.height;
    this.object.position.lerp(want, 1 - Math.exp(-this.smooth * dt));
    this.object.lookAt(this.t.position.x + fwd.x * 4, this.t.position.y + this.look, this.t.position.z + fwd.z * 4);
    const v = this.t.userData.rb?.velocity;
    if (v && this.object.isPerspectiveCamera) {
      this.object.fov += ((this.baseFov + Math.min(v.length() / 30, 1) * this.fovBoost) - this.object.fov) * Math.min(1, dt * 3);
      this.object.updateProjectionMatrix();
    }
  },
};
`;

function racingScene() {
  const o = [
    sun([30, 40, 10], 3),
    camera([0, 4, -10], [0, 180, 0], [sc('scripts/chase-camera.js', { target: 'Car' })], 65),
    ground(200, '#4f7a3a'),
    obj('o_track', 'Track', 'box', [[0, 0.01, 0], [0, 0, 0], [92, 0.02, 62]], flat('#3b3d42', { castShadow: false }), {}),
    obj('o_island', 'Infield', 'box', [[0, 0.6, 0], [0, 0, 0], [64, 1.2, 34]], mat('#5e9447', { outline: false }), stat()),
    obj('o_car', 'Car', 'empty', [[0, 0.8, -24], [0, 90, 0]], { look: 'car', color: '#e5534b' }, { ...dyn({ lockRotation: true, friction: 0.2, mass: 8, ccd: true }), scripts: [sc('scripts/car.js')] }),
  ];
  // outer walls + tyre barriers
  [[0, -31.5, 94, 1], [0, 31.5, 94, 1], [-46.5, 0, 1, 64], [46.5, 0, 1, 64]].forEach(([x, z, w, d], i) =>
    o.push(obj(`o_barrier${i}`, `Barrier ${i + 1}`, 'box', [[x, 0.75, z], [0, 0, 0], [w, 1.5, d]], mat(i % 2 ? '#f2f2f2' : '#e5534b', { outline: false }), stat({ restitution: 0.3 }))));
  // checkpoints in driving order (counter-clockwise from the start line)
  [[0, -24, 1, 14], [39, 0, 14, 1], [0, 24, 1, 14], [-39, 0, 14, 1]].forEach(([x, z, w, d], i) =>
    o.push(obj(`o_cp${i}`, `Checkpoint ${i}`, 'box', [[x, 1.5, z], [0, 0, 0], [w, 3, d]], flat('#ffffff', { opacity: 0 }), { visible: false, physics: { body: 'static', sensor: true } })));
  o.push(obj('o_startline', 'Start Line', 'box', [[2, 0.03, -24], [0, 0, 0], [0.8, 0.02, 14]], flat('#ffffff', { castShadow: false })));
  // cones to knock over and a jump
  [[16, -22], [17, -26], [18, -22], [-16, 22], [-17, 26]].forEach(([x, z], i) =>
    o.push(obj(`o_cone${i}`, `Cone ${i + 1}`, 'cone', [[x, 0.4, z], [0, 0, 0], [0.5, 0.8, 0.5]], mat('#f28c38', { outline: false }), dyn({ mass: 0.3 }))));
  o.push(obj('o_ramp', 'Jump Ramp', 'box', [[-20, 0.35, -24], [0, 0, 8], [6, 0.3, 8]], mat('#c9a227', { outline: false }), stat()));
  return scene(o, { graphics: { style: 'realistic', sunElevation: 40 }, fog: true, fogNear: 80, fogFar: 260, cameraShake: { enabled: true, onImpact: false } });
}

// ---------- 3D: flight ----------
const PLANE = `// Arcade flight: W/S throttle, mouse or ↑/↓ pitch, A/D roll (the plane turns where it banks), Q/E rudder.
// Fly through "Ring…" objects. Hitting the ground or a solid object fast is a crash. Put this on an Empty with the plane parts as children.
${LIB_MATH}
export default {
  params: { minSpeed: 14, maxSpeed: 60, accel: 12, pitchRate: 70, rollRate: 140, yawRate: 25, bankTurn: 55, sensitivity: 0.08 },
  start() {
    const g = this.game;
    this.speed = 30; this.start = { p: this.object.position.clone(), q: this.object.quaternion.clone() };
    this.rings = []; g.scene.traverse((o) => { if (o.name.startsWith('Ring') && o.userData.blacksharkId) this.rings.push(o); });
    this.score = 0; this.prop = g.find('Propeller') || this.object.getObjectByName('Propeller');
    g.ui.text('help', 'W/S throttle · MOUSE or ↑/↓ pitch · A/D roll · Q/E rudder · CLICK to use the mouse', { x: 20, bottom: 16, size: 15 });
  },
  update(dt) {
    const g = this.game, input = g.input, THREE = g.THREE, o = this.object;
    if (this.crashed > 0) { if ((this.crashed -= dt) <= 0) this.reset(); return; }
    if (input.clicked(0) && !input.pointerLocked) input.lockPointer();
    this.speed = clamp(this.speed + input.axis('S', 'W') * this.accel * dt, this.minSpeed, this.maxSpeed);
    let pitch = input.axis('up', 'down');
    if (input.pointerLocked) pitch += clamp(input.mouse.dy * this.sensitivity, -1.5, 1.5);
    const roll = input.axis('A', 'D') + (input.pointerLocked ? clamp(input.mouse.dx * this.sensitivity * 0.5, -1.5, 1.5) : 0);
    const yaw = input.axis('E', 'Q');
    o.rotateX(-pitch * this.pitchRate * Math.PI / 180 * dt);
    o.rotateZ(roll * this.rollRate * Math.PI / 180 * dt);
    o.rotateY(yaw * this.yawRate * Math.PI / 180 * dt);
    // bank-to-turn: the more the wings tilt, the faster it turns
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion);
    o.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), right.y * this.bankTurn * Math.PI / 180 * dt);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion);
    // slow planes sink, climbing costs speed
    this.speed -= fwd.y * 9 * dt;
    const sink = Math.max(0, (24 - this.speed) / 24) * 6;
    o.position.addScaledVector(fwd, this.speed * dt);
    o.position.y -= sink * dt;
    if (this.prop) this.prop.rotation.z += this.speed * dt;
    const ahead = g.raycast(o.position, fwd, this.speed * dt + 1.5);
    if (o.position.y < 0.6 || ahead) return this.crash();
    for (const r of this.rings) {
      if (!r.visible || r.position.distanceTo(o.position) > 3.2) continue;
      r.visible = false; this.score++;
      g.vfx('magic', { position: r.position.clone() });
      this.speed = Math.min(this.maxSpeed, this.speed + 8);
    }
    g.ui.text('hud', 'SPEED ' + Math.round(this.speed * 3.6) + '   ALT ' + Math.round(o.position.y) + 'm   RINGS ' + this.score + '/' + this.rings.length, { x: 20, y: 16, size: 24 });
    if (this.score === this.rings.length && !this.won) { this.won = true; g.ui.text('win', 'ALL RINGS!', { x: '50%', y: '30%', size: 60, center: true, color: '#ffd23f' }); }
  },
  crash() {
    const g = this.game;
    g.vfx('explosion', { position: this.object.position.clone() });
    g.shake(0.8, 0.6);
    this.crashed = 1.6; this.object.visible = false;
  },
  reset() {
    this.object.position.copy(this.start.p); this.object.quaternion.copy(this.start.q);
    this.object.visible = true; this.speed = 30;
  },
};
`;

function flightScene() {
  const o = [
    sun([40, 60, 20], 3),
    camera([0, 34, -12], [0, 180, 0], [sc('scripts/chase-camera.js', { target: 'Plane', distance: 11, height: 3.5, look: 0.5, smooth: 6, fovBoost: 15 })], 65),
    ground(800, '#5b8c4a'),
    obj('o_plane', 'Plane', 'empty', [[0, 30, 0]], { look: 'plane', color: '#e5534b' }, { scripts: [sc('scripts/plane.js')] }),
  ];
  // mountains and rings
  [[60, 120, 40], [-80, 150, 55], [120, 260, 70], [-40, 300, 45], [10, 420, 80], [-150, 60, 60], [170, 30, 50]].forEach(([x, z, h], i) =>
    o.push(obj(`o_mtn${i}`, `Mountain ${i + 1}`, 'cone', [[x, h / 2, z], [0, i * 30, 0], [h * 1.3, h, h * 1.3]], mat(i % 2 ? '#7d8a70' : '#8f8676', { outline: false }), stat())));
  [[0, 32, 60], [10, 36, 110], [25, 42, 160], [30, 38, 210], [15, 30, 255], [-10, 34, 300], [-30, 46, 350]].forEach(([x, y, z], i) =>
    o.push(obj(`o_ring${i}`, `Ring ${i + 1}`, 'torus', [[x, y, z], [0, 0, 0], [7, 7, 7]], mat('#ffd23f', { toon: false, castShadow: false, emissive: '#ffb000' }))));
  return scene(o, { graphics: { style: 'realistic', sunElevation: 28, sunAzimuth: 200 }, fog: true, fogNear: 150, fogFar: 700 });
}

// ---------- 2.5D side-scroller ----------
const SIDE_PLAYER = `// 2.5D platformer: 3D world, side view, movement on X/Y only (scene setting lockZ).
// A/D run, SPACE jump (hold for higher), stomp enemies from above. Needs a dynamic body with lockRotation.
${LIB_MATH}
export default {
  params: { speed: 7, jump: 9.5, coyote: 0.12, buffer: 0.12 },
  start() {
    const g = this.game;
    this.spawn = this.object.position.clone(); this.face = 90; this.sinceGround = 0; this.sinceJump = 9;
    g.vars.coins = 0; g.vars.lives = 3; this.hud();
    g.ui.text('help', 'A/D run · SPACE jump · land on enemies to stomp them', { x: 20, bottom: 16, size: 15 });
  },
  hud() { this.game.ui.text('coins', 'COINS ' + this.game.vars.coins + '   LIVES ' + this.game.vars.lives, { x: 20, y: 16, size: 28 }); },
  update(dt) {
    if (!this.rb || this.won) return;
    const g = this.game, input = g.input;
    const x = input.axis('A', 'D') || input.axis('left', 'right');
    const v = this.rb.velocity, vx = v.x, vy = v.y;
    this.rb.setVelocity(vx + (x * this.speed - vx) * Math.min(1, dt * 14), vy, 0);
    if (x) { this.face = x > 0 ? 90 : -90; }
    this.rb.setYaw(this.face);
    const grounded = vy < 0.5 && this.rb.grounded;
    this.sinceGround = grounded ? 0 : this.sinceGround + dt;
    this.sinceJump = input.pressed('Space') || input.pressed('W') ? 0 : this.sinceJump + dt;
    if (this.sinceJump < this.buffer && this.sinceGround < this.coyote) {
      this.rb.setVelocity(x * this.speed, this.jump, 0); this.sinceGround = 9; this.sinceJump = 9;
    }
    if (!input.held('Space') && !input.held('W') && vy > 2) this.rb.setVelocity(this.rb.velocity.x, vy * 0.85, 0); // short hop
    if (this.object.position.y < -12) this.die();
  },
  die() {
    const g = this.game;
    g.shake(0.4, 0.3);
    g.vars.lives--; this.hud();
    if (g.vars.lives <= 0) { g.ui.text('over', 'GAME OVER', { x: '50%', y: '38%', size: 64, center: true, color: '#e5534b' }); setTimeout(() => g.loadScene('scenes/main.scene.json'), 2000); this.won = true; return; }
    const p = g.vars.checkpoint || this.spawn;
    this.rb.teleport(p.x, p.y + 1, 0);
  },
  onCollision(other) {
    if (!other.name.startsWith('Enemy')) return;
    const g = this.game;
    if (this.object.position.y > other.position.y + 0.6) {
      g.vfx('sparks', { position: other.position.clone() });
      g.shake(0.15, 0.15);
      g.destroy(other);
      this.rb.setVelocity(this.rb.velocity.x, this.jump * 0.8, 0);
    } else this.die();
  },
  onTriggerEnter(other) {
    const g = this.game, n = other.name;
    if (n.startsWith('Coin')) { g.vfx('coinSparkle', { position: other.position.clone() }); g.destroy(other); g.vars.coins++; this.hud(); }
    else if (n.startsWith('Checkpoint')) g.vars.checkpoint = other.position.clone();
    else if (n.startsWith('Spikes')) this.die();
    else if (n === 'Goal' && !this.won) { this.won = true; g.vfx('confetti', { position: other.position.clone() }); g.ui.text('win', 'LEVEL CLEAR!', { x: '50%', y: '38%', size: 64, center: true, color: '#ffd23f' }); }
  },
};
`;

const PATROL = `// Walks back and forth between two points on X. Turns at walls and ledges. Works in 2.5D and 2D.
export default {
  params: { distance: 4, speed: 2 },
  start() { this.x0 = this.object.position.x; this.dir = 1; },
  update() {
    if (!this.rb) return;
    const x = this.object.position.x;
    if (x > this.x0 + this.distance) this.dir = -1;
    if (x < this.x0 - this.distance) this.dir = 1;
    const v = this.rb.velocity;
    this.rb.setVelocity(this.dir * this.speed, v.y, 0);
    if (this.sprite) this.sprite.flipX = this.dir < 0;
    else if (this.rb.setYaw) this.rb.setYaw(this.dir > 0 ? 90 : -90);
  },
};
`;

function sideScrollerScene() {
  const o = [
    sun([-6, 14, 10], 2.6),
    camera([0, 3, 14], [-6, 0, 0], [sc('scripts/follow-camera.js', { target: 'Player', offset: [3, 2.5, 14], lookOffset: [3, 1, 0], smooth: 5 })], 50),
    obj('o_player', 'Player', 'capsule', [[0, 1.2, 0], [0, 90, 0]], mat('#f2c14e'), { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/side-player.js')] }),
    obj('o_back', 'Backdrop', 'plane', [[30, 8, -12], [90, 0, 0], [120, 1, 30]], flat('#7ec8e3', { castShadow: false })),
  ];
  // ground segments with gaps, steps and floating blocks (all on z = 0, 4 deep so they read as 3D)
  const solid = (id, name, x, y, w, h, color) => o.push(obj(id, name, 'box', [[x, y, 0], [0, 0, 0], [w, h, 4]], mat(color), stat({ friction: 0.4 })));
  [[-4, 14], [14, 8], [26, 10], [40, 18], [58, 12]].forEach(([x, w], i) => solid(`o_gnd${i}`, `Ground ${i + 1}`, x + w / 2, -0.5, w, 1, '#6b8f4e'));
  [[20, 1.5, 3], [33, 2.5, 3], [37, 4.5, 3], [50, 2, 4]].forEach(([x, y, w], i) => solid(`o_blk${i}`, `Block ${i + 1}`, x, y, w, 0.8, '#c0a070'));
  o.push(obj('o_mover', 'Moving Platform', 'box', [[23, 1, 0], [0, 0, 0], [3, 0.5, 3]], mat('#f28c38'), { physics: { body: 'kinematic', friction: 1 }, scripts: [sc('scripts/mover.js', { offset: [0, 3, 0], period: 3 })] }));
  o.push(obj('o_spikes', 'Spikes', 'cone', [[30, 0.4, 0], [0, 0, 0], [1, 0.8, 1]], mat('#d64545'), { physics: { body: 'static', sensor: true } }));
  [[8, 1.1], [46, 1.1], [52, 1.1]].forEach(([x, y], i) => o.push(obj(`o_enemy${i}`, `Enemy ${i + 1}`, 'box', [[x, y, 0]], mat('#8b6fd6'), { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/patrol.js', { distance: 3 })] })));
  [[3, 1], [6, 1], [20, 3], [33, 4], [37, 6], [50, 3.5], [56, 1]].forEach(([x, y], i) => o.push(obj(`o_coin${i}`, `Coin ${i + 1}`, 'cylinder', [[x, y, 0], [90, 0, 0], [0.6, 0.12, 0.6]], mat('#ffd23f', { castShadow: false }), { physics: { body: 'kinematic', sensor: true }, scripts: [sc('scripts/spin.js')] })));
  o.push(obj('o_cp', 'Checkpoint 1', 'cylinder', [[42, 1, 0], [0, 0, 0], [0.4, 2, 0.4]], mat('#46c37b'), { physics: { body: 'static', sensor: true } }));
  o.push(obj('o_goal', 'Goal', 'cylinder', [[62, 2, 0], [0, 0, 0], [0.6, 4, 0.6]], mat('#ffd23f'), { physics: { body: 'static', sensor: true } }));
  return scene(o, { lockZ: true, gravity: -22, graphics: { style: 'stylized' }, background: '#9fdcf5' });
}

// ---------- 3D: farm / life sim ----------
const FARMER = `// Farm sim: WASD walk, click a soil plot nearby to plant / harvest. B buys 5 seeds for 10 coins.
export default {
  params: { speed: 5, reach: 4.5 },
  start() {
    const g = this.game;
    g.vars.money = 20; g.vars.seeds = 6; g.vars.harvested = 0;
    this.hud();
    g.ui.text('help', 'WASD walk · CLICK a plot to plant / harvest · B buy seeds (10)', { x: 20, bottom: 16, size: 15 });
  },
  hud() { const v = this.game.vars; this.game.ui.text('farm', 'COINS ' + v.money + '   SEEDS ' + v.seeds + '   HARVESTED ' + v.harvested, { x: 20, y: 16, size: 26 }); },
  update() {
    const g = this.game, input = g.input;
    if (!this.rb) return;
    const x = input.axis('A', 'D'), z = input.axis('W', 'S'), len = Math.hypot(x, z) || 1;
    const v = this.rb.velocity;
    this.rb.setVelocity(x / len * this.speed, v.y, z / len * this.speed);
    if (x || z) this.rb.setYaw(Math.atan2(x, z) * 180 / Math.PI);
    if (input.pressed('B')) {
      if (g.vars.money >= 10) { g.vars.money -= 10; g.vars.seeds += 5; g.vfx('coinSparkle', { position: this.object.position.clone() }); }
      else this.toast('Not enough coins');
      this.hud();
    }
    if (input.clicked(0)) {
      const hit = g.pick(200);
      if (!hit?.object?.name.startsWith('Plot')) return;
      if (hit.object.position.distanceTo(this.object.position) > this.reach) return this.toast('Walk closer');
      g.sendEvent('use', { farmer: this }, hit.object);
      this.hud();
    }
  },
  toast(t) { this.game.ui.text('toast', t, { x: '50%', y: 70, size: 26, center: true }); clearTimeout(this._tt); this._tt = setTimeout(() => this.game.ui.remove('toast'), 1200); },
};
`;

const PLOT = `// A soil plot: empty → planted (grows through 3 stages) → ripe → harvest. Crops grow faster in daylight.
export default {
  params: { growTime: 18, price: 6 },
  start() { this.state = 'empty'; this.growth = 0; this.crop = null; },
  async onEvent(name, d) {
    if (name !== 'use') return;
    const g = this.game, v = g.vars, p = this.object.position;
    if (this.state === 'empty') {
      if (v.seeds <= 0) return d.farmer.toast('No seeds: press B');
      v.seeds--; this.state = 'growing'; this.growth = 0;
      g.vfx('dust', { position: p.clone() });
      this.crop = await g.spawn('cone', { name: 'Crop', transform: { position: [p.x, p.y + 0.3, p.z], scale: [0.3, 0.4, 0.3] }, props: { color: '#5fbf4a', toon: true, outline: true, castShadow: true } });
    } else if (this.state === 'ripe') {
      v.money += this.price; v.harvested++;
      g.vfx('coinSparkle', { position: p.clone().setY(1) });
      g.destroy(this.crop); this.crop = null; this.state = 'empty';
    } else d.farmer.toast(Math.round(this.growth * 100) + '% grown');
    d.farmer.hud();
  },
  update(dt) {
    if (this.state !== 'growing' || !this.crop) return;
    const day = this.game.vars.daylight ?? 1;
    this.growth = Math.min(1, this.growth + dt / this.growTime * (0.4 + day));
    const s = 0.3 + this.growth * 0.7;
    this.crop.scale.set(s, 0.4 + this.growth * 1.2, s);
    this.crop.position.y = this.object.position.y + 0.2 + this.growth * 0.6;
    if (this.growth >= 1) { this.state = 'ripe'; this.crop.material.color.set('#f2c14e'); this.game.vfx('magic', { position: this.crop.position.clone() }); }
  },
};
`;

const DAY_NIGHT = `// Day / night cycle. Attach to the Sun (a directional light). Sets game.vars.daylight (0 night … 1 noon) and the clock.
export default {
  params: { dayLength: 120, startHour: 7 },
  start() {
    this.t = this.startHour / 24; this.day = 1;
    this.amb = this.game.scene.getObjectByName('__ambient');
    this.baseAmb = this.amb?.intensity ?? 1; this.baseSun = this.object.intensity;
  },
  update(dt) {
    const g = this.game, THREE = g.THREE;
    this.t += dt / this.dayLength;
    if (this.t >= 1) { this.t -= 1; this.day++; }
    const a = (this.t - 0.25) * Math.PI * 2; // sunrise at 6:00
    const h = Math.sin(a);
    this.object.position.set(Math.cos(a) * 30, Math.max(h, -0.2) * 30 + 2, 10);
    const day = THREE.MathUtils.clamp(h * 1.6 + 0.2, 0, 1);
    g.vars.daylight = day;
    this.object.intensity = this.baseSun * day;
    this.object.color.setHSL(0.09, 0.6, 0.55 + day * 0.4);
    if (this.amb) this.amb.intensity = this.baseAmb * (0.25 + day * 0.75);
    if (g.scene.background?.isColor) g.scene.background.setHSL(0.57, 0.55, 0.12 + day * 0.6);
    const hour = Math.floor(this.t * 24), min = Math.floor((this.t * 24 % 1) * 60);
    g.ui.text('clock', 'DAY ' + this.day + '  ' + String(hour).padStart(2, '0') + ':' + String(min).padStart(2, '0'), { right: 20, y: 16, size: 26 });
  },
};
`;

function farmScene() {
  const o = [
    obj('o_sun', 'Sun', 'light', [[10, 20, 10]], { kind: 'directional', color: '#fff2dd', intensity: 2.8, castShadow: true }, { scripts: [sc('scripts/day-night.js')] }),
    camera([0, 14, 12], [-50, 0, 0], [sc('scripts/follow-camera.js', { target: 'Player', offset: [0, 13, 11], smooth: 5 })], 50),
    ground(60, '#7fae55'),
    obj('o_player', 'Player', 'capsule', [[0, 1.1, 6]], mat('#e5534b'), { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/farmer.js')] }),
    obj('o_hat', 'Hat', 'cylinder', [[0, 1.05, 0], [0, 0, 0], [1.1, 0.12, 1.1]], mat('#d9b64a')),
    obj('o_barn', 'Barn', 'box', [[-12, 2.5, -8], [0, 20, 0], [7, 5, 6]], mat('#a63d32'), stat()),
    obj('o_roof', 'Barn Roof', 'cone', [[-12, 6.2, -8], [0, 65, 0], [7, 2.4, 7]], mat('#6b3a2a'), stat()),
    obj('o_pond', 'Pond', 'cylinder', [[12, 0.02, -6], [0, 0, 0], [8, 0.04, 6]], flat('#4fa3d9', { toon: false, roughness: 0.05, metalness: 0.1 })),
  ];
  o[4].parent = 'o_player';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    o.push(obj(`o_plot${r}${c}`, `Plot ${r * 4 + c + 1}`, 'box', [[-4.5 + c * 3, -0.03, -2 + r * 3], [0, 0, 0], [2.4, 0.1, 2.4]], flat('#7a5230', { castShadow: false }), { ...stat(), scripts: [sc('scripts/plot.js')] }));
  }
  [[-20, 14], [18, 12], [20, -16], [-22, -18], [6, -20]].forEach(([x, z], i) => {
    o.push(obj(`o_trunk${i}`, `Tree ${i + 1}`, 'cylinder', [[x, 1.2, z], [0, 0, 0], [0.5, 2.4, 0.5]], mat('#7a5230'), stat()));
    o.push(obj(`o_leaves${i}`, `Leaves ${i + 1}`, 'sphere', [[x, 3.4, z], [0, 0, 0], [3, 2.6, 3]], mat('#3f8f4a'), stat()));
  });
  // fence
  for (let i = 0; i < 6; i++) o.push(obj(`o_fence${i}`, `Fence ${i + 1}`, 'box', [[-7.5 + i * 3, 0.5, -4.2], [0, 0, 0], [2.8, 0.15, 0.15]], mat('#c9a66b', { outline: false })));
  return scene(o, { graphics: { style: 'stylized' }, background: '#8fd0ff' });
}

// ---------- 2D ----------
const TOPDOWN_2D = `// Top-down 2D adventure: WASD / arrows walk, E talks to people nearby, collect coins.
// Talking starts the dialogue in params.dialogue of the closest "NPC…" (props on the NPC's script).
export default {
  params: { speed: 5, talkRange: 1.8 },
  start() {
    const g = this.game;
    g.vars.coins = g.vars.coins || 0; this.hud();
    g.ui.text('help', 'WASD walk · E talk', { x: 20, bottom: 16, size: 16 });
  },
  hud() { this.game.ui.text('coins', 'COINS: ' + this.game.vars.coins, { x: 20, y: 16, size: 28 }); },
  onEvent(name) { if (name === 'talked') this.hud(); },
  update() {
    const g = this.game, input = g.input;
    if (!this.rb) return;
    const x = input.axis('A', 'D') || input.axis('left', 'right'), y = input.axis('S', 'W') || input.axis('down', 'up');
    const len = Math.hypot(x, y) || 1;
    this.rb.setVelocity(x / len * this.speed, y / len * this.speed, 0);
    if (x && this.sprite) this.sprite.flipX = x < 0;
    // closest NPC in range gets a "E" prompt
    let near = null, best = this.talkRange;
    for (const n of g.vars.npcs || []) { const d = n.object.position.distanceTo(this.object.position); if (d < best) { best = d; near = n; } }
    if (near) g.ui.text('prompt', 'E: talk to ' + near.object.name.replace(/^NPC\\s*/, ''), { x: '50%', bottom: 70, size: 22, center: true, background: 'rgba(0,0,0,.5)' });
    else g.ui.remove('prompt');
    if (near && input.pressed('E')) { g.ui.remove('prompt'); near.talk(); }
  },
  onTriggerEnter(other) {
    if (other.name.startsWith('Coin')) { this.game.vfx('coinSparkle', { position: other.position.clone() }); this.game.destroy(other); this.game.vars.coins++; this.hud(); }
    if (other.name === 'Gate Trigger' && this.game.vars.gateOpen && !this.left) this.left = true, this.game.ui.text('win', 'YOU LEFT THE VILLAGE!', { x: '50%', y: '35%', size: 50, center: true, color: '#ffd23f' });
  },
};
`;

const NPC = `// Someone to talk to. The player script finds NPCs through game.vars.npcs.
export default {
  params: { dialogue: 'assets/dialogue/elder.dialogue.json', node: '' },
  start() { (this.game.vars.npcs = this.game.vars.npcs || []).push(this); },
  async talk() {
    if (this.game.dialogueActive) return;
    const r = await this.game.dialogue(this.dialogue, this.node ? { node: this.node } : {});
    this.game.sendEvent('talked', { npc: this.object.name, end: r.end });
  },
};
`;

const GATE = `// Opens (disappears) when game.vars.gateOpen becomes true, e.g. from a dialogue "set".
export default {
  update() {
    if (!this.game.vars.gateOpen || this.opened) return;
    this.opened = true;
    this.game.vfx('magic', { position: this.object.position.clone() });
    this.game.destroy(this.object);
  },
};
`;

const ELDER_DIALOGUE = {
  format: 'blackshark-dialogue', version: 1,
  characters: {
    elder: { name: 'ELDER', color: '#8bd17c', side: 'right', portrait: '' },
    hero: { name: 'YOU', color: '#f2c14e', side: 'left', portrait: '' },
  },
  start: 'hello',
  nodes: {
    hello: {
      if: '!gateOpen', else: 'after',
      lines: [
        { who: 'elder', text: 'Ah, a traveller. The gate east is sealed.', at: 'NPC Elder' },
        { who: 'elder', text: 'Bring me 3 coins and I will open it.', at: 'NPC Elder' },
        { who: 'hero', thought: 'I have {coins} coins...' },
      ],
      choices: [
        { text: 'Here are 3 coins.', if: 'coins >= 3', set: { coins: '-3', gateOpen: true }, goto: 'paid' },
        { text: 'I will look around.', goto: 'end' },
      ],
    },
    paid: { lines: [{ who: 'elder', shout: 'THE GATE IS OPEN!', at: 'NPC Elder' }, { caption: 'Somewhere, a heavy gate creaks.' }], event: 'gateOpened', next: 'end' },
    after: { lines: [{ who: 'elder', text: 'Safe travels, friend.', at: 'NPC Elder' }], next: 'end' },
  },
};

function topdown2dScene() {
  const o = [
    cam2d(5.5, [sc('scripts/follow-camera-2d.js', { target: 'Player', offset: [0, 0] })], [0, 0]),
    sp('o_grass', 'Grass', [0, 0], [40, 24], { color: '#5d9c4c', layer: -10 }),
    sp('o_path', 'Path', [4, -1], [26, 2], { color: '#c9a66b', layer: -9 }),
    sp('o_player', 'Player', [-3, -1], [0.8, 0.8], { color: '#f2c14e', layer: 5, shape: 'circle' }, { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/topdown-2d.js')] }),
    sp('o_elder', 'NPC Elder', [3, 1.2], [0.8, 1], { color: '#8bd17c', layer: 4 }, { ...stat(), scripts: [sc('scripts/npc.js', { dialogue: 'assets/dialogue/elder.dialogue.json' })] }),
    sp('o_gate', 'Gate', [15, -1], [0.6, 4], { color: '#6b4a2b', layer: 3 }, { ...stat(), scripts: [sc('scripts/gate.js')] }),
    sp('o_exit', 'Gate Trigger', [17, -1], [1, 3], { color: '#ffffff', opacity: 0, layer: 0 }, { physics: { body: 'static', sensor: true } }),
  ];
  // walls around the village and houses
  [[0, 12, 40, 1], [0, -12, 40, 1], [-20, 0, 1, 24], [15, 6.5, 1, 11], [15, -7.5, 1, 9], [20, 0, 1, 24]].forEach(([x, y, w, h], i) =>
    o.push(sp(`o_wall${i}`, `Wall ${i + 1}`, [x, y], [w, h], { color: '#3c4a3a', layer: 2 }, stat())));
  [[-10, 5, 5, 4, '#a63d32'], [-12, -6, 4, 4, '#3d6ea6'], [8, 7, 5, 3, '#8b6fd6']].forEach(([x, y, w, h, c], i) =>
    o.push(sp(`o_house${i}`, `House ${i + 1}`, [x, y], [w, h], { color: c, layer: 2 }, stat())));
  [[-6, -8], [-16, 2], [10, -8], [0, 8], [-8, 0]].forEach(([x, y], i) =>
    o.push(sp(`o_coin${i}`, `Coin ${i + 1}`, [x, y], [0.45, 0.45], { color: '#ffd23f', shape: 'circle', layer: 3 }, { physics: { body: 'kinematic', sensor: true }, scripts: [sc('scripts/bob.js')] })));
  return scene2d(o, { gravity: 0, background: '#2c4a2a' });
}

const SHMUP_SHIP = `// Vertical shooter: WASD / arrows fly, SPACE or click to fire. Enemies come in waves from the top.
export default {
  params: { speed: 9, fireRate: 9, lives: 3 },
  start() {
    const g = this.game;
    this.cool = 0; this.inv = 0; g.vars.score = 0; g.vars.lives = this.lives; this.hud();
    g.ui.text('help', 'WASD fly · SPACE / CLICK fire', { x: 20, bottom: 16, size: 15 });
  },
  hud() { const v = this.game.vars; this.game.ui.text('hud', 'SCORE ' + v.score + '   LIVES ' + '♥'.repeat(Math.max(0, v.lives)), { x: 20, y: 16, size: 26 }); },
  update(dt) {
    const g = this.game, input = g.input, o = this.object;
    if (this.dead) { if (input.pressed('R')) g.loadScene('scenes/main.scene.json'); return; }
    const x = input.axis('A', 'D') || input.axis('left', 'right'), y = input.axis('S', 'W') || input.axis('down', 'up');
    const h = g.cameraSize || 6, w = g.camera.right || h;
    o.position.x = Math.max(-w + 0.6, Math.min(w - 0.6, o.position.x + x * this.speed * dt));
    o.position.y = Math.max(-h + 0.6, Math.min(h - 0.6, o.position.y + y * this.speed * dt));
    o.rotation.z = -x * 0.25;
    this.cool -= dt; this.inv -= dt;
    o.visible = this.inv > 0 ? Math.floor(this.inv * 20) % 2 === 0 : true;
    if ((input.held('Space') || input.mouseHeld(0)) && this.cool <= 0) {
      this.cool = 1 / this.fireRate;
      for (const dx of [-0.25, 0.25]) g.spawn('sprite', { name: 'Shot', transform: { position: [o.position.x + dx, o.position.y + 0.6, 0], scale: [0.12, 0.5, 1] },
        props: { color: '#7df9ff', layer: 4 }, scripts: [{ src: 'scripts/shot-2d.js', params: { vy: 22 } }] });
    }
    for (const e of [...(g.vars.enemies || [])]) {
      if (this.inv <= 0 && e.position.distanceTo(o.position) < 0.8) this.hit();
    }
  },
  hit() {
    const g = this.game;
    g.vars.lives--; this.inv = 1.6; this.hud();
    g.shake(0.5, 0.4); g.vfx('explosion', { position: this.object.position.clone() });
    if (g.vars.lives <= 0) {
      this.dead = true; this.object.visible = false;
      g.ui.text('over', 'GAME OVER', { x: '50%', y: '38%', size: 64, center: true, color: '#e5534b' });
      g.ui.text('over2', 'Press R to restart', { x: '50%', y: '52%', size: 24, center: true });
    }
  },
  onEvent(name) { if (name === 'enemyDied') this.hud(); },
};
`;

const SHOT_2D = `// A shot that flies straight and hits anything in game.vars.enemies.
export default {
  params: { vy: 22, vx: 0, life: 1.2, damage: 1 },
  update(dt) {
    const g = this.game, o = this.object;
    o.position.x += this.vx * dt; o.position.y += this.vy * dt;
    if ((this.life -= dt) <= 0) return g.destroy(o);
    for (const e of g.vars.enemies || []) {
      if (Math.abs(e.position.x - o.position.x) < e.scale.x * 0.5 + 0.1 && Math.abs(e.position.y - o.position.y) < e.scale.y * 0.5 + 0.2) {
        g.sendEvent('damage', { amount: this.damage }, e);
        return g.destroy(o);
      }
    }
  },
};
`;

const SHMUP_ENEMY = `// Enemy ship: drifts down in a wave pattern, flashes when hit, explodes when its health is gone.
export default {
  params: { health: 3, speed: 2.5, wave: 2, points: 100 },
  start() { (this.game.vars.enemies = this.game.vars.enemies || new Set()).add(this.object); this.x0 = this.object.position.x; this.t = Math.random() * 6; this.hp = this.health; },
  update(dt) {
    const o = this.object; this.t += dt;
    o.position.y -= this.speed * dt;
    o.position.x = this.x0 + Math.sin(this.t * 2) * this.wave;
    if (this.flash > 0 && (this.flash -= dt) <= 0) o.children[0]?.material.color.set(this.color);
    if (o.position.y < -(this.game.cameraSize || 6) - 2) this.remove();
  },
  remove() { this.game.vars.enemies.delete(this.object); this.game.destroy(this.object); },
  onEvent(name, d) {
    if (name !== 'damage') return;
    const g = this.game, m = this.object.children[0]?.material;
    if (m && !this.color) this.color = '#' + m.color.getHexString();
    m?.color.set('#ffffff'); this.flash = 0.06;
    if ((this.hp -= d.amount) > 0) return;
    g.vars.score += this.points;
    g.vfx('explosion', { position: this.object.position.clone() });
    g.shake(0.12, 0.15);
    this.remove();
    g.sendEvent('enemyDied');
  },
};
`;

const WAVES_2D = `// Spawns enemy ships above the screen in growing waves.
export default {
  params: { every: 1.1 },
  start() { this.timer = 1; this.n = 0; },
  update(dt) {
    const g = this.game;
    if ((this.timer -= dt) > 0) return;
    this.n++;
    this.timer = Math.max(0.35, this.every - this.n * 0.01);
    const h = g.cameraSize || 6, w = (g.camera.right || h) - 1.5;
    const big = this.n % 10 === 0;
    g.spawn('sprite', {
      name: 'Enemy', transform: { position: [(Math.random() * 2 - 1) * w, h + 1, 0], scale: big ? [1.6, 1.2, 1] : [0.9, 0.7, 1] },
      props: { color: big ? '#ff4f9a' : '#e5534b', layer: 3 },
      scripts: [{ src: 'scripts/enemy-ship.js', params: big ? { health: 14, speed: 1.2, wave: 3, points: 1000 } : { health: 2 + Math.floor(this.n / 25), speed: 2.2 + Math.random(), wave: 1 + Math.random() * 2 } }],
    });
  },
};
`;

const STARFIELD = `// Scrolling stars behind a space shooter. Attach to an Empty.
export default {
  params: { count: 80, speed: 3 },
  async start() {
    const g = this.game, h = (g.cameraSize || 6) + 1, w = h * 2.2;
    this.stars = [];
    for (let i = 0; i < this.count; i++) {
      const z = Math.random();
      const s = await g.spawn('sprite', { name: 'Star', transform: { position: [(Math.random() * 2 - 1) * w, (Math.random() * 2 - 1) * h, 0], scale: [0.04 + z * 0.08, 0.04 + z * 0.08, 1] },
        props: { color: z > 0.7 ? '#ffffff' : '#7f8fb5', shape: 'circle', layer: -5 } });
      s.userData.depth = z; this.stars.push(s);
    }
    this.h = h; this.w = w;
  },
  update(dt) {
    for (const s of this.stars || []) {
      s.position.y -= this.speed * (0.3 + s.userData.depth) * dt;
      if (s.position.y < -this.h) { s.position.y = this.h; s.position.x = (Math.random() * 2 - 1) * this.w; }
    }
  },
};
`;

function shmupScene() {
  const o = [
    cam2d(6, [], [0, 0]),
    sp('o_ship', 'Player', [0, -4.5], [0.8, 1], { color: '#5aa9e6', layer: 5 }, { scripts: [sc('scripts/ship.js')] }),
    sp('o_wing', 'Wings', [0, -0.25], [1.8, 0.25], { color: '#3d6ea6', layer: 4 }),
    obj('o_waves', 'Enemy Waves', 'empty', [[0, 0, 0]], {}, { scripts: [sc('scripts/waves-2d.js')] }),
    obj('o_stars', 'Starfield', 'empty', [[0, 0, 0]], {}, { scripts: [sc('scripts/starfield.js')] }),
  ];
  o[2].parent = 'o_ship';
  return scene2d(o, { gravity: 0, background: '#070912', graphics: { style: 'stylized', bloomStrength: 0.9, bloomThreshold: 0.6, vignette: 0.35 } });
}

const BRAWLER_2D = `// 2D brawler: A/D walk, W/SPACE jump, J or click punch (3-hit combo), K kick (knocks back).
// Enemies are sprites named "Enemy…" with brawler-enemy.js.
${HEALTH_HUD}
export default {
  params: { speed: 5.5, jump: 10, health: 100 },
  start() {
    const g = this.game;
    this.hp = this.maxHp = this.health; this.invulnerable = 0; this.attack = 0; this.combo = 0; this.comboT = 0; this.face = 1;
    g.vars.score = 0; hud(this);
    g.ui.text('help', 'A/D walk · SPACE jump · J / CLICK punch · K kick', { x: 20, bottom: 16, size: 15 });
  },
  update(dt) {
    const g = this.game, input = g.input;
    if (this.dead) { if (input.pressed('R')) g.loadScene('scenes/main.scene.json'); return; }
    if (!this.rb) return;
    this.invulnerable -= dt; this.comboT -= dt;
    const x = input.axis('A', 'D') || input.axis('left', 'right');
    const v = this.rb.velocity, vy = v.y;
    const slow = this.attack > 0 ? 0.2 : 1;
    this.rb.setVelocity(x * this.speed * slow, vy, 0);
    if (x && this.attack <= 0) { this.face = Math.sign(x); if (this.sprite) this.sprite.flipX = x < 0; }
    if ((input.pressed('Space') || input.pressed('W')) && vy < 0.5 && this.rb.grounded) this.rb.setVelocity(v.x, this.jump, 0);
    if (this.attack > 0) {
      this.attack -= dt;
      this.object.scale.x = this.baseX * (1 + Math.sin((1 - this.attack / this.atkTime) * Math.PI) * 0.35);
      if (this.attack <= 0) this.object.scale.x = this.baseX;
      return;
    }
    if (input.pressed('J') || input.clicked(0)) this.strike(this.comboT > 0 ? (this.combo + 1) % 3 : 0, false);
    else if (input.pressed('K')) this.strike(0, true);
  },
  strike(i, kick) {
    const g = this.game, me = this.object.position;
    this.baseX = this.baseX || this.object.scale.x;
    this.combo = i; this.comboT = 0.5;
    this.atkTime = this.attack = kick ? 0.3 : 0.16;
    const reach = kick ? 1.7 : 1.3, dmg = kick ? 18 : i === 2 ? 20 : 10;
    let hit = 0;
    for (const e of [...(g.vars.enemies || [])]) {
      const dx = (e.position.x - me.x) * this.face, dy = Math.abs(e.position.y - me.y);
      if (dx > -0.2 && dx < reach && dy < 1) {
        hit++;
        g.sendEvent('damage', { amount: dmg, dir: { x: this.face, y: 0, z: 0 }, knockback: kick || i === 2 ? 9 : 3 }, e);
        g.vfx('sparks', { position: e.position.clone() });
      }
    }
    if (hit) g.shake(kick || i === 2 ? 0.25 : 0.1, 0.15);
  },
  onEvent(name, d) {
    if (name === 'damage') hurt(this, d, () => { this.game.vars.playerDead = true; gameOver(this, 'K.O.'); });
    if (name === 'enemyDied') { hud(this); if (!this.game.vars.enemies?.size) this.game.ui.text('win', 'STAGE CLEAR!', { x: '50%', y: '35%', size: 60, center: true, color: '#ffd23f' }); }
  },
};
`;

const BRAWLER_ENEMY = `// 2D brawler enemy: walks to the player, winds up (turns white), then punches.
export default {
  params: { target: 'Player', speed: 2.5, health: 40, damage: 10, range: 1.2, windup: 0.4, cooldown: 1.2, points: 10 },
  start() { (this.game.vars.enemies = this.game.vars.enemies || new Set()).add(this.object); this.hp = this.health; this.cool = Math.random(); this.wind = 0; },
  tint(c) { const m = this.object.children[0]?.material; if (!m) return; this.base = this.base || '#' + m.color.getHexString(); m.color.set(c || this.base); },
  update(dt) {
    if (!this.rb || this.dead) return;
    const g = this.game, t = this.t || (this.t = g.find(this.target)), v = this.rb.velocity;
    this.cool -= dt; this.stun = (this.stun || 0) - dt;
    if (!t || g.vars.playerDead || this.stun > 0) return;
    const dx = t.position.x - this.object.position.x;
    if (this.sprite) this.sprite.flipX = dx < 0;
    if (this.wind > 0) {
      this.rb.setVelocity(0, v.y, 0);
      if ((this.wind -= dt) <= 0) { this.tint(); if (Math.abs(dx) < this.range + 0.3 && Math.abs(t.position.y - this.object.position.y) < 1) g.sendEvent('damage', { amount: this.damage }, t); this.cool = this.cooldown; }
      return;
    }
    if (Math.abs(dx) < this.range && this.cool <= 0) { this.wind = this.windup; this.tint('#ffffff'); return; }
    this.rb.setVelocity(Math.abs(dx) > this.range * 0.8 ? Math.sign(dx) * this.speed : 0, v.y, 0);
  },
  onEvent(name, d) {
    if (name !== 'damage' || this.dead) return;
    const g = this.game;
    this.hp -= d.amount; this.wind = 0; this.tint(); this.stun = 0.25;
    if (d.dir && this.rb) this.rb.impulse(d.dir.x * (d.knockback || 3), 3, 0);
    if (this.hp > 0) return;
    this.dead = true; g.vars.enemies.delete(this.object);
    g.vars.score = (g.vars.score || 0) + this.points;
    g.vfx('explosion', { position: this.object.position.clone() });
    g.destroy(this.object);
    g.sendEvent('enemyDied');
  },
};
`;

function brawlerScene() {
  const o = [
    cam2d(5, [sc('scripts/follow-camera-2d.js', { target: 'Player', offset: [0, 1.5] })]),
    sp('o_bg', 'City', [10, 3], [80, 12], { color: '#2d2440', layer: -10 }),
    sp('o_ground', 'Street', [10, -3], [80, 1], { color: '#55505e', layer: 0 }, stat({ friction: 0.3 })),
    sp('o_player', 'Player', [-4, -1.6], [0.8, 1.4], { color: '#f2c14e', layer: 5 }, { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/brawler.js')] }),
  ];
  [[-30, 2, 1, 12], [50, 2, 1, 12]].forEach(([x, y, w, h], i) => o.push(sp(`o_end${i}`, `Edge ${i + 1}`, [x, y], [w, h], { color: '#1b1d2b', layer: 1 }, stat())));
  [[3, '#d64545'], [6, '#d64545'], [12, '#e57a3b'], [16, '#d64545'], [24, '#8b2fd6']].forEach(([x, c], i) =>
    o.push(sp(`o_enemy${i}`, `Enemy ${i + 1}`, [x, -1.6], i === 4 ? [1.2, 2] : [0.8, 1.4], { color: c, layer: 4 },
      { ...dyn({ lockRotation: true, friction: 0, mass: 1 }), scripts: [sc('scripts/brawler-enemy.js', i === 4 ? { health: 140, damage: 20, range: 1.6, windup: 0.6, points: 100 } : {})] })));
  return scene2d(o, { background: '#120f1c', graphics: { style: 'stylized', bloomStrength: 0.3 } });
}

const RUNNER_2D = `// Endless runner: SPACE / W / click jumps (hold for higher), S slides under bars. Speeds up over time. R restarts.
export default {
  params: { jump: 11, startSpeed: 7, maxSpeed: 18 },
  start() {
    const g = this.game;
    g.vars.runSpeed = this.startSpeed; g.vars.distance = 0;
    this.best = +(localStorage.getItem('runner-best') || 0);
    g.ui.text('help', 'SPACE / CLICK jump · S slide', { x: 20, bottom: 16, size: 15 });
    this.h = this.object.scale.y;
  },
  update(dt) {
    const g = this.game, input = g.input;
    if (!this.rb) return;
    if (this.dead) { if (input.pressed('R') || input.pressed('Space')) g.loadScene('scenes/main.scene.json'); return; }
    g.vars.runSpeed = Math.min(this.maxSpeed, g.vars.runSpeed + dt * 0.15);
    g.vars.distance += g.vars.runSpeed * dt;
    const v = this.rb.velocity, vy = v.y;
    this.rb.setVelocity(0, vy, 0);
    const grounded = vy < 0.5 && this.rb.grounded;
    if ((input.pressed('Space') || input.pressed('W') || input.clicked(0)) && grounded) this.rb.setVelocity(0, this.jump, 0);
    if (!input.held('Space') && !input.held('W') && !input.mouseHeld(0) && vy > 2) this.rb.setVelocity(0, vy * 0.85, 0);
    this.sliding = input.held('S') && grounded;
    this.object.scale.y = this.sliding ? this.h * 0.5 : this.h;
    g.ui.text('dist', Math.floor(g.vars.distance) + ' m   BEST ' + Math.floor(this.best) + ' m', { x: 20, y: 16, size: 28 });
    for (const o of g.vars.obstacles || []) {
      const dx = Math.abs(o.position.x - this.object.position.x), dy = Math.abs(o.position.y - this.object.position.y);
      if (dx < (o.scale.x + this.object.scale.x) * 0.45 && dy < (o.scale.y + this.object.scale.y) * 0.45) return this.die();
    }
  },
  die() {
    const g = this.game;
    this.dead = true; g.vars.runSpeed = 0;
    g.shake(0.5, 0.4); g.vfx('explosion', { position: this.object.position.clone() });
    if (g.vars.distance > this.best) localStorage.setItem('runner-best', String(g.vars.distance));
    g.ui.text('over', 'OUCH!  ' + Math.floor(g.vars.distance) + ' m', { x: '50%', y: '35%', size: 60, center: true, color: '#e5534b' });
    g.ui.text('over2', 'SPACE to run again', { x: '50%', y: '50%', size: 24, center: true });
  },
};
`;

const OBSTACLES_2D = `// Spawns obstacles to the right and scrolls them (and anything named "Scroll…") left at game.vars.runSpeed.
export default {
  params: { gap: [7, 13] },
  start() { this.next = 12; this.list = this.game.vars.obstacles = []; this.scroll = []; this.game.scene.traverse((o) => { if (o.name.startsWith('Scroll')) this.scroll.push(o); }); },
  update(dt) {
    const g = this.game, speed = g.vars.runSpeed || 0;
    for (const o of this.list) o.position.x -= speed * dt;
    for (const s of this.scroll) { s.position.x -= speed * dt * (s.userData.def?.props?.layer < -5 ? 0.2 : 1); if (s.position.x < -30) s.position.x += 60; }
    for (const o of [...this.list]) if (o.position.x < -15) { this.list.splice(this.list.indexOf(o), 1); g.destroy(o); }
    this.next -= speed * dt;
    if (this.next > 0 || !speed) return;
    this.next = this.gap[0] + Math.random() * (this.gap[1] - this.gap[0]);
    const kind = Math.random();
    const spec = kind < 0.5 ? { pos: [16, -1.9], scale: [0.8, 1.2], color: '#d64545' }
      : kind < 0.8 ? { pos: [16, -2.0], scale: [1.8, 1], color: '#e57a3b' }
      : { pos: [16, -0.9], scale: [1.4, 0.5], color: '#8b6fd6' }; // overhead bar: slide under
    g.spawn('sprite', { name: 'Obstacle', transform: { position: [...spec.pos, 0], scale: [...spec.scale, 1] }, props: { color: spec.color, layer: 3 } })
      .then((o) => this.list.push(o));
  },
};
`;

function runnerScene() {
  const o = [
    cam2d(5, [], [4, 0.5]),
    sp('o_sky', 'Sky', [4, 2], [60, 14], { color: '#2b2f4a', layer: -10 }),
    sp('o_hill1', 'Scroll Hill 1', [-6, -1], [14, 4], { color: '#3a3f63', layer: -8, shape: 'circle' }),
    sp('o_hill2', 'Scroll Hill 2', [16, -1.4], [18, 4], { color: '#3a3f63', layer: -8, shape: 'circle' }),
    sp('o_ground', 'Ground', [4, -3], [60, 1], { color: '#46c37b', layer: 0 }, stat({ friction: 0 })),
    sp('o_player', 'Player', [0, -1.8], [0.7, 1.2], { color: '#f2c14e', layer: 5 }, { ...dyn({ lockRotation: true, friction: 0 }), scripts: [sc('scripts/runner.js')] }),
    obj('o_obstacles', 'Obstacles', 'empty', [[0, 0, 0]], {}, { scripts: [sc('scripts/obstacles-2d.js')] }),
  ];
  return scene2d(o, { gravity: -30 });
}

const VN_DIRECTOR = `// Comic / visual novel: plays the story dialogue when the scene starts. Change params.dialogue to start elsewhere.
// Make backgrounds and character art with Assets → Generate image (kind: background / portrait), then set them in the dialogue file.
export default {
  params: { dialogue: 'assets/dialogue/story.dialogue.json' },
  async start() {
    const g = this.game;
    g.ui.text('title', 'CHAPTER 1', { x: '50%', y: '40%', size: 72, center: true, color: '#ffd23f' });
    await new Promise((r) => setTimeout(r, 1200));
    g.ui.remove('title');
    const r = await g.dialogue(this.dialogue);
    g.ui.text('end', r.end === 'bad' ? 'BAD END' : 'TO BE CONTINUED…', { x: '50%', y: '40%', size: 60, center: true, color: '#ffd23f' });
  },
  onEvent(name) {
    if (name === 'shake') this.game.shake(0.4, 0.4);
    if (name === 'flash') { this.game.ui.text('flash', ' ', { x: 0, y: 0, right: 0, bottom: 0, background: '#ffffff' }); setTimeout(() => this.game.ui.remove('flash'), 90); }
  },
};
`;

const STORY_DIALOGUE = {
  format: 'blackshark-dialogue', version: 1,
  characters: {
    ade: { name: 'ADE', color: '#f2c14e', side: 'left', portrait: '' },
    kemi: { name: 'KEMI', color: '#ff7eb6', side: 'right', portrait: '' },
  },
  start: 'open',
  nodes: {
    open: {
      background: '',
      lines: [
        { caption: 'The night before the tournament.' },
        { who: 'kemi', text: 'You came. I honestly thought you would run.', at: 'Kemi' },
        { who: 'ade', text: 'Run? From you? Never.', at: 'Ade' },
        { who: 'kemi', whisper: 'Then you are braver than I was.' },
        { who: 'ade', thought: 'Her hands are shaking.' },
      ],
      choices: [
        { text: 'Ask what happened.', goto: 'ask', set: { trust: '+1' } },
        { text: 'Tease her.', goto: 'tease' },
      ],
    },
    ask: { lines: [{ who: 'kemi', text: 'My brother fought last year. He never came home.', at: 'Kemi' }, { who: 'ade', text: 'Then we finish this together.' }], next: 'final' },
    tease: { lines: [{ who: 'kemi', shout: 'THIS IS NOT A JOKE!', at: 'Kemi', sound: '' }], event: 'shake', next: 'final' },
    final: {
      lines: [{ narrate: 'A bell rings across the city.' }, { who: 'kemi', text: 'Tomorrow, then.', at: 'Kemi' }],
      choices: [
        { text: 'Tomorrow. Together.', if: 'trust >= 1', goto: 'good' },
        { text: 'I fight alone.', goto: 'bad' },
      ],
    },
    good: { lines: [{ caption: 'For the first time in a year, Kemi smiles.' }], event: 'flash', next: 'end' },
    bad: { lines: [{ who: 'kemi', text: 'Then you will die alone.', at: 'Kemi' }], next: 'end' },
  },
};

function vnScene() {
  return scene2d([
    cam2d(5, [], [0, 0]),
    sp('o_bg', 'Background', [0, 0], [18, 10], { color: '#2b2140', layer: -10 }),
    sp('o_moon', 'Moon', [5, 3], [1.6, 1.6], { color: '#fff2c0', shape: 'circle', layer: -9 }),
    sp('o_ade', 'Ade', [-4, -1.5], [2, 4], { color: '#f2c14e', layer: 2 }),
    sp('o_kemi', 'Kemi', [4, -1.5], [2, 4], { color: '#ff7eb6', layer: 2 }),
    obj('o_director', 'Story', 'empty', [[0, 0, 0]], {}, { scripts: [sc('scripts/story.js')] }),
  ], { gravity: 0, background: '#120f1c', graphics: { style: 'stylized', bloomStrength: 0.3 } });
}

// ---------- input maps for genres no preset fits ----------
const mv = { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'] };
const FARM_INPUT = { actions: [
  { name: 'Move', type: 'axis2', keyboard: mv, gamepad: 'left', touch: { control: 'joystick' } },
  { name: 'Use', type: 'button', keyboard: ['Mouse0'], gamepad: ['A'], touch: { control: 'none' } },
  { name: 'Buy seeds', type: 'button', keyboard: ['KeyB'], gamepad: ['Y'], touch: { control: 'button', label: 'BUY' } },
] };
const TOPDOWN2D_INPUT = { actions: [
  { name: 'Move', type: 'axis2', keyboard: mv, gamepad: 'left', touch: { control: 'joystick' } },
  { name: 'Talk', type: 'button', keyboard: ['KeyE'], gamepad: ['A'], touch: { control: 'button', label: 'TALK' } },
  { name: 'Next line', type: 'button', keyboard: ['Space'], gamepad: ['B'], touch: { control: 'none' } },
] };
const SHMUP_INPUT = { actions: [
  { name: 'Move', type: 'axis2', keyboard: mv, gamepad: 'left', touch: { control: 'joystick' } },
  { name: 'Fire', type: 'button', keyboard: ['Space'], gamepad: ['A', 'RT'], touch: { control: 'button', label: 'FIRE' } },
] };

// ---------- registry ----------
const json = (v) => JSON.stringify(v, null, 2) + '\n';
const FOLLOW_2D_SRC = (t) => t.FOLLOW_2D;
const BOB_2D_SRC = (t) => t.BOB_2D;

// files(t): t gives access to templates.js scripts shared with the old starters (PLAYER_2D, FOLLOW_2D, BOB_2D)
const GENRES = {
  'third-person': { input: 'default', group: '3D', label: 'Third-person adventure', desc: 'Orbit camera, camera-relative movement, double jump, coins, goal.', mode: '3d',
    scene: () => thirdPersonScene(), files: () => ({ 'scripts/player.js': TP_PLAYER, 'scripts/orbit-camera.js': ORBIT_CAMERA, 'scripts/spin.js': SPIN }) },
  platformer: { input: 'default', group: '3D', label: '3D platformer', desc: 'Floating platforms, moving platform, spikes, lava, checkpoints.', mode: '3d',
    scene: () => thirdPersonScene({ platformer: true }), files: () => ({ 'scripts/player.js': TP_PLAYER, 'scripts/orbit-camera.js': ORBIT_CAMERA, 'scripts/spin.js': SPIN, 'scripts/mover.js': MOVER }) },
  fps: { input: 'shooter', group: '3D', label: 'First-person shooter', desc: 'Mouse look, hitscan gun with recoil and reload, targets, enemies. Realistic look.', mode: '3d',
    scene: fpsScene, files: () => ({ 'scripts/fps-player.js': FPS_PLAYER, 'scripts/target.js': TARGET, 'scripts/enemy.js': ENEMY }) },
  tps: { input: 'shooter', group: '3D', label: 'Third-person shooter', desc: 'Over-the-shoulder camera, aim zoom, rifle in hand, tracers, cover, targets, enemies.', mode: '3d',
    scene: tpsScene, files: () => ({ 'scripts/tps-player.js': TPS_PLAYER, 'scripts/target.js': TARGET, 'scripts/enemy.js': ENEMY }) },
  'top-down-shooter': { input: 'twinstick', group: '3D', label: 'Top-down shooter', desc: 'Twin-stick: WASD + mouse aim, bullets, dash, endless enemy waves.', mode: '3d',
    scene: topdownScene, files: () => ({ 'scripts/topdown-player.js': TOPDOWN_PLAYER, 'scripts/bullet.js': BULLET, 'scripts/enemy.js': ENEMY, 'scripts/spawner.js': SPAWNER, 'scripts/follow-camera.js': FOLLOW }) },
  melee: { input: 'melee', group: '3D', label: 'Melee / sword combat', desc: '3-hit sword combo, spin attack, dodge roll, enemies that telegraph attacks.', mode: '3d',
    scene: meleeScene, files: () => ({ 'scripts/melee-player.js': MELEE_PLAYER, 'scripts/orbit-camera.js': ORBIT_CAMERA, 'scripts/enemy.js': ENEMY }) },
  racing: { input: 'racing', group: '3D', label: 'Racing (cars)', desc: 'Arcade car with drift, laps and checkpoints, countdown, chase camera.', mode: '3d',
    scene: racingScene, files: () => ({ 'scripts/car.js': CAR, 'scripts/chase-camera.js': CHASE_CAMERA }) },
  flight: { input: 'flight', group: '3D', label: 'Flight (plane)', desc: 'Throttle, pitch, roll and bank-to-turn, rings to fly through, crashes.', mode: '3d',
    scene: flightScene, files: () => ({ 'scripts/plane.js': PLANE, 'scripts/chase-camera.js': CHASE_CAMERA }) },
  '2.5d': { input: 'platformer', group: '3D', label: '2.5D side-scroller', desc: '3D world, side view, movement on X/Y only. Stomp enemies, checkpoints.', mode: '3d',
    scene: sideScrollerScene, files: () => ({ 'scripts/side-player.js': SIDE_PLAYER, 'scripts/patrol.js': PATROL, 'scripts/mover.js': MOVER, 'scripts/spin.js': SPIN, 'scripts/follow-camera.js': FOLLOW }) },
  'farm-sim': { input: FARM_INPUT, group: '3D', label: 'Farm / life sim', desc: 'Day-night cycle, plant and harvest crops, coins and a seed shop.', mode: '3d',
    scene: farmScene, files: () => ({ 'scripts/farmer.js': FARMER, 'scripts/plot.js': PLOT, 'scripts/day-night.js': DAY_NIGHT, 'scripts/follow-camera.js': FOLLOW }) },
  '2d-topdown': { input: TOPDOWN2D_INPUT, group: '2D', label: '2D top-down adventure', desc: 'Walk around a village, talk to NPCs (comic dialogue), open the gate.', mode: '2d',
    scene: topdown2dScene, files: (t) => ({ 'scripts/topdown-2d.js': TOPDOWN_2D, 'scripts/npc.js': NPC, 'scripts/gate.js': GATE, 'scripts/follow-camera-2d.js': FOLLOW_2D_SRC(t), 'scripts/bob.js': BOB_2D_SRC(t), 'assets/dialogue/elder.dialogue.json': json(ELDER_DIALOGUE) }) },
  '2d-shooter': { input: SHMUP_INPUT, group: '2D', label: '2D space shooter', desc: 'Vertical shoot-em-up: waves, boss ships, lives, starfield, bloom.', mode: '2d',
    scene: shmupScene, files: () => ({ 'scripts/ship.js': SHMUP_SHIP, 'scripts/shot-2d.js': SHOT_2D, 'scripts/enemy-ship.js': SHMUP_ENEMY, 'scripts/waves-2d.js': WAVES_2D, 'scripts/starfield.js': STARFIELD }) },
  '2d-brawler': { input: 'fighter', group: '2D', label: '2D brawler (melee)', desc: 'Side-on beat-em-up: punch combo, kick, enemy wind-ups, a boss.', mode: '2d',
    scene: brawlerScene, files: (t) => ({ 'scripts/brawler.js': BRAWLER_2D, 'scripts/brawler-enemy.js': BRAWLER_ENEMY, 'scripts/follow-camera-2d.js': FOLLOW_2D_SRC(t) }) },
  '2d-runner': { input: 'runner', group: '2D', label: '2D endless runner', desc: 'Jump and slide past obstacles; it keeps getting faster. Best distance saved.', mode: '2d',
    scene: runnerScene, files: () => ({ 'scripts/runner.js': RUNNER_2D, 'scripts/obstacles-2d.js': OBSTACLES_2D }) },
  '2d-comic': { input: 'story', group: '2D', label: 'Comic / visual novel', desc: 'Story scene with speech bubbles, captions and choices. Add AI-generated art.', mode: '2d',
    scene: vnScene, files: () => ({ 'scripts/story.js': VN_DIRECTOR, 'assets/dialogue/story.dialogue.json': json(STORY_DIALOGUE) }) },
};

// The list the New Project dialog shows (built-in starters first, from templates.js).
function genreList() {
  return Object.entries(GENRES).map(([id, g]) => ({ id, group: g.group, label: g.label, desc: g.desc, mode: g.mode }));
}

// project.json "input" for a genre: touch controls on (they only show on phones / tablets), gamepad on.
function genreInput(g) {
  const base = { devices: { keyboard: true, gamepad: true, touch: true } };
  return typeof g.input === 'string' ? { ...base, preset: g.input } : { ...base, preset: 'custom', ...g.input };
}

module.exports = { GENRES, genreList, genreInput };
