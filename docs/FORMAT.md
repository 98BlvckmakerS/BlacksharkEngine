# Project format

A project is a folder:

```
project.json              { name, startScene, mode ("3d" or "2d"), build: { title } }
scenes/*.scene.json       scenes
scripts/*.js              object scripts
scripts/*.vs.json         visual scripts (node graphs), attached like scripts
scripts/*.bt.json         AI behaviour trees, attached like scripts
assets/anim/*.anim.json   anim graphs (animation state machines) for models
assets/vfx/*.vfx.json     particle effects
assets/models|textures|audio
ui/                       reserved for the UI builder
CLAUDE.md                 notes Claude reads when working on the project
.blackshark/                   editor state (git-ignored)
build/web/                exported game (git-ignored)
```

## Scene file

```json
{
  "format": "blackshark-scene", "version": 1, "name": "main",
  "settings": { "background": "#9fd3f0", "ambientColor": "#ffffff", "ambientIntensity": 1.2,
                "gravity": -9.81, "mainCamera": "o_camera", "fog": false, "fogNear": 30, "fogFar": 120,
                "graphics": { "style": "realistic", "bloom": true }, "cameraShake": { "enabled": true, "strength": 1, "onImpact": false } },
  "objects": [ ...objects ]
}
```

### Graphics and camera shake

`settings.graphics.style` picks a look: `toon` (flat toon shading and ink outlines, the default), `stylized` (AgX tone mapping,
soft studio light, bloom, richer colour, vignette) or `realistic` (ACES filmic, physical sky with sun, sky lighting on PBR materials,
ambient occlusion, 4K soft shadows, subtle bloom, SMAA; toon materials become PBR and outlines hide). Any of these fields overrides the
preset (defaults in `runtime/graphics.js`, `STYLE_PRESETS`): `toneMapping` (none, aces, agx, neutral, cineon, linear), `exposure`, `sky`,
`sunElevation`, `sunAzimuth`, `turbidity`, `rayleigh`, `environment` (none, room, sky), `envIntensity`, `ambientScale`, `bloom`,
`bloomStrength`, `bloomThreshold`, `bloomRadius`, `ao`, `aoIntensity`, `antialias` (msaa, smaa, fxaa, none), `saturation`, `contrast`,
`vignette`, `shadows` (soft, hard, off), `shadowSize` (1024, 2048, 4096), `materials` (as-is, standard).

`settings.cameraShake`: `enabled` (default true), `strength` (multiplier), `onImpact` (shake when bodies hit faster than
`impactThreshold` m/s). Scripts: `this.game.shake(amount, duration, frequency)`, `this.game.shakeEnabled`, `this.game.shakeStrength`.

## Object

```json
{
  "id": "o_ab12cd34", "name": "Player", "type": "capsule", "parent": null, "visible": true,
  "transform": { "position": [0, 1, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
  "props": { "color": "#f2c14e", "toon": true, "outline": true, "castShadow": true, "receiveShadow": true },
  "physics": { "body": "dynamic", "shape": "auto", "mass": 1, "friction": 0.6, "restitution": 0.1,
               "lockRotation": true, "sensor": false },
  "scripts": [ { "src": "scripts/player.js", "params": { "speed": 6 } } ],
  "animation": { "clip": "Run", "autoplay": true, "loop": true }
}
```

Types: `sprite box sphere cylinder capsule cone plane model light camera empty vfx`.
Rotations are degrees. y is up. Units are metres.

- `sprite` props (2D): `image` (png/jpg/webp path, or empty for a coloured shape), `color` (tint), `shape` (`rect`, `circle`;
  only without an image), `pixelsPerUnit` (default 100), `pixelArt`, `flipX`, `flipY`, `opacity`, `layer` (draw order, higher on top),
  `columns`, `rows` (sprite sheet grid; cells numbered left to right, top to bottom), `frame` (still frame),
  `animations` (`{ "run": { "frames": "0-5" | [0,1,2], "fps": 10, "loop": true } }`).
  Size is the image cell size / pixelsPerUnit (1 × 1 without an image); scale the object to resize.
  `animation`: `{ "clip": "run", "autoplay": true }` picks the animation that starts.
- `props.look` swaps a primitive for a built-in detailed model, keeping its colour, physics and scripts:
  `capsule` → `mannequin` (a 2 m humanoid, feet at the bottom of the capsule, faces +Z, animates itself);
  `empty` → `car`, `plane`, `rifle`, `pistol`, `sword`. `""` keeps the plain shape.
  Named parts: car `Wheel 1`-`Wheel 4`, plane `Propeller`, guns `Muzzle`, sword `Tip`.
