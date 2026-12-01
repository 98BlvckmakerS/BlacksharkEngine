// Animation graph (state machine), like Unity's Animator / Unreal's AnimBP state machines.
// A model points at a graph with  animation: { graph: "assets/anim/hero.anim.json" }.
//
// File format (see docs/FORMAT.md):
// { format: "blackshark-anim-graph", version: 1,
//   params: [{ name, type: "float|bool|trigger", value }],
//   entry: stateId,
//   states: [{ id, name, x, y, clip, speed, loop }                                 // single clip
//          | { id, name, x, y, kind: "blend", param, clips: [{ clip, at }], loop }],  // 1D blend space
//   transitions: [{ from: stateId | "any", to: stateId, fade, exitTime, conditions: [{ param, op, value }] }] }

import * as THREE from 'three';
import { compare } from './visual-script.js';

export const CONDITION_OPS = ['>', '<', '>=', '<=', '==', '!=', 'true', 'false', 'set'];

export function emptyAnimGraph(clips = []) {
  const idle = clips.find((c) => /idle/i.test(c)) || clips[0] || 'Idle';
  const walk = clips.find((c) => /walk/i.test(c)) || clips[1] || 'Walk';
  const run = clips.find((c) => /run|sprint/i.test(c)) || clips[2] || walk;
  const jump = clips.find((c) => /jump/i.test(c)) || 'Jump';
  return {
    format: 'blackshark-anim-graph', version: 1,
    params: [{ name: 'speed', type: 'float', value: 0 }, { name: 'grounded', type: 'bool', value: true }, { name: 'jump', type: 'trigger' }],
    entry: 's_idle',
    states: [
      { id: 's_idle', name: 'Idle', clip: idle, speed: 1, loop: true, x: 80, y: 160 },
      { id: 's_move', name: 'Locomotion', kind: 'blend', param: 'speed', clips: [{ clip: walk, at: 1.5 }, { clip: run, at: 6 }], loop: true, x: 440, y: 160 },
      { id: 's_jump', name: 'Jump', clip: jump, speed: 1, loop: false, x: 440, y: 380 },
    ],
    transitions: [
      { from: 's_idle', to: 's_move', fade: 0.2, conditions: [{ param: 'speed', op: '>', value: 0.1 }] },
      { from: 's_move', to: 's_idle', fade: 0.25, conditions: [{ param: 'speed', op: '<', value: 0.1 }] },
      { from: 'any', to: 's_jump', fade: 0.1, conditions: [{ param: 'jump', op: 'set' }] },
      { from: 's_jump', to: 's_idle', fade: 0.2, exitTime: 0.9, conditions: [] },
    ],
    any: { x: 80, y: 400 },
  };
}

const findClip = (clips, name) => THREE.AnimationClip.findByName(clips, name)
  || clips.find((c) => c.name.toLowerCase() === String(name).toLowerCase())
  || clips.find((c) => c.name.toLowerCase().includes(String(name).toLowerCase()));

