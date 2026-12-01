// End-to-end check: starts the real app in self-test mode on a throwaway project,
// drives it through the MCP tools (like Claude would), then plays, builds and quits.
// Usage: npm test [-- <project-folder>]
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const electron = require('electron');

const dir = process.argv[2] || path.join(os.tmpdir(), `blackshark-selftest-${Date.now()}`, 'smoke-game');
fs.mkdirSync(path.dirname(dir), { recursive: true });
const userData = path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'blackshark-engine');

const results = [];
let failed = false;

async function mcpTest() {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const cfg = JSON.parse(fs.readFileSync(path.join(userData, 'mcp-config.json'), 'utf8')).mcpServers['blackshark-engine'];
  const client = new Client({ name: 'smoke-test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit: { headers: cfg.headers } }));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    if (r.isError) throw new Error(`${name}: ${r.content?.[0]?.text}`);
    return r;
  };
  const tools = (await client.listTools()).tools.map((t) => t.name);
  results.push(`mcp tools (${tools.length}): ${tools.join(', ')}`);
  const list = JSON.parse((await call('list_objects')).content[0].text);
  results.push(`mcp list_objects: ${list.length} objects`);
  const added = JSON.parse((await call('add_object', { type: 'box', name: 'MCP Crate', position: [-2, 3, 0], physics: { body: 'dynamic' } })).content[0].text);
  results.push(`mcp add_object: ${added.name} (${added.id})`);
  await call('update_object', { id: added.id, patch: { props: { color: '#3366ff' } } });
  const info = JSON.parse((await call('get_project_info')).content[0].text);
  results.push(`mcp project: ${info.name}, scripts=${info.scripts.length}`);
  await call('play');
  await call('wait', { seconds: 1.5 });
  const consoleText = (await call('get_console', { limit: 20 })).content[0].text;
  results.push('mcp console tail: ' + consoleText.split('\n').slice(-3).join(' / '));
  const shot = await call('screenshot');
  results.push(`mcp screenshot: ${shot.content[0].type} ${Math.round((shot.content[0].data || '').length / 1024)} KB`);
  await call('stop');
  for (const kind of ['visual-script', 'behaviour-tree', 'anim-graph', 'vfx']) {
    const schema = JSON.parse((await call('get_graph_schema', { kind })).content[0].text);
    results.push(`mcp get_graph_schema ${kind}: ${schema.nodes ? schema.nodes.length + ' node types' : Object.keys(schema.emitterDefaults || {}).length + ' emitter fields'}, example ok=${!!schema.example}`);
    if (!schema.example) failed = true;
  }
  await call('save_scene');
  await client.close();
}

// BLACKSHARK_EXE=<path to packaged exe> tests the built app instead of the source tree.
const packaged = process.env.BLACKSHARK_EXE;
const child = spawn(packaged || electron, packaged ? [`--selftest=${dir}`] : ['.', `--selftest=${dir}`], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, BLACKSHARK_MCP_TEST: '1', BLACKSHARK_MCP_PORT: '0', ELECTRON_ENABLE_LOGGING: '1' },
});
let buf = '';
child.stdout.on('data', (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    if (/SELFTEST|\[main\]|error/i.test(line)) console.log(line);
    if (line.includes('SELFTEST FAIL')) failed = true;
    if (/SELFTEST errors=(\d+)/.test(line) && RegExp.$1 !== '0') failed = true;
    const check = (re, bad, label) => { const m = line.match(re); if (m && bad(m)) { failed = true; console.log('  ^ FAILED CHECK: ' + label); } };
    check(/SELFTEST editor (\w+) opened \S+ \w+=(\S+)/, (m) => !(+m[2] > 0), 'editor window shows content');
    check(/spinnerYaw=(\S+) printed=(\w+)/, (m) => !(Math.abs(+m[1]) > 1) || m[2] !== 'true', 'visual script runs');
    check(/distanceToPlayer=(\S+)/, (m) => !(+m[1] >= 0 && +m[1] < 3.5), 'AI enemy chases the player');
    check(/vfx (?:playing|edit-preview) particles=(\S+)/, (m) => !(+m[1] > 0), 'VFX emits particles');
    check(/bt live statuses=(\S+)/, (m) => m[1] === 'none', 'behaviour tree editor shows live status');
    check(/game\.vfx spawned=(\w+)/, (m) => m[1] !== 'true', 'game.vfx spawns effects');
    if (line.includes('WAITING_FOR_MCP_TEST')) {
      mcpTest().catch((e) => { failed = true; results.push('MCP FAIL ' + e.message); })
        .finally(() => { fs.mkdirSync(path.join(dir, '.blackshark'), { recursive: true }); fs.writeFileSync(path.join(dir, '.blackshark', 'mcp-test-done'), '1'); });
    }
  }
});
child.stderr.on('data', (d) => { const s = d.toString(); if (/error/i.test(s) && !/GPU|gpu_|Autofill|DevTools/i.test(s)) console.error(s.trim()); });
const timer = setTimeout(() => { failed = true; console.error('Timed out'); child.kill(); }, 180000);
child.on('close', (code) => {
  clearTimeout(timer);
  console.log('\n' + results.join('\n'));
  console.log(`\nProject: ${dir}\nScreenshots: ${path.dirname(dir)}`);
  console.log(failed ? '\nSMOKE TEST FAILED' : '\nSMOKE TEST PASSED');
  process.exit(failed || code ? 1 : 0);
});
