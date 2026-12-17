# AI uses: session summary (Graffiti Rush, Three.js third-person parkour game)

AI tool: **Claude Code** (Anthropic CLI agent), working in `D:\MY Project\MIT_CHALANGE\game`.
Period: 16–17 Dec 2026. Every session followed the same flow: the user pasted a phase prompt, then the AI inspected the code and assets, implemented, tested (Node simulations plus a headless Chrome browser), and wrote a log. Commits were made only when the user asked.

No secrets, API keys, tokens or credentials were used in this work, and none appear in these files. Before committing, every file was scanned for `ABSK…`, `sk-…`, `AKIA…`, `ghp_…`, `xox…`, `AIza…`, private keys and `password/token/secret = …`; the only hits were the bare word "ABSK" in earlier scan reports.

## Log file index

| File | Contents |
|---|---|
| `claude-kit-1216-01.txt` | Raw export (`/export`) of session 1, part 1: Phase 0 project inspection, Phase 1 prototype |
| `claude-kit-1216-02.txt` | Raw export of session 1, part 2: rework of the character animation (Phase 1.5) |
| `claude-kit-1216-03.txt` | Raw export of session 1, part 3 (cumulative): Phase 2 crouch and slide |
| `phase3-parkour-log.md` | Phase 3: vault, mantle, climb with clip pools |
| `phase4-wall-movement-log.md` | Phase 4: Hold-Space traversal, wall movement |
| `phase5-cover-system-log.md` | Phase 5: third-person cover system (F) |
| `phase6-weapon-system-log.md` | Phase 6: UZI, aiming, hitscan shooting |
| `phase7-level-design-log.md` | Phase 7: graffiti city (Sections A / B / C), checkpoints, swing bars |
| `boss-encounter-log.md` | Final boss THE TAG KING: AI, attacks, health, victory / defeat |
| `ui-audio-cinematics-log.md` | Menus, HUD, pause / settings, music, two cutscenes, end-of-game summary |
| `final-polish-log.md` | Final polish: SFX, 5-level select, 3-zone progression, boss difficulty, real gun audio, aggressive boss and roar |
| `AI-USES-SESSIONS.md` | This file (overview of all sessions) |

## Sessions and work done

| # | Session / main prompt (as given) | What was done | Result / commit |
|---|---|---|---|
| 1 | **PHASE 0 — PROJECT INSPECTION & DEVELOPMENT PREPARATION** | Inspected the project, assets and character model; planned the phases | Plan |
| 2 | **"Proceed directly to Phase 1…"** | Three.js + Vite sandbox, third-person camera, AABB collision, move / sprint, HUD | `8c60067` Phase 1 |
| 3 | **CRITICAL REWORK — CHARACTER ANIMATION QUALITY** | Mixamo FBX clips retargeted onto the rig, animation state machine, speed blend, debug panel | `fdebfff` Phase 1.5 |
| 4 | **PHASE 2 — CROUCH & SLIDE SYSTEM** | Crouch toggle, slide with collision heights from the clips | `14b8bc0` Phase 2 |
| 5 | **Phase 3 — Vault & Climb** | Obstacle probe, clip pools (vault / mantle / wall climb), clip analysis, root-motion warping | Combined in `094d984` |
| 6 | **Phase 4 — Advanced Parkour & Hold-to-Traverse** | Hold-Space auto-parkour. Wall run, wall jump, standalone jump and ledge grab were later removed at the user's request | Combined in `094d984` |
| 7 | **Phase 5 — Third-Person Cover System** | Cover with F, moving along cover, corners, cover-to-cover transitions | Combined in `094d984` |
| 8 | **Phase 6 — UZI Weapon Integration & Third-Person Shooting** | Gun mount, aim camera, hitscan, recoil, reload, crosshair, ammo HUD | `094d984` Phases 3–6 |
| 9 | **PHASE 7 — Urban Graffiti City Level Design** (+ swing) | City in three sections (A street / rooftops / railway, B skate park, C construction site), 13 checkpoints, out-of-bounds respawn, two swing bars | In `1dd486a` |
| 10 | **BOSS IMPLEMENTATION — COMPLETE PLAYABLE FINAL BOSS ENCOUNTER** | Boss ENEMYBOSS.glb + gun, clips baked onto its rig, state machine (intro / approach / burst / slam / stagger / defeat), player HP, retry, ammo stations | In `1dd486a` |
| 11 | **UI, AUDIO, CINEMATICS & END-OF-GAME SUMMARY** | Main menu, level select, HUD (HP / boss bar / ammo / objective), pause, settings, victory / defeat with real stats, SONGLOOP / SONGBOSSLOOP music, opening and boss-intro cutscenes | In `1dd486a` |
| 12 | **FINAL 30-MINUTE POLISH — AUDIO, LEVEL SELECT UI & BOSS DIFFICULTY** | Synthesized SFX, five-level select (only Level 1 open), three sequential zones, boss attack variants (snap / heavy / slam / stomp), pressure phases | In `1dd486a` |
| 13 | **TARGETED POLISH — REAL GUN AUDIO & AGGRESSIVE BOSS COMBAT** | `playergunsound.mp3` / `BOSSgunsound.mp3` played as per-shot slices, compressor, chasing gunfire, longer bursts, Roar attack with a long telegraph | In `1dd486a` |
| 14 | **Collect the AI-use sessions, check the logs, commit and push to GitHub** | This summary, secret scan, Git LFS for files over 100 MB, merge with the GitHub repo's initial commit, push | Final commit (see git log) |

## Common rules (user constraints repeated in many prompts)

- Never modify the original model files; don't put secrets or tokens into files.
- `ai-logs/` is normally written only by the user's `/export`. The AI writes log files only when the prompt names them, as in this request.
- Don't restore the removed parkour mechanics: Wall Run, Wall Jump, the standalone jump, Ledge Grab, Hang Idle.
- Make an original game; don't copy an existing game.
- Each phase is strictly scoped. Report only test results that were actually run.

## Testing methods used

- **Node simulations:** the real game modules with sandbox physics; regression comparison against earlier results.
- **Headless Chrome (SwiftShader):** real clicks and keys through CDP, screenshots, and checks of game state.
- **Production build:** `vite build` passed after every change.

## Notes

- **Exports:** raw exports exist only for session 1 (`claude-kit-*.txt`). For later sessions the record is the per-phase logs, because the user hadn't exported them. If the transcripts are required, run `/export ai-logs/<name>.txt` and commit again.
- **Large assets:** `ENIMYBOSSGUN.glb` (188 MB), `GUNFORALLENEMYNOTBOSS.glb` (191 MB) and `dist.zip` (183 MB) exceed GitHub's 100 MB limit, so they are stored with **Git LFS**.
