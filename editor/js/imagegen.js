// AI image generation in the editor: the Generate dialog, the API keys dialog, and the shared
// generate → (cut out background) → save → (place as sprite) flow used by the dialog and by Claude's generate_image tool.
import { state, call, emit, el, log, toast, addObject } from './state.js';

const LABELS = {
  style: { comic: 'Comic book', manga: 'Manga (B&W)', 'ink-noir': 'Ink noir', 'pixel-art': 'Pixel art', cartoon: 'Cartoon', painted: 'Painted', 'visual-novel': 'Visual novel', none: 'No style preset' },
  kind: { sprite: 'Character / sprite', portrait: 'Dialogue portrait', background: 'Background', panel: 'Comic panel', item: 'Item / icon', tile: 'Tileable texture', free: 'Anything' },
  aspect: { square: 'Square 1:1', portrait: 'Portrait 3:4', tall: 'Tall 9:16', landscape: 'Landscape 4:3', wide: 'Wide 16:9', banner: 'Banner 21:9' },
};
// Sensible defaults per kind: cut-outs for things placed in a scene, wide images for scenery.
const KIND_DEFAULTS = { sprite: { transparent: true, aspect: 'portrait' }, portrait: { transparent: true, aspect: 'square' }, item: { transparent: true, aspect: 'square' },
  background: { transparent: false, aspect: 'wide' }, panel: { transparent: false, aspect: 'wide' }, tile: { transparent: false, aspect: 'square' }, free: {} };

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'image';

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('The provider returned an image the editor cannot read.')); i.src = src; });
}

// Green-screen removal: pixels near pure green become transparent with a soft edge, and green fringes are removed.
export function chromaKey(data, { tolerance = 0.32, softness = 0.12 } = {}) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const green = g - Math.max(r, b); // how much greener than the other channels
    const keyness = green - (1 - tolerance) * 0.55;
    if (keyness > softness) data[i + 3] = 0;
    else if (keyness > 0) data[i + 3] = Math.round(data[i + 3] * (1 - keyness / softness));
    // despill: pull the green halo off edge pixels near the key colour
    if (keyness > -0.15 && green > 0.05 && data[i + 3] > 0) data[i + 1] = Math.round(Math.max(r, b) * 255 + (data[i + 1] - Math.max(r, b) * 255) * 0.25);
  }
  return data;
}

// Crop away fully transparent borders so sprites sit on their real bounds.
function trim(canvas) {
  const g = canvas.getContext('2d'), { width: w, height: h } = canvas;
  const d = g.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return canvas;
  const pad = 4; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas'); out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

// opts: { prompt, name, kind, style, aspect, transparent, references, folder, place, provider }
export async function generateImage(opts = {}) {
  if (!state.project) throw new Error('Open a project first.');
  const kind = opts.kind || 'free';
  const transparent = opts.transparent ?? KIND_DEFAULTS[kind]?.transparent ?? false;
  const aspect = opts.aspect || KIND_DEFAULTS[kind]?.aspect || 'square';
  const res = await call('imagegen:generate', { prompt: opts.prompt, kind, style: opts.style || 'comic', aspect, transparent, references: opts.references || [], provider: opts.provider });
  const img = await loadImage(`data:${res.mime};base64,${res.data}`);
  let canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const g = canvas.getContext('2d');
  g.drawImage(img, 0, 0);
  if (transparent) {
    const id = g.getImageData(0, 0, canvas.width, canvas.height);
    chromaKey(id.data);
    g.putImageData(id, 0, 0);
    canvas = trim(canvas);
  }
  const base64 = canvas.toDataURL('image/png').split(',')[1];
  const folder = String(opts.folder || 'assets/textures/generated').replace(/^\/+|\/+$/g, '');
  const name = slug(opts.name || opts.prompt);
  let path = `${folder}/${name}.png`;
  for (let i = 2; await call('project:exists', path); i++) path = `${folder}/${name}-${i}.png`;
  await call('project:writeBinary', path, base64);
  // keep the prompt next to the image, so it can be remade or varied later
  await call('project:writeText', path.replace(/\.png$/, '.prompt.json'), JSON.stringify({ prompt: opts.prompt, kind, style: opts.style || 'comic', aspect, transparent, provider: res.provider, model: res.model, references: opts.references || [], fullPrompt: res.prompt, created: new Date().toISOString() }, null, 2) + '\n');
  emit('assetsChanged');
  log('info', `Generated ${path} (${canvas.width}×${canvas.height}, ${res.provider}${res.model ? ' ' + res.model : ''})`);
  const out = { path, width: canvas.width, height: canvas.height, provider: res.provider, model: res.model };
  if (opts.place && state.scene) {
    // fit about 2 units tall for characters/items, the camera view for backgrounds
    const big = kind === 'background' || kind === 'panel';
    const ppu = Math.max(1, Math.round(canvas.height / (big ? 12 : 2)));
    const def = addObject('sprite', { name: opts.name || name, props: { image: path, color: '#ffffff', pixelsPerUnit: ppu, pixelArt: opts.style === 'pixel-art', layer: big ? -10 : 1 }, transform: { position: [0, big ? 0 : 1, big ? -1 : 0] } });
    out.sprite = { id: def.id, name: def.name };
  }
  return out;
}

// ---------- dialogs ----------
function modal(title, body, { width = 560 } = {}) {
  const close = () => wrap.remove();
  const wrap = el('div', { class: 'modal' },
    el('div', { class: 'modal-card small-card', style: `width:min(${width}px,94vw)` },
      el('div', { class: 'modal-head' }, el('span', {}, title), el('button', { class: 'small', onclick: () => close() }, 'Close')),
      el('div', { class: 'imagegen-body' }, body)));
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); e.stopPropagation(); });
  document.body.append(wrap);
  return { wrap, close };
}

