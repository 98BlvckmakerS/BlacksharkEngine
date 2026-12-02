// Built-in procedural models ("looks"): a jointed humanoid mannequin with procedural animation, a car and a plane.
// Used through props.look on a capsule ('mannequin') or an empty ('car', 'plane'). No files, no downloads.
import * as THREE from 'three';

export const LOOKS = {
  capsule: ['mannequin'],
  empty: ['car', 'plane', 'rifle', 'pistol', 'sword'],
};

const tmpV = new THREE.Vector3();

// ---------- geometry helpers ----------
// A capsule that tapers from radius r0 (top, at y = 0) to r1 (bottom, at y = -len).
function limb(len, r0, r1, radial = 16) {
  const g = new THREE.CapsuleGeometry(1, len, 6, radial);
  g.translate(0, -len / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > 0) { x *= r0; z *= r0; y *= r0; }
    else if (y < -len) { x *= r1; z *= r1; y = -len + (y + len) * r1; }
    else { const t = -y / len, r = r0 + (r1 - r0) * t; x *= r; z *= r; }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}
function lathe(points, segs = 32) { return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs); }
function mesh(geo, mat, parent, pos, rot, scale) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  if (scale) m.scale.set(...scale);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}
function pivot(parent, pos, name) { const g = new THREE.Group(); g.name = name; if (pos) g.position.set(...pos); parent.add(g); return g; }
const shade = (mat, k, opts = {}) => {
  const m = mat.clone();
  m.color.multiplyScalar(k);
  Object.assign(m, opts);
  return m;
};

// ---------- mannequin ----------
// 2 units tall, centred on the origin (feet at y = -1), facing +Z. Fits the default capsule.
export function buildMannequin(mat) {
  const root = new THREE.Group(); root.name = '__mannequin';
  root.position.y = 0.045; // soles exactly at the bottom of the capsule (y = -1)
  const joint = shade(mat, 0.55);
  if (joint.roughness != null) joint.roughness = 0.45;
  const ball = (r) => new THREE.SphereGeometry(r, 18, 12);

  const hips = pivot(root, [0, -0.02, 0], 'hips');
  mesh(lathe([[0, -0.15], [0.1, -0.135], [0.155, -0.07], [0.165, -0.01], [0.15, 0.04], [0.1, 0.06], [0, 0.065]]), mat, hips, null, null, [1, 1, 0.72]);
  const spine = pivot(hips, [0, 0.05, 0], 'spine');
  mesh(ball(0.085), joint, spine, [0, 0.02, 0]);
  const chest = pivot(spine, [0, 0.07, 0], 'chest');
  mesh(lathe([[0, -0.03], [0.125, -0.02], [0.13, 0.06], [0.155, 0.16], [0.19, 0.28], [0.205, 0.38], [0.19, 0.44], [0.12, 0.49], [0, 0.5]]), mat, chest, null, null, [1, 1, 0.64]);
  const neck = pivot(chest, [0, 0.5, 0], 'neck');
  mesh(limb(0.07, 0.05, 0.055, 12), mat, neck, [0, 0.07, 0]);
  const head = pivot(neck, [0, 0.09, 0], 'head');
  mesh(ball(0.125), mat, head, [0, 0.12, 0.005], null, [0.86, 1.08, 0.95]);
  mesh(ball(0.03), mat, head, [0, 0.1, 0.112], null, [0.7, 1.1, 0.8]); // nose: shows which way it faces
  mesh(ball(0.07), mat, head, [0, 0.03, 0.03], null, [1.05, 0.6, 1]); // jaw

  const sides = {};
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'r' : 'l';
    // arm
    const sh = pivot(chest, [0.215 * s, 0.4, 0], side + 'Shoulder');
    mesh(ball(0.065), joint, sh);
    sh.rotation.z = 0.12 * s;
    const upper = sh;
    mesh(limb(0.25, 0.058, 0.045), mat, upper, [0, -0.04, 0]);
    const el = pivot(upper, [0, -0.32, 0], side + 'Elbow');
    mesh(ball(0.048), joint, el);
    mesh(limb(0.22, 0.045, 0.034), mat, el, [0, -0.03, 0]);
    const wr = pivot(el, [0, -0.28, 0], side + 'Wrist');
    mesh(ball(0.034), joint, wr);
    mesh(ball(0.06), mat, wr, [0, -0.075, 0.005], null, [0.5, 1, 0.85]); // hand
    const hand = pivot(wr, [0, -0.085, 0.01], side + 'Hand'); // held items go here (+Z forward out of the fist)
    mesh(limb(0.03, 0.017, 0.015, 8), mat, wr, [-0.03 * s, -0.04, 0.035], [0.5, 0, 0.3 * s]); // thumb
    // leg
    const hp = pivot(hips, [0.095 * s, -0.09, 0], side + 'Hip');
    mesh(ball(0.075), joint, hp);
    mesh(limb(0.34, 0.085, 0.06), mat, hp, [0, -0.04, 0]);
    const kn = pivot(hp, [0, -0.44, 0], side + 'Knee');
    mesh(ball(0.06), joint, kn);
    mesh(limb(0.32, 0.06, 0.042), mat, kn, [0, -0.03, 0]);
    const an = pivot(kn, [0, -0.41, 0], side + 'Ankle');
    mesh(ball(0.042), joint, an);
    mesh(limb(0.13, 0.042, 0.038, 12), mat, an, [0, -0.035, -0.01], [-Math.PI / 2 + 0.05, 0, 0], [1, 1, 0.7]); // foot
    sides[side] = { shoulder: sh, elbow: el, wrist: wr, hand, hip: hp, knee: kn, ankle: an };
  }
  root.userData.rig = new MannequinRig(root, { hips, spine, chest, neck, head, ...flat(sides) });
  return root;
}
const flat = (sides) => Object.fromEntries(Object.entries(sides).flatMap(([s, o]) => Object.entries(o).map(([k, v]) => [s + k[0].toUpperCase() + k.slice(1), v])));

