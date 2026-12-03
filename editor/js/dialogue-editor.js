// Node-based dialogue editor (*.dialogue.json): each card is one step of the conversation with its lines;
// wire a card's output (or each choice's output) into the next card. Saves the same file format the runtime plays.
import { state, el, toast } from './state.js';
import { popupMenu } from './graph-canvas.js';
import { GraphEditor, input, selectBox, row, assetPicker, getViewport } from './graph-editors.js';
import { normalizeLine, DIALOGUE_TYPES, emptyDialogue } from '/runtime/dialogue.js';

const TYPE_LABEL = { say: 'Say', shout: 'Shout', whisper: 'Whisper', thought: 'Thought', caption: 'Caption box', narrate: 'Narrator' };
const TYPE_ICON = { say: '💬', shout: '❗', whisper: '🤫', thought: '💭', caption: '🟨', narrate: '📖' };
const TEMPLATES = {
  talk: { label: 'Talk', hint: 'Lines, then on to the next card', make: () => ({ lines: [{ who: '', type: 'say', text: 'Hello!' }], next: null }) },
  choice: { label: 'Choice', hint: 'Lines, then the player picks an answer', make: () => ({ lines: [{ who: '', type: 'say', text: 'What will you do?' }], choices: [{ text: 'Yes', goto: null }, { text: 'No', goto: null }] }) },
  branch: { label: 'Branch (if / else)', hint: 'Plays only when a condition is true, otherwise goes to "else"', make: () => ({ if: 'coins >= 3', lines: [{ type: 'narrate', text: 'You have enough coins.' }], next: null, else: null }) },
  caption: { label: 'Comic panel', hint: 'A full-screen picture with a caption box', make: () => ({ background: '', lines: [{ type: 'caption', text: 'MEANWHILE…' }], next: null }) },
};
const START = '__start', END = '__end';
const RESERVED = new Set([START, END, 'end']);