const opt = (group, value, cur) => { const o = el('option', { value }, LABELS[group]?.[value] || value); if (value === cur) o.selected = true; return o; };

export async function openKeysDialog(onSaved) {
  const st = await call('imagegen:status');
  const gem = el('input', { type: 'password', placeholder: st.gemini ? '•••••• saved (type to replace)' : 'Paste a Gemini API key', autocomplete: 'off' });
  const fal = el('input', { type: 'password', placeholder: st.fal ? '•••••• saved (type to replace)' : 'Paste a fal API key', autocomplete: 'off' });
  const gm = el('input', { type: 'text', value: st.geminiModel });
  const fm = el('input', { type: 'text', value: st.falModel });
  const fe = el('input', { type: 'text', value: st.falEditModel });
  const prov = el('select', {}, el('option', { value: 'gemini' }, 'Google Gemini (Nano Banana)'), el('option', { value: 'fal' }, 'fal.ai'));
  prov.value = st.provider;
  const link = (url, label) => el('a', { href: '#', onclick: (e) => { e.preventDefault(); call('shell:open', url); } }, label);
  const { close } = modal('AI image keys', [
    el('p', { class: 'muted' }, 'Keys are saved only on this PC, in the engine settings, never in your project or git. Each image is billed to your own account.'),
    el('div', { class: 'field' }, el('span', {}, 'Default provider'), prov),
    el('h4', {}, 'Google Gemini ', link('https://aistudio.google.com/apikey', '(get a key)')),
    el('div', { class: 'field' }, el('span', {}, 'API key'), gem),
    el('div', { class: 'field' }, el('span', {}, 'Model'), gm),
    el('h4', {}, 'fal ', link('https://fal.ai/dashboard/keys', '(get a key)')),
    el('div', { class: 'field' }, el('span', {}, 'API key'), fal),
    el('div', { class: 'field' }, el('span', {}, 'Model'), fm),
    el('div', { class: 'field' }, el('span', {}, 'Edit model'), fe),
    el('p', { class: 'muted' }, 'Model ids change as providers release new models. The edit model is used when you give reference images.'),
    el('div', { class: 'row-gap', style: 'justify-content:flex-end' },
      st.gemini ? el('button', { class: 'small danger', onclick: async () => { await call('imagegen:save', { geminiKey: '' }); toast('Gemini key removed'); close(); onSaved?.(); } }, 'Remove Gemini key') : '',
      st.fal ? el('button', { class: 'small danger', onclick: async () => { await call('imagegen:save', { falKey: '' }); toast('fal key removed'); close(); onSaved?.(); } }, 'Remove fal key') : '',
      el('button', { class: 'primary', onclick: async () => {
        const patch = { provider: prov.value, geminiModel: gm.value, falModel: fm.value, falEditModel: fe.value };
        if (gem.value.trim()) patch.geminiKey = gem.value;
        if (fal.value.trim()) patch.falKey = fal.value;
        await call('imagegen:save', patch);
        toast('Saved'); close(); onSaved?.();
      } }, 'Save')),
  ]);
}

