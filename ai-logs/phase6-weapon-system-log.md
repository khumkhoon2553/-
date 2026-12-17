# Phase 6 — UZI Weapon Integration & Third-Person Shooting System

## 1. Scope

This phase covers only the weapon system: the UZI held in the hand, aiming, automatic fire, ammunition and reload, the weapon HUD, and integration with cover and parkour.

It does not add:
- enemies or AI;
- missions or encounters;
- a damage or health model;
- any Phase 7 work.

The world layout is unchanged.

Wall Run and Wall Jump stay removed and are not referenced or recreated. Vault, mantle, running wall climb, hold-Space traversal, crouch, slide and cover are kept. Mechanics are fictional arcade values.

## 2. UZI asset

**File.** `assets/models/uzi.glb` is used as-is, never written. It is served at `/models/uzi.glb` from Vite's public dir.

**Contents.**
- One Tripo mesh with 7,690 vertices.
- One PBR material with a base color map, a metal/roughness map, a normal map and the double-sided flag. These are the 3 textures (2 JPEG, 1 PNG).
- A 9-joint auto-rig skin, no animations, 14 nodes.

**Measured in the file's scene space.**
- Size: 0.981 × 0.779 × 0.256 units.
- The barrel is along −X. The muzzle is at x = −0.49 (bore centre y 0.57).
- The pistol grip and magazine hang down to y = 0 around x = 0.15.
- Slice analysis shows the trigger-guard region at x −0.25…0 and the narrow barrel end at −X.

**Skin.** The skinned positions match the raw geometry to within 0.2 mm, so the skin is the identity. The game draws a copy of the geometry as a plain `Mesh` with the original material object. The textures are preserved; the browser confirmed map, normalMap, metalnessMap and roughnessMap. The skin attributes are dropped from the copy only.

**In-game.** The model is scaled uniformly by 0.4487, to 0.44 m long. In-game size is 0.115 × 0.35 × 0.44 m.

**Gun space** (`WeaponModel.holder`):
- origin = palm centre on the grip;
- +Z = barrel, +Y = up, +X = the gun's left;
- child points: `muzzle`, `support` (under the front of the receiver) and `magazineBase`.

## 3. Attachment

- The gun is parented to the `RightHand` bone (`mixamorigRightHand`).
- The mount is computed once in the rest pose from the finger bones:
  - wrist → middle knuckle = barrel;
  - index → pinky knuckle line = gun up;
  - palm side = +X.
- Tunable offsets live in `WEAPON.attach`: along 0.072 m, palm 0.03 m, up 0.005 m, pitch −4°, yaw 3°, roll 0°. There are no scattered transforms.
- Without a hand bone (fallback mannequin), the gun is mounted at a fixed spot on the visual root.
- Because the gun is a child of the hand bone, it follows every animation:
  - locomotion, crouch and slide;
  - vault, mantle and running wall climb;
  - cover enter, exit, transitions and turns.
- The sim verified 0 detached frames out of 2,501, with a constant 0.078 m from the wrist joint to the gun origin. The browser verified the parent `mixamorigRightHand` in every test state.

## 4. Animation (weapon poses)

There are no weapon clips in `assets/animations/` (checked), so poses are procedural (`WeaponPose.js`). They are applied after the mixer each frame and nothing accumulates.

**Spine twist / bend.** Turns toward the aim: up to 50° of yaw beyond the body facing, and 55% of the aim pitch.

**Right arm.** Two-bone IK (`solveTwoBone`) places the gun at a blended target. The hand then takes the gun's orientation, so the barrel lines up with the target.

| Pose | Used when |
| --- | --- |
| aim | barrel at the crosshair point; 0.42 m in front of the shoulder |
| carry (low ready) | idle, walk, run, crouch, air; lighter while sprinting (55%) and sliding (60%) |
| coverHold (muzzle up at the chest) | back-to-wall cover clips (cover idle / move / turn) |
| reload | gun tilted 55°, left hand to the magazine (sine envelope) |
| none | vault / mantle / wall climb; the clip drives the arm, the gun stays in the hand |

**Left arm.** Two-bone IK to the support point under the receiver while aiming (palm up, fingers wrapping). During a reload it goes to the magazine base.

**Blending.**
- Each bone is slerped against the animated pose by the pose weight.
- Fade times: aim 0.12 s, parkour out 0.1 s / back 0.25 s, reload 0.15 s, hip raise 0.14 s.

**Other animation changes.**
- `CharacterAnimator`: locomotion and crouch phases can run backward (`locoReverse`) for an aiming backpedal.

