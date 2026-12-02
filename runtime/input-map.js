// Input actions: one map, three kinds of controls (keyboard & mouse, gamepad, touch).
// Lives in project.json "input". Each action has a binding per device. While playing, gamepad and touch
// input press the action's keyboard keys for you, so scripts written for the keyboard (input.held('Space'),
// input.axis('A', 'D')) work on a controller and on a phone unchanged. Scripts can also ask for actions:
// input.action('Jump'), input.actionPressed('Jump'), input.vector('Move') -> { x, y }.

export const GAMEPAD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right', 'Home'];
export const GAMEPAD_STICKS = ['left', 'right', 'dpad'];
export const TOUCH_CONTROLS = { button: 'Button', joystick: 'Joystick', look: 'Drag to look', none: 'Hidden' };
export const ACTION_TYPES = { button: 'Button', axis2: 'Direction (2D)' };

const K = (...keys) => keys;
// keyboard binding: button -> list of keys ("Space", "KeyE", "Mouse0" = left click, "Mouse2" = right click)
//                   axis2  -> { up, down, left, right } (each a list of keys), or { mouse: true } for mouse movement
export const INPUT_PRESETS = {
  default: {
    label: 'General (move, look, jump, attack)',
    actions: [
      { name: 'Move', type: 'axis2', keyboard: { up: K('KeyW', 'ArrowUp'), down: K('KeyS', 'ArrowDown'), left: K('KeyA', 'ArrowLeft'), right: K('KeyD', 'ArrowRight') }, gamepad: 'left', touch: { control: 'joystick' } },
      { name: 'Look', type: 'axis2', keyboard: { mouse: true }, gamepad: 'right', touch: { control: 'look' } },
      { name: 'Jump', type: 'button', keyboard: K('Space'), gamepad: K('A'), touch: { control: 'button', label: 'JUMP' } },
      { name: 'Attack', type: 'button', keyboard: K('Mouse0'), gamepad: K('RT', 'X'), touch: { control: 'button', label: 'ATK' } },
      { name: 'Alt', type: 'button', keyboard: K('Mouse2'), gamepad: K('LT', 'Y'), touch: { control: 'button', label: 'ALT' } },
      { name: 'Sprint', type: 'button', keyboard: K('ShiftLeft'), gamepad: K('LS', 'B'), touch: { control: 'button', label: 'RUN' } },
      { name: 'Interact', type: 'button', keyboard: K('KeyE'), gamepad: K('X'), touch: { control: 'button', label: 'E' } },
      { name: 'Reload', type: 'button', keyboard: K('KeyR'), gamepad: K('Y'), touch: { control: 'none' } },
      { name: 'Pause', type: 'button', keyboard: K('Escape'), gamepad: K('Start'), touch: { control: 'none' } },
    ],
  },
  platformer: {
    label: 'Platformer',
    actions: [
      { name: 'Move', type: 'axis2', keyboard: { up: K('KeyW', 'ArrowUp'), down: K('KeyS', 'ArrowDown'), left: K('KeyA', 'ArrowLeft'), right: K('KeyD', 'ArrowRight') }, gamepad: 'left', touch: { control: 'joystick' } },
      { name: 'Jump', type: 'button', keyboard: K('Space'), gamepad: K('A'), touch: { control: 'button', label: 'JUMP' } },
      { name: 'Run', type: 'button', keyboard: K('ShiftLeft'), gamepad: K('X', 'RB'), touch: { control: 'button', label: 'RUN' } },
      { name: 'Pause', type: 'button', keyboard: K('Escape'), gamepad: K('Start'), touch: { control: 'none' } },
    ],
  },
  shooter: {
    label: 'Shooter (FPS / third-person)',
    actions: [
      { name: 'Move', type: 'axis2', keyboard: { up: K('KeyW'), down: K('KeyS'), left: K('KeyA'), right: K('KeyD') }, gamepad: 'left', touch: { control: 'joystick' } },
      { name: 'Look', type: 'axis2', keyboard: { mouse: true }, gamepad: 'right', touch: { control: 'look' } },
      { name: 'Fire', type: 'button', keyboard: K('Mouse0'), gamepad: K('RT'), touch: { control: 'button', label: 'FIRE' } },
      { name: 'Jump', type: 'button', keyboard: K('Space'), gamepad: K('A'), touch: { control: 'button', label: 'JUMP' } },
      { name: 'Sprint', type: 'button', keyboard: K('ShiftLeft'), gamepad: K('LS'), touch: { control: 'button', label: 'RUN' } },
      { name: 'Reload', type: 'button', keyboard: K('KeyR'), gamepad: K('X'), touch: { control: 'button', label: 'R' } },
      { name: 'Pause', type: 'button', keyboard: K('Escape'), gamepad: K('Start'), touch: { control: 'none' } },
    ],
  },
  twinstick: {
    label: 'Top-down / twin-stick',
    actions: [
      { name: 'Move', type: 'axis2', keyboard: { up: K('KeyW'), down: K('KeyS'), left: K('KeyA'), right: K('KeyD') }, gamepad: 'left', touch: { control: 'joystick' } },
      { name: 'Aim', type: 'axis2', keyboard: { mouse: true }, gamepad: 'right', touch: { control: 'none' } },
      { name: 'Fire', type: 'button', keyboard: K('Mouse0'), gamepad: K('RT', 'RB'), touch: { control: 'button', label: 'FIRE' } },
      { name: 'Dash', type: 'button', keyboard: K('Space'), gamepad: K('A', 'LT'), touch: { control: 'button', label: 'DASH' } },
      { name: 'Pause', type: 'button', keyboard: K('Escape'), gamepad: K('Start'), touch: { control: 'none' } },
    ],
  },
  melee: {
    label: 'Action / melee combat',
    actions: [
      { name: 'Move', type: 'axis2', keyboard: { up: K('KeyW'), down: K('KeyS'), left: K('KeyA'), right: K('KeyD') }, gamepad: 'left', touch: { control: 'joystick' } },
      { name: 'Look', type: 'axis2', keyboard: { mouse: true }, gamepad: 'right', touch: { control: 'look' } },
      { name: 'Attack', type: 'button', keyboard: K('Mouse0'), gamepad: K('X', 'RB'), touch: { control: 'button', label: 'ATK' } },
      { name: 'Heavy', type: 'button', keyboard: K('Mouse2'), gamepad: K('Y', 'RT'), touch: { control: 'button', label: 'SPIN' } },
      { name: 'Dodge', type: 'button', keyboard: K('ShiftLeft'), gamepad: K('B'), touch: { control: 'button', label: 'ROLL' } },
      { name: 'Jump', type: 'button', keyboard: K('Space'), gamepad: K('A'), touch: { control: 'button', label: 'JUMP' } },
      { name: 'Pause', type: 'button', keyboard: K('Escape'), gamepad: K('Start'), touch: { control: 'none' } },
    ],
  },
  fighter: {
    label: '2D fighter / brawler',
    actions: [
      { name: 'Move', type: 'axis2', keyboard: { up: K('KeyW'), down: K('KeyS'), left: K('KeyA'), right: K('KeyD') }, gamepad: 'left', touch: { control: 'joystick' } },
      { name: 'Jump', type: 'button', keyboard: K('Space'), gamepad: K('A'), touch: { control: 'button', label: 'JUMP' } },
      { name: 'Punch', type: 'button', keyboard: K('KeyJ'), gamepad: K('X'), touch: { control: 'button', label: 'PUNCH' } },
      { name: 'Kick', type: 'button', keyboard: K('KeyK'), gamepad: K('Y', 'B'), touch: { control: 'button', label: 'KICK' } },
      { name: 'Pause', type: 'button', keyboard: K('Escape'), gamepad: K('Start'), touch: { control: 'none' } },
    ],
  },
  racing: {
    label: 'Racing',
    actions: [
      { name: 'Steer', type: 'axis2', keyboard: { up: K('KeyW', 'ArrowUp'), down: K('KeyS', 'ArrowDown'), left: K('KeyA', 'ArrowLeft'), right: K('KeyD', 'ArrowRight') }, gamepad: 'left', touch: { control: 'joystick' } },
      { name: 'Throttle', type: 'button', keyboard: K('KeyW'), gamepad: K('RT', 'A'), touch: { control: 'button', label: 'GAS' } },
      { name: 'Brake', type: 'button', keyboard: K('KeyS'), gamepad: K('LT', 'B'), touch: { control: 'button', label: 'BRAKE' } },
      { name: 'Drift', type: 'button', keyboard: K('Space'), gamepad: K('X', 'RB'), touch: { control: 'button', label: 'DRIFT' } },
      { name: 'Pause', type: 'button', keyboard: K('Escape'), gamepad: K('Start'), touch: { control: 'none' } },
    ],
  },
  flight: {
    label: 'Flight',
    actions: [
      { name: 'Pitch & roll', type: 'axis2', keyboard: { up: K('ArrowDown'), down: K('ArrowUp'), left: K('KeyA'), right: K('KeyD') }, gamepad: 'left', touch: { control: 'joystick' } },
      { name: 'Throttle up', type: 'button', keyboard: K('KeyW'), gamepad: K('RT'), touch: { control: 'button', label: '+' } },
      { name: 'Throttle down', type: 'button', keyboard: K('KeyS'), gamepad: K('LT'), touch: { control: 'button', label: '−' } },
      { name: 'Rudder left', type: 'button', keyboard: K('KeyQ'), gamepad: K('LB'), touch: { control: 'button', label: 'Q' } },
      { name: 'Rudder right', type: 'button', keyboard: K('KeyE'), gamepad: K('RB'), touch: { control: 'button', label: 'E' } },
      { name: 'Pause', type: 'button', keyboard: K('Escape'), gamepad: K('Start'), touch: { control: 'none' } },
    ],
  },
  runner: {
    label: 'Runner / one-button',
    actions: [
      { name: 'Jump', type: 'button', keyboard: K('Space'), gamepad: K('A'), touch: { control: 'button', label: 'JUMP' } },
      { name: 'Slide', type: 'button', keyboard: K('KeyS'), gamepad: K('B', 'Down'), touch: { control: 'button', label: 'SLIDE' } },
    ],
  },
  story: {
    label: 'Story / visual novel',
    actions: [
      { name: 'Advance', type: 'button', keyboard: K('Space'), gamepad: K('A'), touch: { control: 'none' } },
      { name: 'Choose up', type: 'button', keyboard: K('ArrowUp'), gamepad: K('Up'), touch: { control: 'none' } },
      { name: 'Choose down', type: 'button', keyboard: K('ArrowDown'), gamepad: K('Down'), touch: { control: 'none' } },
    ],
  },
};

