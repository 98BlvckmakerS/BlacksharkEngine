// Editor boot: home screen, toolbar, shortcuts, file watching, self-test.
import { openInputSetup } from './input-editor.js';
import { initLayout } from './layout.js';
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
  fillTemplates(info.templates || []);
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

// New-project templates, grouped: Basic, 3D genres, 2D genres.
function fillTemplates(list) {
  const sel = $('np-template');
  if (!list.length || sel.dataset.filled) return;
  sel.dataset.filled = '1';
  sel.innerHTML = '';
  const groups = {};
  for (const t of list) (groups[t.group] ||= []).push(t);
  for (const [g, items] of Object.entries(groups)) {
    const og = el('optgroup', { label: g === '3D' ? '3D games' : g === '2D' ? '2D games' : g });
    for (const t of items) og.append(el('option', { value: t.id }, t.label));
    sel.append(og);
  }
  const desc = $('np-desc');
  const show = () => { const t = list.find((x) => x.id === sel.value); desc.textContent = t ? `${t.mode.toUpperCase()} · ${t.desc}` : ''; };
  sel.addEventListener('change', show); show();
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
  $('tb-input').addEventListener('click', () => openInputSetup());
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
    const tpl = exists.selftestTemplate;
    if (tpl === 'vfx') return await selftestVfx(dir, exists);
    if (tpl === 'models') return await selftestModels(dir, exists);
    if (tpl === 'dialogue') return await selftestDialogue(dir, exists);
    if (tpl && (tpl === 'genres' || (exists.templates || []).some((t) => t.group !== 'Basic' && tpl.split(',').includes(t.id)))) return await selftestGenres(dir, exists);
    let p;
    try { p = await call('project:open', dir); }
    catch { const parent = dir.replace(/[\\/][^\\/]+$/, ''); const name = dir.split(/[\\/]/).pop(); p = await call('project:create', { name, template: exists.selftestTemplate || 'starter', parent }); }
    await enterProject(p);
    await viewport.whenSynced();
    await new Promise((r) => setTimeout(r, 1500));
    await out(`scene objects=${state.scene.objects.length} viewport objects=${viewport.objects.size}`);
    const shotDir = dir + '\\..\\';
    await call('app:screenshotToFile', `${shotDir}selftest-editor.png`);
    if (state.project.meta.mode === '2d') return await selftest2d(out, shotDir, exists);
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

// Built-in model close-ups (BLACKSHARK_SELFTEST_TEMPLATE=models): mannequin poses, car and plane in toon / realistic.
async function selftestModels(dir, exists) {
  const out = (m) => call('app:log', 'SELFTEST ' + m);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const parent = dir.replace(/[\\/][^\\/]+$/, '');
  const shot = async (name) => { try { await call('app:screenshotToFile', `${parent}/${name}.png`); } catch (e) { await out(`screenshot ${name} failed: ${e.message}`); } };
  const p = await call('project:create', { name: 'models-showcase', template: 'empty', parent });
  await enterProject(p);
  await viewport.whenSynced();
  const logStart = state.logs.length;
  for (const style of ['toon', 'realistic']) {
    await viewport.play(); await wait(400);
    const rt = viewport.runtime, g = rt.game, cam = rt.camera;
    g.graphics = { style };
    const men = [];
    const colors = ['#f2c14e', '#5aa9e6', '#d64545', '#7bd389', '#b48cff'];
    for (let i = 0; i < 5; i++) men.push(await g.spawn('capsule', { name: 'Man' + i, transform: { position: [-3 + i * 1.5, 1, 2], rotation: [0, i === 4 ? 180 : 75, 0] }, props: { color: colors[i], toon: true, outline: true, look: 'mannequin' } }));
    const car = await g.spawn('empty', { name: 'CarX', transform: { position: [-3.2, 0.6, -2.5], rotation: [0, 35, 0] }, props: { look: 'car', color: '#e5534b' } });
    const plane = await g.spawn('empty', { name: 'PlaneX', transform: { position: [3.2, 1.2, -2.5], rotation: [0, -35, 0] }, props: { look: 'plane', color: '#2f7dd1' } });
    const give = async (m, look, aim) => { const w = await g.spawn('empty', { name: look, props: { look, hold: 'right', color: '#4a5058' } }); const r = m.userData.rig; r.socket('right').add(w); w.position.set(0, 0, 0); w.rotation.set(0, 0, 0); r.hold = look; r.aiming = aim; };    await give(men[0], 'rifle', true); await give(men[1], 'sword', false); await give(men[2], 'pistol', true); await give(men[3], 'rifle', false);    men[4].userData.rig.trigger('cheer', 3);
    const t0 = performance.now();
    const keep = setInterval(() => { cam.position.set(-0.5, 1.9, 6.3); cam.lookAt(-0.8, 1.1, 2); const t = (performance.now() - t0) / 1000; men[0].position.x = -3 + Math.sin(t * 3) * 0.6; }, 5);
    await wait(700);
    await shot(`models-${style}`);
    clearInterval(keep);
    const keep2 = setInterval(() => { cam.position.set(-3.2 + 3.2, 2.2, 1.5); cam.lookAt(-3.2, 0.5, -2.5); }, 5);
    await wait(300); await shot(`models-${style}-car`); clearInterval(keep2);
    const keep3 = setInterval(() => { cam.position.set(3.2 - 3.5, 3, 3.2); cam.lookAt(3.2, 1.2, -2.5); }, 5);
    await wait(300); await shot(`models-${style}-plane`); clearInterval(keep3);
    void car; void plane;
    viewport.stop(); await wait(300);
  }
  // layout: drag the Claude/inspector edge, swap Hierarchy with Claude, hide the bottom panel, then reset
  { const L = window.__layout; L.reset(); await wait(200);
    const g = document.querySelector('.lay-gutter.lay-v:nth-of-type(n)') && [...document.querySelectorAll('.lay-gutter.lay-v')][2];
    const r = g.getBoundingClientRect(), x = r.left + 3, y = r.top + 40;
    const ev = (t, cx) => g.dispatchEvent(new PointerEvent(t, { clientX: cx, clientY: y, pointerId: 1, bubbles: true, button: 0 }));
    ev('pointerdown', x); ev('pointermove', x - 120); ev('pointerup', x - 120);
    L.swap('left', 'claude'); L.set({ ...L.state, hidden: { bottom: true } }); await wait(400);
    const st = L.state, vw = document.getElementById('viewport').getBoundingClientRect();
    await out(`layout c4=${st.size.c4} leftAt=${st.at.left} claudeAt=${st.at.claude} bottomHidden=${!!st.hidden.bottom} viewport=${Math.round(vw.width)}x${Math.round(vw.height)}`);
    document.getElementById('tb-layout').click(); await wait(150); await shot('layout-custom');
    document.body.click(); L.reset(); await wait(200); }
  const errs = state.logs.slice(logStart).filter((l) => l.level === 'error');
  await out(`models errors=${errs.length}${errs.length ? ' :: ' + errs.map((e) => e.msg).join(' | ').slice(0, 600) : ''}`);
  await out('DONE');
  if (!exists.selftestKeepOpen) await call('app:quit');
}

// Dialogue editor self-test (BLACKSHARK_SELFTEST_TEMPLATE=dialogue): node editor, wiring, save, then play it in the game view.
async function selftestDialogue(dir, exists) {
  const out = (m) => call('app:log', 'SELFTEST ' + m);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const parent = dir.replace(/[\/][^\/]+$/, '');
  const shot = async (name) => { try { await call('app:screenshotToFile', `${parent}/${name}.png`); } catch (e) { await out(`screenshot ${name} failed: ${e.message}`); } };
  const p = await call('project:create', { name: 'dialogue-test', template: 'starter', parent });
  await enterProject(p);
  await viewport.whenSynced();
  const logStart = state.logs.length;
  const { createAsset, openAssetEditor } = await import('./assets.js');
  const path = await createAsset('dialogue', 'intro');
  const ed = await openAssetEditor(path);
  await wait(500);
  const cards = document.querySelectorAll('#graph-modal .gn-dlg').length;
  const wires = document.querySelectorAll('#graph-modal .gc-wire').length;
  await shot('dialogue-editor');
  // add a card after "talk", wire it, write a line
  const id = ed.addNode('choice', 1500, 300);
  ed.connect({ node: 'talk', port: 'out:next' }, { node: id, port: 'in:in' });
  ed.connect({ node: id, port: 'out:c0' }, { node: '__end', port: 'in:in' });
  ed.canvas.select([id]); await wait(200);
  const ta = document.querySelector('#graph-modal .ge-right textarea');
  ta.value = 'Shake on it, {coins} coins?'; ta.dispatchEvent(new Event('change'));
  await wait(200);
  await shot('dialogue-editor-card');
  await ed.save();
  const saved = JSON.parse(await call('project:readText', path));
  const ok = saved.nodes.talk.next === id && saved.nodes[id].choices[0].goto === 'end' && saved.nodes[id].lines[0].text.startsWith('Shake');
  // play it in the game view, from the "talk" card
  ed.test('talk');
  await wait(1500);
  const live = document.querySelectorAll('#graph-modal .gn[data-status="running"]').length;
  const ui = document.querySelector('#game-ui')?.innerText?.slice(0, 80).replace(/\s+/g, ' ');
  await shot('dialogue-test-play');
  const press = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'Space' ? ' ' : code, bubbles: true }));
  for (let i = 0; i < 12 && state.playing; i++) { press('Space'); await wait(120); press('Space'); await wait(250); if (document.querySelector('.dlg-choices, [class*="choice"]')) press('Digit1'); }
  await wait(600);
  const back = !document.getElementById('graph-modal').classList.contains('hidden');
  const errs = state.logs.slice(logStart).filter((l) => l.level === 'error');
  await out(`dialogue cards=${cards} wires=${wires} saved=${ok} playUi="${ui}" stillPlaying=${state.playing} editorBack=${back} errors=${errs.length}${errs.length ? ' :: ' + errs.map((e) => e.msg).join(' | ').slice(0, 500) : ''}`);
  await out('DONE');
  if (!exists.selftestKeepOpen) await call('app:quit');
}

