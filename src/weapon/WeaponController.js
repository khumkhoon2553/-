import * as THREE from 'three';
import { WEAPON } from './weaponConfig.js';
import { WeaponModel } from './WeaponModel.js';
import { WeaponPose } from './WeaponPose.js';
import { WeaponEffects } from './WeaponEffects.js';
import { rayBoxes, segmentBlocked } from './raycast.js';
import { damp, wrapAngle } from '../utils/math.js';

// Phase 6 weapon system: the UZI in the right hand, aiming (hold RMB), automatic fire
// (LMB), ammunition and reload (R). Fictional arcade mechanics.
//
// Frame order (Game): preUpdate (input -> requests for the player) -> player ->
// animator -> preCamera (aim blend -> camera) -> camera -> update (aim point, pose,
// firing, effects). Shots are hitscan against the level's collision boxes plus any
// registered targets; 'shot' / 'hit' / 'reload' / 'empty' events and registerTarget()
// are the hooks for the Phase 7 combat system (no damage model here).
//
// State priorities (highest first):
//   parkour action (vault / mantle / wall climb) — weapon lowered, no aim / fire, reload paused
//   slide — no aim / fire (gun kept close)
//   cover enter / exit / transitions / turns — no aim / fire
//   cover idle / move — RMB asks the cover system for a cover aim (pop up over low cover,
//     step out at a high-cover edge); fire only while that aim is up
//   free movement — RMB aims (walk speed, no sprint, body follows the aim);
//     LMB alone fires from the hip (gun raised, body turns to the aim, no sprint)
// Reload runs in any state but parkour; it blocks firing, not aiming.

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

export class WeaponController {
  constructor({ scene, input, camera, cameraRig, character, collision, cfg = WEAPON }) {
    this.scene = scene;
    this.input = input;
    this.camera = camera;
    this.cameraRig = cameraRig;
    this.character = character;
    this.collision = collision;
    this.cfg = cfg;
    this.model = new WeaponModel(cfg);
    this.player = null;
    this.ready = false;
    this.mag = cfg.stats.magazine;
    this.reserve = cfg.stats.reserve;
    this.reloadT = null;
    this.cooldown = 0;
    this.bloom = 0;
    this.aimW = 0;
    this.raiseW = 0;
    this.raiseHold = 0;
    this.travW = 1;
    this.reloadW = 0;
    this.coverHoldW = 0;
    this.recoil = { back: 0, pitch: 0 };
    this.request = { aim: false, face: false, noSprint: false, aimYaw: 0 };
    this.aimPoint = new THREE.Vector3();
    this.aimDir = new THREE.Vector3(0, 0, -1);
    this.blocked = null; // why firing is blocked right now (null = clear)
    this.status = 'ready';
    this.allowUnlocked = false; // tests: accept mouse buttons without pointer lock
    this.targets = [];
    this.listeners = {};
    this.stats = { shots: 0, hits: 0, reloads: 0, dry: 0, blockedFrames: 0 };
    this._shotIndex = 0;
    this._firePrev = false;
  }

  async load(loader) {
    await this.model.load(loader);
    return this;
  }

  /** Mount in the hand (rest pose) and build the pose layer + effects. */
  attach(player) {
    this.player = player;
    this.mounted = this.model.attach(this.character);
    this.pose = new WeaponPose(this.character, this.model, this.cfg);
    this.effects = new WeaponEffects(this.scene, this.model.muzzle, this.cfg.effects);
    this.ready = true;
  }

  on(type, fn) {
    (this.listeners[type] ??= []).push(fn);
    return () => (this.listeners[type] = this.listeners[type].filter((f) => f !== fn));
  }

  _emit(type, e) {
    for (const fn of this.listeners[type] ?? []) fn(e);
  }

  /** Phase 7 hook: { box: THREE.Box3, onHit?(hit) } becomes shootable. */
  registerTarget(t) {
    this.targets.push(t);
    return () => (this.targets = this.targets.filter((x) => x !== t));
  }

  get reloading() {
    return this.reloadT !== null;
  }

