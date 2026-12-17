# Graffiti Rush — parkour prototype (Phase 7 city + final boss + menus, audio, cutscenes)

The Phase 4 wall run and wall jump were removed after Phase 5; traversal is vault, mantle and running wall climb.

Third-person parkour game built with **Three.js** and **Vite**, running in the browser over WebGL. The default level is the Phase 7 graffiti city (START → A → B → C → END). The old test sandbox is still available at `?level=sandbox` (for example `http://localhost:5173/?level=sandbox`).

## Run locally

```bash
npm install
npm run dev        # dev server with hot reload (opens the browser)
npm run build      # production build -> dist/
npm run preview    # serve dist/ locally
```

The game opens on the **main menu**. PLAY runs the opening cutscene, then starts Section A. LEVEL SELECT starts at any section. Click the game to capture the mouse. Esc releases it and pauses. `?flow=off` skips the menus, music and cutscenes and starts straight in gameplay (development).

| Key | Action |
| --- | --- |
| WASD | Move (relative to the camera) |
| Shift | Sprint (speed builds up from run 4.5 m/s to sprint 6.6 m/s) |
| Mouse / Wheel | Look around / zoom |
| C | Crouch (toggle). Standing up needs headroom; if blocked, the stand is queued and happens once clear |
| Shift + C | Slide, while sprinting at 5.3 m/s or more (otherwise it crouches) |
| Hold Space while moving | Hold-to-traverse. There is no standalone jump; nothing triggers from a standstill or without Space. The obstacle ahead picks the action: 0.45–1.1 m: vault. Ledges 0.95–1.65 m: mantle. Walls 1.65–2.45 m: running wall climb. Designated swing bars (city only): run at the bar and hold Space to swing across the gap |
| F | Take cover at a nearby valid surface (never automatic) / leave cover |
| In cover: A / D | Move along the cover (screen left / right); stops at edges |
| In cover: W at an edge | Take the transition shown: dash to the next cover across a gap, go round an outer corner, or turn into an inner corner |
| In cover: S | Step away and leave cover |
| Hold RMB | Aim over the right shoulder (closer camera, narrower view, crosshair). Walk speed, no sprint. In cover: aim over low cover, or step out at a high-cover edge |
| LMB (hold) | Fire, automatic while held. Without RMB it fires from the hip (gun raised, body turns to the aim) |
| R | Reload |
| Backspace | Back to the current checkpoint (city) / respawn (sandbox) |
| Esc | Pause (Resume / Settings / Restart / Main menu). Inside menus: back. During a cutscene: skip |
| Enter / Space | Skip a cutscene (or click SKIP) |
| Enter | Retry the boss after being defeated (`?flow=off` only; otherwise the defeat screen) |
| ` (backquote) | Toggle the developer panels (controls help, speed, animation debug) |

## Graffiti City level (Phase 7)

One continuous route, about 230 m long, with ordered checkpoints (forward-only). Falling into a street or gap outside the route's ground zones respawns you at the last checkpoint.

- **START**: a courtyard (z = 4…14). The START neon sign is over the alley entrance.
- **Section A, Urban Parkour District**: a linear route held in by buildings, fences and parapets.
  - Alley: vault a jersey barrier and pallets, mantle a 1.35 m brick wall, crouch under a duct.
  - Yard: mantle a dumpster and then a container, then wall-climb onto the garage roof.
  - Roofs: vault a roof duct, cross a plank, mantle onto a higher roof, then **swing bar 1** across a 1.8 m gap.
  - Viaduct: mantle onto the viaduct deck, vault a trolley, mantle the equipment housing, drop to the last roof.
  - Last roof: vault a pipe bundle, then **swing bar 2** onto the skate-park terrace.
- **Section B, Skate Park Arena**: an open walled park with a bowl, a half-pipe, quarter-pipes, rails, a raised stand, containers and banks.
  - The curved parts are visual; their walkable or climbable parts are boxes.
  - Low cover: barriers, manual pads, the bowl rim. High cover: utility boxes, columns, containers.
  - The gate barrier at the far end (vault) leads to C.
- **Section C, Multi-Story Structure**: a four-floor concrete frame (floors at 4 / 8 / 12 / 16 m) around an open central void.
  - Each floor has stairs. Parkour alternatives: a double wall climb onto L1, mantle chains (L0→L1, L1→L2, L2→L3), and an I-beam with a suspended platform across the void at L2.
  - Steel frame, scaffolding and a crane are decoration. END is a platform on the roof strip.

Swing bars: the `Run And Swing.fbx` clip is baked onto the rig like the other traversal clips. While hanging, the hands are pinned procedurally to the bar.
- A swing starts only on a designated bar: approach within about 45° of square, at least 2 m/s, holding Space.
- The landing must be valid; otherwise there is no swing and you drop into the gap (respawn).
- Design rule: gap up to 2.0 m, bar 0.6 m past the take-off edge and 1.75 m above it.

Visuals: procedural canvas textures (concrete, brick, facades, asphalt, metal, wood, chain-link), plus graffiti, poster and neon atlases. All words are invented; there are no real brands or logos.
- Toon materials with ink outlines.
- Geometry is merged per section and material (about 60 meshes, 38k triangles); the backdrop has no colliders.
- One shadow-casting sun plus a hemisphere light. Sky and fog are lavender.

## Menus, HUD, audio and cutscenes

- **Main menu** (artwork `assets/UI/MENU.jpg`): PLAY, LEVEL SELECT, SETTINGS, CREDITS. There is no EXIT button, because a browser tab can't close itself.
- **Level select:** five level cards. Only **Level 1 (Graffiti City)** is playable; Levels 2–5 are locked (greyed out, lock icon, no action). SELECT on Level 1 opens the **zone screen**, which shows Level 1's three zones and their progress: Zone 1 Urban Parkour District → Zone 2 Skate Park Arena → Zone 3 Multi-Story Boss Arena. Zones can't be picked: START LEVEL 1 always begins at Zone 1, and later zones are reached by playing through (the existing forward-only checkpoints). Level complete = boss defeated.
- **HUD:**
  - player HP bar with numbers, damage flash, shake and a low-health pulse at 30 % or less;
  - UZI ammo (magazine / reserve), reload bar and status, from the existing weapon;
  - crosshair while aiming or hip-firing;
  - objective (top left), location (top centre);
  - boss bar with portrait, name, HP numbers, a trailing damage "chip" and a DEFEATED state, shown only during the encounter.
  - The portraits are cropped from `assets/UI/HPBAR.jpg` and `BOSSHPBAR.jpg`.
- **Pause** (Esc, or losing the mouse capture): RESUME, SETTINGS, RESTART (the current run's section), MAIN MENU. Gameplay is frozen while paused.
- **Settings** (saved in localStorage): Master / Music / SFX volume, mouse sensitivity (0.25–3×), graphics quality. Quality levels:
  - Low: 0.75× resolution, no shadows;
  - Medium: 1×, 1024 px shadows;
  - High: up to 2×, 2048 px shadows.
- **Victory / Defeat screens** (victory backdrop `assets/UI/ENDGAME.jpg`): run time, start section, checkpoints reached, respawns, boss attempts, boss fight time, boss HP left (defeat only), damage dealt / taken, shots fired, boss hits (head) and accuracy against the boss. Defeat RESTART retries the fight from the arena entrance; victory RESTART replays the run's section.
- **Sound effects:** the UZI and boss gunfire use the recordings `assets/MUSIC/playergunsound.mp3` and `BOSSgunsound.mp3` (one short faded slice per round, with voice limits and a compressor on the SFX bus). The rest are synthesized with Web Audio: reload, empty click, aim in / out, footsteps (cadence follows speed), landing, vault / mantle / wall climb / swing / slide, UI clicks and transitions, damage, boss warnings (laser track, lock beeps, slam rumble), boss shots, slam impact, boss hit / defeat, victory and defeat jingles. Each sound has a voice limit and a retrigger gap, so automatic fire never stacks up. All of them go through the SFX volume.
- **Music** (Web Audio; starts on the first click or key): `assets/MUSIC/SONGLOOP.mp3` for the menus and gameplay, `SONGBOSSLOOP.mp3` from the boss intro until victory or defeat. Tracks crossfade, and only one track plays at a time. Master / Music / SFX buses. There are no SFX files, so the UI clicks, shots, hits and hurt sounds are tiny synthesized placeholders.
- **Cutscenes** (in-engine camera moves, letterbox, captions, SKIP):
  - **Opening:** skyline, rooftops, elevated railway, construction site, then a hand-off onto the gameplay camera at A0.
  - **Boss intro** (first attempt of a run): plays while the boss rises. The player is locked and the boss can't be damaged. Shows the name card, then hands back to the camera facing the boss. The boss AI starts when the cutscene ends or is skipped, exactly once. Retries skip the cutscene.

## Final boss (Section C arena)

The boss kneels at the back of the arena. It wakes when you step onto the arena floor under the open void.
- **Intro:** it rises and the boss banner shows. It can't be damaged during the intro.
- **Ranged burst:** a red laser tracks you, then **locks and blinks** for 0.5 s. Then it fires a burst along that line. To evade, keep moving sideways or put cover between you and the boss.
- **Slam:** only when you are close. A red ring on the floor fills up over 1.2 s, then a shockwave hits everything inside it. To evade, leave the ring.
- **Attacks (final polish):** fast snap burst (short laser, 3 shots), normal burst, heavy burst (long, from half health), area slam (ring) and a short-range stomp (small ring, quick wind-up). The boss picks among the attacks that are valid at the current range at random (weighted), and never uses the same one three times in a row. It circles you instead of standing idle, and gets faster with shorter recoveries below 50 % and 25 % health. Bursts are longer and the aim keeps chasing you (up to 26°/s) while the boss walks forward, so sprint sideways or use cover. **Roar:** a 2.4 s charge (red glow, 9 m red ring, rising roar, "ROAR!" warning), then a 40-damage blast on anyone inside the ring who the boss can see. Get out of the ring, or put a wall or cover between you. Every attack still has a laser or ring warning.
- **Rules:** each attack can damage you once. The boss recovers briefly after every attack, and is staggered if it takes enough damage quickly. Below half health it telegraphs faster and fires longer bursts.
- **Damaging it:** UZI shots hit its body (head ×1.5). Walls and cover in between block them.
- **Health and ammo:** the boss has 450 HP; you have 100 HP. Ammo is refilled when the fight starts, and there are two green ammo stations on the arena floor (+64, 12 s cooldown).
- **Defeated:** the defeat screen appears. RESTART retries the encounter at the arena entrance. With `?flow=off`: press Enter, or wait 6 s.
- **Victory:** the boss kneels and topples, and its gun drops. The encounter is marked complete.

For the final UI, `game.bossEncounter` exposes:
- `getState()`: `{ state, completed, time, attempts, boss: { hp, max, state, … }, player: { hp, max, alive } }`;
- `on(type, fn)` for `state`, `start`, `combat`, `bossDamaged`, `playerDamaged`, `playerDefeated`, `restart`, `victory` and `ammo`.

All tuning values are in `src/boss/bossConfig.js`.

The boss gun model (`ENIMYBOSSGUN.glb`) is very heavy: 2.5 M triangles, 188 MB. It streams in the background after the game starts, and it doesn't cast shadows. `?bossgun=off` skips it, and the shots then come from the hand.

## Weapon (Phase 6)

The existing `assets/models/uzi.glb` is loaded read-only. Its skin is the identity, so a copy of its geometry is drawn as a plain mesh with the original material and textures. It is scaled to 0.44 m and mounted in `RightHand`. The mount is computed from the finger bones, and fine offsets are in `src/weapon/weaponConfig.js`. All weapon numbers live in that file: stats, mount, poses, aim camera and effects.

There are no weapon animation clips, so holding poses are procedural. Two-bone arm IK and a spine twist run on top of the existing clips:
- **carry** (low ready) while moving, crouching and in the air; lighter while sprinting and sliding;
- **cover hold** (muzzle up) in the back-to-wall cover clips;
- **aim**: barrel on the aim point, left hand on the gun;
- **reload**: gun tilted, left hand at the magazine;
- **parkour**: no pose; the clip drives the arm and the gun stays in the hand.

Shots are hitscan from the muzzle toward the crosshair point, against the level's collision boxes. Feedback: muzzle flash and light, tracers, impact sparks and marks, gun kick, camera kick and climb. Firing is blocked (red crosshair) when cover or a wall is in front of the muzzle, the gun is inside geometry, or the camera is inside geometry. `WeaponController` emits `shot` / `hit` / `reload` / `empty` events, and `registerTarget({ box, onHit })` is the hook for Phase 7 combat. There is no damage model yet.

Magazine 32, reserve 128, reload 1.7 s. Firing on an empty magazine auto-reloads, and ammo never goes below zero.

Priorities:
1. parkour action: weapon lowered, no aim or fire, reload paused;
2. slide: no aim or fire;
3. cover enter / exit / transitions / turns: no aim or fire;
4. cover idle / move: aim from cover only (low: over the top; high: at an edge);
5. free movement.

Aiming never starts or interrupts parkour.

## Structure

```
index.html, vite.config.js, package.json
assets/models/playercharactor.glb   original Tripo character (never modified)
assets/animations/*.fbx             Mixamo clips (FBX Binary, Without Skin, 30 fps)
src/
  main.js                 entry point
  style.css               HUD styles
  core/config.js          all tuning values (movement, camera, physics)
  core/Input.js           action-based keyboard/mouse input + pointer lock
  core/Game.js            renderer, scene, lights, main loop, system wiring
  core/GameFlow.js        menu / cutscene / playing / paused / summary modes, runs, run stats
  audio/AudioManager.js   Web Audio buses, looping music with crossfades, placeholder SFX
  ui/Menus.js             main menu, level select, settings, credits, pause, victory / defeat
  ui/Settings.js          volumes, sensitivity, graphics quality (localStorage)
  cinematics/CutscenePlayer.js  camera-shot cutscenes with captions, skip, hand-off to gameplay
  cinematics/shots.js     opening and boss intro shot lists
  assets/AssetLoader.js   GLTF loading with progress (DRACO/KTX2 hook point)
  character/Rig.js        Mixamo-named bone map, rest pose, rig-space rotations
  character/CharacterModel.js  load + auto-orient/scale/center, fallback mannequin
  character/ProceduralAnimator.js  fallback only, used if the clips fail to load
  animation/Retargeter.js          bakes Mixamo clips onto the player rig
  animation/AnimationLibrary.js    clip list, segment detection, loading
  animation/CharacterAnimator.js   animation state machine, speed blend, crossfades
  parkour/ObstacleProbe.js         obstacle scan: height, depth, width, clearance, landing
  parkour/ClipAnalysis.js          bake-time analysis of traversal clips (contacts, root path)
  parkour/ClipPool.js              per-action clip pools, random pick without repeats
  parkour/ParkourController.js     vault / mantle / running wall climb, validation
  cover/CoverController.js         cover: detection, movement along cover, edges / corners / gaps
  weapon/weaponConfig.js           UZI stats, mount offsets, poses, aim camera, effects (all weapon numbers)
  weapon/WeaponModel.js            loads uzi.glb (read-only) into gun space, mounts it in the right hand
  weapon/WeaponPose.js             procedural holding poses: spine twist + two-bone arm IK
  weapon/WeaponController.js       aim / fire / reload state, hitscan, obstruction, recoil, Phase 7 hooks
  weapon/WeaponEffects.js          muzzle flash + light, tracers, impact sparks and marks (pooled)
  weapon/raycast.js                3D ray / segment vs collision boxes
  character/PlayerController.js    momentum movement, state machine, traversal hand-off
  camera/ThirdPersonCamera.js      over-the-shoulder follow cam with wall collision
  world/CollisionWorld.js AABB kinematic collision (step-up, ground snap)
  world/Level.js          level entry: city (default) or the sandbox course (?level=sandbox)
  world/LevelProgress.js  checkpoints, out-of-bounds respawn, END
  boss/bossConfig.js      boss tuning (health, attacks, telegraph times, arena trigger / leash)
  boss/Boss.js            boss state machine, movement, attacks, hitboxes, damage
  boss/BossAnimator.js    baked Mixamo clips on the boss rig + procedural aim / two-hand gun hold / flinch / topple
  boss/BossFX.js          laser sight, slam ring, shockwave, tracers
  boss/BossEncounter.js   encounter flow (trigger, intro, victory, player defeat / retry), ammo stations, state API
  combat/PlayerHealth.js  player health, one hit per attack, short invulnerability
  world/city/CityTextures.js   procedural canvas textures + graffiti / poster / neon atlases
  world/city/CityKit.js        batched geometry builder (boxes, walls, stairs, decals, props) + camera ray target
  world/city/SectionA.js / SectionB.js / SectionC.js / Backdrop.js   the level sections
  world/city/buildCity.js      builds the sections, returns the route (checkpoints, zones, swing bars, END)
  ui/HUD.js               loading screen, click-to-play, controls, speed/state, crosshair + ammo
```

`vite.config.js` uses `assets/` as Vite's `publicDir`. Models are served as-is at `/models/...` and copied unchanged into `dist/`. It also provides `virtual:animation-manifest`, a list of `assets/animations/*.fbx` made at dev/build time. Adding a clip file needs no code change; in dev the page reloads.

## Character notes

- The GLB has 1 skinned mesh (8,451 vertices, about 12.6k triangles), 1 PBR material (base color 4K, roughness/metal 2K, normal 4K), a Mixamo-named skeleton (53 skinned joints) and **no animation clips**.
- The source model is about 0.98 units tall and faces +X. At load time it is auto-oriented to +Z (using the toe bones), scaled to 1.8 m and placed with its feet on y = 0. The original file is never touched.
- The animation clips are retargeted at load time, so neither the GLB nor the FBX files are modified (see below).

## Animation system

**Retargeting** (`Retargeter.js`). Mixamo clips are authored on Mixamo's default skeleton. Each bone's rotation *relative to its own rest pose* is transferred in character space onto the player rig. This corrects the player rig's differently twisted right-arm bones, which made raw Mixamo clips unusable by bone name alone. Hips motion is scaled by the hip-height ratio (0.80 m vs 1.04 m). At bake time each clip is also:
- made in place (Sprint.fbx had 3.3 m of forward travel per cycle),
- re-aimed so the torso faces forward (Mixamo's idle, jump, fall and land clips use a 40° angled stance),
- aligned so the feet sit on the ground,
- trimmed using foot-contact detection: Jump.fbx becomes the takeoff only, and Land.fbx starts at touchdown.

**Measured speeds on this rig** (planted-foot speed): walk 1.16, run 3.19, sprint 4.19 m/s. Gameplay speeds (Phase 3 tuning: run 4.5, sprint 6.6) play the clips at about 1.41× and 1.58×, stride-synced so the feet stay planted.

**State machine** (`CharacterAnimator.js`): `locomotion` (idle/walk/run/sprint blended by speed), `jump`, `air` and `land`, with crossfades between them.
- Clip weights always sum to 1, so the rig never blends toward the T-pose.
- Walk, run and sprint share one stride phase, aligned on the left heel strike.
- The phase advances by ground speed ÷ stride length, so feet stay planted.
- Landing plays the land clip only for hard, slow landings. Running landings blend straight back into the run.
- A small lean into turns, pivoting at the feet, is layered on top.

## Crouch & slide (Phase 2)

**Collision heights:** standing 1.8 m, crouch 1.5 m, slide 0.9 m (radius 0.32 m). Every posture change is checked against the level first (`PlayerController.canFit`).

**Crouch:** C toggles crouch on the ground; it can't be started in the air. Speed is 1.15 m/s and you can move in any direction. The camera pivot drops smoothly from 1.55 m to 1.15 m. Standing up is refused under a low ceiling: the HUD shows "stand blocked", and you stand automatically once clear. Jumping from a crouch stands up first, and only if there's headroom.

**Slide:** Shift+C while sprinting.
- Adds a 0.5 m/s boost, capped at 7.4 m/s, then loses 3.2 m/s² to friction.
- Steering is limited to 1.1 rad/s.
- Walls stop it.
- Ends below 2.4 m/s or after 1.6 s. From a full sprint (6.6 m/s) it covers about 7 m in 1.5 s.
- During the drop-in, the capsule height follows the slide clip's real head height (1.7 → 0.9 m in 0.31 s). Sliding too late into a bar hits your head on it.
- When it ends, you stand if there's room. Under a 1.5–1.8 m ceiling you end up crouched, and stand automatically once clear. Under a ceiling lower than that you keep sliding at 1.6 m/s until one of those fits.
- C does nothing mid-slide.

**Animation states added:** `crouch` (Crouching Idle ↔ Crouched Walking, blended by speed with stride-synced phase), `crouchEnter` (Standing To Crouched, from a standstill), `crouchExit` (Crouch To Stand, from a standstill; it cuts short if you start moving), `slide` and `slideExit`.
- The Running Slide clip is split by the body's height curve into three parts:
  - the drop (0–0.50 s), played at 1.6×;
  - the low hold (0.50–0.73 s), stretched over the slide and advanced by how much speed has been lost;
  - the get-up (0.73–1.53 s), which crossfades into running.
- A slide that ends crouched fades into crouch instead.
- Each Mixamo transition clip is re-aimed from its start pose's facing to its end pose's facing, so it lines up with the idles it connects.

**Debug panel** (top right, toggle with `): the current state, the movement state, speed, playback rate and phase, the active transition, and every active clip with its weight.

## Vault & climb (Phase 3)

**Clip pools.** Traversal clips are found by file name, `<Prefix>_NN.fbx`, so new variations are added by dropping in a file:

| Pool | Prefix | Files now |
| --- | --- | --- |
| lowVault | `LowVault` | LowVault_01 |
| runningVault | `RunningVault` | RunningVault_01 … _04 |
| highVault | `HighVault` | (none) |
| speedVault | `SpeedVault` | (none) |
| mantle | `Mantle` | Mantle_01 |
| wallClimb | `RunningWallClimb` | RunningWallClimb_01 |

**Clip analysis** (`ClipAnalysis.js`). Traversal clips keep their root motion. At load time each clip is measured on the rig:
- take-off, landing and hand-plant frames;
- the obstacle height it was authored for;
- approach and exit speed;
- for ledge clips, the grip point, the wall plane and the ledge top;
- the joint path of every frame, used later for collision checks.

**Selection** (`ParkourController.js`). When an obstacle is detected ahead (`ObstacleProbe.js`):
- Pools are tried in an order set by speed:
  - below 5.0 m/s: low vault first;
  - sprint: running vault;
  - above 6.0 m/s: speed vault;
  - tall obstacles: high vault first.
- Within a pool the order is random, and the last clip used goes to the end, so a variation never repeats while another one fits.
- A clip is compatible only if it meets all of these:
  - its speed can be matched (playback 0.8–1.25×, approach stretch 0.8–1.35×);
  - its obstacle height can be adjusted to this one (−0.25 … +0.2 m);
  - its hand lands on the top;
  - its body path leaves room for the obstacle's depth and width;
  - the landing height fits.
- Each candidate is then simulated at its own trigger point. Every joint on every frame is tested against the level. Planted feet must stay on the floor. The end pose must fit.
- Only clips that pass can be picked. If none passes, nothing happens.

**Trigger (hold Space).** Holding Space while moving (≥ 1.5 m/s) checks the obstacle ahead every frame. The action it suits starts at the clip's trigger distance, or straight away if you are already a little closer. After an action there is a 0.2 s cooldown before the next one. The ledge grab, mid-air catch, hang and climb-up were removed in Phase 4. The only airborne action is a mantle when you are close to a ledge.

**Speeds.** Vault playback 0.9–1.5×; mantle 1.9× (about 0.5 s); wall climb 1.35–1.7× (about 1.0 s). Mantles and wall climbs carry 75% of the entry speed (capped at run speed) into the next stride. They no longer stop dead.

**Motion.** During an action the parkour controller owns the body. Crouch, slide and a second action are locked out.
- The clip's root path is mapped into the world:
  - vaults: the approach is stretched or squeezed so the hand lands on the top, and the body is raised or lowered only while airborne;
  - ledge clips: anchored to the real wall face and ledge top.
- An entry offset blends out over the crossfade, so nothing teleports.
- Exit speed and facing are handed back to normal movement.

**Transitions:**
- Run + Space → Low Vault → Run
- Sprint + Space → Running Vault → Sprint
- Run + Space → Mantle → stand or crouch
- Run + Space at a medium-high wall → Running Wall Climb → Run

## Cover (Phase 5)

`CoverController.js`. F scans 32 horizontal rays at 0.45 m and takes the nearest face. It must be within 1.3 m of the body and within about 83° of the character's or the camera's facing. It must also meet all of these:
- it is a flat vertical face, solid from 0.45 m to 0.85 m (posts, bars and gaps underneath don't count);
- its top is at least 0.9 m above the floor;
- it is at least 0.6 m wide around the cover spot;
- the floor in front of it is level;
- the body fits at the spot;
- the straight path to the spot is clear for the body.

Because the ray stops at the first face it hits, cover can't be taken through a wall.

**Low and high cover.** Below 1.45 m the cover is low and the character crouches. From 1.45 m up it is high and the character stands. Flush blocks form one surface, and the height is re-read as you move, so a low section running into a high one switches between crouching and standing.

**In cover the controller owns the body.**
- Every step is checked against the level.
- The body stays 6 cm off the face.
- It stops 0.22 m inside a face end, and 0.62 m short of anything ahead, so the arms don't reach into it.
- Enter, exit and transitions are short interpolated paths (0.2–0.45 s), so nothing snaps.

**Transitions**, taken with W at an edge (the prompt at the bottom of the screen shows what W does):

| Transition | When it is offered |
| --- | --- |
| Gap | The next cover facing the same way is up to 3 m along the line and nothing is in the way. It is a crouched dash at 3.2 m/s. |
| Outer corner | The side face of the same cover is deep enough (at least about 0.7 m). Thin walls have plain edges. |
| Inner corner | A wall at right angles blocks the way. |

**Priorities.** Each frame the order is:
1. a running parkour action;
2. cover;
3. F, to enter cover;
4. hold-Space parkour;
5. normal movement.

F is ignored in the air, while sliding and during a parkour action. In cover, Space, C and Shift+C do nothing, so you leave cover (S / F) before vaulting or sliding.

**Animation.** With the cover clips present, low cover uses Crouched Sneaking Left / Right, and high cover uses Left / Right Cover Sneak. The character keeps its back to the wall, and the visual is shifted toward the wall by the clips' measured upper-body depth. The idle is a held frame of the sneak itself, so stopping and starting doesn't pop. Reversing direction plays Standing / Crouch Cover Turn; the standing turn's 0.22 m sideways root motion moves the body. Movement speed is 0.85 m/s low and 0.95 m/s high, so the clips play at about 1.1×. Gap dashes, outer corners and the exit step still use the crouch-walk / walk fallback.

Without those files, cover falls back to the old behaviour: crouch idle / crouch walk for low cover, idle / walk for high cover, facing along the cover. The lean into turns is off in cover.

## Level legend

| Color | Block type |
| --- | --- |
| Orange | Main route (Phase 1): vault block, 1.2 m blocks to mantle, gaps (no longer jumpable) |
| Light orange | Vault-height obstacle |
| Grey/white | Platforms, stairs, raised walkway with 1.5 m gaps, narrow beam |
| Teal | Cover: low (0.9–1.45 m) and high (≥ 1.45 m) |
| Blue | Two long 4 m tall walls (x = 17 / 21) |
| Yellow | Slide-only obstacles: 1.0–1.1 m clearance |
| Purple | Crouch obstacles: 1.6 m clearance (crouch or slide under) |
| Green / white floor marks | Start pads, slide line, 1 m distance marks |

**Phase 2 course** (to the right of the blue walls, x = 26–50; each lane starts at a green pad and runs toward −Z):
- x = 28: slide test lane, with distance marks from the slide line.
- x = 33: three slide bars, then a 4 m slide slab.
- x = 38: crouch bar, an 8 m crouch tunnel, a dog-leg crouch tunnel, and a wall with a crouch-height opening.
- x = 44: narrow 1 m corridor with a crouch section and a slide slot.
- x = 49: combined course. Sprint → slide under the bar → the slide carries you into a crouch tunnel → stand → jump up → 2.5 m gap → step up.

The original far-left slide bar (x = −14) and tunnel (x = −19) are unchanged. They are now slide-only obstacles.

**Phase 3 course** (left side, x = −23 … −53; lanes start at green pads at z = 22 and run toward −Z):
- x = −23: side-vault posts, 0.7 m wide at 0.75 / 0.84 / 0.9 m. Low Vault swings its legs past the post's end, so it only fits posts like these.
- x = −29: low vaults: 0.55 bench, 0.7 wall, 0.85 crate, 0.6 × 1.0 m planter, 0.95 wall.
- x = −35: running-vault sequence. Six barriers, 0.75–1.0 m, 9 m apart. Sprint through to see the variations.
- x = −41: mantle platforms at 1.0, 1.25 and 1.5 m.
- x = −47: high walls at 1.9, 2.3 and 2.7 m, plus a 3.6 m wall. Run and hold Space to wall-climb the 1.9 and 2.3 m walls; the taller ones are out of reach.
- x = −53: combined route. Vault → vault → mantle onto a 1.3 m deck → wall climb onto the roof → drop down → final vault.

**Phase 5 cover course** (x = −4 … −42, pads at z = −38):
- x = −8: a 10 m low wall (1.0 m), then a 10 m high wall (1.9 m). Further on (z = −64) there are things that are not cover: a 0.6 m block, a post and a bar on posts.
- x = −21: connected flush sections at 1.0, 1.8, 1.25 and 2.2 m. Behind them, a row of 1.1 m covers with gaps of 1.0, 1.6 and 2.4 m.
- x = −34: an L-shaped low wall (an outer corner at the arm, an inner corner behind it), a 1.6 m low box and a 2 m high box to go round, and a 4 m wall with plain edges.

The older cover blocks at x = 6–13 (z −2 … −21) work as cover too.

On the Phase 1 main route, Space near the 0.9 m block vaults it and Space near the 1.2 m blocks mantles them. The gaps can't be crossed any more, because the standalone jump was removed.

## Known limitations

- City: the half-pipe, bowl and quarter-pipes can't be ridden. Their curved surfaces are visual, and the walkable or climbable parts are boxes.
- The swing has one clip, at one bar height (about 1.75 m above the take-off floor; it adapts to bar heights of −0.25 / +0.35 m and landings of −0.8 / +0.25 m).
- Headless browser testing ran on SwiftShader (software rendering, about 2–3 FPS), so real-GPU frame rate was not measured.
- Collision uses axis-aligned boxes only, so there are no ramps or rotated geometry yet.
- No start or stop clips. Starting from idle and stopping from a sprint (about 0.3–0.4 s each) are crossfades, and the feet slide noticeably during them. Steady run and sprint drift by only 1.5–2.5%. Fix: add Mixamo "Run To Stop" and "Start Walking"/"Start Running" clips.
- No turn or strafe clips. The character always faces its movement direction, with a lean into turns. A sharp 180° reversal skids, then turns, with no turn animation.
- There's no foot IK, so feet don't adapt to uneven ground. The tail has no bones and follows the hips rigidly.
- The Crouched Walking clip is a taller, stooped sneak (head at about 1.45 m) compared with the squat of Crouching Idle (about 1.08 m). The body rises a little when you start moving while crouched. Its torso is also turned about 40° from the walking direction, as authored. A lower crouch-walk clip would fix both.
- The slide has no separate start clip. It begins from the running pose and drops in over about 0.3 s. There's no slide-to-crouch clip either; that transition is a crossfade.
- In tight crouch tunnels the camera pulls in very close to the character, because of camera collision with the roof and walls.
- Pools: `highVault`, `speedVault` and all wall pools have no clips yet. Mantle, wall climb and low vault have one clip each, so those actions don't vary yet.
- LowVault_01 is a side vault: its legs swing out past the end of the obstacle. It only fits obstacles ending 0.15–0.35 m to the character's left, such as the x = −23 posts. Wide walls use the running-vault clips. It also drifts 0.4 m sideways.
- RunningVault_02 fits only thin obstacles (legs low). RunningVault_01 (dive roll) is lifted up to 0.24 m during the roll so the large head stays above the floor.
- Matching clip speed can slow a full sprint (6.6 m/s) by up to about 30% during a vault. Exit speed comes from the clip × rate (2.5–4.2 m/s), then speeds back up.
- No standalone jump: gaps on the Phase 1 / Phase 2 routes can't be jumped any more. JumpToHang_01, HangIdle_01 and ClimbUp_01 are still in `assets/animations/` but are no longer loaded.
- The running wall climb fits 1.65–2.45 m walls. Taller walls are out of reach.
- Cover only works on axis-aligned box faces, because the collision has no rotated geometry.
- Cover has no corner-wrap, step-into-cover or crouched-run clips. Gap dashes, outer corners and entering / leaving use fallback clips. The character mesh's coat-like lower part brushes into the wall in cover.
- Weapon poses are procedural; there are no armed locomotion clips. While aiming and strafing, the legs play forward or backward locomotion with the body turned up to 45°. The reload is a pose, not a hand-animated magazine swap. Aiming from cover uses the standing idle (no lean or peek clips).
- The large hood hides part of the gun in the aim camera.
- No mantle onto deep blocks lower than 0.95 m; those are vaulted only if 1.2 m deep or less.
- The camera can sit close to the character at walls.
- The 4K textures are heavy for the web. A compressed runtime copy is planned (see the next steps).
