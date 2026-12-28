# Wallpaper Engine's format: where each rule is implemented

Every rule of Wallpaper Engine's scene format the app knows, and the side that implements it.
The split (architecture plan, stage 5):

- **Swift**: whatever does not change while a scene plays. That covers the binary files (`.pkg`,
  `.tex`, `.mdl`) and the names the table is laid out under. Swift also reads the scene's JSON
  files for the player (`WallpaperEngineSceneReading`), keeping keys in order and dropping
  trailing commas; the player is handed those in place of the files as written.
- **The player (JS)**: whatever is worked out while a scene plays. That covers settings, combos,
  curves, bones and scripts. It also covers what scripts need from the format when they make
  layers while playing (`createLayer`): material inheritance and the values a file leaves
  unsaid. When the editor needs one of these, Swift asks the player, or reads the player's own
  table (`Player/defaults.js`), instead of keeping a copy.

A row marked **both** is a rule written twice. No such row is left. Two rules live on both sides
because each side needs them: file names, and the shape of a value. Shared cases in
`Tests/Fixtures/we-format/` hold both sides to one rule, and both sides' tests read them.

Last surveyed: 2026-11-19; completed 2026-11-20 on `WallAero-Engine-v-4.1`.

## Read once (belongs to Swift)

| # | Rule | Swift | Player | Now | Goes to |
|---|------|-------|--------|-----|---------|
| 1 | `.pkg` package: entries, offsets | `WallpaperEnginePackage` | — | Swift | Swift |
| 2 | `.tex` texture: formats, mipmaps, LZ4, DXT, sprite frames, embedded video | `WallpaperEngineTexture` | reads what files.json says (`pictures`, `frames`, `video`) | Swift | Swift |
| 3 | `.mdl` puppet and model: corners, bones, weights, animations, IK, blend shapes | `WallpaperEnginePuppet`, `WallpaperEnginePuppetRig.mdl` | plays the numbers handed over | Swift | Swift |
| 4 | File names: Windows case, `\` as `/`, composed accents | `WallpaperEngineScene.key` (once; the document and the package call it): the table is laid out under these names | `key()` in `values.js`, for names that arrive while playing (scripts' `createLayer`, workshop paths) | both, by need: held to one rule by `Tests/Fixtures/we-format/names.json`, which both sides' tests read | — |
| 5 | A value's shape: plain, or `{value, user, animation, script}`; `user` as a name or `{name, condition}`; a dictionary naming a setting is one even without a value | reads and edits the value as written (`JSONValue.plain`, `.replacingPlain`, `.setting`, used by the editor and `settingNames`) | `plain()` in `values.js`: the value in play, the wallpaper's setting put in | both, by need (the editor edits what is written, the player plays it): held to one reading by `Tests/Fixtures/we-format/values.json` | — |
| 6 | Object defaults: scale 1, angles 0, alpha 1, color 1, visible, parallax, brightness, blend mode, alignment; texts, sounds and lights | reads the player's table (`WallpaperEngineDefaults.object`); the inspector shows an unsaid value from it, an unsaid place from the player's description | the table `Player/defaults.js` (`object`, `text`, `sound`, `light`), used by `pictures.js`, `texts.js`, `sounds.js`, `models.js`, `editor.js`, `player-api.js` | one table | — (the player needs it while playing: scripts make layers with `createLayer`). Left in code: where a missing `size` means the picture's own size, and `origin` (the scene's middle unless held or in 3D) |
| 7 | Particle defaults: emitters, initializers and operators by name, remapping, collisions, the system | reads the player's table (`WallpaperEngineDefaults.particle`); a new part still starts with the editor's own values | the table `Player/defaults.js` (`particles`), used by `particles.js` | one table | — |
| 7a | The scene's own values (`general`: bloom, parallax, shake, wind, gravity, clear color, ambient and sky light, near and far), lights, and the materials of lit pictures and of models | reads the player's table (`WallpaperEngineDefaults.general`, `.object`, `table["lit"]`); the inspector shows unsaid values from it | the table `Player/defaults.js` (`general`, `light`, `lit`, `material`) | one table | — **Open:** an unsaid ambient light is 0.2 for lit pictures and 0 for models; Wallpaper Engine's own editor writes 0.3 into new scenes; which one Wallpaper Engine takes when nothing is written is to be found against Wallpaper Engine. |
| 8 | Material inheritance: model → material → `passes[0]`; textures by slot (instance, then `usertextures`, then own); `blending`, `depthtest`; a model part's look (culling, depth, blending, metal, roughness, lighting, fog) | edits what the scene writes in a slot (`effectTexture`, `setEffectTexture`); resolves nothing | `materialPass` in `play.js`, used by `building.js`, `pictures.js`, `models.js`, `particles.js`, `player-api.js`; a model part's look once (`partLook` in `models.js`) | Player | Player: layers that scripts make while playing need it |
| 9 | Effect inheritance: effect file → passes → each pass's material (`materialPass`); scene pass overrides `combos`, `constantshadervalues`, `textures`, `usertextures`; `fbos`; `bind`; `command: copy` | edits the scene's overrides (`setEffectCombo`, `setEffectTexture`, effect values); resolves nothing | built for drawing in `pictures.js` (`buildEffects`), described for the editor in `player-api.js` (`describeEffect`) from the same `materialPass` | Player | Player |
| 10 | Scene size: `general.orthogonalprojection`, else the first picture's size (its frame, its texture, twice its origin), else 1920×1080; 3D scenes 1920 wide | keeps what the scene says (`WallpaperEngineDocument.writtenSize`); for a scene that does not say, the editor takes the size the player worked out (`EngineEditorModel.sceneSize`) | `building.js` | Player | Player: it needs the textures and the window, as it plays |
| 11 | Lights counted into `general.lightconfig` | `WallpaperEngineDocument+Objects` | — | Swift | Swift |
| 12 | Settings a scene uses: `user` names, names in scripts | `WallpaperEngineScene.settingNames` | — | Swift | Swift |
| 13 | What is left out (models that cannot be read, puppets without bones) | `WallpaperEngineScene.leftOut` | — | Swift | Swift |
| 14 | Shader annotations: a uniform's JSON comment (`material`, `default`, `combo`, `require`, `options`), default texture of a slot | — | `glsl.js` `annotations`, `effects.js` | Player | Player for now; stage 8 (one shader translator) |
| 15 | An effect described for the editor: values, switches, masks | — | `player-api.js` `describeEffect` | Player | stays with 14 |

## Worked out while playing (belongs to the player)

| # | Rule | Swift | Player | Now | Goes to |
|---|------|-------|--------|-----|---------|
| 16 | Timeline curve: keys, handles, `magic`, modes loop/mirror/single, `wraploop`, `relative` | asks the player's `curves.js` (`WallpaperEngineCurves`, its own `JSContext`); keeps only how handles are drawn and edited (`reach`, `workOutMagicHandles`) | `curves.js` `curveOf` | Player | Player |
| 17 | Bones: hierarchy to world transforms, skinning of the corners | asks the player (`bones` query) after holding the bones where the editor has them (`holdPuppet`); keeps the editor's own keys and how they ease, baked into the `.mdl` | `puppets.js` | Player | Player |
| 18 | A value bound to a setting with a choice: `user.condition` equals the setting | writes it (`EngineUserProperties`) | `values.js` | Player | Player |
| 19 | Shader combos and `#if` | — | `glsl.js` | Player | Player (stage 8) |
| 20 | Scripts: their API, expressions, declared properties | reads what the player found (`WallpaperEngineScriptSetting`) | `scene-scripts.js`, `script-math.js`, `scripts.js` | Player | Player |
| 21 | Audio response, pointer, parallax, camera paths, fog | — | `hearing.js`, `mouse.js`, `pointer-moves.js`, `camera.js`, `models.js` | Player | Player |
| 22 | Particle emission, control points, initializers, operators and children | reads the shared defaults for the inspector | `particles.js`, `noise.js` | Player | Player |
| 23 | Click propagation through solid layers | — | `pictures.js`, `scene-scripts.js` | Player | Player |

