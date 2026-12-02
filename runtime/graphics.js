// Look of a scene: a style preset (toon, stylized, realistic) plus tone mapping, sky + image-based lighting,
// shadow quality and post-processing (bloom, ambient occlusion, anti-aliasing, colour grade, vignette).
// Lives in scene.settings.graphics. Used by Play mode, exported games and the editor viewport.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const GRAPHICS_STYLES = ['toon', 'stylized', 'realistic'];
const SKY_SCALE = 0.22;

// Every field can be overridden in settings.graphics; the style only fills the ones left out.
export const STYLE_PRESETS = {
  toon: {
    toneMapping: 'none', exposure: 1, environment: 'none', envIntensity: 0, sky: false,
    bloom: false, bloomStrength: 0.4, bloomThreshold: 0.9, bloomRadius: 0.4,
    ao: false, aoIntensity: 1, antialias: 'msaa', saturation: 1, contrast: 1, vignette: 0,
    shadows: 'soft', shadowSize: 1024, materials: 'as-is', ambientScale: 1,
  },
  stylized: {
    toneMapping: 'agx', exposure: 1.1, environment: 'room', envIntensity: 0.6, sky: false,
    bloom: true, bloomStrength: 0.35, bloomThreshold: 0.85, bloomRadius: 0.5,
    ao: false, aoIntensity: 1, antialias: 'smaa', saturation: 1.18, contrast: 1.06, vignette: 0.25,
    shadows: 'soft', shadowSize: 2048, materials: 'as-is', ambientScale: 0.7,
  },
  realistic: {
    toneMapping: 'aces', exposure: 0.82, environment: 'sky', envIntensity: 1, sky: true,
    sunElevation: 35, sunAzimuth: 140, turbidity: 6, rayleigh: 1.5,
    bloom: true, bloomStrength: 0.18, bloomThreshold: 0.95, bloomRadius: 0.35,
    ao: true, aoIntensity: 1, antialias: 'smaa', saturation: 1.02, contrast: 1.04, vignette: 0.18,
    shadows: 'soft', shadowSize: 4096, materials: 'standard', ambientScale: 0.35,
  },
};

export function resolveGraphics(g = {}) {
  const style = GRAPHICS_STYLES.includes(g.style) ? g.style : 'toon';
  return { ...STYLE_PRESETS[style], ...stripUndefined(g), style };
}
function stripUndefined(o) { const r = {}; for (const k in o) if (o[k] !== undefined && o[k] !== null && o[k] !== '') r[k] = o[k]; return r; }

