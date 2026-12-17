# Boss encounter log — final boss in the Section C arena

## Assets inspected

| File | Findings | Use |
|---|---|---|
| `assets/models/ENEMYBOSS.glb` | Tripo export, 8,376 vertices, 53 `mixamorig` joints (same names as the player rig), 3 textures, **no animations**, T-pose rest | Boss model, loaded with `CharacterModel` (normalised to 2.4 m: hips 1.21 m, hands 1.70 m) |
| `assets/models/ENIMYBOSSGUN.glb` | Static mesh, 2,545,390 vertices (≈5.0 M triangles at runtime), 188 MB, barrel along +z. Grip ≈ (−0.03, 0.14, −0.29), muzzle ≈ (−0.045, 0.265, 0.5) (found by slicing the mesh) | Boss gun, streamed in the background after the level loads (`?bossgun=off` skips it) |
| `assets/animations/GUNFORALLENEMYNOTBOSS.glb` | 191 MB, for non-boss enemies | Not used (out of scope) |
| `assets/animations/*.fbx` (Mixamo) | No boss-specific attack / hit / death clips | Re-baked on the boss rig: idle, walk (1.98 m/s), run (4.13 m/s), fall, land, crouchIdle, standToCrouch, crouchToStand |

The original GLB / FBX files are not modified. An optimised (welded / simplified) copy of the gun was attempted with `@gltf-transform/cli`, but auto mode blocked it. It was not done any other way. The original gun loads at runtime instead. **The user can approve that optimisation step if a lighter gun is wanted.**

## Animation mapping (no dedicated boss clips: substitutes)

| Required state | Implementation |
|---|---|
| Idle | `idle` clip plus a procedural aim layer (Spine2 yaw / pitch) |
| Walking / Running | `walk` / `run`, playback rate matched to the clip's natural ground speed |
| Attack (burst) | idle plus procedural aim and two-bone arm IK onto the gun; laser telegraph; muzzle flash / tracers |
| Attack (slam) | `standToCrouch` (wind-up) → `crouchToStand` at 1.7× (impact), ring telegraph and shockwave |
| Hit reaction | procedural flinch (Spine1 lean) plus emissive flash; stagger uses the `land` clip |
| Recovery | idle with a lowered gun |
| Defeat | kneel (`standToCrouch` → `crouchIdle`), procedural sideways topple, gun dropped to the floor |
| Intro | dormant kneel (`crouchIdle`) → `crouchToStand` (invulnerable) |

## AI / state machine (`src/boss/Boss.js`)

`dormant → intro (2.6 s, invulnerable) → approach ⇄ burstPrep → burst → recovery`, `slamPrep → slam → recovery`, `stagger`, `defeat → dead`.

- **Approach:** walk, run (beyond 15 m), observe, or back off to keep a 6–12 m range. Minimum movement time 1.1 s between attacks. Leash x[−8.4, 12.4], z[−203.4, −188]. Stuck detection sidesteps.
- **Burst:** laser tracks the player during the 1.15 s prep, locks (blinking) for the last 0.5 s, then fires 6 shots (8 when enraged) along the locked direction with 1.2° spread. Moving sideways during the lock evades it. Line of sight is checked against the level colliders. 18 damage, applied at most once per attack.
- **Slam:** only within 4.6 m. A ground ring shows the radius 4.4 m for 1.2 s, then 28 damage if the player is inside and within 1.2 m of the floor. Cooldown 4 s.
- **Stagger:** 90 damage within 2.5 s → 0.8 s stagger (cooldown 4 s).
- **Enrage** below 50 % HP: shorter prep (0.95 s), 8-shot bursts.
- The player is pushed out of the boss body; attacks never run back-to-back (recovery 1.2–1.4 s).

## Health, damage, UZI integration

- Boss HP 450. Head ×1.5. Hitboxes: a body box built from the bones plus a head box, registered with `WeaponController.registerTarget`. `noMark: true`, so there are no bullet decals on the boss.
- The UZI's existing hitscan is used unchanged. Level colliders block shots, so no damage through geometry (Node test: 19 hits on the cover wall, boss HP unchanged).
- After defeat the hitboxes are unregistered, so there is no damage and no hits.
- `PlayerHealth` (`src/combat/PlayerHealth.js`): 100 HP, 0.4 s invulnerability after a hit. Each attack id damages once, so repeated bullets of one burst are blocked.
- Player defeat: input locked, boss goes passive. Victory: `completed = true`, attacks stopped, hitboxes removed.
- Two ammo stations (+64 reserve, 12 s cooldown) in the arena corners.
- Encounter API for the UI: `getState()`, plus `on(type)` for `state`, `start`, `combat`, `bossDamaged`, `playerDamaged`, `playerDefeated`, `restart`, `victory` and `ammo`.

## Test results

### Node simulation (real game modules, sandbox physics)

| Check | Result |
|---|---|
| Load | 8 clips baked, 0 errors, gun attached |
| Dormant / intro / combat | Dormant at C0; intro triggers at C1; combat after the intro |
| Burst, standing still | 3 bursts, 3 hits, 15 repeated bullets blocked |
| Burst, strafing on lock | 4 bursts, 0 hits |
| Behind cover | 6 shots, 0 hits, line of sight false |
| Slam | Standing in the ring: 1 hit; leaving it: 0 |
| UZI through the cover core | Boss HP unchanged |
| Full fight | 450 → 0 in 38 hits, 2 staggers, enrage reached, victory at 52.8 s |
| After victory | 0 targets, no damage, no new attacks, topple 1.0, gun on the floor |
| Player defeat | Input locked, 0 m moved, 0 boss shots while down; retry gives HP 100, boss 450, checkpoint C1 |
| Ammo station | +64 |
| Metrics | 0 non-finite values, 0 frames outside the leash, 0 NaN poses |

Rerun after the later UI changes (unmanaged mode, no gun): identical results, apart from the expected no-gun differences.

### Browser (headless Chrome, SwiftShader, 800×450)

Run with `?bossgun=off`:
- Boss loaded (53 bones, 8 clips). Dormant → intro at C1 → combat.
- Laser track / lock seen. Burst hit the player (100 → 82); slam hit (→ 54).
- Real UZI fire (test steps set `weapon.allowUnlocked`, because headless Chrome has no pointer lock): boss 450 → 414, 3 hits.
- **Shortcut:** player HP set to 18, then a burst → defeated. Input locked, 0 m moved with W held. Enter → retry → intro → combat.
- **Shortcut:** boss HP set to 40, then UZI → victory → boss dead, toppled. Firing afterwards: HP 0 → 0, attacks unchanged, 0 targets.
- Movement after the fight works (1.86 m).

Real gun:
- Attached 7.6 s after the level finished loading, ≈5.0 M triangles.
- Right hand to grip 0.000 m; left hand to barrel support 0.119 m.
- Renderer: 74 draw calls, 5.13 M triangles.
- One texture inside the gun GLB failed to decode (`THREE.GLTFLoader: Couldn't load texture blob:…`); the gun still renders.

## Remaining issues

- No dedicated boss attack / hit / death clips: procedural substitutes (see the mapping above).
- Left hand sits about 0.12 m from the barrel support (median; max 0.30 m in the Node sim).
- The gun model is very heavy (188 MB, 5 M triangles). The optimisation step needs user approval.
- One embedded gun texture fails to decode.
- FPS is not measurable in headless SwiftShader.
- The player has no death animation (input lock only).
- The encounter's own banners are placeholders. The UI flow (`ui-audio-cinematics-log.md`) replaces them in managed mode.
