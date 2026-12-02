// Web export: writes <project>/build/web, a static site (index.html + engine + game files).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const http = require('http');

const ENGINE_ROOT = path.join(__dirname, '..', '..');
const NM = path.join(ENGINE_ROOT, 'node_modules');

const LIBS = {
  'lib/three/three.module.js': 'three/build/three.module.js',
  'lib/three/three.core.js': 'three/build/three.core.js',
  'lib/three/addons/loaders/GLTFLoader.js': 'three/examples/jsm/loaders/GLTFLoader.js',
  'lib/three/addons/utils/BufferGeometryUtils.js': 'three/examples/jsm/utils/BufferGeometryUtils.js',
  'lib/three/addons/utils/SkeletonUtils.js': 'three/examples/jsm/utils/SkeletonUtils.js',
  'lib/three/addons/loaders/FBXLoader.js': 'three/examples/jsm/loaders/FBXLoader.js',
  'lib/three/addons/loaders/OBJLoader.js': 'three/examples/jsm/loaders/OBJLoader.js',
  'lib/three/addons/loaders/MTLLoader.js': 'three/examples/jsm/loaders/MTLLoader.js',
  'lib/three/addons/loaders/TGALoader.js': 'three/examples/jsm/loaders/TGALoader.js',
  'lib/three/addons/curves/NURBSCurve.js': 'three/examples/jsm/curves/NURBSCurve.js',
  'lib/three/addons/curves/NURBSUtils.js': 'three/examples/jsm/curves/NURBSUtils.js',
  'lib/three/addons/libs/fflate.module.js': 'three/examples/jsm/libs/fflate.module.js',
  'lib/three/addons/objects/Sky.js': 'three/examples/jsm/objects/Sky.js',
  'lib/three/addons/environments/RoomEnvironment.js': 'three/examples/jsm/environments/RoomEnvironment.js',
  'lib/rapier/rapier.mjs': '@dimforge/rapier3d-compat/dist/rapier.mjs',
};
// whole addon folders the runtime's graphics (post-processing) needs
const LIB_DIRS = { 'lib/three/addons/postprocessing': 'three/examples/jsm/postprocessing', 'lib/three/addons/shaders': 'three/examples/jsm/shaders', 'lib/three/addons/math': 'three/examples/jsm/math' };

function playerHtml(title, startScene) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<style>
  html, body { margin: 0; height: 100%; background: #111; overflow: hidden; }
  #game { position: fixed; inset: 0; width: 100%; height: 100%; display: block; }
  #ui { position: fixed; inset: 0; pointer-events: none; }
  #loading { position: fixed; inset: 0; display: grid; place-items: center; color: #fff; font: 700 22px system-ui, sans-serif; }
  #error { position: fixed; left: 12px; bottom: 12px; right: 12px; color: #fff; background: #a1281e; font: 13px monospace; padding: 8px; display: none; white-space: pre-wrap; }
</style>
<script type="importmap">
{ "imports": {
  "three": "./lib/three/three.module.js",
  "three/addons/": "./lib/three/addons/",
  "@dimforge/rapier3d-compat": "./lib/rapier/rapier.mjs"
} }
</script>
</head>
<body>
<canvas id="game"></canvas>
<div id="ui"></div>
<div id="loading">Loading…</div>
<div id="error"></div>
<script type="module">
import { GameRuntime, THREE } from './engine/engine.js';
const errBox = document.getElementById('error');
const log = (level, ...a) => {
  (level === 'error' ? console.error : console.log)(...a);
  if (level === 'error') { errBox.style.display = 'block'; errBox.textContent += a.join(' ') + '\\n'; }
};
try {
  const project = await (await fetch('./project.json')).json();
  const scene = await (await fetch('./' + (project.startScene || ${JSON.stringify(startScene)}))).json();
  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const rt = new GameRuntime({ renderer, canvas, uiRoot: document.getElementById('ui'), baseUrl: './', log, project });
  await rt.start(scene);
  document.getElementById('loading').remove();
} catch (e) { log('error', e.stack || e.message); }
</script>
</body>
</html>
`;
}

async function copyDir(src, dest, skip = () => false) {
  if (!fs.existsSync(src)) return 0;
  let n = 0;
  await fsp.mkdir(dest, { recursive: true });
  for (const e of await fsp.readdir(src, { withFileTypes: true })) {
    if (e.name === '.gitkeep' || skip(e.name)) continue;
    const s = path.join(src, e.name), d = path.join(dest, e.name);
    if (e.isDirectory()) n += await copyDir(s, d, skip);
    else { await fsp.copyFile(s, d); n++; }
  }
  return n;
}

async function buildWeb(projectRoot) {
  const meta = JSON.parse(await fsp.readFile(path.join(projectRoot, 'project.json'), 'utf8'));
  const out = path.join(projectRoot, 'build', 'web');
  await fsp.rm(out, { recursive: true, force: true });
  await fsp.mkdir(out, { recursive: true });
  for (const [dest, src] of Object.entries(LIBS)) {
    const d = path.join(out, dest);
    await fsp.mkdir(path.dirname(d), { recursive: true });
    await fsp.copyFile(path.join(NM, src), d);
  }
  for (const [dest, src] of Object.entries(LIB_DIRS)) await copyDir(path.join(NM, src), path.join(out, dest));
  await copyDir(path.join(ENGINE_ROOT, 'runtime'), path.join(out, 'engine'));
  let files = 0;
  for (const dir of ['scenes', 'scripts', 'assets', 'ui']) files += await copyDir(path.join(projectRoot, dir), path.join(out, dir));
  await fsp.copyFile(path.join(projectRoot, 'project.json'), path.join(out, 'project.json'));
  await fsp.writeFile(path.join(out, 'index.html'), playerHtml(meta.build?.title || meta.name, meta.startScene || 'scenes/main.scene.json'));
  // Render static site settings, so `build/web` can be deployed as-is.
  await fsp.writeFile(path.join(out, 'render.yaml'),
    `services:\n  - type: web\n    name: ${String(meta.name).toLowerCase().replace(/[^a-z0-9-]+/g, '-')}\n    runtime: static\n    staticPublishPath: .\n    headers:\n      - path: /*\n        name: Cache-Control\n        value: no-cache\n`);
  return { out, files };
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.yaml': 'text/plain', '.fbx': 'application/octet-stream', '.obj': 'text/plain', '.mtl': 'text/plain', '.tga': 'image/x-tga', '.bmp': 'image/bmp',
};

let previewServer = null;
async function preview(dir) {
  if (previewServer) previewServer.close();
  previewServer = http.createServer(async (req, res) => {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const abs = path.resolve(dir, '.' + rel);
    if (!abs.startsWith(path.resolve(dir))) { res.writeHead(403).end(); return; }
    try {
      const data = await fsp.readFile(abs);
      res.writeHead(200, { 'content-type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    } catch { res.writeHead(404).end('Not found'); }
  });
  await new Promise((r) => previewServer.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${previewServer.address().port}/`;
}

module.exports = { buildWeb, preview, MIME };
