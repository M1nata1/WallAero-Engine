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
| 24 | HDR and bloom | reads and edits the scene's HDR and standard bloom values separately | `targets.js`, `size.js`, `glow.js`, `drawing.js` | Player | Player |

### Checking scene playback and export

`node --test Tests/PlayerTests/*.test.js` runs the particle simulation with a fixed random
source and no GPU. The reference values in `particles.test.js` come from Wallpaper Engine
2.8.42. A test material encoded particle attributes in pixel colors. Separate columns held
different ages, measured using rotation at one radian per second. The shader sees half the
size specified by `sizerandom`. Both remap operators use this smaller unit. The
shader sees the updated position.

The high-resolution probe splits the rotation clock across two cells. The
second stores the remainder after rounding the age down to a multiple of
1/256 s. Recover the multiple from the difference between the two readings.
With 320 columns per band, a 3.1 s lifetime gives about 9.7 ms per column.
Frames that share a column may still be indistinguishable.

### Particle remaps

`remapinitialvalue` divides by the input range directly. The running
`remapvalue` operator uses the float32 reciprocal estimate described below.
For equal input bounds the running operator uses a span of 2⁻²³. It clips
the normalized input when flag 1 is set and clips the mapped output when
flag 2 is set. The latter happens before adding, multiplying or replacing.
Component selectors such as `sum` reduce vectors only. The speed of
(3, −4, 12) is a scalar of 13 even with `sum` selected, while summing
the velocity components gives 11.

The sine transform uses a cosine-shaped ramp. In the Windows 2.8.42
probes the name `cosine` gave the same linear result as `none`. With input
clamping off, negative phases of `saw` and `square` are one unit higher
in the initializer than in the running operator at the same phase.

For `simplexnoise` and `fbmnoise`, the initializer samples the same 1D
noise field for every particle and component. At input 0.25 and scale 1,
the normalized output is 0.799702 for simplex and 0.718166 for four-octave
fBm. Each successive octave doubles the frequency and halves the weight.
Divide the sum by the total weight before mapping from [−1, 1] to [0, 1].

The running operator samples 2D simplex noise at (scaled input, 0).
At equal inputs, scalar outputs follow the X component. Y and Z vary
independently. WallAero approximates this with a lattice hash, a stable
birth seed per axis and consecutive seeds across octaves. In WE 2.8.42
the slopes of the first two octaves near the origin had a correlation
of about −0.62. Compare distributions and correlations across particles.
Individual random draws are not synchronized between players.

A negative result for `speed` reverses the velocity. The running operator
rounds the squared length, new speed, multiplier and updated components to
float32. Small differences near zero can change the direction on later
frames, especially when repeatedly adding a value that changes with age.

### Particle timing and forces

Lifetime ramps, operator blend windows and `lifetimefraction` start at zero
on the birth frame. Sum the subsequent frame intervals through the current
frame, scaling each interval by the instance `rate` before dividing the sum by
the lifetime. The `speed` override leaves this clock unchanged. Check expiry
on this clock before running the operators. A particle born during a long
frame can still be alive when its accumulated motion time exceeds its lifetime.
Explicit deletion on contact triggers the death event on the next step.

For lifetime ramps, multiply by the estimated reciprocal of lifetime, then
by the estimated reciprocal of the ramp duration after subtracting the start.
For a fade-out, measure backwards from the end. With a 2.4 s lifetime and
intervals of 36.332, 40.666 and 37.572 ms, the third frame uses 78.238 ms.
A 0–1 opacity ramp gives 0.032593 with the two estimates. Equal positive
`blendinstart` and `blendinend` still allow partial strength over the last
0.0001 of the lifetime fraction leading up to the endpoint.

For `reducemovementnearcontrolpoint`, interpolate the reduction over the
signed interval from `distanceinner` to `distanceouter`. Exactly at the
control point, use the outer reduction. Elsewhere, the following float32
estimates match the Windows probes, including very narrow transitions.

- Multiply the squared distance by its estimated reciprocal square root.
  Use the midpoint of the bin selected by the top 10 fraction bits of the
  squared distance and round the reciprocal square root to 12 fraction bits.
- Subtract the inner radius and multiply by the estimated reciprocal of
  the signed span. For this reciprocal use 11 input and 12 output fraction
  bits. Equal radii use a multiplier of exactly +1. Clamp the result to [0, 1].

With radii 20 and 20.5 the outer boundary has an estimated distance of
20.497576 and a span multiplier of 1.999512. For inner and outer reductions
of 5 and 0, an initial speed of 100 drops to 99.9107 after 35.171 ms even
if the particle stays at that boundary.

Multiply the reduction by the full scaled frame duration, clamp to [0, 1],
then multiply by the operator blend weight. Remove this fraction of all
three velocity components.

