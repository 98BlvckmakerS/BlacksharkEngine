// Bottom panels: Assets and Console.
import { state, on, emit, el, call, log, toast, promptText, newScene } from './state.js';
import { openCode } from './code-editor.js';
import { createAsset, openAssetEditor, isGraph, isVfxFile, VFX_PRESET_NAMES } from './assets.js';
import { popupMenu } from './graph-canvas.js';

const CATS = [
  ['all', 'All', () => true],
  ['scenes', 'Scenes', (p) => p.startsWith('scenes/')],
  ['scripts', 'Scripts', (p) => p.startsWith('scripts/') && p.endsWith('.js')],
  ['graphs', 'Graphs & AI', (p) => /\.(vs|bt|anim)\.json$/i.test(p)],
  ['vfx', 'VFX', (p) => /\.vfx\.json$/i.test(p)],
  ['dialogue', 'Dialogue', (p) => /\.dialogue\.json$/i.test(p)],
  ['models', 'Models', (p) => /\.(glb|gltf|fbx|obj)$/i.test(p)],
  ['textures', 'Textures', (p) => /\.(png|jpe?g|webp|hdr|ktx2|tga|bmp)$/i.test(p)],
  ['audio', 'Audio', (p) => /\.(mp3|ogg|wav|m4a)$/i.test(p)],
  ['other', 'Project files', (p) => !/^(scenes|scripts|assets)\//.test(p)],
];
const ICON = (p) => /\.scene\.json$/.test(p) ? '🗺' : /\.vs\.json$/.test(p) ? '🧩' : /\.bt\.json$/.test(p) ? '🧠' : /\.anim\.json$/.test(p) ? '🏃' : /\.vfx\.json$/.test(p) ? '✨' : /\.dialogue\.json$/.test(p) ? '💬' : p.endsWith('.js') ? '📜' : /\.(glb|gltf|fbx|obj)$/i.test(p) ? '🧊'
  : /\.(png|jpe?g|webp|tga|bmp)$/i.test(p) ? '🖼' : /\.(mp3|ogg|wav|m4a)$/i.test(p) ? '🔊' : /\.md$/.test(p) ? '📝' : '📄';

export function initAssets(viewport) {
  const root = document.getElementById('tab-assets');
  let cat = 'all', files = [];

  async function refresh() {
    if (!state.project) return;
    files = await call('project:list', '.').catch((e) => { log('error', e.message); return []; });
    render();
  }

  function render() {
    root.innerHTML = '';
    const cats = el('div', { class: 'cats' }, CATS.map(([id, label, fn]) => el('div', { class: 'cat' + (cat === id ? ' active' : ''), onclick: () => { cat = id; render(); } },
      el('span', {}, label), el('span', { class: 'muted' }, String(files.filter((f) => fn(f.path)).length)))));
    const fn = CATS.find((c) => c[0] === cat)[2];
    const grid = el('div', { class: 'grid' });
    for (const f of files.filter((x) => fn(x.path))) {
      const item = el('div', { class: 'asset', draggable: 'true', title: `${f.path}\n${(f.size / 1024).toFixed(1)} KB` },
        el('div', { class: 'thumb' }, ICON(f.path)),
        el('div', { class: 'name' }, f.path.split('/').pop()),
        el('button', { class: 'del small', title: 'Delete file', onclick: async (e) => {
          e.stopPropagation();
          if (!confirm(`Delete ${f.path}? (You can get it back from Source Control history if it was committed.)`)) return;
          await call('project:remove', f.path); refresh();
        } }, '✕'));
      if (/\.(png|jpe?g|webp)$/i.test(f.path)) {
        item.querySelector('.thumb').innerHTML = '';
        item.querySelector('.thumb').append(el('img', { src: 'blackshark://project/' + f.path + '?t=' + f.mtime, style: 'max-height:46px;max-width:100%' }));
      }
      item.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/blackshark-asset', f.path));
      item.addEventListener('dblclick', () => openAsset(f.path));
      grid.append(item);
    }
    if (!grid.children.length) grid.append(el('div', { class: 'empty-note' }, 'Nothing here yet. Import files or drag them in from Explorer.'));
    const bar = el('div', { class: 'bar' },
      el('button', { title: 'Models (FBX, glTF/GLB, OBJ), textures, audio, scripts, Unity .unitypackage, Unreal .uasset', onclick: () => runImport('project:import') }, 'Import…'),
      el('button', { title: 'A Unity project or its Assets folder', onclick: () => runImport('project:importFolder') }, 'Import Unity folder…'),
      el('button', { title: 'Make sprites, portraits, comic panels and backgrounds with Gemini or fal', onclick: () => import('./imagegen.js').then((m) => m.openGenerateDialog()) }, '✨ Generate image…'),
      el('button', { class: 'primary', onclick: (e) => newMenu(e) }, '+ New ▾'),
      el('button', { onclick: () => call('project:reveal', '.') }, 'Show in Explorer'),
      el('span', { class: 'muted', style: 'margin-left:auto;align-self:center' }, 'Double-click to open · drag models / VFX into the scene · drag scripts, graphs and AI onto objects'));
    root.append(el('div', { class: 'assets' }, cats, el('div', { class: 'main' }, bar, grid)));
  }

  async function runImport(channel) {
    toast('Importing… (Unreal files can take a few minutes)');
    try {
      const r = await call(channel);
      if (r.length) log('info', 'Imported ' + r.join(', '));
      refresh(); emit('assetsChanged');
      if (r.length) { cat = 'models'; render(); }
    } catch (e) { toast(e.message, true); log('error', e.message); }
  }

  function newMenu(e) {
    const items = [
      { label: 'Script (JavaScript)', act: 'script', hint: 'Code attached to objects' },
      { label: 'Visual script (nodes)', act: 'visualScript', hint: 'Blueprint-style node graph, attached like a script' },
      { label: 'AI behaviour tree', act: 'behaviourTree', hint: 'Enemy / NPC brain: chase, patrol, wander, attack…' },
      { label: 'Anim graph (state machine)', act: 'animGraph', hint: 'Idle / walk / run / jump states for a model' },
      { label: 'VFX effect (particles)', act: 'vfx', hint: 'Fire, smoke, sparks, explosions, magic…' },
      { label: 'Dialogue (comic / visual novel)', act: 'dialogue', hint: 'Speech bubbles, portraits, captions and choices' },
      { label: 'Scene', act: 'scene' },
    ];
    popupMenu(e, items, { search: false, title: 'Create', onPick: async (it) => {
      try {
        if (it.act === 'script') {
          const name = await promptText('New script name', 'my-script'); if (!name) return;
          const p = await call('project:newScript', name); await refresh(); emit('assetsChanged'); openCode(p); return;
        }
        if (it.act === 'scene') { const name = await promptText('New scene name', 'level-2'); if (!name) return; await newScene(name); refresh(); return; }
        const defaults = { visualScript: 'my-graph', behaviourTree: 'enemy-ai', animGraph: 'character', vfx: 'fire', dialogue: 'intro' };
        let opts = {};
        if (it.act === 'vfx') {
          const preset = await promptText(`Start from preset (${VFX_PRESET_NAMES.join(', ')})`, 'fire'); if (!preset) return;
          opts.preset = VFX_PRESET_NAMES.includes(preset) ? preset : 'fire';
        }
        const name = await promptText('Name', it.act === 'vfx' ? opts.preset : defaults[it.act]); if (!name) return;
        if (it.act === 'animGraph') {
          const sel = state.selection && (await import('./state.js')).getObject(state.selection);
          if (sel?.type === 'model') opts.clips = viewport.clips(sel.id);
        }
        const p = await createAsset(it.act, name, opts);
        cat = it.act === 'vfx' ? 'vfx' : it.act === 'dialogue' ? 'dialogue' : 'graphs';
        await refresh();
        log('info', `Created ${p}`);
        if (it.act === 'dialogue') { openCode(p); log('info', `Start it from a script: await this.game.dialogue('${p}')`); }
        else openAssetEditor(p);
      } catch (err) { toast(err.message, true); }
    } });
  }

  async function openAsset(path) {
    if (/\.scene\.json$/.test(path)) emit('openSceneRequest', path);
    else if (isGraph(path) || isVfxFile(path)) openAssetEditor(path);
    else if (/\.(js|json|md|txt|css|html)$/i.test(path)) openCode(path);
    else if (/\.(glb|gltf|fbx|obj)$/i.test(path)) {
      const { addObject } = await import('./state.js');
      const d = await viewport.modelDefaults(path);
      addObject('model', { name: path.split('/').pop().replace(/\.(glb|gltf|fbx|obj)$/i, ''), props: { model: path, ...d.props }, transform: { scale: d.scale } });
    } else if (/\.(mp3|ogg|wav|m4a)$/i.test(path)) new Audio('blackshark://project/' + path).play();
    else call('project:reveal', path);
  }

  on('sceneOpened', refresh);
  on('assetsChanged', refresh);
  on('filesChanged', (list) => {
    if (list.some((f) => !f.startsWith('.git'))) refresh();
    const models = list.filter((f) => /\.(glb|gltf|fbx|obj)$/i.test(f));
    models.forEach((m) => viewport.reloadModel(m));
    if (list.some((f) => /\.vfx\.json$/i.test(f))) viewport.reloadVfx();
  });
  return { refresh };
}

export function initConsole() {
  const root = document.getElementById('tab-console');
  const badge = document.getElementById('console-badge');
  let filter = 'all', unseen = 0;
  const bar = el('div', { class: 'console-bar' },
    el('button', { class: 'small', onclick: () => { state.logs.length = 0; list.innerHTML = ''; unseen = 0; updateBadge(); } }, 'Clear'),
    ...['all', 'error', 'warn', 'info'].map((f) => el('button', { class: 'small', onclick: () => { filter = f; renderAll(); } }, f)));
  const list = el('div');
  root.append(bar, list);

  const line = (e) => el('div', { class: 'log-line ' + e.level }, el('span', { class: 't' }, new Date(e.t).toLocaleTimeString()), e.msg);
  function renderAll() { list.innerHTML = ''; state.logs.filter((e) => filter === 'all' || e.level === filter).forEach((e) => list.append(line(e))); root.scrollTop = root.scrollHeight; }
  function updateBadge() { badge.textContent = unseen; badge.classList.toggle('hidden', !unseen); }
  on('log', (e) => {
    if (filter === 'all' || e.level === filter) { list.append(line(e)); root.scrollTop = root.scrollHeight; }
    if (e.level === 'error' && root.classList.contains('hidden')) { unseen++; updateBadge(); }
  });
  on('tabShown', (t) => { if (t === 'console') { unseen = 0; updateBadge(); } });
}
