# Project format

A project is a folder:

```
project.json              { name, startScene, mode, build: { title } }
scenes/*.scene.json       scenes
scripts/*.js              object scripts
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

Types: `box sphere cylinder capsule cone plane model light camera empty`.
Rotations are degrees. y is up. Units are metres.

- `model` props: `model` (path to .fbx/.glb/.gltf/.obj), `toon`, `outline`, `outlineWidth`, `tint` + `color`,
  `animationFiles` (extra FBX/glTF files whose clips are added, e.g. Mixamo animations),
  `materials` (`{ "<material name>" or "*": { "map": "assets/x.tga", "color": "#hex" } }`).
  The Unity and Unreal importers write `<model>.materials.json` next to each model; the editor applies it when the model is placed.

## Importing from other engines

- **Unity:** `.unitypackage` files, or a Unity project / `Assets` folder (Import Unity folder…). Models, textures and audio are copied to `assets/unity/<name>/`, and `.mat` files are read so textures go on the right materials. Prefabs, scenes and C# scripts are not converted.
- **Unreal:** `.uasset` meshes, skeletal meshes, animations, textures and sounds inside an Unreal project's `Content` folder. BlackShark starts the matching Unreal Editor installed on the PC (in the background) to export them as FBX/TGA/WAV into `assets/unreal/<project>/`. Blueprints, levels and materials graphs are not converted.
- `light` props: `kind` (directional, point, spot, hemisphere, ambient), `color`, `intensity`, `castShadow`, `distance`, `angle`.
- `camera` props: `fov`, `near`, `far`.
- `physics.body`: `none`, `static`, `dynamic`, `kinematic`. Sensors fire `onTriggerEnter` / `onTriggerExit`.

See `app/lib/templates.js` (`SCRIPT_API`) for the script API.