Both `vortex` and `vortex_v2` use the same signed radial interpolation and
estimated reciprocal square root for the tangential force. For a cylindrical
vortex use the distance to the axis. Only `vortex_v2` applies the blend window.
`capvelocity` also uses the reciprocal square root of squared speed, including
at the limit. At a limit of 50, a speed of 50.01 becomes approximately 50.0017
and then 49.9934 on consecutive frames.

`controlpointattract` takes the square root first and estimates its reciprocal
for the direction. Skip zero distance and distances at or beyond the threshold.
Scale the impulse by the linear falloff, force interval and instance speed.
Limit a positive impulse to the remaining distance before applying the blend
weight. Repulsion retains its full negative impulse.

For `turbulentvelocityrandom`, rotate `forward` around the normalized `right` axis
(default Z). With a speed of 100, forward Y, offset 1 and scale 0, the shader
reports velocity (-84.147, 54.030, 0). Explicit right X gives (0, 54.030, 84.147).
The component parallel to the axis stays fixed. A zero axis contributes no
velocity in WallAero to avoid propagating invalid coordinates. Sample 1D noise at
`(system.age + phase * rate) * timescale` where system age already includes rate.
For size and opacity oscillations, use particle age before the step. The speed
override changes the frequency of position oscillation alone.

For position oscillation, replay the recorded frame intervals in chronological order.
The oscillator begins one birth frame before time zero. Its frequency follows the speed
override. On frames longer than 25 ms, drag, turbulence, attraction and both vortices
use `0.025 * (40 * seconds)^0.3` before the rate override. Gravity and elapsed time use
the full frame. Turbulence samples one phase displacement per particle in the range
from zero to `max(0, phasemax - phasemin)`. The two-point distance operator clamps
the projection along the segment and preserves displacement perpendicular to it.

To check sprite orientation, use a 256 × 256 texture with red increasing to the
right, green increasing downwards and blue at 255. Set the lifetime long enough to
keep a single burst alive. For a size of 272, the unrotated square covers 136 × 136
pixels at 1:1. Rotating by one radian around X gives 136 × 74, and rotating around
Y gives 74 × 136. Rotation around all three axes applies Z, X, then Y in local
coordinates. The two projected texture directions also distinguish a reversed
sprite from one that merely shrank.

The sprite renderer's first flag compensates for layer roll. A fixed sprite uses
its axis as the plane normal. An upright sprite without this flag keeps the given
direction as its up vector. The flat and perspective renderers share the same
local basis and angular motion. A system with both `sprite` and `spritetrail`
draws them in file order using the same particles. To expose both draws, use a
trail shorter than the sprite and compare both orders. For a flat scene, a trail
moving along Z as well as X or Y matches a camera 2000 units in front of the centre.

For a lit sprite, try a solid texture with RGB (200, 160, 120) and an ambient
color of (0.12, 0.25, 0.4). With no direct lights the expected RGB is (24, 40, 48)
in both projections. Generic particles use the ambient color alone for indirect
lighting. The model and particle shaders share the light positions, distance
attenuation, projected shadows and fog. A tube runs from the light origin to the
transformed local control point. In the Windows reference a tube with its origin at
(640, 400, 260) and a control point of (180, 0, 0) illuminated the area to the right
of the origin more strongly than the area to its left.

Without a normal map a lit particle receives light on both sides. A mapped sprite
uses its material's `DOUBLESIDEDLIGHTING` setting. Imported RGBA maps store the
normal's horizontal and vertical components in alpha and green, with the refraction
mask in red. For RG88 read green and red instead. Rotate a sprite over a coordinate
ramp to check the sign of the offset. Refraction uses the color behind the whole
particle draw, sampled after resolving its screen-space tangents. The shader applies
overbright after refraction. Distance and height fog also reduce particle alpha.

`MetalPlaybackTests` checks the ambient result, refraction over a clear color,
backlighting, the start of a tube and alpha at full fog density. Its single-particle
fixtures run the system briefly before taking the first snapshot to include the burst.

For a rope, use a texture with red increasing across its width and green along its
length. With a velocity of 500 units per second, a two-second lifetime and emission
rates of 2, 2.5, 3.25, 5, 10 and 20, the green ramp covers approximately 500, 600,
692, 800, 900 and 950 units. A continuous emitter offsets the ramp by its fractional
emission interval. While the rope fills, it spans the available particles. Interpolate
the texture coordinates with the same smooth step as the curve between particles.

For `ropetrail`, the renderer keeps a separate history per particle in 2D and 3D.
In the Windows reference a one-second trail with no `segments` setting matched four
segments. Samples start at birth and advance at most once per frame. The head moves
between samples. Its fractional interval scrolls the texture once the history fills.
The player limits extra subdivisions on dense systems to bound the generated geometry.
The tests capture the actual buffers passed to the flat and perspective shaders.

