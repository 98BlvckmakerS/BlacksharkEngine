// VFX: particle effects made of one or more emitters (like Unity's Particle System / Unreal's Niagara emitters).
// Effects are files (*.vfx.json) used by "vfx" objects or spawned from scripts with game.vfx(path, { position }).
//
// File format (see docs/FORMAT.md):
// { format: "blackshark-vfx", version: 1, duration: 2, loop: true, emitters: [ { ...EMITTER_DEFAULTS } ] }

import * as THREE from 'three';

import { VfxLayer, LAYER_TYPES, LAYER_DEFAULTS, layerDefaults } from './vfx-layers.js';
export { LAYER_TYPES, LAYER_DEFAULTS, layerDefaults };
const DEG = Math.PI / 180;
export const VFX_TEXTURES = ['soft', 'spark', 'smoke', 'star', 'ring', 'square', 'streak', 'flare'];
export const VFX_SHAPES = ['point', 'sphere', 'hemisphere', 'cone', 'circle', 'ring', 'box'];

export const EMITTER_DEFAULTS = {
  name: 'Emitter', enabled: true,
  maxParticles: 300,          // hard cap
  rate: 30,                   // particles per second
  bursts: [],                 // [{ time: seconds into the cycle, count }]
  delay: 0,                   // seconds before this emitter starts
  lifetime: [0.8, 1.4],       // seconds [min, max]
  speed: [1, 2],              // start speed [min, max]
  shape: 'cone', radius: 0.2, angle: 25, box: [1, 1, 1],
  direction: [0, 1, 0],       // main direction (cone axis / point direction)
  gravity: 0,                 // acceleration on Y (negative falls, positive rises)
  drag: 0,                    // slows particles down (0 = none, 3 = a lot)
  noise: 0,                   // random swirling
  size: [0.3, 0.05],          // world size [at birth, at death]
  sizeRandom: 0.2,            // ± fraction
  colorStart: '#ffffff', colorEnd: '#ffffff', palette: [], // palette: random fixed color per particle
  alphaStart: 1, alphaEnd: 0, fadeIn: 0.1, // fadeIn: fraction of life spent fading in
  texture: 'soft',            // built-in name or a project image path
  blending: 'additive',       // additive (glowing) or normal (smoke, dust)
  spin: [-90, 90],            // degrees per second [min, max]
  randomRotation: true,
  worldSpace: true,           // particles stay where they were born when the object moves
};

