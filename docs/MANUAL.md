# BlackShark Engine Manual

BlackShark Engine is a desktop editor for making 3D browser games. It covers what you need to build a game:
a scene editor, physics, scripting, visual scripting, AI behaviour trees, animation state machines, a particle
VFX maker, model import from FBX/Unity/Unreal, git version control and Claude built in. Finished games export
as normal web pages you can host on Render, itch.io or any static host.

Under the hood it uses Three.js for rendering and Rapier for physics. The same runtime code runs in the
editor's Play mode and in your exported game, so what you see when you press Play is what players get.

---

## Contents

1. [Installing and starting](#1-installing-and-starting)
2. [Projects](#2-projects)
3. [The editor window](#3-the-editor-window)
4. [Working in the scene](#4-working-in-the-scene)
5. [Objects and the Inspector](#5-objects-and-the-inspector)
6. [Physics](#6-physics)
7. [Scripts (JavaScript)](#7-scripts-javascript)
8. [Visual scripting](#8-visual-scripting)
9. [AI behaviour trees](#9-ai-behaviour-trees)
10. [Anim graphs](#10-anim-graphs-animation-state-machines)
11. [VFX maker](#11-vfx-maker-particle-effects)
12. [Importing models, animations, Unity and Unreal assets](#12-importing-models-animations-unity-and-unreal-assets)
13. [Working with Claude](#13-working-with-claude)
14. [Source control (git)](#14-source-control-git)
15. [Play, export and publish](#15-play-export-and-publish)
16. [Keyboard shortcuts](#16-keyboard-shortcuts)
17. [Project files](#17-project-files)
18. [2D games](#18-2d-games)
19. [AI images and comic dialogue](#19-ai-images-and-comic-dialogue)
20. [Graphics styles and camera shake](#20-graphics-styles-and-camera-shake)
21. [Input: keyboard, gamepad and touch](#21-input-keyboard-gamepad-and-touch)
22. [Troubleshooting](#22-troubleshooting)

---

## 1. Installing and starting

**Installer (Windows):** run `BlackShark-Engine-Setup-<version>.exe` from the
[Releases page](https://github.com/98BlvckmakerS/blacksharkengine/releases). You can pick the install folder.
The installer adds Start menu and desktop shortcuts.

**From source:** you need Node.js 20 or newer.

```
git clone https://github.com/98BlvckmakerS/blacksharkengine.git
cd blacksharkengine
npm install
npm start
```

**Optional extras:**

| For | You need |
|---|---|
| The Claude panel | [Claude Code](https://claude.com/claude-code) installed and signed in with your Claude account |
| Version control | Git for Windows (Git LFS recommended for big models) |
| Importing Unreal `.uasset` files | Unreal Engine 4.27 or 5.x installed (from the Epic Games Launcher) |

---

## 2. Projects

The **Home** screen lists recent projects.

- **New project:** type a name, pick a template (*3D starter* has a player, coins, crates and a follow camera;
  *Empty 3D scene* is blank; *2D platformer starter* and *Empty 2D scene* make a [2D project](#18-2d-games)),
  click **Create project…** and choose the parent folder.
  Every project gets its own git repository.
  Genre templates are playable games to build on, each with commented scripts:

  | 3D games | 2D games |
  |---|---|
  | Third-person adventure (orbit camera, double jump) | 2D platformer |
  | 3D platformer (moving platforms, checkpoints, lava) | 2D top-down adventure (NPC dialogue, gate) |
  | First-person shooter (mouse look, gun in hand, recoil, reload) | 2D space shooter (waves, bosses) |
  | Third-person shooter (over-the-shoulder aim, shoulder swap) | |
  | Top-down twin-stick shooter (dash, enemy waves) | 2D brawler (punch combo, kick) |
  | Melee / sword combat (combo, spin, dodge roll) | 2D endless runner (jump, slide) |
  | Racing (drift, laps, checkpoints) | Comic / visual novel (branching story) |
  | Flight (bank-to-turn plane, rings) | |
  | 2.5D side-scroller (3D art, X/Y movement) | |
  | Farm / life sim (day-night, crops, shop) | |
- **Open project folder…:** open any folder that contains a `project.json`.
- The **⌂** button in the toolbar closes the project and goes back to Home.

A project is an ordinary folder, so you can keep it in GitHub, open it in VS Code or edit it with Claude.

---

## 3. The editor window

```
┌──────────────────────────── Toolbar ─────────────────────────────┐
│ Hierarchy │          Scene view          │ Inspector │  Claude   │
│           │                              │           │           │
├───────────┴──────────────────────────────┴───────────┤           │
│ Assets │ Console │ Source Control                    │           │
└──────────────────────────────────────────────────────┴───────────┘
```

- **Toolbar:** Save, Undo/Redo, the Move/Rotate/Scale tools, Snap, **▶ Play**, Layout, Input, Export web, Preview in browser.
- **Hierarchy:** every object in the scene. Drag one onto another to parent it. Double-click to rename.
  **+ Add** creates objects.
- **Scene view:** the 3D view of your level.
- **Inspector:** settings for the selected object, or the scene settings when nothing is selected.
- **Assets:** your project's files, with categories on the left. Double-click a file to open it.
  **+ New ▾** creates scripts, visual scripts, AI, anim graphs, VFX and scenes.
- **Console:** logs, warnings and errors from the editor and your game.
- **Source Control:** git changes, commits and history.
- **Claude:** chat with Claude, who can build and change the game for you (see section 13).

**Arranging the panels:** drag the edge between two panels to resize them (double-click an edge to reset it).
Drag a panel's title bar onto another panel to swap their places. **▦ Layout** in the toolbar shows or hides
each panel and has **Reset layout**. Your layout is remembered.

---

## 4. Working in the scene

| Action | How |
|---|---|
| Orbit the camera | Right-drag |
| Pan | Middle-drag |
| Zoom | Mouse wheel |
| Select | Left-click an object |
| Focus on the selection | F, or double-click |
| Move / Rotate / Scale | W / E / R, then drag the gizmo handles |
| Snap to grid | the **Snap** button (0.5 m, 15°, 0.25 scale) |
| Duplicate | Ctrl+D |
| Delete | Delete |

**Adding things:**

- **+ Add** in the Hierarchy creates primitives (box, sphere, cylinder, capsule, cone, plane), models, lights,
  cameras, empties and VFX.
- Drag a **model** from Assets into the view to place it where you drop it.
- Drag a **VFX effect** into the view to place it.
- Drag a **script, visual script or AI file** onto an object to attach it.
- Drag an **anim graph** onto a model to make it use that graph.
- Drag files from Windows Explorer into the view to import them and place any models.

---

## 5. Objects and the Inspector

Every object has a **name**, a **transform** (position, rotation in degrees, scale; units are metres, y is up),
a visibility switch and a parent. The other sections depend on the object type:

| Type | Settings |
|---|---|
| Box, Sphere, Cylinder, Capsule, Cone, Plane | Color, Toon shading, Ink outline (+ width), shadows |
| Model | Model file, tint, toon/outline, **Animation** (clip, autoplay, loop, or an anim graph), extra animation files, materials |
| Light | Directional, point, spot, hemisphere or ambient; color, intensity, distance, angle, shadows |
| Camera | Field of view, near/far, "Main camera" (what the game sees) |
| Empty | Nothing; use it to group things or as a waypoint. **Built-in model** turns it into a car, plane, rifle, pistol or sword |
| VFX | Effect file, play on start, and buttons to open the VFX maker or make a new effect |

**Characters and held items.** A capsule's **Shape** can be *Humanoid mannequin*: a jointed figure that walks, runs and
jumps by itself as it moves. To give it a weapon or item, add an empty, set its **Built-in model** (sword, pistol,
rifle), drag it onto the mannequin in the Hierarchy and set **Held in** to the right or left hand. The arms take a pose
for it. Scripts can play actions on the figure:

```js
const rig = this.object.userData.rig;
rig.trigger('attack');   // also punch, kick, hit, wave, cheer
rig.aiming = true;       // raise a held gun to aim
```

Every type except lights and cameras also has a **Physics** section (see section 6) and a **Scripts** section.

**Scene settings** (shown when nothing is selected): background color, ambient light, gravity, main camera and fog.

---

## 6. Physics

Set **Body** in the Physics section:

| Body | Use it for |
|---|---|
| None | Scenery that nothing collides with |
| Static | Ground, walls and platforms that never move |
| Dynamic | Things that fall, roll and get pushed: players, crates, balls |
| Kinematic | Things your scripts move that should push dynamic objects: moving platforms, doors |

Other settings: **Shape** (auto picks one from the object type), **Mass**, **Lock rotation** (stops characters
tipping over), **Friction**, **Bounciness**, and **Trigger only** (collisions are reported but nothing is blocked;
use it for pickups, checkpoints and kill zones).

Scripts get `onCollision(other)`, `onCollisionEnd(other)`, `onTriggerEnter(other)` and `onTriggerExit(other)`.

---

## 7. Scripts (JavaScript)

Scripts live in `scripts/` and attach to objects in the Inspector (**Scripts → + Attach…**). Use
**+ New ▾ → Script** to create one. Double-click a script to edit it. Claude can also write scripts for you.

```js
// scripts/spin.js
export default {
  params: { speed: 90 },            // editable per object in the Inspector
  start() { },                      // once, when Play begins
  update(dt) {                      // every frame, dt = seconds
    this.object.rotation.y += this.speed * Math.PI / 180 * dt;
  },
};
```

**Lifecycle:** `start()`, `update(dt)`, `lateUpdate(dt)` (after physics, good for cameras),
`onCollision(other)`, `onCollisionEnd(other)`, `onTriggerEnter(other)`, `onTriggerExit(other)`,
`onEvent(name, data)` and `onDestroy()`.

**Inside a script:**

| | |
|---|---|
| `this.object` | the Three.js object (position, rotation, scale, visible, children) |
| `this.rb` | physics body: `velocity`, `setVelocity(x,y,z)`, `impulse(x,y,z)`, `force(x,y,z)`, `teleport(x,y,z)` |
| `this.anim` | animation: `play('Run', { fade, loop, speed })`, `stop()`, `clips`, `current`; with an anim graph: `set('speed', 3)`, `trigger('jump')`, `get(name)` |
| `this.game.input` | `held('W')`, `pressed('Space')`, `released('E')`, `axis('A','D')`, `mouse {x,y,dx,dy}`, `mouseHeld(0)`, `clicked(0)` |
| `this.game` | `time`, `camera`, `scene`, `vars` (shared between scripts), `find(name)`, `findAll(name)`, `byId(id)`, `spawn(type, patch)`, `destroy(obj)`, `raycast(origin, dir, max)`, `sound(src, opts)`, `vfx(path, { position, parent })`, `sendEvent(name, data, target?)`, `ui.text(id, text, opts)`, `ui.remove(id)`, `loadScene(path)`, `log(...)` |

Params you set in the Inspector override the script's defaults. Changes to scripts apply the next time
you press Play.

---

## 8. Visual scripting

Visual scripts are node graphs, like Unreal Blueprints. You can build game logic without writing code.
They are files (`scripts/*.vs.json`) that attach to objects exactly like scripts.

**Create one:** Assets → **+ New ▾ → Visual script**, or select an object and click
**Inspector → Scripts → + New visual script** (this creates it and attaches it).

**The editor window:**

- **Left:** *Variables* (one copy per object; they also appear as params in the Inspector) and the node list.
  Search it, then drag a node onto the canvas or double-click it.
- **Centre:** the graph. Right-click empty space to add a node.
- **Right:** settings for the selected node.

**How graphs run:**

- **Events** (red headers) start a chain: *On Start*, *On Update*, *On Key*, *On Mouse Click*,
  *Every N Seconds*, *On Collision*, *On Trigger Enter/Exit*, *On Event* and *On Destroy*.
- **White triangle pins (exec)** run actions in order. Drag from an exec output to the next action.
- **Coloured pins pass values:** green = number, red = true/false, pink = text, yellow = vector,
  blue = object, grey = anything. An input without a wire uses the value you type in the box beside it.
- Drag from a pin and let go on empty space to get a menu of nodes that fit that pin, already connected.
- A **target** input that is left empty means "this object". Type a name (for example `Player`) to act on another object.

**Node groups:** Events, Flow (Branch, Sequence, For Loop, Delay, Do Once, Flip Flop, Gate, Cooldown,
Send Event), Variables, Values, Math, Logic, Vectors, Objects (position, rotation, look at, spawn, destroy,
find…), Physics (velocity, impulse, force, raycast), Input (keys, WASD move vector, mouse), Animation,
AI (blackboard), Effects (VFX, sound), UI (show text), Debug (Print, Comment) and Scenes.

**Editing:** box-select with a left-drag on empty space, move nodes by dragging them, Delete removes,
Ctrl+D duplicates, Ctrl+Z / Ctrl+Y undo and redo, F frames the graph, the mouse wheel zooms, and
right-drag pans. Click a wire to select it, then press Delete to remove it.

**Debugging:** keep the window open while the game is playing. Nodes light up green as they run.

**Example: jump on Space:** *On Key* (Space, pressed) → *Add Impulse* (impulse 0, 6, 0).

---

## 9. AI behaviour trees

Behaviour trees give enemies and NPCs a brain, like Unreal's Behavior Trees. They are files
(`scripts/*.bt.json`) that attach to an object like a script. The tree runs from **Root** every frame.

**Create one:** select the enemy and click **Inspector → Scripts → + New AI**. This attaches a starter tree
and, if the object has no physics yet, gives it a dynamic capsule body with locked rotation. The starter
tree chases the Player when they come within 8 m and wanders otherwise.

**How it works:** every node returns **success**, **failure** or **running**.

| Node type | What it does |
|---|---|
| **Selector** | Tries its children left to right and stops at the first one that succeeds ("try this, else that"). With *reactive* on, it re-checks earlier branches every frame, so the enemy notices you mid-patrol. |
| **Sequence** | Runs its children left to right and stops at the first one that fails ("do this, then this"). |
| **Parallel** | Runs all its children at the same time. |
| **Random Selector** | Like a Selector, but in a random order. |
| **Decorators** | Change a single child: Inverter, Always Succeed, Repeat, Retry Until Success, Cooldown, Time Limit, Blackboard Guard. |
| **Conditions** | Target In Range, Can See Target (field of view + line of sight), Check Blackboard, Random Chance. |
| **Actions** | Wait, Move To, Chase, Flee, Wander, Patrol, Look At, Find Nearest, Play Animation, Set Anim Param, Set Blackboard, Stop Moving, Send Event, Spawn VFX, Play Sound, Log, Destroy Self. |

**Children run in left-to-right order on the canvas.** The small number on each node shows its order.
Connect a node by dragging from a parent's bottom handle to a child's top handle.

**Targets** can be an object name (`Player`), a blackboard key (`$target`) or a point (`3,0,-2`).

**Blackboard:** the AI's memory, listed on the left. Each agent gets its own copy. Scripts and visual scripts
can read and write it (`this.object.userData.blackboard`, or the *Set/Get Blackboard* nodes). Params set
in the Inspector override the starting values.

**Movement:** if the object has a Dynamic body, the AI moves it with velocity (turn on *Lock rotation*).
Otherwise it moves the object directly. If its anim graph has a `speed` parameter, the AI sets it, so
walk and run animations follow the AI's movement automatically.

**Debugging:** keep the tree open while playing. Running nodes glow yellow, succeeded nodes green and failed nodes red.

---

## 10. Anim graphs (animation state machines)

An anim graph decides which animation a model plays, like Unity's Animator. It is a file
(`assets/anim/*.anim.json`) that a model uses.

**Create one:** select a model and click **Inspector → Animation → Anim graph → New**. The graph starts with
Idle, Locomotion (walk/run blend) and Jump states, using the model's clip names where it can match them.

- **States** play a clip (with speed and loop settings). **Blend states** mix several clips based on a
  parameter. For example, Walk at speed 1.5 and Run at speed 6 blend smoothly in between.
- **Parameters** (left panel): *float*, *bool* or *trigger*. Scripts set them with
  `this.anim.set('speed', 4)` and `this.anim.trigger('jump')`, and the *Set Anim Param* / *Anim Trigger* nodes
  do the same.
- **Transitions:** drag from a state's yellow dot to another state. Click the arrow to set the **blend time**,
  the **conditions** (all must be true, for example `speed > 0.1` or `jump set`) and an optional **exit time**
  (wait until the clip is, say, 90% done).
- **Any State:** its transitions can fire from every state, which suits jump, hit and death animations.
- **ENTRY** marks the state the graph starts in. Right-click a state and choose *Set as entry state* to change it.
- Pick the model under **Clips from model** to choose clips from a list.

While the game is playing, the active state is highlighted in the editor.

---

## 11. VFX maker (particle effects)

Make fire, smoke, sparks, explosions, magic, rain, snow and more. Effects are files (`assets/vfx/*.vfx.json`).

**Create one:** Assets → **+ New ▾ → VFX effect** and pick a preset (fire, smoke, sparks, explosion, magic, heal,
coinSparkle, dust, rain, snow, confetti), or click **New effect** on a VFX object.

**The VFX maker window:**

- **Left:** *Emitters* (layers; an effect can have several, such as flames + embers + smoke). Toggle,
  duplicate and delete them here. *Presets* replace the whole effect, and *Add emitters from preset* combines effects.
- **Centre:** a live preview. Use the mouse to orbit and zoom. **Restart** and **Pause** control playback,
  **Move emitter** tests world-space trails, and you can switch between a dark and a light background.
- **Right:** *Effect* settings (duration, loop) and the selected emitter:
  - *Emission:* rate per second, max particles, start delay and bursts (time → count).
  - *Shape:* point, sphere, hemisphere, cone, circle, ring or box, plus radius, angle, size and direction,
    and world space (particles stay behind when the emitter moves).
  - *Motion:* lifetime, speed, gravity (negative falls, positive rises), drag, noise (swirl), spin.
  - *Look:* texture (soft, spark, smoke, star, ring, square, streak, flare, or any image in your project),
    blending (*additive* glows; *normal* suits smoke and dust), size start/end, colour start/end, a random colour
    *palette*, opacity start/end and fade in.

**Using effects:**

- **Place in scene** (in the VFX maker), drag the file into the scene view, or **+ Add → VFX**. Scale the
  object to scale the effect. Effects preview live in the editor.
- From code: `this.game.vfx('assets/vfx/explosion.vfx.json', { position: this.object.position })`.
  Non-looping effects clean themselves up when they finish.
- From graphs: the *Spawn VFX* node (visual scripts and behaviour trees).

### Ability effects (layers)

Next to particle emitters, an effect can have **Layers**: shader-drawn shapes that make anime / AAA-style abilities.
Click *Layers → + Add…* in the VFX maker: Slash arc, Shockwave ring, Magic circle, Beam, Pillar, Energy sphere,
Swirl / tornado, Impact star, Lightning, Trail, Light flash and Camera shake. Each has a start delay and life, colours
(core + glow), intensity (bright values bloom in Stylized / Realistic), noise to break it up, fades, scale over life and spin.

Ready-made abilities in **Presets**: `slash`, `fireSlash`, `impact`, `shockwave`, `lightningStrike`, `beam`, `magicCircle`,
`healPillar`, `aura`, `energyOrb`, `portal`, `tornado`, `teleport`, `weaponTrail`. Mix them with *+ Add parts of a preset…*.

```js
// no file needed for presets
this.game.vfx('slash', { position: this.object.position, rotation: [0, this.object.rotation.y * 57.3, 0] });
this.game.vfx('beam', { position: hand, lookAt: target.position });
const trail = await this.game.vfx('weaponTrail', { parent: this.find('Sword') });
```
Effects with a *Camera shake* layer shake the camera when they go off (players can turn shake off).

---

## 12. Importing models, animations, Unity and Unreal assets

Use **Assets → Import…**, drag files in from Explorer, or ask Claude.

| Source | What happens |
|---|---|
| **FBX, glTF/GLB, OBJ (+MTL)** | Copied to `assets/models`. Textures found next to them (or in an `.fbm` folder) come along. |
| **Textures** (PNG, JPG, WebP, TGA, BMP) | Copied to `assets/textures`. |
| **Audio** (MP3, OGG, WAV, M4A) | Copied to `assets/audio`. |
| **Animation-only FBX** (e.g. Mixamo "without skin") | Import, then on the model use **Animation → + Add animations from file…**. Clips are named after the file. |
| **Unity `.unitypackage`** or a **Unity project / Assets folder** (**Import Unity folder…**) | Models, textures and audio are copied to `assets/unity/<name>/`. Unity materials are read so the right texture goes on each material. |
| **Unreal `.uasset`** (meshes, skeletal meshes, animations, textures, sounds) | BlackShark runs your installed Unreal Editor in the background to export them as FBX/TGA/WAV into `assets/unreal/<project>/`, with textures matched to materials. The `.uasset` must still sit inside its project's `Content` folder. The first run takes a few minutes. |

Very large models (most Unreal and some Unity/Mixamo files are in centimetres) are scaled to 0.01 automatically
when you place them.

Prefabs, Unity scenes, C# scripts, Blueprints, Unreal levels and material graphs are **not** converted.
Rebuild those with scripts, visual scripts and the scene editor (or ask Claude to).

---

## 13. Working with Claude

The Claude panel on the right runs Claude Code inside your project, signed in with your own Claude account.

1. Click **Sign in to Claude** once (a terminal opens for `claude auth login`).
2. Type what you want, for example *"add 5 coins in a circle that spin, and a score counter"* or
   *"make the red capsule an enemy that chases me and explodes when it touches me"*, then click **Send**.

Claude can see and change the live editor through the engine's tools: it can list and add objects, edit them,
write scripts, visual scripts, behaviour trees, anim graphs and VFX, import assets, press Play, read the console,
take screenshots and export the game.

- **Permission mode** (dropdown): *Edit files + engine tools* (default), *Full access* (also runs commands)
  or *Plan only*.
- **Git checkpoint before and after:** each task is saved as a commit, so you can undo all of Claude's
  changes from Source Control in one click.
- **New chat** starts a fresh conversation. Otherwise Claude remembers the conversation for this project.

**Other Claude apps:** while BlackShark is open, its tools are also available to any Claude app that can
connect to an MCP server. The config is written to `%APPDATA%\blackshark-engine\mcp-config.json`.

---

## 14. Source control (git)

The **Source Control** tab shows changed files (click one to see its diff), a commit box and the history.

- **Commit** saves a snapshot with a message.
- **Discard** (✕ on a file) throws away uncommitted changes to that file.
- In the history you can **revert** a commit (undo it with a new commit) or **restore** a file from an older version.
- Commits Claude made are marked ✦. Checkpoints are greyed out.

Large binary files (models, textures, audio) are tracked with Git LFS when it is installed.

---

## 15. Play, export and publish

- **▶ Play** (Ctrl+P) runs the game in the scene view. **Stop** or Esc returns to editing. Changes made while
  playing are not saved into the scene.
- **Export web** writes a complete static website to `build/web` (index.html, the engine, your scenes,
  scripts and assets) plus a `render.yaml`.
- **Preview in browser** exports and opens the game in your normal browser.

**Publishing:**

- **Render:** push `build/web` (or the project with `render.yaml`) to GitHub and create a Render *Static Site*.
- **itch.io:** zip the contents of `build/web` and upload it as an HTML game.
- **Any static host:** upload `build/web`.

---

## 16. Keyboard shortcuts

| Keys | Action |
|---|---|
| Ctrl+S | Save scene (or the open graph / effect) |
| Ctrl+P | Play / Stop |
| Esc | Stop playing, or close an editor window |
| Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) | Undo / Redo |
| W / E / R | Move / Rotate / Scale tool |
| F | Focus selection (or frame the graph in graph editors) |
| Ctrl+D | Duplicate |
| Delete | Delete selection |
| F2 | Rename selected object |
| Ctrl+A | Select all nodes (graph editors) |

---

## 17. Project files

```
project.json              name, start scene, build title
scenes/*.scene.json       scenes
scripts/*.js              JavaScript scripts
scripts/*.vs.json         visual scripts
scripts/*.bt.json         AI behaviour trees
assets/anim/*.anim.json   anim graphs
assets/vfx/*.vfx.json     particle effects
assets/models|textures|audio, assets/unity/..., assets/unreal/...
CLAUDE.md                 notes Claude reads about this project
build/web/                exported game (not committed)
```

Everything is plain JSON or JavaScript, so you can read, diff and merge it. The exact file formats are in
[FORMAT.md](FORMAT.md).

---

## 18. 2D games

A project is 2D when `project.json` has `"mode": "2d"`. Pick a 2D template on the Home screen, or switch an existing
project with **Scene settings → Project → Mode** (click empty space in the Hierarchy to see Scene settings).

In 2D mode:

- **Scene view:** a flat, orthographic view of the X/Y plane. Right- or middle-drag to pan, scroll to zoom.
  The gizmo moves and scales on X/Y and rotates around Z. Opening a scene frames the main camera's view.
- **Sprites** (**+ Add → Sprite**, or drag a PNG/JPG from Assets into the scene): a flat, unlit picture, or a
  coloured rectangle or circle when there is no image. In the Inspector:
  - **Image**, **Tint/Color**, **Opacity**, **Flip X / Y**.
  - **Layer:** higher layers draw on top (backgrounds negative, characters positive).
  - **Pixels per unit:** a 100 px wide image is 1 unit wide at 100. Scale the object to resize it.
  - **Pixel art:** sharp, unblurred pixels.
  - **Sprite sheet:** set **Columns** and **Rows**; cells are numbered left to right, top to bottom from 0.
    **Animations** are JSON: `{ "run": { "frames": "0-5", "fps": 12, "loop": true } }`. **Play** picks the one that
    starts automatically. **+ Animation from all frames** makes one from the whole sheet.
- **Camera:** set the camera's **Projection** to *Orthographic (2D)*. **Size** is half the visible height in units.
  The scene view shows its 16:9 frame.
- **Physics:** bodies stay on the X/Y plane and only spin around Z. Shapes: box, circle, capsule. A sprite's
  collider matches its size.

Scripts get a sprite helper:

```js
export default {
  update() {
    const x = this.game.input.axis('A', 'D');
    this.rb.setVelocity(x * 6, this.rb.velocity.y, 0);
    if (x) this.sprite.flipX = x < 0;
    this.sprite.play(x ? 'run' : 'idle');           // names from the sprite's animations
  },
};
```

Also: `this.sprite.play('attack', { restart: true })`, `this.sprite.onFinish = (name) => {}` (non-looping),
`this.sprite.current`, `this.sprite.setFrame(3)`, `this.game.cameraSize = 8` (zoom), `this.game.mouseWorld`
and `this.game.screenToWorld(x, y)` (mouse position in the world).

Exported 2D games are the same static web build as 3D games.

---

## 19. AI images and comic dialogue

**Image keys.** Assets → ✨ Generate image… → **Keys…**. Paste a Google Gemini key and/or a fal.ai key. Keys are stored only
on this PC (in the engine's settings folder), never in your project or git. Each image is billed to that account.

**Generate image.** Write what you want, then pick a *kind* (sprite, portrait, background, comic panel, item, tile), a *style*
(comic, manga, ink noir, pixel art, cartoon, painted, visual novel) and an aspect. *Transparent* cuts the character out of a
green background for you. Pick existing images as *references* to keep a character looking the same. The result is saved in
assets/textures/generated with a .prompt.json note next to it, and *Add to scene* puts it in as a sprite.
Claude can do the same with its generate_image tool; ask it for "a portrait of the rival in the same style as hero.png".

**Dialogue.** Assets → + New → Dialogue makes assets/dialogue/intro.dialogue.json: characters, captions, speech bubbles that
point at objects, shouts, thoughts and branching choices that read and change game variables. Start it from any script:

```js
async onTriggerEnter(other) {
  if (other.name !== 'Player') return;
  await this.game.dialogue('assets/dialogue/intro.dialogue.json');
  if (this.game.vars.brave) this.game.sendEvent('startFight');
}
```

The game pauses while the dialogue is open. The format is in docs/FORMAT.md (Dialogue). A comic-style game is mostly
generated background panels (`background` on a node), portraits, and dialogue files.

---

### The dialogue editor

Double-click a `.dialogue.json` file in Assets (or **+ New ▾ → Dialogue**) to open the node editor:

- **Cards** are the steps of the conversation. Each card shows its lines. Click one to write lines on the right:
  pick who speaks, the kind of line (say, shout, whisper, thought, caption box, narrator) and the text.
  **more…** has a mood portrait, a speech bubble above an object, a condition, variables to set, an event and a sound.
- **Wiring:** drag from a card's **then ▶** output onto the next card. A card with **choices** has one output per
  answer, so each answer can lead somewhere different. Drop a wire on empty space to add the next card there.
  Wire into **■ End** to finish. **▶ Start** points at the first card.
- **Branch (if / else)** cards only play when their condition is true (e.g. `coins >= 3`); otherwise they follow **else**.
- **Characters** (left) set each speaker's name, colour, side and portrait.
- **▶ Test** plays the conversation in the game view (right-click a card → *Test from here* to start there);
  the editor comes back when it ends. While it plays, the current card is highlighted.


## 20. Graphics styles and camera shake

Click empty space in the Hierarchy to see **Scene settings**. Under **Graphics**, pick a style:

| Style | Look |
|---|---|
| Toon | Flat toon shading and ink outlines (per object: Toon / Outline). The default. |
| Stylized | Soft studio light, AgX tone mapping, bloom on bright parts, richer colour, a light vignette. |
| Realistic | AAA-style: physical sky with a sun, sky lighting on PBR materials, ambient occlusion, 4K soft shadows, filmic (ACES) tone mapping, subtle bloom, SMAA. Toon materials become PBR and outlines hide. |

Every value under the style (exposure, sun height and direction, bloom, ambient occlusion, anti-aliasing, saturation,
contrast, vignette, shadows, shadow quality) can be changed; **Reset** goes back to the preset. The editor previews the look;
untick *Preview in editor* if your PC struggles. Realistic is the heaviest: use Medium shadows or FXAA on weak laptops.
Scripts can change it while playing: `this.game.graphics = { bloom: false }`.

**Camera shake** (also in Scene settings) is on by default. Call it from a script on hits, landings and explosions:

```js
onCollision(other) { if (other.name === 'Enemy') this.game.shake(0.5, 0.3); }
```

`amount` is how far the camera moves (0.1 small bump, 0.5 big hit), `duration` is in seconds. *Strength* scales every shake,
*Shake on impacts* shakes automatically when physics bodies hit hard, and `this.game.shakeEnabled = false` turns it off
(good for an options menu). Visual scripts have **Camera Shake** and **Set Camera Shake On/Off** nodes.

---

## 21. Input: keyboard, gamepad and touch

Click **🎮 Input** in the toolbar (or *Open input setup…* in Scene settings).

1. **Turn on the control types** your game supports: *Keyboard & mouse*, *Gamepad* (Xbox, PlayStation, Switch pads) and
   *Touch (mobile)*. Each one you turn on gets its own column of bindings, and Gamepad and Touch show their layout on the right.
2. **Load a preset** to start fast: Default, Platformer, Shooter, Twin-stick, Melee, Fighter, Racing, Flight, Runner or Story.
   New projects made from a genre template already have the right preset.
3. **Edit the actions.** An action is a name your scripts use (Jump, Fire, Move). *Button* actions are on/off; *Direction (2D)*
   actions (Move, Look, Aim) give an x/y vector.
   - Keyboard: click **+** and press a key or click a mouse button. Directions have up/down/left/right keys, or *Mouse movement* for look.
   - Gamepad: pick buttons (A, B, X, Y, LB, RB, LT, RT, D-pad, sticks…) or a stick for directions. Connect a pad and press
     buttons to see them light up on the drawing.
   - Touch: a *Button* (with a short label), a *Joystick* (bottom-left), *Drag to look* (right half of the screen) or *Hidden*.
     Pause/Menu buttons go in the top-right corner. Opacity and Size change the whole layout; the phone frame previews it.
4. **Save.** It goes into `project.json` and also into exported games.

Touch controls appear by themselves on phones and tablets. Tick *Always show* to see and test them on your PC in Play mode.

In scripts:

```js
update(dt) {
  const move = this.game.input.vector('Move');          // {x, y}, -1..1, from WASD, stick or joystick
  if (this.game.input.actionPressed('Jump')) this.jump(); // true for one frame
  if (this.game.input.action('Fire')) this.fire();        // held
  if (this.game.input.device === 'gamepad') { /* show pad button hints */ }
  this.game.input.vibrate(0.6, 200);                      // rumble on a gamepad
}
```

Old scripts that read keys (`input.key('Space')`) keep working: a gamepad or touch button also presses the action's first
keyboard key, and the right stick or *Drag to look* moves the "mouse", so mouse-look cameras work on every device.

---

## 22. Troubleshooting

| Problem | Fix |
|---|---|
| Claude panel says "Not signed in" | Click **Sign in to Claude**, finish the login in the terminal, then click **Check again**. |
| Claude panel says Claude Code is not installed | Install Claude Code, then restart BlackShark. |
| A model appears as a pink wireframe box | The file couldn't be loaded. Check the Console for the reason (missing file or unsupported format). |
| A model is huge or tiny | Change its Scale. Models over 30 m are scaled to 0.01 automatically when placed. |
| A model is untextured | Import its textures too, or set them under Materials (Unity/Unreal imports do this automatically). |
| Unreal import fails | Unreal Engine must be installed, and the `.uasset` must be inside the `Content` folder of its Unreal project. See the Console for Unreal's own message. |
| An AI doesn't move | It needs a target it can find (check names and `$keys`). Give it a Dynamic body with Lock rotation, or no body at all. Keep the tree open while playing to see which node fails. |
| An anim graph does nothing | The clip names in its states must match the model's clips (pick the model under *Clips from model*). Check the Console for "uses clip … which this model does not have". |
| A script or graph change doesn't show up | Stop and Play again. Code is loaded when Play starts. |
| An effect is too bright | Use *normal* blending, lower *Opacity start*, or reduce the size or rate. |