**Measured in the sim.**
- Aim error between barrel and target: median 0.72°; maximum 5.2°, which includes recoil kick.
- IK reach error: 0.000 m.
- Muzzle to the nearest torso joint: at least 0.20 m.

## 5. Aiming

**Input.** Hold RMB (`aim: Mouse2`). Release returns to the normal camera.

**Camera** (`ThirdPersonCamera.setAim`, `WEAPON.aimCamera`, smoothed):

| Setting | Normal | Aiming |
| --- | --- | --- |
| Distance | 3.6 m | 1.55 m |
| Shoulder offset | 0.45 m | 0.72 m |
| Pivot | — | +0.06 m |
| FOV | 62° | 47° |

**Camera collision.**
- The existing camera-to-shoulder ray is kept.
- New: a ray from the pivot toward the shoulder pulls the shoulder offset in when a wall is beside the player.

**Crosshair.** Shown while aiming or hip-firing. It spreads with the weapon spread, turns orange at the centre when aiming, and turns red when blocked.

**Body.**
- While aiming or hip-firing, the body faces the camera direction.
- While moving it may turn up to 45° toward the move direction; the spine takes the rest.
- Moving backward plays locomotion in reverse.
- Speed is capped at 2.4 m/s, sprint is suppressed, and so is slide (which needs sprint).

**Aim point.** A camera-centre ray from the player's depth on, against the level's collision boxes, up to 120 m.

## 6. Shooting

**Input.** LMB fires; held, it is automatic at 0.09 s per round (about 11 rounds/s). LMB without RMB fires from the hip: the gun comes up first (0.14 s), stays raised 0.45 s after the last round, and the body turns to the aim.

**Hit detection.**
- Hitscan from the muzzle toward the aim point, within a spread cone: hip 2.6°, aim 0.7°, +1.2° while moving, +0.35°/round bloom up to 2°.
- Tested against `CollisionWorld` boxes plus registered targets, using a new 3D slab ray (`raycast.js`).

**Feedback.**
- Muzzle flash: additive sprite + point light, 50 ms. The light exists from the start, so firing compiles no shaders.
- Tracer every 2nd round.
- Impact spark and scorch mark; 40 pooled marks, fading after 6 s.
- Gun kick of 3.5 cm back and 5° muzzle flip.
- Camera kick of 0.009 rad that recovers, with 25% of it staying as muzzle climb, plus random yaw jitter.

**Obstruction (no fire, red crosshair, HUD "Blocked").** Firing is blocked when:
- the chest → muzzle segment passes through geometry (gun inside a wall or cover);
- geometry is within 0.45 m in front of the muzzle while the aim point is further than 0.8 m (cover in the line of fire);
- the camera is inside geometry.

**Phase 7 hooks.**
- `on('shot' | 'hit' | 'reload' | 'empty', fn)`;
- `registerTarget({ box, onHit })`;
- `addReserve(n)`;
- shot data carries origin, direction, hit and `damage` 12.

## 7. Ammunition & reload

**Config** (`WEAPON.stats`): magazine 32, reserve 128 (max 224), reload 1.7 s.

**R reloads.** It is refused when:
- the magazine is full;
- the reserve is empty;
- a reload is already running;
- a parkour action is running.

**Rules.**
- A reload moves `min(32 − mag, reserve)` rounds. Values are clamped and never go negative; the sim drained everything to 0 / 0.
- No firing while reloading; the browser counted 0 rounds while LMB was held during a reload. Aiming is allowed.
- The reload pauses during parkour.
- Auto reload starts when the magazine runs dry, and when the trigger is pulled on an empty magazine.

**R conflict.** R used to respawn, so **respawn moved to Backspace**. The help and README are updated.

**HUD** (bottom right, same panel style as the speed panel):
- `mag / reserve`;
- a bar showing magazine fill, which becomes reload progress (blue) during a reload;
- status: UZI · aiming · hip fire · lowered · Reloading… · Empty — R reload · Out of ammo · Blocked — reason;
- the magazine count turns orange when at or below 20%.

## 8. Cover integration (Phase 5 kept)

Cover movement, transitions and turns are unchanged; RMB adds an aim sub-mode from cover idle / move (`CoverController._updateAim`):