// Procedural animation: idle, walk, run, air, plus one-shot actions (attack, punch, kick, hit, wave, cheer).
export class MannequinRig {
  constructor(root, j) {
    this.root = root; this.j = j;
    this.phase = 0; this.speed = 0; this.air = 0; this.t = 0;
    this.action = null; this.actionT = 0;
    this.hold = null;        // 'sword' | 'pistol' | 'rifle' | 'item' (set when something is put in a hand)
    this.aiming = false;     // raise the gun to aim (pistol / rifle)
    this.aim = 0;
    this.last = null;
    this.base = {};
    for (const [k, o] of Object.entries(j)) this.base[k] = o.rotation.clone();
    this.hipsY = j.hips.position.y;
  }
  // the hand groups that held items are parented to
  socket(side = 'right') { return side === 'left' ? this.j.lHand : this.j.rHand; }
  // one-shot actions: attack (sword swing), punch, kick, hit, wave, cheer
  trigger(name, duration) {
    const d = { attack: 0.45, punch: 0.3, kick: 0.45, hit: 0.35, wave: 1.4, cheer: 1.2 }[name] ?? 0.5;
    this.action = name; this.actionT = 0; this.actionDur = duration ?? d;
  }
  // world-space movement drives the gait; call every frame
  update(dt, obj, vel = null) {
    obj.updateWorldMatrix(true, false);
    const pos = obj.getWorldPosition(tmpV);
    let vx = 0, vy = 0, vz = 0;
    if (this.last && dt > 0) { vx = (pos.x - this.last.x) / dt; vy = (pos.y - this.last.y) / dt; vz = (pos.z - this.last.z) / dt; }
    // a physics body's own velocity is smooth even when the screen runs faster than physics (144 Hz)
    if (vel && (Math.hypot(vel.x, vel.z) > 0.05 || Math.abs(vel.y) > 0.05)) { vx = vel.x; vy = vel.y; vz = vel.z; }
    this.last = (this.last || new THREE.Vector3()).copy(pos);
    const hs = Math.hypot(vx, vz);
    this.speed += (Math.min(hs, 12) - this.speed) * Math.min(1, dt * 10);
    const airborne = Math.abs(vy) > 1.6;
    this.air += ((airborne ? 1 : 0) - this.air) * Math.min(1, dt * (airborne ? 12 : 8));
    this.t += dt;
    const sp = this.speed, run = Math.min(1, Math.max(0, (sp - 3.5) / 3)), walk = Math.min(1, sp / 1.2);
    this.phase += dt * (sp > 0.05 ? 2.2 + sp * 1.15 : 0);
    const ph = this.phase, s = Math.sin(ph), c = Math.cos(ph);
    const j = this.j, B = this.base, R = (k, x = 0, y = 0, z = 0) => j[k]?.rotation.set(B[k].x + x, B[k].y + y, B[k].z + z);
    const swing = (0.55 + run * 0.35) * walk * (1 - this.air);
    const breathe = Math.sin(this.t * 2) * 0.02 * (1 - walk);
    // legs
    R('lHip', -s * swing - this.air * 0.9);
    R('rHip', s * swing - this.air * 0.4);
    R('lKnee', Math.max(0, c) * swing * 1.4 + this.air * 1.4);
    R('rKnee', Math.max(0, -c) * swing * 1.4 + this.air * 0.6);
    R('lAnkle', -0.1 * walk * s);
    R('rAnkle', 0.1 * walk * s);
    // arms swing opposite the legs, bend more when running
    const armSw = swing * 0.8;
    R('lShoulder', s * armSw - this.air * 0.4, 0, this.air * 0.5);
    R('rShoulder', -s * armSw - this.air * 0.4, 0, -this.air * 0.5);
    R('lElbow', -(0.25 + run * 1.0) * walk - 0.12 + breathe);
    R('rElbow', -(0.25 + run * 1.0) * walk - 0.12 + breathe);
    // body
    R('spine', 0.06 * walk + run * 0.2, -s * 0.12 * walk, 0);
    R('chest', breathe, s * 0.1 * walk, 0);
    R('neck', -run * 0.15);
    R('head', 0, 0, 0);
    R('hips', 0, s * 0.12 * walk, 0);
    // holding something: the arms take a pose for it (legs keep walking)
    this.aim += ((this.aiming ? 1 : 0) - this.aim) * Math.min(1, dt * 12);
    const a = this.aim, mix = (x, y) => x + (y - x) * a;
    if (this.hold === 'sword') {
      R('rShoulder', -0.35 + s * armSw * 0.3, 0, -0.12); R('rElbow', -1.0); R('rWrist', 0.25);
    } else if (this.hold === 'pistol') {
      const sh = mix(-0.15, -1.45), el = mix(-1.15, -0.08), low = 0.25 * (1 - a);
      R('rShoulder', sh + low + s * armSw * 0.2 * (1 - a), 0, mix(0, 0.12)); R('rElbow', el); R('rWrist', -(sh + el));
      if (a > 0.05) { R('lShoulder', mix(s * armSw, -1.35), 0, mix(0, -0.5)); R('lElbow', mix(-0.2, -0.25)); R('lWrist', 0.2 * a); }
    } else if (this.hold === 'rifle') {
      const low = 0.3 * (1 - a), sh = mix(-0.45, -0.75), el = -1.25;
      R('rShoulder', sh + low, 0, 0.22); R('rElbow', el); R('rWrist', -(sh + el), 0, 0);
      R('lShoulder', mix(-1.0, -1.25) + low, 0, -0.62); R('lElbow', mix(-0.75, -0.55)); R('lWrist', 0.6, 0, 0.4);
      R('spine', 0.04 + run * 0.15, -0.18 * a - s * 0.06 * walk, 0); R('chest', breathe, -0.12 * a, 0); R('neck', 0, 0.25 * a, 0);
    } else if (this.hold === 'item') {
      R('rShoulder', -0.3, 0, 0); R('rElbow', -0.9); R('rWrist', 0.2);
    }
    j.hips.position.y = this.hipsY - Math.abs(c) * 0.05 * walk * (1 - this.air) - run * 0.04 + breathe * 0.4;
    // one-shot action on top
    if (this.action) {
      this.actionT += dt;
      const k = Math.min(1, this.actionT / this.actionDur);
      const pulse = Math.sin(Math.PI * k);
      const wind = k < 0.35 ? k / 0.35 : 1 - (k - 0.35) / 0.65;
      switch (this.action) {
        case 'attack': // overhead swing with the right arm
          R('rShoulder', k < 0.3 ? -2.6 * (k / 0.3) : k < 0.65 ? -2.6 + 3.1 * ((k - 0.3) / 0.35) : 0.5 * (1 - (k - 0.65) / 0.35), 0, -0.3 * pulse);
          R('rElbow', -0.4 * pulse); R('spine', 0.25 * pulse, -0.5 * wind, 0); break;
        case 'punch': R('rShoulder', -1.5 * pulse); R('rElbow', -1.6 * (1 - pulse)); R('spine', 0.1, -0.5 * pulse, 0); R('lShoulder', -0.6 * pulse); R('lElbow', -1.6); break;
        case 'kick': R('rHip', -1.7 * pulse); R('rKnee', 1.2 * (1 - pulse) * pulse * 2); R('spine', -0.25 * pulse); R('lShoulder', 0.5 * pulse); R('rShoulder', 0.5 * pulse); break;
        case 'hit': R('spine', -0.45 * pulse); R('neck', -0.4 * pulse); R('lShoulder', 0.4 * pulse, 0, 0.5 * pulse); R('rShoulder', 0.4 * pulse, 0, -0.5 * pulse); break;
        case 'wave': R('rShoulder', -0.2, 0, -2.6 * Math.min(1, k * 6) * (k > 0.85 ? (1 - k) / 0.15 : 1)); R('rElbow', -0.4 + Math.sin(this.actionT * 12) * 0.35); break;
        case 'cheer': R('lShoulder', 0, 0, 2.8 * pulse); R('rShoulder', 0, 0, -2.8 * pulse); R('lElbow', -0.3); R('rElbow', -0.3); j.hips.position.y += Math.abs(Math.sin(this.actionT * 9)) * 0.08 * pulse; break;
      }
      if (k >= 1) this.action = null;
    }
  }
}

