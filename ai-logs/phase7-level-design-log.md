# Phase 7 — Urban Graffiti City Level Design (+ limited swing traversal)

## 1. Scope

This phase covers one continuous level (START → A → B → C → END) built in the visual direction of the reference images in `assets/image_map_ref/`. It also adds a limited swing traversal on designated bars, using `Run And Swing.fbx`.

It does not add:
- enemies, bosses or encounters;
- damage or health;
- new shooting mechanics.

The UZI system is unchanged, and no Phase 8 work was started.

The following stay permanently removed and are not referenced or recreated: Wall Run, Wall Jump, the standalone jump, Ledge Grab, Hang Idle and Mid-air Catch.

Kept unchanged:
- WASD, Shift sprint, C crouch, Shift+C slide;
- hold-Space auto parkour (vault, mantle, RunningWallClimb_01);
- cover, the UZI and the third-person camera.

The collision system (axis-aligned boxes, step-up 0.42 m) is unchanged. Original assets (character GLB, UZI GLB, FBX clips) are read-only.

The old test course is still available at `?level=sandbox`; the city is the default.

## 2. Level structure

| Part | z range (m, route runs toward −z) | Checkpoints |
| --- | --- | --- |
| START courtyard | 14 … 4 | A0 |
| A: Urban Parkour District | 4 … −100 | A1 yard, A2 garage roof, A3 after swing 1, A4 viaduct, A5 last roof |
| B: Skate Park Arena | −100 … −160 | B0 terrace (after swing 2), B1 park floor |
| C: Multi-Story Structure | −160 … −216 | C0 street, C1 arena (L0), C2 L1, C3 L2, C4 L3 |
| END | roof strip L4, y 16 | END platform trigger |

**Checkpoints.**
- They are ordered and forward-only: entering a later checkpoint's trigger box makes it the respawn point.
- Respawn puts the player on the checkpoint, facing along the route, with the camera snapped behind.
- Triggers: the out-of-bounds rule and Backspace.

**Out of bounds.**
- The rule: below y 2.0 while not over one of the route's ground zones (the courtyard, the alley, the yard, the skate park, the C street and arena). The old kill height still applies too.
- Streets and gaps between roofs are outside the zones, so a fall there respawns the player.

**HUD.**
- A location label (section · checkpoint).
- A section banner on entering a new section, and toasts for checkpoints and out of bounds.
- An END banner with time and respawn count.
- A swing-bar hint ("Swing bar ahead — run at it and hold SPACE").

## 3. Section A: parkour route and swing points

The route is forced by buildings (9–12 m), a 3.2 m chain-link fence, parapets, and viaduct fences / gates (x = −22 and x = 24).

| Obstacle | Size | Action |
| --- | --- | --- |
| Jersey barrier across the alley (z −3) | 0.85 m | vault |
| Pallet stack (z −10) | 0.6 m | vault |
| Brick wall (z −16.5) | 1.35 m | mantle |
| Duct (y 1.6–2.4, z −22) | 1.6 m clearance | crouch / slide under |
| Dumpster → container C1 | 1.3 m → +1.3 m | mantle, mantle |
| Container → garage roof | 2.0 m | running wall climb |
| Roof duct | 0.9 m | vault |
| Plank between roofs | 0.8 m wide, flush | walk |
| R2 → R2b step | 1.4 m | mantle |
| **Swing 1** R2b → R3 | 1.8 m gap, bar at 7.75 (1.75 above the roof) | swing |
| R3 → viaduct deck | 1.3 m | mantle |
| Trolley on the deck | 0.95 m | vault |
| Equipment housing (full deck width) | 1.5 m | mantle, then drop 2.9 m to R4 |
| Pipe bundle on R4 | 0.75 m | vault |
| **Swing 2** R4 → terrace | 1.8 m gap, bar at 6.15 | swing |

### Swing traversal

**Clip analysis** (`ClipAnalysis.swing`). The hang is the longest run of frames where both hands are above the standing head and hand speed is below 0.9 m/s. From the clip:
- grip: 1.722 m above the floor, 2.404 m ahead of the start;
- take-off 0.567 s, catch 0.8 s, release 1.267 s, landing 2.1 s;
- feet are off the floor from 1.68 m to 3.77 m along the clip.

**Trigger** (`ParkourController._trySwing`). It runs before the normal vault / mantle / climb checks, only for designated bars (`setSwingBars`). Conditions:
- grounded, holding Space, speed ≥ 2.0 m/s;
- heading within about 45° of the bar normal;
- at least 0.45 m inside the bar ends;
- bar height −0.25 / +0.35 m around the clip's grip height;
- the clip start phase is chosen so the clip's grip distance matches the distance to the bar.

