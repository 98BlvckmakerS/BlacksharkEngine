// AI image generation for game art: fal (fal.ai) and Google Gemini ("Nano Banana") image models.
// API keys live only on this PC (in the engine's settings folder), never in projects or git,
// and never go to the editor window: it only learns whether a key is set.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');

// Model ids change often, so they are settings. These were current in December 2026.
const DEFAULTS = {
  provider: 'gemini',
  geminiModel: 'gemini-nano-banana-2.1',
  falModel: 'google/nano-banana-2.1',
  falEditModel: 'google/nano-banana-2.1/edit',
};

// Style presets: appended to the prompt. "transparent" art asks for a flat key colour that the editor removes.
const STYLES = {
  none: '',
  comic: 'Comic book art: bold black ink outlines, flat cel shading, halftone dot texture, dramatic lighting, vivid saturated colours.',
  manga: 'Black and white manga style: clean ink lines, screentone shading, expressive faces, speed lines.',
  'ink-noir': 'Graphic novel noir: heavy black ink, high contrast, limited palette with one accent colour, gritty texture.',
  'pixel-art': 'Pixel art for a 2D game: crisp pixels, limited palette, no anti-aliasing, no blur, clean readable silhouette.',
  cartoon: 'Clean 2D cartoon game art: smooth vector shapes, thick outlines, bright flat colours, soft shadows.',
  painted: 'Hand-painted 2D game art: painterly brush strokes, rich colour, soft lighting.',
  'visual-novel': 'Anime visual novel character art: clean lineart, soft cel shading, expressive eyes, upper body.',
};

const ASPECTS = { square: '1:1', portrait: '3:4', tall: '9:16', landscape: '4:3', wide: '16:9', banner: '21:9' };

// What the art is for: adds composition hints that suit game use.
const KINDS = {
  sprite: 'A single game sprite, full body, centred, whole figure in frame with margin, side view, no text, no border, no ground shadow.',
  portrait: 'A character portrait for dialogue: head and shoulders, facing slightly to the side, expressive, centred, no text, no border.',
  background: 'A 2D game background, wide establishing shot, no characters in front, no text, no UI.',
  panel: 'A single comic panel illustration, cinematic framing, no speech bubbles, no text, no lettering.',
  item: 'A single game item icon, centred, whole object in frame, no text, no border.',
  tile: 'A seamless tileable texture for a 2D game, top-down/flat, no border, edges match.',
  free: '',
};

const KEY_COLOR = '#00ff00';