const E = (o) => ({ ...EMITTER_DEFAULTS, ...o });
const L = (type, o) => ({ type, ...o });
export const VFX_PRESETS = {
  fire: { duration: 2, loop: true, emitters: [
    E({ name: 'Flames', rate: 70, lifetime: [0.5, 1], speed: [0.6, 1.4], shape: 'cone', radius: 0.25, angle: 10, gravity: 2, size: [0.6, 0.1], sizeRandom: 0.3, colorStart: '#ffc04a', colorEnd: '#ff2a0a', alphaStart: 0.55, fadeIn: 0.15, texture: 'soft' }),
    E({ name: 'Embers', rate: 10, lifetime: [1, 2], speed: [1.2, 2.6], shape: 'cone', radius: 0.2, angle: 25, gravity: 0.6, noise: 2, size: [0.08, 0.02], colorStart: '#ffcc66', colorEnd: '#ff4500', texture: 'spark', spin: [0, 0] }),
    E({ name: 'Smoke', rate: 9, lifetime: [1.6, 2.6], speed: [0.6, 1.1], shape: 'cone', radius: 0.2, angle: 12, gravity: 0.5, noise: 0.6, size: [0.5, 1.8], colorStart: '#5a5650', colorEnd: '#2a2826', alphaStart: 0.35, fadeIn: 0.3, texture: 'smoke', blending: 'normal', delay: 0.3 }),
  ] },
  smoke: { duration: 3, loop: true, emitters: [
    E({ name: 'Smoke', rate: 14, lifetime: [2.5, 4], speed: [0.4, 0.9], shape: 'cone', radius: 0.3, angle: 15, gravity: 0.3, noise: 0.5, size: [0.6, 2.4], colorStart: '#8a8a8a', colorEnd: '#3d3d3d', alphaStart: 0.45, fadeIn: 0.25, texture: 'smoke', blending: 'normal' }),
  ] },
  sparks: { duration: 1.2, loop: true, emitters: [
    E({ name: 'Sparks', rate: 0, bursts: [{ time: 0, count: 45 }], lifetime: [0.35, 0.9], speed: [3, 7], shape: 'hemisphere', radius: 0.05, gravity: -9, drag: 1.2, size: [0.13, 0.02], sizeRandom: 0.4, colorStart: '#fff6c0', colorEnd: '#ff7a00', alphaStart: 1, fadeIn: 0, texture: 'spark', spin: [0, 0], randomRotation: false }),
  ] },
  explosion: { duration: 1.5, loop: false, emitters: [
    E({ name: 'Flash', rate: 0, bursts: [{ time: 0, count: 1 }], lifetime: [0.18, 0.18], speed: [0, 0], shape: 'point', size: [3.2, 4.5], sizeRandom: 0, colorStart: '#fff3c4', colorEnd: '#ffb347', fadeIn: 0, texture: 'flare' }),
    E({ name: 'Fireball', rate: 0, bursts: [{ time: 0, count: 32 }], lifetime: [0.4, 0.85], speed: [1, 3.5], shape: 'sphere', radius: 0.3, drag: 2.5, gravity: 1, size: [1.1, 2.1], colorStart: '#ffdd77', colorEnd: '#ff2200', fadeIn: 0.05, texture: 'soft' }),
    E({ name: 'Sparks', rate: 0, bursts: [{ time: 0, count: 60 }], lifetime: [0.4, 1.2], speed: [5, 11], shape: 'sphere', radius: 0.2, gravity: -9, drag: 1, size: [0.14, 0.02], colorStart: '#fff4b0', colorEnd: '#ff6a00', fadeIn: 0, texture: 'spark', spin: [0, 0] }),
    E({ name: 'Smoke', rate: 0, bursts: [{ time: 0.08, count: 18 }], lifetime: [1.2, 2.2], speed: [0.8, 2], shape: 'sphere', radius: 0.4, drag: 1.6, gravity: 0.6, noise: 0.5, size: [1, 2.8], colorStart: '#4a4440', colorEnd: '#1e1c1b', alphaStart: 0.6, fadeIn: 0.1, texture: 'smoke', blending: 'normal' }),
  ], layers: [
    L('flash', { name: 'Flash star', life: 0.2, size: 5, spikes: 11, sharpness: 5, color: '#ffffff', color2: '#ff9a2e', intensity: 1.86, ease: 'punch', fadeIn: 0 }),
    L('sphere', { name: 'Blast', life: 0.35, radius: 1, rim: 1.5, scale: [0.3, 2.6], color: '#fff2c4', color2: '#ff5a00', intensity: 1.24, noise: 0.6, fadeIn: 0, fadeOut: 0.7 }),
    L('ring', { name: 'Shock ring', life: 0.6, radius: 1, width: 0.4, scale: [0.3, 5], color: '#ffffff', color2: '#ff8a1f', intensity: 1.49, noise: 0.5, fadeIn: 0 }),
    L('light', { name: 'Light', life: 0.4, position: [0, 1, 0], range: 14, color2: '#ff9a3a', intensity: 4, fadeIn: 0, fadeOut: 1 }),
    L('shake', { name: 'Shake', life: 0.4, amount: 0.5 }),
  ] },
  magic: { duration: 2, loop: true, emitters: [
    E({ name: 'Swirl', rate: 45, lifetime: [0.8, 1.6], speed: [0.2, 0.6], shape: 'ring', radius: 0.8, direction: [0, 1, 0], gravity: 0.8, noise: 1.2, size: [0.28, 0], colorStart: '#b48cff', colorEnd: '#36e3ff', fadeIn: 0.2, texture: 'star', spin: [-180, 180] }),
    E({ name: 'Glow', rate: 6, lifetime: [0.8, 1.2], speed: [0, 0.1], shape: 'point', size: [1.6, 2], sizeRandom: 0.1, colorStart: '#6d4bff', colorEnd: '#1fb8ff', alphaStart: 0.35, fadeIn: 0.4, texture: 'soft', spin: [0, 0] }),
  ] },
  heal: { duration: 2, loop: true, emitters: [
    E({ name: 'Rise', rate: 25, lifetime: [1, 1.6], speed: [0.6, 1.2], shape: 'circle', radius: 0.6, direction: [0, 1, 0], noise: 0.4, size: [0.22, 0.05], colorStart: '#b6ff9a', colorEnd: '#2fe06a', fadeIn: 0.2, texture: 'star' }),
  ] },
  coinSparkle: { duration: 1, loop: true, emitters: [
    E({ name: 'Twinkle', rate: 10, lifetime: [0.4, 0.8], speed: [0, 0.3], shape: 'sphere', radius: 0.5, size: [0.35, 0], colorStart: '#fff9c4', colorEnd: '#ffc800', fadeIn: 0.3, texture: 'star', spin: [-120, 120] }),
  ] },
  dust: { duration: 1, loop: false, emitters: [
    E({ name: 'Puff', rate: 0, bursts: [{ time: 0, count: 14 }], lifetime: [0.6, 1.1], speed: [0.6, 1.6], shape: 'circle', radius: 0.25, direction: [0, 0.3, 0], drag: 2.5, gravity: 0.3, size: [0.3, 0.9], colorStart: '#cdbb92', colorEnd: '#a8956c', alphaStart: 0.6, fadeIn: 0.05, texture: 'smoke', blending: 'normal' }),
  ] },
  rain: { duration: 1, loop: true, emitters: [
    E({ name: 'Rain', maxParticles: 1200, rate: 600, lifetime: [0.9, 1.1], speed: [16, 20], shape: 'box', box: [24, 0, 24], direction: [0, -1, 0], size: [0.22, 0.22], sizeRandom: 0.2, colorStart: '#b9d4ff', colorEnd: '#b9d4ff', alphaStart: 0.55, alphaEnd: 0.55, fadeIn: 0, texture: 'streak', blending: 'normal', spin: [0, 0], randomRotation: false }),
  ] },
  snow: { duration: 1, loop: true, emitters: [
    E({ name: 'Snow', maxParticles: 900, rate: 90, lifetime: [7, 9], speed: [0.6, 1.1], shape: 'box', box: [24, 0, 24], direction: [0, -1, 0], noise: 0.8, size: [0.14, 0.14], sizeRandom: 0.4, colorStart: '#ffffff', colorEnd: '#ffffff', alphaStart: 0.9, alphaEnd: 0.9, fadeIn: 0.05, texture: 'soft', blending: 'normal' }),
  ] },
  confetti: { duration: 2, loop: false, emitters: [
    E({ name: 'Confetti', rate: 0, bursts: [{ time: 0, count: 120 }], lifetime: [2, 3.2], speed: [4, 8], shape: 'cone', angle: 35, gravity: -5, drag: 1.4, noise: 1.5, size: [0.16, 0.16], palette: ['#ff4d6d', '#ffd23f', '#3ec1d3', '#7bd389', '#b48cff'], alphaEnd: 1, fadeIn: 0, texture: 'square', blending: 'normal', spin: [-540, 540] }),
  ] },
  // ---- ability effects (particles + shader layers) ----
  slash: { duration: 0.8, loop: false, emitters: [
    E({ name: 'Sparks', rate: 0, bursts: [{ time: 0.06, count: 22 }], lifetime: [0.2, 0.5], speed: [3, 7], shape: 'ring', radius: 1.5, direction: [0, 0.3, 0], drag: 3, size: [0.1, 0], colorStart: '#ffffff', colorEnd: '#3fc8ff', fadeIn: 0, texture: 'spark', spin: [0, 0], randomRotation: false }),
  ], layers: [
    L('slash', { name: 'Slash', position: [0, 1.1, 0], life: 0.42, radius: 1.7, width: 0.85, arc: 220, tail: 0.85, sweep: 0.32, rotation: [-12, 0, -28], randomRotation: [8, 25, 20], color: '#ffffff', color2: '#2ab8ff', intensity: 1.61, noise: 0.55, scroll: [2.5, 0], fadeIn: 0, fadeOut: 0.5, scale: [0.92, 1.08] }),
    L('slash', { name: 'Edge', position: [0, 1.1, 0], life: 0.36, delay: 0.02, radius: 1.95, width: 0.22, arc: 200, tail: 0.6, sweep: 0.3, rotation: [-12, 0, -28], color: '#e6fbff', color2: '#7fe0ff', intensity: 1.98, noise: 0.25, fadeIn: 0, fadeOut: 0.5 }),
    L('light', { name: 'Light', life: 0.25, color2: '#6fd0ff', intensity: 1.2, fadeIn: 0, fadeOut: 1 }),
  ] },
  fireSlash: { duration: 1, loop: false, emitters: [
    E({ name: 'Embers', rate: 0, bursts: [{ time: 0.05, count: 40 }], lifetime: [0.4, 1], speed: [1.5, 5], shape: 'ring', radius: 1.6, direction: [0, 1, 0], gravity: 2, drag: 2, noise: 2, size: [0.12, 0], colorStart: '#ffe08a', colorEnd: '#ff3a00', fadeIn: 0, texture: 'spark', spin: [0, 0] }),
  ], layers: [
    L('slash', { name: 'Flame arc', position: [0, 1.1, 0], life: 0.55, radius: 1.8, width: 1, arc: 230, tail: 0.9, sweep: 0.3, rotation: [-12, 0, 24], randomRotation: [8, 20, 20], color: '#fff2c4', color2: '#ff4a0a', intensity: 1.86, noise: 0.85, noiseScale: 1.3, scroll: [3, 1], fadeIn: 0, fadeOut: 0.6 }),
    L('slash', { name: 'Hot edge', position: [0, 1.1, 0], life: 0.4, delay: 0.02, radius: 2, width: 0.25, arc: 210, tail: 0.7, sweep: 0.28, rotation: [-12, 0, 24], color: '#ffffff', color2: '#ffb347', intensity: 2.17, noise: 0.3, fadeIn: 0 }),
    L('light', { name: 'Light', life: 0.4, color2: '#ff7a2a', intensity: 2, fadeIn: 0, fadeOut: 1 }),
  ] },
  impact: { duration: 0.8, loop: false, emitters: [
    E({ name: 'Sparks', rate: 0, bursts: [{ time: 0, count: 30 }], lifetime: [0.2, 0.55], speed: [4, 10], shape: 'sphere', radius: 0.05, drag: 3, gravity: -6, size: [0.12, 0], colorStart: '#ffffff', colorEnd: '#ffb02e', fadeIn: 0, texture: 'spark', spin: [0, 0], randomRotation: false }),
  ], layers: [
    L('flash', { name: 'Star', life: 0.2, size: 2.4, spikes: 9, sharpness: 7, core: 0.16, color: '#ffffff', color2: '#ffc23a', intensity: 1.86, ease: 'punch', scale: [0.5, 1.1], fadeIn: 0, fadeOut: 0.6 }),
    L('ring', { name: 'Ring', life: 0.3, radius: 1, width: 0.3, rotation: [90, 0, 0], randomRotation: [30, 30, 0], scale: [0.2, 1.8], color: '#ffffff', color2: '#ffc23a', intensity: 1.55, noise: 0.3, fadeIn: 0, fadeOut: 0.6 }),
    L('light', { name: 'Light', life: 0.18, color2: '#ffc23a', intensity: 2, fadeIn: 0, fadeOut: 1 }),
    L('shake', { name: 'Shake', life: 0.2, amount: 0.15 }),
  ] },
  shockwave: { duration: 1.6, loop: false, emitters: [
    E({ name: 'Debris', rate: 0, bursts: [{ time: 0, count: 40 }], lifetime: [0.5, 1.1], speed: [4, 9], shape: 'circle', radius: 0.4, direction: [0, 0.8, 0], gravity: -12, drag: 1, size: [0.14, 0.04], colorStart: '#fff2c9', colorEnd: '#ff8a1f', fadeIn: 0, texture: 'spark', spin: [0, 0] }),
    E({ name: 'Dust', rate: 0, bursts: [{ time: 0.02, count: 26 }], lifetime: [0.8, 1.5], speed: [3, 6], shape: 'circle', radius: 0.6, direction: [0, 0.1, 0], drag: 3, gravity: 0.3, size: [0.6, 1.8], colorStart: '#b9a37c', colorEnd: '#7a6a52', alphaStart: 0.5, fadeIn: 0.05, texture: 'smoke', blending: 'normal' }),
  ], layers: [
    L('ring', { name: 'Shock ring', life: 0.6, radius: 1, width: 0.5, position: [0, 0.05, 0], scale: [0.2, 4.5], color: '#ffffff', color2: '#ff9a2e', intensity: 1.0, noise: 0.5, fadeIn: 0, fadeOut: 0.6 }),
    L('ring', { name: 'Second ring', life: 0.8, delay: 0.08, radius: 1, width: 0.2, position: [0, 0.08, 0], scale: [0.3, 3.4], color: '#fff6d8', color2: '#ffcf6a', intensity: 1.24, noise: 0.2, fadeIn: 0 }),
    L('sphere', { name: 'Dome', life: 0.35, radius: 1, rim: 1.6, hemisphere: true, scale: [0.3, 2.6], color: '#ffffff', color2: '#ff9a2e', intensity: 0.99, noise: 0.5, fadeIn: 0, fadeOut: 0.7 }),
    L('flash', { name: 'Flash', life: 0.18, size: 3.5, spikes: 10, sharpness: 5, position: [0, 0.4, 0], color: '#ffffff', color2: '#ffb347', intensity: 1.86, ease: 'punch', scale: [0.6, 1.2], fadeIn: 0 }),
    L('light', { name: 'Light', life: 0.35, position: [0, 1, 0], color2: '#ffae4a', intensity: 3, fadeIn: 0, fadeOut: 1 }),
    L('shake', { name: 'Shake', life: 0.35, amount: 0.45 }),
  ] },
  lightningStrike: { duration: 1.4, loop: false, emitters: [
    E({ name: 'Sparks', rate: 0, bursts: [{ time: 0.02, count: 50 }], lifetime: [0.3, 0.9], speed: [4, 10], shape: 'hemisphere', radius: 0.2, gravity: -10, drag: 1.5, size: [0.1, 0], colorStart: '#ffffff', colorEnd: '#6fa8ff', fadeIn: 0, texture: 'spark', spin: [0, 0] }),
    E({ name: 'Smoke', rate: 0, bursts: [{ time: 0.1, count: 12 }], lifetime: [1, 1.6], speed: [0.5, 1.5], shape: 'circle', radius: 0.5, direction: [0, 1, 0], drag: 1.5, gravity: 0.6, size: [0.8, 2], colorStart: '#5d6478', colorEnd: '#2b2f3a', alphaStart: 0.45, fadeIn: 0.1, texture: 'smoke', blending: 'normal' }),
  ], layers: [
    L('lightning', { name: 'Bolt', life: 0.5, to: [0, 14, 0], width: 0.4, jag: 0.7, segments: 22, bolts: 2, branches: 4, rate: 22, color: '#ffffff', color2: '#7fb2ff', intensity: 3.2, fadeIn: 0, fadeOut: 0.4 }),
    L('flash', { name: 'Ground flash', life: 0.25, size: 4, spikes: 12, sharpness: 4, position: [0, 0.3, 0], color: '#ffffff', color2: '#8fbaff', intensity: 1.86, ease: 'punch', fadeIn: 0 }),
    L('ring', { name: 'Ring', life: 0.5, radius: 1, width: 0.35, position: [0, 0.05, 0], scale: [0.2, 3.2], color: '#ffffff', color2: '#7fb2ff', intensity: 1.55, noise: 0.6, fadeIn: 0 }),
    L('circle', { name: 'Scorch', life: 1.2, radius: 1.4, sides: 4, runes: 14, reveal: 0.05, position: [0, 0.03, 0], color: '#cfe0ff', color2: '#3f6dff', intensity: 0.99, noise: 0.6, fadeIn: 0, fadeOut: 0.7 }),
    L('light', { name: 'Light', life: 0.45, position: [0, 2, 0], range: 16, color2: '#a9c8ff', intensity: 4, fadeIn: 0, fadeOut: 1 }),
    L('shake', { name: 'Shake', life: 0.3, amount: 0.35 }),
  ] },
  beam: { duration: 1.6, loop: false, emitters: [
    E({ name: 'Muzzle sparks', rate: 40, lifetime: [0.2, 0.45], speed: [2, 5], shape: 'cone', angle: 40, direction: [0, 0, 1], drag: 2, size: [0.1, 0], colorStart: '#ffffff', colorEnd: '#38b6ff', fadeIn: 0, texture: 'spark', spin: [0, 0] }),
  ], layers: [
    L('beam', { name: 'Glow', life: 1.3, radius: 0.5, length: 12, grow: 0.1, sharpness: 1.2, color: '#bff4ff', color2: '#1e9bff', intensity: 1.36, noise: 0.7, scroll: [0, 2.5], fadeIn: 0, fadeOut: 0.3 }),
    L('beam', { name: 'Core', life: 1.3, radius: 0.16, length: 12, grow: 0.1, sharpness: 0.7, color: '#ffffff', color2: '#bff4ff', intensity: 2.48, noise: 0.15, fadeIn: 0, fadeOut: 0.3 }),
    L('flash', { name: 'Muzzle', life: 1.3, size: 1.8, spikes: 6, sharpness: 3, core: 0.25, color: '#ffffff', color2: '#38b6ff', intensity: 1.86, fadeIn: 0, fadeOut: 0.3 }),
    L('ring', { name: 'Muzzle ring', life: 0.35, radius: 1, width: 0.25, rotation: [90, 0, 0], position: [0, 0, 0.3], scale: [0.2, 1.6], color: '#ffffff', color2: '#38b6ff', intensity: 1.55, fadeIn: 0 }),
    L('flash', { name: 'Hit', life: 1.15, delay: 0.12, size: 3, spikes: 10, sharpness: 5, position: [0, 0, 12], color: '#ffffff', color2: '#38b6ff', intensity: 1.86, fadeIn: 0, fadeOut: 0.3 }),
    L('light', { name: 'Light', life: 1.3, position: [0, 0, 1], color2: '#4fc0ff', intensity: 2, fadeIn: 0.05, fadeOut: 0.3 }),
  ] },
  magicCircle: { duration: 3.5, loop: false, emitters: [
    E({ name: 'Motes', rate: 30, lifetime: [1, 1.8], speed: [0.4, 1.2], shape: 'ring', radius: 1.6, direction: [0, 1, 0], noise: 0.8, size: [0.16, 0], colorStart: '#f1e4ff', colorEnd: '#8b5cff', fadeIn: 0.2, texture: 'star', spin: [-120, 120], delay: 0.3 }),
  ], layers: [
    L('circle', { name: 'Circle', life: 3.3, radius: 2.1, sides: 3, runes: 20, reveal: 0.14, position: [0, 0.03, 0], spin: 18, color: '#f3e8ff', color2: '#8b5cff', intensity: 1.49, noise: 0.25, fadeIn: 0.02, fadeOut: 0.15 }),
    L('circle', { name: 'Inner', life: 3.1, delay: 0.25, radius: 1, sides: 4, runes: 10, reveal: 0.12, position: [0, 0.05, 0], spin: -40, color: '#ffffff', color2: '#c38bff', intensity: 1.36, noise: 0.1, fadeIn: 0.05, fadeOut: 0.15 }),
    L('pillar', { name: 'Glow', life: 3, delay: 0.4, radius: 2, height: 1.6, color: '#e8d8ff', color2: '#7a4dff', intensity: 0.74, opacity: 0.6, noise: 0.6, scroll: [0, 0.8], fadeIn: 0.15, fadeOut: 0.2 }),
    L('light', { name: 'Light', life: 3.3, position: [0, 0.6, 0], color2: '#9a6bff', intensity: 1.5, fadeIn: 0.1, fadeOut: 0.2 }),
  ] },
  healPillar: { duration: 2.6, loop: false, emitters: [
    E({ name: 'Rise', rate: 40, lifetime: [1, 1.6], speed: [1, 2.2], shape: 'circle', radius: 0.9, direction: [0, 1, 0], noise: 0.5, size: [0.22, 0.04], colorStart: '#e9ffd9', colorEnd: '#2fe06a', fadeIn: 0.2, texture: 'star' }),
  ], layers: [
    L('pillar', { name: 'Pillar', life: 2.3, radius: 0.95, height: 4.5, scale: [0.6, 1], ease: 'out', color: '#f0ffe6', color2: '#2fe06a', intensity: 1.24, noise: 0.75, scroll: [0, 1.4], fadeIn: 0.1, fadeOut: 0.35 }),
    L('pillar', { name: 'Core', life: 2.1, delay: 0.05, radius: 0.45, height: 3.5, color: '#ffffff', color2: '#9dffb8', intensity: 1.24, opacity: 0.7, noise: 0.5, scroll: [0, 2], fadeIn: 0.1, fadeOut: 0.35 }),
    L('circle', { name: 'Circle', life: 2.4, radius: 1.4, sides: 4, runes: 12, reveal: 0.12, position: [0, 0.03, 0], spin: 30, color: '#f0ffe6', color2: '#2fe06a', intensity: 1.36, noise: 0.2, fadeIn: 0.02, fadeOut: 0.25 }),
    L('light', { name: 'Light', life: 2.3, position: [0, 1.2, 0], color2: '#58ff8f', intensity: 1.6, fadeIn: 0.1, fadeOut: 0.3 }),
  ] },
  aura: { duration: 2, loop: true, emitters: [
    E({ name: 'Embers', rate: 30, lifetime: [0.6, 1.2], speed: [1.5, 3], shape: 'circle', radius: 0.6, direction: [0, 1, 0], noise: 1.2, size: [0.12, 0], colorStart: '#fff1b8', colorEnd: '#ff8a00', fadeIn: 0.1, texture: 'spark', spin: [0, 0] }),
  ], layers: [
    L('swirl', { name: 'Swirl', life: 2, radius: 0.6, radiusTop: 1.1, height: 2.6, twist: 3, color: '#fff3c2', color2: '#ffa200', intensity: 1.24, noise: 0.8, scroll: [1.4, 1.2], spin: 120, fadeIn: 0, fadeOut: 0 }),
    L('swirl', { name: 'Inner swirl', life: 2, radius: 0.5, radiusTop: 0.8, height: 2.2, twist: -2.5, color: '#ffffff', color2: '#ffd34a', intensity: 1.12, opacity: 0.7, noise: 0.8, scroll: [-1.8, 1.6], spin: -160, fadeIn: 0, fadeOut: 0 }),
    L('ring', { name: 'Ground glow', life: 2, radius: 1.2, width: 0.6, position: [0, 0.03, 0], color: '#fff1b8', color2: '#ff9500', intensity: 0.87, opacity: 0.7, noise: 0.6, fadeIn: 0, fadeOut: 0 }),
    L('light', { name: 'Light', life: 2, position: [0, 1, 0], color2: '#ffaa33', intensity: 1.4, fadeIn: 0, fadeOut: 0 }),
  ] },
  energyOrb: { duration: 2, loop: true, emitters: [
    E({ name: 'Wisps', rate: 25, lifetime: [0.3, 0.7], speed: [0.2, 0.8], shape: 'sphere', radius: 0.45, noise: 2, size: [0.18, 0], colorStart: '#ffffff', colorEnd: '#b45cff', fadeIn: 0.1, texture: 'soft' }),
  ], layers: [
    L('sphere', { name: 'Shell', life: 2, radius: 0.55, rim: 2, color: '#ffffff', color2: '#b45cff', intensity: 1.36, noise: 0.6, scroll: [0, 2], spin: 90, fadeIn: 0, fadeOut: 0 }),
    L('flash', { name: 'Core', life: 2, size: 1.4, spikes: 6, sharpness: 2, core: 0.35, color: '#ffffff', color2: '#c98bff', intensity: 1.61, fadeIn: 0, fadeOut: 0 }),
    L('light', { name: 'Light', life: 2, color2: '#b45cff', intensity: 1.4, range: 6, fadeIn: 0, fadeOut: 0 }),
  ] },
  portal: { duration: 4, loop: true, emitters: [
    E({ name: 'Inflow', rate: 40, lifetime: [0.8, 1.4], speed: [0.1, 0.4], shape: 'ring', radius: 1.8, direction: [0, 0, 1], noise: 1, size: [0.14, 0], colorStart: '#e2d4ff', colorEnd: '#6a2dff', fadeIn: 0.3, texture: 'star' }),
  ], layers: [
    L('circle', { name: 'Ring', life: 4, radius: 2, sides: 5, runes: 22, reveal: 0.001, rotation: [90, 0, 0], spin: 25, color: '#f0e8ff', color2: '#7a3cff', intensity: 1.36, noise: 0.35, fadeIn: 0, fadeOut: 0 }),
    L('flash', { name: 'Vortex', life: 4, size: 3.2, spikes: 14, sharpness: 1.4, core: 0.45, color: '#ffffff', color2: '#5a1fff', intensity: 0.99, opacity: 0.85, fadeIn: 0, fadeOut: 0 }),
    L('light', { name: 'Light', life: 4, color2: '#8a55ff', intensity: 1.5, fadeIn: 0, fadeOut: 0 }),
  ] },
  tornado: { duration: 2, loop: true, emitters: [
    E({ name: 'Dust', rate: 20, lifetime: [0.8, 1.4], speed: [0.5, 1.5], shape: 'circle', radius: 0.8, direction: [0, 0.4, 0], noise: 2, size: [0.4, 1.2], colorStart: '#c8c0ad', colorEnd: '#8a8270', alphaStart: 0.35, texture: 'smoke', blending: 'normal' }),
  ], layers: [
    L('swirl', { name: 'Funnel', life: 2, radius: 0.35, radiusTop: 2, height: 4.5, twist: 4, color: '#ffffff', color2: '#9fe8ff', intensity: 1.6, opacity: 0.8, noise: 0.9, scroll: [2.2, 0.6], spin: 240, fadeIn: 0, fadeOut: 0 }),
    L('swirl', { name: 'Inner', life: 2, radius: 0.25, radiusTop: 1.3, height: 4, twist: 5, color: '#e8fbff', color2: '#cfefff', intensity: 0.74, opacity: 0.6, noise: 0.9, scroll: [3, 1], spin: 300, fadeIn: 0, fadeOut: 0 }),
  ] },
  teleport: { duration: 1.2, loop: false, emitters: [
    E({ name: 'Sparkle', rate: 0, bursts: [{ time: 0, count: 40 }], lifetime: [0.4, 1], speed: [0.5, 2.5], shape: 'circle', radius: 0.6, direction: [0, 1, 0], noise: 1, size: [0.18, 0], colorStart: '#ffffff', colorEnd: '#4fc8ff', fadeIn: 0, texture: 'star' }),
  ], layers: [
    L('pillar', { name: 'Beam up', life: 0.6, radius: 0.8, height: 5, scale: [1, 0.05], ease: 'in', color: '#ffffff', color2: '#4fc8ff', intensity: 1.61, noise: 0.5, scroll: [0, 3], fadeIn: 0 }),
    L('flash', { name: 'Flash', life: 0.25, size: 3, spikes: 8, sharpness: 5, position: [0, 1, 0], color: '#ffffff', color2: '#4fc8ff', intensity: 1.86, ease: 'punch', fadeIn: 0 }),
    L('ring', { name: 'Ring', life: 0.4, radius: 1, width: 0.3, position: [0, 0.05, 0], scale: [1.6, 0.2], ease: 'in', color: '#ffffff', color2: '#4fc8ff', intensity: 1.55, fadeIn: 0 }),
    L('light', { name: 'Light', life: 0.4, position: [0, 1, 0], color2: '#4fc8ff', intensity: 2.5, fadeIn: 0, fadeOut: 1 }),
  ] },
  muzzleFlash: { duration: 0.2, loop: false, emitters: [
    E({ name: 'Sparks', rate: 0, bursts: [{ time: 0, count: 6 }], lifetime: [0.05, 0.15], speed: [2, 5], shape: 'sphere', radius: 0.02, drag: 4, size: [0.04, 0], colorStart: '#fff6d0', colorEnd: '#ff9a2e', fadeIn: 0, texture: 'spark', spin: [0, 0] }),
  ], layers: [
    L('flash', { name: 'Flash', life: 0.06, size: 0.55, spikes: 5, sharpness: 3, core: 0.25, color: '#fff6d0', color2: '#ffa53a', intensity: 2.2, fadeIn: 0, fadeOut: 0.8, scale: [1, 0.6] }),
    L('light', { name: 'Light', life: 0.07, range: 7, color2: '#ffb347', intensity: 1.2, fadeIn: 0, fadeOut: 1 }),
  ] },
  weaponTrail: { duration: 1, loop: true, emitters: [], layers: [
    L('trail', { name: 'Trail', width: 1.2, points: 22, axis: [0, 1, 0], color: '#ffffff', color2: '#3fb8ff', intensity: 1.49, noise: 0.4, scroll: [2, 0] }),
  ] },
};

