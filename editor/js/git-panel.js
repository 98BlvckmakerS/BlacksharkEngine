// Source Control panel: changes, diff, commit, history (with one-click undo), branches, GitHub push/pull.
import { state, on, emit, el, call, log, toast, promptText, saveScene, esc } from './state.js';

export function initGit() {
  const root = document.getElementById('tab-git');
  const badge = document.getElementById('git-badge');
  let st = null, history = [], branches = [], diffText = '', diffTitle = '';
  let busy = false;

  async function refresh() {
    if (!state.project) return;
    try {
      st = await call('git:status');
      if (st.repo) { history = await call('git:log'); branches = await call('git:branches'); }
    } catch (e) { log('error', 'git: ' + e.message); }
    badge.textContent = st?.files?.length || '';
    badge.className = 'badge info' + (st?.files?.length ? '' : ' hidden');
    render();
  }

  async function act(label, fn) {
    if (busy) return;
    busy = true;
    try { const r = await fn(); if (label) toast(label); return r; }
    catch (e) { toast(e.message, true); log('error', 'git: ' + e.message); }
    finally { busy = false; await refresh(); emit('gitChanged'); }
  }

  function colorDiff(text) {
    return esc(text).split('\n').map((l) => l.startsWith('+') && !l.startsWith('+++') ? `<span class="add">${l}</span>`
      : l.startsWith('-') && !l.startsWith('---') ? `<span class="del">${l}</span>` : l.startsWith('@@') ? `<span class="hunk">${l}</span>` : l).join('\n');
  }

  async function showDiff(file) {
    diffTitle = file; diffText = await call('git:diff', file).catch((e) => e.message); render();
  }
  async function showCommit(c) {
    diffTitle = `${c.short} ${c.subject}`; diffText = await call('git:show', c.hash).catch((e) => e.message); render();
  }

  function render() {
    root.innerHTML = '';
    if (!st) return;
    if (!st.repo) {
      root.append(el('div', { class: 'pad' }, el('p', {}, 'This project is not in git yet.'),
        el('button', { class: 'primary', onclick: () => act('Git repository created', () => call('git:init')) }, 'Turn on version control')));
      return;
    }
    const msg = el('textarea', { rows: 2, placeholder: 'What did you change? (commit message)' });
    const left = el('div', {},
      el('h4', {}, el('span', {}, `Branch`), el('div', { class: 'row-gap' },
        el('button', { class: 'small', onclick: async () => { const n = await promptText('New branch name', 'try-new-idea'); if (n) act(`On new branch ${n}`, async () => { await saveScene(); return call('git:createBranch', n); }); } }, '+ Branch'))),
      el('div', { class: 'row-gap', style: 'margin-bottom:10px' },
        (() => {
          const s = el('select', { style: 'flex:1' }, branches.map((b) => { const o = el('option', { value: b }, b); if (b === st.branch) o.selected = true; return o; }));
          s.addEventListener('change', () => act(`Switched to ${s.value}`, async () => { await saveScene(); await call('git:switchBranch', s.value); emit('reloadScene'); }));
          return s;
        })()),
      el('h4', {}, el('span', {}, `Changes (${st.files.length})`)),
      ...st.files.map((f) => el('div', { class: 'file', onclick: () => showDiff(f.path) },
        el('span', { class: 'code' }, f.code), el('span', { class: 'path', title: f.path }, f.path),
        el('button', { class: 'x small', title: 'Throw away changes to this file', onclick: (e) => {
          e.stopPropagation();
          if (confirm(`Throw away your changes to ${f.path}?`)) act('Change discarded', async () => { await call('git:discard', f.path); if (f.path === state.scenePath) emit('reloadScene'); });
        } }, '↺'))),
      st.files.length ? '' : el('div', { class: 'muted' }, 'No changes since the last commit.'),
      el('div', { style: 'margin-top:8px' }, msg),
      el('div', { class: 'row-gap', style: 'margin-top:6px' },
        el('button', { class: 'primary', onclick: () => act('Committed', async () => {
          await saveScene();
          const m = msg.value.trim() || 'Update game';
          const r = await call('git:commit', m);
          if (!r.committed) throw new Error('Nothing to commit.');
        }) }, 'Commit all')),
      el('h4', { style: 'margin-top:14px' }, el('span', {}, 'GitHub')),
      st.remote ? el('div', { class: 'muted', style: 'word-break:break-all' }, st.remote) : el('div', { class: 'muted' }, 'No GitHub remote yet.'),
      el('div', { class: 'row-gap', style: 'margin-top:6px;flex-wrap:wrap' },
        el('button', { class: 'small', onclick: async () => { const u = await promptText('GitHub repository URL (https://github.com/you/repo.git)', st.remote || ''); if (u) act('Remote saved', () => call('git:setRemote', u)); } }, st.remote ? 'Change remote' : 'Connect GitHub repo'),
        st.remote ? el('button', { class: 'small', onclick: () => act('Pushed', async () => log('info', await call('git:push'))) }, `Push${st.ahead ? ` (${st.ahead})` : ''}`) : '',
        st.remote ? el('button', { class: 'small', onclick: () => act('Pulled', async () => { log('info', await call('git:pull')); emit('reloadScene'); }) }, `Pull${st.behind ? ` (${st.behind})` : ''}`) : ''));

    const mid = el('div', {}, el('h4', {}, el('span', {}, diffTitle || 'Diff'), ''),
      diffText ? el('pre', { class: 'diff', html: colorDiff(diffText) }) : el('div', { class: 'muted' }, 'Click a changed file or a commit to see what changed.'));

    const right = el('div', {}, el('h4', {}, el('span', {}, 'History'), el('span', { class: 'muted' }, '✦ = Claude')),
      ...history.map((c) => el('div', { class: 'commit' + (c.claude ? ' claude' : '') + (c.checkpoint ? ' checkpoint' : '') },
        el('span', { class: 's', title: c.subject, onclick: () => showCommit(c) }, c.subject.replace(/^\[(claude|checkpoint)\]\s*/, '')),
        el('div', { class: 'acts' },
          el('button', { class: 'small', title: 'Undo just this commit (adds a new commit that reverses it)', onclick: () => {
            if (confirm(`Undo "${c.subject}"?\nThis adds a new commit that reverses it. Nothing is lost.`)) act('Undone', async () => { await saveScene(); await call('git:revert', c.hash); emit('reloadScene'); });
          } }, 'Undo'),
          el('button', { class: 'small', title: 'Put the whole project back to this point (as a new commit)', onclick: () => {
            if (confirm(`Put the whole project back to how it was at "${c.subject}"?\nThis is saved as a new commit, so you can undo it.`)) act('Restored', async () => { await saveScene(); await call('git:restoreTo', c.hash); emit('reloadScene'); });
          } }, '⟲')),
        el('span', { class: 'm' }, `${c.short} · ${c.when} · ${c.author}`))));
    root.append(el('div', { class: 'git' }, left, mid, right));
  }

  on('sceneOpened', refresh);
  on('saved', () => setTimeout(refresh, 100));
  on('gitRefresh', refresh);
  on('tabShown', (t) => { if (t === 'git') refresh(); });
  let t;
  on('filesChanged', () => { clearTimeout(t); t = setTimeout(refresh, 600); });
  return { refresh };
}
