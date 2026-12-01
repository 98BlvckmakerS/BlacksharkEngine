// Importers for files the runtime can't read directly:
//  - Unity: .unitypackage files and Unity "Assets" folders (models, textures, audio, materials)
//  - Unreal: .uasset / .umap, converted to FBX + TGA by the Unreal Editor installed on this PC
// Everything ends up as normal files in the project's assets/ folder. A "<model>.materials.json"
// sidecar next to a model records which texture belongs to which material, so the editor can
// apply it when the model is placed.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { spawn } = require('child_process');

const MODEL = /\.(fbx|obj|glb|gltf)$/i;
const TEXTURE = /\.(png|jpe?g|tga|webp|bmp)$/i;
const AUDIO = /\.(mp3|ogg|wav|m4a)$/i;
const KEEP = /\.(fbx|obj|mtl|glb|gltf|bin|png|jpe?g|tga|webp|bmp|mp3|ogg|wav|m4a)$/i;

const safeName = (s) => s.replace(/[<>:"|?*\x00-\x1f]+/g, '_').replace(/\s+/g, '_');

// ---------- tar.gz (for .unitypackage) ----------
function parseTar(buf) {
  const files = [];
  let off = 0, longName = null, paxPath = null;
  const str = (o, n) => buf.toString('utf8', o, o + n).replace(/\0.*$/s, '');
  while (off + 512 <= buf.length) {
    if (buf.readUInt32BE(off) === 0 && buf.readUInt32BE(off + 4) === 0 && str(off, 100) === '') break;
    let name = str(off, 100);
    const size = parseInt(str(off + 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(buf[off + 156] || 48);
    const prefix = buf.toString('utf8', off + 257, off + 262) === 'ustar' ? str(off + 345, 155) : '';
    if (prefix) name = prefix + '/' + name;
    const dataStart = off + 512;
    const data = buf.subarray(dataStart, dataStart + size);
    off = dataStart + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = data.toString('utf8').replace(/\0.*$/s, ''); continue; }
    if (type === 'x') { const m = data.toString('utf8').match(/\d+ path=([^\n]+)\n/); paxPath = m ? m[1] : null; continue; }
    if (type === 'g') continue;
    if (longName) { name = longName; longName = null; }
    if (paxPath) { name = paxPath; paxPath = null; }
    if (type === '0' || type === '\0' || type === '7') files.push({ name: name.replace(/^\.\//, ''), data });
  }
  return files;
}

// Unity YAML helpers
function guidOfMeta(metaText) { return metaText?.match(/^guid:\s*([0-9a-f]{32})/m)?.[1] || null; }
const TEX_KEYS = ['_BaseMap', '_MainTex', '_BaseColorMap', '_Albedo', '_AlbedoMap', '_Diffuse', '_DiffuseMap', '_BaseColorTexture'];
function parseUnityMaterial(text) {
  const name = text.match(/m_Name:\s*(.+)/)?.[1]?.trim();
  let tex = null;
  for (const key of TEX_KEYS) {
    const re = new RegExp(`- ${key}:\\s*\\n\\s*m_Texture:\\s*\\{[^}]*guid:\\s*([0-9a-f]{32})`);
    const m = text.match(re);
    if (m) { tex = m[1]; break; }
  }
  let color = null;
  const c = text.match(/- _(?:BaseColor|Color):\s*\{r:\s*([\d.]+),\s*g:\s*([\d.]+),\s*b:\s*([\d.]+)/);
  if (c) {
    const hex = (v) => Math.round(Math.min(1, +v) * 255).toString(16).padStart(2, '0');
    color = `#${hex(c[1])}${hex(c[2])}${hex(c[3])}`;
  }
  return { name, tex, color };
}
// Material remaps stored in a model's .meta (externalObjects)
function parseModelRemaps(metaText) {
  const out = {};
  if (!metaText) return out;
  const re = /- first:\s*\n\s*type: UnityEngine:Material\s*\n(?:\s*assembly:[^\n]*\n)?\s*name:\s*([^\n]+)\n\s*second:\s*\{[^}]*guid:\s*([0-9a-f]{32})/g;
  let m;
  while ((m = re.exec(metaText))) out[m[1].trim()] = m[2];
  return out;
}

/**
 * entries: [{ path: "Assets/Models/Hero.fbx", data?: Buffer, abs?: string, meta?: string }]
 * Writes into <project>/assets/unity/<packName>/..., returns a report.
 */
async function writeUnityEntries(project, entries, packName, log) {
  const destRoot = `assets/unity/${safeName(packName)}`;
  const byGuid = new Map();
  for (const e of entries) { const g = guidOfMeta(e.meta); if (g) byGuid.set(g, e); }
  const report = { models: [], textures: 0, audio: 0, materials: 0, skipped: {} };
  const destOf = (e) => `${destRoot}/${e.path.replace(/^Assets\//, '').split('/').map(safeName).join('/')}`;

  for (const e of entries) {
    if (!KEEP.test(e.path)) {
      const ext = (e.path.match(/\.[^./]+$/)?.[0] || '(folder)').toLowerCase();
      if (ext !== '(folder)' && ext !== '.mat') report.skipped[ext] = (report.skipped[ext] || 0) + 1;
      continue;
    }
    const dest = destOf(e);
    const abs = project.resolve(dest);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    if (e.data) await fsp.writeFile(abs, e.data); else await fsp.copyFile(e.abs, abs);
    e.dest = dest;
    if (MODEL.test(e.path)) report.models.push(dest);
    else if (TEXTURE.test(e.path)) report.textures++;
    else if (AUDIO.test(e.path)) report.audio++;
  }

  // Materials -> textures
  const mats = new Map(); // guid -> {name, map, color}
  for (const e of entries) {
    if (!/\.mat$/i.test(e.path)) continue;
    const text = e.data ? e.data.toString('utf8') : await fsp.readFile(e.abs, 'utf8').catch(() => '');
    const m = parseUnityMaterial(text);
    const texEntry = m.tex && byGuid.get(m.tex);
    mats.set(guidOfMeta(e.meta), { name: m.name || path.basename(e.path, '.mat'), map: texEntry?.dest || null, color: m.color });
    report.materials++;
  }
  const byName = new Map([...mats.values()].map((m) => [m.name, m]));
  for (const e of entries) {
    if (!MODEL.test(e.path) || !e.dest) continue;
    const remaps = parseModelRemaps(e.meta);
    const sidecar = {};
    for (const [slot, g] of Object.entries(remaps)) { const m = mats.get(g); if (m && (m.map || m.color)) sidecar[slot] = { ...(m.map ? { map: m.map } : {}), ...(m.color && m.color !== '#ffffff' ? { color: m.color } : {}) }; }
    for (const [name, m] of byName) if (!sidecar[name] && (m.map || m.color)) sidecar[name] = { ...(m.map ? { map: m.map } : {}), ...(m.color && m.color !== '#ffffff' ? { color: m.color } : {}) };
    if (Object.keys(sidecar).length) await project.writeText(`${e.dest}.materials.json`, JSON.stringify(sidecar, null, 2));
  }
  const skipped = Object.entries(report.skipped).map(([k, v]) => `${v} ${k}`).join(', ');
  log?.('info', `Unity import "${packName}": ${report.models.length} models, ${report.textures} textures, ${report.audio} sounds, ${report.materials} materials${skipped ? `; not supported yet: ${skipped}` : ''}`);
  return { folder: destRoot, ...report };
}

async function importUnityPackage(project, file, log) {
  log?.('info', `Reading Unity package ${path.basename(file)}…`);
  const raw = await fsp.readFile(file);
  const tar = parseTar(raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw) : raw);
  const groups = new Map();
  for (const f of tar) {
    const [guid, part] = f.name.split('/');
    if (!part) continue;
    (groups.get(guid) || groups.set(guid, {}).get(guid))[part] = f.data;
  }
  const entries = [];
  for (const [, g] of groups) {
    if (!g.pathname) continue;
    const p = g.pathname.toString('utf8').split('\n')[0].trim();
    entries.push({ path: p, data: g.asset || null, meta: g['asset.meta']?.toString('utf8') });
  }
  return writeUnityEntries(project, entries.filter((e) => e.data || /\.mat$/i.test(e.path)), path.basename(file, path.extname(file)), log);
}

// A Unity project, or its Assets folder (or any folder of Unity assets with .meta files)
async function importUnityFolder(project, dir, log) {
  let root = dir;
  if (fs.existsSync(path.join(dir, 'Assets')) && fs.existsSync(path.join(dir, 'ProjectSettings'))) root = path.join(dir, 'Assets');
  const entries = [];
  const walk = async (d) => {
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) { if (!/^(Library|Temp|Logs|obj)$/.test(e.name)) await walk(abs); continue; }
      if (e.name.endsWith('.meta')) continue;
      const rel = 'Assets/' + path.relative(root, abs).split(path.sep).join('/');
      entries.push({ path: rel, abs, meta: await fsp.readFile(abs + '.meta', 'utf8').catch(() => null) });
    }
  };
  await walk(root);
  const name = path.basename(root === dir ? dir : path.dirname(root));
  return writeUnityEntries(project, entries, name, log);
}

// ---------- plain model files: bring their textures along ----------
async function copyModelCompanions(project, srcFile, destRel, log) {
  const dir = path.dirname(srcFile);
  const destDir = path.posix.dirname(destRel);
  const wanted = new Set();
  if (/\.obj$/i.test(srcFile)) {
    const mtl = srcFile.replace(/\.obj$/i, '.mtl');
    if (fs.existsSync(mtl)) {
      await fsp.copyFile(mtl, project.resolve(destRel.replace(/\.obj$/i, '.mtl')));
      for (const m of (await fsp.readFile(mtl, 'utf8')).matchAll(/^\s*map_\w+\s+(?:-\S+\s+\S+\s+)*(.+)$/gm)) wanted.add(m[1].trim());
    }
  }
  if (/\.fbx$/i.test(srcFile)) {
    const bytes = await fsp.readFile(srcFile);
    const text = bytes.toString('latin1');
    for (const m of text.matchAll(/[\w\-. ()\\/:]{1,200}\.(png|jpe?g|tga|bmp)/gi)) wanted.add(m[0]);
    const fbm = srcFile.replace(/\.fbx$/i, '.fbm');
    if (fs.existsSync(fbm)) for (const f of await fsp.readdir(fbm)) wanted.add(path.join(path.basename(fbm), f));
  }
  if (/\.gltf$/i.test(srcFile)) {
    try { const j = JSON.parse(await fsp.readFile(srcFile, 'utf8')); for (const b of [...(j.buffers || []), ...(j.images || [])]) if (b.uri && !b.uri.startsWith('data:')) wanted.add(decodeURIComponent(b.uri)); } catch { /* ignore */ }
  }
  let n = 0;
  for (const w of wanted) {
    const base = w.split(/[\\/]/).pop();
    const candidates = [path.resolve(dir, w), path.join(dir, base), path.join(dir, 'textures', base), path.join(dir, 'Textures', base), path.join(dir, '..', 'textures', base), path.join(dir, '..', 'Textures', base)];
    const found = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
    if (!found) continue;
    // keep the relative layout the model expects when it is a simple relative path
    const relWant = !path.isAbsolute(w) && !w.includes(':') && !w.startsWith('..') ? w.split('\\').join('/') : base;
    const dest = project.resolve(`${destDir}/${relWant}`);
    if (fs.existsSync(dest)) continue;
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(found, dest);
    n++;
  }
  if (n) log?.('info', `Copied ${n} texture/data file(s) used by ${path.basename(srcFile)}`);
}

// ---------- Unreal ----------
function epicRoots() {
  const roots = [];
  for (const base of [process.env.ProgramFiles || 'C:\\Program Files', 'C:\\Program Files', 'D:\\Program Files', 'D:\\Epic Games', 'C:\\Epic Games']) {
    const epic = base.endsWith('Epic Games') ? base : path.join(base, 'Epic Games');
    if (!fs.existsSync(epic)) continue;
    for (const d of fs.readdirSync(epic)) if (/^UE_\d/.test(d)) roots.push({ version: d.slice(3), dir: path.join(epic, d) });
  }
  const seen = new Set();
  return roots.filter((r) => !seen.has(r.dir) && seen.add(r.dir)).sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
}
function editorCmd(root) {
  for (const exe of ['UnrealEditor-Cmd.exe', 'UE4Editor-Cmd.exe']) {
    const p = path.join(root.dir, 'Engine', 'Binaries', 'Win64', exe);
    if (fs.existsSync(p)) return p;
  }
  return null;
}
function findUProject(file) {
  let d = path.dirname(file);
  for (let i = 0; i < 12; i++) {
    const up = fs.existsSync(d) && fs.readdirSync(d).find((f) => f.endsWith('.uproject'));
    if (up) return path.join(d, up);
    const parent = path.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  return null;
}
function objectPathFor(uproject, file) {
  const root = path.dirname(uproject);
  const rel = path.relative(root, file).split(path.sep);
  const name = path.basename(file).replace(/\.u(asset|map)$/i, '');
  if (rel[0] === 'Content') return `/Game/${rel.slice(1, -1).concat(name).join('/')}.${name}`;
  if (rel[0] === 'Plugins') {
    const ci = rel.indexOf('Content');
    if (ci > 0) return `/${rel[ci - 1]}/${rel.slice(ci + 1, -1).concat(name).join('/')}.${name}`;
  }
  return null;
}

const UE_SCRIPT = String.raw`
import unreal, os, json, re, traceback
assets = json.loads(os.environ['BS_ASSETS'])
out = os.environ['BS_OUT']
results = []
def export(obj, filename):
    task = unreal.AssetExportTask()
    task.object = obj
    task.filename = filename
    task.automated = True
    task.prompt = False
    task.replace_identical = True
    task.exporter = None
    if filename.lower().endswith('.fbx'):
        opt = unreal.FbxExportOption()
        opt.ascii = False
        opt.collision = False
        opt.level_of_detail = False
        try: opt.export_morph_targets = True
        except Exception: pass
        task.options = opt
    ok = unreal.Exporter.run_asset_export_task(task)
    return ok and os.path.exists(filename)
def safe(s): return re.sub(r'[^A-Za-z0-9_.-]+', '_', s)
BASE = re.compile(r'(basecolor|base_color|albedo|diffuse|_d$|_bc$|_c$|color)', re.I)
NOT = re.compile(r'(normal|_n$|_bn$|_orm$|rough|metal|_ao$|mask|_m$|height|emiss)', re.I)
exported_tex = {}
PARAM_BASE = re.compile(r'(base|albedo|diffuse|color|colour|tex|main)', re.I)
def mat_textures(mat):
    # (parameter name, texture) pairs, best guesses first
    pairs = []
    m = mat
    while m is not None and isinstance(m, unreal.MaterialInstance):
        try:
            for p in m.get_editor_property('texture_parameter_values') or []:
                if p.parameter_value: pairs.append((str(p.parameter_info.name), p.parameter_value))
        except Exception: pass
        try: m = m.get_editor_property('parent')
        except Exception: m = None
    try:
        base = mat.get_base_material()
        for p in unreal.MaterialEditingLibrary.get_texture_parameter_names(base):
            t = unreal.MaterialEditingLibrary.get_material_instance_texture_parameter_value(mat, p) if isinstance(mat, unreal.MaterialInstance) else None
            if t: pairs.append((str(p), t))
        for t in unreal.MaterialEditingLibrary.get_used_textures(base): pairs.append(('', t))
    except Exception: pass
    return pairs
def texture_for(mat):
    if mat is None: return None
    pairs = mat_textures(mat)
    pick = None
    for p, t in pairs:
        if p and PARAM_BASE.search(p) and not NOT.search(p) and not NOT.search(t.get_name()): pick = t; break
    if pick is None:
        for p, t in pairs:
            if BASE.search(t.get_name()) and not NOT.search(t.get_name()): pick = t; break
    if pick is None:
        for p, t in pairs:
            if not NOT.search(t.get_name()) and not NOT.search(p): pick = t; break
    if pick is None: return None
    key = pick.get_path_name()
    if key not in exported_tex:
        os.makedirs(os.path.join(out, 'Textures'), exist_ok=True)
        exported_tex[key] = None
        for ext in ('.tga', '.png', '.bmp'):
            fn = os.path.join(out, 'Textures', safe(pick.get_name()) + ext)
            try:
                if export(pick, fn): exported_tex[key] = fn; break
            except Exception as e: unreal.log_warning('texture export failed ' + fn + ': ' + str(e))
    return exported_tex[key]
for a in assets:
    r = {'asset': a, 'ok': False}
    try:
        obj = unreal.EditorAssetLibrary.load_asset(a)
        if obj is None: raise Exception('could not load asset')
        r['type'] = obj.get_class().get_name()
        name = safe(obj.get_name())
        if isinstance(obj, (unreal.SkeletalMesh, unreal.StaticMesh)):
            fn = os.path.join(out, name + '.fbx')
            r['ok'] = export(obj, fn); r['file'] = fn
            mats = {}
            slots = obj.materials if isinstance(obj, unreal.SkeletalMesh) else obj.static_materials
            for s in slots:
                mi = s.material_interface
                t = texture_for(mi)
                if t:
                    for key in {str(s.material_slot_name), mi.get_name() if mi else ''}:
                        if key: mats[key] = t
            r['materials'] = mats
        elif isinstance(obj, unreal.AnimSequence):
            fn = os.path.join(out, 'Animations', name + '.fbx')
            os.makedirs(os.path.dirname(fn), exist_ok=True)
            r['ok'] = export(obj, fn); r['file'] = fn; r['animation'] = True
        elif isinstance(obj, unreal.Texture):
            fn = os.path.join(out, 'Textures', name + '.tga')
            os.makedirs(os.path.dirname(fn), exist_ok=True)
            r['ok'] = export(obj, fn); r['file'] = fn
        elif isinstance(obj, unreal.SoundWave):
            fn = os.path.join(out, 'Audio', name + '.wav')
            os.makedirs(os.path.dirname(fn), exist_ok=True)
            r['ok'] = export(obj, fn); r['file'] = fn
        else:
            r['error'] = 'BlackShark can import meshes, skeletal meshes, animations, textures and sounds. This is a ' + r['type'] + '.'
    except Exception as e:
        r['error'] = str(e) + ' ' + traceback.format_exc()[-300:]
    results.append(r)
with open(os.path.join(out, 'results.json'), 'w') as f: json.dump(results, f, indent=1)
print('BLACKSHARK_EXPORT_DONE')
`;

function runUnreal(cmd, uproject, assets, outDir, log) {
  return new Promise((resolve, reject) => {
    const script = path.join(outDir, 'blackshark_export.py');
    fs.writeFileSync(script, UE_SCRIPT);
    const args = [uproject, '-run=pythonscript', `-script=${script}`, '-EnablePlugins=PythonScriptPlugin,EditorScriptingUtilities',
      '-unattended', '-nop4', '-nosplash', '-NullRHI', '-nosound', '-stdout', '-FullStdOutLogOutput'];
    log?.('info', `Starting Unreal Editor (${path.basename(path.dirname(path.dirname(path.dirname(path.dirname(cmd)))))}) to convert ${assets.length} asset(s)… this can take a few minutes the first time.`);
    const p = spawn(cmd, args, { env: { ...process.env, BS_ASSETS: JSON.stringify(assets), BS_OUT: outDir }, windowsHide: true });
    let tail = '';
    const onData = (d) => {
      const s = d.toString();
      tail = (tail + s).slice(-6000);
      for (const line of s.split(/\r?\n/)) {
        if (/LogPython: Error|Error: |Fatal/i.test(line) && !/ShaderCompile|DerivedDataCache/i.test(line)) log?.('warn', 'Unreal: ' + line.trim().slice(0, 300));
      }
    };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    const timer = setTimeout(() => { p.kill(); reject(new Error('Unreal Editor took longer than 20 minutes.')); }, 20 * 60 * 1000);
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      const res = path.join(outDir, 'results.json');
      if (fs.existsSync(res)) return resolve(JSON.parse(fs.readFileSync(res, 'utf8')));
      reject(new Error(`Unreal Editor finished (code ${code}) without exporting. Last output:\n${tail.split('\n').slice(-12).join('\n')}`));
    });
  });
}

async function importUnreal(project, files, log) {
  const groups = new Map();
  const report = { models: [], animations: [], textures: 0, audio: 0, failed: [] };
  for (let f of files) {
    // Unreal needs the long form of the path (not 8.3 names like KUTIEL~1)
    try { f = fs.realpathSync.native(f); } catch { /* keep as given */ }
    const up = findUProject(f);
    if (!up) { report.failed.push(`${path.basename(f)}: not inside an Unreal project folder (needs the .uproject it belongs to). Export it from Unreal as FBX instead.`); continue; }
    const op = objectPathFor(up, f);
    if (!op) { report.failed.push(`${path.basename(f)}: must be inside the project's Content folder.`); continue; }
    (groups.get(up) || groups.set(up, []).get(up)).push(op);
  }
  const installs = epicRoots();
  for (const [uproject, assets] of groups) {
    let assoc = '';
    try { assoc = JSON.parse(fs.readFileSync(uproject, 'utf8')).EngineAssociation || ''; } catch { /* */ }
    const match = installs.find((r) => r.version === assoc) || installs.find((r) => assoc && r.version.startsWith(assoc.split('.')[0]) && editorCmd(r)) || installs.find((r) => editorCmd(r));
    const cmd = match && editorCmd(match);
    if (!cmd) { report.failed.push(`No Unreal Editor found on this PC for ${path.basename(uproject)}. Install it from the Epic Games Launcher, or export the asset from Unreal as FBX.`); continue; }
    if (assoc && match.version !== assoc) log?.('warn', `${path.basename(uproject)} is for Unreal ${assoc}; using Unreal ${match.version}.`);
    const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'blackshark-ue-'));
    let results;
    try { results = await runUnreal(cmd, uproject, assets, outDir, log); }
    catch (e) { report.failed.push(`${path.basename(uproject)}: ${e.message}`); continue; }
    const dest = `assets/unreal/${safeName(path.basename(uproject, '.uproject'))}`;
    const copied = new Map();
    const bring = async (abs) => {
      if (!abs || !fs.existsSync(abs)) return null;
      if (copied.has(abs)) return copied.get(abs);
      const rel = `${dest}/${path.relative(outDir, abs).split(path.sep).join('/')}`;
      await fsp.mkdir(path.dirname(project.resolve(rel)), { recursive: true });
      await fsp.copyFile(abs, project.resolve(rel));
      copied.set(abs, rel);
      return rel;
    };
    for (const r of results) {
      if (!r.ok) { report.failed.push(`${r.asset}: ${r.error || 'export failed'}`); continue; }
      const rel = await bring(r.file);
      if (r.animation) report.animations.push(rel);
      else if (/\.fbx$/i.test(rel)) {
        report.models.push(rel);
        const sidecar = {};
        for (const [slot, tex] of Object.entries(r.materials || {})) { const t = await bring(tex); if (t) sidecar[slot] = { map: t }; }
        if (Object.keys(sidecar).length) await project.writeText(`${rel}.materials.json`, JSON.stringify(sidecar, null, 2));
      } else if (/\.tga$/i.test(rel)) report.textures++;
      else report.audio++;
    }
    report.textures += [...copied.values()].filter((p) => /\.tga$/i.test(p)).length - report.textures;
    await fsp.rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
  log?.('info', `Unreal import: ${report.models.length} model(s), ${report.animations.length} animation(s), ${report.textures} texture(s)` + (report.failed.length ? `; ${report.failed.length} problem(s)` : ''));
  for (const f of report.failed) log?.('warn', 'Unreal import: ' + f);
  return report;
}

module.exports = { importUnityPackage, importUnityFolder, importUnreal, copyModelCompanions, parseTar, parseUnityMaterial, parseModelRemaps, epicRoots };