class ImageGen {
  constructor(userDataDir) {
    this.file = path.join(userDataDir, 'imagegen.json');
    this.settings = { ...DEFAULTS };
    try { Object.assign(this.settings, JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch { /* first run */ }
    this.mock = process.env.BLACKSHARK_IMAGEGEN_MOCK === '1';
  }

  // Safe for the editor window: no key values.
  status() {
    const s = this.settings;
    return {
      provider: s.provider, geminiModel: s.geminiModel, falModel: s.falModel, falEditModel: s.falEditModel,
      gemini: !!s.geminiKey || !!process.env.GEMINI_API_KEY || !!process.env.GOOGLE_API_KEY,
      fal: !!s.falKey || !!process.env.FAL_KEY,
      mock: this.mock, styles: Object.keys(STYLES), aspects: Object.keys(ASPECTS), kinds: Object.keys(KINDS),
    };
  }

  // patch: { provider, geminiModel, falModel, falEditModel, geminiKey, falKey } ("" clears a key)
  async save(patch = {}) {
    for (const k of ['provider', 'geminiModel', 'falModel', 'falEditModel']) if (typeof patch[k] === 'string' && patch[k].trim()) this.settings[k] = patch[k].trim();
    for (const k of ['geminiKey', 'falKey']) if (typeof patch[k] === 'string') { if (patch[k].trim()) this.settings[k] = patch[k].trim(); else delete this.settings[k]; }
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    await fsp.writeFile(this.file, JSON.stringify(this.settings, null, 2), { mode: 0o600 });
    return this.status();
  }

  key(provider) {
    if (provider === 'fal') return this.settings.falKey || process.env.FAL_KEY;
    return this.settings.geminiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  }

  buildPrompt({ prompt, style = 'comic', kind = 'free', transparent = false }) {
    const parts = [String(prompt || '').trim()];
    if (KINDS[kind]) parts.push(KINDS[kind]);
    if (STYLES[style]) parts.push(STYLES[style]);
    if (transparent) parts.push(`Isolated on a perfectly flat, solid pure green (${KEY_COLOR}) background filling the whole image, no gradient, no shadow on the background, and no green anywhere on the subject.`);
    return parts.filter(Boolean).join('\n\n');
  }

  // opts: { prompt, style, kind, aspect, transparent, provider, references: [{ mime, data(base64) }] }
  // Returns { mime, data (base64), provider, model, prompt }.
  async generate(opts = {}) {
    if (!String(opts.prompt || '').trim()) throw new Error('Describe the image you want.');
    const provider = opts.provider || this.settings.provider;
    const prompt = this.buildPrompt(opts);
    const aspect = ASPECTS[opts.aspect] || opts.aspect || '1:1';
    if (this.mock) return { ...mockImage(aspect, !!opts.transparent), provider: 'mock', model: 'mock', prompt };
    const key = this.key(provider);
    if (!key) throw new Error(`No ${provider === 'fal' ? 'fal' : 'Gemini'} API key yet. Add one in Generate image → Keys.`);
    const refs = (opts.references || []).filter((r) => r && r.data);
    const out = provider === 'fal' ? await this._fal(key, prompt, aspect, refs) : await this._gemini(key, prompt, aspect, refs);
    return { ...out, provider, prompt };
  }

  async _gemini(key, prompt, aspectRatio, refs) {
    const model = this.settings.geminiModel;
    const parts = [{ text: prompt }, ...refs.map((r) => ({ inline_data: { mime_type: r.mime || 'image/png', data: r.data } }))];
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio } } }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Gemini (${model}): ${json.error?.message || res.status + ' ' + res.statusText}`);
    const cand = json.candidates?.[0];
    const img = cand?.content?.parts?.find((p) => p.inlineData || p.inline_data);
    const d = img?.inlineData || img?.inline_data;
    if (!d?.data) {
      const why = cand?.finishReason || json.promptFeedback?.blockReason || 'no image returned';
      const text = cand?.content?.parts?.find((p) => p.text)?.text;
      throw new Error(`Gemini (${model}) returned no image (${why})${text ? ': ' + text.slice(0, 200) : ''}`);
    }
    return { mime: d.mimeType || d.mime_type || 'image/png', data: d.data, model };
  }

  async _fal(key, prompt, aspect, refs) {
    const model = refs.length ? this.settings.falEditModel : this.settings.falModel;
    const body = { prompt, num_images: 1, aspect_ratio: aspect, output_format: 'png' };
    if (refs.length) body.image_urls = refs.map((r) => `data:${r.mime || 'image/png'};base64,${r.data}`);
    const res = await fetch(`https://fal.run/${model}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Key ${key}` },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`fal (${model}): ${json.detail ? (typeof json.detail === 'string' ? json.detail : JSON.stringify(json.detail).slice(0, 300)) : res.status + ' ' + res.statusText}`);
    const url = json.images?.[0]?.url || json.image?.url;
    if (!url) throw new Error(`fal (${model}) returned no image.`);
    if (url.startsWith('data:')) { const m = url.match(/^data:([^;]+);base64,(.*)$/); return { mime: m[1], data: m[2], model }; }
    const img = await fetch(url);
    if (!img.ok) throw new Error(`fal: could not download the image (${img.status}).`);
    return { mime: img.headers.get('content-type') || 'image/png', data: Buffer.from(await img.arrayBuffer()).toString('base64'), model };
  }
}

// ---------- offline mock (tests: BLACKSHARK_IMAGEGEN_MOCK=1) ----------
// A small PNG: a red circle with a dark outline on green (or white) so transparency removal can be tested.
function mockImage(aspect, transparent) {
  const [aw, ah] = String(aspect).split(':').map(Number);
  const w = 128, h = Math.max(32, Math.round(128 * (ah || 1) / (aw || 1)));
  const px = Buffer.alloc(w * h * 4);
  const r = Math.min(w, h) * 0.38;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot(x - w / 2, y - h / 2), i = (y * w + x) * 4;
    const c = d < r - 4 ? [220, 40, 40] : d < r ? [20, 20, 20] : transparent ? [0, 255, 0] : [250, 250, 245];
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  }
  return { mime: 'image/png', data: encodePng(w, h, px).toString('base64') };
}

function encodePng(w, h, rgba) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = { ImageGen, STYLES, ASPECTS, KINDS, KEY_COLOR, encodePng };
