# Project format

A project is a folder:

```
project.json              { name, startScene, mode, build: { title } }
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
                "gravity": -9.81, "mainCamera": "o_camera", "fog": false, "fogNear": 30, "fogFar": 120 },
  "objects": [ ...objects ]
}
```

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

Types: `box sphere cylinder capsule cone plane model light camera empty vfx`.
Rotations are degrees. y is up. Units are metres.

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
- `camera` props: `fov`, `near`, `far`.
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

See `app/lib/templates.js` (`SCRIPT_API`) for the script API.