### Checking scene playback and export

`node --test Tests/PlayerTests/*.test.js` runs the particle simulation with a fixed random
source and no GPU. The reference values in `particles.test.js` come from Wallpaper Engine
2.8.42. A test material encoded particle attributes in pixel colors. Separate columns held
different ages, measured using rotation at one radian per second. The shader sees half the
size specified by `sizerandom`. Both remap operators use this smaller unit. Age-based
operators read the age before the step and the shader sees the updated position.

For the reverse direction, run `WALLAERO_EFFECT_DEMO="$PWD/.build/we-effects" swift test --filter WallpaperEngineEffectDemo`.
The test recreates that directory. Open the resulting `project/project.json` in Wallpaper
Engine. The first tile of the second row should have a blurred white stripe. Its first
pass writes clip-space corners into the temporary buffer. The vertical pass applies the
layer transform. The folder and ZIP exporters both migrate the original blur vertex shader
in the copy. The editor keeps any shader the author has modified.

## Not a scene rule

| # | Rule | Swift | Player | Note |
|---|------|-------|--------|------|
| 22 | When a setting is shown in the settings window: `project.json` `condition`, an Angular expression | `WallpaperEngineCondition` | — | The plan proposed making this a wrapper over the player. The player never evaluates it, because it only decides what the settings window shows. So it has one implementation and stays in Swift. |

## How it was done

1. Shared cases first: `Tests/Fixtures/we-format/<rule>.json` (curves, names, values). Both
   implementations passed the same file before the second one was removed.
2. Runtime rows (16, 17): the editor calls the player's code (`WallpaperEngineCurves`, the
   `bones` query), and the Swift copy went.
3. Defaults (6, 7, 7a): one table in the player that the app reads.
4. Scene size (10): the editor asks the player.
5. Inheritance (8, 9): one `materialPass` in the player, used everywhere.
6. Every step was checked with `scripts/compare.sh`: no picture changed.
