# Phase 3: Vault & Climb System Log

**Status:** implemented and tested in the browser. Not committed. Phase 4 not started.
**Constraints kept:**
- `assets/models/playercharactor.glb` is unchanged (SHA256 starts `31617eb790a96fcc`).
- No secrets or tokens in the code or docs.

---

## 1. Implementation

### New modules (`src/parkour/`)
| File | Role |
|---|---|
| `ObstacleProbe.js` | Scans an obstacle ahead: height, depth, width on each side, headroom, landing height, gap underneath |
| `ClipAnalysis.js` | Measures each clip at load time: take-off, landing, hand plant, authored obstacle height, approach and exit speed, grip / wall / ledge points, root path. Trims the standing-still tail of clips that end on top |
| `ClipPool.js` | One pool per action; random order with no immediate repeat |
| `ParkourController.js` | Space arming, clip selection, speed and path matching, collision check against the level, and the actions themselves: vault, mantle, catch, hang, climb, wall climb, drop |

### Modified files
- `vite.config.js`: generated list of `assets/animations/*.fbx` (`virtual:animation-manifest`).
- `src/animation/Retargeter.js`, `AnimationLibrary.js`, `CharacterAnimator.js`: traversal clips keep their root motion; pools defined by file name; a `traversal` animation state with crossfades.
- `src/character/PlayerController.js`:
  - new states VAULT, MANTLE, HANG and CLIMB;
  - parkour owns movement during an action;
  - Space consumed while an action is armed, or passed back as a normal jump when nothing fits.
- `src/core/Game.js`, `src/core/config.js`, `src/ui/HUD.js`, `src/style.css`: wiring, speed tuning, help text, debug rows.
- `src/world/Level.js`: Phase 3 course, x −23 to −53 (below). Earlier areas unchanged.
- `README.md`: Phase 3 documentation.

