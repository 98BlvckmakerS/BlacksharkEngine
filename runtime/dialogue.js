// Comic / visual-novel dialogue: speech bubbles anchored to objects, a dialogue box with portraits,
// caption boxes, shouts, whispers and thoughts, typewriter text, branching choices, variables and events.
// Files: assets/dialogue/*.dialogue.json (see docs/FORMAT.md). Scripts: await this.game.dialogue(path).

export const DIALOGUE_TYPES = ['say', 'shout', 'whisper', 'thought', 'caption', 'narrate'];

// ---------- logic (no DOM; unit-tested) ----------

// "brave", "!brave", "coins >= 3", "name == 'Ada'"
export function checkCondition(cond, vars = {}) {
  if (cond == null || cond === '') return true;
  if (typeof cond === 'boolean') return cond;
  const s = String(cond).trim();
  const m = s.match(/^([A-Za-z_][\w.]*)\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
  const get = (k) => k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), vars);
  if (!m) return s.startsWith('!') ? !get(s.slice(1).trim()) : !!get(s);
  let v = m[3].trim();
  if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
  else if (v === 'true' || v === 'false') v = v === 'true';
  else if (v !== '' && !isNaN(+v)) v = +v;
  const a = get(m[1]);
  switch (m[2]) {
    case '==': return a == v; // eslint-disable-line eqeqeq
    case '!=': return a != v; // eslint-disable-line eqeqeq
    case '>=': return a >= v;
    case '<=': return a <= v;
    case '>': return a > v;
    case '<': return a < v;
  }
  return false;
}

// "{coins} coins" -> "3 coins"
export function interpolate(text, vars = {}) {
  return String(text ?? '').replace(/\{([A-Za-z_][\w.]*)\}/g, (all, k) => {
    const v = k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), vars);
    return v == null ? all : String(v);
  });
}

// set: { brave: true, coins: "+1", visits: "+=1" }
export function applySet(set, vars) {
  for (const [k, v] of Object.entries(set || {})) {
    const m = typeof v === 'string' && v.match(/^(\+|-)=?\s*(\d+(?:\.\d+)?)$/);
    vars[k] = m ? (Number(vars[k]) || 0) + (m[1] === '-' ? -1 : 1) * +m[2] : v;
  }
}

// A line can be a string ("Hello"), { who, text, ... }, or a shorthand { caption: "LAGOS, 3AM" }.
export function normalizeLine(line) {
  if (typeof line === 'string') return { type: 'narrate', text: line };
  const l = { ...line };
  if (l.caption != null && l.text == null) { l.text = l.caption; l.type = 'caption'; }
  for (const t of ['shout', 'whisper', 'thought', 'narrate']) if (l[t] != null && l.text == null) { l.text = l[t]; l.type = t; }
  if (l.say != null && l.text == null) l.text = l.say;
  l.type = DIALOGUE_TYPES.includes(l.type) ? l.type : (l.who ? 'say' : 'narrate');
  return l;
}

// Walks a dialogue: next() returns { kind: 'line', line } | { kind: 'choices', choices } | { kind: 'end', node }.
export class DialogueState {
  constructor(json, { vars = {}, node, onEvent } = {}) {
    if (!json || typeof json.nodes !== 'object') throw new Error('Not a dialogue file (needs "nodes").');
    this.json = json; this.vars = vars; this.onEvent = onEvent || (() => {});
    this.characters = json.characters || {};
    this.history = [];
    this._enter(node || json.start || Object.keys(json.nodes)[0]);
  }
  _enter(id) {
    this.nodeId = id; this.lineIndex = 0; this.node = null;
    if (id == null || id === 'end') return;
    const n = this.json.nodes[id];
    if (!n) throw new Error(`Dialogue node "${id}" does not exist.`);
    // a node whose "if" fails is skipped (to its "else", or its "next")
    if (n.if != null && !checkCondition(n.if, this.vars)) return this._enter(n.else ?? n.next ?? null);
    this.node = n;
    this.history.push(id);
    applySet(n.set, this.vars);
    if (n.event) this.onEvent(n.event, n.eventData ?? null);
  }
  get ended() { return !this.node; }
  character(who) { return this.characters[who] || (who ? { name: who } : null); }
  next() {
    while (this.node) {
      const lines = this.node.lines || (this.node.text != null || this.node.who ? [this.node] : []);
      while (this.lineIndex < lines.length) {
        const line = normalizeLine(lines[this.lineIndex++]);
        if (line.if != null && !checkCondition(line.if, this.vars)) continue;
        applySet(line.set, this.vars);
        if (line.event) this.onEvent(line.event, line.eventData ?? null);
        return { kind: 'line', line: { ...line, text: interpolate(line.text, this.vars) }, node: this.nodeId };
      }
      const choices = (this.node.choices || []).filter((c) => checkCondition(c.if, this.vars)).map((c) => ({ ...c, text: interpolate(c.text, this.vars) }));
      if (choices.length) return { kind: 'choices', choices, node: this.nodeId };
      const last = this.nodeId;
      if (this.node.next == null || this.node.end) { this.node = null; return { kind: 'end', node: last }; }
      this._enter(this.node.next);
      if (!this.node) return { kind: 'end', node: last };
    }
    return { kind: 'end', node: this.nodeId };
  }
  choose(choice) {
    applySet(choice.set, this.vars);
    if (choice.event) this.onEvent(choice.event, choice.eventData ?? null);
    this._enter(choice.goto ?? choice.next ?? null);
  }
}