// ---------- car ----------
// About 1.9 x 1.3 x 4.3, front +Z, wheels named "Wheel 1..4" (they spin around X).
export function buildCar(mat) {
  const root = new THREE.Group(); root.name = '__car';
  const paint = new THREE.MeshPhysicalMaterial({ color: mat.color.clone(), metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 });
  paint.userData.noStyleSwap = true;
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x1a2430, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.82 });
  const black = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd7dade, metalness: 1, roughness: 0.18 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.9 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff1cc, emissiveIntensity: 1.5 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x7a0b0b, emissive: 0xff2a2a, emissiveIntensity: 1.2 });
  const W = 1.62; // body width (plus bevel)
  // lower body: side silhouette with wheel arches, extruded across the width
  const s = new THREE.Shape();
  s.moveTo(-2.05, -0.28);
  s.lineTo(-1.75, -0.28); s.absarc(-1.3, -0.28, 0.45, Math.PI, 0, true);
  s.lineTo(0.85, -0.28); s.absarc(1.3, -0.28, 0.45, Math.PI, 0, true);
  s.lineTo(2.05, -0.28);
  s.quadraticCurveTo(2.2, -0.2, 2.18, 0.02);
  s.quadraticCurveTo(2.15, 0.18, 1.95, 0.22);
  s.quadraticCurveTo(1.2, 0.34, 0.5, 0.4);
  s.lineTo(-1.55, 0.42);
  s.quadraticCurveTo(-2.05, 0.42, -2.12, 0.28);
  s.quadraticCurveTo(-2.2, 0.0, -2.05, -0.28);
  const ext = (shape, depth, bevel = 0.07) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 24 });
    g.rotateY(-Math.PI / 2); g.translate(depth / 2, 0, 0);
    return g;
  };
  mesh(ext(s, W), paint, root);
  // cabin: glass greenhouse + painted roof
  const c = new THREE.Shape();
  c.moveTo(0.5, 0.38); c.quadraticCurveTo(0.05, 0.62, -0.25, 0.8); c.lineTo(-1.0, 0.8); c.quadraticCurveTo(-1.35, 0.62, -1.62, 0.4); c.lineTo(0.5, 0.38);
  mesh(ext(c, W - 0.22, 0.05), glass, root);
  const r = new THREE.Shape();
  r.moveTo(-0.2, 0.79); r.lineTo(-1.04, 0.79); r.lineTo(-1.0, 0.84); r.quadraticCurveTo(-0.6, 0.87, -0.24, 0.84); r.lineTo(-0.2, 0.79);
  mesh(ext(r, W - 0.16, 0.04), paint, root);
  // pillars between windows
  for (const x of [-1, 1]) mesh(new THREE.BoxGeometry(0.04, 0.4, 0.08), paint, root, [x * (W / 2 - 0.08), 0.6, -0.62], [0.15, 0, 0]);
  // bumpers, grille, lights, mirrors, spoiler, side skirts
  mesh(new THREE.BoxGeometry(W + 0.05, 0.14, 0.18), black, root, [0, -0.2, 2.17]);
  mesh(new THREE.BoxGeometry(W + 0.05, 0.14, 0.18), black, root, [0, -0.2, -2.15]);
  mesh(new THREE.BoxGeometry(0.9, 0.13, 0.05), black, root, [0, 0.02, 2.22]);
  for (const x of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.4, 0.09, 0.08), lamp, root, [x * 0.58, 0.12, 2.17], [0, x * -0.15, 0]);
    mesh(new THREE.BoxGeometry(0.42, 0.08, 0.06), tail, root, [x * 0.55, 0.3, -2.17]);
    mesh(new THREE.BoxGeometry(0.06, 0.06, 2.0), black, root, [x * (W / 2 + 0.07), -0.22, 0]);
    const mirror = mesh(new THREE.BoxGeometry(0.16, 0.09, 0.07), paint, root, [x * (W / 2 + 0.1), 0.5, 0.35]);
    mirror.rotation.y = x * 0.2;
  }
  mesh(new THREE.BoxGeometry(1.5, 0.05, 0.3), black, root, [0, 0.62, -2.0], [-0.12, 0, 0]);
  for (const x of [-0.6, 0.6]) mesh(new THREE.BoxGeometry(0.05, 0.18, 0.12), black, root, [x, 0.52, -2.0]);
  for (const x of [-0.35, 0.35]) mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 12), chrome, root, [x, -0.24, -2.25], [Math.PI / 2, 0, 0]); // exhausts
  // wheels
  let i = 0;
  for (const [x, z] of [[-1, 1.3], [1, 1.3], [-1, -1.3], [1, -1.3]]) {
    const w = pivot(root, [x * (W / 2 - 0.02), -0.28, z], `Wheel ${++i}`);
    mesh(new THREE.TorusGeometry(0.28, 0.12, 14, 32), tyre, w, null, [0, Math.PI / 2, 0]);
    mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.16, 24), chrome, w, null, [0, 0, Math.PI / 2]);
    mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 12), black, w, null, [0, 0, Math.PI / 2]);
    for (let k = 0; k < 5; k++) { const sp = mesh(new THREE.BoxGeometry(0.06, 0.4, 0.05), black, w, [x * 0.06, 0, 0]); sp.rotation.x = (k / 5) * Math.PI; }
  }
  return root;
}

