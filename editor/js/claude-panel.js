// Claude panel: chat with Claude Code (signed in with your Claude account) about this project.
// Claude gets the engine's MCP tools, so it can see and change the scene, press Play, and read the console.
import { state, on, emit, el, call, log, toast, saveScene, esc } from './state.js';

export function initClaude() {
  const logEl = document.getElementById('cl-log');
  const statusEl = document.getElementById('cl-status');
  const input = document.getElementById('cl-text');
  const sendBtn = document.getElementById('cl-send');
  const stopBtn = document.getElementById('cl-stop');
  const modeSel = document.getElementById('cl-mode');
  const cpBox = document.getElementById('cl-checkpoint');
  let busy = false, task = '', thinking = null, auth = null;

  modeSel.value = localStorage.getItem('claude:mode') || 'acceptEdits';
  modeSel.addEventListener('change', () => localStorage.setItem('claude:mode', modeSel.value));
  cpBox.checked = localStorage.getItem('claude:checkpoint') !== '0';
  cpBox.addEventListener('change', () => localStorage.setItem('claude:checkpoint', cpBox.checked ? '1' : '0'));

  const histKey = () => 'claude:history:' + (state.project?.root || '');
  let history = [];
  function persist() { localStorage.setItem(histKey(), JSON.stringify(history.slice(-120))); }

  const md = (t) => esc(t).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  function add(kind, textContent, { save = true } = {}) {
    const m = el('div', { class: 'msg ' + kind, html: kind === 'assistant' ? md(textContent) : esc(textContent) });
    if (thinking) logEl.insertBefore(m, thinking); else logEl.append(m);
    logEl.scrollTop = logEl.scrollHeight;
    if (save) { history.push({ kind, text: textContent }); persist(); }
    return m;
  }

  function setBusy(v) {
    busy = v;
    sendBtn.disabled = v; stopBtn.classList.toggle('hidden', !v);
    if (v && !thinking) { thinking = el('div', { class: 'thinking' }, 'Claude is working…'); logEl.append(thinking); }
    if (!v && thinking) { thinking.remove(); thinking = null; }
    logEl.scrollTop = logEl.scrollHeight;
  }

  async function checkAuth() {
    statusEl.innerHTML = '<span class="muted">Checking Claude sign-in…</span>';
    auth = await call('claude:status').catch((e) => ({ installed: false, error: e.message }));
    statusEl.innerHTML = '';
    if (!auth.installed) {
      statusEl.append(el('span', { class: 'pill warn' }, 'Claude Code not found'),
        el('button', { class: 'small', onclick: () => call('shell:open', 'https://code.claude.com/docs/en/setup') }, 'Install'));
    } else if (!auth.loggedIn) {
      statusEl.append(el('span', { class: 'pill warn' }, 'Not signed in'),
        el('div', { class: 'row-gap' },
          el('button', { class: 'small primary', onclick: async () => { await call('claude:login'); toast('Finish signing in in the window that opened, then press “Check again”.'); } }, 'Sign in to Claude'),
          el('button', { class: 'small', onclick: checkAuth }, 'Check again')));
    } else {
      const who = auth.email || auth.account?.email || auth.authMethod || 'your account';
      statusEl.append(el('span', { class: 'pill ok' }, `Signed in · ${who}`), el('span', { class: 'muted' }, 'engine tools on'));
    }
    emit('claudeAuth', auth);
    return auth;
  }

  function summarizeTool(name, inp = {}) {
    const short = name.replace('mcp__blackshark-engine__', 'engine.');
    const bits = inp.file_path || inp.path || inp.command || inp.pattern || inp.name || inp.id || inp.type || '';
    return `▸ ${short}${bits ? '  ' + String(bits).replace(state.project?.root || '\u0000', '').slice(0, 120) : ''}`;
  }

  window.blackshark.onClaudeEvent(async (ev) => {
    switch (ev.type) {
      case 'system':
        if (ev.subtype === 'init') {
          const eng = (ev.mcp_servers || []).find((s) => s.name === 'blackshark-engine');
          if (eng && eng.status !== 'connected') add('error', `Engine tools did not connect (${eng.status}). Claude can still edit files.`);
        }
        break;
      case 'assistant':
        for (const c of ev.message?.content || []) {
          if (c.type === 'text' && c.text.trim()) add('assistant', c.text.trim());
          if (c.type === 'tool_use') add('tool', summarizeTool(c.name, c.input));
        }
        break;
      case 'user':
        for (const c of ev.message?.content || []) {
          if (c.type === 'tool_result' && c.is_error) {
            const t = Array.isArray(c.content) ? c.content.map((x) => x.text || '').join(' ') : String(c.content || '');
            add('tool', '  ✕ ' + t.slice(0, 300));
          }
        }
        break;
      case 'result': {
        const secs = ev.duration_ms ? (ev.duration_ms / 1000).toFixed(0) + 's' : '';
        if (ev.is_error) add('error', ev.result || ev.subtype || 'Claude stopped with an error.');
        add('result', ['done', secs, ev.num_turns ? `${ev.num_turns} steps` : ''].filter(Boolean).join(' · '));
        if (ev.is_error && /log ?in|auth|credential|api key/i.test(ev.result || '')) checkAuth();
        break;
      }
      case 'blackshark_error':
        add('error', ev.message);
        if (/log ?in|auth|credential|api key|Invalid API/i.test(ev.message)) checkAuth();
        break;
      case 'blackshark_done':
        await finishTask();
        break;
    }
  });

  async function finishTask() {
    try {
      if (state.dirty) await saveScene();
      if (cpBox.checked && task) {
        const r = await call('git:commitClaude', task).catch((e) => { log('warn', 'git: ' + e.message); return null; });
        if (r?.committed) add('system', 'Claude’s changes are saved as one commit. Undo them any time in Source Control.');
      }
    } finally {
      task = '';
      setBusy(false);
      emit('gitRefresh'); emit('assetsChanged');
    }
  }

  async function send() {
    const text = input.value.trim();
    if (!text || busy) return;
    if (!state.project) return toast('Open a project first', true);
    if (auth && auth.installed && !auth.loggedIn) { toast('Sign in to Claude first', true); return; }
    input.value = '';
    add('user', text);
    task = text;
    setBusy(true);
    try {
      if (state.playing) emit('stopPlay');
      if (state.dirty) await saveScene();
      if (cpBox.checked) await call('git:checkpoint', text).catch((e) => log('warn', 'git checkpoint: ' + e.message));
      await call('claude:send', { text, permissionMode: modeSel.value });
    } catch (e) {
      add('error', e.message);
      task = ''; setBusy(false);
    }
  }

  sendBtn.addEventListener('click', send);
  stopBtn.addEventListener('click', () => call('claude:stop'));
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  document.getElementById('cl-new').addEventListener('click', async () => {
    if (busy) return;
    await call('claude:newChat');
    history = []; persist();
    logEl.innerHTML = '';
    add('system', 'New conversation. Claude still sees your whole project.', { save: false });
  });

  on('sceneOpened', () => {
    if (on._claudeLoadedFor === state.project.root) return;
    on._claudeLoadedFor = state.project.root;
    logEl.innerHTML = '';
    try { history = JSON.parse(localStorage.getItem(histKey()) || '[]'); } catch { history = []; }
    for (const h of history) add(h.kind, h.text, { save: false });
    if (!history.length) add('system', 'Ask Claude to build or change anything in this game. It can see the scene, edit scripts, press Play and read errors.', { save: false });
  });
  on('projectClosed', () => { on._claudeLoadedFor = null; });

  checkAuth();
  return { checkAuth, isBusy: () => busy, send: (t) => { input.value = t; return send(); } };
}
