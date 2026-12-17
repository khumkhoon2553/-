# Phase 4 — Advanced Parkour & Hold-to-Traverse Movement (log)

Date: 2026-12-17 · Scope: Phase 4 only (no Phase 5, cover, UZI or combat work).

## 1. Phase 5 check / reverts
- I checked the source, the config and the level for Phase 5 work and found none, so nothing was reverted.
- The existing `cover` block type, the `F` cover and `LMB` fire bindings, and `assets/models/uzi.glb` are all Phase 1 placeholders. They are unchanged and not wired to anything.

## 2. Removed systems
- **Standalone jump.** These are gone: the `jump` input action, jump buffer, coyote jump, variable jump height (`jumpSpeed`, `jumpBuffer`, `lowJumpGravityMultiplier`), and the Space-press "fallback jump". `coyoteTime` stays, but only the slide uses it now.
- **Ledge grab, mid-air catch, hang idle, climb-up from hang, and hang drop.** This covers:
  - the controller methods `_tryCatch`, `_hangSegment`, `_climbSegment`, `_hangInput` and `_chain`;
  - the arming logic (`_arm`, `_disarm` and `_armedUpdate`);
  - the `HANG` player state;
  - the catch/hang/climb analysis branches in `ClipAnalysis`;
  - the `jumpToHang`, `hang` and `climbUp` pools.
- **Assets.** JumpToHang_01, HangIdle_01 and ClimbUp_01 are still on disk but are no longer loaded.
- **Kept on purpose:** the wall jump, which now happens only from a wall run.

## 3. Controls
| Input | Action |
| --- | --- |
| WASD | move |
| Shift | sprint |
| C | crouch (toggle) |
| Shift + C | slide |
| **Hold Space** while moving | vault / mantle / running wall climb / wall run, picked from the obstacle ahead |
| Tap Space (release + press within 0.15 s) or steer away on a wall | wall jump |
| Release Space on a wall | drop off |

- Holding Space never does anything from a standstill (it needs at least 1.5 m/s). There is a 0.2 s cooldown after each action, so actions don't repeat.

## 4. Files changed
- `src/parkour/WallRunController.js` (**new**): wall run (left/right), wall jump, automatic wall-to-wall jump, validation and debug info.
- `src/parkour/ParkourController.js`:
  - hold-to-traverse `tryStart(ctx)`, cooldown, exit speed carry (75% of entry, capped at run speed);
  - mantle at 1.9×, plus sideways fit offsets (±0.12 and ±0.24 m) next to walls;
  - catch, hang and arming removed.
- `src/parkour/ClipAnalysis.js`: hang/catch/climb analysis removed. Mantle and wall-climb end trimming always runs.
- `src/animation/AnimationLibrary.js`: `WALL_POOLS` added (WallRunLeft/Right, WallJumpLeft/Right, WallRunExit, WallContact); the hang pools removed.
- `src/animation/CharacterAnimator.js`: `wallRun` and `wallJump` states; a wall run counts as ground for speed and stride phase; procedural roll/shift used only when there is no wall clip.
- `src/character/PlayerController.js`:
  - no jump;
  - Space-held context;
  - hand-off order: parkour, then wall run;
  - `WALLRUN` and `WALL_JUMP` states;
  - over-speed ease-down (`overspeedDecel`) so wall-run and traversal momentum carries.
- `src/core/config.js`: jump settings removed; `overspeedDecel: 3.0` added.
- `src/core/Input.js`: `jump` renamed to `parkour` (Space).
- `src/core/Game.js`: creates the WallRunController and the wall pools; updated missing-clip warning; wall debug info.
- `src/ui/HUD.js`: new help lines; wall rows in the debug panel; start screen subtitle.
- `src/world/Level.js`: Phase 4 course added; lane comments updated.
- `README.md`: controls, wall movement section, course and limitations.

## 5. Animation changes
- **Vault pools are unchanged.** Random order, no immediate repeat. The browser run used RunningVault_03, then _01.
- **Mantle_01** is 1.9× (was 1.5×): about 0.49 s with no standing tail, then 75% of the entry speed carries into running.
- **RunningWallClimb_01** is the only climb for 1.65–2.45 m walls: 1.35–1.7×, about 1.04 s, with no hang.
- **Wall clips:** none are in `assets/animations/` yet. Fallbacks are in use:
  - wall run: Mixamo sprint at wall speed, body rolled 0.5 rad away from the wall, feet shifted 0.26 m onto it;
  - wall jump: Jump clip, then Falling.
- Dropping in `WallRunLeft_01`, `WallRunRight_01`, `WallJumpLeft_01` or `WallJumpRight_01` is picked up automatically. These clips are baked in place, and the tilt switches off when a clip is used.