- `props.hold: "right" | "left"` on a child of a mannequin puts it in that hand. The mannequin takes a pose for it
  (sword, pistol, rifle, or any other item).
- A mannequin's rig is `object.userData.rig` (`this.object.userData.rig` in a script): it walks, runs and jumps from
  how fast the object moves. `rig.trigger(name, seconds?)` plays `attack` `punch` `kick` `hit` `wave` `cheer`;
  `rig.aiming = true` raises a held gun; `rig.socket('right')` is the hand group to parent things to.
- `camera` props: `projection: "orthographic"` with `size` (half the visible height in units) for 2D.

### 2D mode

`"mode": "2d"` in project.json: the editor shows an orthographic X/Y view, and physics bodies stay on the X/Y plane
(rotation only around Z). Put objects on z = 0 and order them with `props.layer`.

- `model` props: `model` (path to .fbx/.glb/.gltf/.obj), `toon`, `outline`, `outlineWidth`, `tint` + `color`,
  `animationFiles` (extra FBX/glTF files whose clips are added, e.g. Mixamo animations),
  `materials` (`{ "<material name>" or "*": { "map": "assets/x.tga", "color": "#hex" } }`).
  The Unity and Unreal importers write `<model>.materials.json` next to each model; the editor applies it when the model is placed.
- `model` animation: `{ "clip": "Run", "autoplay": true, "loop": true }`, or `{ "graph": "assets/anim/hero.anim.json" }` to let an anim graph choose clips.
- `vfx` props: `effect` (path to a `.vfx.json`), `autoplay`. Scale the object to scale the effect.

## Importing from other engines

- **Unity:** `.unitypackage` files, or a Unity project / `Assets` folder (Import Unity folder…). Models, textures and audio are copied to `assets/unity/<name>/`, and `.mat` files are read so textures go on the right materials. Prefabs, scenes and C# scripts are not converted.
- **Unreal:** `.uasset` meshes, skeletal meshes, animations, textures and sounds inside an Unreal project's `Content` folder. BlackShark starts the matching Unreal Editor installed on the PC (in the background) to export them as FBX/TGA/WAV into `assets/unreal/<project>/`. Blueprints, levels and materials graphs are not converted.
- `light` props: `kind` (directional, point, spot, hemisphere, ambient), `color`, `intensity`, `castShadow`, `distance`, `angle`.
- `camera` props: `fov`, `near`, `far` (or `projection: "orthographic"` + `size`, see above).
- `physics.body`: `none`, `static`, `dynamic`, `kinematic`. Sensors fire `onTriggerEnter` / `onTriggerExit`.

## Visual scripts (`*.vs.json`)

Node graphs like Unreal Blueprints. Attach to an object like a `.js` script; `variables` become per-object params.

```json
{ "format": "blackshark-visual-script", "version": 1,
  "variables": [{ "name": "speed", "type": "number", "value": 90 }],
  "nodes": [{ "id": "n1", "type": "event.update", "x": 40, "y": 40 },
            { "id": "n2", "type": "obj.rotate", "x": 300, "y": 40, "values": { "degrees": [0, 45, 0] } }],
  "links": [{ "from": ["n1", "then"], "to": ["n2", "in"] }] }
```

White exec pins run actions in order (events output `then`, actions take `in`). Coloured data pins pass values;
an unlinked input uses `values[pin]`. `target` inputs default to the object itself, or name another object.
The node list lives in `runtime/visual-script.js` (`NODES`); Claude can ask for it with the `get_graph_schema` tool.

## Behaviour trees (`*.bt.json`)

AI like Unreal behaviour trees. Attach to an NPC like a script. Ticked every frame from the `root` node.

```json
{ "format": "blackshark-behaviour-tree", "version": 1,
  "blackboard": [{ "name": "target", "type": "string", "value": "Player" }],
  "nodes": [{ "id": "r", "type": "root", "children": ["s"] },
            { "id": "s", "type": "sequence", "children": ["a", "b"] },
            { "id": "a", "type": "inRange", "values": { "target": "$target", "distance": 8 } },
            { "id": "b", "type": "chase", "values": { "target": "$target", "speed": 3.5 } }] }
```

Composites (selector, sequence, parallel, random), decorators (inverter, repeat, retry, cooldown, timeLimit, guard),
conditions (checkBlackboard, inRange, canSee, chance) and actions (wait, moveTo, chase, flee, wander, patrol, lookAt,
findTarget, playAnim, setAnimParam, setBlackboard, stop, sendEvent, spawnVfx, playSound, log, destroySelf).
Children run in `children` order (left to right in the editor). Targets: object name, `$blackboardKey` or `x,y,z`.
The blackboard is `object.userData.blackboard`, readable from scripts. Movement drives a Dynamic body if there is one.

