// BlackShark Engine: Electron main process.
const { app, BrowserWindow, ipcMain, dialog, protocol, shell, Menu } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Project } = require('./lib/project');
const { Git } = require('./lib/git');
const { ClaudeSession } = require('./lib/claude');
const { startMcpServer } = require('./lib/mcp');
const { buildWeb, preview, MIME } = require('./lib/build');
const templates = require('./lib/templates');
const { ImageGen } = require('./lib/imagegen');

const ENGINE_ROOT = path.join(__dirname, '..');
// Same settings folder whether run from source (name "blackshark-engine") or installed ("BlackShark Engine").
app.setPath('userData', path.join(app.getPath('appData'), 'blackshark-engine'));
const SELFTEST = (process.argv.find((a) => a.startsWith('--selftest=')) || '').split('=').slice(1).join('=') || null;

protocol.registerSchemesAsPrivileged([{
  scheme: 'blackshark',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

let win = null;
let project = null;
let git = null;
let claude = null;
let mcp = null;
const pending = new Map();
const engineLog = (level, msg) => { win?.webContents.send('engine:log', { level, msg }); if (SELFTEST) process.stdout.write(`[import] ${level}: ${msg}\n`); };
let reqSeq = 0;

// ---------- recent projects ----------
const recentFile = () => path.join(app.getPath('userData'), 'recent.json');
function readRecent() {
  try { return JSON.parse(fs.readFileSync(recentFile(), 'utf8')).filter((p) => fs.existsSync(path.join(p, 'project.json'))); }
  catch { return []; }
}
function addRecent(dir) {
  const list = [dir, ...readRecent().filter((p) => p !== dir)].slice(0, 12);
  fs.mkdirSync(path.dirname(recentFile()), { recursive: true });
  fs.writeFileSync(recentFile(), JSON.stringify(list, null, 2));
}

// ---------- blackshark:// protocol ----------
// blackshark://app/...      files of the engine itself (editor, runtime, node_modules)
// blackshark://project/...  files of the open project
function registerProtocol() {
  protocol.handle('blackshark', async (req) => {
    const url = new URL(req.url);
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    let base;
    if (url.host === 'app') base = ENGINE_ROOT;
    else if (url.host === 'project' && project) base = project.root;
    else return new Response('Not found', { status: 404 });
    const abs = path.resolve(base, rel);
    if (abs !== base && !abs.startsWith(base + path.sep)) return new Response('Forbidden', { status: 403 });
    try {
      const data = await fsp.readFile(abs);
      return new Response(data, {
        headers: {
          'content-type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
          'access-control-allow-origin': '*',
          'cache-control': url.host === 'project' ? 'no-store' : 'max-age=3600',
        },
      });
    } catch {
      return new Response('Not found: ' + rel, { status: 404 });
    }
  });
}

// ---------- editor bridge (MCP -> renderer) ----------
function askEditor(method, args = {}, timeoutMs = 60000) {
  if (!win || win.isDestroyed()) return Promise.reject(new Error('Editor window is not open.'));
  if (!project) return Promise.reject(new Error('No project is open in BlackShark Engine.'));
  const id = ++reqSeq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Editor did not answer ${method} in time.`)); }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    win.webContents.send('mcp:request', { id, method, args });
  });
}
ipcMain.on('mcp:response', (_e, { id, result, error }) => {
  const p = pending.get(id);
  if (!p) return;
  clearTimeout(p.timer);
  pending.delete(id);
  error ? p.reject(new Error(error)) : p.resolve(result);
});

async function screenshotBase64() {
  if (!win) throw new Error('No window');
  let img = await win.webContents.capturePage();
  const { width } = img.getSize();
  if (width > 1280) img = img.resize({ width: 1280 });
  return img.toPNG().toString('base64');
}

const mcpApi = {
  editor: askEditor,
  screenshot: screenshotBase64,
  async projectInfo() {
    if (!project) throw new Error('No project is open.');
    const files = await project.list();
    const by = (pre) => files.filter((f) => f.path.startsWith(pre)).map((f) => f.path);
    const open = await askEditor('currentScenePath').catch(() => null);
    return { name: project.meta.name, mode: project.meta.mode || '3d', folder: project.root, openScene: open, startScene: project.meta.startScene,
      scenes: by('scenes/'), scripts: by('scripts/'), assets: by('assets/') };
  },
  async importAssets(paths) {
    if (!project) throw new Error('No project is open.');
    const out = await project.importFiles(paths, engineLog);
    win?.webContents.send('project:filesChanged', out);
    return { imported: out };
  },
  async buildWeb() {
    if (!project) throw new Error('No project is open.');
    await askEditor('save').catch(() => {});
    return buildWeb(project.root);
  },
};

async function writeMcpConfig() {
  const file = path.join(app.getPath('userData'), 'mcp-config.json');
  await fsp.writeFile(file, JSON.stringify(mcp.config, null, 2));
  return file;
}

// ---------- projects ----------
async function openProject(dir) {
  project?.close();
  claude?.stop();
  project = await Project.open(dir);
  git = new Git(project.root);
  if (!(await git.isRepo())) {
    try { await git.init(); } catch (e) { console.warn('git init failed:', e.message); }
  }
  const mcpConfigPath = await writeMcpConfig();
  claude = new ClaudeSession({
    projectRoot: project.root, mcpConfigPath, stateDir: path.join(project.root, '.blackshark'),
    onEvent: (ev) => win?.webContents.send('claude:event', ev),
  });
  project.watch((files) => win?.webContents.send('project:filesChanged', files));
  addRecent(project.root);
  win?.setTitle(`${project.meta.name} — BlackShark Engine`);
  return { root: project.root, meta: project.meta };
}

const need = () => { if (!project) throw new Error('No project is open.'); return project; };

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, value: await fn(...args) }; }
    catch (e) { return { ok: false, error: e.message || String(e) }; }
  });
}

handle('app:info', async () => ({
  version: app.getVersion(), platform: process.platform, selftest: SELFTEST, mcpTest: process.env.BLACKSHARK_MCP_TEST === '1',
  placeModels: process.env.BLACKSHARK_SELFTEST_PLACE ? JSON.parse(process.env.BLACKSHARK_SELFTEST_PLACE) : null,
  selftestTemplate: process.env.BLACKSHARK_SELFTEST_TEMPLATE || null, imagegenMock: process.env.BLACKSHARK_IMAGEGEN_MOCK === '1', gfxProbe: process.env.BLACKSHARK_GFX_PROBE ? JSON.parse(process.env.BLACKSHARK_GFX_PROBE) : null,
  mcp: mcp ? { url: mcp.url, port: mcp.port } : null, recent: readRecent(),
  documents: app.getPath('documents'), templates: templates.templateList(),
}));
handle('project:create', async ({ name, template, parent }) => {
  let dir = parent;
  if (!dir) {
    const gh = path.join(app.getPath('documents'), 'GitHub');
    const r = await dialog.showOpenDialog(win, { title: 'Where should the project folder go?', defaultPath: fs.existsSync(gh) ? gh : app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    dir = r.filePaths[0];
  }
  const p = await Project.create(dir, name, template);
  return openProject(p.root);
});
handle('project:open', async (dir) => {
  if (!dir) {
    const r = await dialog.showOpenDialog(win, { title: 'Open a BlackShark Engine project folder', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    dir = r.filePaths[0];
  }
  return openProject(dir);
});
handle('project:close', async () => { project?.close(); claude?.stop(); project = git = claude = null; win?.setTitle('BlackShark Engine'); });
handle('project:readText', (rel) => need().readText(rel));
handle('project:writeText', (rel, text) => need().writeText(rel, text));
handle('project:writeBinary', async (rel, base64) => {
  const abs = need().resolve(rel);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  await fsp.writeFile(abs, Buffer.from(String(base64), 'base64'));
  return rel;
});
handle('project:readBase64', async (rel) => (await fsp.readFile(need().resolve(rel))).toString('base64'));

// ---------- AI image generation (keys stay in the main process) ----------
let imagegen = null;
const imageGen = () => (imagegen ||= new ImageGen(app.getPath('userData')));
handle('imagegen:status', () => imageGen().status());
handle('imagegen:save', (patch) => imageGen().save(patch));
handle('imagegen:generate', async (opts = {}) => {
  // references: project image paths used to keep a character consistent
  const references = [];
  for (const rel of (opts.references || []).slice(0, 4)) {
    const ext = path.extname(rel).toLowerCase();
    references.push({ mime: ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png', data: (await fsp.readFile(need().resolve(rel))).toString('base64') });
  }
  engineLog('info', `Generating image with ${opts.provider || imageGen().settings.provider}…`);
  return imageGen().generate({ ...opts, references });
});
handle('project:exists', (rel) => need().exists(rel));
handle('project:list', (rel) => need().list(rel));
handle('project:remove', (rel) => need().remove(rel));
handle('project:rename', (a, b) => need().rename(a, b));
handle('project:saveMeta', async (meta) => { need().meta = meta; await project.writeText('project.json', JSON.stringify(meta, null, 2) + '\n'); });
handle('project:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import assets', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Game assets', extensions: ['glb', 'gltf', 'bin', 'fbx', 'obj', 'mtl', 'png', 'jpg', 'jpeg', 'webp', 'tga', 'bmp', 'mp3', 'ogg', 'wav', 'js', 'unitypackage', 'uasset', 'umap'] }] });
  if (r.canceled) return [];
  return need().importFiles(r.filePaths, engineLog);
});
handle('project:importPaths', (paths) => need().importFiles(paths, engineLog));
handle('project:importFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import a Unity project or Assets folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return [];
  return need().importFiles([r.filePaths[0]], engineLog);
});
handle('project:reveal', (rel) => shell.showItemInFolder(need().resolve(rel || '.')));
handle('project:newScript', async (name) => {
  const file = `scripts/${name.replace(/\.js$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-')}.js`;
  if (await need().exists(file)) throw new Error(`${file} already exists`);
  await project.writeText(file, templates.NEW_SCRIPT(name));
  return file;
});
handle('project:emptyScene', () => templates.emptyScene(project?.meta?.mode));

handle('git:status', () => git ? git.status() : { repo: false });
handle('git:init', () => git.init());
handle('git:log', () => git.log());
handle('git:diff', (file) => git.diff(file));
handle('git:show', (hash) => git.show(hash));
handle('git:commit', (msg) => git.commitAll(msg));
handle('git:checkpoint', (task) => git.checkpoint(task));
handle('git:commitClaude', (task) => git.commitClaude(task));
handle('git:revert', (hash) => git.revert(hash));
handle('git:restoreTo', (hash) => git.restoreTo(hash));
handle('git:discard', (file) => git.discardFile(file));
handle('git:branches', () => git.branches());
handle('git:createBranch', (n) => git.createBranch(n));
handle('git:switchBranch', (n) => git.switchBranch(n));
handle('git:setRemote', (u) => git.setRemote(u));
handle('git:push', () => git.push());
handle('git:pull', () => git.pull());

handle('claude:status', () => ClaudeSession.status());
handle('claude:login', () => ClaudeSession.openLogin());
handle('claude:send', ({ text, permissionMode, model }) => { if (!claude) throw new Error('Open a project first.'); claude.send(text, { permissionMode, model }); });
handle('claude:stop', () => claude?.stop());
handle('claude:newChat', () => claude?.newChat());
handle('claude:busy', () => !!claude?.busy);

handle('build:web', async () => buildWeb(need().root));
handle('build:preview', async () => {
  const dir = path.join(need().root, 'build', 'web');
  if (!fs.existsSync(path.join(dir, 'index.html'))) await buildWeb(project.root);
  const url = await preview(dir);
  await shell.openExternal(url);
  return url;
});
handle('shell:open', (url) => { if (/^https?:\/\//.test(url)) return shell.openExternal(url); });
handle('app:screenshotToFile', async (file) => {
  const data = Buffer.from(await screenshotBase64(), 'base64');
  await fsp.writeFile(file, data);
  return file;
});
handle('app:quit', () => app.quit());
handle('app:log', (line) => { if (SELFTEST) process.stdout.write(`[editor] ${line}\n`); });

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1600, height: 960, minWidth: 1100, minHeight: 700, backgroundColor: '#17171c', title: 'BlackShark Engine',
    show: !SELFTEST || process.env.BLACKSHARK_HIDE !== '1',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: !SELFTEST },
  });
  win.loadURL('blackshark://app/editor/index.html');
  win.webContents.on('console-message', (...args) => {
    if (!SELFTEST) return;
    const e = args[0];
    const msg = e?.message ?? args[2];
    const level = e?.level ?? args[1];
    process.stdout.write(`[console:${level}] ${msg}\n`);
  });
  win.on('closed', () => { win = null; });
}

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'File', submenu: [{ role: 'quit' }] },
  { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
  { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
  { label: 'Help', submenu: [{ label: 'Claude Code docs', click: () => shell.openExternal('https://code.claude.com/docs') }] },
]));

app.whenReady().then(async () => {
  registerProtocol();
  mcp = await startMcpServer(mcpApi, Number(process.env.BLACKSHARK_MCP_PORT || 47615));
  await writeMcpConfig();
  if (SELFTEST) process.stdout.write(`[main] MCP server on ${mcp.url}\n`);
  createWindow();
});
app.on('window-all-closed', () => { mcp?.close(); app.quit(); });