## 6. Wall run / wall jump rules
**Wall run start.** All of these must hold:
- Space held, standing posture, moving;
- at least 4.2 m/s on the ground, or 3.2 m/s along the wall in the air;
- heading within about 40° of the wall (53° in the air);
- one flat face hit at 0.45, 1.0 and 1.6 m, within 1.0 m;
- at least 2.3 m of wall above the feet (1.9 m in the air);
- at least 2.5 m of wall ahead (1.5 m in the air);
- nothing blocking the next 1.5 m.

**While running:**
- The body is held 4 cm off the wall and speeds up toward 7.4 m/s (sprint is 6.6).
- It rises at 3.2 m/s for 0.3 s, then falls with gravity of 6.5. The run lasts 1.35 s at most.

**Run ends:**

| Event | What happens |
| --- | --- |
| Wall ends | drop off, or an automatic jump if a reachable parallel wall exists |
| Blocked ahead or body collision | drop off |
| Floor reached | land and keep the speed |
| Ran off the top | drop off |
| Time-out | drop off, or an automatic jump if a reachable parallel wall exists |
| Space released for more than 0.15 s | drop off |

**Wall jump:**
- Impulse: 6 m/s out, 6.5 m/s up, 85% of the along-wall speed kept.
- The automatic jump only fires when a simulated trajectory reaches the opposite wall (1.4–5.5 m away) at least 1.9 m below its top, without landing first.
- The same wall can't be re-run in the air before touching the ground.
- On the ground, the wall you just ran is locked until Space is released.
- At most 6 wall runs per airborne chain.

## 7. Sandbox
The Phase 4 course is at x = 6–36, with pads at z = −38, running toward −Z:

| Lane | Layout |
| --- | --- |
| A, x = 8 | 20 m wall on the left |
| B, x = 13 | 20 m wall on the right |
| C, x = 19.5 | corridor of parallel walls 3.2 m apart, 26 m long, closed by a 1.2 m landing deck |
| D, x = 27 | zigzag of staggered 10 m walls (left, right, left), 3.4 m apart, ending at a 1.0 m landing platform |
| E, x = 34 | unsuitable surfaces: 1.6 m low wall, 1.5 m short wall, pillar row |

- The existing blue walls at x = 17 / 21 work as a second corridor.
- The rest of the world is unchanged.

## 8. Test results (actually run)

### Node simulation (`p4sim`, 15,270 frames at 60 Hz, real clips on the real rig)

**Standing still and controls**
- Standing with Space held or tapped in front of a vault, a mantle, a wall and a wall-run wall: no action, and height stays at 0.000, so the jump is removed.
- No Space while running down the Phase 3 lanes A, B and C or Phase 4 lane A: no actions.

**Phase 3 lanes with Space held**
- Low vault, run: 5 vaults, varied clips.
- Low vault, sprint: 5 vaults.
- Pillars: LowVault_01 / RunningVault_04.
- Running-vault lane: 6 vaults, alternating, with no immediate repeat.
- Mantle lane: 3/3.
- High walls: wall climb on 1.9 and 2.3 m.
- Combined route: vault, vault, mantle, wall climb.

**Wall runs**
- Left and right: both run, then end on time-out with no repeat run on the same hold.
- Releasing Space mid-run drops off.
- At walk speed: no wall run.

**Wall jumps**
- Corridor, real tap (release for 4 frames, then press): run L, jump, run R, jump, run L, then a mantle.
- Steering away: jump, then run on the other wall.
- Hold only: run L, automatic jump, run R, land, then a mantle onto the deck.
- Zigzag, hold only: run L, auto-jump, run R, auto-jump, run L, then a mantle onto the platform.
- Unsuitable walls: no wall run (rejected as too low or too short ahead).

**Crouch, slide and drift**
- Crouch and slide work. Phase 2 regression: slide 7.05 m / 1.48 s, crouch tunnel, forced slide and queued stand-up are all unchanged.
- Idle drift after vault, mantle, wall run, wall climb and at spawn: 0.0000 m over 3 s.

**Invariants**
- Weight-sum error is 2.2e-16; there are no non-finite values.
- The body never overlapped geometry outside a traversal segment.
- Wall-run bone penetration beyond the tolerance (toes 6 cm, body 3 cm) was zero.

### Build and browser
- `vite build`: OK.
- Browser: headless Chrome against `vite preview`, about 5 fps under SwiftShader, with screenshots taken.