// VFX showcase self-test (BLACKSHARK_SELFTEST_TEMPLATE=vfx): spawns every ability effect and screenshots them per graphics style.
async function selftestVfx(dir, exists) {
  const out = (m) => call('app:log', 'SELFTEST ' + m);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const parent = dir.replace(/[\\/][^\\/]+$/, '');
  const shot = async (name) => { try { await call('app:screenshotToFile', `${parent}/${name}.png`); } catch (e) { await out(`screenshot ${name} failed: ${e.message}`); } };
  const p = await call('project:create', { name: 'vfx-showcase', template: 'empty', parent });
  await enterProject(p);
  await viewport.whenSynced();
  const logStart = state.logs.length;
  const errs = [];
  const oe = console.error; console.error = (...a) => { errs.push(a.join(' ').slice(0, 300)); oe(...a); };
  const groups = (exists.vfxShots || 'slash,fireSlash,impact,shockwave|lightningStrike,beam,explosion,teleport|magicCircle,healPillar,aura,energyOrb|portal,tornado,weaponTrail').split('|');
  for (const style of ['toon', 'stylized', 'realistic']) {
    for (let gi = 0; gi < groups.length; gi++) {
      await viewport.play(); await wait(500);
      const rt = viewport.runtime, g = rt.game;
      const night = style !== 'toon';
      g.graphics = night ? { style, sky: false } : { style };
      if (night) { const { Color } = await import('three'); await wait(50); rt.scene.background = new Color('#090b16'); rt.scene.environment = null; rt.scene.traverse((o) => { if (o.isLight) o.intensity *= 0.25; }); }
      const cam = rt.camera;
      const names = groups[gi].split(',');
      const fx = [];
      const at = {};
      names.forEach((n, i) => { at[n] = [(i - (names.length - 1) / 2) * 5, 0.05, 0]; });
      const keep = setInterval(() => { cam.position.set(0, 6.5, 13); cam.lookAt(0, 1.2, 0); }, 5);
      for (const n of names) {
        const opts = { position: at[n] };
        if (n === 'beam') { opts.position = [at[n][0] - 2, 1.2, 0]; opts.lookAt = [at[n][0] + 3, 1.2, -6]; }
        if (n === 'portal') { opts.position = [at[n][0], 2, 0]; }
        if (n === 'energyOrb') opts.position = [at[n][0], 1.2, 0];
        const s = await g.vfx(n, opts);
        if (n === 'weaponTrail' && s) { const t0 = performance.now(); const mv = setInterval(() => { const t = (performance.now() - t0) / 1000; s.object.position.set(at[n][0] + Math.cos(t * 5) * 1.6, 1.2 + Math.sin(t * 2.5) * 0.4, Math.sin(t * 5) * 1.6); s.object.rotation.y = -t * 5; }, 8); setTimeout(() => clearInterval(mv), 3000); }
        fx.push(s);
      }
      const delay = { 0: 140, 1: 160, 2: 900, 3: 900 }[gi] ?? 400;
      await wait(delay);
      await shot(`vfx-${style}-${gi}`);
      await wait(400);
      if (gi < 2) await shot(`vfx-${style}-${gi}b`);
      clearInterval(keep);
      viewport.stop(); await wait(250);
    }
  }
  { const { emptyVfx } = await import('/runtime/vfx.js'); const { openVfxEditor } = await import('./vfx-editor.js');
    await call('project:writeText', 'assets/vfx/heal.vfx.json', JSON.stringify(emptyVfx('healPillar'), null, 2));
    await openVfxEditor('assets/vfx/heal.vfx.json'); await wait(900);
    document.querySelectorAll('#vx-left .vx-em')[1]?.click(); await wait(400); await shot('vfx-editor'); }
  console.error = oe;
  const shaderErr = errs.filter((e) => /shader|WebGLProgram|GLSL/i.test(e));
  const logErr = state.logs.slice(logStart).filter((l) => l.level === 'error');
  await out(`vfx showcase shaderErrors=${shaderErr.length}${shaderErr.length ? ' :: ' + shaderErr.join(' | ').slice(0, 1500) : ''} errors=${logErr.length}${logErr.length ? ' :: ' + logErr.map((e) => e.msg).join(' | ').slice(0, 600) : ''}`);
  await out('vfx done');
  await out('DONE');
  if (!exists.selftestKeepOpen) await call('app:quit');
}

