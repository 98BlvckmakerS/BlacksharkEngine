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