| # | Check | Result |
| --- | --- | --- |
| 1 | Jump removed | standing Space and running Space on the open floor: maxY 0.00 — **pass** |
| 2 | Hold Space triggers parkour | without Space, no vault; with Space, it triggers — **pass** |
| 3 | Vault | RunningVault_03 (0.76 s), then RunningVault_01 (1.88 s) — **pass** |
| 4 | Mantle faster | Mantle_01 at 1.9×, 0.49 s (was 0.62 s) — **pass** |
| 5 | RunningWallClimb_01 | 1.04 s, ends at y 1.90 still sprinting — **pass** |
| 6 | Ledge grab / catch / hang removed | no code paths, states or pools left; no hang state seen — **pass** |
| 7 | Wall run both sides | left and right, 6.6 → 7.4 m/s, ended on time-out — **pass** |
| 8 | Wall jump | real tap: jump, then an air run on the opposite wall; zigzag hold: 2 automatic jumps — **pass** |
| 9 | Crouch / slide | crouch-enter and slide states and clips — **pass** |
| 10 | No broken references | no exceptions or console errors; clip pools logged — **pass** |
| 11 | No idle drift | 0.0000 m over 4 s after wall run, mantle and vault — **pass** |
| 12 | Build and launch | **pass** |

- Unsuitable-wall lane in the browser: no wall run.
- **Not tested:** real-time feel at 60 fps with a human player (the headless run is about 5 fps), and a real mouse-driven camera.

## 9. Known issues / limitations
- **No wall-run or wall-jump clips yet.** The fallback is a rolled sprint, so the legs don't plant on the wall plane, and the wall jump uses the ground jump clip. Recommended files: `WallRunLeft_01`, `WallRunRight_01`, `WallJumpLeft_01`, `WallJumpRight_01`, plus optional `WallRunExit_01` and `WallContact_01`.
- **Gaps can't be jumped any more.** Without a standalone jump, the Phase 1 gaps, the Phase 2 combined-course gap and the Phase 3 roof gap can't be crossed. Mantles and wall climbs still reach the blocks.
- **Wall runs need a wall within 1.0 m.** The blue floor lines show where to run.
- **Box faces only.** Wall runs work only on axis-aligned box faces, because the collision has no rotated geometry.
- **Camera in narrow corridors.** With a side-on camera inside a 3.2 m corridor, camera collision pulls the camera into the character. The normal follow camera from behind is fine.
- **Clip variety.** Mantle and wall climb still have only one clip each, so they don't vary.

## 10. Update after Phase 5 — wall run removed
The wall run system was removed on request. Vault, mantle, running wall climb and cover are kept.

**Removed:**
- `src/parkour/WallRunController.js`, which covered the wall run, the wall jump and the automatic wall-to-wall jump. The wall jump only existed from a wall run, so it is gone too.
- In `AnimationLibrary.js`: `WALL_POOLS` and `wallSpecs()`.
- In `CharacterAnimator.js`: the `wallRun` and `wallJump` states and fades, the wall clip timing, the body roll and shift fallback, and the "wall run counts as ground" speed rule.
- In `PlayerController.js`: the `wallRun` dependency, the `WALLRUN` and `WALL_JUMP` states, `wallJumping` and `wallJumpAnim`, and the wall-run steps in the frame priority. The new order is: running parkour, cover, F to enter cover, hold-Space parkour, normal movement.
- In `Game.js`: the wall-run factory, its pool logging and its debug feed. Cover now uses the parkour obstacle probe.
- In `HUD.js`: the wall run and wall jump help lines, and the wall rows in the debug panel.
- In `Level.js`: the Phase 4 wall-run course (x = 6–36, z = −38 … −78). The two original Phase 1 blue walls at x = 17 / 21 stay, as plain tall walls (block type `tallwall`, same colour).
- `README.md`: the wall movement section, controls, course and limitations. Wall-run wording was also removed from comments in `Input.js`, `config.js` and `ParkourController.js`.

**Kept:**
- hold-Space vault, mantle and running wall climb (with mantle sideways fits);
- `overspeedDecel`;
- no standalone jump, and no ledge grab or hang;
- cover, unchanged.

**Tests after the removal (actually run):**
- **Build:** OK.
- **Phase 3/4 sim:** traversal actions are identical to before (vault variations, 3/3 mantles, wall climbs, combined route). Space while sprinting along tall walls does nothing. Idle drift 0. Invariants clean.
- **Cover sim:** identical results — all 7 transitions, 0 bone penetration, 0 overlap, 0 snaps.
- **Phase 2 sim:** identical, except that the slide-barrier lane bot no longer stops at a removed Phase 4 wall.
- **Browser smoke test:**
  - no `wallRun` object on the game or the player;
  - the help text has no wall run;
  - Space while sprinting along the blue wall: no wall run;
  - vault, wall climb, cover entry and moving in cover all work;
  - 0 console errors.
