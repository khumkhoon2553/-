import { AudioManager } from '../audio/AudioManager.js';
import { Settings } from '../ui/Settings.js';
import { Menus } from '../ui/Menus.js';
import { CutscenePlayer } from '../cinematics/CutscenePlayer.js';
import { OPENING, bossIntro } from '../cinematics/shots.js';
import { BOSS } from '../boss/bossConfig.js';
import { CONFIG } from './config.js';

// Presentation flow on top of the gameplay systems (which it never duplicates): menus,
// level select, pause, settings, cutscenes, music and the end-of-game summary.
//
// mode: 'menu'     menu screens; gameplay is not updated (nor rendered: the screens are opaque)
//       'cutscene' opening (gameplay frozen) or boss intro (gameplay runs with input blocked)
//       'playing'  gameplay
//       'paused'   rendered, not updated (settings can be opened from here)
//       'summary'  victory / defeat screen over the frozen scene
//
// A "run" starts at a section (PLAY = Section A after the opening cutscene; level select
// = any section). Run stats are derived from the existing systems (LevelProgress time /
// respawns / visits, weapon shot counter, encounter events): nothing is tracked twice.

const ZONE = { A: 1, B: 2, C: 3 };
const MUSIC = { loop: 'SONGLOOP', boss: 'SONGBOSSLOOP' };
const fmtTime = (s) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;

export class GameFlow {
  constructor(game, { sectionTitles }) {
    this.game = game;
    this.sectionTitles = sectionTitles;
    this.mode = 'menu';
    this.run = null;
    this.runId = 0;
    this.pending = null; // { t, kind } delayed summary
    this.log = []; // flow events (tests / debugging)
    const base = import.meta.env?.BASE_URL ?? './';
    this.audio = new AudioManager({
      tracks: { [MUSIC.loop]: `${base}MUSIC/SONGLOOP.mp3`, [MUSIC.boss]: `${base}MUSIC/SONGBOSSLOOP.mp3` },
      samples: { playerGun: `${base}MUSIC/playergunsound.mp3`, bossGun: `${base}MUSIC/BOSSgunsound.mp3` },
    });
    this.settings = new Settings({ audio: this.audio, renderer: game.renderer, scene: game.scene, sun: game.sun, cameraCfg: CONFIG.camera });
    this.settings.apply();
    this.cutscene = new CutscenePlayer(game.container);
    this.menus = new Menus(game.container, { onAction: (a, arg) => this._action(a, arg), sections: this._sections(), settings: this.settings });
    this.menus.onTransition = () => this.audio.sfx('whoosh');

    const { input, hud } = game;
    this._bindEvents(input, hud);
    this._bindGame();
  }

  _log(msg) {
    this.log.push(`${(performance.now() / 1000).toFixed(2)} ${msg}`);
    if (this.log.length > 200) this.log.shift();
  }

  _sections() {
    const cps = this.game.level.route.checkpoints;
    const desc = {
      A: 'Streets, rooftops, a swing line and the elevated railway.',
      B: 'Bowls, ramps and the arena floor of the skate park.',
      C: 'A multi-story construction site. Final boss in the central arena.',
    };
    return ['A', 'B', 'C'].map((id, i) => ({
      id,
      num: i + 1,
      title: this.sectionTitles[id],
      desc: desc[id],
      checkpoints: cps.filter((c) => c.section === id).map((c) => c.name),
    }));
  }

  // ------------------------------------------------------------------ input / events