// ---------- plane ----------
// About 8.4 wide, 5 long, front +Z, propeller group named "Propeller" (spins around Z).
export function buildPlane(mat) {
  const root = new THREE.Group(); root.name = '__plane';
  const accent = new THREE.MeshPhysicalMaterial({ color: mat.color.clone(), metalness: 0.35, roughness: 0.35, clearcoat: 0.6 });
  const white = new THREE.MeshPhysicalMaterial({ color: 0xf2f2f2, metalness: 0.3, roughness: 0.35, clearcoat: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23262b, metalness: 0.6, roughness: 0.4 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x5aa9e6, metalness: 0.1, roughness: 0.03, transparent: true, opacity: 0.7 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.9 });
  // fuselage: a lathe along Z
  const fus = lathe([[0, -2.55], [0.1, -2.45], [0.2, -1.9], [0.33, -1.1], [0.45, -0.2], [0.5, 0.5], [0.49, 1.2], [0.45, 1.75], [0.38, 2.05], [0, 2.1]], 36);
  fus.rotateX(Math.PI / 2);
  mesh(fus, white, root);
  // accent stripe + engine cowling
  mesh(new THREE.CylinderGeometry(0.47, 0.5, 0.6, 36, 1, true), accent, root, [0, 0, 1.6], [Math.PI / 2, 0, 0]);
  mesh(new THREE.TorusGeometry(0.42, 0.05, 10, 36), dark, root, [0, 0, 2.06]);
  // wings: tapered planform, thick rounded edges
  const wingShape = (span, root, tip, sweep) => {
    const sh = new THREE.Shape();
    sh.moveTo(-span, tip * 0.55 - sweep); sh.quadraticCurveTo(-span - 0.15, 0 - sweep, -span, -tip * 0.45 - sweep);
    sh.lineTo(0, -root * 0.45); sh.lineTo(span, -tip * 0.45 - sweep);
    sh.quadraticCurveTo(span + 0.15, 0 - sweep, span, tip * 0.55 - sweep); sh.lineTo(0, root * 0.55); sh.closePath();
    return sh;
  };
  const flatExt = (sh, thick, bevel) => { const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 16 }); g.rotateX(Math.PI / 2); g.translate(0, thick / 2, 0); return g; };
  mesh(flatExt(wingShape(4, 1.45, 0.75, 0.25), 0.05, 0.045), accent, root, [0, -0.18, 0.45]);
  mesh(flatExt(wingShape(1.6, 0.85, 0.5, 0.12), 0.03, 0.03), accent, root, [0, 0.12, -2.05]);
  // tail fin (in the YZ plane)
  const fin = new THREE.Shape();
  fin.moveTo(0, 0); fin.lineTo(-0.95, 0); fin.quadraticCurveTo(-1.05, 0.9, -0.8, 1.1); fin.lineTo(-0.45, 1.1); fin.closePath();
  const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3 });
  fg.rotateY(-Math.PI / 2); fg.translate(0.02, 0, 0);
  mesh(fg, accent, root, [0, 0.15, -1.55]);
  // canopy
  mesh(new THREE.SphereGeometry(0.4, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass, root, [0, 0.35, 0.45], null, [0.85, 0.9, 1.9]);
  mesh(new THREE.TorusGeometry(0.34, 0.025, 8, 24, Math.PI), dark, root, [0, 0.35, 0.95], [0, 0, 0], [1, 1.05, 1]);
  // propeller
  const prop = pivot(root, [0, 0, 2.12], 'Propeller');
  mesh(new THREE.ConeGeometry(0.2, 0.42, 24), dark, prop, [0, 0, 0.18], [Math.PI / 2, 0, 0]);
  for (let k = 0; k < 3; k++) {
    const b = pivot(prop, null, 'blade');
    b.rotation.z = (k / 3) * Math.PI * 2;
    mesh(new THREE.SphereGeometry(0.5, 16, 8), dark, b, [0, 0.62, 0.02], [0, 0.35, 0], [0.12, 1.25, 0.03]);
  }
  // landing gear
  for (const x of [-0.9, 0.9]) {
    mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.75, 8), dark, root, [x * 0.85, -0.6, 0.75], [0, 0, x * -0.35]);
    mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 18), tyre, root, [x, -0.95, 0.75], [0, 0, Math.PI / 2]);
  }
  mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 12), tyre, root, [0, -0.2, -2.2], [0, 0, Math.PI / 2]);
  return root;
}