export function emptyVfx(preset = 'fire') {
  const p = VFX_PRESETS[preset] || VFX_PRESETS.fire;
  return { format: 'blackshark-vfx', version: 1, ...JSON.parse(JSON.stringify(p)) };
}

export function describeVfx() {
  return { fileFormat: '{ format: "blackshark-vfx", version: 1, duration, loop, emitters: [...], layers: [...] }', emitterDefaults: EMITTER_DEFAULTS, shapes: VFX_SHAPES, textures: VFX_TEXTURES,
    layerDefaults: LAYER_DEFAULTS, layerTypes: Object.fromEntries(Object.entries(LAYER_TYPES).map(([k, v]) => [k, { desc: v.desc, params: v.params }])), presets: Object.keys(VFX_PRESETS) };
}

// ---------- textures ----------
const texCache = new Map();
function canvasTex(draw, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t;
}
function builtinTexture(name) {
  if (texCache.has(name)) return texCache.get(name);
  const radial = (g, s, stops) => { const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); stops.forEach(([o, c]) => gr.addColorStop(o, c)); g.fillStyle = gr; g.fillRect(0, 0, s, s); };
  let t;
  switch (name) {
    case 'spark': t = canvasTex((g, s) => { radial(g, s, [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,0.9)'], [0.5, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]); }); break;
    case 'smoke': t = canvasTex((g, s) => {
      for (let i = 0; i < 14; i++) { const x = s / 2 + (Math.sin(i * 2.4) * s) / 6, y = s / 2 + (Math.cos(i * 1.7) * s) / 6, r = s * (0.18 + (i % 4) * 0.05); const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.32)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); }
    }, 128); break;
    case 'star': t = canvasTex((g, s) => {
      radial(g, s, [[0, 'rgba(255,255,255,0.9)'], [0.15, 'rgba(255,255,255,0.4)'], [0.4, 'rgba(255,255,255,0)']]);
      g.fillStyle = '#fff'; g.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, r = i % 2 ? s * 0.07 : s * 0.48; g.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r); }
      g.closePath(); g.fill();
    }); break;
    case 'ring': t = canvasTex((g, s) => { radial(g, s, [[0, 'rgba(255,255,255,0)'], [0.6, 'rgba(255,255,255,0)'], [0.78, 'rgba(255,255,255,1)'], [0.95, 'rgba(255,255,255,0)']]); }); break;
    case 'square': t = canvasTex((g, s) => { g.fillStyle = '#fff'; g.fillRect(s * 0.18, s * 0.3, s * 0.64, s * 0.4); }); break;
    case 'streak': t = canvasTex((g, s) => { const gr = g.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(s * 0.47, 0, s * 0.06, s); }); break;
    case 'flare': t = canvasTex((g, s) => {
      radial(g, s, [[0, 'rgba(255,255,255,1)'], [0.12, 'rgba(255,255,255,0.8)'], [0.35, 'rgba(255,255,255,0.15)'], [1, 'rgba(255,255,255,0)']]);
      g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, s / 2 - 1, s, 2); g.fillRect(s / 2 - 1, 0, 2, s);
    }, 128); break;
    default: t = canvasTex((g, s) => { radial(g, s, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]); });
  }
  texCache.set(name, t);
  return t;
}
function loadTex(src, baseUrl) {
  if (VFX_TEXTURES.includes(src) || !src) return builtinTexture(src || 'soft');
  const url = new URL(src, baseUrl || location.href).href;
  if (!texCache.has(url)) { const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.NoColorSpace; texCache.set(url, t); }
  return texCache.get(url);
}

