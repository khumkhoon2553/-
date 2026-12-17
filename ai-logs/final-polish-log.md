# Final polish log: audio, level select, zones, boss difficulty

## Audio effects added

The project has no SFX files, so every effect is synthesized with Web Audio in the existing `AudioManager`. Each sound is a few layers of filtered white noise and/or an oscillator sweep, built from the `SFX` recipe table in `src/audio/AudioManager.js`. No libraries or downloads were used, and no music was generated or replaced.

| Group | Sounds | Trigger (existing systems only) |
|---|---|---|
| UZI | `uzi` (band-passed noise crack, square thump, high tick; ±6 % random pitch) | Weapon `shot` event: one per real round, so it follows the 0.09 s fire interval |
| | `reloadOut` / `reloadIn` | Weapon `reload` start / done |
| | `empty` | Weapon `empty` (dry trigger pull) |
| | `aimIn` / `aimOut` | `weapon.aiming` changes |
| Player | `step` | Footsteps. Cadence 1.6 + 0.26 × speed per second; quieter when crouch-walking or moving in cover |
| | `land` | `player.landed` with impact > 3 m/s; louder for harder landings |
| | `vault` / `mantle` / `climb` / `swing` / `slide` | Entering those player states (the existing Hold-Space traversal, swing and slide) |
| | `hurt` | Encounter `playerDamaged` |
| UI | `click` / `confirm` / `back` | Menu buttons |
| | `whoosh` | Every menu fade transition |
| Boss | `warnTrack` / `warnLock` / `warnSlam` | Boss `telegraph` events; the stomp warning is pitched up |
| | `bossShot` | Boss `shot` |
| | `slamImpact` | Boss `slam` |
| | `hit` | Encounter `bossDamaged` |
| | `bossDefeat` | Boss `defeated` |
| Screens | `victory` (rising arpeggio) / `defeat` (falling) | Summary screen shown |

- **Overlap control:** each kind has a maximum number of simultaneous voices (UZI 4, boss shot 4, others 1–3) and a minimum retrigger gap (UZI 0.035 s, below the 0.09 s fire interval, so no real shot is dropped). Excess triggers are skipped.
- **Clean-up:** all nodes disconnect themselves on `ended`. One shared 1 s noise buffer is reused.
- **Volume:** everything goes through the SFX bus, so Master / SFX volume apply; music stays on its own bus.

## Level select (five levels)

- **Five cards** (`src/ui/Menus.js`; styles in `style.css`, `.lv5-*`).
- **Level 1 "Graffiti City"** (3 zones · final boss) is highlighted with a pink glow and hover lift, and has a SELECT button.
- **Levels 2–5:** lock icon, greyed out, "Locked / Not available", disabled LOCKED button. They have **no `data-action`** and no content.
- **Guards:**
  - `level1` is only accepted while the level screen is open;
  - `startLevel1` only while the zone screen is open, so a locked level can't be started through another path;
  - the existing `busy` transition guard ignores repeated clicks.
- **Back:** zone screen → level screen → main menu.
- The old per-section START buttons (which allowed jumping to B or C) were removed.

## Three zones, sequential

- **Zone screen:** "LEVEL 1 · GRAFFITI CITY" shows Zone 1 Urban Parkour District → Zone 2 Skate Park Arena → Zone 3 Multi-Story Boss Arena, each with a read-only status.
  - Statuses: START HERE / IN PROGRESS / COMPLETED / LOCKED, from the furthest zone reached this session and whether the boss has been beaten.
  - The cards have `pointer-events: none` and no actions.
- **START LEVEL 1** always begins at Zone 1 (A0, opening cutscene).
- **Progression** uses the existing forward-only checkpoints: Zone 1 → Zone 2 → Zone 3 → boss → level complete (victory screen).
- **Banners:** entering a new zone shows "ZONE n CLEAR / Zone n+1 · name". Run start shows "ZONE 1".
- **Restarts:** pause RESTART and victory RESTART restart Level 1 from Zone 1. Defeat RESTART still retries the boss from the arena entrance; that is a retry, not a skip.
- No level geometry, spawns or checkpoint logic changed.

