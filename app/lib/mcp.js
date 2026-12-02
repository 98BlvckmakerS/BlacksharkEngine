// The engine's MCP server: gives Claude tools to see and change the live editor.
// Runs on 127.0.0.1 with a random bearer token. Scene tools are answered by the editor window.
const http = require('http');
const crypto = require('crypto');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');

const vec3 = z.array(z.number()).length(3);
const objectSpec = {
  type: z.enum(['sprite', 'box', 'sphere', 'cylinder', 'capsule', 'cone', 'torus', 'plane', 'model', 'light', 'camera', 'empty', 'vfx']).describe('Object type (sprite = 2D picture or coloured rect/circle; vfx = particle effect, props.effect = "assets/vfx/x.vfx.json")'),
  name: z.string().optional(),
  parent: z.string().nullable().optional().describe('Parent object id'),
  position: vec3.optional(), rotation: vec3.optional().describe('Degrees'), scale: vec3.optional(),
  props: z.record(z.string(), z.any()).optional().describe('Type props, e.g. {color:"#ff0000", toon:true, outline:true} or {model:"assets/models/x.glb"} or light {kind:"point", intensity:2}. Sprite: {image:"assets/textures/hero.png", color, shape:"rect|circle", pixelsPerUnit:100, pixelArt, flipX, layer, opacity, columns, rows, frame, animations:{run:{frames:"0-5", fps:10, loop:true}}}. 2D camera: {projection:"orthographic", size:5}'),
  physics: z.record(z.string(), z.any()).optional().describe('{body:"none|static|dynamic|kinematic", shape:"auto|box|sphere|capsule|cylinder", mass, friction, restitution, sensor, lockRotation}'),
  scripts: z.array(z.object({ src: z.string(), params: z.record(z.string(), z.any()).optional() })).optional().describe('e.g. [{src:"scripts/player.js", params:{speed:6}}]; also visual scripts (scripts/x.vs.json) and AI behaviour trees (scripts/x.bt.json)'),
  animation: z.record(z.string(), z.any()).optional().describe('Models: {clip:"Run", autoplay:true, loop:true} or {graph:"assets/anim/hero.anim.json"} for a state machine. Sprites: {clip:"idle", autoplay:true} (a name from props.animations)'),
};

const text = (v) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });

