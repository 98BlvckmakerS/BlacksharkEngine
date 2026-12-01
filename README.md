# BlackShark Engine

A desktop game engine and editor for browser games, with **Claude** and **git** built in.

- **Editor:** scene view with move/rotate/scale gizmos, hierarchy, inspector, assets, console.
- **Runtime:** Three.js rendering, toon shading + ink outlines, Rapier physics, glTF models and animations, JavaScript scripts per object, HUD text. The same runtime runs in the editor (Play) and in exported games.
- **Claude panel:** chat with Claude Code, signed in with your own Claude account. Claude gets engine tools (see the scene, add/change objects, press Play, read the console, take screenshots, export).
- **Source Control:** commit, diff, history, branches, GitHub push/pull, Git LFS for big assets. Every Claude task is wrapped in a checkpoint commit plus a `[claude]` commit, so you can undo it in one click.
- **Export:** `build/web` is a static site (with `render.yaml`), ready for Render, itch.io or any static host.

## Run it

```powershell
npm install
npm start
```

Requirements: Node 18+, Git (with Git LFS), and [Claude Code](https://code.claude.com/docs/en/setup) for the Claude panel. In the editor, press **Sign in to Claude** once. That opens a terminal running `claude auth login`.

## Test it

```powershell
npm test
```

This starts the real app on a throwaway project, drives it through the MCP tools the way Claude does, plays the scene, exports a web build, and prints a pass/fail report plus screenshots.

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
| `docs/FORMAT.md` | Project and scene file format |

## Using the engine tools from other Claude apps

While the editor is open, its MCP server runs on `http://127.0.0.1:47615/mcp` with a token. The config Claude Code uses is written to `%APPDATA%\blackshark-engine\mcp-config.json`. Point another Claude Code session at it with `claude --mcp-config "%APPDATA%\blackshark-engine\mcp-config.json"`.

## Roadmap

1. ✅ Editor, runtime, Play, scripts, physics, export
2. ✅ Git panel with Claude checkpoints
3. ✅ Claude panel + engine MCP tools
4. Port One Chance as the first real game
5. Shared backend kit: accounts, Google sign-in, Paystack/Flutterwave, leaderboards, admin, multiplayer rooms
6. Animation state machines, UI builder, 2D mode; move the other games over
7. Installer (`.exe`) via electron-builder