## Anim graphs (`*.anim.json`)

Animation state machines like Unity's Animator. Use on a model with `animation.graph`.

```json
{ "format": "blackshark-anim-graph", "version": 1,
  "params": [{ "name": "speed", "type": "float", "value": 0 }, { "name": "jump", "type": "trigger" }],
  "entry": "idle",
  "states": [{ "id": "idle", "name": "Idle", "clip": "Idle", "loop": true },
             { "id": "move", "name": "Move", "kind": "blend", "param": "speed", "clips": [{ "clip": "Walk", "at": 1.5 }, { "clip": "Run", "at": 6 }] }],
  "transitions": [{ "from": "idle", "to": "move", "fade": 0.2, "conditions": [{ "param": "speed", "op": ">", "value": 0.1 }] },
                  { "from": "any", "to": "idle", "conditions": [{ "param": "jump", "op": "set" }], "exitTime": null }] }
```

Scripts drive it with `this.anim.set('speed', 4)`, `this.anim.trigger('jump')`; `this.anim.current` is the state name.
Condition ops: `> < >= <= == !=` (floats), `true false` (bools), `set` (triggers, consumed when used). `exitTime` (0 to 1) waits for the clip.

## VFX (`*.vfx.json`)

```json
{ "format": "blackshark-vfx", "version": 1, "duration": 2, "loop": true, "emitters": [ { ...emitter } ] }
```

Emitter fields (defaults in `runtime/vfx.js`, `EMITTER_DEFAULTS`): `rate`, `bursts` `[{time, count}]`, `maxParticles`, `delay`,
`lifetime` `[min,max]`, `speed` `[min,max]`, `shape` (point, sphere, hemisphere, cone, circle, ring, box), `radius`, `angle`, `box`,
`direction`, `gravity`, `drag`, `noise`, `size` `[start,end]`, `sizeRandom`, `colorStart`, `colorEnd`, `palette`, `alphaStart`,
`alphaEnd`, `fadeIn`, `texture` (soft, spark, smoke, star, ring, square, streak, flare, or an image path), `blending`
(additive or normal), `spin`, `randomRotation`, `worldSpace`. Presets: fire, smoke, sparks, explosion, magic, heal,
coinSparkle, dust, rain, snow, confetti. From scripts: `this.game.vfx('assets/vfx/explosion.vfx.json', { position })`.

**Layers** (`"layers": [ ... ]`, defaults in `runtime/vfx-layers.js`) are shader shapes that make ability effects look
AAA. Every layer has `type`, `name`, `delay`, `life`, `position`, `rotation`, `randomRotation`, `spin`, `scale` `[start,end]`,
`ease` (out, linear, in, inout, punch), `color` (core), `color2` (glow), `intensity` (above 1 blooms), `opacity`, `fadeIn`,
`fadeOut`, `blending`, `noise`, `noiseScale`, `scroll`. Types and their own fields:

| type | fields |
|---|---|
| `slash` | `radius`, `width`, `arc` (degrees), `tail`, `sweep` (part of life the swing takes) |
| `ring` | `radius`, `width` (expand it with `scale: [0.2, 4]`) |
| `circle` | `radius`, `sides` (star polygon), `runes`, `reveal` (part of life to draw itself) |
| `beam` | `radius`, `length`, `grow`, `sharpness` (fires along +Z) |
| `pillar` | `radius`, `height` |
| `sphere` | `radius`, `rim`, `hemisphere` |
| `swirl` | `radius`, `radiusTop`, `height`, `twist` |
| `flash` | `size`, `spikes`, `sharpness`, `core` (faces the camera) |
| `lightning` | `to` `[x,y,z]`, `width`, `jag`, `segments`, `branches`, `bolts`, `rate` |
| `trail` | `width`, `points`, `axis` (follows the effect while it moves) |
| `light` | `range` (a real point light; `color2` + `intensity`) |
| `shake` | `amount` (camera shake when it starts) |

Ability presets: slash, fireSlash, impact, shockwave, lightningStrike, beam, magicCircle, healPillar, aura, energyOrb,
portal, tornado, teleport, weaponTrail (and explosion now has layers too). Use one by name without a file:
`this.game.vfx('shockwave', { position })`; options `rotation` `[x,y,z]°`, `lookAt` (aims +Z, for beams), `scale`, `parent`, `loop`.


