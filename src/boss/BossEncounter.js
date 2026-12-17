import * as THREE from 'three';
import { CharacterModel } from '../character/CharacterModel.js';
import { loadAnimationLibrary } from '../animation/AnimationLibrary.js';
import { PlayerHealth } from '../combat/PlayerHealth.js';
import { BossAnimator } from './BossAnimator.js';
import { BossFX } from './BossFX.js';
import { Boss } from './Boss.js';
import { BOSS, PLAYER_HEALTH } from './bossConfig.js';

// Final boss encounter flow in the Section C arena.
//
// state: 'dormant'        boss kneels; waiting for the player to step onto the arena floor
//        'intro'          boss rises (invulnerable), banner
//        'combat'         fight
//        'playerDefeated' player at 0 HP: controls locked, boss stands down;
//                         Enter (or a timeout) restarts the encounter at the arena entrance
//        'victory'        boss defeated: attacks stopped, hitboxes removed, completed = true
//
// For the UI (handled separately): encounter.getState() and encounter.on(type, fn) with
// 'state', 'start', 'combat', 'bossDamaged', 'playerDamaged', 'playerDefeated',
// 'restart', 'victory', 'ammo'.
//
// managed: true (the game's UI flow owns presentation): no banners, no Enter / auto
// retry (the defeat screen calls restart()), the player bar is always shown, and a
// cutscene can hold the intro (holdIntro / releaseIntro).

const inBox = (b, p) => p.x >= b[0] && p.x <= b[3] && p.y >= b[1] && p.y <= b[4] && p.z >= b[2] && p.z <= b[5];

/** Load the boss (model, baked clips) and build the encounter; the gun loads in the background. */
export async function createBossEncounter(opts) {
  const { scene, loader, aniso = 1, animBaseUrl, animFiles = [], fbxLoader, onProgress } = opts;
  const model = new CharacterModel();
  model.root.name = 'Boss';
  scene.add(model.root);
  await model.load(loader, BOSS.modelUrl, BOSS.height, aniso);
  if (!model.rig?.isHumanoid) throw new Error(`boss rig incomplete: ${model.rig?.missingBones?.join(', ')}`);
  const { clips, errors } = await loadAnimationLibrary(animBaseUrl, model.rig, { files: animFiles, only: BOSS.clips, onProgress, ...(fbxLoader ? { loader: fbxLoader } : {}) });
  for (const e of errors) console.error(`[Boss] clip ${e.file} (${e.key}): ${e.message}`);
  if (!clips.idle) throw new Error('boss idle clip failed to bake');
  const animator = new BossAnimator(model, clips, BOSS);
  const fx = new BossFX(scene);
  const boss = new Boss({ model, animator, fx, collision: opts.collision, cfg: BOSS });
  const enc = new BossEncounter({ ...opts, boss, clips });
  // The gun model is very heavy (2.5M triangles, 188 MB): don't block the game on it.
  const gunLoad = opts.loadGun ?? ((url) => loader.loadGLTF(url));
  enc.gunReady = gunLoad(BOSS.gunUrl)
    .then((gltf) => {
      animator.attachGun(gltf.scene);
      console.info('[Boss] gun model attached');
      return true;
    })
    .catch((err) => {
      console.warn('[Boss] gun model failed to load (muzzle falls back to the right hand):', err?.message ?? err);
      return false;
    });
  return enc;
}