SceneScript startup in Wallpaper Engine 2.8.42 runs all `init` callbacks, then
`mediaStatusChanged`, then `applyUserProperties`, then the first `update`. A text
layer recording these events on Windows with media integration enabled and no
track observed only the status event among the media callbacks. This also held
for a hidden layer and a layer whose `init` threw. Sending a synthetic stop at
startup triggers an extra error in Workshop scene 3819548334. The Mac bridge
can report an initial disabled state with empty track data. Ignore the empty
snapshot while preserving stop events after playback.

Layer lookup takes a zero-based draw index for a number and tries an exact
name before a persistent ID for a string. `getLayerByID` accepts a string
only. With layers numbered 1, 20 and 30, and the third named "1", the calls
`getLayer(1)`, `getLayer("1")` and `getLayerByID("1")` return the second,
third and first layers respectively. Sorting changes indices. Stored parent
references still resolve by ID. Missing layer properties are undefined.

Particle controls belong to the layer. A hidden particle layer can receive
`pause()` from its own visibility script before its first draw. In the Windows
probe, pausing at 0.7 seconds stopped new births while existing particles aged.
After `play()` at 1.65 seconds the original burst particle was still present.
Replacing pause with `stop()` cleared the system immediately and the next play
issued a fresh burst. Calling play every frame did not repeat it. The layer's
`instance` exposes overrides and control points separately from playback.

The layer transform tests use values printed by a SceneScript text layer in the
Windows player. An `init` return value is visible to subsequent scripts before
the first update. Layer angles are degrees, while `rotateObjectSpace` takes radians.
`lookAt` points the local positive Z axis at a position in the parent's coordinates.
`lookAtYaw` projects that direction onto the plane perpendicular to the up vector.
`setParent` with adjustment preserves the pose by decomposing the new local matrix.
This representation cannot preserve arbitrary shear under nonuniform scale.

Scripts can create shared triangle meshes with `thisScene.createModelData`. The direct
handle and the `model` field of a layer configuration both reference the same buffers.
An unspecified model origin is zero, including in a 2D scene. The `angles` field of a
creation configuration is in radians. `applyData` retains the buffer layout and
`replaceData` can replace or remove shapes outside `update`. Destroying a model defers
buffer deletion until its last layer is removed. The optional bounding box is used
for model bounds. The Metal playback test renders a shared mesh and checks pixels
after updating vertices and destroying one layer.

For SceneScript meshes, the first material pass can use a project shader pair
under `shaders/`. Its vertex inputs are `a_Position` (3), `a_Normal` (3),
`a_Tangent4` (4 including the sign), `a_TexCoord` (2) and `a_Color` (4 including
alpha). The buffer follows IModelData order with absent fields omitted. The
standard material path still supplies defaults for missing normal and UV.
For a custom shader, validate required attributes after resolving includes,
combos and conditional blocks. Wallpaper Engine 2.8.42 rejects a shape missing
the shader's color or signed tangent at creation. Programs can be shared by
layers while the per-layer uniforms and model transforms remain separate.
The model pass uses the scene projection directly, including its Y orientation.

Imported 3D models also use the first project material pass, per part. Static
48-byte and skinned 80-byte MDLV vertices store a signed float4 tangent at byte
24. Projects with a vertex shader keep these bytes as a separate base64
`tangents` stream so the existing position, normal, UV and bone layouts remain
unchanged. A 32-byte vertex has no such stream. If a shader needs an absent
attribute, the player reports it and uses the standard material. Rebuilding
the scene data from the source model supplies tangents missing in older caches.

### Animation layers and deformations

In MDLA0006 a clip derived from another animation can have an empty mode.
Read it as a loop and keep its own ID, name and bone tracks. A second form
of extended clip data has a flag at byte 30 after the bone samples, followed
by one scalar track per bone. Each track has a four-byte field, a byte count
and one float per frame. Validate the count and skip the entire block to
find subsequent clips. The scalar samples are currently not applied.
Layout version 7 rebuilds older scene tables from their retained projects.

On skinned 3D models, an animation layer's name and position in the list
are separate from its MDL animation ID. `getAnimationLayer("Joy")` controls
the skeletal clip. Its `getAnimation("happy")` can control the timeline of
the blend property, with separate playback state, a start-paused flag and
events. A lookup by property key also finds that timeline. In a script on
the blend property, `thisObject` is the animation layer and `thisLayer` is
the model. Hiding the layer stops its clock and removes its contribution.
Each non-additive layer interpolates from the current pose. An additive
layer applies the difference from rest. Script-created layers may also
fade over time. Exact fade curves are unverified.

