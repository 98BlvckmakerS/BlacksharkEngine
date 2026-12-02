// Answers the engine MCP tools (called by Claude) using the live editor state.
import { state, getObject, addObject, updateObject, deleteObject, updateSettings, selectObject, saveScene, openScene, newScene, log, emit } from './state.js';

export function initBridge(viewport) {
  const handlers = {
    currentScenePath: () => state.scenePath,
    getScene: () => state.scene,
    listObjects: () => state.scene.objects.map((o) => ({
      id: o.id, name: o.name, type: o.type, parent: o.parent || null, position: o.transform.position,
      ...(o.props?.model ? { model: o.props.model } : {}),
      ...(o.physics?.body && o.physics.body !== 'none' ? { physics: o.physics.body } : {}),
      ...(o.scripts?.length ? { scripts: o.scripts.map((s) => s.src) } : {}),
    })),
    async addObject(a) {
      const extra = {};
      for (const k of ['name', 'parent', 'props', 'physics', 'scripts', 'animation']) if (a[k] !== undefined) extra[k] = a[k];
      const t = {};
      for (const k of ['position', 'rotation', 'scale']) if (a[k]) t[k] = a[k];
      if (a.type === 'model' && a.props?.model) {
        const d = await viewport.modelDefaults(a.props.model);
        extra.props = { ...d.props, ...a.props };
        if (!t.scale) t.scale = d.scale;
      }
      if (Object.keys(t).length) extra.transform = t;
      const def = addObject(a.type, extra);
      await viewport.whenSynced();
      return def;
    },
    async updateObject({ id, patch }) {
      if (patch && 'id' in patch) delete patch.id;
      const def = updateObject(resolveId(id), patch);
      await viewport.whenSynced();
      return def;
    },
    async deleteObject({ id }) { const gone = deleteObject(resolveId(id)); await viewport.whenSynced(); return { deleted: gone }; },
    async updateSettings({ patch }) { const s = updateSettings(patch); await viewport.whenSynced(); return s; },
    select({ id }) { selectObject(resolveId(id)); return { selected: state.selection }; },
    async save() { return { saved: await saveScene() }; },
    async openScene({ path }) { if (state.playing) viewport.stop(); if (state.dirty) await saveScene(); await openScene(path); await viewport.whenSynced(); return { opened: path }; },
    async newScene({ path }) { if (state.playing) viewport.stop(); return { created: await newScene(path) }; },
    modelInfo: ({ path }) => viewport.modelInfo(path),
    async graphSchema({ kind }) {
      if (kind === 'visual-script') { const m = await import('/runtime/visual-script.js'); return { file: '*.vs.json (put in scripts/)', format: '{ format:"blackshark-visual-script", version:1, variables:[{name,type,value}], nodes:[{id,type,x,y,values:{pin:value}}], links:[{from:[nodeId,outPin], to:[nodeId,inPin]}] }', rules: ['Exec pins (type exec) chain actions: event nodes output "then"; action nodes take "in".', 'Data inputs take one link; unlinked inputs use node.values[pin] or the default.', 'Object inputs named target default to the object the graph is attached to; a text value finds an object by name.', 'Variables become script params editable per object.'], nodes: m.describeNodes(), example: m.emptyVisualScript() }; }
      if (kind === 'behaviour-tree') { const m = await import('/runtime/behaviour-tree.js'); return { file: '*.bt.json (put in scripts/)', format: '{ format:"blackshark-behaviour-tree", version:1, blackboard:[{name,type,value}], nodes:[{id,type,x,y,values:{field:value},children:[ids in order]}] } with exactly one "root" node', rules: ['Ticked every frame from root. Statuses: success, failure, running.', 'Targets: object name, "$blackboardKey" or "x,y,z".', 'Movement uses a Dynamic physics body (lockRotation: true) when present, otherwise moves the object directly.', 'If the object anim graph has a "speed" float param it is set from the movement speed.'], nodes: m.describeBtNodes(), example: m.emptyBehaviourTree() }; }
      if (kind === 'anim-graph') { const m = await import('/runtime/anim-graph.js'); return { file: '*.anim.json (put in assets/anim/), used by a model with animation: { graph: path }', format: '{ format:"blackshark-anim-graph", version:1, params:[{name,type:"float|bool|trigger",value}], entry:stateId, states:[{id,name,x,y,clip,speed,loop} | {id,name,x,y,kind:"blend",param,clips:[{clip,at}],loop}], transitions:[{from:stateId|"any", to, fade, exitTime(0-1 or null), conditions:[{param, op, value}]}], any:{x,y} }', conditionOps: m.CONDITION_OPS, scriptApi: 'this.anim.set(name, value), this.anim.trigger(name), this.anim.get(name), this.anim.current (state name)', note: 'Use get_model_info for clip names.', example: m.emptyAnimGraph(['Idle', 'Walk', 'Run', 'Jump']) }; }
      const m = await import('/runtime/vfx.js'); return { file: '*.vfx.json (put in assets/vfx/), used by add_object type "vfx" with props.effect, or game.vfx(path, {position}) in scripts', ...m.describeVfx(), example: m.emptyVfx('fire') };
    },
    async generateImage(a) {
      const { generateImage } = await import('./imagegen.js');
      const r = await generateImage(a);
      if (r.sprite) await viewport.whenSynced();
      return r;
    },
    async openAssetEditor({ path }) { const { openAssetEditor } = await import('./assets.js'); await openAssetEditor(path); return { opened: path }; },
    async play() {
      if (!state.playing) await viewport.play();
      return { playing: state.playing, note: 'Use wait, then get_console / screenshot. Call stop when done.' };
    },
    stop() { viewport.stop(); return { playing: false }; },
    getConsole({ limit = 60 } = {}) {
      return state.logs.slice(-limit).map((e) => `${new Date(e.t).toLocaleTimeString()} [${e.level}] ${e.msg}`).join('\n') || '(console is empty)';
    },
  };

  // Claude sometimes passes a name instead of an id; accept that when it is unambiguous.
  function resolveId(id) {
    if (getObject(id)) return id;
    const byName = state.scene.objects.filter((o) => o.name === id);
    if (byName.length === 1) return byName[0].id;
    throw new Error(`No object with id "${id}". Use list_objects to see ids.`);
  }

  window.blackshark.onMcpRequest(async ({ id, method, args }) => {
    try {
      const fn = handlers[method];
      if (!fn) throw new Error(`Unknown editor method ${method}`);
      if (!state.scene && !['currentScenePath'].includes(method)) throw new Error('No scene is open in the editor.');
      const result = await fn(args || {});
      emit('mcpActivity', method);
      window.blackshark.mcpRespond({ id, result: result === undefined ? null : JSON.parse(JSON.stringify(result)) });
    } catch (e) {
      log('warn', `Claude tool ${method} failed: ${e.message}`);
      window.blackshark.mcpRespond({ id, error: e.message });
    }
  });
  return handlers;
}