// Genre self-test (BLACKSHARK_SELFTEST_TEMPLATE=genres, or a comma list of template ids): creates a project from
// each template, plays it with simulated input, screenshots it and reports errors. Also checks dialogue and mock image gen.
async function selftestGenres(dir, exists) {
  const out = (m) => call('app:log', 'SELFTEST ' + m);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
  const tap = async (code, ms = 80) => { key(code, true); await wait(ms); key(code, false); };
  const want = exists.selftestTemplate === 'genres' ? null : exists.selftestTemplate.split(',');
  const list = (exists.templates || []).filter((t) => (want ? want.includes(t.id) : t.group !== 'Basic'));
  const parent = dir.replace(/[\\/][^\\/]+$/, '');
  const shotDir = parent + '\\';
  const shot = async (name) => { try { await call('app:screenshotToFile', `${shotDir}${name}.png`); } catch (e) { await out(`screenshot ${name} failed: ${e.message}`); } };
  let totalErrors = 0;
  for (const t of list) {
    const p = await call('project:create', { name: `genre-${t.id}`, template: t.id, parent });
    await enterProject(p);
    await viewport.whenSynced();
    await wait(900);
    await shot(`genre-${t.id}-editor`);
    const logStart = state.logs.length;
    await viewport.play();
    await wait(900);
    const rt = viewport.runtime, g = rt?.game;
    const player = g?.find('Player') || g?.find('Car') || g?.find('Plane');
    const p0 = player?.position.clone();
    const canvas = viewport.canvas;
    const r = canvas.getBoundingClientRect();
    const click = (button = 0) => { const o = { clientX: r.left + r.width * 0.6, clientY: r.top + r.height * 0.4, button, bubbles: true, pointerId: 1 }; canvas.dispatchEvent(new PointerEvent('pointermove', o)); canvas.dispatchEvent(new PointerEvent('pointerdown', o)); window.dispatchEvent(new PointerEvent('pointerup', o)); };
    // generic input: forward + right, jump, fire / attack
    key('KeyW', true); key('KeyD', true);
    await wait(700);
    await tap('Space');
    click(0); await wait(120); click(0); await wait(120); click(0);
    await tap('KeyJ'); await tap('KeyK');
    await wait(700);
    key('KeyW', false); key('KeyD', false);
    const moved = p0 && player ? player.position.distanceTo(p0) : 0;
    let extra = '';
    if (t.id === '2d-topdown') {
      // walk up to the elder and talk: the dialogue must open, show a bubble, advance and close
      const elder = g.find('NPC Elder');
      player.userData.rb.teleport(elder.position.x - 1.2, elder.position.y, 0);
      await wait(200);
      g.vars.coins = 5;
      await tap('KeyE');
      await wait(500);
      const bubble = !!document.querySelector('#game-ui .bsd-bubble');
      await shot(`genre-${t.id}-dialogue`);
      for (let i = 0; i < 6 && !document.querySelector('#game-ui .bsd-choice'); i++) { await tap('Space'); await wait(250); await tap('Space'); await wait(150); }
      const choices = document.querySelectorAll('#game-ui .bsd-choice').length;
      await shot(`genre-${t.id}-choices`);
      await tap('Digit1'); await wait(300);
      for (let i = 0; i < 8 && g.dialogueActive; i++) { await tap('Space'); await wait(200); }
      await wait(600);
      extra = ` dialogue bubble=${bubble} choices=${choices} gateOpen=${g.vars.gateOpen} coins=${g.vars.coins} closed=${!g.dialogueActive} gateGone=${!g.find('Gate')}`;
    }
    if (t.id === '2d-comic') {
      await wait(1500);
      extra = ` comic dialogueActive=${g.dialogueActive} panel=${!!document.querySelector('#game-ui .bsd-caption, #game-ui .bsd-bubble, #game-ui .bsd-panel')}`;
      await shot(`genre-${t.id}-dialogue`);
    }
    if (t.id === 'fps' || t.id === 'top-down-shooter' || t.id === 'melee') extra = ` score=${g.vars.score} enemies=${g.vars.enemies?.size ?? '-'} shake=${rt.shake.enabled}`;
    if (t.id === 'racing') extra = ` speed=${g.find('Car')?.userData.rb.velocity.length().toFixed(1)}`;
    await shot(`genre-${t.id}-play`);
    if (exists.gfxProbe && t.id === exists.gfxProbe.template) {
      for (const [name, patch] of Object.entries(exists.gfxProbe.variants)) {
        g.graphics = patch; await wait(400); await shot(`gfx-${name}`);
      }
    }
    const gfx = rt.graphics.cfg;
    viewport.stop();
    await wait(300);
    const errors = state.logs.slice(logStart).filter((l) => l.level === 'error');
    totalErrors += errors.length;
    await out(`genre ${t.id} mode=${t.mode} style=${gfx.style} post=${!!rt.graphics?.composer || gfx.bloom} objects=${state.scene.objects.length} moved=${moved.toFixed(2)}${extra} errors=${errors.length}${errors.length ? ' :: ' + errors.map((e) => e.msg).join(' | ').slice(0, 600) : ''}`);
    if (t.id === 'platformer') {
      // Input setup editor + a fake gamepad + touch overlay in Play
      const { openInputSetup } = await import('./input-editor.js');
      const dlg = await openInputSetup();
      dlg.cfg.devices.touch = true; dlg.cfg.touch.alwaysShow = true;
      document.querySelector('.inp-dev:nth-child(3)')?.click(); document.querySelector('.inp-dev:nth-child(3)')?.click();
      await wait(400);
      await shot('input-setup');
      await dlg.save(); dlg.close();
      const btn = (p) => ({ pressed: p, value: p ? 1 : 0 });
      const pad = { connected: true, id: 'Selftest pad', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => btn(false)) };
      const realGP = navigator.getGamepads.bind(navigator);
      navigator.getGamepads = () => [pad];
      const ls2 = state.logs.length;
      await viewport.play(); await wait(900);
      const g2 = viewport.runtime.game, pl = g2.find('Player'), s0 = pl.position.clone();
      const touchUi = document.querySelectorAll('#game-ui .bst-btn').length, stickUi = !!document.querySelector('#game-ui .bst-stick');
      pad.axes[0] = 1; await wait(600);
      pad.buttons[0] = btn(true); await wait(150); const jumped = viewport.runtime.inputMap.action('Jump'), dev = g2.input.device; pad.buttons[0] = btn(false);
      await wait(500);

      await shot('input-play-touch');
      const padMoved = pl.position.x - s0.x;
      pad.axes[0] = 0;
      viewport.stop(); await wait(300);
      navigator.getGamepads = realGP;
      const errs = state.logs.slice(ls2).filter((l) => l.level === 'error');
      totalErrors += errs.length;
      await out(`input setup saved=${!!state.project.meta.input?.devices?.touch} touchButtons=${touchUi} stick=${stickUi} padMovedX=${padMoved.toFixed(2)} jumpHeld=${jumped} device=${dev} errors=${errs.length}${errs.length ? ' :: ' + errs.map((e) => e.msg).join(' | ').slice(0, 400) : ''}`);
    }
    if (t.id === '2d-comic' && exists.imagegenMock) {
      const { generateImage } = await import('./imagegen.js');
      const img = await generateImage({ prompt: 'selftest hero portrait', name: 'hero', kind: 'portrait', style: 'comic', transparent: true, place: true });
      await viewport.whenSynced();
      await out(`imagegen path=${img.path} size=${img.width}x${img.height} sprite=${!!img.sprite} exists=${await call('project:exists', img.path)} sidecar=${await call('project:exists', img.path.replace(/\.png$/, '.prompt.json'))}`);
    }
  }
  const build = await call('build:web');
  await out(`build files=${build.files}`);
  await out(`genres done errors=${totalErrors}`);
  await out('DONE');
  if (!exists.selftestKeepOpen) await call('app:quit');
}