In Windows 2.8.42 a paused 30 fps clip set to frame 10 returns 10 from
`getFrame()` but renders almost all of pose 11. The player models the
observed rounding by computing the integer key index and the fractional
remainder separately from float32 seconds. The exposed frame count is
the clip length, while the packed track includes the additional end key.

For image puppets, `setBlendShapeWeight` overrides an animated weight by
name or index for the current frame. A zero override suppresses an animated
shape. On the next frame the animation or rest weight takes over again.

### Model shader inputs

For a skinned part, `SKINNING` is 1 and `BONECOUNT` is the active bone count
(up to 128). `a_BlendIndices` and `a_BlendWeights` each have four components.
For each bone, `g_Bones` holds the current transform times the inverse rest
transform as a `mat4x3`, with translation in the fourth column. The Metal
bridge expands each column of three floats to its reflected stride. A model
shader can also read `g_NormalModelMatrix`. Static parts use `SKINNING` 0.
Tests against Wallpaper Engine 2.8.42 cover UVs, a two-bone pose, weighted
translation, indices, weights, normals and tangent signs. Geometry shaders
remain unsupported on this path.

In eight additional model probes Wallpaper Engine 2.8.42 drew only
`passes[0]`, even with a second shader that moved the vertices into view
beside the first triangle. This held for static, skinned and SceneScript
meshes. It applies to passes within one model material. Effect stacks have
their own pass list. For a named MDL material the layer's `material` field
did not override the file, including in the two-bone test.

Model blending is set separately for each part. Omitted blending and
`normal` both replace RGB even at zero output alpha. `translucent` and
`additive` use source alpha. The `alphatocoverage` mode also enables the
`ALPHATOCOVERAGE` shader combo. On the Windows test renderer each pixel
could cover zero, one or two samples. An 8×8 Bayer pattern and two thresholds
separated by 0.5 convert alpha to one of those three levels. The built-in
model shader sharpens the alpha edge around 0.5 before applying coverage.
User shaders supply their own alpha.

When a scene first contains a 3D model, Metal requests two samples for
color and depth on the main scene target. This includes models created by
SceneScript after playback starts. The existing texture remains the resolve
destination for effects and presentation. Storing both samples at the end
of each render pass preserves coverage and depth when drawing resumes.
A partial blit updates the multisample color attachment before resolving.
On a frame that keeps its background, the existing color initializes both
samples when the target changes from single-sample to multisample.

On this target the hardware alpha-to-coverage mask replaces source-alpha
blending for coverage materials. Two overlapping triangles with the same
half-coverage mask still cover a single sample. Temporary targets and
scenes without models retain their usual single sample. If the device
cannot allocate both attachments, the player falls back to blending the
coverage fraction, which can overestimate overlapping coverage.

Metal vertex bindings start at whole strides. In interleaved buffers the
attribute offset within a stride belongs to the vertex descriptor, including
for instanced particle data. This lets Metal validate the entire final
record even when there is only one particle in the draw.

Some projects read settings through `wallpaperPluginProps` or `wallpaperPpluginProps`.
Both read the current values as SceneScript sees them. A Workshop ID followed by a
JSON fragment containing slider declarations can occupy a script field. The player
keeps the saved layer value, exposes the declarations in the editor and reports their
count in `propertyBlocks`, a subset of the fields counted in `scripts`. Other syntax
errors still reach the editor.

For HDR bloom, compare against the Ultra post-processing preset in Wallpaper Engine.
The ordinary preset on the Windows test machine ignored changes to the HDR controls.
Render two overlapping additive layers with gray steps, a white rectangle and a colored
rectangle. The peak of a white overlap is 2 before bloom. A threshold of 1 should
produce a halo even though the final picture is limited to SDR. With half-float color
attachments available, the player uses RGBA16F for intermediate color, keeping masks
in RGBA8. Otherwise it uses the standard bloom controls. This does not enable EDR output.

The first reduction extracts the part above the threshold with a soft transition of
half-width `threshold * feather`. From the measured brightness of uniform fields,
level `i` (zero-based) contributes `strength * scatter^i / (1 + scatter^(N-2))`
for `N` reductions, starting at two. Filter offsets approximate the measured spread.
One iteration on the Windows reference produced sRGB conversion without a halo.
Metal playback tests check both cases and a tinted soft threshold. Leaving a cleared
framebuffer before drawing any geometry must still make the clear visible to the next
pass, otherwise bloom samples a stale texture.

Metal uses the scene's own fonts first. A missing `fonts/<file>` can come from the
app's fonts, an absolute directory named by `WALLAERO_WE_FONTS`, a Wallpaper Engine
installation next to the checkout for local builds, or the default Steam library.
Only files in the top level of each font folder are indexed. These additional fonts
stay on the machine. Each player keeps its own mapping from canvas names to faces.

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