// "coins=-3, brave=true" <-> { coins: "-3", brave: true }
function setToText(set) { return set ? Object.entries(set).map(([k, v]) => `${k}=${v}`).join(', ') : ''; }
function textToSet(t) {
  const out = {};
  for (const part of String(t || '').split(',')) {
    const m = part.match(/^\s*([\w.]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const v = m[2];
    out[m[1]] = /^[+-]\d/.test(v) ? v : v === 'true' ? true : v === 'false' ? false : v !== '' && !isNaN(+v) ? +v : v.replace(/^["']|["']$/g, '');
  }
  return Object.keys(out).length ? out : undefined;
}

export class DialogueEditor extends GraphEditor {
  empty() { return emptyDialogue(); }
  normalize() {
    const d = this.data;
    d.format ||= 'blackshark-dialogue'; d.version ||= 1;
    d.characters ||= {}; d.nodes ||= {};
    d.layout ||= {};
    if (!d.start || !d.nodes[d.start]) d.start = Object.keys(d.nodes)[0] || null;
    this.autoLayout();
  }
  node(id) { return this.data.nodes[id]; }
  pos(id) { return this.data.layout[id] || { x: 0, y: 0 }; }

  // place cards that have no position yet: columns by distance from the start
  autoLayout() {
    const d = this.data, L = d.layout;
    const ids = Object.keys(d.nodes);
    if (ids.every((id) => L[id]) && L[START] && L[END]) return;
    const depth = new Map(), queue = d.start ? [[d.start, 1]] : [];
    while (queue.length) {
      const [id, k] = queue.shift();
      if (!d.nodes[id] || depth.has(id)) continue;
      depth.set(id, k);
      for (const t of this.targets(id)) if (t.to && t.to !== 'end') queue.push([t.to, k + 1]);
    }
    let maxDepth = 1;
    for (const id of ids) { if (!depth.has(id)) depth.set(id, 1); maxDepth = Math.max(maxDepth, depth.get(id)); }
    const rows = {};
    for (const id of ids) {
      const k = depth.get(id); rows[k] = (rows[k] || 0) + 1;
      if (!L[id]) L[id] = { x: 40 + k * 340, y: 40 + (rows[k] - 1) * 250 };
    }
    L[START] ||= { x: 40, y: 60 };
    L[END] ||= { x: 40 + (maxDepth + 1) * 340, y: 60 };
  }

  // every outgoing connection of a card: { pin, to }
  targets(id) {
    const n = this.node(id); if (!n) return [];
    const out = [];
    if (n.choices?.length) n.choices.forEach((c, i) => out.push({ pin: 'c' + i, to: c.goto ?? c.next ?? null }));
    else out.push({ pin: 'next', to: n.next ?? null });
    if (n.if != null) out.push({ pin: 'else', to: n.else ?? null });
    return out;
  }
  setTarget(id, pin, to) {
    const n = this.node(id); if (!n) return;
    if (pin === 'next') n.next = to;
    else if (pin === 'else') n.else = to;
    else if (pin.startsWith('c')) { const c = n.choices[+pin.slice(1)]; if (c) { c.goto = to; delete c.next; } }
  }

  viewNodes() {
    return [
      { id: START, ...this.pos(START) },
      ...Object.keys(this.data.nodes).map((id) => ({ id, ...this.pos(id) })),
      { id: END, ...this.pos(END) },
    ];
  }
  viewLinks() {
    const links = [];
    if (this.data.start) links.push({ from: [START, 'start'], to: [this.data.start, 'in'], src: { start: true } });
    for (const id of Object.keys(this.data.nodes)) {
      for (const t of this.targets(id)) {
        if (t.to == null) continue;
        const to = t.to === 'end' ? END : t.to;
        if (to !== END && !this.node(to)) continue;
        links.push({ from: [id, t.pin], to: [to, 'in'], src: { id, pin: t.pin } });
      }
    }
    this._links = links;
    return links;
  }

  async mount(body) {
    await super.mount(body);
    this.hint.textContent = 'Right-click: add a card · drag from a ● output onto a card to connect · drop a wire on empty space to add the next card · Del: delete · Ctrl+D: duplicate · F: frame';
    const extra = document.getElementById('ge-extra');
    extra.innerHTML = '';
    extra.append(el('button', { class: 'small', title: 'Play this conversation in the game view', onclick: () => this.test() }, '▶ Test'));
  }

  canvasOptions() {
    return {
      mode: 'flow', dropOnNode: true,
      renderNode: (n, root) => this.renderNode(n, root),
      linkColor: (l) => l.from[1] === 'else' ? '#e5534b' : l.from[1].startsWith('c') ? '#f2c14e' : '#ffffff',
      onSelect: () => this.drawRight(),
      onMoved: (ids) => { for (const id of ids) { const v = this.canvas.nodes.find((x) => x.id === id); if (v) this.data.layout[id] = { x: v.x, y: v.y }; } this.changed(false); },
      onConnect: (a, b) => this.connect(a, b),
      onDelete: (ids, li) => this.remove(ids, li),
      onDuplicate: (ids) => this.duplicate(ids),
      onBackgroundMenu: (ev, pos, from) => this.addMenu(ev, pos, from),
      onNodeMenu: (ev, id) => (id === START || id === END) ? null : popupMenu(ev, [
        { label: 'Start the conversation here', act: 'start' }, { label: '▶ Test from here', act: 'test' },
        { label: 'Duplicate', act: 'dup' }, { label: 'Delete', act: 'del' }], { search: false, onPick: (it) => {
        if (it.act === 'start') { this.checkpoint(); this.data.start = id; this.changed(); }
        else if (it.act === 'test') this.test(id);
        else if (it.act === 'dup') this.duplicate([id]); else this.remove([id], -1);
      } }),
    };
  }

  renderNode(n, root) {
    const port = (dir, pin, color = '#fff') => el('span', { class: 'gn-port pt-exec', 'data-port': `${dir}:${pin}`, style: `--pc:${color}` });
    if (n.id === START || n.id === END) {
      root.classList.add('gn-dlg-term');
      root.style.setProperty('--cat', n.id === START ? '#2f855a' : '#4a5568');
      root.append(el('div', { class: 'gn-head' }, n.id === START ? '▶ Start' : '■ End'),
        el('div', { class: 'gn-body' }, el('div', { class: 'gn-col' }, n.id === END ? el('div', { class: 'gn-pin' }, port('in', 'in'), el('span', { class: 'gn-label' }, 'conversation ends')) : ''),
          el('div', { class: 'gn-col out' }, n.id === START ? el('div', { class: 'gn-pin out' }, el('span', { class: 'gn-label' }, 'first card'), port('out', 'start')) : '')));
      return;
    }
    const d = this.node(n.id);
    root.classList.add('gn-dlg');
    const color = d.if != null ? '#c05621' : d.choices?.length ? '#b7791f' : d.background ? '#6b46c1' : '#2b6cb0';
    root.style.setProperty('--cat', color);
    const badges = [this.data.start === n.id ? el('span', { class: 'gn-badge' }, 'START') : '', d.if != null ? el('span', { class: 'gn-badge if' }, 'if ' + d.if) : '', d.event ? el('span', { class: 'gn-badge ev' }, '⚡' + d.event) : ''];
    root.append(el('div', { class: 'gn-head gn-dlg-head' }, port('in', 'in'), el('span', {}, n.id), ...badges));
    const lines = el('div', { class: 'dlg-lines' });
    const ls = d.lines || [];
    ls.slice(0, 5).forEach((raw) => {
      const l = normalizeLine(raw), ch = l.who ? this.data.characters[l.who] : null;
      lines.append(el('div', { class: 'dlg-line t-' + l.type },
        el('span', { class: 'dlg-who', style: `color:${ch?.color || '#9aa'}` }, l.type === 'caption' ? '🟨' : l.type === 'narrate' ? '📖' : (ch?.name || l.who || '?')),
        el('span', { class: 'dlg-text' }, (TYPE_ICON[l.type] && l.type !== 'say' && l.type !== 'caption' && l.type !== 'narrate' ? TYPE_ICON[l.type] + ' ' : '') + (l.text || ''))));
    });
    if (ls.length > 5) lines.append(el('div', { class: 'muted' }, `+ ${ls.length - 5} more lines`));
    if (!ls.length) lines.append(el('div', { class: 'muted' }, '(no lines)'));
    if (d.background) lines.prepend(el('div', { class: 'muted' }, '🖼 ' + d.background.split('/').pop()));
    root.append(lines);
    const outs = el('div', { class: 'dlg-outs' });
    if (d.choices?.length) d.choices.forEach((c, i) => outs.append(el('div', { class: 'gn-pin out dlg-choice' },
      el('span', { class: 'gn-label' }, `${i + 1}. ${c.text || '…'}`, c.if ? el('span', { class: 'muted' }, `  if ${c.if}`) : ''), port('out', 'c' + i, '#f2c14e'))));
    else outs.append(el('div', { class: 'gn-pin out' }, el('span', { class: 'gn-label' }, 'then'), port('out', 'next')));
    if (d.if != null) outs.append(el('div', { class: 'gn-pin out' }, el('span', { class: 'gn-label', style: 'color:#ff9b94' }, 'else (condition false)'), port('out', 'else', '#e5534b')));
    root.append(outs);
  }

  addMenu(ev, pos, from) {
    const items = Object.entries(TEMPLATES).map(([k, t]) => ({ label: t.label, hint: t.hint, k, group: 'New card' }));
    if (from) items.push({ label: 'End the conversation', k: 'end', group: 'Connect to' });
    popupMenu(ev, items, { title: from ? 'Add the next card' : 'Add a card', onPick: (it) => {
      if (it.k === 'end') { this.connect(from, { node: END, port: 'in:in' }); return; }
      const id = this.addNode(it.k, pos.x - 20, pos.y - 30);
      if (from && id) this.connect(from, { node: id, port: 'in:in' });
    } });
  }

  newId(base = 'card') {
    base = String(base).trim().replace(/[^\w-]+/g, '_') || 'card';
    let id = base, i = 2;
    while (this.data.nodes[id] || RESERVED.has(id)) id = `${base}_${i++}`;
    return id;
  }
  addNode(kind, x, y) {
    const t = TEMPLATES[kind] || TEMPLATES.talk;
    this.checkpoint();
    const id = this.newId(kind === 'choice' ? 'choice' : kind === 'branch' ? 'branch' : kind === 'caption' ? 'panel' : 'talk');
    const n = t.make();
    const who = Object.keys(this.data.characters)[0];
    for (const l of n.lines) if (l.type === 'say' && !l.who) l.who = who || '';
    this.data.nodes[id] = n;
    this.data.layout[id] = { x: Math.round(x), y: Math.round(y) };
    if (!this.data.start) this.data.start = id;
    this.changed();
    this.canvas.select([id]);
    return id;
  }

  connect(a, b) {
    if (a.port.startsWith('in')) [a, b] = [b, a]; // dragged from an input backwards
    if (!a.port.startsWith('out') || !b.port.startsWith('in')) return;
    if (b.port === 'in') b = { ...b, port: 'in:in' };
    const pin = a.port.slice(4), to = b.node === END ? 'end' : b.node;
    if (!pin || b.node === START || a.node === END) return;
    this.checkpoint();
    if (a.node === START) { if (to !== 'end') this.data.start = to; }
    else this.setTarget(a.node, pin, to);
    this.changed();
  }

  remove(ids, li) {
    if (li >= 0 && !ids.length) {
      const l = this._links?.[li]; if (!l) return;
      this.checkpoint();
      if (l.src.start) this.data.start = null; else this.setTarget(l.src.id, l.src.pin, null);
      this.canvas.selLink = -1; this.changed(); return;
    }
    ids = ids.filter((id) => this.node(id));
    if (!ids.length) return;
    this.checkpoint();
    for (const id of ids) { delete this.data.nodes[id]; delete this.data.layout[id]; }
    for (const id of Object.keys(this.data.nodes)) for (const t of this.targets(id)) if (ids.includes(t.to)) this.setTarget(id, t.pin, null);
    if (ids.includes(this.data.start)) this.data.start = Object.keys(this.data.nodes)[0] || null;
    this.canvas.sel.clear();
    this.changed();
  }
  duplicate(ids) {
    ids = ids.filter((id) => this.node(id));
    if (!ids.length) return;
    this.checkpoint();
    const made = [];
    for (const id of ids) {
      const nid = this.newId(id);
      this.data.nodes[nid] = JSON.parse(JSON.stringify(this.node(id)));
      const p = this.pos(id); this.data.layout[nid] = { x: p.x + 40, y: p.y + 40 };
      made.push(nid);
    }
    this.changed(); this.canvas.select(made);
  }
  rename(oldId, raw) {
    const id = String(raw).trim().replace(/[^\w-]+/g, '_');
    if (!id || id === oldId) return;
    if (this.data.nodes[id] || RESERVED.has(id)) return toast(`There is already a card called "${id}"`, true);
    this.checkpoint();
    const nodes = {};
    for (const [k, v] of Object.entries(this.data.nodes)) nodes[k === oldId ? id : k] = v; // keep order
    this.data.nodes = nodes;
    this.data.layout[id] = this.data.layout[oldId]; delete this.data.layout[oldId];
    for (const k of Object.keys(nodes)) for (const t of this.targets(k)) if (t.to === oldId) this.setTarget(k, t.pin, id);
    if (this.data.start === oldId) this.data.start = id;
    this.changed(); this.canvas.select([id]);
  }

  // ---------- side panels ----------
  drawLeft() {
    const L = this.left; L.innerHTML = '';
    const chars = this.data.characters;
    const images = this.filesWith(/\.(png|jpe?g|webp)$/i);
    L.append(el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Characters'),
      el('button', { class: 'small', onclick: () => { this.checkpoint(); let k = 'character', i = 1; while (chars[k + i]) i++; chars[k + i] = { name: 'CHARACTER ' + i, color: '#5aa9e6', side: 'right', portrait: '' }; this.changed(); } }, '+ Add')),
    ...Object.entries(chars).map(([key, c]) => el('div', { class: 'dlg-char' },
      el('div', { class: 'dlg-char-top' },
        input('color', c.color || '#ffffff', (v) => { this.checkpoint(); c.color = v; this.changed(); }),
        input('text', c.name || key, (v) => { this.checkpoint(); c.name = v; this.changed(); }, { title: 'Name shown in the dialogue' }),
        selectBox(c.side || 'left', [['left', 'left'], ['right', 'right']], (v) => { this.checkpoint(); c.side = v; this.changed(false); }),
        el('button', { class: 'small danger', title: 'Remove character', onclick: () => { if (!confirm(`Remove ${c.name || key}?`)) return; this.checkpoint(); delete chars[key]; this.changed(); } }, '✕')),
      assetPicker(c.portrait || '', images, (v) => { this.checkpoint(); c.portrait = v; this.changed(false); }, 'portrait image (optional)'),
      el('div', { class: 'muted small-note' }, `id: ${key}`)))));
    const pal = el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Cards')),
      el('div', { class: 'muted small-note' }, 'Drag onto the canvas, or right-click it.'),
      ...Object.entries(TEMPLATES).map(([k, t]) => {
        const it = el('div', { class: 'ge-pal-item', draggable: 'true', title: t.hint }, t.label, el('div', { class: 'muted small-note' }, t.hint));
        it.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/bs-node', k));
        return it;
      }));
    L.append(pal, el('div', { class: 'ge-sec' }, el('div', { class: 'ge-sec-head' }, el('span', {}, 'Tips')),
      el('div', { class: 'muted small-note' }, 'Use {coins} in text to show a variable. Conditions look like "coins >= 3", "brave" or "!brave". "Set" looks like "coins=-3, brave=true".'),
      el('div', { class: 'muted small-note' }, 'Start it from a script: await this.game.dialogue(\'' + this.path + '\') or the visual script node "Start Dialogue".')));
  }

  drawRight() {
    const R = this.right; R.innerHTML = '';
    const ids = [...(this.canvas?.sel || [])].filter((id) => this.node(id));
    const ch = (fn, redraw = true) => (v) => { this.checkpoint(); fn(v); this.changed(false); if (redraw) { this.canvas.render(); } };
    const cardOpts = [['', '(nothing: end)'], ['end', '■ End'], ...Object.keys(this.data.nodes).map((k) => [k, k])];
    if (ids.length === 1) {
      const id = ids[0], d = this.node(id);
      R.append(el('h3', {}, 'Card'),
        row('Name', input('text', id, (v) => this.rename(id, v))),
        row('Start here', input('checkbox', this.data.start === id, (v) => { if (v) { this.checkpoint(); this.data.start = id; this.changed(); } })));
      // lines
      R.append(el('h4', {}, 'Lines'));
      const speakers = [['', '(nobody / narrator)'], ...Object.entries(this.data.characters).map(([k, c]) => [k, c.name || k])];
      (d.lines ||= []).forEach((raw, i) => {
        const l = normalizeLine(raw);
        const write = (patch) => { // store lines in one simple shape
          const cur = normalizeLine(d.lines[i]); const keep = { ...cur, ...patch };
          for (const t of ['caption', 'shout', 'whisper', 'thought', 'narrate', 'say']) delete keep[t];
          if (!keep.who) delete keep.who;
          for (const k of Object.keys(keep)) if (keep[k] === '' || keep[k] == null) delete keep[k];
          d.lines[i] = keep;
        };
        const box = el('div', { class: 'dlg-edit-line' },
          el('div', { class: 'dlg-edit-top' },
            selectBox(l.type === 'caption' || l.type === 'narrate' ? '' : l.who || '', speakers, ch((v) => write({ who: v, type: v ? (l.type === 'caption' || l.type === 'narrate' ? 'say' : l.type) : (l.type === 'caption' ? 'caption' : 'narrate') }))),
            selectBox(l.type, DIALOGUE_TYPES.map((t) => [t, (TYPE_ICON[t] || '') + ' ' + TYPE_LABEL[t]]), ch((v) => write({ type: v }))),
            el('button', { class: 'small', title: 'Move up', disabled: i === 0, onclick: () => { this.checkpoint(); [d.lines[i - 1], d.lines[i]] = [d.lines[i], d.lines[i - 1]]; this.changed(); } }, '↑'),
            el('button', { class: 'small danger', title: 'Delete line', onclick: () => { this.checkpoint(); d.lines.splice(i, 1); this.changed(); } }, '✕')));
        const ta = el('textarea', { rows: 2, class: 'dlg-ta' }, l.text || '');
        ta.addEventListener('change', ch(() => write({ text: ta.value })));
        ta.addEventListener('keydown', (e) => e.stopPropagation());
        box.append(ta);
        const more = el('details', { class: 'dlg-more' }, el('summary', {}, 'more…'),
          row('Mood (portrait)', input('text', l.mood || '', ch((v) => write({ mood: v }), false), { placeholder: 'e.g. angry' })),
          row('Bubble above object', input('text', l.at || '', ch((v) => write({ at: v }), false), { placeholder: 'object name, e.g. Player', list: 'dlg-objs' })),
          row('Only if', input('text', l.if || '', ch((v) => write({ if: v }), false), { placeholder: 'e.g. coins >= 3' })),
          row('Set', input('text', setToText(l.set), ch((v) => write({ set: textToSet(v) }), false), { placeholder: 'e.g. met=true' })),
          row('Event', input('text', l.event || '', ch((v) => write({ event: v }), false), { placeholder: 'sent to scripts\' onEvent' })),
          row('Sound', assetPicker(l.sound || '', this.filesWith(/\.(mp3|ogg|wav|m4a)$/i), ch((v) => write({ sound: v }), false))),
          row('Auto-advance (s)', input('number', l.auto ?? '', ch((v) => write({ auto: v || undefined }), false), { step: 0.5, min: 0 })));
        if (l.mood || l.at || l.if || l.set || l.event || l.sound || l.auto) more.open = true;
        box.append(more);
        R.append(box);
      });
      R.append(el('div', { class: 'row-gap' },
        el('button', { class: 'small', onclick: () => { this.checkpoint(); const last = normalizeLine(d.lines.at(-1) || {}); const who = Object.keys(this.data.characters).find((k) => k !== last.who) || last.who || ''; d.lines.push(who ? { who, type: 'say', text: '' } : { type: 'narrate', text: '' }); this.changed(); this.drawRight(); R.querySelector('.dlg-edit-line:last-of-type textarea')?.focus(); } }, '+ Add line')));
      // choices
      R.append(el('h4', {}, 'Choices (the player picks one)'));
      (d.choices ||= []).forEach((c, i) => {
        R.append(el('div', { class: 'dlg-edit-line' },
          el('div', { class: 'dlg-edit-top dlg-choice-top' },
            input('text', c.text || '', ch((v) => { c.text = v; }), { placeholder: 'answer text' }),
            el('button', { class: 'small danger', onclick: () => { this.checkpoint(); d.choices.splice(i, 1); if (!d.choices.length) delete d.choices; this.changed(); } }, '✕')),
          row('Goes to', selectBox(c.goto ?? c.next ?? '', cardOpts, ch((v) => { c.goto = v || null; delete c.next; }))),
          row('Only if', input('text', c.if || '', ch((v) => { if (v) c.if = v; else delete c.if; }), { placeholder: 'e.g. coins >= 3' })),
          row('Set', input('text', setToText(c.set), ch((v) => { const s = textToSet(v); if (s) c.set = s; else delete c.set; }, false), { placeholder: 'e.g. coins=-3' }))));
      });
      if (!d.choices.length) delete d.choices;
      R.append(el('button', { class: 'small', onclick: () => { this.checkpoint(); (d.choices ||= []).push({ text: 'Answer ' + ((d.choices.length || 0) + 1), goto: d.choices.length ? null : (d.next ?? null) }); delete d.next; this.changed(); this.drawRight(); } }, '+ Add choice'));
      // flow
      R.append(el('h4', {}, 'Card settings'));
      if (!d.choices?.length) R.append(row('Then go to', selectBox(d.next ?? '', cardOpts, ch((v) => { d.next = v || null; }))));
      R.append(
        row('Only if', input('text', d.if ?? '', ch((v) => { if (v) { d.if = v; d.else ??= null; } else { delete d.if; delete d.else; } }), { placeholder: 'condition, e.g. brave' })),
        ...(d.if != null ? [row('Else go to', selectBox(d.else ?? '', cardOpts, ch((v) => { d.else = v || null; })))] : []),
        row('Set on enter', input('text', setToText(d.set), ch((v) => { const s = textToSet(v); if (s) d.set = s; else delete d.set; }, false), { placeholder: 'e.g. visited=true' })),
        row('Event on enter', input('text', d.event || '', ch((v) => { if (v) d.event = v; else delete d.event; }), { placeholder: 'e.g. startFight' })),
        row('Background', assetPicker(d.background || '', this.filesWith(/\.(png|jpe?g|webp)$/i), ch((v) => { if (v) d.background = v; else delete d.background; }), 'full-screen image (comic panel)')),
        el('datalist', { id: 'dlg-objs' }, (state.scene?.objects || []).map((o) => el('option', { value: o.name }))),
        el('div', { class: 'row-gap', style: 'margin-top:10px' },
          el('button', { class: 'small', onclick: () => this.test(id) }, '▶ Test from here'),
          el('button', { class: 'small', onclick: () => this.duplicate([id]) }, 'Duplicate'),
          el('button', { class: 'small danger', onclick: () => this.remove([id], -1) }, 'Delete')));
      return;
    }
    if (ids.length > 1) { R.append(el('h3', {}, `${ids.length} cards`), el('button', { class: 'small danger', onclick: () => this.remove(ids, -1) }, 'Delete')); return; }
    if (this.canvas?.selLink >= 0) {
      R.append(el('h3', {}, 'Connection'), el('button', { class: 'small danger', onclick: () => this.remove([], this.canvas.selLink) }, 'Remove connection'));
      return;
    }
    R.append(el('h3', {}, 'Dialogue'),
      el('p', { class: 'muted' }, 'Each card is a step of the conversation. Click a card to write its lines and choices. Wire "then" or each choice into the next card, or into End.'),
      el('p', { class: 'muted' }, `${Object.keys(this.data.nodes).length} cards · ${Object.keys(this.data.characters).length} characters`),
      el('button', { class: 'small', onclick: () => this.test() }, '▶ Test the whole conversation'));
  }

  // ---------- test in the game view ----------
  async test(node) {
    const vp = getViewport();
    if (!vp) return;
    const modal = document.getElementById('graph-modal');
    const startedPlay = !state.playing;
    try {
      if (startedPlay) await vp.play();
      const rt = vp.runtime;
      if (!rt?.game?.dialogue) throw new Error('The game is not running');
      modal.classList.add('hidden');
      const json = JSON.parse(JSON.stringify(this.data));
      const done = rt.game.dialogue(json, { node: node || undefined, skippable: true, src: this.path });
      this._testing = true;
      await done;
    } catch (e) { toast(e.message, true); }
    finally {
      this._testing = false;
      if (startedPlay && state.playing) vp.stop();
      if (this === (await import('./graph-editors.js')).currentGraphEditor()) modal.classList.remove('hidden');
    }
  }

  live() {
    const rt = getViewport()?.runtime;
    const map = new Map();
    for (const d of rt?.dialogues || []) if (!d.done && d.src === this.path && d.state?.nodeId) map.set(d.state.nodeId, 'running');
    this.canvas.setStatus(map);
  }
  attachToSelected() {}
  beforeSave() {
    // drop empty / dangling bits so the file stays tidy
    for (const n of Object.values(this.data.nodes)) { if (n.choices && !n.choices.length) delete n.choices; }
  }
}