// 2D self-test (BLACKSHARK_SELFTEST_TEMPLATE=2d): plays the 2D platformer starter with simulated keys.
async function selftest2d(out, shotDir, exists) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
  await out(`2d mode viewport2d=${viewport.mode2d} editorCamera=${viewport.camera.type} sprites=${[...viewport.objects.values()].filter((o) => o.userData.sprite).length}`);
  if (exists.mcpTest) {
    await out('WAITING_FOR_MCP_TEST');
    for (let i = 0; i < 240 && !(await call('project:exists', '.blackshark/mcp-test-done')); i++) await wait(500);
    await call('project:remove', '.blackshark/mcp-test-done').catch(() => {});
    if (state.playing) viewport.stop();
    await out(`after mcp test objects=${state.scene.objects.length}`);
  }
  // image sprite sheet: use a window screenshot as a 2 x 2 sheet with an animation
  await call('app:screenshotToFile', `${state.project.root}\\assets\\textures\\sheet.png`);
  const sheet = await bridge.addObject({ type: 'sprite', name: 'Sheet Sprite', position: [-8, 2, 0], scale: [0.4, 0.4, 1],
    props: { image: 'assets/textures/sheet.png', color: '#ffffff', columns: 2, rows: 2, pixelsPerUnit: 100, layer: 3, animations: { cycle: { frames: '0-3', fps: 8, loop: true } } },
    animation: { clip: 'cycle', autoplay: true } });
  await viewport.whenSynced();
  const so = viewport.objects.get(sheet.id);
  const map = so?.userData.sprite?.mesh.material.map;
  await out(`2d image sprite size=${so?.userData.spriteSize.map((n) => n.toFixed(2)).join('x')} repeat=${map?.repeat.x},${map?.repeat.y} img=${map?.image?.width}x${map?.image?.height}`);
  const { saveScene: save } = await import('./state.js');
  await save();
  await viewport.play();
  await wait(1500);
  const rt = viewport.runtime, g = rt?.game;
  const sheetRt = g?.find('Sheet Sprite')?.userData.sprite;
  await out(`2d image sprite playing=${sheetRt?.current} frame=${sheetRt?.frame}`);
  const player = g?.find('Player');
  const y0 = player?.position.y;
  await out(`2d play camera=${rt?.camera.type} is2D=${g?.is2D} playerY=${y0?.toFixed(2)} playerZ=${player?.position.z.toFixed(3)} spritesAnimated=${rt?.sprites.length}`);
  const x0 = player.position.x;
  key('KeyD', true); await wait(700); key('KeyD', false);
  await wait(200);
  const x1 = player.position.x;
  await out(`2d run right dx=${(x1 - x0).toFixed(2)} flipX=${player.userData.sprite.flipX} coins=${g.vars.coins}`);
  key('Space', true); await wait(60); key('Space', false);
  let peak = player.position.y;
  for (let i = 0; i < 20; i++) { await wait(25); peak = Math.max(peak, player.position.y); }
  await out(`2d jump rise=${(peak - y0).toFixed(2)} z=${player.position.z.toFixed(3)}`);
  key('KeyA', true); await wait(300); key('KeyA', false);
  await out(`2d run left flipX=${player.userData.sprite.flipX}`);
  const w = g.screenToWorld(0, 0);
  await out(`2d screenToWorld centre=(${w.x.toFixed(2)}, ${w.y.toFixed(2)}) camera=(${rt.camera.position.x.toFixed(2)}, ${rt.camera.position.y.toFixed(2)})`);
  await wait(800);
  await call('app:screenshotToFile', `${shotDir}selftest-2d-play.png`);
  viewport.stop();
  await wait(300);
  await call('app:screenshotToFile', `${shotDir}selftest-2d-editor.png`);
  const errors = state.logs.filter((l) => l.level === 'error');
  await out(`errors=${errors.length}${errors.length ? ' :: ' + errors.map((e) => e.msg).join(' | ') : ''}`);
  const build = await call('build:web');
  await out(`build files=${build.files} out=${build.out}`);
  await out('DONE');
  if (!exists.selftestKeepOpen) await call('app:quit');
}

// ---------- boot ----------
async function boot() {
  viewport = new Viewport();
  window.__viewport = viewport;
  initHierarchy();
  initInspector(viewport);
  initAssets(viewport);
  initGraphEditors(viewport);
  initConsole();
  initGit();
  window.__layout = initLayout();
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
