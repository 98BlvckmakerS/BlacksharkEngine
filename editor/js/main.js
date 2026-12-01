// Editor boot: home screen, toolbar, shortcuts, file watching, self-test.
import { state, on, emit, el, call, log, toast, openScene, saveScene, undo, redo, deleteObject, duplicateObject, getObject, selectObject } from './state.js';
import { Viewport } from './viewport.js';
import { initHierarchy } from './hierarchy.js';
import { initInspector } from './inspector.js';
import { initAssets, initConsole } from './panels.js';
import { initGit } from './git-panel.js';
import { initClaude } from './claude-panel.js';
import { initBridge } from './bridge.js';
import './code-editor.js';
import { initGraphEditors } from './graph-editors.js';

const $ = (id) => document.getElementById(id);
let viewport, bridge, claude, info;

window.addEventListener('error', (e) => log('error', `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
window.addEventListener('unhandledrejection', (e) => log('error', 'Unhandled: ' + (e.reason?.message || e.reason)));

// ---------- home ----------
async function showHome() {
  $('home').classList.remove('hidden');
  $('editor').classList.add('hidden');
  info = await call('app:info');
  const ul = $('recent');
  ul.innerHTML = '';
  if (!info.recent.length) ul.append(el('li', { class: 'muted' }, 'No recent projects'));
  for (const dir of info.recent) {
    ul.append(el('li', { onclick: () => openProject(dir) }, el('b', {}, dir.split(/[\\/]/).pop()), el('span', {}, dir)));
  }
  $('home-mcp').textContent = info.mcp ? `Engine tools on port ${info.mcp.port}` : 'Engine tools off';
  call('claude:status').then((s) => {
    const pill = $('home-claude');
    pill.textContent = !s.installed ? 'Claude Code not installed' : s.loggedIn ? 'Claude: signed in' : 'Claude: not signed in (sign in from the editor)';
    pill.className = 'pill ' + (s.loggedIn ? 'ok' : 'warn');
  }).catch(() => {});
}

function homeError(msg) { const b = $('home-error'); b.textContent = msg; b.classList.toggle('hidden', !msg); }

$('np-create').addEventListener('click', async () => {
  const name = $('np-name').value.trim() || 'My New Game';
  homeError('');
  try {
    const p = await call('project:create', { name, template: $('np-template').value });
    if (p) await enterProject(p);
  } catch (e) { homeError(e.message); }
});
$('open-folder').addEventListener('click', async () => {
  homeError('');
  try { const p = await call('project:open'); if (p) await enterProject(p); } catch (e) { homeError(e.message); }
});

async function openProject(dir) {
  homeError('');
  try { await enterProject(await call('project:open', dir)); } catch (e) { homeError(e.message); }
}

async function enterProject(p) {
  state.project = p;
  $('home').classList.add('hidden');
  $('editor').classList.remove('hidden');
  $('tb-project').textContent = p.meta.name;
  viewport.resize();
  const last = localStorage.getItem('lastScene:' + p.root);
  const start = (last && await call('project:exists', last)) ? last : (p.meta.startScene || 'scenes/main.scene.json');
  await openScene(start);
  log('info', `Opened ${p.meta.name} (${p.root})`);
}

// ---------- toolbar ----------
function setupToolbar() {
  $('tb-home').addEventListener('click', async () => {
    if (state.playing) viewport.stop();
    if (state.dirty && confirm('Save the scene before closing?')) await saveScene();
    await call('project:close');
    state.project = null; state.scene = null; state.scenePath = null;
    emit('projectClosed');
    showHome();
  });
  $('tb-save').addEventListener('click', () => saveScene().then(() => toast('Saved')).catch((e) => toast(e.message, true)));
  $('tb-undo').addEventListener('click', undo);
  $('tb-redo').addEventListener('click', redo);
  document.querySelectorAll('.tb-mode').forEach((b) => b.addEventListener('click', () => viewport.setMode(b.dataset.mode)));
  on('gizmoMode', (m) => document.querySelectorAll('.tb-mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === m)));
  let snap = false;
  $('tb-snap').addEventListener('click', () => { snap = !snap; viewport.setSnap(snap); $('tb-snap').classList.toggle('active', snap); });
  $('tb-play').addEventListener('click', togglePlay);
  $('tb-build').addEventListener('click', async () => {
    try { await saveScene(); const r = await call('build:web'); log('info', `Exported ${r.files} game files to ${r.out}`); toast('Exported to build/web'); }
    catch (e) { toast(e.message, true); log('error', e.message); }
  });
  $('tb-preview').addEventListener('click', async () => {
    try { await saveScene(); await call('build:web'); const url = await call('build:preview'); log('info', 'Preview running at ' + url); }
    catch (e) { toast(e.message, true); }
  });
  $('tb-manual').addEventListener('click', () => call('shell:open', 'https://github.com/98BlvckmakerS/blacksharkengine/blob/main/docs/MANUAL.md'));
  on('dirty', (d) => $('tb-scene').classList.toggle('dirty', d));
  on('sceneOpened', (p) => { $('tb-scene').textContent = '/ ' + p.replace('scenes/', ''); });
  on('playState', (p) => { const b = $('tb-play'); b.textContent = p ? '■ Stop' : '▶ Play'; b.classList.toggle('stop', p); });
  on('stopPlay', () => viewport.stop());
  on('openSceneRequest', async (path) => {
    if (state.playing) viewport.stop();
    if (state.dirty) await saveScene();
    openScene(path).catch((e) => toast(e.message, true));
  });
  on('reloadScene', async () => {
    if (!state.scenePath) return;
    if (await call('project:exists', state.scenePath)) await openScene(state.scenePath);
    else await openScene(state.project.meta.startScene);
  });

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    document.querySelectorAll('.tab-body').forEach((b) => b.classList.toggle('hidden', b.id !== 'tab-' + t.dataset.tab));
    emit('tabShown', t.dataset.tab);
  }));
}

async function togglePlay() {
  if (state.playing) viewport.stop();
  else { await viewport.play(); }
}

function setupShortcuts() {
  window.addEventListener('keydown', (e) => {
    if (!state.scene) return;
    if (document.querySelector('.modal:not(.hidden)')) return; // an editor window has the keyboard
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); saveScene().then(() => toast('Saved')); return; }
    if (ctrl && e.key.toLowerCase() === 'p') { e.preventDefault(); togglePlay(); return; }
    if (state.playing) { if (e.key === 'Escape') viewport.stop(); return; }
    if (typing) return;
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (ctrl && e.key.toLowerCase() === 'd' && state.selection) { e.preventDefault(); duplicateObject(state.selection); return; }
    if (ctrl) return;
    if (e.key === 'Delete' && state.selection) deleteObject(state.selection);
    else if (e.key === 'w' || e.key === 'W') viewport.setMode('translate');
    else if (e.key === 'e' || e.key === 'E') viewport.setMode('rotate');
    else if (e.key === 'r' || e.key === 'R') viewport.setMode('scale');
    else if ((e.key === 'f' || e.key === 'F') && state.selection) viewport.focus(state.selection);
    else if (e.key === 'F2') emit('renameSelected');
  });
}

// ---------- files changed on disk (by Claude, git or another app) ----------
function setupWatcher() {
  window.blackshark.onEngineLog(({ level, msg }) => log(level, msg));
  window.blackshark.onFilesChanged(async (files) => {
    emit('filesChanged', files);
    if (state.scenePath && files.includes(state.scenePath)) {
      const text = await call('project:readText', state.scenePath).catch(() => null);
      if (text == null || text === state.savedText) return;
      if (!state.dirty) {
        const sel = state.selection;
        await openScene(state.scenePath);
        if (sel && getObject(sel)) { state.selection = sel; emit('selection', sel); }
        log('info', `${state.scenePath} changed on disk; reloaded.`);
      } else {
        log('warn', `${state.scenePath} changed on disk, but you have unsaved edits. Save to keep yours, or reload from Source Control.`);
      }
    }
    if (state.playing && files.some((f) => f.startsWith('scripts/'))) log('info', 'Scripts changed: press Stop and Play to run the new code.');
  });
}

// ---------- self-test (npm test) ----------
async function selftest(dir) {
  const out = (m) => call('app:log', 'SELFTEST ' + m);
  const fail = async (m) => { await out('FAIL ' + m); await call('app:quit'); };
  try {
    const exists = await call('app:info');
    let p;
    try { p = await call('project:open', dir); }
    catch { const parent = dir.replace(/[\\/][^\\/]+$/, ''); const name = dir.split(/[\\/]/).pop(); p = await call('project:create', { name, template: 'starter', parent }); }
    await enterProject(p);
    await viewport.whenSynced();
    await new Promise((r) => setTimeout(r, 1500));
    await out(`scene objects=${state.scene.objects.length} viewport objects=${viewport.objects.size}`);
    const shotDir = dir + '\\..\\';
    await call('app:screenshotToFile', `${shotDir}selftest-editor.png`);
    if (exists.mcpTest) {
      await out('WAITING_FOR_MCP_TEST');
      for (let i = 0; i < 240 && !(await call('project:exists', '.blackshark/mcp-test-done')); i++) await new Promise((r) => setTimeout(r, 500));
      await call('project:remove', '.blackshark/mcp-test-done').catch(() => {});
      await out(`after mcp test objects=${state.scene.objects.length}`);
      if (state.playing) viewport.stop();
    }
    if (exists.placeModels) {
      let x = -((exists.placeModels.length - 1) * 2.5) / 2;
      for (const m of exists.placeModels) {
        const def = await bridge.addObject({ type: 'model', name: m.name || m.model.split('/').pop(), position: [x, 0, 2], props: { model: m.model, ...(m.animationFiles ? { animationFiles: m.animationFiles } : {}), ...(m.props || {}) }, ...(m.animation ? { animation: m.animation } : {}) });
        await viewport.whenSynced();
        await out(`placed ${m.model} scale=${def.transform.scale[0]} clips=${JSON.stringify(viewport.clips(def.id))} materials=${JSON.stringify(def.props.materials || null)}`);
        x += 2.5;
      }
      await new Promise((r) => setTimeout(r, 1500));
      viewport.camera.position.set(0, 2.2, 8); viewport.orbit.target.set(0, 1, 2); viewport.orbit.update();
      selectObject(null);
      await new Promise((r) => setTimeout(r, 700));
      await call('app:screenshotToFile', `${shotDir}selftest-models.png`);
    }
    // ---------- no-code tools: visual script, AI behaviour tree, VFX, anim graph ----------
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const { createAsset, openAssetEditor } = await import('./assets.js');
    const vsPath = await createAsset('visualScript', 'selftest-spin');
    const btPath = await createAsset('behaviourTree', 'selftest-enemy');
    const fxPath = await createAsset('vfx', 'selftest-fire', { preset: 'fire' });
    const agPath = await createAsset('animGraph', 'selftest-anim', { clips: ['Idle', 'Walk', 'Run', 'Jump'] });
    for (const [path, shot] of [[vsPath, 'vs'], [btPath, 'bt'], [agPath, 'anim'], [fxPath, 'vfx']]) {
      const ed = await openAssetEditor(path);
      await wait(900);
      await call('app:screenshotToFile', `${shotDir}selftest-editor-${shot}.png`);
      const nodes = ed?.canvas ? ed.canvas.nodeEls.size : ed?.sys?.alive;
      ed?.close();
      await out(`editor ${shot} opened ${path} ${ed?.canvas ? 'nodes' : 'particles'}=${nodes}`);
    }
    const player = state.scene.objects.find((o) => o.name === 'Player');
    const pp = player?.transform.position || [0, 1, 0];
    await bridge.addObject({ type: 'box', name: 'VS Spinner', position: [-3, 1, -2], props: { color: '#5aa9e6', toon: true, outline: true }, scripts: [{ src: vsPath, params: { speed: 180 } }] });
    await bridge.addObject({ type: 'capsule', name: 'AI Enemy', position: [pp[0] + 5, 1, pp[2]], physics: { body: 'dynamic', lockRotation: true, shape: 'capsule' }, props: { color: '#e5534b', toon: true, outline: true }, scripts: [{ src: btPath, params: {} }] });
    await bridge.addObject({ type: 'vfx', name: 'Campfire', position: [3, 0.1, -2], props: { effect: fxPath, autoplay: true } });
    await viewport.whenSynced();
    await wait(600);
    const editFx = [...viewport.objects.values()].find((o) => o.userData.vfx)?.userData.vfx;
    await out(`vfx edit-preview particles=${editFx?.alive ?? 'missing'}`);

    await bridge.addObject({ type: 'sphere', name: 'Test Ball', position: [1, 4, 1], physics: { body: 'dynamic' }, props: { color: '#ff3355', toon: true, outline: true } });
    viewport.focus(state.scene.objects.at(-1).id);
    await saveScene();
    await viewport.play();
    await wait(1500);
    { // live behaviour tree view while playing
      const ed = await openAssetEditor(btPath);
      await wait(700);
      const statuses = [...(ed?.canvas.nodeEls.values() || [])].map((e) => e.dataset.status).filter(Boolean);
      await call('app:screenshotToFile', `${shotDir}selftest-bt-live.png`);
      ed?.close();
      await out(`bt live statuses=${statuses.join(',') || 'none'}`);
    }
    await wait(1000);
    const g = viewport.runtime?.game;
    const ball = g?.find('Test Ball');
    await out(`playing=${state.playing} ballY=${ball ? ball.position.y.toFixed(2) : 'missing'} scripts=${viewport.runtime?.scripts.length}`);
    const spinner = g?.find('VS Spinner'), enemy = g?.find('AI Enemy'), pl = g?.find('Player');
    const dist = enemy && pl ? enemy.position.distanceTo(pl.position) : -1;
    await out(`visual script spinnerYaw=${spinner ? (spinner.rotation.y * 180 / Math.PI).toFixed(0) : 'missing'} printed=${state.logs.some((l) => l.msg.includes('Hello from a visual script!'))}`);
    await out(`ai enemy distanceToPlayer=${dist.toFixed(2)} (started 5.00)`);
    await out(`vfx playing particles=${viewport.runtime?.vfx.reduce((n, v) => n + v.alive, 0)}`);
    const fxSys = await g?.vfx('assets/vfx/selftest-fire.vfx.json', { position: [0, 2, 0] });
    await out(`game.vfx spawned=${!!fxSys}`);
    await call('app:screenshotToFile', `${shotDir}selftest-play.png`);
    viewport.stop();
    const errors = state.logs.filter((l) => l.level === 'error');
    await out(`errors=${errors.length}${errors.length ? ' :: ' + errors.map((e) => e.msg).join(' | ') : ''}`);
    const gs = await call('git:status');
    await out(`git repo=${gs.repo} branch=${gs.branch} changes=${gs.files?.length}`);
    const build = await call('build:web');
    await out(`build files=${build.files} out=${build.out}`);
    await out('DONE');
    if (!exists.selftestKeepOpen) await call('app:quit');
  } catch (e) { await fail(e.stack || e.message); }
}

// ---------- boot ----------
async function boot() {
  viewport = new Viewport();
  initHierarchy();
  initInspector(viewport);
  initAssets(viewport);
  initGraphEditors(viewport);
  initConsole();
  initGit();
  claude = initClaude();
  bridge = initBridge(viewport);
  setupToolbar();
  setupShortcuts();
  setupWatcher();
  window.__blackshark = { state, viewport, bridge, claude };
  await showHome();
  if (info.selftest) selftest(info.selftest);
}
boot().catch((e) => { console.error(e); homeError('Editor failed to start: ' + e.message); });
