# RLR (Rocket League Replay): notes for whoever works on this next

A 3D Rocket League replay player. Luan uses it to record videos, talking over
replays: free and player cameras, pause, frame steps and drawing matter;
automated analysis ("rule checks") was explicitly not wanted. The look is ours
(Klein blue #002FA7, light #F4F5F7, Klein claro #85A7FF, Space Grotesk), not
the game's. Read `README.md` for what it does and the credits.

## Ground rules

- Small, focused commits; check before pushing anything. A push to `main`
  publishes the site (`.github/workflows/pages.yml`, GitHub Pages at
  muanlartins.github.io/rlr). Luan's site's CloudFront also serves it at
  muanlartins.com/rlr and muanlartins.com.br/rlr (`infra/site.yml` there),
  picking it up within 10 minutes; nothing to do on AWS per release. The build uses relative paths (`base: "./"`), so it
  works under any path; keep it that way.
- The interface is in Brazilian Portuguese, the channel's language: write new labels, hints and messages in
  pt-BR, keeping the game's words players use as they are (boost, ball cam, kickoff, free play, flip reset).
  The code, its comments and these notes stay in English.
- Anything kept in the browser is namespaced `rlr:`: the site may also be served
  from muanlartins.com.br/rlr, which shares its origin with Luan's site.
- Never commit someone else's replays. `samples/` is for local testing and is
  ignored. The dev server serves it from the project root, so
  `./run.sh samples/<file>` (or `?replay=samples/<file>`) opens one directly.
- Model sources are built from the installed Rocket League game files (`pnpm extract`,
  `pnpm extract --arena`; see `tools/rl/`) into the ignored `assets-src/`; the built models in
  `public/models` are committed. Credit the sources in the README.
- Every new feature released here also goes on the channel's roadmap page,
  muanlartins.com.br/canal/roadmap: an entry tagged `rlr` at the top of `SHIPPED`
  in `content/changelog.ts` of the site's repository (`~/repos/muanlartins`),
  with the credit of whoever suggested it. That repository's AGENTS.md, "The
  roadmap and the changelog", has the rules; keep other players' names out of
  its pictures (RLR's name tags and scoreboard show them).

## Layout

| Path | What |
|---|---|
| `src/main.tsx` | The pages by the query (`?play`, `?tecnicas`, none for the home), moved between with `history.pushState`, no reload, so files dropped on the home reach Técnicas |
| `src/app.tsx` | The home (three doors: Replays, Prancheta, Técnicas; a `.replay` or a `jogo-….rlr` dropped anywhere opens in the right one), the player and the board |
| `src/telao.ts`, `src/ui/games.tsx` | The telão (`?telao=1`): the live's video wall, and its list of the RLCS relay's games |
| `src/replay/model.ts` | The `Replay` shape: per-frame typed arrays, already in scene space |
| `src/replay/parse.worker.ts` | subtr-actor in a worker → `Replay` |
| `src/replay/sample.ts` | Finding the frame for a time, and smoothing between frames |
| `src/playback.ts` | The playhead (time, playing, speed); the scene reads it every frame without React |
| `src/audio/*` | Game sounds (`sound.ts`: `ReplaySound`, Web Audio, fed by the playhead and camera: per-car spatialised boost/engine/supersonic voices, jump/double-jump/dodge one-shots, ball hit/flying/rolling, boost pad pickups, goal horn/explosion/event/cheer, demo, crowd bed and final-ten-seconds countdown; `soundtrack.tsx` passes the camera's position and right axis). Toggled by S (`rlr:sound`) |
| `src/scene/*` | The arena (`arena.tsx`: lights, sun shadow, sky; `champions.tsx` Champions Field (Day) from the game's own packages, used by `cs_day_p` replays, plus its material/sky shader patches; `sky.tsx` night and day skies; `stadium.tsx` repainted backdrop, `pitch.tsx`/`stands.tsx`/`shell.ts` drawn HD night arena for other maps and modes), cars, ball, boost, effects (`effects.tsx`), cameras (`cameras.tsx`, `follow.ts`, `rlCamera.ts` the game's own ball/car camera, `director.ts`), name tags; shared by the player and the board |
| `src/ui/*` | Timeline (with the toolbar under it), scoreboard (its players are also the camera switch), announcer, drawing, icons, buttons |
| `src/studio/*` | The studio: the stream's recording in step with the replay, marks, OBS |
| `src/board/*` | The tactics board: its model (pieces, pads, marks, the link format), the page, and what goes on the pitch |
| `src/physics/*` | RocketSim in the browser: `sim.ts` over the wasm, `arena-mesh.ts` (our walls for it), `input.ts` (controller, keyboard) by `bindings.ts` (`rlr:controls`) |
| `src/play/*` | Playing on the physics: `session.ts` (a try: run-up, hand-over, judging the play's goal, the tally; no React), `rewind.ts` (a replay's moment as the physics' state), `play.tsx` (the page, its options in `rlr:play-options`; "Parado" (still) is the default start), `controls-sheet.tsx` |
| `src/techniques/*` | Técnicas: `keys.ts` (a recipe's key holds and what the game makes of them, as `Input.readKeys`), `recipes.ts` (written by `pnpm techniques`), `catalog.ts` (names, stages, kickoffs and sides, a recipe as moments, grading a try), `attempt.ts` (a run on the physics, no React; in a stage, the keys that aren't yours are the recipe's), `roll.tsx` (the keys along the clock), `page.tsx` (`?tecnicas`, options in `rlr:techniques`), `from-game.ts` + `game-panel.tsx` ("Do jogo": your kickoffs from a replay and the recorded keys) |
| `src/rotation/*` | Girar no ar (`?girar`, options in `rlr:rotation`): `air.ts` (RocketSim's air control and a flight's boost and gravity, held to the wasm by `tools/rotation/check*.ts`), `flight.ts` (the situations, the touch, the search), `flights.ts` (written by `pnpm flights`, research only now), `marks.ts` (written by `pnpm marks`), `rig.tsx` (the box, the vectors and the panel drawn on the car), `secret.tsx` ("O segredo", the default), `move.tsx` ("Movimento"), `practice.tsx` ("Girar parado"), `shadows.tsx` ("Sombras"), `stage.tsx` (the clock, transport, key lanes and car the views share), `page.tsx` |
| `src/shots/*` | Chute forte (`?chute`, speed in `rlr:shots`): `page.tsx` (three scenes as tabs, each four shots side by side on one clock, their touches lined up), `demos.ts` (written by `pnpm shots`) |
| `tools/shots/*` | `shot.ts` (one shot on the page's wasm: a car at a still ball, ground or air, jump, air control, flip, powerslide; the ball's speed out and where on the hitbox it touched), `optimize.ts` (the shared search: random tries, then walking the best), `search.ts` + `run.sh` (the hardest shot per situation; `ROBUST=1` scores the mean over the flip ±2 ticks), `flips.ts` (which flip, per speed), `angle.ts` (a ball sent off the car's way, per technique), `timing.ts`, `lever.ts`, `side.ts`, `coming.ts` (sweeps), `demos.ts` (`pnpm shots`) |
| `tools/rotation/*` | `pnpm flights`: the quickest keys to each situation's ball, per way of turning (see "Steering a flight"); `pnpm marks`: the nose onto a mark and stopped on its centre, by how far and which way (`marks.ts` on `aim.ts`, then `refine-marks.ts`); `contact.ts`: roll at the touch on the wasm; `check.ts`, `check-flight.ts`, `check-touch.ts` hold the model to the wasm; `check-game.ts` holds it to the game, from a jogo-….rlr |
| `tools/techniques/*` | `pnpm techniques`: the search behind the recipes, on the page's own wasm in Node (see "The techniques") |
| `tools/teclas/*` | The Windows key recorder for "Do jogo" (`rlr-teclas.ps1`, run by `rlr-teclas.bat`) and `check.ts`, the line-up and fit checked on made-up data (`node_modules/.bin/jiti tools/teclas/check.ts`) |
| `physics/` | `build.sh` builds RocketSim and `rlr_sim.cpp` (its C interface) into `src/physics/rocketsim.{mjs,wasm}` |
| `tools/models.mjs` | `pnpm models`: compresses `assets-src/{octane,fennec,ball,boost_pad,champions_field_day}.glb` and extra textures (`noise_clouds`, paint masks, boost cloud, `grass_pattern`/`grass_mask`/`grass_grain*`/`grass_blades`/`grass_light`) into `public/models`; the repainted backdrop `stadium.glb` is rebuilt only from `assets-src/champions_field.glb` when present |
| `tools/rl/*` | `pnpm extract`: builds `assets-src/` from Rocket League's own `.upk` packages with UE Viewer: `rlupk.py` reads the encrypted headers, actor placements and material overrides, `patch_upk.py` adapts the chunk table for UE Viewer, `compose.py` assembles the cars, ball and boost cloud/masks, `arena.py` + `arena_bake.mjs` assemble Champions Field (Day) from the `CS_Day_*` packages (with `--arena`), `extract_audio.py` (`pnpm audio`) decodes the Wwise `.bnk` sounds to `public/audio/*.ogg`, `tex.mjs` shrinks textures (`dropAlpha` keeps RGB masks/normals from being premultiplied to black; `alphaOnly` turns a PNG's alpha mask into a grey image, `alphaToRgb` bakes one tinted — lossy WebP rewrites RGB under transparent pixels, so colour and mask never share a file) |

## Conventions that bite

- **Coordinates.** Rocket League is Unreal: centimetres ("uu"), Z up,
  left-handed. Scene space is metres, Y up: `(x, y, z)` in the replay becomes
  `(x, z, y) / 100`, and a quaternion `(x, y, z, w)` becomes `(x, z, y, -w)`
  (the same remap subtr-actor's own player uses). Blue's goal is at -z. A car's
  own axes come out as X ahead, Y up, Z right. Convert once, in the worker.
- **The pitch is ours, not the stadium model's.** The Champions Field model's
  pitch is not to scale, so `tools/models.mjs` deletes it and `scene/pitch.tsx`
  draws one from RLBot's measurements (`scene/field.ts`). Its walls are curved as
  the game's (Luan, 2026-12-11): `scene/shell.ts` builds them from the physics'
  own outline and curves (`physics/arena-mesh.ts`: the floor ramps, the corners
  rounded into the walls, the ceiling ramp, round the posts), so what's drawn is
  what the ball and cars meet; the floor is the same outline.
- **Depth** (Luan, 2026-12-11: our walls lacked the game's effects, so the eye lost depth): the identity's lattice
  (45°, a diamond every 3 m, `lattice()` in `scene/pitch.tsx`) on the solid floor ramps,
  and on the glass in Klein claro, strong by the floor and fading towards the ceiling (vertex alpha, UVs in metres
  along the surface so it runs on round the corners); light along the ramps' top edge;
  a soft shadow where the floor meets the walls; the fog close enough (60–330 m) to dim the far end and the stands.
- **The lower stands** (`scene/stands.tsx`) fill the gap between the glass and the stadium model. The seats,
  fascia and floodlights use two draws. The floor has a tiled grass bump map and pad sockets at the standard
  positions. The shell faces inwards so it never hides the car from a camera just outside it.
- **HD turf and shadows** (Luan, 2026-12-25: "deixar HD como o jogo"): the floor's paint is drawn at 32 px/m (a line is
  8 px; ~46 MB with mipmaps) at the GPU's highest anisotropy; the blades are generated (`grass()` in `pitch.tsx`,
  1024 px per 2 m, 2 mm a pixel) into a normal map and a greyscale laid on as `detailed`'s `fibres`; the coarse grain
  that made blotches is faint now; the turf's environment reflection is at 0.35 (at full it washed out at grazing
  angles). The sun's shadow (`Sun` in `arena.tsx`, 4096) covers only where the camera looks, ±22 m near the floor
  (~1 cm a texel) widening to ±75 m from high up, moved by whole texels so it doesn't crawl.
- **Touches as drawn** (Luan, 2026-12-25: "parece que o carro atingiu a bola mas não atingiu"). A replay's ball and
  car snapshots aren't taken at one moment, so at a touch the ball often left with the car's hitbox 10–80 cm away
  (median 6 and 21 cm on two replays). `replay/contact.ts` (`meetAtTouches`, after `smoothReplay`) finds each touch,
  the frame where RocketSim's hitbox (`HITBOX`: 1.205 × 0.387 × 0.867 m, 14 cm ahead and 21 cm above the centre of
  mass) is nearest the ball, and bends the drawn ball onto it there (a Gaussian, ~0.2 s each side): median gap 0 after.
  The touches are kept as `replay.contacts`; `scene/touches.tsx` draws an impact on each (a ring and a flash, 0.4 s)
  and, with H or the "Hitbox" button (`rlr:hitbox`), each car's hitbox, lit at its touches. The model is narrower than
  the hitbox (0.61 against 0.87 m): the box shows what the ball really meets.
- **The Director cuts** (Luan, 2026-12-30: the 0.5–1 s glides were too soft to follow the game; earlier, 2026-12-25,
  cuts at the touches felt abrupt): each shot is that player's own view — their camera settings and recorded ball cam,
  as the game's Player View — run through the game's camera port (`GameChase`), and a new shot is a hard cut: its rig
  starts fresh behind the new car and the game's ball cam turns to the ball at its own rate. `director.ts` still plans
  the shots once per replay (next toucher within 2.5 s, else the last toucher; a kickoff's countdown on whoever takes
  it; shots last 1.4 s at least, 1.8 s normally, 1.1 s before another car's touch). `window.__diretor` has the
  touches and shots. The studio still switches to Luan's car once it finds the match.
- **Two arenas: the drawn night one, and the game's Champions Field (Day)** (2026-12-30): by default (other maps,
  the board, play and training) `scene/arena.tsx` renders the drawn `Pitch`/`Stands`/`shell` plus the repainted
  `stadium.glb` backdrop. For replays whose map is `cs_day_p`, `scene.tsx` passes `arena="champions-day"`: the arena is
  `public/models/champions-field-day.glb` (built from `assets-src/champions_field_day.glb` by `extract.py --arena` and
  `arena.py`) with a daytime sky (`SkyDay` in `sky.tsx`, cloud noise `noise_clouds.webp`) and day lights. **Package
  names:** `CHN_Stadium_*` is Forbidden Temple, not Champions Field; Champions Field is `CS_*` (`CS_Day_P`,
  `CS_Day_Field`, `CS_Day_Grounds`, `CS_Day_Lights`, `CS_Day_OOB`, `CS_Day_OOB2`; night variant is `CS_P` ...). The
  six `CS_Day_*` packages are exported whole and merged by material: `CloudPlane`, `SkyDome01`, `City_OOB_A`,
  `FogCylinder`, `CS_FieldFog_Day_01`, fog/ad sheets, collision meshes, particle sprites and boost-pad meshes (the
  replay draws pads) are skipped. Materials are shader masks rather than plain textures, so `arena.py` has hand-tuned
  looks (trim RGB mask `CS_Trim_01_D` baked by `arena_bake.mjs` into a shaded base and greyscale glow mask; glass,
  lattice, hedge, LED strips, floodlights, `CS_TentFabric_D`...). `scene/champions.tsx` composes the turf in world
  space from the game's own textures: the half-pitch skin `CS_FieldGrassPattern_Half_D` (mown green turf and white
  lines in RGB; team-paint mask in alpha, split into `grass_mask.webp` because lossy WebP rewrites RGB under
  transparent pixels) mapped by world x/z (`grass_pattern.webp`, 2048×1024: ~16.4 px/m across so the touchlines sit at
  the grass edge x≈±38 m and goal posts at ±8.93 m, ~15.47 px/m along so the goal line is z=±51.2 m), the `RockyDirt_N`
  clump normal/height (`grass_grain*.webp`) and `GrassStrip_Quarter_N` (`grass_blades.webp`) tiled for the granular
  flecks and blade tilt, and `CS_Day_GrassLightMap_02` (`grass_light.webp`, the roof trusses' soft baked shadows);
  painted zones take the team colour by half (blue z<0, orange z>0), lines stay white. Team tint also applies to
  `TC_FieldTrimGlow*`/`CS_LCD_glow_MAT` and trim glow (all blue on Blue's half z<0 and orange on Orange's z>0).
  `champions.tsx` disables arena shadow casting, and the spectator card clouds `CS_Crowd_Final_01/02` are world-placed
  from `CS_Day_P` (not in the mesh collectors), scaled 2.52× (`CROWD_SCALE` in `arena.py`: their actor is spawned, not
  placed, and the raw cards sit at 1/2.52 of the level's scale; at 2.52 they seat on `CS_Stairs_Mat`'s steps, median
  gap ~1 cm) and coloured per card into vertex colours (squared to linear from the
  sRGB palette) with a `crowd_person.webp` silhouette and a low alpha cutoff (0.12) so the cards survive mipmapping at
  distance. The boundary force field is a transparent shell built from the physics outline (`arenaShell` in
  `scene/shell.ts`) drawn additively with `forcefield_hex.webp` (the game's `ForcefieldHex` lines reduced to 512 px
  by `arena_bake.mjs`), tiled in world space every 6.5 m (~0.5 m hexes), tinted blue/orange by half, faint at rest
  and brightening near the ball as the game's `ForceField_HexGage` shader does; the game's own `CS_Lattice_01` frame
  strips (the wall mullions and roof rim, `CS_ForceField_HexGage_Day_MIC`) glow additively in the team colour, and
  the goal glass (`StadiumGlass_Mat`, `GoalHexGlass_MIC`) is thicker and catches the sky. The 34 boost pads are the
  game's own meshes too (`scene/pads.tsx`: `BoostPad_Large` and one small pad cut from `BoostPads_01_Combined` by
  `compose.build_pads` into `boost_pad.glb`, textures `BoostPad_Large_D`/`BoostPad_Small_D`): the pickup mask becomes
  amber emissive zones on a dark metal pad (green plates unlit, white cores hottest) with a soft halo billboard,
  dimmed while taken; they sit 5 cm above the turf (`PadMarker` remains for the board and practice pages). The
  game's turf meshes carry 8–17 cm blades: `arena.py` (`GRASS_MATS`, `GRASS_RELIEF` 0.22) flattens the relief to
  ~2–4 cm when building the GLB so the wheels sit on the turf instead of in it. The LED ad ribbons are the `CS_Day_OOB2` `CS_SeparatedAds` mesh (unplaced there; given the transform of
  its placed fog-sheet twin in `CS_Day_P`) with its `TC_AdScreen_*` materials mapped to rows of `Advert_Strip_PC`
  (emissive, double-sided, anisotropic in `champions.tsx`); the big chevron boards (`CS_CornerArrows_MAT`, texture
  `LEDArrow_T`) glow in the team colour via the `TEAM_STRIPS` patch; the LED trim tubes (`TC_FieldTrimGlow_*`) are
  drawn as bright team neon with the dark `Projectile_Mask_T` only modulating them (`patchTeamStrip`, 0.68 base);
  the terraced seating (`CS_Stairs_Mat`) is baked
  from the `Stairs_Pack` shade mask into a dark blue-grey base (`cs_stairs_base.webp`), and the stadium trim base and
  `MIC_CS_Trim02`/`MAT_CS_Trim02*` metals are dark steel rather than the bright grey they first had. The arena shares
  `Look` (N8AO/bloom/ACES/vignette); skip the night `Environment` for the day arena (its bright lightformers wash the
  colours out). Cars, wheels, ball and boost cloud are the game's own assets too; physics walls stay the
  RLBot-measured `physics/arena-mesh.ts`.
- **Game sounds** (2026-12-30): `tools/rl/extract_audio.py` (`pnpm audio`) writes `public/audio/*.ogg`,
  committed. To find which substream of a Wwise bank (`vgmstream-cli -s N`) is an event: Wwise event ids in
  the `.bnk` HIRC are the **FNV-1 32-bit hash** (not FNV-1a) of the lower-case event name from the `.upk`
  sound cue, e.g. `Play_Impact_Ball` = `0xbba96268`, `Play_Boost_Standard_Loop` = `0xb017a6aa`; follow
  Event -> Action (type 3, target at body offset 6) -> containers (types 5/6/9; scan their bodies for child
  ids) -> Sound (type 2; media id at offset 9), and the DIDX order is the vgmstream substream order.
  `Play_Boost_Standard_Loop` = streams 2+3 (3 is the steady loop, 1 the attack); `Play_Ball_Flying_Loop` = 2;
  `Play_Ball_Rolling_Loop` = 3; `Play_GoalEvent_Explosion` = 3/6/8; goal horn CelebrationStadium = stream 24 of
  `SFX_AMB_CelebrationStadium.bnk`. TAGame's sound cues (609 `Play_*` events) name the rest: `Play_Boost_Pickup_Pad_Local`
  (`SFX_UI_Boost.bnk` #8), `Play_Car_Movement_Jump/DoubleJump/Dodge` (`SFX_Car_Movements.bnk` #1/#13/#12),
  `Play_Vehicle_SuperSonic` (`SFX_VehicleElements.bnk` #1), `Play_Vehicle_SuperSonic_Loop` (`SFX_UI_Boost.bnk` #6,
  trimmed to its loop 0.242–4.186 s), `Play_Engine_pepe` (`SFX_Motor_Pepe.bnk` #2, trimmed to its loop 0.145–2.035 s;
  the Octane is "Pepe"), `Play_Car_Feline` (`SFX_Motor_Feline.bnk` #2 for the Fennec: Grain's `SFX_REV_Grain.bnk` is a
  Wwise PLUG chunk vgmstream can't decode), `Play_Impact_Car_Explode` (`SFX_Impacts.bnk` #124), and the crowd's
  `Play_BG_Crowd_OneShots_GoalApplause_US` (#4) and `Play_BG_Crowd_Countdown_01..10` (#18/154/60/170/10/21/120/55/126/19).
  `vgmstream-cli -i -o` decodes a substream once (without `-i` it loops it twice plus a 10 s fade).
  `src/audio/sound.ts` is purely playhead driven: the crowd bed and flying/rolling ball follow the current frame and
  camera distance with `setTargetAtTime`; each car has its own loop voices (boost jet, engine pitched with speed,
  supersonic rush) and stereo panning from the camera's right axis; jump/double-jump/dodge/supersonic/boost-start
  fire on flag or speed edges while playing forward; ball hits, pad pickups and demolitions pan to their places.
  One-shots fire only when the playhead crosses an event while playing forward (not after seek/jump/pause), so
  scrubbing stays deterministic; the crowd counts down 10→1 as the match clock crosses each second.
  AudioContext is created on enable and may need a gesture; `pointerdown`/`keydown` listeners resume it, and
  `dispose` bumps a generation so a load in flight from StrictMode's remount can't close/serve a stale context.
- **Effects and camera feel** (2026-12-25, Luan: the replay camera and ball should look like the game's): `scene/ball.tsx`
  draws a camera-facing speed ribbon built from the replay's past positions (read back per frame, like the trail goals),
  a supersonic halo, and casts the ball's own shadow; **ball indicators** (2026-12-30, Luan: no predicted landing
  point, just the ball's shadow on the surface, intensifying/filling as it approaches): the white ring is projected
  vertically onto the floor/ramp/goal floor below the ball (`underBall` in `rlCamera.ts`) and horizontally onto the
  wall/ramp beside the ball at its height (`besideBall`, inward normal on straight walls or the ramp curve below the
  wall radius; wall rings lift 0.24 m clear of trim/ads). Each ring's opacity and fill (`uFill` fills the disc) rise
  as the ball nears the surface (floor gap 9→0 m over 6 m, wall gap 9→0 m over 8.5 m, hidden within 12 cm), and a soft
  fresnel **touch flash around the ball** shows every `replay.contacts` touch (decays over 0.32 s, scaled by ball
  speed). `contact.ts` accepts gentle touches too: `KICK` 2 m/s as before, or `SOFT_KICK`
  0.7 m/s when the hitbox is within `SOFT_REACH` 0.45 m of the ball at its nearest frame. The soft blob shadow follows
  the projected surface. `scene/effects.tsx` adds `Sparks` (one points cloud: touches, ball bounces off the floor/walls/
  ceiling found from its velocity jumps — `ballBounces`, excluding car contacts — demolitions and goals), `Demos`
  and `GoalExplosions` (additive fresnel blasts and floor shockwave rings at the victim's last place / goal point) and
  `CarTrails` (team-coloured supersonic ribbons). The boost flame (`scene/exhaust.tsx`) is 36 plume slices per jet
  (reach 0.98+0.78×thrust, white-hot core to orange tail), 12 embers and a soft outlet glow, all instanced in one draw.
  Everything is evaluated from `playback.time` with hashed randomness, so pause, stepping and scrubbing show the same.
  `Follow` shakes the camera briefly on recent `replay.contacts`, `replay.goals` and `replay.demos` (amplitude decays
  from the playhead, offset in camera right/up, no state carried between frames). Keep the blasts and trails restrained:
  a demo blast scaled for the victim's screen distance filled half the picture when the camera was close, so the spheres
  are ~1.5–3 m and the ribbons only a few tenths of a metre wide.
- **The finish** (2026-12-25, after Luan saw speedflipple.com: "quero que o RLR seja bonito assim"): the picture is
  drawn in HDR and finished by `scene/look.tsx` (N8AO contact shadows, bloom on whatever goes past white, ACES tone
  mapping, a faint vignette); `?leve` turns it off. To make something shine, give it a colour past white with
  `glow()` (the ramps' top edge, the goals' frames, the stadium's lights), not a brighter material. Flat surfaces get
  a grain in world space (`scene/detail.ts`: the stadium, the ramps, the floor's turf, whose mown stripes catch the
  light by which way you look along the pitch); the night over it is `scene/sky.tsx`. Neutral tone mapping was tried
  and dropped: it showed the boost pads' true orange, read as the orange team's.
- **Cars are the game's own meshes at the game's scale** (`Body_Octane_SF.upk`
  for the Octane, `body_grain_SF.upk` for the Fennec — Epic's internal name for the
  Fennec is "Grain"; `body_feline_SF.upk` is a different car — metres already: they are
  not shrunk to the hitbox length). The replay gives the centre of mass; the
  Octane hitbox (the Fennec's too) is 1.18 m long, centred 0.14 m ahead of it,
  and the wheels touch the floor 0.17 m below it, so `scene/car.tsx` centres the
  model's bounding box on the hitbox centre and rests its wheels at -0.17 m.
  Every body without its own model shows as an Octane; `BODIES` in the worker
  maps product ids (23 Octane, 4284 Fennec).
- **Paint** uses the game's body diffuse (white/grey shading) and paint mask (`octane_mask.webp`,
  `fennec_mask.webp`): red takes the primary team colour, green accents take the
  secondary, and blue is the glass (the diffuse is black there, so `car.tsx` keeps
  it dark and glossy rather than painting it); `car.tsx` mixes them in
  `onBeforeCompile`. Painted bodies are `MeshPhysicalMaterial`s with a clear coat
  (`clearcoat` 1, `clearcoatRoughness` 0.045) over a slightly metallic paint base
  (metalness 0.28, roughness 0.38, `envMapIntensity` 2.6); the glass mask becomes a
  smooth non-metallic dielectric mirror (roughness 0.045, metalness 0) so the sky
  reflects off it. The day arena's `DayEnvironment` (`arena.tsx`): a sky-gradient
  sphere, a painted cylinder around the horizon (stands dotted with a colourful
  crowd, LED ad boards, wall, turf), green ground and a small HDR sun sphere in the
  scene's sun direction, `environmentIntensity` 0.45, so the paint, glass and metals
  reflect the stadium. The stock wheel diffuse is very dark (mean ~0.03): `car.tsx`
  lifts it (colour 7.5, metalness 0.45, roughness 0.38, `envMapIntensity` 2.2) so
  rims read as metal and tyres as rubber. Chassis parts glow through their emissive map: the Octane's
  `Pepe_Parts_RGB` is already colour; the Fennec's `Chassis_Grain_PBR` only has
  the rear-light mask in its alpha, which `tex.mjs` (`alphaToRgb`) bakes red into
  `chassis_grain_emit.webp`. The Fennec's lenses are the `Body_Grain_Lenses_SM`
  static mesh (dark glossy plastic, given a cool-white emissive in `car.tsx` so the headlights glow).
- **Wheels** are the game's stock OEM wheels (`WHEEL_Star_SM` from `Startup.upk`),
  separate nodes named `Wheel - FL (Octane)` etc. GLTFLoader replaces spaces
  with underscores. `scene/wheels.ts` measures each wheel, hangs it from the
  car's axes and rolls it by signed travel. Keep them separate when optimising
  (no `join`/`flatten`/`instance` on cars). The two jets and sparks in
  `scene/exhaust.tsx` share one instanced draw per boosting car, sampled on
  replay or simulation time, with the game's cloud noise texture and outlets
  measured from the game's boost meshes.
- **Frames are ~30 a second** and uneven (33–59 ms). What's drawn is smoothed
  (`replay/smooth.ts`, at load): a rigid body's recorded position and velocity
  don't agree (network snapshots), and a Hermite curve through the positions with
  the recorded velocities wobbled (a flying ball's jitter ~210 m/s² on top of
  gravity, two RLCS games, 2026-12-11). Positions are fused with the velocities
  forwards and backwards (`TRUST` 0.92, dropped at a velocity jump: touches,
  bounces, bumps), the curve's tangents taken from the smoothed positions (~9 m/s²,
  within 0.1 m of the recorded points). `poseAt` reads `drawn`/`tangent`; the
  physics and the touches keep `pos`/`vel`. Rotations are slerped. Anything that
  shows the past (the ball trail) is read back from the replay, not remembered,
  so scrubbing stays right.
- **Boost pads**: the worker turns pickup/available events into
  `[taken, back, …]` times; when a replay only has pickups, a pad comes back after
  4 s (small) or 10 s (big).
- **Camera settings** (fov horizontal in degrees, height/distance in uu, angle,
  stiffness, swivel, transition speed) and each player's ball cam toggles come from
  the replay; "Como jogou" replays what the player saw. Player views use the game's
  own camera ported from its decompiled scripts (`scene/rlCamera.ts`, `GameChase`:
  `CameraState_Car_TA`, `CameraState_BallCam_TA`, `CameraStateBlender_X`,
  `CameraState_Demolished_TA` and the `Archetypes.Camera` constants, as documented by
  auoie/carball `notes/camera.md` and Mont4ra/RocketLeagueMinecraft's `camera.rs`):
  the focus sits Height above the car (along its up on the ground), the camera
  Distance behind it along the view at Angle down; **ball cam** turns toward the ball
  with a fixed 8.59/s smoother, keeps Angle while the ball is within 22° of level,
  eases in to 44° and then takes 80% of the ball's pitch (`4000`/`8000` rotator
  units), raises the focus by `|pitch|*0.005` uu, no roll; **car cam** on a surface
  looks along the car's forward projected on the ground normal (13.39/s ×
  `lerp(1, 3.427, stiffness)` on floors, 2.03 × on walls, with a tenth of the car's
  roll), in the air drags behind its travel toward the focus (`lerp(35, 10)/60` per
  frame, ignoring the car's spins); Distance pulls back by
  `0.05*(1-stiffness)*v·viewDir`; FOV widens +5° with speed and +10° supersonic
  (25/40° per second). Toggling ball cam blends the old view out over
  `lerp(0.5, 0, transition_speed - 1)` s (default 1.0 → 0.5 s), the offset fading as
  `(remaining / blend time)²`, while the new state starts fresh; the game keeps the
  camera 10 uu above the floor. After a goal the ball cam stays on the last ball
  place (the goal) while the ball is gone; during a demolition (`replay.demos`) the
  demolished view backs off 400 uu from above the wreck at FOV 120 for 0.25 s. The
  replay doesn't record wheel contact, so `groundContact` reads it from the car's
  pose against the arena's floor, walls, ceiling and ramps (`physics/arena-mesh.ts`
  outline). Swivel is only the manual right-stick turn, not recorded, so it's unused.
- **subtr-actor's wasm** is loaded by explicit URL (`?url` import) and the package
  is excluded from Vite's dependency pre-bundling; don't undo either.
- **subtr-actor is vendored** (`vendor/subtr-actor`, see its VENDORED.md): 1.4.0 rebuilt with a boxcars fix for
  replays where an accepted honor duel is cleared (nickbabcock/boxcars#305). Back to the npm package once a release
  has it.
- **Name tags** are plain elements over the canvas that `scene/name-tags.tsx`
  moves every frame. Not drei's `<Html>`: each of those is its own React root,
  and StrictMode's double mount in dev left one car without its name.
- **The game's phases.** After a goal the game is in a state of its own (the
  ball is gone, the cars drive about) until the players are reset; then the
  kickoff counts down while `replicated_game_state_time_remaining` is above 0.
  The state is an index into the replay's names, so it differs between
  replays: compare it, never hardcode it. While the game shows its own goal
  replay nothing is recorded, a 1–7 s hole in `times` that playing skips
  (`gaps`); `ui/announcer.tsx` shows the goal and the countdown.

## The physics

- RocketSim (MIT, pinned by commit in `physics/build.sh`) is built with Emscripten; the built `.mjs` and
  `.wasm` are committed, since the site's build has no Emscripten. Rebuild after changing `rlr_sim.cpp`:
  `source ~/.local/share/emsdk/emsdk_env.sh && physics/build.sh`.
- RocketSim's arena collision mesh is `arena-mesh.ts`: RLBot's measurements, with the curves fitted by
  circles to the community's arena model in rl_ball_sym (measured, not copied): rounded corners (925 uu),
  the floor ramp (256 uu at the sides and corners, 160 along the back walls, narrowing to 96 and wrapping
  round each post into the goal), the ceiling ramp (508 uu) and the goals. Its floor line is within ~11 uu
  of that model's. RocketSim adds the floor, ceiling and side walls as planes itself. Meshes go to RocketSim
  in Bullet's units (uu / 50); everything else is uu. (The *drawn* arena is our HD pitch and walls plus the repainted backdrop; the collision mesh stays this measured one.)
- The wasm speaks the game's units (uu, Z up); `sim.ts` turns them into scene space like the worker does,
  and a body's rotation matrix into a quaternion with the car's own X ahead, Y up, Z right.
- It ticks at 120 a second off the frame clock (at most 12 ticks a frame); drawing interpolates between
  the last two ticks.
- **Playing from a moment.** Replays carry no controller inputs, so the other players can't be simulated,
  only played back: every tick each other car is set to the replay's state (position, rotation, velocity,
  angular velocity, boost) and the physics steps once, so they still bump, demolish and hit the ball. The
  ball is set from the replay too until your car touches it (RocketSim's `ballHitInfo`); then it's left to
  the physics. A car the replay has nothing for is taken off the pitch (demolished, parked outside the
  walls). What your car has used in the air comes from the replay's jump flags (`carAt`); pads from the
  replay's pickups. A moment with no ball (a goal being celebrated) starts at the next kickoff, and a
  kickoff's countdown holds your car until the go. With the run-up, the replay plays 2 s (less if a goal or
  the recording's start is closer) with your car on it too, then hands it over; touches before the hand-over
  don't count as yours. A play's goal is the one given (from the timeline's goal menu) or the replay's next
  within 10 s: saving it means no goal by that team until 1 s past its time in the replay. Angular velocity is in the replay in hundredths of a
  radian a second; `Track.spin` is rad/s, remapped like positions.
- Mouse buttons are inputs (left boost, right jump, the game's defaults), so the play page's own buttons
  and panels carry `data-ui`, which `Input` ignores: React's `stopPropagation` can't stop its native listener.

## The techniques

- Keyboard and mouse only, by the player's bindings: a recipe is key holds (`Hold`, ticks at 120 a second) of
  `Bindings["keys"]` actions, so the keyboard's limits are real ones (the only diagonal flip is 45°: forward and
  left together; forward also throttles and back also brakes).
- `tools/techniques/rs.ts` runs `src/physics/rocketsim.{mjs,wasm}` in Node through jiti (the build only knows
  the web's ways to fetch its wasm, so it's handed over instantiated), on `arena-mesh.ts`'s walls: what the search
  finds plays the same on the page. `kickoff.ts` has each technique as a template (a few whole numbers of ticks
  into holds) and the score: when the car's middle crosses the finish line 158 uu from the ball (where its nose
  meets it; the ball itself is moved away), to a fraction of a tick, landed on its wheels, with small costs for
  arriving off the line or askew. `search.ts` is a pattern search with kicks; `recipes.ts` runs the searches
  (`run.sh` starts them in parallel), prunes holds worth less than a third of a tick and measures each moment's
  window: how far it, and everything after it, can move with the car still arriving properly no more than a tick
  later.
- **Runs must start the same to the tick.** Setting a car's state leaves its wheels' suspension as it was (it
  isn't in `CarState`), which moved takeoff by a tick and made a flip on the takeoff tick come out or not. So
  every run, in the search and on the page (`Attempt.reset`), takes a brand new car (`rs_renew_car`), sets it
  on its spot, lets it rest 30 ticks and sets it again. Keep the two in step.
- Recipes that only work to the tick are useless to a human: the search also plays each candidate with the jump,
  the flip and the cancel a tick off either way and adds a quarter of what that loses (`jitter`).
- Kickoffs: the back centre and the diagonal on the driver's right (game -x), searched with the speedflip both
  ways (`speedflip`, `speedflip-right`). The left diagonal is the right one mirrored, so a flip to the right
  there is the right diagonal's flip to the left (`played` in `catalog.ts`). Searches save to
  `out/<way>@<spot>-<seed>.json`; `run.sh build` rebuilds the recipes from them without searching. Each recipe
  carries `marks` (first jump, flip, cancel, letting go of back, landing) that the page's stages are cut by.
- Stages (`Stage` in `catalog.ts`): your keys between two marks; the page plays the rest, a key the recipe holds
  as your part starts stays down until you press it yourself, and after landing the page aims as the search
  does. Only your moments are graded. The speedflip's stages add up (1, 1+2, 1+2+3) from tick 0, as Luan asked:
  starting a part mid-technique felt wrong. A part ends on its last press (the jump, the cancel), early or late, and the page
  plays on from that point of the recipe (`Attempt.handOver`): ending it on the recipe's tick took the keys
  back mid-flip whenever he was a little late, and the car flew off. The page's aiming is only on the wheels.
- The page plays each tick with the keys as of that tick's own moment (`Input.heldKeysAt`, from timestamped
  events), not once a frame: at 60 fps a frame is two ticks, and a jump's release and second press inside one
  frame were lost. The audio cues are scheduled ahead on the same clock. A try starts on a fresh press after every key is up
  (`Input.allUpSince`): starting on keys still held from the last try (W and boost) ran the clock before he
  began, so his part ran out and the page took over mid-flip, on every try after the first.
- The keyboard speedflip flips with forward and directional air roll, not forward and a side key (RocketSim's
  dodge direction is `(-pitch, yaw + roll)`, as the game's), which is how it's done in game: the side keys stay
  free to steer. The air roll is held from tick 0, since on the ground it does nothing (same arrival to the
  hundredth). Only the speedflip is trainable; the other ways are kept for their time to the ball.
- After landing the player aims at the ball, as anyone would: the search taps left or right whenever the nose is
  more than 0.012 rad off it (after 6 ticks). Those taps are kept in the recipe as `free` holds: played back when
  watching, drawn dashed, never graded. Without them every window was 0, as a tick of steering early on moved
  the arrival tens of uu sideways.
- Findings worth keeping: the speedflip really is a full barrel roll (the flip's roll torque is ~5× air roll's,
  so air roll barely changes it while flipping); a fully cancelled forward flip stays flat and floats through
  the flip with boost, which is faster than the 45° keyboard speedflip in RocketSim (with an analog stick,
  10–20° came within 1–2 ticks of it and 45° ~6 ticks behind, measured before the determinism fix). Whether the game agrees is for Luan to check in the speedflip training
  map.

## Steering a flight ("Girar no ar")

- In the air, where a car is and how fast it moves never changes how it turns, so `src/rotation/air.ts` is
  RocketSim's `Car::_UpdateAirTorque` alone (torque 130/95/400, damping 30/20/50, pitch and yaw damping off while
  their key is held, roll's always on), Bullet's exact turn by the new spin, then the 5.5 rad/s cap; `fly` adds
  the boost (3175/3 uu/s² along the nose as it was at the start of the tick, at least 0.1 s however short the
  press, on the game's float clock: twelve ticks sum to a hair under 0.1 s, so a tap boosts 13), the air throttle
  (200/3, W/S on a keyboard), gravity, then the 2300 cap after the move. `tools/rotation/check.ts` and
  `check-flight.ts` play random keys on it and on the wasm side by side: within 0.05° and 0.001 uu over 1–2 s. A
  car set with `hasFlipped` gets no pitch (the flip's pitch lock), so the checks set it off.
- The touch (`gap`): the ball's centre to the Octane's hitbox (RocketSim's sizes and offset) against the ball's
  91.25 uu. `check-touch.ts`: on the same tick as RocketSim's `ballHitInfo` in 91 of 129 touches, a tick apart in
  32, and at grazes the model sometimes touches where the game doesn't (6).
- Luan's question (2026-12-01): only what's done in the air, and in a flight, with boost: he feels air roll helps
  most to adjust the flight's direction, and that the directional one (Q/E) is what lets air roll go with any key,
  since free air roll turns left/right into roll. So a situation is a car mid-aerial (nose 30° up, 1100 uu/s,
  boosting) with the ball off where it would pass holding only boost, 0.92 s ahead, one way around the path (up,
  up-right, right, down-right, down; left is the mirror). Three ways of turning: plain (pitch and yaw), free air
  roll (pitch with yaw, or pitch with roll, never yaw with roll), directional (any). Boost held all along. The
  touch that counts is with the car's front (`hit`: the ball's centre ahead of the front face); any other touch
  ends the plan as a miss, as it would knock the ball wrong.
- How far off: 6 m, but 5 m up-right and 4 m up. Climbing, gravity takes most of the boost's push upwards (about
  500 uu/s² left against 1058 sideways and 1620 down), so from 5 m straight up or 6 m up-right every way of turning
  overshoots and comes back around (2 s and more), not a play anyone makes. At 4 m every direction ties within a
  tick or two: the ball is big.
- A plan is up to four holds, then the turning keys let go; the quickest is the one that touches first. The search
  tries every plan of two holds on a 2-tick grid and of three on a 6-tick grid, cutting branches that can't beat
  the kept ones even flying straight at full acceleration, then `refine` moves switches, swaps a hold's keys, splits
  or drops holds while it helps (holds at least 4 ticks). Plain plans are free plans and free plans directional
  ones, so the build seeds each way with the others' best: more keys is never slower. Two-hold searches alone
  were misleading (a third hold took 280 ms off some), and local refining alone gets stuck. The directional
  searches take ~25 min each (run them detached: a session ending kills its background jobs). `check-flights.ts`
  plays every plan on the wasm: all touch on the plan's tick.
- Findings (plain / free / directional): up 958 / 958 / 950 ms, up-right 1100 / 1100 / 1100, right 1292 / 1275 /
  1167, down-right 1083 / 1083 / 1075, down 1075 / 1067 / 1058. Air roll pays only for a correction straight to the
  side, and only directional (125 ms, ~10%): yaw is the weakest axis (95 against pitch's 130), and rolling while
  yawing turns the car so pitch does part of the sideways work; free air roll can't yaw while it rolls and gains
  17 ms. Diagonals already turn fast without it (pitch and yaw at once), and up/down are pitch alone.
- So the page (2026-12-02) keeps only the side: the ball 6 m to the right, straight, 30° above and 30° below
  (`SITUATIONS`), the others' numbers above. Found: 30° above 1425 / 1408 / 1392 ms, straight 1292 / 1275 / 1167,
  30° below 1392 / 1167 / 1100 (292 ms, 21%; free 225). Gravity is why above and below differ so: climbing, the
  boost must also hold the car up, so the nose has to go nearer the roof, near W+D's corner (36°), where plain is
  already at its best; going down, gravity does part of it, so the nose goes nearer straight sideways and past it
  towards the floor (90°–120° in the car's frame), where plain is at its worst.
- Why (2026-12-02, Luan: "focar nela e no porquê"). Seen from behind, each key pushes the nose its own way: pitch
  130, yaw 95 (73% of pitch), and the two at once along the box's corner, 161 (124%), 36° off the roof, not 45°.
  Roll moves no nose, so it leaves the boost and the path alone, and turns the box: directional air roll can put a
  corner wherever the nose has to go, free can't (its A/D are roll then). Time to turn goes as 1/√push.
  `pnpm aims` measured it (since replaced by `pnpm marks`, which also asks to stop on the centre): swing the nose 90° and hold it, by direction in the car's frame (0 roof, 90 right):
  directional is 500–517 ms every way; plain is 500 only at 36° and 144° (the corners), 567 on pitch alone, 650
  on yaw alone (√(95/161) predicts 651), and worst between yaw and a corner, 708 at 60° and 120°, where a keyboard
  would have to alternate keys; free 517–625. "Por quê" drew the box and the curve, until it gave way to "Movimento".
- Air roll held the whole time (Luan's "airroll constante"; `held-left`/`held-right` in the former `aim-map.ts`, in git history, any pitch
  and yaw with the roll always on) is the slowest: 667–717 ms in most directions, slower than plain except around
  60°/120° where plain is at its worst, and 833 at 90° (85° gives 683, so that spike may be the 3-hold search's
  limit). Why: the 5.5 rad/s cap is on the whole spin, and holding roll keeps ~4.4 of it on the roll, so the nose
  tops out at ~3.3 rad/s instead of 5.5 (pitch alone reaches 5.5 after 0.5 s). What pays is a roll tap of
  0.15–0.2 s with pitch and yaw to put a corner in place, then letting go. For small corrections the cap isn't
  reached (both turn the nose alike for the first ~0.2 s), so held roll costs nothing there; whether it makes them
  easier to aim on a keyboard is not something the physics says.
- Roll at the touch (`contact.ts`, the wasm, a car at 1400 uu/s nose first, only its roll varied): where the ball
  is off the car's line sets where it goes (60 uu right: ~20° right); the roll moves that by 5–10° and changes the
  power by up to ~15% off-centre (flat face hardest), and changes the reach, since the hitbox is a plank (86 wide,
  39 tall) whose centre sits 21 uu towards the roof: off by 120 uu sideways it touches at 17 rolls of 24, 150 uu
  only with the roof towards the ball. Straight on, roll changes nothing (±1°).
- The page (2026-12-02, Luan: "pode tirar o porquê e os vôos até a bola"; what he needs is to practise) has two
  views, "Movimento" and "Girar parado", both drawn by `rig.tsx`. The flights and "Por quê" are gone from it; their
  findings above stand, and `flight.ts`, `flights.ts` and their tools stay for the research.
- The marks (`pnpm marks`, `tools/rotation/marks.ts` on `aim.ts`, written to `src/rotation/marks.ts`): from level
  and still, the nose onto a mark `delta` off it (30–180° in 30° steps) and `psi` around it (every 15°, and 36°
  and 144°, the corners; the left mirrored, yaw and roll negated), directional everywhere and plain too at 90°.
  Arrived counts from when the nose comes within 6° and stays, and it must come to rest within 1.5° (`rest` in
  `aim.ts`): with the 6° alone every plan, both ways, stopped 4–6° short, on the edge of the ball, which Luan saw.
  Each search takes 2–9 min; all 91 about an hour on 12 cores, detached. The 3-hold search alone can't stop on the
  centre off the axes without air roll (it gave 1117 ms at 45°), so `refine-marks.ts` then walks each plan (and the
  old 6° plans left in out/) by moving switches, swapping keys, dropping holds and inserting one (up to 6 holds),
  scored by arrival, or by how far from the centre it rests while it doesn't arrive; a few rounds take a minute.
  At 90° then: directional 500–525 ms every way; plain 500 at the corners (36°, 144°), 567 pitch alone, 650 yaw
  alone, 725 at 60°/120°. On the axes and corners the plainest plan (those keys, then the opposite ones) beat the
  grid's by up to 33 ms, so `refine-marks.ts` seeds it there (`straight`), for directional too. Centring cost the grid's plans up to
  25 ms. Best found, not proven optimal: a few marks are still uneven against their neighbours (30° at 90°: 317 ms).
- "Movimento" (Luan: the demos should be about the movement, not the ball and the distance; forget free air roll;
  see the concept, the force vectors on the car): the 90° marks, plain and directional side by side, two canvases on
  one clock, the direction picked on a dial seen from behind. The nose's tip runs on a 2.6 m sphere with its trail;
  at the tip, square to the nose, the box of pushes (W/S 130, A/D 95, corners 161), this tick's pitch and yaw parts
  and their sum, the roll as orange arcs, and the way to the mark; the mark is a 6° ring, with the game's ball beyond it as far as makes its edge 6° off its
  centre seen from the car (8.7 m), so "within the ball" is literally the nose inside the ball. The panel "visto de trás" draws it flat in the start's frame carried with the nose the shortest way,
  so only rolling turns the box there and the mark stays put, and splits the push into towards the mark ("pro
  alvo", or "freia" when it points back) and across it ("desvia"), as % of W/S. Bloom as in the Losfeld visualizer
  (`UnrealBloomPass` on `toneMapped: false` materials). Cars wear their team's paint, details too (`CarModel`'s
  `team`: the orange car's "Paint" material stayed blue when only "Body" was repainted).
- "O segredo" (`secret.tsx`, Luan: prove the vectors, without air roll, up against the side against the diagonal):
  three canvases on one clock, 90° and stopped with S alone, D alone and S+D (any corner, by the player's keys):
  567 / 650 / 500 ms, and a ball at 60° off the corner, 725, the bridge to "Movimento".
- Held to the game (2026-12-03, `check-game.ts`): Luan jumped in a private match and turned with S, W, D, A, S+D,
  W+A, roll (his directional air roll is on the mouse's side buttons, Mouse3 right and Mouse4 left), roll+S, S then
  W, with the key recorder on. Each flight played on `air.ts` from the replay's state with his keys stays within
  1–3° (RMS over ~1.5 s) of the replay's rotation for single keys, 3–6° for both at once; with the stick split as a
  round gate would (1/√2 each) the diagonals are 25–34° off. Read straight off the replay's spin: with S+D the pitch
  gains as fast as with S alone (1.14 rad/s per update either way, 130's 12.5 rad/s² over the replay's ~11 ticks
  between spin updates) while the yaw gains 0.73 of it (95/130), and the spin stops at 5.50 rad/s. So on a keyboard
  the keys add, as RocketSim has it, and the corner's 124% is the game's. The few degrees left are the replay's
  coarse spin and the clocks' line-up. Flips, double jumps, free air roll and walls aren't modelled; two flights
  outside the test (one against the side wall, one a hop barely off the floor) don't fit.
- Cameras (Luan, 2026-12-03: the feel of the game): every view starts where the game's ball cam would be with his
  settings (`CAMERA` in `play.tsx`), on the line from the ball through the car (`ballCam` in `rig.tsx`, the same
  sums as `Follow`), with the game's height of view (110° across a 16:9 screen, whatever the canvas's shape).
  Turning in place, ball cam doesn't move, so neither does the camera; dragging still orbits. Car cam (ball cam
  off) isn't offered: how the game's follows a car's pitch in the air isn't known here, and `Follow` only keeps
  its heading.
- Tornado spin (Luan, 2026-12-02: directional roll one way with the side key the other, Q+D; reverse, Q+A): across
  the 76 directional plans the two are held about as long (1187 against 1084 ticks of 6160), in taps, often both in
  one plan (90° at 60°: E+S+D 20 ticks, then Q+S+D 21), and no plan holds either throughout. Which way the roll
  goes against the side key isn't what pays; turning the box until a corner faces the ball is, then letting roll go
  for the brake. Held, it's the held air roll above: the cap goes to the roll.
- "Girar parado" (`practice.tsx`): a ball (a mark) placed by the dial and how far off the nose, or at random
  (Enter); you turn onto it from level and still, live at 100/50/25% speed, the first turning key starting the try.
  It ticks at 120 a second with the keys of each tick's own moment (`Input.heldKeysAt`), catching up to a second
  per frame, and ends once the nose is within the ball (6°) spinning under 0.5 rad/s (arrived: from when it came
  within for good, as the gabarito's), or after 5 s. Beside it, on the same clock, the gabarito (the mark's
  directional plan), which runs alongside while you turn; then both play back together, with the keys of each.
- "Sombras" (`shadows.tsx`, Luan, 2026-12-03, after an exercise seen on Instagram; meant to make landing on the
  wheels automatic): see-through Octanes come from ahead one at a time, every 5/3/1 s (Fácil/Médio/Difícil; he
  found 2 s too hard) or anything from 0.5 to 10 s by half seconds, each turned 30–60°,
  60–110° or 110–170° from the one before about a random axis; turn yours (the whole car, roll included) to fit
  each as it arrives. Graded by the angle of the one turn between the two (`degreesApart`): fitted within 15°,
  close within 30°, the nearest shadow coloured live. Your car keeps its spin between shadows, so stopping
  counts. Held fitted for 1 s (120 ticks in a row), the one coming rushes in over 0.2 s and the rest move up with
  it (Luan: no waiting once it's right): the shadows run on their own clock (`Round.clock`), the car's ticks
  unchanged, and a bar under the number fills meanwhile. Ten a round; the first turning key starts it, as in
  "Girar parado". No gabarito: the quickest keys to a
  whole orientation haven't been searched. Depth (Luan: the black background gave none): `Backdrop` in `rig.tsx`
  (a sky darkening up from a Klein-blue horizon, drei's `Grid` on a floor 3 m below), each car's soft shadow on the
  floor under it (`floorSpot`, tinted as the car), and gates along the way where a shadow is one, two and three
  intervals out. Only "Sombras" has them so far.

## Shot power ("Chute forte")

- Luan's question (2026-12-03): the hardest shot per situation (ground, air, flip or not); he supposed the hitbox's
  corner ("quina") hits hardest. RocketSim's car-ball touch (`Ball::_OnHit`) is Bullet's contact with restitution 0
  and friction 2 (the ball leaves with the touching point's speed, the car being six times heavier) plus the game's
  extra impulse: the relative speed of the centres times 0.65 (to 500 uu/s), 0.55 (2300), 0.30 (4600), along the
  centres' line with its height scaled by 0.35 and its part along the car's nose by 0.65. Its size never depends on
  where the car touches.
- Findings (`tools/shots`, Octane, still ball; not checked in the game): the ball leaves at ~1.4× the car's speed
  (1400 driving 69 km/h, 2300 driving 109). Hardest when the push's line (the touching point through the ball's
  centre) passes through the car's centre of mass and along its way: off the centre the car turns with the blow;
  off its way only part of its speed pushes. The Octane's centre of mass is at the bottom of its hitbox, so the
  point is the nose's low front edge, centred: in the air nose first, the ball's centre level with the centre of
  mass gives 116; 40 uu higher 109, lower 103; 30 uu to the side −6, 90 uu −12. A ball resting on the floor: driving,
  the nose's top edge touches and the ball rises 17° (109); a short hop (jump held 3–6 ticks, pressed 30–60 ticks
  before) gives 115–117, flat. So the corner is right only as the low front edge, for that reason.
- Flips: below 2300 the dodge's ~500 uu/s stays (1400: 69 → 101 km/h, the same pressed 4–12 ticks before the touch).
  At 2300 the cap at the end of each tick takes it back, so flipping before the touch gains nothing (16–20 ticks
  early lands on the roof: 95). Pressed on the touch's own tick, the impulse is in the car's speed when Bullet
  resolves the touch, before the cap: 136–139 km/h; with ±2 ticks of error, ~121 on average. The flip's spin adds
  little (≤ ~150 uu/s at the touching point: the nose's tip moves down, not ahead).
- A ball coming at the car adds nothing at 2300 (116–117 for 0–1500 uu/s): with restitution 0 its momentum is
  taken off the Bullet part, and the extra impulse's factor falls as the relative speed grows.
- Which flip below supersonic (`flips.ts`, a floor ball, each at its best hop, timing and line, ±2 ticks): front
  best. 1000 without boost: none 55, front 81, diagonal 76, side 66; 1400: 76, 101, 96, 85. With boost the car
  reaches 2300 before the touch anyway and they all give 117–121.
- A ball sent off the car's way (`angle.ts`, best of each, within 3°; 2300 / 1400 without boost): only the line
  (hitting the ball's side) 102/65 at 15–30°, 79/55 at 45°, nothing hard beyond. A hop keeps 108/71 to 30°. At 45°
  and over the car's way has to turn: the nose turned in the last ~0.2 s (steer 0.75–1, with the jump on the
  touch) 101 at 45°; a side flip toward where the ball goes, pressed 0–4 ticks before the touch, 108–112 at 32–44°
  (at 2300 its sideways impulse turns the car's velocity before the cap). 60°: 79/70 at best, 75°: ~55. Below
  2300 the flip's direction follows the angle: front to 15°, diagonal 30–45°, side beyond. Turning beforehand (the
  same run aimed at 45°) keeps the full 117.
- The page (Luan: no controls, in the way of "O segredo"; then: no text, the visual first): three scenes as tabs,
  four shots each with only their names, km/h and a bar. "Onde bater" (2300): the hop, driving in, the hop with a
  flip 20 ticks early, a powerslide onto the mirror. "Qual flip" (1400 without boost): front, diagonal, side, none.
  "Chute de lado" (45°, seen from above, the aim dashed from the ball): turned beforehand (`turn` rotates the
  hop's run), the side flip on the touch, the nose turned late, the line alone. Each draws the hitbox, the centre
  of mass (on top of everything) and, from the touch, the push's line and the car's way through its centre of mass
  (dashed): the hardest lays one on the other. The car is orange: Blue's disappears against the dark.

## Your kickoffs from the game ("Do jogo")

- Replays carry no inputs, and the car's state only changes every 33–59 ms, too coarse to time a speedflip, so
  Luan records his keys on Windows while playing: `tools/teclas/rlr-teclas.ps1` (C# in PowerShell, nothing to
  install) hooks the keyboard and mouse buttons (`WH_KEYBOARD_LL`/`WH_MOUSE_LL`), stamps each change with the
  high-resolution clock, and writes it only while `RocketLeague.exe` is the window in front (on losing it, every
  held key is written as let go). Codes are `KeyboardEvent.code`s and `Mouse0`/`Mouse2`, as `bindings.ts`, so
  the RLR Controls read them; they must match his game's. Copies live in his `Documents\RLR` for double clicking.
  Every second it also looks in `TAGame\DemosEpic` and `Demos`: a replay saved since it started, once its size
  holds still, becomes `jogo-<save time>.rlr` next to the keys (the keys file so far, a `# replay <name>` line,
  then the replay in base64; `splitBundle` reads it), so the page asks for one file instead of two from two
  folders. `-Demos` points it elsewhere for testing.
- Lining up (`matchKeys`): every press of jump shows in the replay as a jump, double jump or flip starting a
  frame or two later. Per stretch between the replay's gaps (the replay loses ~2 s across each goal replay, see
  the studio), the most common press-to-start difference is the clocks' offset; the car whose jumps match best
  is his.
- Fitting (`kickoffsOf`): for each kickoff he went for (from a kickoff spot, and within 400 uu of the ball in
  3 s), his keys are played on the physics from the spot (the same fresh start as `Attempt`) and compared with
  the replay's frames until the car nears the ball. The real start (between the countdown's last frame and the
  next) and the offset to a millisecond are what makes them agree best; the root-mean-square gap is shown as
  "física a N uu do replay", the measure of how far RocketSim can be trusted here. On made-up data the fit finds
  the start within 1 ms and every key on its tick.
- Loose speedflips (`looseFlipsOf`; he practises them anywhere in a private match, not off kickoffs): a jump
  from the wheels away from the walls, a flip within 0.4 s with a directional air roll held, outside kickoffs.
  Each is fitted from the replay's state (`carAt`, handed in so the module stays loadable in Node) half a second
  before the jump, the offset alone being searched. A private match with unlimited boost records 0 boost
  throughout, so a car that boosts in the window with 0 starts with 100 (without it every fit was 200–600 uu;
  with it the median is ~22 uu over 55 flips, 2026-11-28). It's compared with the centre recipe moved to his
  jump (`idealFrom`: his keys before the jump, the recipe's after, without boost if he didn't boost), graded only
  from the jump on; "ms atrás" is how much further the recipe's car got along his nose's direction 1.25 s after
  the jump, at its speed then (both on the physics, `lossOf`). The panel sums up all of them (jump→flip,
  forward still held at the flip, air roll, back after the flip).
- The kickoff is compared with the speedflip off its spot, to the side his air roll was on at the flip
  (`flippedRight`); the off-centre kickoffs have no recipe yet and are listed but can't be opened. Picking one
  plays his keys on the physics (an `Attempt` watching his holds), with the replay's car as an orange ghost
  (turned round to Blue's half if he was Orange) and the recipe's as the blue one; the report grades his keys
  against the whole recipe.

## The board

- A piece's `rot` is heading, nose and roll applied as a three.js Euler in
  "YZX" order, because a car's own X is ahead. Heading 0 faces +x;
  `headingTo` aims one at a point.
- Boost pads are the standard layout (`PADS` in `scene/field.ts`, read off a
  replay). A replay's own pads are matched to them by position.
- Dragging follows the pointer on a plane (the floor at the piece's height,
  or an upright one facing the camera with Shift) through window listeners,
  with the orbit controls off meanwhile. Each piece has an unseen larger
  sphere to grab, since a car is a few pixels wide from across the pitch.
- The handles are drei's `TransformControls` on an unseen proxy (Euler order
  "YZX", like `rot`), written back to the piece on each change; a whole drag
  is one undo step. The handles hear a press after the pieces and the pitch
  do, so `holding` (and the gizmo's `axis` under the pointer) keeps a press
  on a handle from also grabbing a piece or clearing the selection.
- The board lives in the URL hash (`#board=`, base64url JSON) and in
  `localStorage`; a hash on load opens it.
- Loaded models are shared between canvases: scale a group around one, never
  the model itself, or measuring it again on the next mount compounds.

## The telão

- `?telao=1` is the player as the RLCS co-stream's video wall (Luan's site's `public/stream/rlcs.html` shows it in an
  iframe, about 1500 px wide, clicked through OBS's Interact window): no home or doors, no Prancheta, Estúdio,
  full screen or "Jogar daqui"; the timeline, scoreboard, cameras and drawing stay, bigger. `&t=` seeks there on
  the first replay; `&escala=` sets the size (else the window's width over 1150, 1.15–2).
- The size is CSS `zoom` on the overlays only (scoreboard, bottom controls, the list), never on the canvas or the
  name tags, which are placed in the page's pixels. Chrome doesn't scale a zoomed box's percentage sizes back, so
  zoomed boxes are sized in px (`innerWidth / zoom`, `innerHeight / zoom`); with a percentage width the scoreboard
  and controls covered only 1/zoom of the width.
- The following cameras (Diretor, a player's) frame the play above the bottom controls: their height is measured
  (`covered`) and the camera's centre moved up to the middle of what's left (`setViewOffset` on a taller frame, set
  every frame since a resize puts the aspect back). A seek or a new shot cuts immediately. The followed car's name
  tag is hidden.
- The games come from the relay (`scripts/rlcs/rlcs.mjs` in the site's repository, port 8803): `GET /estado`
  (series and downloaded replays), `/replays/<id>.replay` (CORS is the relay's). Its base is `&rlcs=`, else the
  replay URL's origin when it's localhost, else `http://127.0.0.1:8803`. A pick opens in place (no reload) and
  rewrites `?replay=`, so a reload stays on it.
- Goal chips are RLR's own `replay.goals` (each to 6 s before and playing), not ballchasing's times.
- "Tática" (key 8, every mode, `Tactic` in `scene/cameras.tsx`): a still camera over the centre, the pitch lying
  across the screen (Orange on the right), and each car's and the ball's last 4 s as fading ribbons
  (`scene/trails.tsx`), read back from the replay each frame like everything that shows the past.
- **The Director** (Luan, 2026-12-11: the game's spectator "Director" camera as the default way to watch; `View`
  `director`, key 7, `scene/director.ts`): touches are found in the replay (the ball's velocity jumping by more than
  gravity's pull with a car's centre within 3.4 m; checked on two RLCS games: the last touch before 8 of 9 goals was
  the scorer, the ninth a defender's deflection 0.17 s before), then the cuts are planned once per replay, so
  scrubbing sees the same: follow the car of the next touch within 2.5 s, else the last toucher; a kickoff's
  countdown is on whoever takes it; a shot is held 1.8 s (0.8 s when another car touches within 0.5 s), never under
  0.8 s. Each shot is `Follow` with ball cam on and the Director's own camera (`DIRECTOR_CAMERA`); a new shot is a
  cut. `window.__diretor` has the touches and shots. The studio still switches to Luan's car once it finds the match.

## The studio

- `src/studio/sync.ts` lines a replay up with the stream's recording from the
  session the "Partidas" dock publishes in Luan's site repository
  (`content/matches/<id>.json`: the recording's start; `<id>.events.json`:
  each match's kickoffs and goals by wall clock), fetched from GitHub's API
  without a token. While the ball is in play a replay's time runs with the
  wall clock, but across each goal replay it loses about 2 s, so the replay is
  cut at its gaps into runs, each with the offset of its own kickoff (checked
  against the goals: off by ~0.03 s on 2026-11-05). Replay ids and the dock's
  match ids differ, so the match is found by its kickoffs and goals.
- The dock logs a second "goal" when the game's goal replay ends, with
  `replay-end` at the same moment; skip those.
- The video drives the playhead while it fills the screen (`Playback.driver`);
  otherwise the replay drives and the video keeps up, re-seeking on jumps
  (`Playback.jumps`) and when it drifts.
- `src/studio/lives.ts` reads Luan's lives folder (the layout of `scripts/videos.py`
  in his site's repository) through the File System Access API, keeping the
  folder's handle in IndexedDB (`rlr:studio`); without the API, an
  `<input webkitdirectory>`. A match's recording is the day's last one started
  before its replay was saved. Test it with a stand-in `showDirectoryPicker`
  whose handles fetch files from `samples/`.
- `src/studio/plays.ts` finds a live's plays worth a short, deterministically:
  points from the dock's events (Luan's goals with km/h and the game's stats,
  assists, saves) and excited lines in the live's transcript, fetched from the
  site's repository. A play is in the dock's seconds from the match's start;
  the player maps it to replay time with the sync once the match is found.
- Short mode (`short` in `Player`): the picture is a fixed 1080×1056 box of
  screen pixels (`STAGE`, divided by `devicePixelRatio`) at the top left, which
  OBS's Shorts profile (`brand/twitch/obs_shorts.py` in Luan's site's
  repository) captures 1:1 from the full-screen browser; keep the two in step.
  Recording switches OBS's profile and scene collection to "Shorts" and back
  (`intoProfile`/`backToLive` in `studio.tsx`), refusing while it streams.
- Commented videos: the normal studio's "Gravar um vídeo" does the same with the
  "Vídeo" profile (`obs_video.py`, 1920×1080: the whole screen, his camera at
  the bottom left as on the lives). In full screen the controls fade unless the
  pointer is in the bottom 30% of the screen (`useControlsWanted`), so turning
  the 3D camera doesn't bring them into the recording; keep the studio's own
  corner clear of the camera's.
- `src/studio/obs.ts` talks to obs-websocket v5 from the page:
  `CreateRecordChapter` needs OBS 30.2+ and a Hybrid MP4 recording.
- The headless test browser decodes no video at all (Format error even for
  VP8); test the studio's logic with a stand-in clock on `HTMLMediaElement`
  (`currentTime`, `paused`, `play`, `pause`) added by an init script.

## Checking a change

`pnpm exec tsc` and `pnpm build`. To rebuild models from the installed game:
`pnpm extract` (needs UE Viewer's `umodel_64.exe` in `tools/_umodel/win32/`, see
`tools/rl/extract.py`; `pnpm extract --arena` also exports Champions Field (Day) and builds the arena GLB), then `pnpm models`; `pnpm audio` rebuilds `public/audio` with `vgmstream-cli` and `ffmpeg`. To check the wheel assemblies, camera
and walls run `node tools/check-wheels.mjs`, `node_modules/.bin/jiti tools/check-camera.ts`
and `node_modules/.bin/jiti tools/check-shell.ts`. For pictures, a headless browser renders the
WebGL only with `--use-angle=swiftshader --enable-unsafe-swiftshader`.
