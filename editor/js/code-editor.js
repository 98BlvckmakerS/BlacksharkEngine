// Simple code editor for scripts (Claude can also edit them; open files reload if changed on disk).
import { call, log, toast, on } from './state.js';

const modal = document.getElementById('code-modal');
const ta = document.getElementById('code-text');
const lines = document.getElementById('code-lines');
const stateEl = document.getElementById('code-state');
let current = null, saved = '';

function updateLines() {
  const n = ta.value.split('\n').length;
  lines.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
  lines.scrollTop = ta.scrollTop;
  stateEl.textContent = ta.value !== saved ? 'unsaved' : 'saved';
}

export async function openCode(path) {
  try {
    const text = await call('project:readText', path);
    current = path; saved = text; ta.value = text;
    document.getElementById('code-title').textContent = path;
    modal.classList.remove('hidden');
    updateLines();
    ta.focus();
  } catch (e) { toast(e.message, true); }
}

async function save() {
  if (!current) return;
  await call('project:writeText', current, ta.value);
  saved = ta.value;
  updateLines();
  log('info', `Saved ${current}`);
}

function close() {
  if (ta.value !== saved && !confirm('Close without saving?')) return;
  modal.classList.add('hidden');
  current = null;
}

ta.addEventListener('input', updateLines);
ta.addEventListener('scroll', () => { lines.scrollTop = ta.scrollTop; });
ta.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
  if (e.key === 'Escape') close();
  if (e.key === 'Tab') {
    e.preventDefault();
    const s = ta.selectionStart, en = ta.selectionEnd;
    ta.setRangeText('  ', s, en, 'end');
    updateLines();
  }
});
document.getElementById('code-save').addEventListener('click', save);
document.getElementById('code-close').addEventListener('click', close);

// If Claude (or anything else) changes the open file and there are no local edits, reload it.
on('filesChanged', async (files) => {
  if (!current || !files.includes(current)) return;
  const text = await call('project:readText', current).catch(() => null);
  if (text == null || text === saved) return;
  if (ta.value === saved) { saved = text; ta.value = text; updateLines(); toast(`${current} changed on disk; reloaded`); }
  else stateEl.textContent = 'changed on disk!';
});