// ---------- weapons ----------
// Held items: the origin is the grip (where the hand goes), +Z points forward / along the barrel or blade.
// Guns have a child named "Muzzle" at the barrel tip (for muzzle flashes and bullets).
const metal = (c, r = 0.35, m = 0.85) => new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r });
function muzzle(parent, z, y = 0) { const m = pivot(parent, [0, y, z], 'Muzzle'); return m; }

export function buildRifle(mat, { arms = false, armMat = null } = {}) {
  const root = new THREE.Group(); root.name = '__rifle';
  const body = metal(mat.color.clone().lerp(new THREE.Color(0x2a2d33), 0.6), 0.45, 0.6);
  const steel = metal(0x1c1e22, 0.3, 0.9);
  const furn = new THREE.MeshStandardMaterial({ color: 0x3a3a36, roughness: 0.75 });
  // receiver, handguard, barrel, stock, grip, magazine, sight, rail
  mesh(new THREE.BoxGeometry(0.07, 0.1, 0.36), body, root, [0, 0.06, 0.08]);
  mesh(new THREE.BoxGeometry(0.075, 0.085, 0.3), furn, root, [0, 0.055, 0.4]);
  for (let i = 0; i < 4; i++) mesh(new THREE.BoxGeometry(0.08, 0.012, 0.03), steel, root, [0, 0.1, 0.3 + i * 0.06]);
  mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 12), steel, root, [0, 0.065, 0.7], [Math.PI / 2, 0, 0]);
  mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.07, 12), steel, root, [0, 0.065, 0.88], [Math.PI / 2, 0, 0]); // flash hider
  mesh(new THREE.BoxGeometry(0.05, 0.08, 0.26), furn, root, [0, 0.03, -0.24], [0.08, 0, 0]); // stock
  mesh(new THREE.BoxGeometry(0.055, 0.11, 0.04), furn, root, [0, -0.02, -0.38]); // butt pad
  mesh(new THREE.BoxGeometry(0.045, 0.12, 0.05), furn, root, [0, -0.04, -0.01], [0.3, 0, 0]); // pistol grip
  mesh(new THREE.BoxGeometry(0.045, 0.16, 0.07), steel, root, [0, -0.04, 0.14], [-0.18, 0, 0]); // magazine
  mesh(new THREE.BoxGeometry(0.03, 0.04, 0.09), steel, root, [0, 0.13, 0.08]); // sight
  mesh(new THREE.TorusGeometry(0.018, 0.005, 8, 16), steel, root, [0, 0.165, 0.1]); // red-dot frame
  mesh(new THREE.SphereGeometry(0.004, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3030 }), root, [0, 0.165, 0.1]);
  muzzle(root, 0.93, 0.065);
  if (arms) addViewArms(root, armMat || mat, 'rifle');
  return root;
}