export function emptyDialogue() {
  return {
    format: 'blackshark-dialogue', version: 1,
    characters: {
      hero: { name: 'HERO', color: '#f2c14e', side: 'left', portrait: '' },
      rival: { name: 'RIVAL', color: '#e5534b', side: 'right', portrait: '' },
    },
    start: 'intro',
    nodes: {
      intro: {
        lines: [
          { caption: 'LAGOS. 3 AM.' },
          { who: 'rival', text: 'You again? This street is mine.', at: 'Rival' },
          { who: 'hero', text: "I've got {coins} coins and nothing to lose.", at: 'Player' },
          { who: 'rival', shout: 'THEN COME AND TAKE IT!' },
          { who: 'hero', thought: 'Stay calm. Think.' },
        ],
        choices: [
          { text: 'Fight', goto: 'fight', set: { brave: true } },
          { text: 'Talk your way out', goto: 'talk' },
          { text: 'Bribe (3 coins)', goto: 'bribe', if: 'coins >= 3', set: { coins: '-3' } },
        ],
      },
      fight: { lines: [{ who: 'hero', shout: 'LET\'S GO!' }], event: 'startFight', next: 'end' },
      talk: { lines: [{ who: 'hero', text: 'We both want out of here. Help me instead.' }, { who: 'rival', whisper: '...fine. Just this once.' }], next: 'end' },
      bribe: { lines: [{ who: 'rival', text: 'Pleasure doing business.' }], next: 'end' },
    },
  };
}

// ---------- view (DOM) ----------