## Boss difficulty (existing model, animations and AI extended, not replaced)

Changed in `src/boss/bossConfig.js` and `src/boss/Boss.js`:

| Area | Change |
|---|---|
| Movement | Walk 1.5 → 1.9 m/s; run 4.0 → 4.6; runs beyond 12 m (was 15); minimum movement between attacks 1.1 → 0.8 s |
| Idle time | Inside the 6–12 m band with line of sight it now circles the player (1.6 m/s, switching side every 1.2–2.4 s) instead of standing idle. Leash, push-out and stuck sidestep unchanged |
| Attack variety | Fast **snap** burst (0.75 s laser, 0.35 s lock, 3 shots, 12 dmg); normal burst; **heavy** burst (1.35 s laser, 0.55 s lock, 12 shots, 26 dmg; from half health); area **slam** (4.4 m ring, 1.2 s); short-range **stomp** (≤ 2.8 m, 3 m ring, 0.75 s, faster crouch wind-up, 16 dmg) |
| Selection | Weighted random among attacks valid at the current range, line of sight and player height. Never the same variant three times in a row. Weights change by phase |
| Cooldowns / recovery | Burst recovery 1.2 → 1.0 s; slam recovery 1.4 → 1.2 s, cooldown 4 → 3.2 s; stomp recovery 0.9 s, cooldown 2.4 s |
| Phases | Below 50 % (enraged): speed ×1.12, movement time ×0.85, recovery ×0.85. Below 25 % (frenzy): ×1.22 / ×0.7 / ×0.75 |
| Health | Unchanged at 450 (≈37 UZI body hits; the Node sim fight takes 52.7 s). The boss can't be killed instantly, and the fight isn't padded with extra HP |

Every attack keeps a readable warning: laser track then blinking lock, or a filling ground ring with the crouch wind-up. Each attack still damages the player at most once, and recovery windows remain.

## Modified files

- `src/audio/AudioManager.js`
- `src/core/GameFlow.js`
- `src/ui/Menus.js`
- `src/style.css`
- `src/core/Game.js` (zone banners, zone 3 name)
- `src/boss/bossConfig.js`
- `src/boss/Boss.js`
- `README.md`

## Tests actually performed

Headless Chrome (SwiftShader) on the production build, `?bossgun=off`; real CDP clicks and keys. Firing used `weapon.allowUnlocked` (no pointer lock in headless). Where noted, the game was advanced with synchronous fixed 1/30 s steps, because headless frame rate makes game time much slower than wall time.

| # | Check | Result |
|---|---|---|
| 1 | UZI firing sound | `uzi` plays from the weapon's shot event (real time: 1 shot → 1 sound). Synchronous run: 30 shots in 3 s. The sound count there (4) is limited by the frozen audio clock during the synchronous loop, so it is not a real per-shot count |
| 2 | Reload / empty sounds | R with 5 rounds → mag 32/101, `reloadOut` + `reloadIn` played. Dry fire ×2 → `empty` played. `aimIn` / `aimOut` played |
| 3 | Other SFX | Played and logged in the browser: click, back, confirm, whoosh, step, hurt, warnTrack, warnLock, warnSlam, bossShot, slamImpact, hit, bossDefeat, victory. **Not triggered in the tests:** land, vault / mantle / climb / swing, slide (the sprint + Shift+C attempt ended in a crouch), defeat jingle |
| 4 | Volume controls | SFX slider 0 → volumes.sfx 0, bus gain moving down (0.24 read mid-ramp); 80 → gain moving up. Master gain 0.64 at 80 %. Headless audio clock lags, so only direction and stored values were checked |
| 5 | Five levels | 5 cards, 4 locked, open = [1], locked buttons disabled with 0 actions |
| 6–7 | Only Level 1 selectable | Clicking a locked card and a locked button did nothing; calling `startLevel1` from the level screen was ignored (`runId` stayed 0) |
| 8–9 | Three zones, not selectable | 3 zone cards (START HERE / LOCKED / LOCKED), 0 actions; clicking Zone 3 did nothing; BACK → level screen |
| 10 | Order | START LEVEL 1 (3× click) → one run at A0. Teleporting the player into the B0 checkpoint box (shortcut) → "ZONE 1 CLEAR / Zone 2 · Skate Park Arena", objective updated, zone screen COMPLETED / IN PROGRESS / LOCKED. Starting again → A0 |
| 11 | Difficulty active | Synchronous 30 s windows, attack variants: full HP {snap 3, burst 6}; below 50 % adds heavy {snap 9, burst 8, heavy 2}; close range adds slam 2 and stomp 2; below 25 % reached phase 2. Node sim: standing still → defeated in 20.5 s (was 23.0 s) |
| 12 | Avoidable | Camera-relative dodge bot (strafe on laser, back off from rings), 40 s per phase: full HP 13 attacks / 0 hits; 50 % 13 / 0; 25 % 13 / 2 hits (survived, 62 HP). Node sim: strafing on lock 5 bursts / 0 hits; cover blocks all shots |
| 13 | Health / victory | Node sim fight 450 → 0 in 37 hits, victory, boss bar synced. Browser (shortcut: boss HP 24, then UZI) → bar "DEFEATED", victory screen, `bossDefeat` + `victory` sounds |
| 14 | Movement / weapon | Sprint moved the player; aim and fire, reload and cover prompt unchanged. Node boss sim metrics: 0 non-finite values, 0 frames outside the leash |