**Validation.** The usual joint-penetration check over every frame. Floors are probed under the take-off and landing parts; the landing must be −0.8 … +0.25 m from the take-off height.

If validation fails, there is no swing: the player runs off the edge and respawns.

**Playback.**
- The segment is anchored at the bar: hands are pinned to the bar procedurally from catch to release (blended in and out), because the raw clip's hands drop about 14 cm while hanging.
- Approach rate is 1.0–1.7× to match the run-in speed; the swing part plays at 1.1×.
- Exit is into run / locomotion with a 0.25 s fade.
- The weapon lowers during the swing, as for other traversal.

## 4. Section B: skate park and cover

The park floor is x −25…25, z −112…−160. It is walled by buildings and a 3 m hoarding with a gate; the gate is closed by a 0.85 m barrier (vault) that leads to C.

**Entry.** From the terrace (y 4.4) by stairs (rise ≤ 0.34).

**Features.** All curved parts are visual; the walkable or climbable parts are boxes.
- Bowl: rim 1.4 m, mantle in or out.
- Half-pipe with decks at 1.8 m: wall climb.
- West quarter-pipe: hidden step and lid boxes.
- Raised stand (2.4 m): wall climb, or stairs on the west side.
- Containers (2.6 m, stacked 5.2 m): mantle chain via a crate.
- Rails (0.6 m), benches, a canopy, floodlights.

**Cover.** All cover is at least 0.9 m.

| Cover | Height | Type |
| --- | --- | --- |
| Concrete barriers (7) | 1.0 m | low |
| Manual pads | 1.0 m | low |
| Bowl rim | 1.4 m | low |
| Utility boxes (4) | 1.6 m | high |
| Columns (2) | 5.4 m | high |
| Containers | 2.6 m | high |

## 5. Section C: multi-story structure

**Shell.** The outer shell is 48 × 46 m: L0 walls 3.6 m with an 8 m entrance, and 1.1 m parapets on L1–L4.

**Floors.** Slabs at 4, 8, 12 and 16 m. The open central void steps back 3.5 m per floor (V1 26 × 22, V2 33 × 29, V3 40 × 36), so the strip in front of each next floor's edge is open to the sky. That strip is where the climbs sit.

**Stairs** (rise ≤ 0.34):

| Stairs | Position | Floors |
| --- | --- | --- |
| S01 | east | L0→L1 |
| S12 | west | L1→L2 |
| S23 | east | L2→L3 |
| S34 | north | L3→L4, rising toward the END side |

**Parkour alternatives:**
- L0→L1 west: formwork block 2.0 m (wall climb), then 2.0 m onto L1 (wall climb).
- L0→L1 south: mantle chain 1.35 / 2.7 / 4.0, with 2.5 m deep steps.
- L1→L2 east strip: mantle chain 5.35 / 6.7 / 8.0, run toward −z.
- L2→L3 north strip: mantle chain 9.35 / 10.7 / 12.0, run toward −x, onto the L3 west wing.
- L2: a 0.5 m I-beam across the void plus a suspended platform.

Decoration only: red steel frame, scaffolding, crane, cables and graffiti.

**END.** A platform at x −3…3 on the L4 roof strip, with an END neon sign.

## 6. Collisions and boundaries

**Colliders.** 382 axis-aligned boxes (377 route plus the ground). The backdrop city (blocks, skyline, distant train) has no colliders. The camera uses `CityRayTarget`, which raycasts the collider boxes.

**Movement limits used by the design.**
- step ≤ 0.42;
- vault 0.45–1.1 m (≤ 1.2 m deep);
- mantle 0.95–1.65 m (≥ 0.7 m deep);
- wall climb 1.65–2.45 m;
- boundaries > 2.5 m, or parapets with a drop behind.

**Fixes made during testing.**
- `CityKit.fence` / `railing` did not sort their openings. An unsorted list (the B stand railing) produced overlapping segments, which blocked the stand's wall-climb opening. They now sort, as `wallRun` does.
- C mantle chains: 1 m deep steps left no run-up (hold-Space needs ≥ 1.5 m/s), so the chains stopped after one mantle. The steps are now 1.75–2.5 m deep.
  - The terrace chains were moved to run along the floor strips; their first face had been at the void edge.
  - The north chain moved to the west wing, because it collided with the east chain's landing.
- Walk-only escape found by the reachability check:
  - S12 / S23 / S34 ran next to the outer parapets, and the upper steps were within step-up reach of the parapet tops. Stairwell guard walls were added.
  - The L4 railing sat 6 cm inside the slab edge, which left a walkable lip outside it. It is now flush with the edge.
