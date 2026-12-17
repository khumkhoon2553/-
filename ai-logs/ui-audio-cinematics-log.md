# UI, audio, cinematics and end-of-game summary log

## Components

| File | Role |
|---|---|
| `src/core/GameFlow.js` (new) | Presentation flow. Modes: `menu` / `cutscene` / `playing` / `paused` / `summary`. Handles runs, menu actions, pause / resume, music switching, the objective text and summary stats. It only reads the existing systems' state; it adds no second health / ammo / progress model. |
| `src/ui/Menus.js` (new) | DOM screens: main menu, level select, settings, credits, pause, victory / defeat. One delegated click listener and one input listener. `transition()` fades through black and ignores clicks while busy (no double starts). |
| `src/ui/Settings.js` (new) | Volumes, mouse sensitivity and graphics quality, stored in localStorage and applied live. |
| `src/audio/AudioManager.js` (new) | Web Audio: master / music / sfx gain buses. Lazy context on the first gesture. Fetch + decode once per track. One looping music source at a time, with crossfade. Placeholder synthesized SFX. |
| `src/cinematics/CutscenePlayer.js` (new) | Camera-shot cutscenes: eased moves, cuts with a short fade, letterbox, captions, SKIP button. `toRig` shots blend into the live gameplay camera pose. `onEnd` runs exactly once per play. |
| `src/cinematics/shots.js` (new) | Opening and boss-intro shot lists. |
| `src/ui/HUD.js` (modified) | New player HP bar and boss bar (portraits, numbers, damage chip, low-HP warning, defeated state), objective box, gameplay-HUD visibility. The developer panels (help / speed / anim debug) are hidden by default and toggled with backquote. A small "click to capture the mouse" hint replaces the old start overlay. |
| `src/core/Input.js` (modified) | Named block reasons (`block(reason, on)`: `menu`, `cutscene`, `defeated`). `locked` is now a getter / setter over them, which is compatible with the encounter's existing use. Added `clear()` and `exitPointerLock()`. |
| `src/core/Game.js` (modified) | The frame loop asks the flow what to do (`step` / `render` / `after`). The gameplay step itself is unchanged and in the same order. `?flow=off` keeps the old direct-to-gameplay mode. The encounter is created with `managed: true`. |
| `src/boss/BossEncounter.js` (modified) | `managed` option (no banners, no Enter / auto retry, player HP always shown), `holdIntro()` / `releaseIntro()`, `resetAll()`. The documented `combat` event is now actually emitted (it was listed in the API but never fired). |
| `src/boss/Boss.js` (modified) | `introHold`: the intro waits for the cutscene before starting the AI. |
| `src/world/LevelProgress.js` (modified) | `reset(i)`: fresh run at checkpoint i (time, respawns, visits). |
| `src/style.css`, `index.html`, `README.md` | Styles for the menus / HUD / cutscenes; page title "Graffiti Rush"; documentation. |

The boss AI, attacks, weapon, parkour, cover and city were not changed beyond the hooks listed. No removed mechanics were restored. No asset files were modified.

## Main menu / level select

- **Main menu:** artwork `assets/UI/MENU.jpg`, drawn at 16:9 inside a letterboxed stage. The artwork's baked placeholder buttons (STATS / SKILL / EXIT TO WINDOWS) are covered by the real button panel: PLAY, LEVEL SELECT, SETTINGS, CREDITS. **EXIT is omitted:** a browser tab can't close itself (`window.close()` only works for script-opened windows).
- **PLAY:** opening cutscene, then gameplay at A0.
- **Level select:** three cards (Sections A / B / C) with their checkpoint names taken from the route data (A: 6, B: 2, C: 5). START gives a fresh run at A0 / B0 / C0. `startRun()` resets once: encounter `resetAll()`, ammo refill, input blocks cleared, `progress.reset(i)`, HUD messages, run stats, music. Stale cutscene callbacks are ignored through a run id.
- **Section C start:** objective "Enter the central arena". Entering the arena starts the boss intro cutscene.

## Gameplay HUD

- **Player HP** (bottom left): cat portrait cropped from `assets/UI/HPBAR.jpg`, "HP 82 / 100", segmented pink → purple bar.
  - Damage: a light "chip" trails the fill, the bar shakes, and the existing red edge flash plays.
  - At 30 % or less the bar turns red and pulses, with a pulsing red vignette.
  - The value comes from the encounter's `PlayerHealth`, which is the only health model.
- **Ammo / reload / weapon status** (bottom right): the existing `WeaponController.hudInfo()` panel, restyled; no new ammo logic.
- **Crosshair:** the existing one, while aiming or hip-firing.
- **Objective** (top left): changes with the section or encounter state, e.g. "Cross the Urban District…", "Enter the central arena", "Defeat THE TAG KING" (plus an ammo-crate hint when out of ammo), "You were defeated", "THE TAG KING defeated!".
- **Location** (top centre): unchanged.

## Boss health UI