## Remaining issues

- **SFX:** synthesized placeholders (no audio assets exist). They were not judged by ear, since headless has no audio output.
- **Not triggered in tests:** landing, vault / mantle / climb / swing and slide sounds, and the defeat jingle. They are wired to the existing player states and the defeat screen, and use the same code path as the sounds that did play.
- **Zone status** is per session (no save system).
- **Stomp** is the only new close attack. There are no dedicated boss melee clips, so it reuses the crouch wind-up and rise.
- The Node sim's slam-evade sub-test no longer always gets a slam, because attack choice is now random.

---

# Targeted polish: real gun audio and an aggressive boss

## Gun audio (real recordings)

- **Assets:**
  - `assets/MUSIC/playergunsound.mp3`: 1.99 s, 48 kHz stereo, 1 shot onset at 0.146 s.
  - `assets/MUSIC/BOSSgunsound.mp3`: 4.05 s, 44.1 kHz stereo, 13 onsets about 0.09 s apart.
  - Both are read-only and served by Vite from `publicDir`.
- **Loading** (`AudioManager._loadSample`): fetched and decoded once, when the AudioContext unlocks on the first click or key. Shot onsets are detected from a 4 ms RMS envelope (rise above 35 % of peak, re-armed below 15 %, at least 40 ms apart).
- **Playback** (`AudioManager.playSample`):
  - each shot plays one slice starting at the next onset (cycling through the clip's shots), at most 0.16 s for the player and 0.2 s for the boss;
  - slices are peak-normalised, held, then faded out;
  - at most 3 simultaneous voices, with 0.03 s / 0.04 s minimum spacing. The UZI fires every 0.09 s and the boss every 0.085–0.1 s, so each real round gets a sound without unbounded overlap.
  - Nodes disconnect themselves when done.
- **Wiring:**
  - player: weapon `shot` event → `playerGun`;
  - boss: `shot` event → `bossGun`;
  - the synthesized sounds remain only as a fallback until decoding finishes;
  - reload and empty-magazine sounds stay as the existing synthesized effects (no recordings exist for them).
- **Anti-clipping:** the SFX bus now runs through a DynamicsCompressor (−14 dB threshold, 4:1, 2 ms attack) before master.
- **Volume:** Master and SFX volume apply. Music (SONGLOOP / SONGBOSSLOOP) is untouched on its own bus.

## Boss: more aggressive

| Change | Detail |
|---|---|
| Movement | Turn rate 3.2 → 4.4 rad/s; walk 1.9 → 2.2 m/s; run 4.6 → 4.9; runs beyond 10 m (was 12); strafe 1.6 → 2.0; minimum movement between attacks 0.8 → 0.65 s. Leash, push-out and stuck sidestep unchanged |
| Longer bursts | Normal 6 → 10 shots; enraged 8 → 14; heavy 12 → 22 shots (~1.9 s, 18 dmg per hit segment) |
| Chasing gunfire | During a burst the locked aim turns toward the player at up to 26°/s, and the boss walks forward at 1.1 m/s while firing (outside 6 m). A long burst can hit again every 0.55 s (one damage per segment). Escaping: sprint sideways (faster than the tracking at mid range) or break line of sight with cover |
| **Roar** (new heavy charged attack) | Telegraph: 2.4 s charge with a slow crouch wind-up, shaking, red pulsing body glow, a 9 m red ground ring filling up, a rising synthesized roar, and the HUD banner "ROAR! — Get out of the red ring or take cover (F)". Blast: 40 damage if the player is inside 9 m **and** in the boss's line of sight. Then 2.0 s of recovery. Cooldown 9 s; not in the first 3 s of the fight. If interrupted (stagger / defeat / player down), the glow and ring are cleared |
| Balance | Boss HP unchanged (450). Each attack segment damages the player once (PlayerHealth unchanged) |

## Tests actually performed

**Browser:** headless Chrome / SwiftShader, production build, `?bossgun=off`, real CDP clicks and keys. Boss-attack checks used synchronous 1/30 s game steps. Firing used `weapon.allowUnlocked` (no pointer lock in headless).

- **Assets:** both samples decoded with no errors (`audio.errors` empty); no console errors or exceptions in the runs. Music tracks also decoded.
- **Real-time aimed fire:** 6 UZI shots → 6 `playerGun` samples, 0 synthesized fallbacks.
- **Boss shots (real time):** 3 boss shots → 3 `bossGun` samples, 0 fallbacks.
- **Roar:**
  - standing in the open 4.1 m away: hit, 40 damage, banner shown;
  - sprinting away from 3 m: escaped to 17 m, 0 damage;
  - 7.5 m away behind the 2.7 m climb block: `blocked: true`, line of sight false, 0 damage.
  - The screenshot during the charge shows the banner, the red glow and the wide red ring.
- **Heavy chasing burst** (22 shots), forced:
  - standing still: 88 damage before tuning, **72 after** lowering per-segment damage 22 → 18;
  - sprint-strafing (camera facing the boss): 0 damage.
- **Existing systems:**
  - Level select still shows 5 cards; the zone screen shows START HERE, LOCKED, LOCKED.
  - Teleporting into the B0 checkpoint (shortcut) shows "ZONE 1 CLEAR / Zone 2 · Skate Park Arena".
  - W moved the player. F at the arena entrance gave "F — take cover" → state `cover`.
  - Forced defeat (shortcut) → defeat screen → RESTART → intro, attempt 2.
  - Boss HP set to 20 (shortcut) + UZI → victory screen, bar "DEFEATED".

**Node boss simulation (no gun):**
- Standing still → defeated in 13.6 s (was 20.5 s before this pass, 23.0 s originally).
- Attack variants seen: snap 7, burst 8, roar 4, slam 1.
- The sim's own simple strafe: 4 bursts, 1 hit (chasing fire now catches slow strafes).
- Behind cover: 9 shots, 0 hits.
- Full fight 450 → 0 in 38 hits, victory; no hits after victory.
- 0 non-finite values, 0 frames outside the leash.

## Remaining limitations

- The sound was not heard (headless has no audio output). Triggering, decode and voice counts were verified, not the mix by ear.
- `playergunsound.mp3` contains a single shot with a ~2 s tail; only its first 0.16 s is used per round, so the tail/echo of the recording isn't heard during automatic fire.
- No recorded reload / empty sounds exist, so those stay synthesized.
- The roar reuses the crouch wind-up and rise clips; there is no dedicated roar animation.
- The heavy burst plus chasing fire can take about 72 HP from a player who stands still in the open; it is meant to be dodged (sprint sideways or cover).