export function defaultInput(preset = 'default') {
  const p = INPUT_PRESETS[preset] || INPUT_PRESETS.default;
  return { devices: { keyboard: true, gamepad: true, touch: false }, touch: { opacity: 0.55, size: 1 }, preset, actions: JSON.parse(JSON.stringify(p.actions)) };
}

export function normalizeInput(cfg) {
  const d = defaultInput(cfg?.preset);
  if (!cfg) return d;
  return { ...d, ...cfg, devices: { ...d.devices, ...(cfg.devices || {}) }, touch: { ...d.touch, ...(cfg.touch || {}) }, actions: Array.isArray(cfg.actions) ? cfg.actions : d.actions };
}

// Readable names for bindings (editor + tooltips).
export function keyLabel(code) {
  if (!code) return '';
  const m = { Space: 'Space', Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', ShiftLeft: 'Shift', ShiftRight: 'R-Shift', ControlLeft: 'Ctrl', AltLeft: 'Alt', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  return m[code] || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}

// Standard gamepad layout (Xbox names; PlayStation: A=✕ B=○ X=□ Y=△).
const PAD_INDEX = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, Back: 8, Start: 9, LS: 10, RS: 11, Up: 12, Down: 13, Left: 14, Right: 15, Home: 16 };
const DEAD = 0.18;

// ---------- on-screen touch controls ----------
const TOUCH_CSS = `
.bst-root { position: absolute; inset: 0; pointer-events: none; z-index: 15; touch-action: none; user-select: none; -webkit-user-select: none; font-family: "Bangers", Impact, system-ui, sans-serif; }
.bst-look { position: absolute; top: 0; right: 0; width: 55%; height: 100%; pointer-events: auto; }
.bst-stick { position: absolute; left: 6%; bottom: 8%; width: calc(150px * var(--s)); height: calc(150px * var(--s)); border-radius: 50%; pointer-events: auto;
  background: radial-gradient(circle, rgba(255,255,255,.12), rgba(255,255,255,.05)); border: 3px solid rgba(255,255,255,.5); opacity: var(--o); }
.bst-knob { position: absolute; left: 50%; top: 50%; width: 42%; height: 42%; margin: -21% 0 0 -21%; border-radius: 50%; background: rgba(255,255,255,.75); box-shadow: 0 2px 8px rgba(0,0,0,.4); }
.bst-buttons { position: absolute; right: 4%; bottom: 7%; width: calc(250px * var(--s)); height: calc(230px * var(--s)); pointer-events: none; }
.bst-btn { position: absolute; width: calc(74px * var(--s)); height: calc(74px * var(--s)); margin: calc(-37px * var(--s)) 0 0 calc(-37px * var(--s)); border-radius: 50%; pointer-events: auto;
  display: grid; place-items: center; color: #111; font-size: calc(17px * var(--s)); letter-spacing: .5px; background: rgba(255,255,255,.78); border: 3px solid #111; box-shadow: 3px 3px 0 #111; opacity: var(--o); }
.bst-btn.big { width: calc(96px * var(--s)); height: calc(96px * var(--s)); margin: calc(-48px * var(--s)) 0 0 calc(-48px * var(--s)); background: rgba(255,210,63,.9); font-size: calc(20px * var(--s)); }
.bst-btn.on { transform: scale(.9); background: #ffd23f; }
.bst-small { position: absolute; top: 3%; right: 3%; display: flex; gap: 8px; pointer-events: auto; }
.bst-small .bst-btn { position: static; margin: 0; width: calc(52px * var(--s)); height: calc(52px * var(--s)); font-size: calc(13px * var(--s)); }
`;

// Button slots around the big main button (bottom-right), as [x%, y%] inside .bst-buttons.
const SLOTS = [[72, 70], [38, 88], [44, 52], [80, 30], [14, 62], [50, 16], [18, 26]];

export class TouchControls {
  constructor(root, cfg, { preview = false } = {}) {
    this.root = root; this.cfg = cfg; this.preview = preview;
    this.buttons = new Map(); // action name -> held
    this.stick = { x: 0, y: 0, action: null };
    this.look = { dx: 0, dy: 0, action: null };
    const doc = root.ownerDocument;
    if (!doc.getElementById('bst-css')) { const s = doc.createElement('style'); s.id = 'bst-css'; s.textContent = TOUCH_CSS; doc.head.append(s); }
    const el = this.el = doc.createElement('div');
    el.className = 'bst-root';
    el.style.setProperty('--o', cfg.touch?.opacity ?? 0.55);
    // scale with the screen: full size on a ~420px-tall phone in landscape, smaller in a small editor viewport
    const fit = () => { const h = root.clientHeight || 420, w = root.clientWidth || 840; el.style.setProperty('--s', (cfg.touch?.size ?? 1) * Math.max(0.35, Math.min(1.3, h / 420, w / 840))); };
    fit();
    if (typeof ResizeObserver !== 'undefined') { this._ro = new ResizeObserver(fit); this._ro.observe(root); }
    root.append(el);
    this._build(doc);
  }
  _build(doc) {
    const acts = this.cfg.actions.filter((a) => a.touch && a.touch.control && a.touch.control !== 'none');
    const look = acts.find((a) => a.type === 'axis2' && a.touch.control === 'look');
    if (look) {
      const area = doc.createElement('div'); area.className = 'bst-look'; this.el.append(area);
      this.look.action = look.name;
      let last = null, id = null;
      area.addEventListener('pointerdown', (e) => { id = e.pointerId; last = [e.clientX, e.clientY]; area.setPointerCapture?.(id); e.preventDefault(); });
      area.addEventListener('pointermove', (e) => { if (e.pointerId !== id || !last) return; this.look.dx += e.clientX - last[0]; this.look.dy += e.clientY - last[1]; last = [e.clientX, e.clientY]; });
      const up = (e) => { if (e.pointerId === id) { id = null; last = null; } };
      area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
    }
    const stickAct = acts.find((a) => a.type === 'axis2' && a.touch.control === 'joystick');
    if (stickAct) {
      const base = doc.createElement('div'); base.className = 'bst-stick';
      const knob = doc.createElement('div'); knob.className = 'bst-knob'; base.append(knob);
      this.el.append(base);
      this.stick.action = stickAct.name;
      let id = null;
      const move = (e) => {
        const r = base.getBoundingClientRect(), R = r.width / 2;
        let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R;
        const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
        this.stick.x = x; this.stick.y = -y;
        knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
      };
      base.addEventListener('pointerdown', (e) => { id = e.pointerId; base.setPointerCapture?.(id); move(e); e.preventDefault(); });
      base.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
      const end = (e) => { if (e.pointerId !== id) return; id = null; this.stick.x = this.stick.y = 0; knob.style.transform = ''; };
      base.addEventListener('pointerup', end); base.addEventListener('pointercancel', end);
    }
    const btns = acts.filter((a) => a.type === 'button' && a.touch.control === 'button');
    const pad = doc.createElement('div'); pad.className = 'bst-buttons'; this.el.append(pad);
    const small = doc.createElement('div'); small.className = 'bst-small'; this.el.append(small);
    btns.forEach((a, i) => {
      const b = doc.createElement('div');
      b.className = 'bst-btn' + (i === 0 ? ' big' : '');
      b.textContent = a.touch.label || a.name.slice(0, 5).toUpperCase();
      if (a.touch.corner || /pause|menu/i.test(a.name)) small.append(b);
      else {
        const [x, y] = a.touch.slot != null && SLOTS[a.touch.slot] ? SLOTS[a.touch.slot] : SLOTS[i % SLOTS.length];
        b.style.left = x + '%'; b.style.top = y + '%';
        pad.append(b);
      }
      this.buttons.set(a.name, false);
      const on = (e) => { this.buttons.set(a.name, true); b.classList.add('on'); b.setPointerCapture?.(e.pointerId); e.preventDefault(); e.stopPropagation(); };
      const off = () => { this.buttons.set(a.name, false); b.classList.remove('on'); };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
    });
    if (this.preview) this.el.querySelectorAll('*').forEach((n) => { n.style.pointerEvents = 'none'; });
  }
  takeLook() { const d = [this.look.dx, this.look.dy]; this.look.dx = this.look.dy = 0; return d; }
  get used() { return this.stick.x !== 0 || this.stick.y !== 0 || [...this.buttons.values()].some(Boolean) || this.look.dx !== 0 || this.look.dy !== 0; }
  dispose() { this._ro?.disconnect(); this.el.remove(); }
}

export function isTouchDevice() {
  return typeof matchMedia !== 'undefined' && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1);
}