const CSS = `
.bsd-root { position: absolute; inset: 0; pointer-events: none; font-family: "Bangers", "Comic Neue", "Comic Sans MS", Impact, system-ui, sans-serif; z-index: 20; }
.bsd-root * { box-sizing: border-box; }
.bsd-backdrop { position: absolute; inset: 0; background: #000 center / cover no-repeat; opacity: 0; transition: opacity .35s; pointer-events: none; }
.bsd-backdrop.on { opacity: 1; }
.bsd-click { position: absolute; inset: 0; pointer-events: auto; cursor: pointer; }
.bsd-box { position: absolute; left: 3%; right: 3%; bottom: 3%; min-height: 22%; display: flex; gap: 14px; align-items: flex-end; pointer-events: none; }
.bsd-box.right { flex-direction: row-reverse; }
.bsd-portrait { width: 24%; max-width: 260px; aspect-ratio: 1; object-fit: contain; object-position: bottom; filter: drop-shadow(4px 4px 0 #000); align-self: flex-end; animation: bsd-pop .22s ease-out; }
.bsd-panel { position: relative; flex: 1; background: #fffdf4; color: #111; border: 4px solid #111; border-radius: 6px; padding: 18px 22px 16px; box-shadow: 6px 6px 0 #111;
  transform: rotate(-0.4deg); min-height: 110px; animation: bsd-pop .18s ease-out; }
.bsd-name { position: absolute; top: -20px; left: 18px; padding: 3px 14px; border: 3px solid #111; background: var(--bsd-color, #f2c14e); color: #111; font-size: 22px; letter-spacing: 1px; transform: rotate(-2deg); box-shadow: 3px 3px 0 #111; }
.bsd-box.right .bsd-name { left: auto; right: 18px; transform: rotate(2deg); }
.bsd-text { font-size: clamp(18px, 2.4vw, 30px); line-height: 1.25; letter-spacing: .5px; white-space: pre-wrap; }
.bsd-more { position: absolute; right: 14px; bottom: 6px; font-size: 18px; animation: bsd-blink .9s infinite; }
.bsd-bubble { position: absolute; max-width: min(42%, 420px); background: #fff; color: #111; border: 4px solid #111; border-radius: 26px; padding: 12px 18px;
  font-size: clamp(16px, 2vw, 26px); line-height: 1.2; box-shadow: 4px 4px 0 #111; transform: translate(-50%, -100%); animation: bsd-pop .18s ease-out; white-space: pre-wrap; }
.bsd-bubble::after { content: ""; position: absolute; left: 50%; bottom: -22px; margin-left: -10px; border: 11px solid transparent; border-top: 18px solid #111; }
.bsd-bubble::before { content: ""; position: absolute; left: 50%; bottom: -13px; margin-left: -7px; border: 8px solid transparent; border-top: 12px solid #fff; z-index: 1; }
.bsd-bubble .bsd-who { display: block; font-size: .7em; color: var(--bsd-color, #b5651d); -webkit-text-stroke: .5px #111; margin-bottom: 2px; }
.t-shout .bsd-text, .bsd-bubble.t-shout { font-size: clamp(22px, 3.2vw, 40px); text-transform: uppercase; }
.bsd-panel.t-shout { background: #fff36b; transform: rotate(-1.2deg) scale(1.02); border-width: 5px; }
.bsd-bubble.t-shout { background: #fff36b; border-radius: 6px; clip-path: polygon(0 12%, 8% 0, 20% 10%, 34% 0, 48% 9%, 62% 0, 76% 10%, 90% 0, 100% 14%, 96% 50%, 100% 86%, 88% 100%, 72% 90%, 56% 100%, 40% 90%, 24% 100%, 8% 90%, 0 84%, 4% 50%); padding: 22px 26px; }
.t-whisper .bsd-text, .bsd-bubble.t-whisper { font-style: italic; opacity: .9; }
.bsd-panel.t-whisper, .bsd-bubble.t-whisper { border-style: dashed; }
.bsd-panel.t-thought, .bsd-bubble.t-thought { border-radius: 40px; background: #f1f6ff; }
.bsd-bubble.t-thought::after { border: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 3px solid #111; bottom: -26px; }
.bsd-bubble.t-thought::before { display: none; }
.bsd-caption { position: absolute; top: 4%; left: 4%; max-width: 46%; background: #ffd23f; color: #111; border: 4px solid #111; padding: 10px 16px; font-size: clamp(16px, 2vw, 26px);
  box-shadow: 5px 5px 0 #111; transform: rotate(-1deg); animation: bsd-pop .18s ease-out; white-space: pre-wrap; }
.bsd-panel.t-narrate { background: #ffd23f; }
.bsd-choices { position: absolute; left: 50%; bottom: 30%; transform: translateX(-50%); display: flex; flex-direction: column; gap: 10px; min-width: min(60%, 520px); pointer-events: auto; }
.bsd-choice { font: inherit; font-size: clamp(18px, 2.2vw, 28px); padding: 10px 18px; background: #fffdf4; color: #111; border: 4px solid #111; box-shadow: 5px 5px 0 #111; cursor: pointer; text-align: left; transform: rotate(-.5deg); }
.bsd-choice:nth-child(even) { transform: rotate(.5deg); }
.bsd-choice:hover, .bsd-choice.sel { background: #ffd23f; transform: translate(-2px, -2px) rotate(-.5deg); box-shadow: 7px 7px 0 #111; }
.bsd-choice b { margin-right: 10px; }
@keyframes bsd-pop { from { transform: scale(.85); opacity: 0; } }
@keyframes bsd-blink { 50% { opacity: 0; } }
`;