function buildServer(api) {
  const server = new McpServer({ name: 'blackshark-engine', version: '0.1.0' });
  const tool = (name, description, inputSchema, fn) =>
    server.registerTool(name, { description, inputSchema }, async (args) => {
      try { return await fn(args || {}); }
      catch (e) { return { isError: true, content: [{ type: 'text', text: `Error: ${e.message || e}` }] }; }
    });

  tool('get_project_info', 'Project name, folder, open scene, scenes, scripts and asset list.', {},
    async () => text(await api.projectInfo()));
  tool('get_scene', 'Full JSON of the scene open in the editor (including unsaved changes).', {},
    async () => text(await api.editor('getScene')));
  tool('list_objects', 'Short list of objects in the open scene: id, name, type, parent, position, scripts.', {},
    async () => text(await api.editor('listObjects')));
  tool('add_object', 'Add an object to the open scene. Returns the new object.', objectSpec,
    async (a) => text(await api.editor('addObject', a)));
  tool('update_object', 'Change an object. patch is deep-merged into the object definition, e.g. {"transform":{"position":[0,1,0]},"props":{"color":"#f00"}}. Arrays (like scripts) are replaced.',
    { id: z.string(), patch: z.record(z.string(), z.any()) },
    async (a) => text(await api.editor('updateObject', a)));
  tool('delete_object', 'Delete an object (and its children).', { id: z.string() },
    async (a) => text(await api.editor('deleteObject', a)));
  tool('update_scene_settings', 'Change scene settings: background, ambientColor, ambientIntensity, gravity, mainCamera (object id), fog, fogNear, fogFar; graphics { style: "toon"|"stylized"|"realistic", plus optional overrides: toneMapping (none/aces/agx/neutral), exposure, sky, sunElevation, sunAzimuth, environment (none/room/sky), envIntensity, bloom, bloomStrength, bloomThreshold, ao, antialias (msaa/smaa/fxaa/none), saturation, contrast, vignette, shadows (soft/hard/off), shadowSize, materials (as-is/standard) }; cameraShake { enabled, strength, onImpact, impactThreshold }. Nested objects merge; null resets a graphics field to the style preset.',
    { patch: z.record(z.string(), z.any()) }, async (a) => text(await api.editor('updateSettings', a)));
  tool('select_object', 'Select an object in the editor so the user sees it.', { id: z.string() },
    async (a) => text(await api.editor('select', a)));
  tool('save_scene', 'Save the open scene to disk.', {}, async () => text(await api.editor('save')));
  tool('open_scene', 'Open a scene file (saves the current one first).', { path: z.string().describe('e.g. scenes/level2.scene.json') },
    async (a) => text(await api.editor('openScene', a)));
  tool('new_scene', 'Create a new scene file with a camera, light and ground, and open it.', { path: z.string() },
    async (a) => text(await api.editor('newScene', a)));
  tool('import_asset', 'Import files or folders from this computer into the project: models (FBX, glTF/GLB, OBJ), textures (PNG, JPG, TGA), audio, Unity .unitypackage files or Unity Assets folders, and Unreal .uasset files (converted to FBX + TGA with the installed Unreal Editor; can take minutes). Returns the imported model paths.',
    { paths: z.array(z.string()).describe('Absolute file paths') }, async (a) => text(await api.importAssets(a.paths)));
  tool('get_model_info', 'Animation clip names and size of a model asset.', { path: z.string() },
    async (a) => text(await api.editor('modelInfo', a)));
  tool('play', 'Start Play mode (runs the game in the editor viewport).', {},
    async () => text(await api.editor('play')));
  tool('stop', 'Stop Play mode and return to editing.', {}, async () => text(await api.editor('stop')));
  tool('get_console', 'Recent editor and game console messages (errors, warnings, logs).',
    { limit: z.number().optional() }, async (a) => text(await api.editor('getConsole', a)));
  tool('screenshot', 'Picture of the editor window (or the running game in Play mode).', {},
    async () => ({ content: [{ type: 'image', data: await api.screenshot(), mimeType: 'image/png' }] }));
  tool('wait', 'Wait a number of seconds (max 20), e.g. to let the game run before a screenshot.',
    { seconds: z.number() }, async (a) => { await new Promise((r) => setTimeout(r, Math.min(a.seconds, 20) * 1000)); return text('ok'); });
  tool('get_graph_schema', 'Node catalogue and file format for BlackShark graph assets, so you can write them as JSON files: "visual-script" (*.vs.json, attach like a script), "behaviour-tree" (*.bt.json, AI, attach like a script), "anim-graph" (*.anim.json, set animation.graph on a model), "vfx" (*.vfx.json, used by type "vfx" objects via props.effect). Includes a working example of each.',
    { kind: z.enum(['visual-script', 'behaviour-tree', 'anim-graph', 'vfx']) }, async (a) => text(await api.editor('graphSchema', a)));
  tool('open_asset_editor', 'Open a visual script, behaviour tree, anim graph or VFX file in its editor window so the user can see it.',
    { path: z.string() }, async (a) => text(await api.editor('openAssetEditor', a)));
  tool('generate_image', 'Generate game art with the user\'s AI image provider (Gemini "Nano Banana" or fal) and save it as a PNG in the project. Use it for sprites, dialogue portraits, comic panels, backgrounds, items and tiles. Costs the user a little per image, so generate what the game needs, not variations. With place:true in a 2D scene it is also added as a sprite. Returns { path, width, height, sprite? }.',
    {
      prompt: z.string().describe('What to draw: subject, pose, mood, colours. Name the character and key look details for consistency.'),
      name: z.string().optional().describe('File name without extension, e.g. "kuti-portrait-angry"'),
      kind: z.enum(['sprite', 'portrait', 'background', 'panel', 'item', 'tile', 'free']).optional().describe('What the image is for (adds composition hints). Default free'),
      style: z.enum(['comic', 'manga', 'ink-noir', 'pixel-art', 'cartoon', 'painted', 'visual-novel', 'none']).optional().describe('Art style preset. Default comic'),
      aspect: z.enum(['square', 'portrait', 'tall', 'landscape', 'wide', 'banner']).optional().describe('Default square; backgrounds and panels usually wide'),
      transparent: z.boolean().optional().describe('Cut the subject out (transparent background). Use for sprites, portraits and items'),
      references: z.array(z.string()).optional().describe('Up to 4 project image paths to keep a character or style consistent (e.g. an earlier portrait)'),
      folder: z.string().optional().describe('Project folder, default assets/textures/generated'),
      place: z.boolean().optional().describe('Also add it to the open scene as a sprite'),
      provider: z.enum(['gemini', 'fal']).optional().describe('Default: the provider chosen in the editor'),
    },
    async (a) => text(await api.editor('generateImage', a, 180000)));
  tool('build_web', 'Export the game as a static web build in build/web (ready for Render / itch.io).', {},
    async () => text(await api.buildWeb()));
  return server;
}

async function startMcpServer(api, port = 0) {
  const token = crypto.randomBytes(24).toString('hex');
  const httpServer = http.createServer(async (req, res) => {
    if (!req.url.startsWith('/mcp')) { res.writeHead(404).end(); return; }
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end('Unauthorized'); return; }
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      try {
        const server = buildServer(api);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on('close', () => { transport.close(); server.close(); });
        await server.connect(transport);
        await transport.handleRequest(req, res, body ? JSON.parse(body) : undefined);
      } catch (e) {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: e.message }, id: null }));
      }
    });
  });
  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, '127.0.0.1', resolve);
  }).catch(async (e) => {
    if (port === 0) throw e;
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  });
  const actual = httpServer.address().port;
  return {
    port: actual, token, url: `http://127.0.0.1:${actual}/mcp`,
    config: { mcpServers: { 'blackshark-engine': { type: 'http', url: `http://127.0.0.1:${actual}/mcp`, headers: { Authorization: `Bearer ${token}` } } } },
    close: () => httpServer.close(),
  };
}

module.exports = { startMcpServer };
