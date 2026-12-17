# Phase 5 — Third-Person Cover System (log)

Date: 2026-12-17 · Scope: Phase 5 only. No weapons, shooting, enemies, combat or UZI work, and Phase 6 was not started.

## 1. Implemented features
- **Enter cover with F only.** Walking into a wall never takes cover.
  - The hint "F — take cover" shows while a valid surface is in reach.
- **Detection** (`CoverController._find`):
  - 32 horizontal rays at 0.45 m; the nearest face wins;
  - the face must be within 1.3 m of the body;
  - it must be within about 83° of the character's or the camera's facing;
  - it must be no more than about 60° oblique.
- **Valid cover** must meet all of these:
  - a flat face, solid at both 0.45 and 0.85 m (posts, bars and gaps underneath are rejected);
  - its top at least 0.9 m above the floor;
  - at least 0.6 m wide around the spot;
  - a level floor in front;
  - the body fits at the spot;
  - the straight path to the spot is clear for the body.

  The ray stops at the first face, so cover can't be taken through walls.
- **Cover heights:**
  - low cover, 0.9–1.45 m: crouched (collision height 1.5 m);
  - high cover, 1.45 m and up: standing.

  The height is re-read while moving, so flush connected sections switch between crouching and standing.
- **Idle in cover.** The body stays 6 cm off the face. Facing is about 50° from the cover line, with the back toward the wall, looking along the cover.
- **Move left and right** (A / D, screen-relative; when the camera looks along the cover, D moves right as seen facing it):
  - low cover 1.5 m/s, high cover 1.7 m/s;
  - the character faces the direction of travel;
  - every step is validated and kept flush with the face.
- **Reaching an edge:**
  - the body centre stops 0.22 m inside the face end;
  - it stops 0.62 m short of anything ahead along the cover, so the arms don't reach into it;
  - the prompt shows what W will do there.
- **Transitions between covers** (W at an edge):

  | Transition | Behaviour |
  | --- | --- |
  | Gap | Same-facing cover up to 3 m along the line with a clear path: crouched dash at 3.2 m/s |
  | Outer corner | Wraps round a corner whose side face is deep enough; thin 0.6 m walls have plain edges |
  | Inner corner | Turns onto a perpendicular wall, already facing out of the corner |
- **Exit:**
  - F, or S (step away from the cover);
  - a 0.4 m step-out over 0.22 s, shortened if the space is blocked;
  - standing posture is restored if you entered standing and there is room (otherwise a stand-up is queued).
- **No snapping.** Enter, exit and transitions are interpolated paths of 0.2–0.45 s. Facing is damped and turns through "back to the wall", never into it.

## 2. Files
- **New:** `src/cover/CoverController.js`.
- **Modified:**
  - `src/character/PlayerController.js`:
    - the `cover` dependency;
    - cover states `COVER`, `COVER_MOVE` and `COVER_TRANSITION`;
    - the priority order, a prompt, and `cover` in the animation state;
    - respawn cancels cover.
  - `src/core/Input.js`: `interact` renamed to `cover` (KeyF).
  - `src/core/Game.js`: creates the CoverController (sharing the obstacle probe), passes it to the player, the HUD prompt and the debug panel.
  - `src/ui/HUD.js`: help line, bottom-centre prompt, cover rows in the debug panel, start subtitle.
  - `src/style.css`: `.prompt`.
  - `src/animation/CharacterAnimator.js`: no lean in cover; header note.
  - `src/world/Level.js`: `_buildPhase5Course()`.
  - `README.md`.
- **Not changed:** the parkour, wall-run and analysis code, the assets, and the GLB (SHA256 still starts `31617eb790a96fcc`).

## 3. Animation usage
- **No cover clips are in `assets/animations/`.** Cover uses existing, already-integrated clips through the normal state machine. There are no new animation states and nothing was replaced:
  - low cover is the crouch posture: `crouchIdle` / `crouchWalk` blend (plus `standToCrouch` / `crouchToStand` when still);
  - high cover is standing locomotion: `idle` / `walk`.
- **Facing and speed** come from the cover controller. Stride sync works as usual, for example crouch walk at 1.51× during moves and 3.21× during a gap dash.
- **Recommended Mixamo clips** if real cover animation is wanted later: cover idle (low and high), crouched sneak/strafe left and right, a standing wall-strafe, and cover-to-cover/swat turns.