function injectCss(doc) {
  if (doc.getElementById('bsd-css')) return;
  const s = doc.createElement('style'); s.id = 'bsd-css'; s.textContent = CSS; doc.head.append(s);
}

// Shows one dialogue at a time in uiRoot. opts.project(objName) -> {x,y} in CSS pixels (for bubbles), or null.
export class DialogueView {
  constructor(root, { baseUrl = './', locate, speed = 45 } = {}) {
    this.root = root; this.baseUrl = baseUrl; this.locate = locate; this.speed = speed;
    const doc = root.ownerDocument;
    injectCss(doc);
    this.el = doc.createElement('div'); this.el.className = 'bsd-root';
    this.backdrop = doc.createElement('div'); this.backdrop.className = 'bsd-backdrop';
    this.click = doc.createElement('div'); this.click.className = 'bsd-click';
    this.layer = doc.createElement('div');
    this.el.append(this.backdrop, this.click, this.layer);
    root.append(this.el);
    this.doc = doc;
  }
  url(p) { return p ? new URL(p, this.baseUrl).href : ''; }
  setBackground(path) {
    if (path === undefined) return;
    if (path) { this.backdrop.style.backgroundImage = `url("${this.url(path)}")`; this.backdrop.classList.add('on'); }
    else this.backdrop.classList.remove('on');
  }
  clear() { this.layer.innerHTML = ''; this.anchor = null; }
  // returns { finishTyping(), done (bool) }
  showLine(line, ch) {
    this.clear();
    const d = this.doc;
    const color = line.color || ch?.color || '#f2c14e';
    let textEl, holder;
    if (line.type === 'caption') {
      holder = d.createElement('div'); holder.className = 'bsd-caption';
      textEl = holder;
    } else if (line.at && this.locate) {
      holder = d.createElement('div'); holder.className = `bsd-bubble t-${line.type}`;
      holder.style.setProperty('--bsd-color', color);
      if (ch?.name && line.type !== 'narrate') { const w = d.createElement('span'); w.className = 'bsd-who'; w.textContent = ch.name; holder.append(w); }
      textEl = d.createElement('span'); holder.append(textEl);
      this.anchor = { el: holder, at: line.at, offset: line.offset ?? 0.3 };
    } else {
      holder = d.createElement('div'); holder.className = 'bsd-box' + ((line.side || ch?.side) === 'right' ? ' right' : '');
      const portrait = (line.mood && ch?.portraits?.[line.mood]) || line.portrait || ch?.portrait;
      if (portrait && line.type !== 'narrate') { const img = d.createElement('img'); img.className = 'bsd-portrait'; img.src = this.url(portrait); img.alt = ''; holder.append(img); }
      const panel = d.createElement('div'); panel.className = `bsd-panel t-${line.type}`;
      panel.style.setProperty('--bsd-color', color);
      if (ch?.name && line.type !== 'narrate') { const n = d.createElement('div'); n.className = 'bsd-name'; n.textContent = ch.name; panel.append(n); }
      textEl = d.createElement('div'); textEl.className = 'bsd-text';
      const more = d.createElement('div'); more.className = 'bsd-more'; more.textContent = '▼';
      panel.append(textEl, more);
      holder.append(panel);
    }
    this.layer.append(holder);
    this.update();
    // typewriter
    const full = line.text || '';
    const speed = line.speed ?? this.speed;
    const t = { done: speed <= 0, shown: 0 };
    textEl.textContent = t.done ? full : '';
    t.tick = (dt) => {
      if (t.done) return;
      t.shown = Math.min(full.length, t.shown + dt * speed * (line.type === 'shout' ? 1.6 : line.type === 'whisper' ? 0.7 : 1));
      textEl.textContent = full.slice(0, Math.floor(t.shown));
      if (t.shown >= full.length) t.done = true;
    };
    t.finishTyping = () => { t.done = true; textEl.textContent = full; };
    return t;
  }
  showChoices(choices, onPick) {
    const d = this.doc;
    const box = d.createElement('div'); box.className = 'bsd-choices';
    this.choiceEls = choices.map((c, i) => {
      const b = d.createElement('button'); b.className = 'bsd-choice';
      const k = d.createElement('b'); k.textContent = `${i + 1}`;
      b.append(k, d.createTextNode(c.text));
      b.addEventListener('click', (e) => { e.stopPropagation(); onPick(i); });
      box.append(b);
      return b;
    });
    this.layer.append(box);
    this.select(0);
  }
  select(i) { this.sel = i; (this.choiceEls || []).forEach((b, j) => b.classList.toggle('sel', i === j)); }
  update() {
    if (!this.anchor || !this.locate) return;
    const p = this.locate(this.anchor.at, this.anchor.offset);
    if (!p) { this.anchor.el.style.left = '50%'; this.anchor.el.style.top = '40%'; return; }
    const w = this.root.clientWidth, h = this.root.clientHeight;
    this.anchor.el.style.left = Math.min(Math.max(p.x, 120), w - 120) + 'px';
    this.anchor.el.style.top = Math.min(Math.max(p.y - 24, 90), h - 10) + 'px';
  }
  dispose() { this.el.remove(); }
}