  // ---------------------------------------------------------------------------
  // Player-side context
  // ---------------------------------------------------------------------------

  _ctx() {
    const p = this.player;
    const cover = p.cover;
    const parkour = !!p.parkour?.active;
    const coverBusy = !!cover?.active && !['idle', 'move', 'aim'].includes(cover.mode);
    return {
      parkour,
      slide: p.posture === 'slide',
      cover: !!cover?.active,
      coverAim: !!cover?.aimActive,
      busy: parkour || p.posture === 'slide' || coverBusy,
    };
  }

  /** Before the player update: read input and tell the player what the weapon needs. */
  preUpdate(dt) {
    const r = this.request;
    if (!this.ready) {
      r.aim = r.face = r.noSprint = false;
      return;
    }
    const inp = this.input;
    const live = inp.pointerLocked || this.allowUnlocked;
    this.aimHeld = live && inp.isActionDown('aim');
    this.fireHeld = live && inp.isActionDown('fire');
    this.firePressed = live && inp.wasActionPressed('fire');
    if (inp.wasActionPressed('reload')) this.startReload();
    const c = this._ctx();
    const s = this.cfg.stats;
    if (this.fireHeld && !c.cover && !c.busy && !this.aimHeld) this.raiseHold = s.hipHold;
    else this.raiseHold = Math.max(0, this.raiseHold - dt);
    r.aim = this.aimHeld && !c.parkour && !c.slide; // in cover: the cover system decides
    r.face = !c.cover && !c.busy && (this.aimHeld || this.raiseHold > 0);
    r.noSprint = r.face || (this.fireHeld && !c.busy);
    r.aimYaw = this.cameraRig.yaw + Math.PI; // facing angle that looks along the camera
  }

  /** After the animator, before the camera: aim blend drives the camera. */
  preCamera(dt) {
    if (!this.ready) return;
    const c = this._ctx();
    const fd = this.cfg.poses.fade;
    const aiming = this.aimHeld && (c.cover ? c.coverAim : !c.busy);
    this.aiming = aiming;
    this.aimW = approach(this.aimW, aiming ? 1 : 0, dt / fd.aim);
    const raised = aiming || (!c.cover && !c.busy && this.raiseHold > 0);
    this.raiseW = approach(this.raiseW, raised ? 1 : 0, dt / this.cfg.stats.raiseTime);
    this.travW = approach(this.travW, c.parkour ? 0 : 1, dt / (c.parkour ? fd.traversal : fd.back));
    this.cameraRig.setAim?.(this.aimW);
  }

  // ---------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------

  update(dt) {
    if (!this.ready) return;
    const p = this.player;
    const c = this._ctx();
    const s = this.cfg.stats;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.bloom = Math.max(0, this.bloom - s.bloomRecovery * dt);
    const rc = this.cfg.recoil;
    this.recoil.back = damp(this.recoil.back, 0, rc.kickRecovery, dt);
    this.recoil.pitch = damp(this.recoil.pitch, 0, rc.kickRecovery, dt);

    // Reload (paused during parkour: the hands are on the obstacle).
    if (this.reloadT !== null && !c.parkour) {
      this.reloadT += dt;
      if (this.reloadT >= s.reloadTime) this._finishReload();
    }
    const fd = this.cfg.poses.fade;
    this.reloadW = approach(this.reloadW, this.reloadT !== null ? 1 : 0, dt / fd.reload);

    this._updateAimPoint();
    this._pose(dt, c);
    this._updateBlocked(c);

    // Fire.
    const canFire = this.raiseW > 0.85 && !c.busy && this.travW > 0.99 && (!c.cover || c.coverAim);
    if (this.fireHeld && this.cooldown <= 0 && !this.reloading && canFire) {
      if (this.mag <= 0) {
        if (this.firePressed) {
          this.stats.dry++;
          this._emit('empty', { reserve: this.reserve });
          if (s.autoReload) this.startReload();
        }
      } else if (!this.blocked) {
        this._shoot(p);
      }
    }
    if (this.blocked && this.raiseW > 0.5) this.stats.blockedFrames++;
    this.effects.update(dt);
    this.status = this.reloading ? 'reloading' : c.busy ? 'lowered' : this.mag <= 0 ? 'empty' : this.blocked && this.raiseW > 0.5 ? 'blocked' : this.aiming ? 'aiming' : this.raiseW > 0.5 ? 'hip fire' : 'ready';
  }