## 4. State integration
- **Priority each frame:**
  1. a running parkour action;
  2. a running wall run;
  3. cover;
  4. F, to enter cover;
  5. hold-Space parkour;
  6. hold-Space wall run;
  7. normal movement.
- F is rejected in the air and while sliding, and never reaches cover during a vault or wall run.
- In cover, Space, C and Shift+C are ignored; you must leave cover (S / F) before traversal.
- The standalone jump and the ledge grab/hang were not restored.

## 5. Tests (actually run)

### Node simulation (`p5sim`, 6,661 frames, 4,771 of them in cover, real clips on the real rig)

**Entering, exiting and moving**
- Walking into a low wall without F: no cover; the hint shows.
- F from 1.2 m: low cover, crouched at z −43.32 (exactly 0.38 m off the face). Idle drift over 3 s: 0.0000 m.
- D to the edge: stops at x −3.222 (the face ends at −3.0); W at a plain edge does nothing; A moves back.
- S exits and stands up; held S then walks on away from the cover. F exits (0.4 m step-out).
- High cover (1.9 m): standing; A moves along it.

**Priorities**
- In low cover, Space + Shift + C + D: still in cover, no vault, no slide.
- After S, hold Space + W: vaults the same wall.

**Heights and transitions**
- Connected sections: low:crouch > high:stand > low:crouch > high:stand.
- Gap row: W across the 1.0, 1.6 and 2.4 m gaps (shown as 1.2 / 1.8 / 2.5 m, centre to spot). 3/3.
- High box: outer corner, then a 2nd outer corner onto the back face, then A along it.
- Low box: outer corner.
- Inner corner behind the L wall: W turns onto the arm, then A along the arm.
- Thin wall end: no wrap (as designed).

**Rejected surfaces**
- 0.6 m block: too low.
- Post: too narrow.
- Bar on posts: gapped.
- Open floor and a wall 3.2 m away: nothing in reach.
- F while sliding: rejected. F during a vault: no cover.

**After leaving cover:** a wall run still works.

**Invariants:**
- weight-sum error 2.2e-16;
- no non-finite values;
- body overlap with the level: 0 frames;
- per-frame jumps over 0.12 m: 0;
- facing into the wall: 0 frames;
- bone penetration beyond tolerance in cover: **none**. Earlier, hands and head reached up to 0.22 m into the inner-corner arm; the 0.62 m reach stop and turning away at inner corners fixed it.

**Regression:**
- The Phase 4 sim with the cover controller attached gives the same actions, drift and invariants as before Phase 5.
- The Phase 2 sim output is identical.

### Build and browser
- `vite build`: OK.
- Browser: headless Chrome against `vite preview`, about 5 fps under SwiftShader, screenshots taken.

| # | Check | Result |
| --- | --- | --- |
| 1 | F enters valid cover | low wall: crouched, 0.38 m off the face; hint shown before — **pass** |
| 2 | F exits cover | standing, 0.4 m off the face. S exit also started ("cover exit (S)", mid step-out when sampled) — **pass** |
| 3 | A / D moves along | moves, and stops at the edge (x −3.29) with the edge prompt — **pass** |
| 4 | Alignment | facing·normal 0.55–0.74 (back toward the wall), never into it; high cover standing — **pass** |
| 5 | Transitions | connected low/high sections; gap dash; outer corner (new normal +X); inner corner (new normal −X) — **pass** |
| 6 | No passing through geometry | posts, bar and low block rejected; no body overlap — **pass** |
| 7 | Camera | camera yaw turned 0.9 rad in cover: distance 4.84 m, finite; A/D still works — **pass** |
| 8 | Parkour and locomotion after cover | Space held in cover did nothing; after leaving: vault (RunningVault_04), slide and wall run — **pass** |
| 9 | No broken references or state conflicts | 0 exceptions and 0 console errors — **pass** |

- **Not tested:** real-time feel with a human player at 60 fps, and a mouse-driven camera (pointer lock isn't available headless; the yaw was set programmatically).

## 6. Remaining issues
- **No cover clips.** There is no pressed-to-wall pose, peek or lean. Corner and gap moves play walk / crouch-walk along a path; there is no swat-turn clip. The stand / crouch switch on connected sections is a crossfade.
- **Box faces only.** Cover works only on axis-aligned box faces (the collision has no rotated geometry).
- **Edge stop is conservative.** The 0.62 m reach stop keeps the character a little short of walls ahead along the cover.
- **No exposure.** Cover doesn't model being exposed to anything (there are no enemies). Low cover leaves the head about 0.1 m above a 1.0 m wall when crouched.
