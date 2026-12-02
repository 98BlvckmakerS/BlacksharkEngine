// Shader-driven VFX layers: the "mesh" half of ability effects (slashes, shockwaves, magic circles, beams,
// pillars, energy spheres, swirls, impact stars, lightning, trails, light flashes and camera shake).
// They live next to particle emitters in a .vfx.json file: { duration, loop, emitters: [...], layers: [...] }.
import * as THREE from 'three';

const DEG = Math.PI / 180;

// Every layer has these. Type-specific values are listed in LAYER_TYPES[type].params.
export const LAYER_DEFAULTS = {
  type: 'slash', name: '', enabled: true,
  delay: 0,                  // seconds into the effect before it starts
  life: 0.5,                 // seconds it lasts
  position: [0, 0, 0],       // offset from the effect's origin
  rotation: [0, 0, 0],       // degrees
  randomRotation: [0, 0, 0], // ± degrees picked each time it plays
  spin: 0,                   // degrees per second around its own Y axis
  scale: [1, 1],             // size at start → end
  ease: 'out',               // 'linear' | 'out' | 'in' | 'inout' | 'punch'
  color: '#ffffff',          // core / bright colour
  color2: '#3fa9ff',         // edge / glow colour
  intensity: 2,              // brightness (above 1 glows with bloom)
  opacity: 1,
  fadeIn: 0.05, fadeOut: 0.4, // parts of the life spent fading
  blending: 'additive',      // 'additive' | 'normal'
  noise: 0.5,                // 0 = clean, 1 = very broken up / wispy
  noiseScale: 1,
  scroll: [0, 1],            // noise scroll speed (u, v)
};

export const LAYER_TYPES = {
  slash: { label: 'Slash arc', desc: 'A sword / claw swing: a crescent that sweeps around and dissolves.', params: { radius: 1.6, width: 0.7, arc: 200, tail: 0.8, sweep: 0.4 } },
  ring: { label: 'Shockwave ring', desc: 'A flat ring that expands and thins out (use scale 0.2 → 3).', params: { radius: 1, width: 0.35 } },
  circle: { label: 'Magic circle', desc: 'A rune circle with a star polygon that draws itself and turns.', params: { radius: 1.6, sides: 3, runes: 18, reveal: 0.3 } },
  beam: { label: 'Beam', desc: 'A laser / energy beam forward (+Z) that shoots out to its length.', params: { radius: 0.35, length: 10, grow: 0.12, sharpness: 1.5 } },
  pillar: { label: 'Pillar', desc: 'A column of light going up (heal, teleport, power-up).', params: { radius: 0.8, height: 4 } },
  sphere: { label: 'Energy sphere', desc: 'A glowing shell (shield, orb, explosion dome).', params: { radius: 1, rim: 2.5, hemisphere: false } },
  swirl: { label: 'Swirl / tornado', desc: 'A twisting cone of wind or energy.', params: { radius: 0.6, radiusTop: 1.5, height: 2.5, twist: 2 } },
  flash: { label: 'Impact star', desc: 'A camera-facing spiky flash (hits, muzzle flashes).', params: { size: 2, spikes: 8, sharpness: 6, core: 0.15 } },
  lightning: { label: 'Lightning', desc: 'Jagged bolts from the origin to a point, flickering.', params: { to: [0, 8, 0], width: 0.25, jag: 0.6, segments: 18, branches: 3, rate: 24, bolts: 2 } },
  trail: { label: 'Trail', desc: 'A ribbon that follows the effect as it moves (weapon trails, dashes).', params: { width: 1, points: 24, axis: [0, 1, 0] } },
  light: { label: 'Light flash', desc: 'A real point light that lights up the scene around the effect.', params: { range: 10 } },
  shake: { label: 'Camera shake', desc: 'Shakes the camera when it starts (game.vfx only).', params: { amount: 0.3 } },
};

export function layerDefaults(type) {
  return { ...JSON.parse(JSON.stringify(LAYER_DEFAULTS)), ...JSON.parse(JSON.stringify(LAYER_TYPES[type]?.params || {})), type };
}