const VERT = `
attribute vec4 aColor; attribute float aSize; attribute float aAngle;
uniform float uScale;
varying vec4 vColor; varying float vAngle;
void main() {
  vColor = aColor; vAngle = aAngle;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(-mv.z, 0.001);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D map;
varying vec4 vColor; varying float vAngle;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float c = cos(vAngle), s = sin(vAngle);
  uv = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y) + 0.5;
  vec4 t = texture2D(map, uv);
  gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * t.a);
  if (gl_FragColor.a < 0.004) discard;
}`;

const rnd = (r) => (Array.isArray(r) ? r[0] + Math.random() * (r[1] - r[0]) : +r || 0);
const srgb = (hex) => new THREE.Color(hex || '#ffffff').convertLinearToSRGB();
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

class Emitter {
  constructor(cfg, sys) {
    this.cfg = { ...EMITTER_DEFAULTS, ...cfg };
    this.sys = sys;
    const max = this.max = Math.max(1, Math.min(20000, Math.round(this.cfg.maxParticles || 300)));
    this.p = { pos: new Float32Array(max * 3), vel: new Float32Array(max * 3), age: new Float32Array(max), life: new Float32Array(max), size: new Float32Array(max), rot: new Float32Array(max), spin: new Float32Array(max), seed: new Float32Array(max), col: new Float32Array(max * 3) };
    this.count = 0; this.acc = 0;
    const g = this.geometry = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAngle', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: loadTex(this.cfg.texture, sys.baseUrl) }, uScale: { value: 500 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: this.cfg.blending === 'normal' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const pts = this.points = new THREE.Points(g, this.material);
    pts.frustumCulled = false;
    pts.name = '__vfx_' + this.cfg.name;
    pts.userData.vfxInternal = true;
    pts.renderOrder = this.cfg.blending === 'normal' ? 1 : 2;
    const v2 = new THREE.Vector2();
    pts.onBeforeRender = (renderer, scene, camera) => {
      const h = renderer.getDrawingBufferSize(v2).y;
      this.material.uniforms.uScale.value = camera.isPerspectiveCamera ? h / (2 * Math.tan((camera.fov * DEG) / 2)) : h / 10;
    };
    if (this.cfg.worldSpace) { pts.matrixAutoUpdate = false; pts.updateMatrixWorld = function () { this.matrixWorld.identity(); }; }
    this.cStart = srgb(this.cfg.colorStart); this.cEnd = srgb(this.cfg.colorEnd);
    this.palette = (this.cfg.palette || []).filter(Boolean).map(srgb);
  }