See `app/lib/templates.js` (`SCRIPT_API`) for the script API.

## Dialogue (`*.dialogue.json`)

Comic / visual-novel conversations. Put them in `assets/dialogue/` and start one from a script with
`const r = await this.game.dialogue('assets/dialogue/intro.dialogue.json')` (resolves `{ end, vars, path }` when it closes).

```json
{ "format": "blackshark-dialogue", "version": 1,
  "characters": { "hero": { "name": "HERO", "color": "#f2c14e", "side": "left", "portrait": "assets/textures/generated/hero.png",
                            "portraits": { "angry": "assets/textures/generated/hero-angry.png" } } },
  "start": "intro",
  "nodes": {
    "intro": { "background": "assets/textures/generated/alley.png",
      "lines": [ { "caption": "LAGOS. 3 AM." },
                 { "who": "hero", "text": "I have {coins} coins.", "at": "Player" },
                 { "who": "hero", "shout": "MOVE!", "mood": "angry" } ],
      "choices": [ { "text": "Pay (3)", "if": "coins >= 3", "set": { "coins": "-3" }, "goto": "paid" },
                   { "text": "Run", "goto": "end" } ] },
    "paid": { "lines": ["Thanks."], "event": "paidOff", "next": "end" } } }
```

- Line types: `text` (say), `shout`, `whisper`, `thought`, `caption` (yellow box, top left), `narrate`. A plain string is a narration line.
- `at`: an object name. The line shows as a speech bubble above that object instead of the bottom panel. `offset` = world units above its top (0.3).
- Line extras: `portrait` or `mood` (picks `characters.x.portraits[mood]`), `side` (left / right), `color`, `sound`, `speed` (letters per second),
  `auto` (seconds to wait after typing, then it advances itself), `background`, `if`, `set`, `event` (+ `eventData`).
- Node fields: `lines`, `choices`, `next` (a node id or "end"), `if` + `else` (skip the node), `set`, `event` (+ `eventData`),
  `background` (a full-screen image, for comic panels).
- Conditions: `"key"`, `"!key"`, `"key op value"` with ==, !=, >=, <=, >, <. Variables are `this.game.vars`, shared with scripts.
  In `set`, string values like `"+1"` / `"-3"` add to the current number.
- `{key}` in text is replaced with the variable's value. Events reach every script's `onEvent(name, data)`.
- `layout` (optional) holds the dialogue editor's card positions (`{ "intro": { "x": 380, "y": 40 } }`); the game ignores it.
- Controls: click, Space, Enter or E advance (the first press finishes the typewriter); 1-9, or W/S/arrows then Enter, pick a choice;
  Esc skips the dialogue when it was started with `{ skippable: true }`.
- Options: `this.game.dialogue(src, { node, pause: true, speed: 45, skippable })`. While a pausing dialogue is open, scripts and
  physics wait. `this.game.dialogueActive` is true while one is open.

## Input (`project.json` → `input`)

```json
"input": {
  "devices": { "keyboard": true, "gamepad": true, "touch": true },
  "touch": { "opacity": 0.55, "size": 1, "alwaysShow": false },
  "preset": "platformer",
  "actions": [
    { "name": "Move", "type": "axis2", "keyboard": { "up": ["KeyW"], "down": ["KeyS"], "left": ["KeyA"], "right": ["KeyD"] }, "gamepad": "left", "touch": { "control": "joystick" } },
    { "name": "Look", "type": "axis2", "keyboard": { "mouse": true }, "gamepad": "right", "touch": { "control": "look" } },
    { "name": "Jump", "type": "button", "keyboard": ["Space"], "gamepad": ["A"], "touch": { "control": "button", "label": "JUMP" } }
  ]
}
```

- `type`: `button` or `axis2` (x/y vector).
- `keyboard`: key codes (`KeyW`, `Space`, `ShiftLeft`, `Mouse0` = left click, `Mouse2` = right click); for `axis2` an
  `{up, down, left, right}` set or `{ "mouse": true }`.
- `gamepad`: button names `A B X Y LB RB LT RT Back Start LS RS Up Down Left Right Home` (Xbox names), or `left`, `right`, `dpad` for `axis2`.
- `touch.control`: `button`, `joystick`, `look` or `none`; optional `label`, `slot` (0-6 around the main button), `corner` (top-right).
- Missing `input` means the Default preset. Scripts: `input.action(name)`, `actionPressed`, `actionReleased`, `vector(name)`, `device`, `vibrate(strength, ms)`.