// Runs a dialogue in a GameRuntime-like host: { uiRoot, baseUrl, vars, sendEvent, sound, locate }.
export class DialogueRunner {
  constructor(host, json, opts = {}) {
    this.host = host; this.opts = opts;
    this.state = new DialogueState(json, { vars: host.vars, node: opts.node, onEvent: (n, d) => host.sendEvent?.(n, d) });
    this.view = new DialogueView(host.uiRoot, { baseUrl: host.baseUrl, locate: host.locate, speed: opts.speed ?? json.speed ?? 45 });
    this.finished = new Promise((res) => { this._resolve = res; });
    this._keys = (e) => this._key(e);
    host.uiRoot.ownerDocument.defaultView.addEventListener('keydown', this._keys, true);
    this.view.click.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.advance(); });
    this._step();
  }
  _key(e) {
    const k = e.code;
    if (this.choices) {
      if (/^Digit[1-9]$/.test(k)) { const i = +k.slice(5) - 1; if (i < this.choices.length) this._pick(i); }
      else if (k === 'ArrowDown' || k === 'KeyS') this.view.select((this.view.sel + 1) % this.choices.length);
      else if (k === 'ArrowUp' || k === 'KeyW') this.view.select((this.view.sel - 1 + this.choices.length) % this.choices.length);
      else if (k === 'Enter' || k === 'Space' || k === 'KeyE') this._pick(this.view.sel);
      else return;
    } else if (k === 'Enter' || k === 'Space' || k === 'KeyE' || k === 'NumpadEnter') this.advance();
    else if (k === 'Escape' && this.opts.skippable) this.end();
    else return;
    e.preventDefault(); e.stopPropagation();
  }
  _step() {
    const r = this.state.next();
    this.choices = null;
    if (r.kind === 'end') return this.end(r.node);
    const n = this.state.node;
    if (n && n !== this._bgNode) { this._bgNode = n; this.view.setBackground(n.background); }
    if (r.kind === 'choices') {
      this.choices = r.choices;
      this.view.clear();
      this.view.showChoices(r.choices, (i) => this._pick(i));
      return;
    }
    const line = r.line;
    if (line.background !== undefined) this.view.setBackground(line.background);
    if (line.sound) this.host.sound?.(line.sound);
    this.typing = this.view.showLine(line, this.state.character(line.who));
    this.line = line;
    if (line.auto) this._autoAt = (line.auto === true ? 1.5 : +line.auto) + (line.text || '').length / (this.view.speed || 45);
    else this._autoAt = null;
    this._lineTime = 0;
  }
  _pick(i) {
    const c = this.choices?.[i];
    if (!c) return;
    this.choices = null;
    this.state.choose(c);
    this._step();
  }
  advance() {
    if (this.done || this.choices) return;
    if (this.typing && !this.typing.done) { this.typing.finishTyping(); return; }
    this._step();
  }
  update(dt) {
    if (this.done) return;
    this.typing?.tick(dt);
    this.view.update();
    this._lineTime += dt;
    if (this._autoAt != null && this._lineTime >= this._autoAt && !this.choices) this._step();
  }
  end(node = this.state.nodeId) {
    if (this.done) return;
    this.done = true;
    this.host.uiRoot.ownerDocument.defaultView.removeEventListener('keydown', this._keys, true);
    this.view.dispose();
    this._resolve({ end: node, vars: this.state.vars, path: this.state.history });
  }
}