  /** Aim point: camera centre ray (from the player's depth on) against the level. */
  _updateAimPoint() {
    const cam = this.camera;
    cam.getWorldPosition(_v);
    cam.getWorldDirection(this.aimDir);
    const chest = this.player.position.clone();
    chest.y += 1.3;
    const start = Math.max(0, chest.sub(_v).dot(this.aimDir));
    const hit = rayBoxes(this._shootables(), _v, this.aimDir, this.cfg.stats.range, start);
    this.aimHit = hit;
    this.aimPoint.copy(_v).addScaledVector(this.aimDir, hit ? hit.t : this.cfg.stats.range);
  }

  _shootables() {
    return this.targets.length ? [...this.collision.colliders, ...this.targets] : this.collision.colliders;
  }

  _pose(dt, c) {
    const p = this.player;
    const cover = p.cover;
    const coverClips = c.cover && cover.animState?.().anim;
    this.coverHoldW = approach(this.coverHoldW, coverClips ? 1 : 0, dt / 0.2);
    let base = 1;
    if (c.slide) base = 0.6;
    else base = 1 - 0.45 * (p.sprintRatio ?? 0);
    const t = this.travW;
    const aimW = this.raiseW * (1 - this.reloadW);
    const rest = (1 - aimW) * (1 - this.reloadW) * t * base;
    const weights = {
      aim: aimW * t,
      reload: this.reloadW * t,
      coverHold: rest * this.coverHoldW,
      carry: rest * (1 - this.coverHoldW),
    };
    const facing = p.facing;
    const aimFacing = Math.atan2(this.aimDir.x, this.aimDir.z);
    const env = this.reloadT !== null ? Math.sin(Math.min(1, this.reloadT / this.cfg.stats.reloadTime) * Math.PI) : 0;
    this.pose.apply({
      facing,
      weights,
      spineW: aimW * t,
      aimYaw: wrapAngle(aimFacing - facing),
      aimPitch: Math.asin(Math.max(-1, Math.min(1, this.aimDir.y))),
      aimPoint: this.aimPoint,
      aimDir: this.aimDir,
      recoil: this.recoil,
      supportW: aimW * t * 0.9,
      reloadHandW: this.reloadW * t * Math.min(1, env * 1.6),
    });
  }

  /** Can't shoot through the cover / wall in front of the muzzle or with the gun inside it. */
  _updateBlocked(c) {
    this.blocked = null;
    if (this.raiseW < 0.5) return;
    const items = this.collision.colliders;
    const muzzle = this.model.muzzle.getWorldPosition(new THREE.Vector3());
    const chest = this.player.position.clone();
    chest.y += this.player.posture === 'crouch' ? 0.9 : 1.3;
    if (segmentBlocked(items, chest, muzzle)) {
      this.blocked = 'weapon obstructed';
      return;
    }
    _d.copy(this.aimPoint).sub(muzzle);
    const dist = _d.length();
    if (dist < 1e-3) return;
    _d.divideScalar(dist);
    const near = rayBoxes(items, muzzle, _d, Math.min(dist, 0.45));
    if (near && dist > 0.8) this.blocked = 'cover in the line of fire';
    const cam = this.camera.getWorldPosition(new THREE.Vector3());
    if (items.some((i) => i.box.containsPoint(cam))) this.blocked = 'camera obstructed';
  }