### Animation pools (`assets/animations/`)
| Pool | Clips | Notes |
|---|---|---|
| lowVault | LowVault_01 | Side vault (legs swing past the obstacle's end); fits posts and wall ends |
| runningVault | RunningVault_01 … 04 | Dive roll, one-hand, speed vault, two-hand |
| highVault / speedVault | none | Empty; other pools act as fallbacks |
| mantle | Mantle_01 | Ledges 0.95–1.65 m |
| jumpToHang | JumpToHang_01 | Cut just after the catch |
| hang | HangIdle_01 | Braced hang loop |
| climbUp | ClimbUp_01 | Standing-still tail trimmed |
| wallClimb | RunningWallClimb_01 | Medium-high walls |

**Selection:**
- **Pool order by speed:**
  - under 5.0 m/s, low vault first;
  - sprint, running vault;
  - above 6.0 m/s, speed vault;
  - obstacles over 0.95 m try the high vault first.
- **Compatibility:** a clip is eligible only if:
  - its speed can be matched;
  - its height can be adjusted to the obstacle (−0.25 to +0.2 m);
  - its hand lands on the top;
  - its body path leaves room for the obstacle;
  - the landing height fits.
- **Collision check:** every joint on every frame is tested against the level. Planted feet must stay on the floor, and the end pose must fit.
- **No consecutive repeat:** a clip repeats only when it is the only one that passes.

### Sandbox lanes (start pads at z = 22, running toward −Z)
| x | Lane |
|---|---|
| −23 | Side-vault posts: 0.75, 0.84, 0.9 m |
| −29 | Low vaults: 0.55–0.95 m |
| −35 | Running-vault sequence: six barriers, 0.75–1.0 m |
| −41 | Mantle platforms: 1.0, 1.25, 1.5 m |
| −47 | High walls: 1.9, 2.3, 2.7 m, plus a 3.6 m wall that is out of reach |
| −53 | Combined route: vault → vault → mantle → grab → climb → roof-gap jump → vault |

---

## 2. Latest tuning pass

### Run + Space trigger
- Running into obstacles **no longer starts parkour**.
- **Space near an obstacle arms the action** that suits it, if it is within about 3.6–4 m. The press is consumed and does not jump.
- **It starts at the right distance**, or immediately if the press came late but still far enough out.
- **The arm ends** after 1.4 s, or as soon as the player turns away.
- **If no clip fits, the press becomes a normal jump.**
- Crouch (C) and slide (Shift + C) are unchanged. No parkour starts while crouched or sliding.

### Fast wall climb on medium-high walls
- Walls of 1.65–2.45 m use `RunningWallClimb_01` with Run + Space at 2.2 m/s or more.
- This covers the 1.9 m and 2.3 m walls. It takes about **1.04 s** at 1.35–1.7×, down from 1.44 s.

### Mid-air ledge grab and hang
- Ledges of 1.6–3.0 m are grabbed **only in the air**, after a jump or a fall near the wall.
- Nothing on the ground starts a hang.
- Hang input pressed during the settle-in is buffered: W or Space climbs, S or C drops.

### Speeds
| | Before | Now |
|---|---|---|
| Run / sprint | 3.8 / 5.7 m/s | **4.5 / 6.6 m/s** |
| Slide minimum / maximum | 4.6 / 6.6 m/s | 5.3 / 7.4 m/s (slide covers **about 7 m**, 1.5 s) |
| Vault playback | 0.8–1.25× | 0.9–1.5× |
| Mantle | 1.03 s | **0.62 s** (1.5×) |
| Climb-up | ≈3.0 s | **≈1.7 s** (1.8×, tail trimmed) |
| Wall climb | ≈1.44 s | **≈1.04 s** |
| Hang / climb crossfades | 0.3 / 0.25 s | 0.2 / 0.2 s |

---

## 3. Test results

**Automated Phase 3 simulation** (12,050 frames, real skeleton):

| Check | Result |
|---|---|
| Lanes A, B, C without Space | no parkour |
| Posts, run + Space | LowVault → RunningVault_01 → LowVault |
| Barriers, sprint / run + Space | 6/6 vaults each, 4 different clips used |
| Mantles | 3/3 |
| High walls, run + jump | 1.9, 2.3, 2.7 m: catch → hang → climb |
| High walls, sprint + Space | wall climb on 1.9 and 2.3 m; jump-grab on 2.7 m; no grab on 3.6 m |
| Combined route | complete |
| Penetrations, floating or sinking feet, overlaps, non-finite values | all 0 |
| Animation weights | sum to 1 (error 2.2e-16) |

**Regression:**
- **Phase 2 crouch/slide:** all cases pass, with 0 overlaps. The barrier test bot now waits until it is back at slide speed before pressing C.
- **Phase 1.5 animation:** run and sprint are stride-synced at 1.41× and 1.58×. Foot slip stays proportional to speed, about the same as before.
- **Phase 1 route:** the bot still completes it.

**Build:** `npx vite build` succeeds.

**Browser** (vite preview plus headless Chrome):

| Test | Result |
|---|---|
| Run at a bench without Space | stops at the bench, no vault |
| Space at a post | LowVault_01, 1.09 s |
| Sprint + Space at barriers | RunningVault_03 (0.76 s), then RunningVault_01 (1.44 s) |
| Space at a 1.0 m ledge | mantle, 0.62 s |
| Sprint + Space at the 2.3 m wall | wall climb, 1.04 s, ends on top |
| Jump at the 2.7 m wall | mid-air grab → hang → climb-up, 1.74 s |
| Movement | sprint reaches 6.6 m/s; slide, crouch toggle, crouch-walk and stand-up all work |

No console errors.

---

## 4. Current limitations
- **Space near an obstacle always means parkour.** Within about 3.5 m of a vaultable or mantleable obstacle, you can't plain-jump onto a 1.2 m block.
- **Space too far away is a plain jump:** more than about 3.6 m from a vault, or more than 4 m from a wall.
- **Sprint vaults slow you down:** speed matching can cut a sprint by up to about 30% during a vault. You leave at 2.5–4.2 m/s and speed back up.
- **The wall climb needs a run-up.** Space right at the wall gives the jump-grab instead.
- **Climb-up is still the longest action** at about 1.7 s. Faster than 1.8× starts to look sped-up.
- **Slides carry further** (about 7 m), so the Phase 2 barriers 8–10 m apart need the next slide timed later.
- **Pools:** highVault and speedVault are empty. Mantle, catch, hang, climb, wall climb and low vault have one clip each, so they can't vary.
- **Clip workarounds:**
  - **LowVault_01** fits only posts and wall ends, and drifts 0.4 m sideways.
  - **RunningVault_02** fits only thin obstacles.
  - **RunningVault_01** is lifted during its roll so the head stays above the floor.
  - **JumpToHang_01** is cut just after the catch, because its legs swing through the wall.
  - Toes may touch up to 13 cm into the wall while hanging.
- **Missing features:** no shimmy, turning while hanging, or drop-down onto ledges.
- **Camera:** it can sit close to the character at walls.
