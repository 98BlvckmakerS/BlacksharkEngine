// Creating and opening project assets by type (scripts, graphs, VFX, scenes, models…).
import { call, emit, toast } from './state.js';
import { emptyVisualScript } from '/runtime/visual-script.js';
import { emptyBehaviourTree } from '/runtime/behaviour-tree.js';
import { emptyAnimGraph } from '/runtime/anim-graph.js';
import { emptyVfx, VFX_PRESETS } from '/runtime/vfx.js';
import { emptyDialogue } from '/runtime/dialogue.js';

export const ASSET_KINDS = {
  visualScript: { label: 'Visual script', dir: 'scripts', ext: '.vs.json', make: () => emptyVisualScript() },
  behaviourTree: { label: 'AI behaviour tree', dir: 'scripts', ext: '.bt.json', make: () => emptyBehaviourTree() },
  animGraph: { label: 'Anim graph', dir: 'assets/anim', ext: '.anim.json', make: (o) => emptyAnimGraph(o?.clips || []) },
  dialogue: { label: 'Dialogue', dir: 'assets/dialogue', ext: '.dialogue.json', make: () => emptyDialogue() },
  vfx: { label: 'VFX effect', dir: 'assets/vfx', ext: '.vfx.json', make: (o) => emptyVfx(o?.preset || 'fire') },
};
export const VFX_PRESET_NAMES = Object.keys(VFX_PRESETS);

export const isGraph = (p) => /\.(vs|bt|anim|dialogue)\.json$/i.test(p);
export const isVfxFile = (p) => /\.vfx\.json$/i.test(p);
export const isScriptLike = (p) => p.startsWith('scripts/') && /\.(js|vs\.json|bt\.json)$/i.test(p);

// Returns the new file's project path.
export async function createAsset(kind, name, opts = {}) {
  const k = ASSET_KINDS[kind];
  if (!k) throw new Error(`Unknown asset kind ${kind}`);
  const base = String(name || kind).trim().replace(/\.(vs|bt|anim|vfx|dialogue)\.json$|\.json$/i, '').replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-') || kind;
  let path = `${k.dir}/${base}${k.ext}`;
  for (let i = 2; await call('project:exists', path); i++) path = `${k.dir}/${base}-${i}${k.ext}`;
  await call('project:writeText', path, JSON.stringify(k.make(opts), null, 2) + '\n');
  emit('assetsChanged');
  return path;
}

export async function openAssetEditor(path) {
  try {
    if (isVfxFile(path)) { const m = await import('./vfx-editor.js'); return await m.openVfxEditor(path); }
    if (isGraph(path)) { const m = await import('./graph-editors.js'); return await m.openGraphEditor(path); }
    const m = await import('./code-editor.js');
    return m.openCode(path);
  } catch (e) { toast(e.message, true); return null; }
}
