# Parkour Prototype — Phase 2 (crouch & slide)

Third-person parkour sandbox built with **Three.js** and **Vite**, running in the browser over WebGL.

## Run locally

```bash
npm install
npm run dev        # dev server with hot reload (opens the browser)
npm run build      # production build -> dist/
npm run preview    # serve dist/ locally
```

Click the game to capture the mouse. Press Esc to release it.

| Key | Action |
| --- | --- |
| WASD | Move (relative to the camera) |
| Shift | Sprint (speed builds up from run 3.8 m/s to sprint 5.7 m/s) |
| Space | Jump (hold for full height, tap for a short hop) |
| Mouse / Wheel | Look around / zoom |
| C | Crouch (toggle). Standing up needs headroom; if blocked, the stand is queued and happens once clear |
| Shift + C | Slide, while sprinting at 4.6 m/s or more (otherwise it crouches) |
| R | Respawn (debug) |
| ` (backquote) | Toggle the animation debug panel |

F and LMB are already bound as actions in `src/core/Input.js`, but they do nothing yet. They are planned for later phases.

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
  assets/AssetLoader.js   GLTF loading with progress (DRACO/KTX2 hook point)
  character/Rig.js        Mixamo-named bone map, rest pose, rig-space rotations
  character/CharacterModel.js  load + auto-orient/scale/center, fallback mannequin
  character/ProceduralAnimator.js  fallback only, used if the clips fail to load
  animation/Retargeter.js          bakes Mixamo clips onto the player rig
  animation/AnimationLibrary.js    clip list, segment detection, loading
  animation/CharacterAnimator.js   animation state machine, speed blend, crossfades
  character/PlayerController.js    momentum movement, jump, state machine
  camera/ThirdPersonCamera.js      over-the-shoulder follow cam with wall collision
  world/CollisionWorld.js AABB kinematic collision (step-up, ground snap)
  world/Level.js          sandbox course; blocks tagged by type
  ui/HUD.js               loading screen, click-to-play, controls, speed/state
```

`vite.config.js` uses `assets/` as Vite's `publicDir`. Models are served as-is at `/models/...` and copied unchanged into `dist/`.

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

**Measured speeds on this rig** (planted-foot speed): walk 1.16, run 3.19, sprint 4.19 m/s. Gameplay speeds are tuned close to these (run 3.8, sprint 5.7), so clips play at 1.19× and 1.36×.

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
- Adds a 0.5 m/s boost, capped at 6.6 m/s, then loses 3.2 m/s² to friction.
- Steering is limited to 1.1 rad/s.
- Walls stop it.
- Ends below 2.4 m/s or after 1.6 s. From a full sprint it covers about 5.2 m in 1.2 s.
- During the drop-in, the capsule height follows the slide clip's real head height (1.7 → 0.9 m in 0.31 s). Sliding too late into a bar hits your head on it.
- When it ends, you stand if there's room. Under a 1.5–1.8 m ceiling you end up crouched, and stand automatically once clear. Under a ceiling lower than that you keep sliding at 1.6 m/s until one of those fits.
- C does nothing mid-slide. Jumping out of a slide needs standing headroom.

**Animation states added:** `crouch` (Crouching Idle ↔ Crouched Walking, blended by speed with stride-synced phase), `crouchEnter` (Standing To Crouched, from a standstill), `crouchExit` (Crouch To Stand, from a standstill; it cuts short if you start moving), `slide` and `slideExit`.
- The Running Slide clip is split by the body's height curve into three parts:
  - the drop (0–0.50 s), played at 1.6×;
  - the low hold (0.50–0.73 s), stretched over the slide and advanced by how much speed has been lost;
  - the get-up (0.73–1.53 s), which crossfades into running.
- A slide that ends crouched fades into crouch instead.
- Each Mixamo transition clip is re-aimed from its start pose's facing to its end pose's facing, so it lines up with the idles it connects.

 (top right, toggle with `): the current state, the movement state, speed, playback rate and phase, the active transition, and every active clip with its weight.

## Level legend

| Color | Block type |
| --- | --- |
| Orange | Main jump route: 2.5 m run gap, 4 m sprint gap, +1 m climb steps |
| Light orange | Vault-height obstacle |
| Grey/white | Platforms, stairs, raised walkway with 1.5 m gaps, narrow beam |
| Teal | Cover walls, waist-high and tall (Phase 3) |
| Blue | Wall-run walls (future) |
| Yellow | Slide-only obstacles: 1.0–1.1 m clearance |
| Purple | Crouch obstacles: 1.6 m clearance (crouch or slide under) |
| Green / white floor marks | Start pads, slide line, 1 m distance marks |

**Phase 2 course** (to the right of the wall-run walls, x = 26–50; each lane starts at a green pad and runs toward −Z):
- x = 28: slide test lane, with distance marks from the slide line.
- x = 33: three slide bars, then a 4 m slide slab.
- x = 38: crouch bar, an 8 m crouch tunnel, a dog-leg crouch tunnel, and a wall with a crouch-height opening.
- x = 44: narrow 1 m corridor with a crouch section and a slide slot.
- x = 49: combined course. Sprint → slide under the bar → the slide carries you into a crouch tunnel → stand → jump up → 2.5 m gap → step up.

The original far-left slide bar (x = −14) and tunnel (x = −19) are unchanged. They are now slide-only obstacles.

## Known limitations

- Collision uses axis-aligned boxes only, so there are no ramps or rotated geometry yet.
- No start or stop clips. Starting from idle and stopping from a sprint (about 0.3–0.4 s each) are crossfades, and the feet slide noticeably during them. Steady run and sprint drift by only 1.5–2.5%. Fix: add Mixamo "Run To Stop" and "Start Walking"/"Start Running" clips.
- No turn or strafe clips. The character always faces its movement direction, with a lean into turns. A sharp 180° reversal skids, then turns, with no turn animation.
- There's no foot IK, so feet don't adapt to uneven ground. The tail has no bones and follows the hips rigidly.
- The Crouched Walking clip is a taller, stooped sneak (head at about 1.45 m) compared with the squat of Crouching Idle (about 1.08 m). The body rises a little when you start moving while crouched. Its torso is also turned about 40° from the walking direction, as authored. A lower crouch-walk clip would fix both.
- The slide has no separate start clip. It begins from the running pose and drops in over about 0.3 s. There's no slide-to-crouch clip either; that transition is a crossfade.
- In tight crouch tunnels the camera pulls in very close to the character, because of camera collision with the roof and walls.
- The 4K textures are heavy for the web. A compressed runtime copy is planned (see the next steps).
