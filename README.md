# BlackShark Engine

A desktop game engine and editor for browser games, with **Claude** and **git** built in.

- **Editor:** scene view with move/rotate/scale gizmos, hierarchy, inspector, assets, console.
- **2D mode:** orthographic X/Y scene view, sprites and sprite-sheet animations, layers, flat physics, a 2D platformer template.
- **Runtime:** Three.js rendering, toon shading + ink outlines, Rapier physics, FBX/glTF/OBJ models and animations, JavaScript scripts per object, HUD text. The same runtime runs in the editor (Play) and in exported games.
- **Visual scripting:** Blueprint-style node graphs (100+ nodes) attached to objects like scripts, with live debugging.
- **AI behaviour trees:** selectors, sequences, decorators, chase / patrol / wander / flee / line-of-sight, per-agent blackboard, live status view.
- **Anim graphs:** animation state machines with blend states, parameters, triggers and Any State, like Unity's Animator.
- **VFX maker:** particle effects with multiple emitters, presets (fire, smoke, sparks, explosion, magic, rain, snow…) and a live preview.
- **Importers:** FBX + Mixamo animations, Unity `.unitypackage` / Assets folders, Unreal `.uasset` (converted with your installed Unreal Editor).
- **Claude panel:** chat with Claude Code, signed in with your own Claude account. Claude gets engine tools (see the scene, add/change objects, press Play, read the console, take screenshots, export).
- **Source Control:** commit, diff, history, branches, GitHub push/pull, Git LFS for big assets. Every Claude task is wrapped in a checkpoint commit plus a `[claude]` commit, so you can undo it in one click.
- **Export:** `build/web` is a static site (with `render.yaml`), ready for Render, itch.io or any static host.

## Install

Download `BlackShark-Engine-Setup-<version>.exe` from [Releases](https://github.com/98BlvckmakerS/blacksharkengine/releases) and run it. Read the **[Manual](docs/MANUAL.md)** to get started.

## Run from source

```powershell
npm install
npm start
```

Requirements: Node 18+, Git (with Git LFS), and [Claude Code](https://code.claude.com/docs/en/setup) for the Claude panel. In the editor, press **Sign in to Claude** once. That opens a terminal running `claude auth login`.

## Test it

```powershell
npm test
```

`tools/runtime-test.mjs` checks the visual script, behaviour tree and anim graph runtimes. `tools/smoke-test.js` then starts the real app on a throwaway project, opens every editor, drives it through the MCP tools the way Claude does, plays the scene, exports a web build, and prints a pass/fail report plus screenshots.

## Layout

| Path | What |
|---|---|
| `app/main.js` | Electron main process: windows, `blackshark://` protocol, IPC |
| `app/lib/project.js` | Project folders and safe file access |
| `app/lib/git.js` | Git operations (status, commit, checkpoints, revert, branches, push/pull) |
| `app/lib/claude.js` | Runs Claude Code in the project with the engine tools attached |
| `app/lib/mcp.js` | The engine MCP server (tools Claude uses) |
| `app/lib/build.js` | Web export and local preview server |
| `app/lib/templates.js` | New-project templates and the script API docs |
| `editor/` | The editor UI (HTML/CSS/JS modules) |
| `runtime/engine.js` | Game runtime shared by Play mode and exported games |
| `runtime/visual-script.js`, `behaviour-tree.js`, `anim-graph.js`, `vfx.js` | Visual scripting, AI, animation state machines and particles |
| `editor/js/graph-*.js`, `vfx-editor.js` | Node-graph editors and the VFX maker |
| `docs/MANUAL.md` | User manual |
| `docs/FORMAT.md` | Project and scene file format |

## Build the installer

```powershell
npm run dist
```

Writes `dist/BlackShark-Engine-Setup-<version>.exe`.

## Using the engine tools from other Claude apps

While the editor is open, its MCP server runs on `http://127.0.0.1:47615/mcp` with a token. The config Claude Code uses is written to `%APPDATA%\blackshark-engine\mcp-config.json`. Point another Claude Code session at it with `claude --mcp-config "%APPDATA%\blackshark-engine\mcp-config.json"`.

## Roadmap

1. ✅ Editor, runtime, Play, scripts, physics, export
2. ✅ Git panel with Claude checkpoints
3. ✅ Claude panel + engine MCP tools
4. Port One Chance as the first real game
5. Shared backend kit: accounts, Google sign-in, Paystack/Flutterwave, leaderboards, admin, multiplayer rooms
6. ✅ Visual scripting, AI behaviour trees, anim graphs, VFX maker
7. ✅ Windows installer
8. ✅ 2D mode (sprites, sprite sheets, orthographic camera, flat physics)
9. UI builder; move the other games over
