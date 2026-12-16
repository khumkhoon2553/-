# Parkour Prototype — Phase 1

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
| Shift | Sprint (speed builds up from run 5.5 m/s to sprint 9.5 m/s) |
| Space | Jump (hold for full height, tap for a short hop) |
| Mouse / Wheel | Look around / zoom |
| R | Respawn (debug) |

C, Shift+C, F and LMB are already bound as actions in `src/core/Input.js`, but they do nothing yet. They are planned for later phases.

## Structure

```
index.html, vite.config.js, package.json
assets/models/playercharactor.glb   original Tripo character (never modified)
src/
  main.js                 entry point
  style.css               HUD styles
  core/config.js          all tuning values (movement, camera, physics)
  core/Input.js           action-based keyboard/mouse input + pointer lock
  core/Game.js            renderer, scene, lights, main loop, system wiring
  assets/AssetLoader.js   GLTF loading with progress (DRACO/KTX2 hook point)
  character/Rig.js        Mixamo-named bone map, rest pose, rig-space rotations
  character/CharacterModel.js  load + auto-orient/scale/center, fallback mannequin
  character/ProceduralAnimator.js  temporary idle/run/sprint/air/land poses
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
- `ProceduralAnimator` brings the arms down from the T-pose and drives the run cycle. It is a stopgap until real clips are played through `THREE.AnimationMixer`.

## Level legend

| Color | Block type |
| --- | --- |
| Orange | Main jump route: 2.5 m run gap, 4 m sprint gap, +1 m climb steps |
| Light orange | Vault-height obstacle |
| Grey/white | Platforms, stairs, raised walkway with 1.5 m gaps, narrow beam |
| Teal | Cover walls, waist-high and tall (Phase 3) |
| Blue | Wall-run walls (future) |
| Yellow | Slide bar and low tunnel: blocked until crouch/slide exists |

## Known limitations

- Collision uses axis-aligned boxes only, so there are no ramps or rotated geometry yet.
- The procedural animation has no foot IK, and the tail has no bones, so it follows the hips rigidly.
- The 4K textures are heavy for the web. A compressed runtime copy is planned (see the next steps).