// ---------- runtime mapper ----------
// Polls the gamepad + touch controls each frame and turns them into action states and virtual key presses.
export class InputMapper {
  constructor(input, cfg, { uiRoot, showTouch } = {}) {
    this.input = input;
    this.cfg = normalizeInput(cfg);
    this.state = new Map(); // action -> { held, pressed, released, x, y }
    this.virtual = new Set(); // keyboard codes we are holding down for gamepad / touch
    this.device = 'keyboard';
    this.pad = null;
    const wantTouch = this.cfg.devices.touch && (showTouch || this.cfg.touch.alwaysShow || isTouchDevice());
    if (wantTouch && uiRoot) this.touch = new TouchControls(uiRoot, this.cfg);
    input.mapper = this;
    for (const a of this.cfg.actions) this.state.set(a.name, { held: false, pressed: false, released: false, x: 0, y: 0 });
  }

  _gamepad() {
    if (!this.cfg.devices.gamepad || typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    for (const p of navigator.getGamepads()) if (p && p.connected) return p;
    return null;
  }

  update(dt) {
    const input = this.input, cfg = this.cfg;
    const pad = this.pad = this._gamepad();
    const padBtn = (name) => { const b = pad?.buttons[PAD_INDEX[name]]; return b ? (b.pressed || b.value > 0.4) : false; };
    const stick = (which) => {
      if (!pad) return [0, 0];
      if (which === 'dpad') return [(padBtn('Right') ? 1 : 0) - (padBtn('Left') ? 1 : 0), (padBtn('Up') ? 1 : 0) - (padBtn('Down') ? 1 : 0)];
      const i = which === 'right' ? 2 : 0;
      let x = pad.axes[i] || 0, y = -(pad.axes[i + 1] || 0);
      const l = Math.hypot(x, y);
      if (l < DEAD) return [0, 0];
      const k = (l - DEAD) / (1 - DEAD) / l; return [x * k, y * k];
    };
    const keyHeld = (code) => (/^Mouse\d$/.test(code) ? input.mouse.buttons.has(+code.slice(5)) : input.down.has(code)) && !this.virtual.has(code);
    const want = new Set();
    let usedPad = false, usedTouch = false;
    const touch = this.touch;
    let lookDX = 0, lookDY = 0;

    for (const a of cfg.actions) {
      const s = this.state.get(a.name) || { held: false };
      const was = s.held;
      let held = false, x = 0, y = 0, fromOther = false;
      if (a.type === 'axis2') {
        const kb = a.keyboard || {};
        if (cfg.devices.keyboard !== false && !kb.mouse) {
          const any = (list) => (list || []).some(keyHeld);
          x = (any(kb.right) ? 1 : 0) - (any(kb.left) ? 1 : 0);
          y = (any(kb.up) ? 1 : 0) - (any(kb.down) ? 1 : 0);
        }
        if (kb.mouse && cfg.devices.keyboard !== false) { x = input.mouse.dx; y = -input.mouse.dy; }
        const [gx, gy] = cfg.devices.gamepad && a.gamepad ? stick(a.gamepad) : [0, 0];
        let tx = 0, ty = 0;
        if (touch && a.touch?.control === 'joystick' && touch.stick.action === a.name) { tx = touch.stick.x; ty = touch.stick.y; }
        if (touch && a.touch?.control === 'look' && touch.look.action === a.name) { const [dx, dy] = touch.takeLook(); tx = dx; ty = -dy; if (dx || dy) usedTouch = true; }
        if (gx || gy) { usedPad = true; fromOther = true; if (kb.mouse) { lookDX += gx * 900 * dt; lookDY += -gy * 900 * dt; x = gx * 15; y = gy * 15; } else { x = gx; y = gy; } }
        if (tx || ty) { usedTouch = true; fromOther = true; if (kb.mouse || a.touch?.control === 'look') { lookDX += tx * 1.6; lookDY += -ty * 1.6; x = tx; y = ty; } else { x = tx; y = ty; } }
        held = Math.hypot(x, y) > 0.2;
        // press the keyboard keys of this direction for scripts that read keys
        if (fromOther && !kb.mouse) {
          if (x > 0.35) (kb.right || []).slice(0, 1).forEach((c) => want.add(c));
          if (x < -0.35) (kb.left || []).slice(0, 1).forEach((c) => want.add(c));
          if (y > 0.35) (kb.up || []).slice(0, 1).forEach((c) => want.add(c));
          if (y < -0.35) (kb.down || []).slice(0, 1).forEach((c) => want.add(c));
        }
      } else {
        const keys = Array.isArray(a.keyboard) ? a.keyboard : [];
        const kHeld = cfg.devices.keyboard !== false && keys.some(keyHeld);
        const pHeld = cfg.devices.gamepad && Array.isArray(a.gamepad) && a.gamepad.some(padBtn);
        const tHeld = !!(touch && touch.buttons.get(a.name));
        if (pHeld) usedPad = true;
        if (tHeld) usedTouch = true;
        held = kHeld || pHeld || tHeld;
        if ((pHeld || tHeld) && keys[0]) want.add(keys[0]);
      }
      this.state.set(a.name, { held, pressed: held && !was, released: !held && was, x, y });
    }
    if (usedPad) this.device = 'gamepad';
    else if (usedTouch) this.device = 'touch';
    if (lookDX || lookDY) { input.mouse.dx += lookDX; input.mouse.dy += lookDY; }
    this._sync(want);
    input.virtualLook = this.device !== 'keyboard';
  }

  // press / release virtual keys and mouse buttons as real-looking events, so everything (scripts, dialogue) sees them
  _sync(want) {
    const win = this.input.target?.ownerDocument?.defaultView || globalThis;
    for (const code of want) {
      if (this.virtual.has(code)) continue;
      this.virtual.add(code);
      if (/^Mouse\d$/.test(code)) { const b = +code.slice(5); this.input.mouse.buttons.add(b); this.input.mouse.justDown.add(b); }
      else win.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    }
    for (const code of [...this.virtual]) {
      if (want.has(code)) continue;
      this.virtual.delete(code);
      if (/^Mouse\d$/.test(code)) this.input.mouse.buttons.delete(+code.slice(5));
      else win.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    }
  }

  action(name) { return !!this.state.get(name)?.held; }
  pressed(name) { return !!this.state.get(name)?.pressed; }
  released(name) { return !!this.state.get(name)?.released; }
  vector(name) { const s = this.state.get(name); return { x: s?.x || 0, y: s?.y || 0 }; }
  vibrate(strength = 0.5, ms = 150) { this.pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength }).catch?.(() => {}); }
  dispose() {
    this._sync(new Set());
    this.touch?.dispose();
  }
}
