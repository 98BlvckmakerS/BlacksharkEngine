// Project folders: create, open, and safe file access inside the project root.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const templates = require('./templates');

const IGNORED_DIRS = new Set(['.git', '.blackshark', 'node_modules', 'build']);

class Project {
  constructor(root) {
    this.root = path.resolve(root);
  }

  static async open(root) {
    const p = new Project(root);
    const file = path.join(p.root, 'project.json');
    if (!fs.existsSync(file)) throw new Error(`No project.json in ${p.root}. This folder is not a BlackShark Engine project.`);
    p.meta = JSON.parse(await fsp.readFile(file, 'utf8'));
    await fsp.mkdir(path.join(p.root, '.blackshark'), { recursive: true });
    return p;
  }

  static async create(parentDir, name, template = 'starter') {
    const folder = name.trim().replace(/[<>:"/\\|?*]+/g, '').replace(/\s+/g, '-').toLowerCase();
    if (!folder) throw new Error('Please give the project a name.');
    const root = path.join(parentDir, folder);
    if (fs.existsSync(root) && (await fsp.readdir(root)).length) throw new Error(`Folder ${root} already exists and is not empty.`);
    const files = templates.projectFiles(name.trim(), template);
    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(root, rel);
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      await fsp.writeFile(abs, content);
    }
    for (const d of ['assets/models', 'assets/textures', 'assets/audio', 'ui']) {
      await fsp.mkdir(path.join(root, d), { recursive: true });
      await fsp.writeFile(path.join(root, d, '.gitkeep'), '');
    }
    return Project.open(root);
  }

  resolve(rel = '.') {
    const abs = path.resolve(this.root, String(rel).replace(/^[/\\]+/, ''));
    if (abs !== this.root && !abs.startsWith(this.root + path.sep)) throw new Error(`Path is outside the project: ${rel}`);
    return abs;
  }

  rel(abs) { return path.relative(this.root, abs).split(path.sep).join('/'); }

  async readText(rel) { return fsp.readFile(this.resolve(rel), 'utf8'); }

  async writeText(rel, text) {
    const abs = this.resolve(rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, text);
  }

  async exists(rel) { return fs.existsSync(this.resolve(rel)); }

  async remove(rel) {
    const abs = this.resolve(rel);
    if (abs === this.root) throw new Error('Refusing to delete the project root.');
    await fsp.rm(abs, { recursive: true, force: true });
  }

  async rename(from, to) {
    const a = this.resolve(from), b = this.resolve(to);
    await fsp.mkdir(path.dirname(b), { recursive: true });
    await fsp.rename(a, b);
  }

  // Recursive file list (relative paths, forward slashes).
  async list(relDir = '.') {
    const out = [];
    const walk = async (dir) => {
      let entries;
      try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.isDirectory()) { if (!IGNORED_DIRS.has(e.name)) await walk(path.join(dir, e.name)); }
        else if (e.name !== '.gitkeep') {
          const abs = path.join(dir, e.name);
          const st = await fsp.stat(abs);
          out.push({ path: this.rel(abs), size: st.size, mtime: st.mtimeMs });
        }
      }
    };
    await walk(this.resolve(relDir));
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  // Copy outside files into assets/<kind>/ and return their project paths.
  // Unity packages / folders and Unreal .uasset files go through the converters in importers.js.
  async importFiles(absPaths, log) {
    const imp = require('./importers');
    const imported = [];
    const plain = [];
    const unreal = [];
    for (const src of absPaths) {
      const ext = path.extname(src).toLowerCase();
      if (ext === '.unitypackage') {
        const r = await imp.importUnityPackage(this, src, log);
        imported.push(...r.models);
      } else if (ext === '.uasset' || ext === '.umap') unreal.push(src);
      else if (fs.existsSync(src) && fs.statSync(src).isDirectory()) {
        const r = await imp.importUnityFolder(this, src, log);
        imported.push(...r.models);
      } else plain.push(src);
    }
    if (unreal.length) {
      const r = await imp.importUnreal(this, unreal, log);
      imported.push(...r.models, ...r.animations);
    }
    imported.push(...(await this._copyPlain(plain, log)));
    return imported;
  }

  async _copyPlain(absPaths, log) {
    const kindOf = (f) => {
      const ext = path.extname(f).toLowerCase();
      if (['.glb', '.gltf', '.bin', '.fbx', '.obj', '.mtl'].includes(ext)) return 'assets/models';
      if (['.png', '.jpg', '.jpeg', '.webp', '.ktx2', '.hdr', '.tga', '.bmp'].includes(ext)) return 'assets/textures';
      if (['.mp3', '.ogg', '.wav', '.m4a'].includes(ext)) return 'assets/audio';
      if (ext === '.js') return 'scripts';
      return 'assets';
    };
    const imported = [];
    for (const src of absPaths) {
      const dir = kindOf(src);
      let name = path.basename(src).replace(/\s+/g, '_');
      let dest = this.resolve(`${dir}/${name}`);
      let n = 1;
      while (fs.existsSync(dest)) {
        const ext = path.extname(name);
        dest = this.resolve(`${dir}/${path.basename(name, ext)}_${n++}${ext}`);
      }
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.copyFile(src, dest);
      imported.push(this.rel(dest));
      if (/\.(fbx|obj|gltf)$/i.test(src)) await require('./importers').copyModelCompanions(this, src, this.rel(dest), log).catch((e) => log?.('warn', e.message));
    }
    return imported;
  }

  watch(onChange) {
    let timer = null;
    const pending = new Set();
    try {
      this.watcher = fs.watch(this.root, { recursive: true }, (_evt, file) => {
        if (!file) return;
        const rel = file.split(path.sep).join('/');
        const top = rel.split('/')[0];
        if (IGNORED_DIRS.has(top)) return;
        pending.add(rel);
        clearTimeout(timer);
        timer = setTimeout(() => { const list = [...pending]; pending.clear(); onChange(list); }, 250);
      });
    } catch (e) {
      console.warn('File watching unavailable:', e.message);
    }
  }

  close() { this.watcher?.close(); }
}

module.exports = { Project };