export async function openGenerateDialog(preset = {}) {
  if (!state.project) return toast('Open a project first.', true);
  let st = await call('imagegen:status');
  const files = await call('project:list', '.').catch(() => []);
  const images = files.map((f) => f.path).filter((p) => /\.(png|jpe?g|webp)$/i.test(p));

  const prompt = el('textarea', { rows: 4, placeholder: 'e.g. Kuti, a hooded stick fighter with glowing orange eyes, swinging a giant sledgehammer' }, preset.prompt || '');
  const name = el('input', { type: 'text', placeholder: 'file name (optional)', value: preset.name || '' });
  const kind = el('select', {}, Object.keys(LABELS.kind).map((k) => opt('kind', k, preset.kind || 'sprite')));
  const style = el('select', {}, Object.keys(LABELS.style).map((k) => opt('style', k, preset.style || 'comic')));
  const aspect = el('select', {}, Object.keys(LABELS.aspect).map((k) => opt('aspect', k, preset.aspect || KIND_DEFAULTS[preset.kind || 'sprite'].aspect)));
  const transparent = el('input', { type: 'checkbox' });
  transparent.checked = preset.transparent ?? KIND_DEFAULTS[preset.kind || 'sprite'].transparent;
  kind.addEventListener('change', () => { const d = KIND_DEFAULTS[kind.value] || {}; if (d.aspect) aspect.value = d.aspect; if (d.transparent != null) transparent.checked = d.transparent; });
  const place = el('input', { type: 'checkbox' });
  place.checked = state.project.meta.mode === '2d';
  const provider = el('select', {});
  const refs = el('select', { multiple: true, size: Math.min(5, Math.max(2, images.length)), title: 'Ctrl+click to pick up to 4' }, images.map((p) => el('option', { value: p }, p.replace('assets/textures/', ''))));
  for (const r of preset.references || []) [...refs.options].forEach((o) => { if (o.value === r) o.selected = true; });
  const preview = el('div', { class: 'imagegen-preview muted' }, 'Your image appears here.');
  const status = el('div', { class: 'muted' });
  const go = el('button', { class: 'primary' }, '✨ Generate');

  const fillProviders = () => {
    provider.innerHTML = '';
    provider.append(el('option', { value: 'gemini' }, 'Gemini' + (st.gemini ? '' : ' (no key)')), el('option', { value: 'fal' }, 'fal' + (st.fal ? '' : ' (no key)')));
    provider.value = st.provider;
    status.textContent = st.mock ? 'Test mode: images are placeholders.' : (!st.gemini && !st.fal ? 'Add an API key first (Keys…).' : '');
  };
  fillProviders();

  go.addEventListener('click', async () => {
    if (!prompt.value.trim()) return toast('Describe the image first.', true);
    const chosen = [...refs.selectedOptions].map((o) => o.value).slice(0, 4);
    go.disabled = true; go.textContent = 'Generating…'; status.textContent = 'This usually takes 5–30 seconds.';
    try {
      const r = await generateImage({ prompt: prompt.value, name: name.value, kind: kind.value, style: style.value, aspect: aspect.value, transparent: transparent.checked, references: chosen, provider: provider.value, place: place.checked });
      preview.innerHTML = '';
      preview.classList.remove('muted');
      preview.append(el('img', { src: `blackshark://project/${r.path}?t=${Date.now()}` }), el('div', { class: 'muted' }, `${r.path} · ${r.width}×${r.height}${r.sprite ? ' · added to the scene' : ''}`));
      status.textContent = 'Saved. Generate again for another take, or close.';
    } catch (e) { status.textContent = ''; toast(e.message, true); log('error', e.message); }
    finally { go.disabled = false; go.textContent = '✨ Generate'; }
  });

  modal('Generate image', [
    el('div', { class: 'imagegen-grid' },
      el('div', {},
        el('div', { class: 'field' }, el('span', {}, 'Describe it'), prompt),
        el('div', { class: 'field' }, el('span', {}, 'For'), kind),
        el('div', { class: 'field' }, el('span', {}, 'Style'), style),
        el('div', { class: 'field' }, el('span', {}, 'Shape'), aspect),
        el('div', { class: 'field' }, el('span', {}, 'Cut out background'), transparent),
        el('div', { class: 'field' }, el('span', {}, 'Keep consistent with'), images.length ? refs : el('span', { class: 'muted' }, 'no images yet')),
        el('div', { class: 'field' }, el('span', {}, 'Name'), name),
        el('div', { class: 'field' }, el('span', {}, 'Add to scene'), place),
        el('div', { class: 'field' }, el('span', {}, 'Provider'), el('div', { class: 'row-gap' }, provider, el('button', { class: 'small', onclick: () => openKeysDialog(async () => { st = await call('imagegen:status'); fillProviders(); }) }, 'Keys…'))),
        el('div', { class: 'row-gap', style: 'justify-content:flex-end;margin-top:8px' }, status, go)),
      preview),
  ], { width: 940 });
  prompt.focus();
}
