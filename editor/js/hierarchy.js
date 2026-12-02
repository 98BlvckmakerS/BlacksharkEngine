// Hierarchy: tree of scene objects. Click to select, double-click to rename, drag to re-parent.
import { state, on, el, childrenOf, selectObject, setParent, updateObject, addObject, getObject } from './state.js';
import { OBJECT_TYPES } from '/runtime/engine.js';

const ICON = { sprite: '🖼', box: '■', sphere: '●', cylinder: '▮', capsule: '⬮', cone: '▲', torus: '◯', plane: '▭', model: '◆', light: '☀', camera: '🎥', empty: '○', vfx: '✨' };

export function initHierarchy() {
  const root = document.getElementById('hierarchy');
  const addBtn = document.getElementById('add-btn');
  const menu = document.getElementById('add-menu');
  for (const [type, label] of Object.entries(OBJECT_TYPES)) {
    menu.append(el('button', { onclick: () => { menu.classList.add('hidden'); add(type); } }, `${ICON[type]}  ${label}`));
  }
  addBtn.addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('hidden'); });
  document.addEventListener('click', () => menu.classList.add('hidden'));

  function add(type) {
    const parent = state.selection && getObject(state.selection)?.type === 'empty' ? state.selection : null;
    const extra = parent ? { parent } : {};
    if (state.project?.meta?.mode === '2d') {
      // 2D: new objects sit on the z = 0 plane; cameras are orthographic
      if (type === 'camera') extra.props = { projection: 'orthographic' };
      else if (!['light'].includes(type)) extra.transform = { position: [0, type === 'plane' ? -3 : 0, 0], ...(type === 'plane' ? { rotation: [90, 0, 0], scale: [20, 1, 1] } : {}) };
    }
    addObject(type, extra);
  }

  let renaming = null;
  function render() {
    root.innerHTML = '';
    if (!state.scene) return;
    const walk = (pid, depth) => {
      for (const def of childrenOf(pid)) {
        const node = el('div', { class: 'node' + (def.id === state.selection ? ' selected' : ''), draggable: 'true', 'data-id': def.id, style: `padding-left:${6 + depth * 14}px` });
        node.append(el('span', { class: 'icon' }, ICON[def.type] || '•'));
        if (renaming === def.id) {
          const input = el('input', { value: def.name });
          const finish = (ok) => { renaming = null; if (ok && input.value.trim() && input.value.trim() !== def.name) updateObject(def.id, { name: input.value.trim() }); else render(); };
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); e.stopPropagation(); });
          input.addEventListener('blur', () => finish(true));
          node.append(input);
          setTimeout(() => { input.focus(); input.select(); });
        } else {
          node.append(el('span', { class: def.visible === false ? 'hidden-obj' : '' }, def.name));
          if (def.scripts?.length) node.append(el('span', { class: 'muted', title: def.scripts.map((s) => s.src).join(', ') }, '{ }'));
          if (def.physics?.body && def.physics.body !== 'none') node.append(el('span', { class: 'muted', title: 'physics: ' + def.physics.body }, '⚙'));
        }
        node.addEventListener('click', () => selectObject(def.id));
        node.addEventListener('dblclick', () => { renaming = def.id; render(); });
        node.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/blackshark-object', def.id); });
        node.addEventListener('dragover', (e) => { e.preventDefault(); node.classList.add('drop'); });
        node.addEventListener('dragleave', () => node.classList.remove('drop'));
        node.addEventListener('drop', (e) => {
          e.preventDefault(); e.stopPropagation(); node.classList.remove('drop');
          const id = e.dataTransfer.getData('text/blackshark-object');
          const asset = e.dataTransfer.getData('text/blackshark-asset');
          if (id) setParent(id, def.id);
          else if (asset && asset.endsWith('.js')) updateObject(def.id, { scripts: [...(def.scripts || []), { src: asset, params: {} }] });
        });
        root.append(node);
        walk(def.id, depth + 1);
      }
    };
    walk(null, 0);
    const rootDrop = el('div', { class: 'root-drop' });
    rootDrop.addEventListener('dragover', (e) => e.preventDefault());
    rootDrop.addEventListener('drop', (e) => { const id = e.dataTransfer.getData('text/blackshark-object'); if (id) setParent(id, null); });
    rootDrop.addEventListener('click', () => selectObject(null));
    root.append(rootDrop);
  }

  on('scene', (info) => { if (!info?.transformOnly) render(); });
  on('selection', render);
  on('renameSelected', () => { if (state.selection) { renaming = state.selection; render(); } });
  render();
}
