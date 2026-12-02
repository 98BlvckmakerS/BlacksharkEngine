// Input Setup: turn control types on/off (keyboard & mouse, gamepad, touch), pick a preset, bind every action.
// Saves to project.json "input". The runtime (runtime/input-map.js) does the rest.
import { state, call, el, toast, log } from './state.js';
import { INPUT_PRESETS, ACTION_TYPES, GAMEPAD_BUTTONS, GAMEPAD_STICKS, TOUCH_CONTROLS, normalizeInput, defaultInput, keyLabel, TouchControls } from '/runtime/input-map.js';

const PAD_LAYOUT = { // [x%, y%] on the controller drawing
  LT: [18, 8], LB: [18, 20], RT: [82, 8], RB: [82, 20], Back: [40, 40], Home: [50, 40], Start: [60, 40],
  Y: [80, 33], X: [72, 46], B: [88, 46], A: [80, 59], Up: [27, 52], Down: [27, 72], Left: [19, 62], Right: [35, 62], LS: [20, 42], RS: [64, 72],
};

export async function openInputSetup() {
  if (!state.project) return;
  let cfg = normalizeInput(state.project.meta.input || (state.project.meta.mode === '2d' ? defaultInput('platformer') : null));
  cfg = JSON.parse(JSON.stringify(cfg));
  let dirty = false;
  const body = el('div', { class: 'inp-body' });
  const close = () => { cancelAnimationFrame(raf); wrap.remove(); window.removeEventListener('keydown', escKey, true); };
  const save = async () => {
    const next = { ...state.project.meta, input: cfg };
    await call('project:saveMeta', next);
    state.project.meta = next;
    dirty = false;
    toast('Input saved');
    log('info', `Input saved: ${Object.entries(cfg.devices).filter(([, v]) => v).map(([k]) => k).join(', ')} · ${cfg.actions.length} actions`);
    render();
  };
  const wrap = el('div', { class: 'modal' },
    el('div', { class: 'modal-card wide-card inp-card' },
      el('div', { class: 'modal-head' }, el('span', {}, '🎮 Input setup'),
        el('div', { class: 'row-gap' },
          el('button', { class: 'primary', onclick: save }, 'Save'),
          el('button', { class: 'small', onclick: () => { if (!dirty || confirm('Close without saving?')) close(); } }, 'Close'))),
      body));
  const escKey = (e) => { if (e.key === 'Escape' && !capturing) { e.stopPropagation(); if (!dirty || confirm('Close without saving?')) close(); } };
  window.addEventListener('keydown', escKey, true);
  document.body.append(wrap);
  const change = () => { dirty = true; render(); };

  // ---- key capture ----
  let capturing = null;
  function capture(onKey) {
    const tip = el('div', { class: 'inp-capture' }, el('div', {}, 'Press a key, or click a mouse button here'), el('small', {}, 'Esc cancels'));
    wrap.append(tip);
    capturing = true;
    const done = (code) => { tip.remove(); window.removeEventListener('keydown', kd, true); capturing = null; if (code) onKey(code); };
    const kd = (e) => { e.preventDefault(); e.stopPropagation(); done(e.code === 'Escape' ? null : e.code); };
    window.addEventListener('keydown', kd, true);
    tip.addEventListener('mousedown', (e) => { e.preventDefault(); done('Mouse' + e.button); });
    tip.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const chip = (label, onRemove, cls = '') => el('span', { class: 'inp-chip ' + cls }, label, onRemove ? el('b', { title: 'Remove', onclick: onRemove }, '×') : '');
  const keyList = (list, set) => el('div', { class: 'inp-chips' },
    ...(list || []).map((k, i) => chip(keyLabel(k), () => { const n = [...list]; n.splice(i, 1); set(n); })),
    el('button', { class: 'inp-add', title: 'Add a key', onclick: () => capture((code) => { if (!(list || []).includes(code)) set([...(list || []), code]); }) }, '+'));

  // ---- cells per device ----
  function keyboardCell(a) {
    if (a.type === 'axis2') {
      const kb = a.keyboard || {};
      const mouse = el('label', { class: 'inp-check' }, el('input', { type: 'checkbox', checked: !!kb.mouse, onchange: (e) => { a.keyboard = e.target.checked ? { mouse: true } : { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] }; change(); } }), 'Mouse movement');
      if (kb.mouse) return el('div', {}, mouse);
      return el('div', { class: 'inp-dirs' }, mouse,
        ...['up', 'down', 'left', 'right'].map((d) => el('div', { class: 'inp-dir' }, el('span', {}, { up: '↑', down: '↓', left: '←', right: '→' }[d]), keyList(kb[d], (n) => { a.keyboard = { ...kb, [d]: n }; change(); }))));
    }
    return keyList(a.keyboard, (n) => { a.keyboard = n; change(); });
  }
  function gamepadCell(a) {
    if (a.type === 'axis2') {
      const s = el('select', { onchange: (e) => { a.gamepad = e.target.value || null; change(); } },
        el('option', { value: '' }, '(none)'), ...GAMEPAD_STICKS.map((k) => el('option', { value: k, selected: a.gamepad === k }, k === 'dpad' ? 'D-pad' : `${k[0].toUpperCase() + k.slice(1)} stick`)));
      return s;
    }
    const list = Array.isArray(a.gamepad) ? a.gamepad : [];
    const add = el('select', { class: 'inp-padadd', onchange: (e) => { if (e.target.value && !list.includes(e.target.value)) { a.gamepad = [...list, e.target.value]; change(); } } },
      el('option', { value: '' }, '+'), ...GAMEPAD_BUTTONS.filter((b) => !list.includes(b)).map((b) => el('option', { value: b }, b)));
    return el('div', { class: 'inp-chips' }, ...list.map((b, i) => chip(b, () => { const n = [...list]; n.splice(i, 1); a.gamepad = n; change(); }, 'pad')), add);
  }
  function touchCell(a) {
    const t = a.touch || { control: 'none' };
    const opts = a.type === 'axis2' ? ['joystick', 'look', 'none'] : ['button', 'none'];
    const s = el('select', { onchange: (e) => { a.touch = { ...t, control: e.target.value }; change(); } }, ...opts.map((k) => el('option', { value: k, selected: t.control === k }, TOUCH_CONTROLS[k])));
    const label = t.control === 'button' ? el('input', { class: 'inp-label', value: t.label || '', placeholder: a.name.slice(0, 5).toUpperCase(), maxlength: 8, onchange: (e) => { a.touch = { ...t, label: e.target.value.toUpperCase() }; change(); } }) : '';
    return el('div', { class: 'row-gap' }, s, label);
  }

  // ---- previews ----
  let padEls = {};
  function padPreview() {
    const names = {};
    for (const a of cfg.actions) {
      if (Array.isArray(a.gamepad)) for (const b of a.gamepad) (names[b] ||= []).push(a.name);
      if (typeof a.gamepad === 'string') { const k = a.gamepad === 'left' ? 'LS' : a.gamepad === 'right' ? 'RS' : 'Up'; (names[k] ||= []).push(a.name); }
    }
    padEls = {};
    const box = el('div', { class: 'inp-pad' }, el('div', { class: 'inp-pad-body' }));
    for (const [b, [x, y]] of Object.entries(PAD_LAYOUT)) {
      const n = el('div', { class: 'inp-pad-btn' + (names[b] ? ' used' : ''), style: `left:${x}%;top:${y}%`, title: names[b]?.join(', ') || 'unused' },
        el('b', {}, b === 'Up' ? '▲' : b === 'Down' ? '▼' : b === 'Left' ? '◀' : b === 'Right' ? '▶' : b), names[b] ? el('span', {}, names[b].join(' / ')) : '');
      padEls[b] = n; box.append(n);
    }
    return box;
  }
  let touchPreview = null;
  function phonePreview() {
    const screen = el('div', { class: 'inp-phone-screen' }, el('div', { class: 'inp-phone-game' }, 'your game'));
    touchPreview?.dispose();
    touchPreview = new TouchControls(screen, cfg, { preview: true });
    return el('div', { class: 'inp-phone' }, screen);
  }

  function render() {
    body.innerHTML = '';
    const dev = (key, icon, label, hint) => el('button', { class: 'inp-dev' + (cfg.devices[key] ? ' on' : ''), onclick: () => { cfg.devices[key] = !cfg.devices[key]; change(); } },
      el('div', { class: 'inp-dev-icon' }, icon), el('div', {}, el('b', {}, label), el('small', {}, cfg.devices[key] ? 'On' : 'Off · ' + hint)));
    const preset = el('select', {}, el('option', { value: '' }, 'Load a preset…'), ...Object.entries(INPUT_PRESETS).map(([k, p]) => el('option', { value: k }, p.label)));
    preset.addEventListener('change', () => {
      if (!preset.value) return;
      if (!confirm(`Replace all actions with the "${INPUT_PRESETS[preset.value].label}" preset?`)) { preset.value = ''; return; }
      cfg.actions = JSON.parse(JSON.stringify(INPUT_PRESETS[preset.value].actions)); cfg.preset = preset.value; change();
    });
    const cols = [cfg.devices.keyboard && 'keyboard', cfg.devices.gamepad && 'gamepad', cfg.devices.touch && 'touch'].filter(Boolean);
    const head = el('tr', {}, el('th', {}, 'Action'), el('th', {}, 'Type'),
      ...cols.map((c) => el('th', {}, { keyboard: '⌨ Keyboard & mouse', gamepad: '🎮 Gamepad', touch: '📱 Touch' }[c])), el('th', {}, ''));
    const rows = cfg.actions.map((a, i) => el('tr', {},
      el('td', {}, el('input', { class: 'inp-name', value: a.name, onchange: (e) => { a.name = e.target.value.trim() || a.name; change(); } })),
      el('td', {}, el('select', { onchange: (e) => { a.type = e.target.value; a.keyboard = a.type === 'axis2' ? { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] } : ['Space']; a.gamepad = a.type === 'axis2' ? 'left' : ['A']; a.touch = { control: a.type === 'axis2' ? 'joystick' : 'button' }; change(); } },
        ...Object.entries(ACTION_TYPES).map(([k, l]) => el('option', { value: k, selected: a.type === k }, l)))),
      ...cols.map((c) => el('td', {}, c === 'keyboard' ? keyboardCell(a) : c === 'gamepad' ? gamepadCell(a) : touchCell(a))),
      el('td', {}, el('button', { class: 'small', title: 'Move up', disabled: i === 0, onclick: () => { cfg.actions.splice(i - 1, 0, cfg.actions.splice(i, 1)[0]); change(); } }, '↑'),
        el('button', { class: 'small danger', title: 'Delete action', onclick: () => { cfg.actions.splice(i, 1); change(); } }, '✕'))));
    const table = el('table', { class: 'inp-table' }, el('thead', {}, head), el('tbody', {}, ...rows));
    const addBtn = el('button', { onclick: () => { cfg.actions.push({ name: 'New action', type: 'button', keyboard: [], gamepad: [], touch: { control: 'button' } }); change(); } }, '+ Add action');

    const side = el('div', { class: 'inp-side' });
    if (cfg.devices.touch) {
      side.append(el('h4', {}, '📱 Mobile layout'), phonePreview(),
        el('div', { class: 'field' }, el('span', {}, 'Opacity'), el('input', { type: 'range', min: 0.2, max: 1, step: 0.05, value: cfg.touch.opacity, oninput: (e) => { cfg.touch.opacity = +e.target.value; change(); } })),
        el('div', { class: 'field' }, el('span', {}, 'Size'), el('input', { type: 'range', min: 0.6, max: 1.6, step: 0.05, value: cfg.touch.size, oninput: (e) => { cfg.touch.size = +e.target.value; change(); } })),
        el('label', { class: 'inp-check' }, el('input', { type: 'checkbox', checked: !!cfg.touch.alwaysShow, onchange: (e) => { cfg.touch.alwaysShow = e.target.checked; change(); } }), 'Always show (also on PC; good for testing in Play mode)'),
        el('p', { class: 'muted' }, 'Touch controls appear by themselves on phones and tablets.'));
    }
    if (cfg.devices.gamepad) {
      side.append(el('h4', {}, '🎮 Gamepad ', el('span', { class: 'muted', id: 'inp-pad-status' }, '')), padPreview(),
        el('p', { class: 'muted' }, 'Xbox names. PlayStation: A = ✕, B = ○, X = □, Y = △. Press buttons on a connected pad to see them light up.'));
    }
    if (!cfg.devices.touch && !cfg.devices.gamepad) side.append(el('p', { class: 'muted' }, 'Turn on Gamepad or Touch to see their layouts here.'));

    body.append(
      el('div', { class: 'inp-top' },
        dev('keyboard', '⌨', 'Keyboard & mouse', 'PC players'),
        dev('gamepad', '🎮', 'Gamepad', 'Xbox / PlayStation / Switch pads'),
        dev('touch', '📱', 'Touch (mobile)', 'on-screen buttons for phones'),
        el('div', { class: 'inp-preset' }, preset, el('small', { class: 'muted' }, dirty ? '● unsaved changes' : 'Saved in project.json'))),
      el('div', { class: 'inp-main' },
        el('div', { class: 'inp-left' }, table, addBtn,
          el('p', { class: 'muted' }, 'Scripts: this.game.input.action("Jump"), actionPressed("Jump"), vector("Move") → {x, y}. ',
            'Gamepad and touch also press each action\'s first keyboard key, so scripts that read keys work on every device.')),
        side));
  }

  // live gamepad highlight
  let raf = 0;
  const IDX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right', 'Home'];
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const pad = [...(navigator.getGamepads?.() || [])].find((p) => p?.connected);
    const status = document.getElementById('inp-pad-status');
    if (status) status.textContent = pad ? `· ${pad.id.split('(')[0].trim()} connected` : '· no pad connected';
    IDX.forEach((b, i) => padEls[b]?.classList.toggle('live', !!(pad?.buttons[i]?.pressed)));
    if (pad) { padEls.LS?.classList.toggle('live', Math.hypot(pad.axes[0], pad.axes[1]) > 0.3 || !!pad.buttons[10]?.pressed); padEls.RS?.classList.toggle('live', Math.hypot(pad.axes[2], pad.axes[3]) > 0.3 || !!pad.buttons[11]?.pressed); }
  };
  render();
  tick();
  return { close, get cfg() { return cfg; }, save };
}