// ---------- GLSL ----------
const NOISE = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float pnoise(vec2 p, float per){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  float x0 = mod(i.x, per), x1 = mod(i.x + 1., per);
  return mix(mix(h21(vec2(x0, i.y)), h21(vec2(x1, i.y)), f.x), mix(h21(vec2(x0, i.y + 1.)), h21(vec2(x1, i.y + 1.)), f.x), f.y); }
float fbm(vec2 p, float per){ float v = 0., a = .5; for (int i = 0; i < 4; i++){ v += a * pnoise(p, per); p *= 2.; per *= 2.; a *= .5; } return v; }
`;
const VERT = `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const HEAD = `
uniform float uTime, uP, uAlpha, uIntensity, uNoise, uNoiseScale, uSeed, uA, uB, uC, uD;
uniform vec3 uColor, uColor2; uniform vec2 uScroll;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
${NOISE}
float facing(){ return abs(dot(normalize(vN), normalize(vV))); }
`;
const TAIL = `
  gl_FragColor = vec4(col * uIntensity, clamp(a, 0., 1.) * uAlpha);
  if (gl_FragColor.a < 0.003) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const FRAG = {
  // u along the arc (0 start → 1 end), v across (0 inner → 1 outer). uA tail, uB sweep part of life.
  slash: `void main(){
  float u = vUv.x, v = vUv.y;
  float head = clamp(uP / max(uB, .01), 0., 1.) * (1. + uA);
  float d = head - u;
  if (d < 0. || d > uA) discard;
  float k = 1. - d / uA;                       // 1 at the head, 0 at the end of the tail
  float thick = mix(.12, 1., pow(k, .6));
  float vv = (v - (1. - thick)) / thick;
  if (vv < 0.) discard;
  float prof = pow(vv, 1.6) * smoothstep(1., .9, vv);
  float streak = .65 + .35 * pnoise(vec2(u * 4., v * 30. + uSeed * 7.), 1e4);
  float dis = smoothstep(uB, 1., uP) * 1.1 + uNoise * .25;
  float n = fbm(vec2(u * 7. - uTime * uScroll.x, v * 2. - uTime * uScroll.y) * uNoiseScale + uSeed, 1e4);
  float erode = smoothstep(dis - .12, dis + .12, n + k * .25);
  float a = prof * streak * erode * smoothstep(0., .06, u) * mix(.4, 1., k);
  float core = smoothstep(.72, .96, vv) * k;
  vec3 col = mix(uColor2, uColor, smoothstep(.35, .95, vv)) + core * .35;
  ${TAIL}`,
  // flat ring band, v across (0 inner → 1 outer). Gets thinner over its life.
  ring: `void main(){
  float v = vUv.y, u = vUv.x;
  float thick = mix(1., .18, uP);
  float vv = (v - (1. - thick)) / thick;
  if (vv < 0.) discard;
  float prof = pow(vv, 2.2) * smoothstep(1., .82, vv);
  float n = fbm(vec2(u * 24. + uSeed, v * 3. - uTime * uScroll.y) * uNoiseScale, 24. * uNoiseScale);
  float a = prof * mix(1., n * 1.8, uNoise);
  vec3 col = mix(uColor2, uColor, smoothstep(.55, .97, vv)) + smoothstep(.85, .98, vv) * .25;
  ${TAIL}`,
  // plane, centre at uv .5. uA sides of the star polygon, uB rune count, uC reveal part of life.
  circle: `
float ringL(float r, float R, float w){ return smoothstep(w, 0., abs(r - R)); }
float polyL(vec2 p, float n, float rot, float R, float w){
  float an = 6.2832 / n; float a = atan(p.y, p.x) + rot;
  float b = mod(a, an) - an * .5;
  float d = length(p) * cos(b) - R * cos(an * .5);
  return smoothstep(w, 0., abs(d)) * step(length(p), R + w);
}
float pattern(vec2 p, float w, float t){
  float r = length(p);
  float m = ringL(r, .97, w * 1.3) + ringL(r, .91, w) + ringL(r, .64, w) + ringL(r, .585, w * .8) + ringL(r, .2, w * .8);
  float a1 = atan(p.y, p.x) / 6.2832 + .5;
  float tk = fract((a1 - t * .02) * 96.);
  m += step(.915, r) * step(r, .965) * smoothstep(.45, .5, tk) * smoothstep(.75, .7, tk) * .9;
  float a2 = fract(a1 + t * .03);
  float cellA = a2 * uB, seg = floor(cellA), cell = fract(cellA);
  float rr = (r - .66) / .23;
  if (rr > 0. && rr < 1. && cell > .14 && cell < .86) {
    vec2 g = floor(vec2(cell * 3., rr * 3.));
    float on = step(.45, h21(vec2(seg * 3. + g.x, g.y + uSeed)));
    vec2 f = fract(vec2(cell * 3., rr * 3.));
    float stroke = max(smoothstep(.22, .1, abs(f.x - .5)), smoothstep(.22, .1, abs(f.y - .5)));
    m += on * stroke * .85;
  }
  m += polyL(p, uA, t * .25, .585, w) + polyL(p, uA, t * .25 + 3.14159 / uA, .585, w);
  m += polyL(p, uA * 2., -t * .4, .2, w * .8) * .6;
  return m;
}
void main(){
  vec2 p = (vUv - .5) * 2.;
  float r = length(p);
  if (r > 1.02) discard;
  float rev = clamp(uP / max(uC, .01), 0., 1.);
  float ang = fract(atan(p.y, p.x) / 6.2832 + .75);
  float shown = smoothstep(rev, rev - .02, ang) + step(1., rev);
  float m = pattern(p, .012, uTime) * min(shown, 1.);
  float glow = pattern(p, .055, uTime) * .28 * min(shown, 1.);
  float fill = smoothstep(1., .2, r) * .08 + exp(-r * 5.) * .25;
  float n = fbm(p * 3. * uNoiseScale + uTime * .3, 1e4);
  float a = (min(m, 1.6) + glow + fill) * mix(1., .55 + n * .9, uNoise);
  vec3 col = mix(uColor2, uColor, clamp(m - .3, 0., 1.)) + clamp(m - .9, 0., 1.) * .3;
  ${TAIL}`,
  // cylinder along +Z, v along the length. uA grow part of life, uB core sharpness.
  beam: `void main(){
  float len = clamp(uP / max(uA, .01), 0., 1.);
  if (vUv.y > len) discard;
  float f = facing();
  float core = pow(f, uB);
  float n = fbm(vec2(vUv.x * 4., vUv.y * 6. * uNoiseScale - uTime * uScroll.y * 3.) + uSeed, 4.);
  float a = core * mix(1., .3 + n * 1.4, uNoise);
  a *= smoothstep(len, len - .02, vUv.y) * smoothstep(0., .02, vUv.y);
  vec3 col = mix(uColor2, uColor, pow(f, uB * 3.)) + smoothstep(.93, 1., f) * .35;
  ${TAIL}`,
  // open cylinder going up, v = height.
  pillar: `void main(){
  float h = vUv.y;
  float f = facing();
  float rim = 1. - f;
  float n = fbm(vec2(vUv.x * 8., h * 2.5 - uTime * uScroll.y) * uNoiseScale + uSeed, 8. * uNoiseScale);
  float streak = pow(n, 2.) * 2.6;
  float a = (.18 + rim * rim * 1.2) * pow(1. - h, 1.4) * mix(1., streak, uNoise) * smoothstep(0., .04, h);
  vec3 col = mix(uColor2, uColor, rim * .6 + (1. - h) * .4);
  ${TAIL}`,
  // sphere: glowing rim. uA rim power.
  sphere: `void main(){
  float f = facing();
  float rim = pow(1. - f, uA);
  float n = fbm(vec2(vUv.x * 8., vUv.y * 4. - uTime * uScroll.y) * uNoiseScale + uSeed, 8. * uNoiseScale);
  float a = (rim + .06) * mix(1., .4 + n * 1.3, uNoise);
  vec3 col = mix(uColor2, uColor, rim);
  ${TAIL}`,
  // open cone, v = height. uA twist.
  swirl: `void main(){
  float h = vUv.y;
  float s = fbm(vec2(vUv.x * 3. + h * uA - uTime * uScroll.x, h * 1.5 - uTime * uScroll.y) * uNoiseScale + uSeed, 3. * uNoiseScale);
  float bands = smoothstep(.42, .72, s);
  float f = facing();
  float a = bands * sin(3.14159 * h) * (.45 + (1. - f) * .7);
  vec3 col = mix(uColor2, uColor, bands);
  ${TAIL}`,
  // billboard. uA spikes, uB sharpness, uC core size.
  flash: `void main(){
  vec2 p = (vUv - .5) * 2.;
  float r = length(p);
  float an = atan(p.y, p.x) + uSeed * 6.2832;
  float idx = floor(an / 6.2832 * uA + .5);
  float len = .55 + .45 * h21(vec2(idx, uSeed * 9.));
  float R = mix(uC, len, pow(abs(cos(an * uA * .5)), uB));
  float star = smoothstep(R, R * .8, r);
  float glow = exp(-r * 3.2) * .7;
  float core = smoothstep(uC * 1.4, 0., r);
  float a = max(star, glow);
  vec3 col = mix(uColor2, uColor, star * smoothstep(.9, .2, r)) + core * .6;
  ${TAIL}`,
  // ribbon, v across. uA flicker.
  lightning: `void main(){
  float d = abs(vUv.y - .5) * 2.;
  float core = exp(-d * d * 30.);
  float glow = exp(-d * 3.5) * .55;
  float fl = .55 + .45 * step(.35, h21(vec2(floor(uTime * 28.), uSeed)));
  float a = (core + glow) * fl * smoothstep(0., .04, vUv.x) * smoothstep(1., .96, vUv.x);
  vec3 col = mix(uColor2, uColor, core) + core * .4;
  ${TAIL}`,
  // ribbon, u = age (0 newest → 1 oldest), v across.
  trail: `void main(){
  float age = vUv.x;
  float d = abs(vUv.y - .5) * 2.;
  float n = fbm(vec2(age * 6. - uTime * uScroll.x * 2., vUv.y * 2.) * uNoiseScale + uSeed, 1e4);
  float a = pow(1. - age, 1.6) * smoothstep(1., .3, d) * mix(1., .4 + n * 1.3, uNoise);
  vec3 col = mix(uColor2, uColor, smoothstep(.8, 0., d) * (1. - age));
  ${TAIL}`,
};

// ---------- geometry ----------
// a flat band in the XZ plane: u around (0 → arc), v across (inner → outer)
function bandGeometry(r0, r1, arc, seg = 64) {
  const pos = [], uvs = [], nor = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg, a = -arc / 2 + u * arc;
    for (let j = 0; j <= 1; j++) {
      const r = j ? r1 : r0;
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r); uvs.push(u, j); nor.push(0, 1, 0);
    }
  }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function ribbonGeometry(maxPts) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const idx = [];
  for (let i = 0; i < maxPts - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  g.setIndex(idx);
  g.setDrawRange(0, 0);
  return g;
}

const EASE = {
  linear: (t) => t,
  out: (t) => 1 - (1 - t) ** 3,
  in: (t) => t * t * t,
  inout: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  punch: (t) => (t < 0.15 ? t / 0.15 * 1.15 : 1.15 - 0.15 * Math.min(1, (t - 0.15) / 0.3)),
};
const lin = (hex) => new THREE.Color(hex || '#ffffff');
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion();

export class VfxLayer {
  constructor(cfg, sys) {
    this.cfg = { ...LAYER_DEFAULTS, ...(LAYER_TYPES[cfg.type]?.params || {}), ...cfg };
    this.sys = sys;
    this.object = new THREE.Group();
    this.object.name = '__vfx_layer';
    this.object.visible = false;
    this.seed = Math.random();
    this.cycle = -1;
    this.fired = false;
    this._build();
  }
  get end() { return (+this.cfg.delay || 0) + (+this.cfg.life || 0); }

  _material() {
    const c = this.cfg;
    this.uniforms = {
      uTime: { value: 0 }, uP: { value: 0 }, uAlpha: { value: 1 }, uIntensity: { value: c.intensity }, uNoise: { value: c.noise }, uNoiseScale: { value: c.noiseScale || 1 },
      uSeed: { value: this.seed }, uA: { value: 0 }, uB: { value: 0 }, uC: { value: 0 }, uD: { value: 0 },
      uColor: { value: lin(c.color) }, uColor2: { value: lin(c.color2) }, uScroll: { value: new THREE.Vector2(...(c.scroll || [0, 1])) },
    };
    return new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: HEAD + FRAG[c.type],
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: c.blending === 'normal' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
  }

  _build() {
    const c = this.cfg, t = c.type, U = () => this.uniforms;
    const root = this.object;
    root.position.set(...(c.position || [0, 0, 0]));
    this.baseRot = new THREE.Euler(...(c.rotation || [0, 0, 0]).map((d) => d * DEG));
    this.inner = new THREE.Group(); root.add(this.inner);
    let geo = null;
    if (t === 'slash') { geo = bandGeometry(Math.max(0.01, c.radius - c.width), c.radius, (c.arc || 180) * DEG); }
    else if (t === 'ring') { geo = bandGeometry(Math.max(0.01, c.radius - c.width), c.radius, Math.PI * 2, 96); }
    else if (t === 'circle') { geo = new THREE.PlaneGeometry(c.radius * 2, c.radius * 2); geo.rotateX(-Math.PI / 2); }
    else if (t === 'beam') { geo = new THREE.CylinderGeometry(c.radius, c.radius, c.length, 28, 24, true); geo.translate(0, c.length / 2, 0); geo.rotateX(Math.PI / 2); }
    else if (t === 'pillar') { geo = new THREE.CylinderGeometry(c.radius, c.radius * 1.05, c.height, 40, 12, true); geo.translate(0, c.height / 2, 0); }
    else if (t === 'sphere') { geo = new THREE.SphereGeometry(c.radius, 40, 24, 0, Math.PI * 2, 0, c.hemisphere ? Math.PI / 2 : Math.PI); }
    else if (t === 'swirl') { geo = new THREE.CylinderGeometry(c.radiusTop, c.radius, c.height, 40, 16, true); geo.translate(0, c.height / 2, 0); }
    else if (t === 'flash') { geo = new THREE.PlaneGeometry(c.size, c.size); }
    else if (t === 'lightning') {
      this.maxPts = (Math.max(2, c.segments | 0) + 1);
      this.bolts = [];
      const n = Math.max(1, c.bolts | 0) + Math.max(0, c.branches | 0);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 2; k++) { // two crossed ribbons so it reads from every angle
          const m = new THREE.Mesh(ribbonGeometry(this.maxPts), this.mat ||= this._material());
          m.frustumCulled = false; this.inner.add(m); this.bolts.push({ mesh: m, cross: k, branch: i >= Math.max(1, c.bolts | 0) });
        }
      }
      this.nextBolt = 0;
    } else if (t === 'trail') {
      this.maxPts = Math.max(3, c.points | 0);
      this.hist = [];
      this.mesh = new THREE.Mesh(ribbonGeometry(this.maxPts), this._material());
      this.mesh.frustumCulled = false;
      this.mesh.onBeforeRender = () => { this.mesh.matrixWorld.identity(); };
      root.add(this.mesh);
      this.object.visible = true;
    } else if (t === 'light') {
      this.light = new THREE.PointLight(lin(c.color2 || c.color), 0, c.range || 10, 2);
      this.inner.add(this.light);
    }
    if (geo) {
      this.mesh = new THREE.Mesh(geo, this._material());
      this.mesh.frustumCulled = false;
      this.inner.add(this.mesh);
      if (t === 'flash') {
        const m = this.mesh;
        m.onBeforeRender = (r, s, cam) => { m.parent.getWorldQuaternion(tmpQ).invert(); m.quaternion.copy(tmpQ).multiply(cam.quaternion); m.updateMatrixWorld(); m.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, m.matrixWorld); m.normalMatrix.getNormalMatrix(m.modelViewMatrix); };
      }
    }
    if (this.uniforms) {
      const u = U();
      if (t === 'slash') { u.uA.value = c.tail; u.uB.value = c.sweep; }
      if (t === 'circle') { u.uA.value = Math.max(2, c.sides); u.uB.value = Math.max(4, Math.round(c.runes)); u.uC.value = c.reveal; }
      if (t === 'beam') { u.uA.value = c.grow; u.uB.value = c.sharpness; }
      if (t === 'sphere') u.uA.value = c.rim;
      if (t === 'swirl') u.uA.value = c.twist;
      if (t === 'flash') { u.uA.value = Math.max(2, c.spikes); u.uB.value = c.sharpness; u.uC.value = c.core; }
    }
  }

  _restartCycle() {
    const c = this.cfg;
    this.seed = Math.random();
    if (this.uniforms) this.uniforms.uSeed.value = this.seed;
    const rr = c.randomRotation || [0, 0, 0];
    const e = new THREE.Euler(this.baseRot.x + (Math.random() * 2 - 1) * rr[0] * DEG, this.baseRot.y + (Math.random() * 2 - 1) * rr[1] * DEG, this.baseRot.z + (Math.random() * 2 - 1) * rr[2] * DEG);
    this.object.quaternion.setFromEuler(e);
    this.inner.rotation.set(0, 0, 0);
    this.fired = false;
    if (this.cfg.type === 'lightning') this.nextBolt = 0;
  }

  // local: seconds since this layer's cycle started (can be < 0); cycleIndex changes when the effect loops
  update(dt, local, cycleIndex, active, globalTime = local) {
    const c = this.cfg;
    if (c.enabled === false) { this.object.visible = false; return; }
    if (c.type === 'trail') return this._trail(dt, active);
    if (!active) { this.object.visible = false; if (this.light) this.light.intensity = 0; return; }
    if (cycleIndex !== this.cycle) { this.cycle = cycleIndex; this._restartCycle(); }
    const life = Math.max(0.01, +c.life || 0.5);
    const p = local / life;
    const on = active && local >= 0 && p <= 1;
    this.object.visible = on;
    if (!on) { if (this.light) this.light.intensity = 0; return; }
    const ease = EASE[c.ease] || EASE.out;
    const sc = c.scale || [1, 1];
    const s = sc[0] + (sc[1] - sc[0]) * ease(Math.min(1, p));
    this.inner.scale.setScalar(Math.max(1e-4, s));
    if (c.spin) this.inner.rotation.y += c.spin * DEG * dt;
    const fi = +c.fadeIn || 0, fo = +c.fadeOut || 0;
    let env = (fi > 0 ? Math.min(1, p / fi) : 1) * (fo > 0 ? Math.min(1, (1 - p) / fo) : 1);
    env = Math.max(0, env) * (c.opacity ?? 1);
    if (c.type === 'shake') { if (!this.fired) { this.fired = true; this.sys?.onShake?.(c.amount ?? 0.3, life); } return; }
    if (c.type === 'light') { this.light.intensity = (c.intensity ?? 2) * 25 * env; return; }
    const u = this.uniforms;
    u.uTime.value = this.sys?.loop ? globalTime - (+c.delay || 0) : local; u.uP.value = Math.min(1, p); u.uAlpha.value = env;
    if (c.type === 'lightning') this._lightning(local);
  }

  _lightning(t) {
    const c = this.cfg;
    if (t < this.nextBolt) return;
    this.nextBolt = t + 1 / Math.max(1, c.rate || 20);
    const to = tmpV.set(...(c.to || [0, 8, 0]));
    const len = to.length() || 1;
    const dir = to.clone().normalize();
    const side = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const a1 = new THREE.Vector3().crossVectors(dir, side).normalize(), a2 = new THREE.Vector3().crossVectors(dir, a1).normalize();
    const segs = Math.max(2, c.segments | 0);
    const mainPaths = [];
    const path = (from, toP, n, jag) => {
      const pts = [];
      const d = toP.clone().sub(from);
      const L = d.length();
      for (let i = 0; i <= n; i++) {
        const f = i / n, envl = Math.sin(Math.PI * f);
        const off = (Math.random() * 2 - 1) * jag * L * 0.12 * envl, off2 = (Math.random() * 2 - 1) * jag * L * 0.12 * envl;
        pts.push(from.clone().addScaledVector(d, f).addScaledVector(a1, off).addScaledVector(a2, off2));
      }
      return pts;
    };
    for (const b of this.bolts) b.pts = null;
    const mains = this.bolts.filter((b) => !b.branch);
    const branches = this.bolts.filter((b) => b.branch);
    for (let i = 0; i < mains.length; i += 2) { const p = path(new THREE.Vector3(), to.clone(), segs, c.jag); mains[i].pts = p; if (mains[i + 1]) mains[i + 1].pts = p; mainPaths.push(p); }
    for (let i = 0; i < branches.length; i += 2) {
      const src = mainPaths[0];
      const at = src[1 + Math.floor(Math.random() * (src.length - 3))];
      const end = at.clone().addScaledVector(dir, len * (0.1 + Math.random() * 0.25)).addScaledVector(a1, (Math.random() * 2 - 1) * len * 0.3).addScaledVector(a2, (Math.random() * 2 - 1) * len * 0.3);
      const p = path(at, end, Math.max(3, segs >> 2), c.jag * 1.2);
      branches[i].pts = p; if (branches[i + 1]) branches[i + 1].pts = p;
    }
    for (const b of this.bolts) {
      const g = b.mesh.geometry, P = g.attributes.position.array, UV = g.attributes.uv.array;
      const pts = b.pts || [];
      const w = c.width * (b.branch ? 0.55 : 1) / 2;
      const ax = b.cross ? a2 : a1;
      pts.forEach((pt, i) => {
        const f = i / Math.max(1, pts.length - 1), ww = w * (b.branch ? 1 - f * 0.8 : 1);
        P.set([pt.x + ax.x * ww, pt.y + ax.y * ww, pt.z + ax.z * ww, pt.x - ax.x * ww, pt.y - ax.y * ww, pt.z - ax.z * ww], i * 6);
        UV.set([f, 0, f, 1], i * 4);
      });
      g.attributes.position.needsUpdate = true; g.attributes.uv.needsUpdate = true;
      g.setDrawRange(0, Math.max(0, pts.length - 1) * 6);
    }
  }

  _trail(dt, active) {
    const c = this.cfg, u = this.uniforms;
    this.object.visible = true;
    this.object.updateWorldMatrix(true, false);
    const pos = this.object.getWorldPosition(tmpV).clone();
    const axis = tmpV2.set(...(c.axis || [0, 1, 0])).applyQuaternion(this.object.getWorldQuaternion(tmpQ)).normalize().multiplyScalar((c.width || 1) / 2);
    const h = this.hist;
    if (active) {
      if (!h.length || h[0].p.distanceToSquared(pos) > 1e-5) h.unshift({ p: pos, a: axis.clone() });
      else h[0].a.copy(axis);
    } else if (h.length) h.pop();
    if (h.length > this.maxPts) h.length = this.maxPts;
    u.uTime.value += dt; u.uAlpha.value = c.opacity ?? 1;
    const g = this.mesh.geometry, P = g.attributes.position.array, UV = g.attributes.uv.array;
    h.forEach((e, i) => {
      const f = i / Math.max(1, this.maxPts - 1);
      P.set([e.p.x + e.a.x, e.p.y + e.a.y, e.p.z + e.a.z, e.p.x - e.a.x, e.p.y - e.a.y, e.p.z - e.a.z], i * 6);
      UV.set([f, 0, f, 1], i * 4);
    });
    g.attributes.position.needsUpdate = true; g.attributes.uv.needsUpdate = true;
    g.setDrawRange(0, Math.max(0, h.length - 1) * 6);
  }

  dispose() {
    this.object.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
    this.mat?.dispose(); this.mesh?.material?.dispose();
    this.light?.dispose?.();
    this.object.removeFromParent();
  }
}