export class AnimController {
  constructor(mixer, clips, graph, { log, src } = {}) {
    this.mixer = mixer; this.clips = clips; this.graph = graph; this.log = log || (() => {}); this.src = src || 'anim graph';
    this.params = {}; this.paramTypes = {};
    for (const p of graph.params || []) { this.params[p.name] = p.type === 'trigger' ? false : (p.value ?? (p.type === 'bool' ? false : 0)); this.paramTypes[p.name] = p.type; }
    this.states = new Map();
    for (const s of graph.states || []) {
      const list = s.kind === 'blend' ? (s.clips || []) : [{ clip: s.clip, at: 0 }];
      const actions = [];
      for (const c of list) {
        const clip = c.clip && findClip(clips, c.clip);
        if (!clip) { if (c.clip) this.log('warn', `${this.src}: state "${s.name}" uses clip "${c.clip}", which this model does not have (clips: ${clips.map((x) => x.name).join(', ') || 'none'})`); continue; }
        const a = mixer.clipAction(clip);
        a.setLoop(s.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        a.clampWhenFinished = s.loop === false;
        actions.push({ action: a, at: +c.at || 0 });
      }
      actions.sort((x, y) => x.at - y.at);
      this.states.set(s.id, { def: s, actions, weight: 0, time: 0 });
    }
    this.transitions = graph.transitions || [];
    this.current = null; this.fade = 0.2;
    const entry = this.states.get(graph.entry) || this.states.values().next().value;
    if (entry) this.enter(entry, 0);
  }

  get stateName() { return this.current?.def.name || null; }
  get stateId() { return this.current?.def.id || null; }

  set(name, v) {
    if (!(name in this.params)) { this.params[name] = v; return; }
    const t = this.paramTypes[name];
    this.params[name] = t === 'float' ? (+v || 0) : t === 'bool' || t === 'trigger' ? (v === 'false' ? false : !!v) : v;
  }
  get(name) { return this.params[name]; }
  trigger(name) { this.params[name] = true; }
  has(name) { return name in this.params; }

  enter(st, fade = 0.2) {
    if (this.current === st) return;
    st.time = 0;
    for (const { action } of st.actions) { action.reset(); action.timeScale = st.def.speed ?? 1; action.setEffectiveWeight(0); action.play(); }
    this.previous = this.current;
    this.current = st; this.fade = Math.max(0.0001, fade);
    if (fade <= 0) for (const s of this.states.values()) s.weight = s === st ? 1 : 0;
  }
  goto(nameOrClip, fade = 0.2) {
    const st = [...this.states.values()].find((s) => s.def.name === nameOrClip || s.def.id === nameOrClip || s.def.clip === nameOrClip);
    if (st) this.enter(st, fade);
    return !!st;
  }

  _conditionsMet(tr) {
    for (const c of tr.conditions || []) {
      const v = this.params[c.param];
      if (c.op === 'true' || c.op === 'set') { if (!v) return false; }
      else if (c.op === 'false') { if (v) return false; }
      else if (!compare(typeof v === 'boolean' ? +v : v, typeof c.value === 'boolean' ? +c.value : +c.value, c.op)) return false;
    }
    return true;
  }
  _normalizedTime(st) {
    const a = st.actions[0]?.action;
    if (!a) return 1;
    const d = a.getClip().duration || 1;
    return st.def.loop === false ? Math.min(a.time / d, 1) : (a.time / d) % 1;
  }

  update(dt) {
    const cur = this.current;
    if (cur) {
      cur.time += dt;
      for (const tr of this.transitions) {
        if (tr.to === cur.def.id) continue;
        if (tr.from !== cur.def.id && tr.from !== 'any') continue;
        if (tr.exitTime != null && tr.exitTime !== '' && this._normalizedTime(cur) < +tr.exitTime) continue;
        if (tr.from === 'any' && !(tr.conditions || []).length) continue;
        if (!this._conditionsMet(tr)) continue;
        const next = this.states.get(tr.to);
        if (!next) continue;
        for (const c of tr.conditions || []) if (this.paramTypes[c.param] === 'trigger') this.params[c.param] = false;
        this.enter(next, tr.fade ?? 0.2);
        break;
      }
    }
    // state weights fade towards the current state
    const step = dt / this.fade;
    for (const st of this.states.values()) {
      st.weight = st === this.current ? Math.min(1, st.weight + step) : Math.max(0, st.weight - step);
      const clipW = this._clipWeights(st);
      st.actions.forEach(({ action }, i) => {
        const w = st.weight * clipW[i];
        action.setEffectiveWeight(w);
        if (w <= 0 && st !== this.current && action.isRunning()) action.stop();
      });
    }
    // unused triggers expire at the end of the frame they were set in (like Unity's ResetTrigger after one evaluation)
  }

  _clipWeights(st) {
    const n = st.actions.length;
    if (st.def.kind !== 'blend' || n <= 1) return st.actions.map(() => 1);
    const x = +this.params[st.def.param] || 0;
    const w = new Array(n).fill(0);
    if (x <= st.actions[0].at) { w[0] = 1; return w; }
    if (x >= st.actions[n - 1].at) { w[n - 1] = 1; return w; }
    for (let i = 0; i < n - 1; i++) {
      const a = st.actions[i].at, b = st.actions[i + 1].at;
      if (x >= a && x <= b) { const t = b === a ? 0 : (x - a) / (b - a); w[i] = 1 - t; w[i + 1] = t; break; }
    }
    return w;
  }
}
