// Runs Claude Code (the `claude` CLI, signed in with the user's own Claude account)
// inside the project folder, with the engine's MCP tools attached.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { SCRIPT_API } = require('./templates');

function findClaude() {
  const candidates = [];
  if (process.env.BLACKSHARK_CLAUDE_PATH) candidates.push(process.env.BLACKSHARK_CLAUDE_PATH);
  const home = os.homedir();
  if (process.platform === 'win32') {
    candidates.push(path.join(home, '.local', 'bin', 'claude.exe'));
    candidates.push(path.join(process.env.APPDATA || '', 'npm', 'claude.cmd'));
  } else {
    candidates.push(path.join(home, '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude');
  }
  return candidates.find((c) => c && fs.existsSync(c)) || 'claude';
}

const SYSTEM_PROMPT = `You are working inside BlackShark Engine, a desktop game editor for browser games (Three.js + Rapier physics).
The user is looking at the editor while you work. The current folder is their game project.

How to work here:
- The live editor is reachable through the "blackshark-engine" MCP tools. Use them for scene work:
  get_scene / list_objects to look, add_object / update_object / delete_object to change the open scene,
  save_scene to write it to disk. Do not hand-edit the open scene's .scene.json while the editor has it open.
- Write and edit game logic in scripts/*.js with your normal file tools, then attach scripts with update_object.
- To check your work: play (starts Play mode), wait, get_console (errors and logs), screenshot, stop.
  Always stop Play mode when you are done testing.
- Models can be FBX, glTF/GLB or OBJ (assets/models, assets/unity/..., assets/unreal/...). Use import_asset for files outside the project, including Unity .unitypackage and Unreal .uasset (they get converted). Extra animation files go in props.animationFiles; per-material textures in props.materials.
- No-code tools are JSON files you can write too (call get_graph_schema first for the node list and an example):
  visual scripts scripts/*.vs.json and AI behaviour trees scripts/*.bt.json attach like scripts;
  anim graphs assets/anim/*.anim.json go on a model as animation.graph; particle effects assets/vfx/*.vfx.json
  are used by "vfx" objects (props.effect) or game.vfx(path, { position }). After writing one, open_asset_editor shows it to the user.
  Ability VFX: effects also have "layers" (slash, ring, circle, beam, pillar, sphere, swirl, flash, lightning, trail, light, shake;
  see docs/FORMAT.md). Presets work by name without a file: game.vfx('shockwave', { position }), game.vfx('beam', { position, lookAt }).
- Keep the user's style: toon shading and ink outlines are props.toon / props.outline. The scene's overall look is
  settings.graphics.style ("toon", "stylized", "realistic" for AAA: sky, PBR, AO, bloom) via update_scene_settings.
- Input: read actions, not raw keys, so games work on keyboard, gamepad and touch: this.game.input.vector("Move"),
  actionPressed("Jump"), action("Fire"). Actions live in project.json "input" (see docs/FORMAT.md); the user edits them in 🎮 Input.
- Camera shake: this.game.shake(amount, duration) on hits, landings and explosions; settings.cameraShake toggles it.
- Rotations are degrees, y is up, units are metres.
- 2D projects (get_project_info shows mode "2d"): build with "sprite" objects on z = 0, an orthographic main camera
  (props.projection "orthographic", props.size), and props.layer for draw order. Physics stays on the X/Y plane.
  Images go in assets/textures (import_asset); sprite sheets use props.columns/rows + props.animations.
- generate_image makes art with the user's AI image keys (Gemini or fal): sprites and portraits (transparent: true),
  comic panels and backgrounds (aspect "wide"). Pass earlier images as references to keep a character consistent.
  Each image costs the user money: make what the game needs. If it says there is no key, ask the user to add one
  (Assets → Generate image → Keys…); never ask them to paste a key into the chat.
- Comic / visual-novel dialogue: write assets/dialogue/*.dialogue.json (format in the engine's docs/FORMAT.md) and start
  it from a script with await this.game.dialogue('assets/dialogue/intro.dialogue.json').
- The editor makes a git checkpoint before your task and commits your changes after, so the user can undo you in one click.
- When done, tell the user in a few plain sentences what you changed and how to try it.

${SCRIPT_API}`;

class ClaudeSession {
  constructor({ projectRoot, mcpConfigPath, onEvent, stateDir }) {
    this.root = projectRoot;
    this.mcpConfigPath = mcpConfigPath;
    this.onEvent = onEvent;
    this.stateFile = path.join(stateDir, 'claude-session.json');
    this.proc = null;
    try { this.state = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')); } catch { this.state = {}; }
  }

  save() { fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2)); }

  static status() {
    const bin = findClaude();
    return new Promise((resolve) => {
      execFile(bin, ['auth', 'status'], { windowsHide: true, timeout: 20000 }, (err, stdout) => {
        if (err && !stdout) return resolve({ installed: false, loggedIn: false, bin, error: err.message });
        try { const s = JSON.parse(stdout); resolve({ installed: true, bin, ...s }); }
        catch { resolve({ installed: true, bin, loggedIn: /logged in/i.test(stdout), raw: stdout }); }
      });
    });
  }

  // Opens a real terminal window running `claude auth login` so the user signs in themselves.
  static openLogin() {
    const bin = findClaude();
    if (process.platform === 'win32') {
      // windowsVerbatimArguments: Node must not re-quote these, or `start` reads the title's words as a program ("in")
      spawn('cmd.exe', ['/d', '/c', `start "Sign in to Claude" cmd.exe /k ""${bin}" auth login"`],
        { detached: true, windowsHide: false, shell: false, windowsVerbatimArguments: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('osascript', ['-e', `tell app "Terminal" to do script "${bin} auth login"`], { detached: true });
    } else {
      spawn('x-terminal-emulator', ['-e', `${bin} auth login`], { detached: true });
    }
  }

  newChat() { this.state.sessionId = null; this.save(); }

  get busy() { return !!this.proc; }

  send(text, { permissionMode = 'acceptEdits', model } = {}) {
    if (this.proc) throw new Error('Claude is still working on the last message.');
    const args = ['-p', '--output-format', 'stream-json', '--verbose',
      '--mcp-config', this.mcpConfigPath,
      '--append-system-prompt', SYSTEM_PROMPT,
      '--permission-mode', permissionMode,
      '--allowedTools', 'mcp__blackshark-engine'];
    if (model) args.push('--model', model);
    if (this.state.sessionId) args.push('--resume', this.state.sessionId);
    const bin = findClaude();
    const proc = this.proc = spawn(bin, args, { cwd: this.root, windowsHide: true, env: { ...process.env } });
    let buf = '', errBuf = '', gotResult = false;
    proc.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.session_id && ev.session_id !== this.state.sessionId) { this.state.sessionId = ev.session_id; this.save(); }
        if (ev.type === 'result') gotResult = true;
        this.onEvent(ev);
      }
    });
    proc.stderr.on('data', (d) => { errBuf += d.toString(); });
    proc.on('error', (e) => {
      this.proc = null;
      this.onEvent({ type: 'blackshark_error', message: `Could not start Claude Code (${bin}): ${e.message}. Install it from https://claude.com/claude-code` });
      this.onEvent({ type: 'blackshark_done', code: -1 });
    });
    proc.on('close', (code) => {
      this.proc = null;
      if (!gotResult && (code !== 0 || errBuf.trim())) {
        const msg = errBuf.trim() || `Claude exited with code ${code}`;
        // A stale --resume id: start a fresh chat next time.
        if (/No conversation found|session/i.test(msg) && this.state.sessionId) this.newChat();
        this.onEvent({ type: 'blackshark_error', message: msg });
      }
      this.onEvent({ type: 'blackshark_done', code });
    });
    proc.stdin.write(text);
    proc.stdin.end();
  }

  stop() {
    if (!this.proc) return;
    const pid = this.proc.pid;
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true });
    else this.proc.kill('SIGINT');
  }
}

module.exports = { ClaudeSession, findClaude };