const TONE = { none: THREE.NoToneMapping, linear: THREE.LinearToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, cineon: THREE.CineonToneMapping };

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, saturation: { value: 1 }, contrast: { value: 1 }, vignette: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float saturation, contrast, vignette; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      c.rgb = (c.rgb - 0.5) * contrast + 0.5;
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - vignette * smoothstep(0.25, 0.75, length(d) * 1.2);
      gl_FragColor = vec4(max(c.rgb, 0.0), c.a);
    }`,
};

export class Graphics {
  constructor(renderer) {
    this.renderer = renderer;
    this.cfg = resolveGraphics({});
    this.composer = null;
    this._envKey = '';
    this._sizeKey = '';
  }

  // Apply settings.graphics to a scene. Call again whenever the settings or the scene's objects change.
  apply(scene, camera, graphics, { keepBackground = false } = {}) {
    const cfg = this.cfg = resolveGraphics(graphics);
    this.scene = scene; this.camera = camera;
    const r = this.renderer;
    r.toneMapping = TONE[cfg.toneMapping] ?? THREE.NoToneMapping;
    r.toneMappingExposure = cfg.exposure;
    r.shadowMap.enabled = cfg.shadows !== 'off';
    r.shadowMap.type = cfg.shadows === 'hard' ? THREE.BasicShadowMap : THREE.PCFShadowMap;
    this._environment(scene, cfg, keepBackground);
    this.styleObjects(scene);
    this._post(scene, camera, cfg);
  }

  // Lights, materials and outlines follow the style. Safe to call on every scene sync (it caches originals).
  styleObjects(root) {
    const cfg = this.cfg;
    const amb = this.scene?.getObjectByName('__ambient');
    if (amb) { if (amb.userData.baseIntensity == null || amb.userData.setIntensity !== amb.intensity) amb.userData.baseIntensity = amb.intensity; amb.intensity = amb.userData.baseIntensity * cfg.ambientScale; amb.userData.setIntensity = amb.intensity; }
    const standard = cfg.materials === 'standard';
    root.traverse((o) => {
      if (o.isLight && o.castShadow && o.shadow) {
        const s = cfg.shadowSize;
        if (o.shadow.mapSize.x !== s) { o.shadow.mapSize.set(s, s); o.shadow.map?.dispose(); o.shadow.map = null; }
        o.shadow.normalBias = cfg.style === 'realistic' ? 0.02 : o.shadow.normalBias;
        o.shadow.radius = cfg.shadows === 'soft' ? 3 : 1;
      }
      if (o.userData.outline) o.visible = !standard;
      if (!o.isMesh || o.userData.outline || o.userData.noStyle) return;
      const swap = (m) => {
        if (!m) return m;
        if (standard && m.isMeshToonMaterial) {
          if (!m.userData.standard) {
            const s = new THREE.MeshStandardMaterial({ color: m.color, map: m.map, roughness: 0.6, metalness: 0, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity });
            s.userData.toon = m; m.userData.standard = s;
          }
          return m.userData.standard;
        }
        if (!standard && m.userData.toon) return m.userData.toon;
        return m;
      };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
  }

  _environment(scene, cfg, keepBackground) {
    const key = `${cfg.environment}|${cfg.sky}|${cfg.sunElevation}|${cfg.sunAzimuth}|${cfg.turbidity}|${cfg.rayleigh}`;
    if (key !== this._envKey) {
      this._envKey = key;
      this._disposeEnv();
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      if (cfg.environment === 'room') {
        this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      } else if (cfg.environment === 'sky' || cfg.sky) {
        const sky = new Sky();
        sky.scale.setScalar(1000);
        const u = sky.material.uniforms;
        u.turbidity.value = cfg.turbidity ?? 6; u.rayleigh.value = cfg.rayleigh ?? 1.5;
        u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
        const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - (cfg.sunElevation ?? 35)), THREE.MathUtils.degToRad(cfg.sunAzimuth ?? 140));
        u.sunPosition.value.copy(sun);
        this.sunDir = sun;
        const skyScene = new THREE.Scene(); skyScene.add(sky);
        // sharp sky for the background, blurred copy for lighting
        this.skyRT = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
        const cube = new THREE.CubeCamera(1, 2000, this.skyRT);
        const tm = this.renderer.toneMapping; this.renderer.toneMapping = THREE.NoToneMapping;
        cube.update(this.renderer, skyScene);
        this.renderer.toneMapping = tm;
        if (cfg.environment !== 'none') this.envTex = pmrem.fromCubemap(this.skyRT.texture).texture;
        sky.geometry.dispose(); sky.material.dispose();
      }
      pmrem.dispose();
    }
    scene.environment = cfg.environment === 'none' ? null : this.envTex || null;
    // the physical sky is HDR-bright (sun ~ x20): scale it to a normal range for lighting and the backdrop
    const skyLit = cfg.environment === 'sky';
    scene.environmentIntensity = (cfg.envIntensity ?? 1) * (skyLit ? SKY_SCALE : 1);
    scene.backgroundIntensity = 1;
    if (cfg.sky && this.skyRT && !keepBackground) {
      scene.background = this.skyRT.texture;
      scene.backgroundIntensity = (cfg.skyBrightness ?? 1) * SKY_SCALE;
      if (scene.fog) scene.fog.color.set(cfg.fogColor || '#b9cde0');
    }
  }

  _disposeEnv() { this.envTex?.dispose(); this.skyRT?.dispose(); this.envTex = null; this.skyRT = null; }

  _post(scene, camera, cfg) {
    const needs = cfg.bloom || cfg.ao || cfg.antialias === 'smaa' || cfg.antialias === 'fxaa' || cfg.saturation !== 1 || cfg.contrast !== 1 || cfg.vignette > 0;
    const key = needs ? `${cfg.bloom}|${cfg.ao}|${cfg.antialias}` : '';
    if (!needs) { this.composer?.dispose(); this.composer = null; this._postKey = ''; return; }
    if (key !== this._postKey || !this.composer) {
      this.composer?.dispose();
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: cfg.antialias === 'msaa' ? 4 : 0 });
      const c = this.composer = new EffectComposer(this.renderer, rt);
      this.renderPass = new RenderPass(scene, camera); c.addPass(this.renderPass);
      this.aoPass = cfg.ao ? new GTAOPass(scene, camera, size.x, size.y) : null;
      if (this.aoPass) c.addPass(this.aoPass);
      this.bloomPass = cfg.bloom ? new UnrealBloomPass(new THREE.Vector2(size.x, size.y), cfg.bloomStrength, cfg.bloomRadius, cfg.bloomThreshold) : null;
      if (this.bloomPass) c.addPass(this.bloomPass);
      c.addPass(new OutputPass());
      this.gradePass = new ShaderPass(GradeShader); c.addPass(this.gradePass);
      if (cfg.antialias === 'smaa') c.addPass(new SMAAPass());
      else if (cfg.antialias === 'fxaa') c.addPass(new FXAAPass());
      this._postKey = key; this._sizeKey = '';
    }
    this.renderPass.scene = scene; this.renderPass.camera = camera;
    if (this.aoPass) { this.aoPass.scene = scene; this.aoPass.camera = camera; this.aoPass.blendIntensity = cfg.aoIntensity; }
    if (this.bloomPass) { this.bloomPass.strength = cfg.bloomStrength; this.bloomPass.radius = cfg.bloomRadius; this.bloomPass.threshold = cfg.bloomThreshold; }
    const u = this.gradePass.uniforms; u.saturation.value = cfg.saturation; u.contrast.value = cfg.contrast; u.vignette.value = cfg.vignette;
  }

  setCamera(camera) {
    this.camera = camera;
    if (this.renderPass) this.renderPass.camera = camera;
    if (this.aoPass) this.aoPass.camera = camera;
  }

  render(scene = this.scene, camera = this.camera) {
    if (!this.composer) { this.renderer.render(scene, camera); return; }
    if (this.renderPass.camera !== camera || this.renderPass.scene !== scene) { this.renderPass.camera = camera; this.renderPass.scene = scene; if (this.aoPass) { this.aoPass.camera = camera; this.aoPass.scene = scene; } }
    const size = this.renderer.getSize(new THREE.Vector2());
    const key = `${size.x}x${size.y}@${this.renderer.getPixelRatio()}`;
    if (key !== this._sizeKey) { this._sizeKey = key; this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(size.x, size.y); }
    this.composer.render();
  }

  dispose() {
    this.composer?.dispose(); this.composer = null; this._postKey = '';
    this._disposeEnv(); this._envKey = '';
    this.renderer.toneMapping = THREE.NoToneMapping;
  }
}