export function buildPistol(mat, { arms = false, armMat = null } = {}) {
  const root = new THREE.Group(); root.name = '__pistol';
  const slide = metal(mat.color.clone().lerp(new THREE.Color(0x2a2d33), 0.7), 0.3, 0.85);
  const frame = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.6 });
  mesh(new THREE.BoxGeometry(0.035, 0.04, 0.2), slide, root, [0, 0.075, 0.07]);
  mesh(new THREE.BoxGeometry(0.03, 0.03, 0.17), frame, root, [0, 0.045, 0.06]);
  mesh(new THREE.BoxGeometry(0.032, 0.11, 0.045), frame, root, [0, -0.01, -0.005], [0.25, 0, 0]);
  mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 12, Math.PI), frame, root, [0, 0.025, 0.04], [0, Math.PI / 2, Math.PI]);
  muzzle(root, 0.175, 0.075);
  if (arms) addViewArms(root, armMat || mat, 'pistol');
  return root;
}

export function buildSword(mat) {
  const root = new THREE.Group(); root.name = '__sword';
  const steel = metal(0xdfe5ec, 0.18, 0.95);
  const gold = metal(0xc9a227, 0.3, 0.9);
  const wrap = new THREE.MeshStandardMaterial({ color: mat.color.clone().multiplyScalar(0.5), roughness: 0.8 });
  // blade: a flat diamond cross-section, tapering to a point
  const bs = new THREE.Shape();
  bs.moveTo(-0.035, 0); bs.lineTo(-0.032, 0.86); bs.lineTo(0, 1.0); bs.lineTo(0.032, 0.86); bs.lineTo(0.035, 0); bs.closePath();
  const bg = new THREE.ExtrudeGeometry(bs, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.004, bevelSegments: 1 });
  bg.translate(0, 0, -0.002);
  bg.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)); // width -> Y, length -> +Z, thickness -> X
  const blade = new THREE.Mesh(bg, steel);
  blade.castShadow = true; blade.position.z = 0.1;
  root.add(blade);
  mesh(new THREE.BoxGeometry(0.03, 0.2, 0.035), gold, root, [0, 0, 0.085]); // cross guard
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.018, 10, 8), gold, root, [0, s * 0.1, 0.085]);
  mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.16, 12), wrap, root, [0, 0, -0.005], [Math.PI / 2, 0, 0]); // grip
  mesh(new THREE.SphereGeometry(0.03, 12, 10), gold, root, [0, 0, -0.1]); // pommel
  pivot(root, [0, 0, 1.08], 'Tip');
  return root;
}