- A lamp inside the quarter-pipe deck was moved.
- HUD:
  - the location label now also updates on respawn;
  - toast and banner timers use real time;
  - debug `progress.warp()` is no longer counted as a respawn.

## 7. Performance

City stats:
- 60 merged meshes (per section × material), 38,052 triangles, 148 decals (atlas quads);
- 29 textures, 15 shader programs.

Lights: one shadow-casting directional light (frustum ±32 m, follows the player) and one hemisphere light. Fog 70–320 m; camera far plane 700 m.

Measured in headless Chrome: about 85 draw calls and about 117k triangles per frame, including the shadow pass and the character.

FPS: headless Chrome ran on SwiftShader (software rendering) even with GPU flags, at about 2–3 FPS. Real-GPU frame rate was **not measured**.

City build time: about 120–150 ms in Node.

## 8. Test results (tests actually run)

### Node simulation

Real level, rig, baked clips, ParkourController, CoverController, WeaponController, PlayerController, LevelProgress; 60 Hz.

**Full route autopilot**, START → END: completed.
- 109 s game time, all 13 checkpoints in order, END reached, 0 respawns, 0 non-finite positions.
- Actions used: vault ×6, mantle ×6, wall climb ×1, swing ×2, plus stairs.

**Missed swing.** Without Space at swing 1: out of bounds, respawn at A2.

**Swing 1 entry offsets.** Lateral −0.25 and +0.25 m: both swing and land on R3.

**Swing 2 while sprinting.** Swings and lands on the terrace.

**Boundaries.**
- Alley barrier without Space, 3 lanes: blocked at z −2.38.
- Viaduct west and east gates: blocked.

**Cover enter** (low / high, as height):
- barrier 1.0, bowl rim 1.4, ledge 1.0;
- utility box 1.6, container 2.6, column 5.4.

**Climbs.**
- Stand: wall climb to 2.4.
- Bowl: mantle in.
- Containers: mantle ×2 to 2.6.
- Half-pipe deck: wall climb to 1.8.
- C west: wall climb ×2 to L1.
- C south / east / north chains: mantle ×3 each, to L1 / L2 / L3.
- I-beam walked across the void at y 8.

**Walk-only reachability.** A flood fill using `CollisionWorld.moveBody` with step-up 0.42 and drops allowed; no Space, crouch or parkour.
- From each segment start, walking reaches only its own segment: the alley parts, the roofs, both swing gaps, the viaduct parts and the B→C gate are all parkour-gated.
- From the C street, walking reaches C0–C4 and END by stairs, with 0 out-of-bounds edges.
- The earlier back-leak from C into B is closed.

**Regression.** The Phase 2, 4 (no-wall), 5 (no-wall, clip) and 6 sims were run on `?level=sandbox`.
- Output is identical to the Phase 6 baselines, except for the added `swing` clip pool. The remaining diffs were baseline line truncation.
- Weapon sim: 0 detached frames, 0 non-finite values.

### Browser

Production build (`vite build` + `vite preview`), headless Chrome (SwiftShader) with real keyboard events.

**Load.** No exceptions. `[Level] city: 382 colliders, 60 merged meshes, 38052 triangles, 148 decals, 13 checkpoints, 2 swing bars`; the swing pool loaded.

**Alley run from the spawn** (W + Space): vault, vault, mantle.

**Swings.** Swing 1 in the browser landed on R3 (checkpoint A3); swing 2 landed on the terrace (B0, section banner).

**Cover.** Barrier (low, 1.0 m) and utility box (high, 1.6 m): enter, idle and prompt.

**Out of bounds.** Running off the swing-1 edge without Space gives the "Out of bounds" toast and a respawn at A2.

**Backspace.** Returns to the current checkpoint.

**END.** Walking onto the END platform shows the banner "Route complete · time · respawns".

**Screenshots** for every section were checked against the reference direction: graffiti alley, yard, rooftops, viaduct with train and billboards, skate park overview and floor, C street, arena void looking up, L1 / L3.

**Warp checks.** The location label updates after a warp or respawn.

## 9. Known issues and limitations

- Skate-park transitions (half-pipe, bowl, quarter-pipes) can't be ridden: the curves are visual and the walkable parts are boxes.
- The swing has a single clip and a single bar height (adapts −0.25 / +0.35 m); gaps up to about 2.0 m.
- FPS on a real GPU has not been measured in this environment (headless Chrome was software-only).
- The camera can get close to walls in the narrow alley and the stairwells.
- The cover prompt shows near any valid surface, so it also appears near the stair guard walls and pillars in C.
- No enemies or encounters are placed; the boss arena is geometry only, as scoped.