export class BossEncounter {
  constructor({ boss, clips, scene, weapon, player, progress, cameraRig, hud, input, managed = false }) {
    this.managed = managed;
    this.boss = boss;
    this.clips = clips;
    this.weapon = weapon;
    this.player = player;
    this.progress = progress;
    this.cameraRig = cameraRig;
    this.hud = hud;
    this.input = input;
    this.cfg = BOSS;
    this.health = new PlayerHealth(PLAYER_HEALTH);
    this.state = 'dormant';
    this.completed = false;
    this.time = 0;
    this.t = 0;
    this.attempts = 0;
    this.listeners = new Map();
    this._unreg = [];
    this._registerHitboxes();

    this.health.onDamage = (amount, info) => {
      this.hud?.hurt?.();
      this.cameraRig?.kick?.(0.035, (Math.random() * 2 - 1) * 0.02);
      this._emit('playerDamaged', { amount, hp: this.health.hp, source: info.source });
    };
    this.health.onDefeat = () => this._playerDown();
    boss.on((e) => {
      if (e.type === 'combat' && this.state === 'intro') {
        this._setState('combat');
        this._emit('combat', { attempt: this.attempts });
      }
      if (e.type === 'damaged') this._emit('bossDamaged', { amount: e.amount, part: e.part, hp: e.hp });
      if (e.type === 'defeated') this._victory();
    });

    // Ammo stations (visual only, no collider).
    this.stations = BOSS.ammo.points.map(([x, z]) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.5), new THREE.MeshToonMaterial({ color: 0x3a7d44 }));
      crate.position.y = 0.25;
      const glow = new THREE.Mesh(
        new THREE.RingGeometry(0.75, 0.95, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x7cff9a, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      glow.position.y = 0.03;
      g.add(crate, glow);
      scene.add(g);
      return { group: g, glow, cd: 0 };
    });
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
    return () => this.listeners.set(type, this.listeners.get(type).filter((f) => f !== fn));
  }

  _emit(type, data = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn({ type, ...data });
  }

  _setState(s) {
    const prev = this.state;
    this.state = s;
    this.t = 0;
    console.info(`[Boss] encounter ${prev} -> ${s}`);
    this._emit('state', { state: s, prev });
  }

  _registerHitboxes() {
    if (!this.weapon || this._unreg.length) return;
    this._unreg = this.boss.hitboxes.map((h) => this.weapon.registerTarget(h));
  }

  _unregisterHitboxes() {
    for (const u of this._unreg) u();
    this._unreg = [];
  }

  _refillAmmo() {
    const w = this.weapon;
    if (!w) return;
    w.mag = w.cfg.stats.magazine;
    w.reserve = w.cfg.stats.reserve;
  }

  start() {
    if (this.state !== 'dormant' || this.completed) return;
    this.attempts++;
    this.time = 0;
    this._refillAmmo();
    this.boss.startIntro();
    this._setState('intro');
    if (!this.managed) this.hud?.banner?.('BOSS', BOSS.name, 2.4);
    this._emit('start', { attempt: this.attempts });
  }

  /** Cutscene: keep the boss in its intro (invulnerable, no AI) until releaseIntro(). */
  holdIntro() {
    if (this.state === 'intro') this.boss.introHold = true;
  }

  /** End of the intro cutscene (or skip): the boss AI starts on the next update, once. */
  releaseIntro() {
    const b = this.boss;
    b.introHold = false;
    if (b.state === 'intro') b.t = Math.max(b.t, this.cfg.introTime);
  }

  _playerDown() {
    if (this.state !== 'combat' && this.state !== 'intro') return;
    this._setState('playerDefeated');
    if (this.input) this.input.locked = true;
    if (!this.managed) this.hud?.banner?.('DEFEATED', 'Press Enter to retry the boss', 60);
    this._emit('playerDefeated', { attempt: this.attempts, bossHp: this.boss.hp });
  }

  /** Restart the encounter: player back to the arena entrance, full health and ammo. */
  restart() {
    if (this.completed) return;
    if (this.input) this.input.locked = false;
    this.health.reset();
    this._refillAmmo();
    this.boss.reset();
    this._registerHitboxes();
    const cps = this.progress?.route.checkpoints ?? [];
    const i = cps.findIndex((c) => c.id === BOSS.retryCheckpoint);
    this.player.cover?.cancel?.();
    if (this.progress && i >= 0) this.progress.warp(i);
    if (!this.managed) this.hud?.banner?.('RETRY', BOSS.name, 1.2);
    this._setState('dormant');
    this._emit('restart', { attempt: this.attempts });
  }

  _victory() {
    if (this.completed) return;
    this.completed = true;
    this._unregisterHitboxes(); // no further damage or hits on the defeated boss
    this._setState('victory');
    if (!this.managed) this.hud?.banner?.('BOSS DEFEATED', `${BOSS.name} · ${this.time.toFixed(1)} s`, 5);
    this._emit('victory', { time: this.time, attempts: this.attempts, playerHp: this.health.hp });
  }

  /** New run (level select / restart / main menu): everything back to the initial state. */
  resetAll() {
    if (this.input) this.input.locked = false;
    this.completed = false;
    this.attempts = 0;
    this.time = 0;
    this.health.reset();
    this.boss.reset();
    this._registerHitboxes();
    for (const s of this.stations) s.cd = 0;
    if (this.state !== 'dormant') this._setState('dormant');
    this.t = 0;
  }

  update(dt) {
    const p = this.player.position;
    this.t += dt;
    this.health.update(dt);
    if (this.state === 'dormant' && !this.completed && inBox(BOSS.trigger, p)) this.start();
    if (this.state === 'intro' || this.state === 'combat') this.time += dt;
    if (this.state === 'playerDefeated' && !this.managed) {
      const H = PLAYER_HEALTH;
      if ((this.t >= H.retryDelay && this.input?.wasActionPressed('retry')) || this.t >= H.autoRetry) this.restart();
    }
    this.boss.update(dt, { player: this.player, health: this.health, passive: this.state === 'playerDefeated' });
    this._updateStations(dt);
    this._updateHud();
  }

  _updateStations(dt) {
    const A = BOSS.ammo;
    const active = this.state === 'intro' || this.state === 'combat';
    for (const s of this.stations) {
      s.cd = Math.max(0, s.cd - dt);
      const ready = s.cd <= 0;
      s.glow.material.opacity = ready ? 0.55 + 0.3 * Math.sin(performance.now() / 200) : 0.12;
      if (!active || !ready || !this.weapon) continue;
      const d = Math.hypot(this.player.position.x - s.group.position.x, this.player.position.z - s.group.position.z);
      if (d > A.radius || this.player.position.y > 1) continue;
      if (this.weapon.reserve >= this.weapon.cfg.stats.maxReserve) continue;
      this.weapon.addReserve(A.amount);
      s.cd = A.cooldown;
      this.hud?.toast?.(`Ammo +${A.amount}`);
      this._emit('ammo', { reserve: this.weapon.reserve });
    }
  }

  _updateHud() {
    if (!this.hud?.setBossHealth) return;
    const engaged = this.state !== 'dormant' && !(this.state === 'victory' && this.t > 6);
    this.hud.setBossHealth(engaged ? BOSS.name : null, this.boss.hp, BOSS.health);
    this.hud.setPlayerHealth(this.managed || (engaged && !this.completed) ? this.health.hp : null, this.health.max);
  }

  getState() {
    return {
      state: this.state,
      completed: this.completed,
      time: +this.time.toFixed(2),
      attempts: this.attempts,
      boss: this.boss.info(),
      player: { hp: this.health.hp, max: this.health.max, alive: this.health.alive, stats: this.health.stats },
    };
  }
}