  spawn(n) {
    const c = this.cfg, p = this.p;
    const o = this.sys.object;
    o.updateWorldMatrix(true, false);
    o.matrixWorld.decompose(tmpV, tmpQ, tmpS);
    const scale = (Math.abs(tmpS.x) + Math.abs(tmpS.y) + Math.abs(tmpS.z)) / 3;
    const dirMain = new THREE.Vector3(...(c.direction || [0, 1, 0]));
    if (dirMain.lengthSq() < 1e-6) dirMain.set(0, 1, 0);
    dirMain.normalize();
    const align = new THREE.Quaternion().setFromUnitVectors(up, dirMain);
    for (let k = 0; k < n && this.count < this.max; k++) {
      const i = this.count++;
      const pos = new THREE.Vector3(), dir = new THREE.Vector3();
      const r = c.radius ?? 0.2;
      switch (c.shape) {
        case 'sphere': case 'hemisphere': {
          dir.randomDirection(); if (c.shape === 'hemisphere') dir.y = Math.abs(dir.y);
          pos.copy(dir).multiplyScalar(r * Math.cbrt(Math.random())); break;
        }
        case 'circle': case 'ring': {
          const a = Math.random() * Math.PI * 2, d = c.shape === 'ring' ? r : r * Math.sqrt(Math.random());
          pos.set(Math.cos(a) * d, 0, Math.sin(a) * d).applyQuaternion(align); dir.copy(dirMain); break;
        }
        case 'box': {
          const b = c.box || [1, 1, 1];
          pos.set((Math.random() - 0.5) * b[0], (Math.random() - 0.5) * b[1], (Math.random() - 0.5) * b[2]); dir.copy(dirMain); break;
        }
        case 'cone': {
          const ang = (c.angle ?? 25) * DEG * Math.sqrt(Math.random()), az = Math.random() * Math.PI * 2;
          dir.set(Math.sin(ang) * Math.cos(az), Math.cos(ang), Math.sin(ang) * Math.sin(az)).applyQuaternion(align);
          const a = Math.random() * Math.PI * 2, d = r * Math.sqrt(Math.random());
          pos.set(Math.cos(a) * d, 0, Math.sin(a) * d).applyQuaternion(align); break;
        }
        default: dir.copy(dirMain);
      }
      const speed = rnd(c.speed);
      const vel = dir.multiplyScalar(speed);
      if (c.worldSpace) { pos.multiplyScalar(scale).applyQuaternion(tmpQ).add(tmpV); vel.applyQuaternion(tmpQ).multiplyScalar(scale); }
      p.pos.set([pos.x, pos.y, pos.z], i * 3); p.vel.set([vel.x, vel.y, vel.z], i * 3);
      p.age[i] = 0; p.life[i] = Math.max(0.01, rnd(c.lifetime));
      p.size[i] = (1 + (Math.random() * 2 - 1) * (c.sizeRandom || 0)) * (c.worldSpace ? scale : 1);
      p.rot[i] = c.randomRotation ? Math.random() * Math.PI * 2 : 0;
      p.spin[i] = rnd(c.spin) * DEG; p.seed[i] = Math.random() * 100;
      if (this.palette.length) { const col = this.palette[(Math.random() * this.palette.length) | 0]; p.col.set([col.r, col.g, col.b], i * 3); }
    }
  }

