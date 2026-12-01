// Safe bridge between the editor page and the main process.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = async (channel, ...args) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const on = (channel) => (cb) => {
  const fn = (_e, data) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('blackshark', {
  call,
  pathForFile: (file) => webUtils.getPathForFile(file),
  onMcpRequest: on('mcp:request'),
  mcpRespond: (msg) => ipcRenderer.send('mcp:response', msg),
  onClaudeEvent: on('claude:event'),
  onFilesChanged: on('project:filesChanged'),
  onEngineLog: on('engine:log'),
});