  _bindEvents(input, hud) {
    this._lockLostAt = -1e9;
    document.addEventListener('pointerlockchange', () => {
      const locked = input.pointerLocked;
      hud.setCaptureHint(this.mode === 'playing' && !locked);
      if (!locked && this.mode === 'playing' && !this._expectUnlock) {
        this._lockLostAt = performance.now();
        this.pause('pointer lock released');
      }
      this._expectUnlock = false;
    });
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape') {
        if (performance.now() - this._lockLostAt < 300) return; // the same Esc released the pointer lock
        if (this.mode === 'playing') this.pause('Esc');
        else if (this.mode === 'paused') this.menus.screen === 'pause' ? this.resume() : this._action('back');
        else if (this.mode === 'cutscene') this.cutscene.skip();
        else if (this.mode === 'menu' && this.menus.screen !== 'main') this._action('back');
      } else if ((e.code === 'Enter' || e.code === 'Space') && this.mode === 'cutscene') {
        e.preventDefault();
        this.cutscene.skip();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'playing') this.pause('tab hidden');
    });
    hud.el.start.addEventListener('click', () => this._lock());
    this.game.renderer.domElement.addEventListener('click', () => {
      if (this.mode === 'playing' && !input.pointerLocked) this._lock();
    });
  }

  _bindGame() {
    const g = this.game;
    const enc = g.bossEncounter;
    g.weapon?.on('reload', (e) => this.audio.sfx(e.phase === 'start' ? 'reloadOut' : 'reloadIn'));
    g.weapon?.on('empty', () => this.audio.sfx('empty'));
    g.weapon?.on('shot', () => {
      // Real recording (playergunsound.mp3); synthesized fallback until it is decoded.
      if (!this.audio.playSample('playerGun', { gain: 0.9, slice: 0.16, max: 3, gap: 0.03 })) this.audio.sfx('uzi', { pitch: 0.94 + Math.random() * 0.12 });
      if (!this.run || !enc) return;
      // The killing shot reports its hit (-> victory) before its 'shot' event: still count it.
      if (enc.state === 'combat' || enc.state === 'intro' || this.run.killShot) this.run.bossShots++;
      this.run.killShot = false;
    });
    if (!enc) return;
    enc.boss.on((e) => {
      if (e.type === 'telegraph' && e.attack === 'roar') {
        this.audio.sfx('roarCharge');
        g.hud.banner('ROAR!', 'Get out of the red ring or take cover (F)', e.time ?? 2.4);
      } else if (e.type === 'telegraph') this.audio.sfx(e.attack === 'slam' ? 'warnSlam' : e.phase === 'lock' ? 'warnLock' : 'warnTrack', e.variant === 'stomp' ? { pitch: 1.4 } : {});
      else if (e.type === 'roar') this.audio.sfx('roarBlast');
      else if (e.type === 'shot') {
        // Real recording (BOSSgunsound.mp3); synthesized fallback until decoded.
        if (!this.audio.playSample('bossGun', { gain: 0.85, slice: 0.2, max: 3, gap: 0.04 })) this.audio.sfx('bossShot', { pitch: 0.92 + Math.random() * 0.16 });
      }
      else if (e.type === 'slam') this.audio.sfx('slamImpact', e.variant === 'stomp' ? { pitch: 1.3, gain: 0.8 } : {});
      else if (e.type === 'defeated') this.audio.sfx('bossDefeat');
    });
    enc.on('start', (e) => this._bossStart(e));
    enc.on('bossDamaged', (e) => {
      this.audio.sfx('hit');
      if (!this.run) return;
      this.run.bossHits++;
      if (e.part === 'head') this.run.headHits++;
      this.run.damageDealt += e.amount;
    });
    enc.on('playerDamaged', (e) => {
      this.audio.sfx('hurt');
      if (this.run) {
        this.run.damageTaken += e.amount;
        this.run.hitsTaken++;
      }
    });
    enc.on('playerDefeated', () => {
      if (this.run) this.run.defeats++;
      this.pending = { t: 1.6, kind: 'defeat' };
      this.audio.playMusic(MUSIC.loop, 2.0);
      this._log('player defeated');
    });
    enc.on('victory', () => {
      this.levelComplete = true;
      if (this.run) this.run.killShot = true;
      this.pending = { t: 3.6, kind: 'victory' };
      this.audio.playMusic(MUSIC.loop, 2.5);
      this._log('victory');
    });
  }

  _lock() {
    this.game.input.requestPointerLock();
  }

  _unlockPointer() {
    if (!document.pointerLockElement) return;
    this._expectUnlock = true;
    this.game.input.exitPointerLock();
  }

  // ------------------------------------------------------------------ menu actions

  _action(a, arg) {
    const m = this.menus;
    this._log(`action ${a}${arg ? ' ' + arg : ''}`);
    if (a !== 'startLevel1' && a !== 'play') this.audio.sfx(a === 'back' ? 'back' : 'click');
    switch (a) {
      case 'play':
        this.audio.sfx('confirm');
        this._lock();
        m.transition(() => this.startRun('A', { opening: true }));
        break;
      case 'level1': // the only unlocked level -> zone progression screen
        if (m.screen !== 'levels') break;
        m.setZoneStatus(this._zoneStatus());
        m.show('zones');
        break;
      case 'startLevel1': // always Zone 1: zones are sequential, never selected directly
        if (m.screen !== 'zones') break;
        this.audio.sfx('confirm');
        this._lock();
        m.transition(() => this.startRun('A', { opening: true }));
        break;
      case 'levels':
        if (this.mode !== 'menu') this.toMenu('levels');
        else m.show('levels');
        break;
      case 'settings':
        this.settingsFrom = m.screen;
        m.show('settings');
        break;
      case 'credits':
        m.show('credits');
        break;
      case 'resetSettings':
        this.settings.reset();
        m.show('settings');
        break;
      case 'back':
        if (m.screen === 'settings' && this.settingsFrom === 'pause') m.show('pause');
        else if (m.screen === 'zones') m.show('levels');
        else m.show('main');
        break;
      case 'resume':
        this.resume();
        break;
      case 'restart':
        this._lock();
        if (this.mode === 'summary' && this.summaryKind === 'defeat') m.transition(() => this.retryBoss());
        else m.transition(() => this.startRun('A'));
        break;
      case 'menu':
        m.transition(() => this.toMenu('main'));
        break;
    }
  }

  /** Show the main menu (after loading). */
  showMainMenu() {
    this.toMenu('main');
  }

  toMenu(screen = 'main') {
    const g = this.game;
    this.cutscene.skip();
    this.pending = null;
    this.mode = 'menu';
    this._unlockPointer();
    g.input.block('menu', true);
    g.input.clear();
    g.hud.setGameplayVisible(false);
    g.hud.setCaptureHint(false);
    this.menus.show(screen);
    this.audio.setDuck(1);
    this.audio.playMusic(MUSIC.loop);
    this._log(`menu ${screen}`);
  }

  // ------------------------------------------------------------------ runs

  /** Fresh run from a section's first checkpoint: everything gameplay-side reset once. */
  startRun(section, { opening = false } = {}) {
    const g = this.game;
    const runId = ++this.runId;
    this.cutscene.skip(); // a running cutscene's onEnd sees the stale runId and does nothing
    this.pending = null;
    const cps = g.level.route.checkpoints;
    const i = Math.max(0, cps.findIndex((c) => c.id === `${section}0`));
    g.bossEncounter?.resetAll();
    if (g.weapon) {
      g.weapon.reloadT = null;
      g.weapon.mag = g.weapon.cfg.stats.magazine;
      g.weapon.reserve = g.weapon.cfg.stats.reserve;
    }
    g.input.blocks.clear();
    g.input.clear();
    g.progress.reset(i);
    g.hud.clearMessages();
    g.hud.setLocation(this.sectionTitles[section], cps[i].name);
    this.run = {
      section,
      startShots: g.weapon?.stats.shots ?? 0,
      bossShots: 0,
      bossHits: 0,
      headHits: 0,
      damageDealt: 0,
      damageTaken: 0,
      hitsTaken: 0,
      defeats: 0,
      bossCutscenes: 0,
      killShot: false,
    };
    this.audio.setDuck(1);
    this.audio.playMusic(MUSIC.loop);
    this.menus.show(null);
    this._log(`run ${runId} start ${section}${opening ? ' (opening)' : ''}`);
    if (opening) {
      this.mode = 'cutscene';
      g.input.block('cutscene', true);
      g.hud.setGameplayVisible(false);
      g.hud.setCaptureHint(false);
      this.cutscene.play(OPENING, {
        onEnd: ({ skipped }) => {
          if (runId !== this.runId) return;
          this._log(`opening end${skipped ? ' (skipped)' : ''}`);
          this._enterPlaying();
          g.hud.banner(`ZONE ${ZONE[section]}`, this.sectionTitles[section], 2.4);
        },
      });
    } else {
      this._enterPlaying();
      g.hud.banner(`ZONE ${ZONE[section]}`, this.sectionTitles[section], 2.4);
    }
  }

  /** Zone progression for the zone screen: from the furthest zone reached this session. */
  _zoneStatus() {
    const best = this.bestZone ?? 0; // 0 = nothing reached yet; 1..3 = furthest zone entered
    const done = this.levelComplete;
    return [1, 2, 3].map((z) => (done || z < best ? 'done' : z === best ? 'current' : z === 1 && best === 0 ? 'next' : 'locked'));
  }

  _enterPlaying() {
    const g = this.game;
    this.mode = 'playing';
    g.input.block('cutscene', false);
    g.input.block('menu', false);
    g.input.clear();
    g.hud.setGameplayVisible(true);
    g.hud.setCaptureHint(!g.input.pointerLocked);
    this.menus.show(null);
    this.audio.setDuck(1);
  }

  /** Boss encounter started (player entered the arena). First attempt: intro cutscene. */
  _bossStart(e) {
    const g = this.game;
    const enc = g.bossEncounter;
    this.audio.playMusic(MUSIC.boss, 1.0);
    if (!this.run || this.mode !== 'playing' || e.attempt > 1 || this.run.bossCutscenes > 0) {
      if (e.attempt > 1) g.hud.banner('ROUND ' + e.attempt, BOSS.name, 1.6);
      this._log(`boss start attempt ${e.attempt} (no cutscene)`);
      return;
    }
    this.run.bossCutscenes++;
    const runId = this.runId;
    enc.holdIntro();
    g.input.block('cutscene', true);
    g.player.cover?.cancel?.();
    // Face the boss: the cutscene's last shot hands over to a camera looking at it.
    const p = g.player.position;
    const b = enc.boss.position;
    const yaw = Math.atan2(-(b.x - p.x), -(b.z - p.z));
    g.cameraRig.yaw = yaw;
    g.cameraRig.pitch = 0.12;
    g.player.facing = yaw + Math.PI;
    this.mode = 'cutscene';
    g.hud.setGameplayVisible(false);
    g.hud.setCaptureHint(false);
    this._log(`boss intro cutscene (attempt ${e.attempt})`);
    this.cutscene.play(bossIntro(), {
      onEnd: ({ skipped }) => {
        if (runId !== this.runId) return;
        this._log(`boss intro end${skipped ? ' (skipped)' : ''}`);
        enc.releaseIntro();
        this._enterPlaying();
      },
    });
  }

  /** Defeat screen RESTART: retry the fight from the arena entrance (run continues). */
  retryBoss() {
    const g = this.game;
    this.pending = null;
    g.input.clear();
    g.hud.clearMessages();
    g.bossEncounter.restart();
    this._enterPlaying();
    this._log('retry boss');
  }

  pause(reason = '') {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this._unlockPointer();
    this.game.input.clear();
    this.game.hud.setCaptureHint(false);
    this.menus.setPauseInfo(this._pauseInfo());
    this.menus.show('pause');
    this.audio.setDuck(0.45);
    this._log(`pause (${reason})`);
  }

  resume() {
    if (this.mode !== 'paused') return;
    this._lock();
    this._enterPlaying();
    this._log('resume');
  }

  _pauseInfo() {
    const g = this.game;
    const cp = g.progress.checkpoint;
    return `${this.sectionTitles[cp.section]} · ${cp.name} · ${fmtTime(g.progress.time)}`;
  }

  _showSummary(kind) {
    const g = this.game;
    const enc = g.bossEncounter;
    const r = this.run;
    const pr = g.progress;
    this.mode = 'summary';
    this.summaryKind = kind;
    this._unlockPointer();
    g.input.clear();
    g.hud.setGameplayVisible(false);
    g.hud.setCaptureHint(false);
    this.audio.setDuck(0.7);
    const shots = (g.weapon?.stats.shots ?? 0) - r.startShots;
    const stats = [];
    stats.push(['Run time', fmtTime(pr.time)]);
    stats.push(['Started at', `Zone ${ZONE[r.section]}`]);
    stats.push(['Checkpoints reached', `${pr.visited.size} / ${pr.route.checkpoints.length}`]);
    stats.push(['Respawns', `${pr.respawns}`]);
    stats.push(['Boss attempts', `${enc.attempts}`]);
    stats.push(['Boss fight time', fmtTime(enc.time)]);
    if (kind === 'defeat') stats.push(['Boss HP left', `${Math.ceil(enc.boss.hp)} / ${BOSS.health}`]);
    stats.push(['Damage dealt', `${Math.round(r.damageDealt)}`]);
    stats.push(['Damage taken', `${Math.round(r.damageTaken)} (${r.hitsTaken} hits)`]);
    stats.push(['Shots fired', `${shots}`]);
    stats.push(['Boss hits', `${r.bossHits}${r.headHits ? ` (${r.headHits} head)` : ''}`]);
    if (r.bossShots > 0) stats.push(['Accuracy vs boss', `${Math.round((100 * r.bossHits) / r.bossShots)}%`]);
    this.lastSummary = { kind, stats };
    this.audio.sfx(kind === 'victory' ? 'victory' : 'defeat');
    this.menus.showSummary(
      kind === 'victory'
        ? { victory: true, title: 'STAGE CLEAR', message: `${BOSS.name} is down. Graffiti City is yours.`, stats }
        : { victory: false, title: 'DEFEATED', message: `${BOSS.name} still stands. RESTART retries the fight from the arena entrance.`, stats },
    );
    this._log(`summary ${kind}`);
  }

  // ------------------------------------------------------------------ frame

  _objective() {
    const g = this.game;
    const zone = { A: 1, B: 2, C: 3 }[g.progress.checkpoint.section] ?? 1;
    this.bestZone = Math.max(this.bestZone ?? 0, zone);
    const enc = g.bossEncounter;
    if (enc && enc.state !== 'dormant') {
      if (enc.state === 'victory') return `${BOSS.name} defeated!`;
      if (enc.state === 'playerDefeated') return 'You were defeated';
      const w = g.weapon;
      const low = w && w.reserve === 0 && w.mag < 8;
      return `Defeat ${BOSS.name}${low ? ' · ammo crates: green rings at the arena corners' : ''}`;
    }
    const sec = g.progress.checkpoint.section;
    if (sec === 'A') return 'Cross the Urban District: rooftops, swing line, elevated railway';
    if (sec === 'B') return 'Cross the Skate Park to the construction site';
    return enc?.completed ? 'Explore the construction site' : 'Enter the central arena';
  }

  /** Footsteps / landing / parkour / slide / aim sounds from the player's existing state. */
  _movementSfx(dt) {
    const g = this.game;
    const p = g.player;
    const st = p.state;
    const prev = this._pstate;
    this._pstate = st;
    if (st !== prev) {
      const k = { vault: 'vault', mantle: 'mantle', climb: 'climb', swing: 'swing', slide: 'slide' }[st];
      if (k) this.audio.sfx(k);
    }
    if (p.landed && p.landImpact > 3) this.audio.sfx('land', { gain: Math.min(1.3, 0.5 + p.landImpact / 12) });
    const moving = ['walk', 'run', 'sprint', 'crouch_walk', 'cover_move'].includes(st) && p.grounded;
    const speed = p.horizontalSpeed;
    if (moving && speed > 0.6) {
      // Cadence grows with speed: ~2 steps/s walking, ~3.3 sprinting.
      this._stepT = (this._stepT ?? 0) + dt * (1.6 + speed * 0.26);
      if (this._stepT >= 1) {
        this._stepT -= 1;
        const quiet = st === 'crouch_walk' || st === 'cover_move';
        this.audio.sfx('step', { gain: quiet ? 0.45 : 0.7 + speed * 0.05, pitch: 0.9 + Math.random() * 0.2 });
      }
    } else this._stepT = 0.6;
    const aiming = !!g.weapon?.aiming;
    if (aiming !== this._aiming) {
      if (this._aiming !== undefined) this.audio.sfx(aiming ? 'aimIn' : 'aimOut');
      this._aiming = aiming;
    }
  }

  /** Called by Game every frame. Returns what the game loop should do. */
  frame(dt, realDt) {
    const g = this.game;
    switch (this.mode) {
      case 'menu':
        g.input.consumeMouse();
        return { step: false, render: false };
      case 'cutscene': {
        const boss = this.cutscene.active?.def.name === 'bossIntro';
        if (boss) return { step: true, render: true, after: () => this.cutscene.update(realDt, g.camera) };
        // Opening: gameplay frozen; the player idles at the start, the rig provides the hand-off pose.
        g.input.consumeMouse();
        g.weapon?.preUpdate(dt);
        g.player.update(dt); // input is blocked: the player just settles / idles at the start
        g.animator.update(dt, g.player.getAnimationState());
        g.weapon?.preCamera(dt);
        g.cameraRig.updatePosition(dt, g.player.position, 0);
        g.weapon?.update(dt); // holding pose after the mixer (input is blocked: no firing)
        this.cutscene.update(realDt, g.camera);
        return { step: false, render: true };
      }
      case 'playing':
        if (this.pending && (this.pending.t -= realDt) <= 0) { // real time: independent of the sim's dt clamp
          const k = this.pending.kind;
          this.pending = null;
          this._showSummary(k);
          return { step: false, render: true };
        }
        g.hud.setObjective(this._objective());
        return { step: true, render: true, after: () => this._movementSfx(realDt) };
      default: // paused, summary
        g.input.consumeMouse();
        return { step: false, render: true };
    }
  }

  info() {
    return {
      mode: this.mode,
      screen: this.menus.screen,
      busy: this.menus.busy,
      run: this.run ? { ...this.run } : null,
      runId: this.runId,
      pending: this.pending,
      cutscene: this.cutscene.info(),
      audio: this.audio.info(),
      settings: { ...this.settings.values },
      sensitivity: CONFIG.camera.sensitivity,
      blocks: [...this.game.input.blocks],
      locked: this.game.input.pointerLocked,
      summary: this.lastSummary ?? null,
    };
  }
}
