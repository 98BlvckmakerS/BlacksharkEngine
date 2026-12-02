// Editor layout: drag the edges between panels to resize them, drag a panel's title bar onto another panel to
// swap their places, and use the Layout menu to show/hide panels or reset. Saved in localStorage.
const KEY = 'editor:layout';
const PANELS = { left: 'Hierarchy', right: 'Inspector', bottom: 'Assets / Console / Git', claude: 'Claude' };
const AREAS = ['left', 'right', 'bottom', 'claude'];
const SIZE_VAR = { left: 'c1', right: 'c3', claude: 'c4', bottom: 'r3' };
const DEFAULT = () => ({ at: { left: 'left', right: 'right', bottom: 'bottom', claude: 'claude' }, size: { c1: 240, c3: 300, c4: 360, r3: 240 }, hidden: {} });
const MIN = { c1: 150, c3: 200, c4: 240, r3: 110 };

export function initLayout() {
  const ed = document.getElementById('editor');
  let L;
  try { L = { ...DEFAULT(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { L = DEFAULT(); }
  if (!AREAS.every((a) => Object.values(L.at).includes(a))) L.at = DEFAULT().at;
  const save = () => localStorage.setItem(KEY, JSON.stringify(L));
  const panel = (id) => document.getElementById(id);
  const areaOf = (id) => L.at[id];

  // ---- gutters ----
  const gutters = {
    c1: mk('v'), c3: mk('v'), c4: mk('v'), r3: mk('h'),
  };
  function mk(dir) { const g = document.createElement('div'); g.className = `lay-gutter lay-${dir}`; ed.appendChild(g); return g; }

  function apply() {
    const sz = (v, area) => (isHidden(area) ? 0 : L.size[v]);
    ed.style.setProperty('--c1', sz('c1', 'left') + 'px');
    ed.style.setProperty('--c3', sz('c3', 'right') + 'px');
    ed.style.setProperty('--c4', sz('c4', 'claude') + 'px');
    ed.style.setProperty('--r3', sz('r3', 'bottom') + 'px');
    for (const id of AREAS) {
      const p = panel(id), a = areaOf(id);
      p.style.gridArea = a;
      p.classList.toggle('lay-hidden', !!L.hidden[id]);
      for (const x of AREAS) p.classList.toggle('at-' + x, x === a);
    }
    requestAnimationFrame(place);
  }
  function isHidden(area) { const id = AREAS.find((i) => L.at[i] === area); return !!L.hidden[id]; }

  // put the gutters on the panel edges
  function place() {
    const R = ed.getBoundingClientRect(), get = (area) => panel(AREAS.find((i) => L.at[i] === area)).getBoundingClientRect();
    const c = document.getElementById('center').getBoundingClientRect();
    const right = get('right'), claude = get('claude'), bottom = get('bottom');
    const vs = (g, x, top, bot, hide) => { Object.assign(g.style, { left: (x - R.left - 3) + 'px', top: (top - R.top) + 'px', height: (bot - top) + 'px', display: hide ? 'none' : '' }); };
    vs(gutters.c1, c.left, c.top, c.bottom, isHidden('left'));
    vs(gutters.c3, right.left || c.right, c.top, c.bottom, isHidden('right'));
    vs(gutters.c4, claude.left, claude.top, claude.bottom, isHidden('claude'));
    Object.assign(gutters.r3.style, { left: (bottom.left - R.left) + 'px', width: bottom.width + 'px', top: (bottom.top - R.top - 3) + 'px', display: isHidden('bottom') ? 'none' : '' });
  }
  new ResizeObserver(place).observe(ed);

  for (const [v, g] of Object.entries(gutters)) {
    g.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { g.setPointerCapture(e.pointerId); } catch { /* synthetic event */ } g.classList.add('drag');
      const start = v === 'r3' ? e.clientY : e.clientX, from = L.size[v];
      const sign = v === 'c1' ? 1 : -1; // left column grows to the right; the others grow to the left / up
      const R = ed.getBoundingClientRect(), max = v === 'r3' ? R.height * 0.7 : R.width * 0.45;
      const move = (ev) => {
        const d = (v === 'r3' ? ev.clientY : ev.clientX) - start;
        L.size[v] = Math.round(Math.max(MIN[v], Math.min(max, from + sign * d)));
        apply();
      };
      const up = () => { g.classList.remove('drag'); g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); save(); };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
    });
    g.addEventListener('dblclick', () => { L.size[v] = DEFAULT().size[v]; apply(); save(); });
    g.title = 'Drag to resize · double-click to reset';
  }

  // ---- drag a panel's title bar onto another panel to swap them ----
  for (const id of AREAS) {
    const head = panel(id).querySelector('.panel-head, .tabs');
    if (!head) continue;
    head.classList.add('lay-handle');
    head.title = head.title || 'Drag onto another panel to swap places';
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button, select, input, textarea, .dropdown')) return;
      const sx = e.clientX, sy = e.clientY;
      let ghost = null, target = null;
      const move = (ev) => {
        if (!ghost) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return;
          ghost = document.createElement('div'); ghost.className = 'lay-ghost'; ghost.textContent = PANELS[id];
          document.body.appendChild(ghost); document.body.classList.add('lay-dragging');
        }
        ghost.style.left = ev.clientX + 12 + 'px'; ghost.style.top = ev.clientY + 8 + 'px';
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#left, #right, #bottom, #claude');
        const t = over && over.id !== id ? over.id : null;
        if (t !== target) { if (target) panel(target).classList.remove('lay-drop'); target = t; if (target) panel(target).classList.add('lay-drop'); }
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        if (ghost) { ghost.remove(); document.body.classList.remove('lay-dragging'); }
        if (target) { panel(target).classList.remove('lay-drop'); [L.at[id], L.at[target]] = [L.at[target], L.at[id]]; apply(); save(); }
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
  }

  // ---- Layout menu ----
  const btn = document.getElementById('tb-layout'), menu = document.getElementById('layout-menu');
  function renderMenu() {
    menu.innerHTML = '';
    for (const id of AREAS) {
      const b = document.createElement('button');
      b.textContent = (L.hidden[id] ? '☐ ' : '☑ ') + PANELS[id];
      b.onclick = (e) => { e.stopPropagation(); L.hidden[id] = !L.hidden[id]; apply(); save(); renderMenu(); };
      menu.appendChild(b);
    }
    const r = document.createElement('button'); r.textContent = '↺ Reset layout';
    r.onclick = () => { L = DEFAULT(); apply(); save(); renderMenu(); menu.classList.add('hidden'); };
    const hint = document.createElement('div'); hint.className = 'lay-hint';
    hint.textContent = 'Drag edges to resize. Drag a panel title onto another panel to swap them.';
    menu.append(r, hint);
  }
  btn?.addEventListener('click', (e) => { e.stopPropagation(); renderMenu(); menu.classList.toggle('hidden'); });
  document.addEventListener('click', (e) => { if (!menu?.contains(e.target)) menu?.classList.add('hidden'); });

  apply();
  return {
    get state() { return JSON.parse(JSON.stringify(L)); },
    set(next) { L = { ...DEFAULT(), ...next }; apply(); save(); },
    swap(a, b) { [L.at[a], L.at[b]] = [L.at[b], L.at[a]]; apply(); save(); },
    reset() { L = DEFAULT(); apply(); save(); },
  };
}