  kill(i) {
    const p = this.p, last = --this.count;
    if (i === last) return;
    for (const k of ['age', 'life', 'size', 'rot', 'spin', 'seed']) p[k][i] = p[k][last];
    for (const k of ['pos', 'vel', 'col']) p[k].copyWithin(i * 3, last * 3, last * 3 + 3);
  }

  update(dt, emitting, cycleT, prevCycleT, wrapped) {
    const c = this.cfg, p = this.p;
    if (!c.enabled) { this.count = 0; this.geometry.setDrawRange(0, 0); return; }
    if (emitting) {
      this.acc += (c.rate || 0) * dt;
      const n = Math.floor(this.acc); this.acc -= n;
      if (n) this.spawn(n);
      for (const b of c.bursts || []) {
        const t = +b.time || 0;
        if ((t > prevCycleT && t <= cycleT) || (wrapped && (t <= cycleT || t > prevCycleT)) || (t === 0 && prevCycleT < 0)) this.spawn(Math.round(+b.count || 0));
      }
    }
    const drag = Math.max(0, c.drag || 0), g = c.gravity || 0, noise = c.noise || 0, time = this.sys.time;
    for (let i = this.count - 1; i >= 0; i--) {
      p.age[i] += dt;
      if (p.age[i] >= p.life[i]) { this.kill(i); continue; }
      const j = i * 3;
      p.vel[j + 1] += g * dt;
      if (noise) {
        const s = p.seed[i];
        p.vel[j] += Math.sin(time * 2.1 + s) * noise * dt * 2;
        p.vel[j + 1] += Math.sin(time * 1.7 + s * 1.3) * noise * dt;
        p.vel[j + 2] += Math.cos(time * 2.3 + s * 0.7) * noise * dt * 2;
      }
      if (drag) { const k = Math.max(0, 1 - drag * dt); p.vel[j] *= k; p.vel[j + 1] *= k; p.vel[j + 2] *= k; }
      p.pos[j] += p.vel[j] * dt; p.pos[j + 1] += p.vel[j + 1] * dt; p.pos[j + 2] += p.vel[j + 2] * dt;
      p.rot[i] += p.spin[i] * dt;
    }
    // write GPU buffers
    const pa = this.geometry.attributes.position.array, ca = this.geometry.attributes.aColor.array,
      sa = this.geometry.attributes.aSize.array, aa = this.geometry.attributes.aAngle.array;
    const s0 = c.size?.[0] ?? 0.3, s1 = c.size?.[1] ?? s0, a0 = c.alphaStart ?? 1, a1 = c.alphaEnd ?? 0, fin = c.fadeIn || 0;
    for (let i = 0; i < this.count; i++) {
      const t = p.age[i] / p.life[i], j = i * 3, q = i * 4;
      pa[j] = p.pos[j]; pa[j + 1] = p.pos[j + 1]; pa[j + 2] = p.pos[j + 2];
      sa[i] = (s0 + (s1 - s0) * t) * p.size[i];
      aa[i] = p.rot[i];
      if (this.palette.length) { ca[q] = p.col[j]; ca[q + 1] = p.col[j + 1]; ca[q + 2] = p.col[j + 2]; }
      else { ca[q] = this.cStart.r + (this.cEnd.r - this.cStart.r) * t; ca[q + 1] = this.cStart.g + (this.cEnd.g - this.cStart.g) * t; ca[q + 2] = this.cStart.b + (this.cEnd.b - this.cStart.b) * t; }
      ca[q + 3] = (a0 + (a1 - a0) * t) * (fin > 0 ? Math.min(1, t / fin) : 1);
    }
    for (const k of ['position', 'aColor', 'aSize', 'aAngle']) this.geometry.attributes[k].needsUpdate = true;
    this.geometry.setDrawRange(0, this.count);
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); this.points.removeFromParent(); }
}