| Cover | RMB does | Notes |
| --- | --- | --- |
| Low | Stand up behind the cover (if there's headroom) and aim over it | Body turns within ±83° of "away from the wall" |
| High, at a face end | Step out 0.6 m past the edge (body must fit, floor level, path clear) and aim | Same ±83° arc |
| High, middle | Refused | Prompt: "Aim: move to a cover edge (high cover)" |

- Firing from cover only happens while that aim is up (`aimActive`).
- Release RMB to return; this takes 0.16 s, including crouching again for low cover. S / F still leave cover, also while aiming.
- No aim or fire during cover enter, exit, transitions or turns.
- The cover clip state is off while aiming, so the standing idle and the aim pose apply.
- The cover-hold pose is used with the back-to-wall clips.

## 9. Parkour & movement integration

**Priority** (weapon side, highest first):
1. parkour action: lowered, no aim or fire, reload paused;
2. slide: no aim or fire;
3. cover enter / exit / transition / turn;
4. cover aim;
5. free movement.

**Rules.**
- Aiming never blocks or interrupts hold-Space traversal. The sim started a vault with RMB + LMB held and fired 0 rounds during the 113 action frames; the browser showed "lowered" during the vault and the wall climb.
- Sprint is suppressed while aiming or firing: in the sim speed went from 6.6 m/s down to the aim cap.
- WASD, crouch, slide and F cover all work as before.
- No jump, ledge grab, hang or wall run was reintroduced.

**Regression.** The Phase 2 sim, the Phase 4 traversal sim and the Phase 5 cover sims (fallback and clip mode) give identical output before and after Phase 6, with 0 differing lines.

## 10. Browser testing (actually run)

**Setup.**
- Production build served by `vite preview`, driven in headless Chrome (SwiftShader, about 5 fps, so game time runs slower).
- Headless Chrome can't take pointer lock, so the test set `weapon.allowUnlocked = true`. Mouse buttons and R were sent as real DOM `mousedown` / `mouseup` / `keydown` events through the game's `Input` listeners.
- Screenshots were reviewed.

| # | Check | Result |
| --- | --- | --- |
| 1 | UZI loads | Pass: mesh in the scene, original material, 4 texture maps |
| 2 | Stays attached to the hand | Pass: parent `mixamorigRightHand` in every state tested |
| 3 | Follows animations | Pass: idle, run, sprint, slide, crouch, cover low idle/move, vault, wall climb (screenshots) |
| 4 | Aim camera | Pass: FOV 62 → 47, distance → 1.55, shoulder → 0.72 (0.64 where a side wall/blocker limited it) |
| 5 | Crosshair shows / hides | Pass: shown while aiming and hip firing, hidden after release |
| 6 | Shooting | Pass: hits on level geometry; tracers and impact marks visible |
| 7 | Continuous fire | Pass: 11 rounds in one held burst; magazine 32 → 21 |
| 8 | Recoil / muzzle flash | Pass: flash sprite + light (captured with a test-only longer flash), camera kick −0.0056 rad with lasting climb −0.0045 rad, gun kick |
| 9 | Reload | Pass: "Reloading…" with progress bar, 16/128 → 32/112; 0 rounds fired during a reload with LMB held |
| 10 | Ammo HUD | Pass: updates every shot / reload |
| 11 | Cover integration | Pass: low-cover aim over the wall and fire (2 rounds in a short burst); high-cover middle refused with prompt (0 rounds); high-cover edge step-out and fire (3 rounds) and back; aim arc clamped; weapon attached through enter/exit |
| 12 | Parkour / locomotion | Pass: vault (RunningVault_02), running wall climb, crouch, slide, sprint all ran; weapon "lowered" during actions |
| 13 | No broken references | Pass: 0 JS errors / `console.error` across all runs |
| — | Obstruction | Pass: crouched behind the low wall aiming past it → "Blocked", red crosshair, 0 rounds |

**Not tested.**
- Real pointer-lock mouse input in a headed browser.
- Frame rate on real hardware.

## 11. Known issues

- **No armed animation clips.** Poses are procedural IK on unarmed clips. While aiming and strafing, the legs play forward or backward locomotion with the body turned up to 45°, so strafing feet slide somewhat. The reload is a pose, not an animated magazine swap.
- **Hood blocks the view.** The character's large hood hides much of the gun in the aim camera, even with the shoulder offset raised to 0.72 m.
- **Cover aim has no dedicated clips.** It uses the standing idle (no lean or peek clips). The low-cover pop-up stands fully.
- **Gun versus the body.** During parkour and slide the gun follows the clip's hand freely, so it can pass close to the body or the obstacle. The cover-hold pose holds the gun near the face.
- **Hitscan only.** No bullet travel or drop. Only the level's collision boxes and registered targets can be hit; decorative meshes without colliders can't.
- **Muzzle flash is easy to miss.** It lasts one 50 ms frame, and from behind the hood it is partly occluded.
- **Respawn moved** from R to Backspace.