  _shoot(p) {
    const s = this.cfg.stats;
    const rc = this.cfg.recoil;
    this.mag = Math.max(0, this.mag - 1);
    this.cooldown = s.fireInterval;
    this.stats.shots++;
    this._shotIndex++;
    const muzzle = this.model.muzzle.getWorldPosition(new THREE.Vector3());
    const speedRatio = Math.min(1, p.horizontalSpeed / Math.max(0.1, this.cfg.movement.aimSpeed));
    const spreadDeg = (this.aimW > 0.5 ? s.spreadAim : s.spreadHip) + s.spreadMove * speedRatio + this.bloom;
    const dir = this.aimPoint.clone().sub(muzzle).normalize();
    const spread = (spreadDeg * Math.PI) / 180;
    const ang = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * Math.tan(spread);
    const ax = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const ay = new THREE.Vector3().crossVectors(ax, dir);
    dir.addScaledVector(ax, Math.cos(ang) * r).addScaledVector(ay, Math.sin(ang) * r).normalize();
    this.bloom = Math.min(s.spreadMaxBloom, this.bloom + s.spreadPerShot);

    const hit = rayBoxes(this._shootables(), muzzle, dir, s.range);
    const end = hit ? hit.point : muzzle.clone().addScaledVector(dir, s.range);
    const shot = { origin: muzzle, dir, hit, damage: s.damage, index: this._shotIndex };
    this.effects.muzzleFlash();
    if (this._shotIndex % this.cfg.effects.tracerEvery === 1 || !hit) this.effects.tracer(muzzle, end);
    if (hit) {
      this.stats.hits++;
      this.effects.impact(hit.point, hit.normal, !hit.item.noMark);
      hit.item.onHit?.({ ...hit, damage: s.damage, shot });
      this._emit('hit', { ...hit, damage: s.damage, shot });
    }
    this._emit('shot', shot);
    // Recoil: gun kick (pose) + camera kick.
    this.recoil.back = Math.min(rc.kickBack * 2, this.recoil.back + rc.kickBack);
    this.recoil.pitch = Math.min(rc.kickPitch * 2, this.recoil.pitch + rc.kickPitch);
    this.cameraRig.kick?.(rc.cameraPitch * (this.aimW > 0.5 ? 1 : 1.3), (Math.random() * 2 - 1) * rc.cameraYaw, rc.climb);
    if (this.mag === 0 && s.autoReload) this.startReload();
  }

  startReload() {
    const s = this.cfg.stats;
    if (this.reloadT !== null || this.mag >= s.magazine || this.reserve <= 0) return false;
    if (this.player?.parkour?.active) return false;
    this.reloadT = 0;
    this._emit('reload', { phase: 'start', mag: this.mag, reserve: this.reserve });
    return true;
  }

  _finishReload() {
    const s = this.cfg.stats;
    const take = Math.max(0, Math.min(s.magazine - this.mag, this.reserve));
    this.mag += take;
    this.reserve -= take;
    this.reloadT = null;
    this.stats.reloads++;
    this._emit('reload', { phase: 'done', mag: this.mag, reserve: this.reserve });
  }

  /** Ammo pickup hook (clamped). */
  addReserve(n) {
    this.reserve = Math.max(0, Math.min(this.cfg.stats.maxReserve, this.reserve + Math.max(0, n)));
  }

  hudInfo() {
    return {
      mag: this.mag,
      magazine: this.cfg.stats.magazine,
      reserve: this.reserve,
      reload: this.reloadT !== null ? Math.min(1, this.reloadT / this.cfg.stats.reloadTime) : null,
      crosshair: this.raiseW > 0.3 || this.aimW > 0.05,
      aimW: this.aimW,
      spread: (this.aimW > 0.5 ? this.cfg.stats.spreadAim : this.cfg.stats.spreadHip) + this.bloom,
      blocked: this.raiseW > 0.5 ? this.blocked : null,
      status: this.status,
    };
  }

  debugInfo() {
    if (!this.ready) return { state: 'not loaded' };
    return {
      state: `${this.status} · ${this.mag}/${this.reserve} · aim ${this.aimW.toFixed(2)} raise ${this.raiseW.toFixed(2)}${this.blocked ? ` · ${this.blocked}` : ''}`,
      last: `shots ${this.stats.shots} hits ${this.stats.hits} reloads ${this.stats.reloads}`,
    };
  }
}

function approach(cur, target, step) {
  return target > cur ? Math.min(target, cur + step) : Math.max(target, cur - step);
}