- Portrait cropped from `assets/UI/BOSSHPBAR.jpg`, name THE TAG KING, red segmented bar, "306 / 450 HP" from `boss.hp`.
- Smooth reduction: 0.2 s fill plus a delayed chip (0.35 s delay, 0.6 s catch-up).
- Defeat state: greyscale portrait, "DEFEATED".
- Hidden while dormant (outside the encounter) and 6 s after victory.

## Pause, settings, victory, defeat, summary

- **Pause:** Esc, losing pointer lock, or the tab being hidden.
  - Buttons: RESUME, SETTINGS, RESTART (fresh run of the current section), MAIN MENU. Shows a controls line and the location / run time.
  - Gameplay is not stepped while paused (render only). An Esc keydown within 300 ms of the lock loss it caused is ignored, so one Esc can't pause and resume.
- **Settings:**
  - Master / Music / SFX volume 0–100, applied as slider² gain;
  - mouse sensitivity 0.25–3× (`CONFIG.camera.sensitivity` = base × multiplier);
  - quality Low (0.75× resolution, no shadows) / Medium (1×, 1024 shadow map) / High (up to 2×, 2048).
  - DEFAULTS and BACK. BACK returns to whichever screen opened settings (main or pause).
- **Defeat** (1.6 s after the player reaches 0 HP): "DEFEATED".
  - Stats: run time, start section, checkpoints reached, respawns, boss attempts, boss fight time, boss HP left, damage dealt, damage taken (hits), shots fired, boss hits (head hits), accuracy against the boss.
  - RESTART retries the fight from the arena entrance (encounter `restart()`; the run's stats continue). LEVEL SELECT, MAIN MENU.
- **Victory** (3.6 s after the boss falls, so the topple is visible): "STAGE CLEAR" over `assets/UI/ENDGAME.jpg`.
  - Same stats except boss HP left.
  - RESTART is a fresh run of the same section. LEVEL SELECT, MAIN MENU.
- **Stats** are derived from existing data only: `LevelProgress` time / respawns / visits, `weapon.stats.shots`, encounter attempts / time / events. Combo, rank and death-count stats from the mockups (`COMBO.jpg`, `RANK.jpg`, `ENDGAME_HAS_UI.jpg`) were omitted because those systems don't exist.
- **Clean-up:** every mode change clears held input; menus and summaries exit pointer lock (and mark it as expected, so it isn't read as a pause); RESUME / RESTART / START request the lock inside the click gesture.

## Music and audio

- **Files** (served from Vite's `publicDir`): `./MUSIC/SONGLOOP.mp3` (44.9 s, stereo) and `./MUSIC/SONGBOSSLOOP.mp3` (44.9 s, stereo). Both decoded with no errors.
- **Mapping:** SONGLOOP plays in the menus, cutscenes and gameplay. SONGBOSSLOOP plays from the boss intro (encounter `start`) until victory or defeat, then crossfades back to SONGLOOP.
- **Mixing:** music is ducked to 45 % while paused and 70 % on the summary screen.
- **Setup:** `AudioContext` is created on the first pointerdown / keydown / touchstart; its listeners are removed after unlock. Each track is fetched + decoded once. Only one current source exists; a crossfade overlaps the outgoing one briefly, then it is stopped and disconnected.
- **SFX:** there are no SFX files in the project, so `sfx()` plays tiny synthesized placeholder blips (click / confirm / back / shot / hit / hurt) on the SFX bus. No music was composed or generated.

## Cutscenes

- **Opening** (15.6 s, 5 shots):
  - wide city skyline ("GRAFFITI CITY");
  - Section A rooftops ("THE ROOFTOPS");
  - elevated railway ("THE ELEVATED RAILWAY");
  - construction site ("THE CONSTRUCTION SITE — THE TAG KING is waiting");
  - a move from behind the player that blends into the live gameplay camera at A0 ("GO!").
  - Gameplay is frozen (no progress time, no boss update); the player settles and idles with input blocked.
  - SKIP (button, Enter, Space or Esc) ends it once and starts gameplay. Camera after the skip equals the rig pose: (0.45, 2.19, 13.54) in both.
- **Boss intro** (6.2 s, 3 shots; first attempt of each run):
  - low shot of the boss rising (its intro `crouchToStand`);
  - hero shot with the name card "THE TAG KING — Final boss · Construction site";
  - a move that blends into the gameplay camera, turned to face the boss ("FIGHT!").
  - Gameplay keeps running with input blocked ('cutscene' reason), so the boss animates. The boss stays in `intro` (invulnerable; `introHold`) until the cutscene ends or is skipped. `releaseIntro()` then starts the AI on the next update.
  - Retries within a run skip the cutscene (normal 2.6 s intro, "ROUND n" banner).

## Browser tests actually performed

Headless Chrome (SwiftShader), `vite preview` build, 960×540, `?bossgun=off`. Clicks are real CDP mouse events on the elements (trusted gestures); keys are CDP key events. Headless Chrome has no pointer lock, so the tests set `weapon.allowUnlocked = true` to fire the UZI.

| # | Test | Result |
|---|---|---|
| 1 | Main menu after load | Shown (screenshot), mode `menu`, input blocked (`menu`), audio still locked |
| 2 | First click (CREDITS) unlocks audio | Context `running`, SONGLOOP playing, 1 live source, master 0.64 / music 0.49 |
| 3 | Credits / Settings / Level select / Back | All screens shown and returned to main |
| 4 | Settings | Sensitivity 0.0022 → 0.0044; Low quality: pixel ratio 0.75, shadows off, 1024 map; master / music gains 0.25 / 0.16; stored in localStorage; restoring High gives 2048 map with shadows on. No context loss when switching quality alone (the one context loss seen was with a leftover test browser still holding the 5 M-triangle gun scene) |
| 5 | PLAY clicked 3× quickly | Exactly one run (`runId` 1), one cutscene play |
| 6 | Opening cutscene | 4 shots captured (skyline, rooftops, railway, hand-off); finished in 15.7 s → `playing`, HUD visible, input unblocked; player idle at the hand-off (after the fix) |
| 7 | Gameplay after the cutscene | W moved the player |
| 8 | Esc → pause | Mode `paused`; after 1.5 s run time and position unchanged; music ducked (0.315) |
| 9 | Pause → Settings → Esc | Back to pause screen |
| 10 | RESUME | State kept (same position, same run, time continued from 2.01 s) |
| 11 | Pause → RESTART clicked 2× | One new run (`runId` 2), back at A0, time reset |
| 12 | Pause → MAIN MENU | Mode `menu`, gameplay HUD hidden, one music source |
| 13 | Level select → Section C (2× click) | One run, at C0, objective "Enter the central arena", boss dormant, boss bar hidden |
| 14 | Enter the arena → boss intro cutscene | Mode `cutscene`, `introHold` true, boss `intro`, not vulnerable, input blocked; holding fire for 0.9 s: 0 shots; SONGBOSSLOOP crossfade (2 live sources during the fade, then 1) |
| 15 | Cutscene finished → combat | One `state:combat`; mode `playing`; objective "Defeat THE TAG KING" |
| 16 | UZI on the boss | Boss bar 450 → 306 HP with the chip trail; player HP 100 → 82 from a burst |
| 17 | Defeat **(shortcut: `health.damage(999)`)** | Defeat screen after 1.6 s with real stats; music back to SONGLOOP |
| 18 | Defeat → RESTART (2× click) | One retry, attempt 2, no cutscene, `ROUND 2`, combat |
| 19 | Victory **(shortcut: boss HP set to 30 / 20 / 10, then UZI)** | Boss bar "DEFEATED"; victory screen 3.6 s later (`ENDGAME.jpg`); stats real |
| 20 | Victory → RESTART | Fresh run C: boss 450, dormant, completed false, at C0 |
| 21 | Boss cutscene SKIP button clicked 2× | One skip, `combat` event emitted once, boss `approach` |
| 22 | Boss cutscene skipped with Esc | Skipped, no pause, one combat |
| 23 | Boss cutscene skipped with Enter | `combat` events 1, boss `approach`, mode `playing` |
| 24 | Opening skipped with Enter | Mode `playing`, skipped true, camera = rig pose, W moves the player |
| 25 | Victory → LEVEL SELECT → BACK | Level select shown, then main menu |
| 26 | Duplicate listeners / streams after all of this | Encounter listeners: flow's one per event plus the test's own; audio 1 live source; no console errors |
| 27 | `?flow=off` | No menus, unmanaged encounter, gameplay directly, movement works |

Node regressions after the changes:
- sandbox sims p2 / p4_nowall / p5_clip / p5_nowall / p6: 0 diff lines;
- boss encounter sim (unmanaged): same results as before (no-gun differences only).

`vite build` passes.

Bugs found by the tests and fixed:
- the opening left the player in the fall pose (the player is now updated during it);
- the summary delay counted the clamped sim dt (now real time);
- the "GO!" caption overlapped the player;
- the boss name card overlapped SKIP;
- the encounter never emitted its documented `combat` event;
- the killing shot was missed in the accuracy count (showed 150 %).

## Remaining issues

- **Not tested:** real pointer lock (headless has none), so the Esc-releases-lock → pause path and re-lock on RESUME were not exercised. The Esc keydown path was.
- **Not tested:** audible output (headless). Only context state, sources and gain values were checked. The SFX bus gain readback stays at its old value until something plays through it (Chrome only advances automation on active nodes), so the SFX slider value was checked through the stored volume, not the readback.
- **Not measurable:** FPS in headless SwiftShader. Cutscene timing uses real time; the screenshots were taken at slower-than-real frame rates.
- **SFX:** synthesized placeholders; no SFX files exist.
- **EXIT:** not available in a browser tab.
- **Unlocks:** level-select cards are all unlocked (no save / progression system exists).
- **Artwork:** the victory backdrop `ENDGAME.jpg` shows faint baked button art at the bottom right behind the panel.
- **Retry cutscene:** retries skip the boss intro cutscene by design; a new run plays it again.