export class VFXSystem {
  constructor(def, { baseUrl } = {}) {
    this.def = def; this.baseUrl = baseUrl;
    this.object = new THREE.Group(); this.object.name = '__vfx';
    this.object.userData.vfxInternal = true;
    this.duration = Math.max(0.05, +def.duration || 2);
    this.loop = def.loop !== false;
    this.emitters = (def.emitters || []).map((e) => new Emitter(e, this));
    for (const e of this.emitters) this.object.add(e.points);
    this.layers = (def.layers || []).map((l) => new VfxLayer(l, this));
    for (const l of this.layers) this.object.add(l.object);
    this.span = Math.max(this.duration, ...this.layers.filter((l) => l.cfg.type !== 'trail').map((l) => l.end));
    this.time = 0; this.playing = false;
    this._worldSpaceAdded = false;
  }
  get alive() { return this.emitters.reduce((n, e) => n + e.count, 0); }
  get finished() { return !this.loop && this.time > this.span && this.alive === 0 && !this.layers.some((l) => l.cfg.type === 'trail' && l.hist?.length); }
  play() { this.playing = true; return this; }
  stop(clear = false) { this.playing = false; if (clear) for (const e of this.emitters) { e.count = 0; e.geometry.setDrawRange(0, 0); } return this; }
  restart() { this.time = 0; for (const e of this.emitters) { e.count = 0; e.acc = 0; } for (const l of this.layers) l.cycle = -1; this.playing = true; return this; }
  update(dt) {
    if (!this.playing && this.alive === 0 && !this.layers.some((l) => l.object.visible || l.hist?.length)) return;
    const prev = this.time;
    this.time += dt;
    for (const e of this.emitters) {
      const d = +e.cfg.delay || 0;
      const lt = this.time - d, plt = prev - d;
      const active = this.playing && lt >= 0 && (this.loop || lt <= this.duration);
      const cyc = this.loop ? ((lt % this.duration) + this.duration) % this.duration : lt;
      const pcyc = plt < 0 ? -1 : (this.loop ? ((plt % this.duration) + this.duration) % this.duration : plt);
      const wrapped = this.loop && plt >= 0 && Math.floor(lt / this.duration) > Math.floor(plt / this.duration);
      e.update(dt, active, cyc, pcyc, wrapped);
    }
    const ci = this.loop ? Math.floor(this.time / this.duration) : 0;
    const ct = this.loop ? this.time - ci * this.duration : this.time;
    for (const l of this.layers) l.update(dt, ct - (+l.cfg.delay || 0), ci, l.cfg.type === 'trail' ? this.playing : (this.playing || !this.loop), this.time);
  }
  dispose() { for (const e of this.emitters) e.dispose(); for (const l of this.layers) l.dispose(); this.object.removeFromParent(); }
}

const jsonCache = new Map();
export async function loadVfx(src, baseUrl, { fresh = false } = {}) {
  // a built-in preset by name ('sparks', 'explosion', ...) or an effect object
  if (src && typeof src === 'object') return src;
  if (typeof src === 'string' && !/[/.]/.test(src) && VFX_PRESETS[src]) return emptyVfx(src);
  const url = new URL(src, baseUrl || location.href).href;
  if (fresh || !jsonCache.has(url)) jsonCache.set(url, fetch(url + (fresh ? `?v=${Date.now()}` : '')).then((r) => { if (!r.ok) throw new Error(`${src}: HTTP ${r.status}`); return r.json(); }));
  try { return await jsonCache.get(url); } catch (e) { jsonCache.delete(url); throw e; }
}
export function clearVfxCache() { jsonCache.clear(); }