// First-person arms: forearms + hands gripping the gun (for a camera-held view model).
function addViewArms(gun, mat, kind) {
  // a forearm from an off-screen elbow to the hand on the gun
  const arm = (from, to) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const d = b.clone().sub(a), len = d.length();
    const g = pivot(gun, from, 'arm');
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize());
    mesh(limb(len - 0.06, 0.05, 0.04), mat, g);
    mesh(new THREE.SphereGeometry(0.05, 14, 10), mat, g, [0, -len + 0.02, 0], null, [0.85, 1.15, 1.05]);
  };
  if (kind === 'rifle') { arm([0.12, -0.34, -0.3], [0.0, -0.05, -0.02]); arm([-0.16, -0.36, 0.05], [0, -0.02, 0.4]); }
  else { arm([0.1, -0.34, -0.28], [0, -0.04, 0]); arm([-0.14, -0.34, -0.24], [-0.02, -0.05, 0.01]); }
}

export function buildLook(look, mat, opts = {}) {
  if (look === 'mannequin') return buildMannequin(mat);
  if (look === 'rifle') return buildRifle(mat, opts);
  if (look === 'pistol') return buildPistol(mat, opts);
  if (look === 'sword') return buildSword(mat);
  if (look === 'car') return buildCar(mat);
  if (look === 'plane') return buildPlane(mat);
  return null;
}
