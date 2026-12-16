import * as THREE from 'three';
import { clamp, damp } from '../utils/math.js';

// Clip-driven animation state machine for the player.
//
// States: locomotion (idle/walk/run/sprint 1D blend), jump (takeoff), air (fall loop),
// land. Each state has a weight; transitions fade the target state in while scaling
// the others down so all action weights always sum to 1 — the mixer never blends
// toward the rest (T) pose.
//
// Walk/run/sprint share one normalized stride phase aligned on the left heel strike,
// and the phase advances by (ground speed / blended stride length), so foot travel
// matches the capsule's travel and blends stay in step.

export const AnimState = Object.freeze({ LOCOMOTION: 'locomotion', JUMP: 'jump', AIR: 'air', LAND: 'land' });

const STATES = Object.values(AnimState);
const LOCO_CLIPS = ['walk', 'run', 'sprint'];

// Crossfade durations (seconds), "from>to".
const FADES = {
  'locomotion>jump': 0.08,
  'locomotion>air': 0.25,
  'jump>air': 0.3,
  'jump>locomotion': 0.12,
  'jump>land': 0.06,
  'air>land': 0.06,
  'air>locomotion': 0.14,
  'air>jump': 0.08,
  'land>locomotion': 0.3,
  'land>jump': 0.08,
  'land>air': 0.2,
};

const LAND_MIN_IMPACT = 6.5; // m/s fall speed below which landing blends straight to locomotion
const LAND_MAX_SPEED = 2.2; // m/s horizontal: faster landings keep running (roll-through)
const AIR_DELAY = 0.12; // s off the ground before the fall loop starts (ledges, step-downs)

export class CharacterAnimator {
  /**
   * @param {import('../character/CharacterModel.js').CharacterModel} character
   * @param {Record<string, object>} clips  baked clips from loadAnimationLibrary
   * @param {object} moveCfg  CONFIG.player (run/sprint speeds define blend points)
   */
  constructor(character, clips, moveCfg) {
    this.character = character;
    this.clips = clips;
    this.cfg = moveCfg;
    this.mixer = new THREE.AnimationMixer(character.model);
    this.actions = {};
    for (const [key, info] of Object.entries(clips)) {
      const action = this.mixer.clipAction(info.clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.timeScale = 0; // time is driven manually (phase sync / one-shot clamping)
      action.weight = 0;
      action.play();
      this.actions[key] = action;
    }
    this.hasJump = !!clips.jumpStart;
    this.hasLand = !!clips.land;

    this.state = AnimState.LOCOMOTION;
    this.stateWeights = Object.fromEntries(STATES.map((s) => [s, s === AnimState.LOCOMOTION ? 1 : 0]));
    this.transition = null; // { from, to, duration, progress }
    this.stateTime = 0;
    this.oneShotTime = 0;
    this.idleTime = 0;
    this.fallTime = 0;
    this.phase = 0;
    this.airborneTime = 0;
    this.speed = 0;
    this.groundSpeed = 0;
    this.lean = 0;
    this.prevFacing = null;
    this.locoWeights = { idle: 1, walk: 0, run: 0, sprint: 0 };
    this.playbackRate = 0;
    this.finalWeights = {};

    // Blend points (ground speed at which each clip is fully weighted).
    this.points = {
      walk: clips.walk?.naturalSpeed || 1.2,
      run: moveCfg.runSpeed,
      sprint: moveCfg.sprintSpeed,
    };
  }

  _enter(state) {
    if (state === this.state) return;
    const key = `${this.state}>${state}`;
    this.transition = { from: this.state, to: state, duration: FADES[key] ?? 0.2, progress: 0 };
    this.state = state;
    this.stateTime = 0;
    if (state === AnimState.JUMP || state === AnimState.LAND) this.oneShotTime = 0;
  }

  _updateStateMachine(dt, s) {
    this.airborneTime = s.grounded ? 0 : this.airborneTime + dt;
    const st = this.state;

    if (s.jumped && this.hasJump) return this._enter(AnimState.JUMP);

    if (st === AnimState.LOCOMOTION || st === AnimState.LAND) {
      if (!s.grounded && (this.airborneTime > AIR_DELAY || s.velY < -3)) return this._enter(AnimState.AIR);
    }
    if (st === AnimState.LAND) {
      const dur = this.clips.land.duration;
      // Leave early if the player starts moving; otherwise let the recovery finish.
      if ((this.speed > 1.2 && this.oneShotTime > 0.15) || this.oneShotTime >= dur - FADES['land>locomotion']) {
        return this._enter(AnimState.LOCOMOTION);
      }
    }
    if (st === AnimState.JUMP) {
      if (s.grounded && this.stateTime > 0.05) return this._landed(s);
      if (this.oneShotTime >= this.clips.jumpStart.duration * 0.85 || s.velY < -1.5) return this._enter(AnimState.AIR);
    }
    if (st === AnimState.AIR && s.grounded) return this._landed(s);
  }

  _landed(s) {
    const hard = s.landImpact >= LAND_MIN_IMPACT;
    if (this.hasLand && hard && this.speed < LAND_MAX_SPEED) this._enter(AnimState.LAND);
    else this._enter(AnimState.LOCOMOTION);
  }

  _updateStateWeights(dt) {
    const tr = this.transition;
    const w = this.stateWeights;
    if (tr) {
      tr.progress = Math.min(1, tr.progress + dt / tr.duration);
      const target = tr.to;
      const others = 1 - w[target];
      const newTarget = Math.min(1, w[target] + (dt / tr.duration));
      const remain = 1 - newTarget;
      for (const s of STATES) {
        if (s === target) continue;
        w[s] = others > 1e-6 ? (w[s] / others) * remain : 0;
      }
      w[target] = newTarget;
      if (tr.progress >= 1 || newTarget >= 1) {
        for (const s of STATES) w[s] = s === target ? 1 : 0;
        this.transition = null;
      }
    }
  }

  _updateLocomotion(dt) {
    const v = this.speed;
    const p = this.points;
    const lw = this.locoWeights;
    lw.idle = lw.walk = lw.run = lw.sprint = 0;
    if (v <= p.walk) {
      const u = clamp(v / p.walk, 0, 1);
      lw.idle = 1 - u;
      lw.walk = u;
    } else if (v <= p.run) {
      const u = (v - p.walk) / (p.run - p.walk);
      lw.walk = 1 - u;
      lw.run = u;
    } else {
      const u = clamp((v - p.run) / (p.sprint - p.run), 0, 1);
      lw.run = 1 - u;
      lw.sprint = u;
    }
    // Missing clips fall back to their neighbours so weights still sum to 1.
    if (!this.clips.sprint) { lw.run += lw.sprint; lw.sprint = 0; }
    if (!this.clips.walk) { lw.run += lw.walk; lw.walk = 0; }

    let strideW = 0;
    let stride = 0;
    for (const k of LOCO_CLIPS) {
      if (!this.clips[k] || lw[k] <= 0) continue;
      stride += lw[k] * this.clips[k].stride;
      strideW += lw[k];
    }
    stride = strideW > 0 ? stride / strideW : 0;
    const cyclesPerSec = stride > 0 ? this.groundSpeed / stride : 0;
    this.phase = (this.phase + cyclesPerSec * dt) % 1;
    // Rate relative to the authored clip, for the debug readout.
    let authored = 0;
    for (const k of LOCO_CLIPS) if (this.clips[k] && lw[k] > 0) authored += (lw[k] / (strideW || 1)) / this.clips[k].duration;
    this.playbackRate = authored > 0 ? cyclesPerSec / authored : 0;

    for (const k of LOCO_CLIPS) {
      const a = this.actions[k];
      if (!a) continue;
      const c = this.clips[k];
      a.time = (((this.phase + c.phaseOffset) % 1) * c.duration) % c.duration;
    }
    this.idleTime = (this.idleTime + dt) % (this.clips.idle?.duration || 1);
    if (this.actions.idle) this.actions.idle.time = this.idleTime;
  }

  _updateLean(dt, s) {
    // Bank into turns, pivoting at the feet (common layer on top of mocap locomotion).
    let yawRate = 0;
    if (this.prevFacing !== null && dt > 0) {
      let d = s.facing - this.prevFacing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      yawRate = d / dt;
    }
    this.prevFacing = s.facing;
    const target = s.grounded ? clamp(-yawRate * this.speed * 0.022, -0.2, 0.2) : 0;
    this.lean = damp(this.lean, target, 8, dt);
    this.character.visual.rotation.z = this.lean;
  }

  /**
   * @param {number} dt
   * @param {{speed:number, grounded:boolean, velY:number, landed:boolean, landImpact:number,
   *          jumped:boolean, facing:number}} s
   */
  update(dt, s) {
    // Smoothed speed drives blend weights; raw ground speed drives stride phase so foot
    // travel tracks the capsule exactly, including while accelerating/decelerating.
    if (s.grounded) this.groundSpeed = s.speed;
    this.speed = damp(this.speed, s.grounded ? s.speed : this.speed, 14, dt);
    this.stateTime += dt;
    this._updateStateMachine(dt, s);
    this._updateStateWeights(dt);
    this._updateLocomotion(dt);

    if (this.state === AnimState.JUMP || this.state === AnimState.LAND) this.oneShotTime += dt;
    this.fallTime = (this.fallTime + dt) % (this.clips.fall?.duration || 1);
    if (this.actions.fall) this.actions.fall.time = this.fallTime;
    if (this.actions.jumpStart) this.actions.jumpStart.time = Math.min(this.oneShotTime, this.clips.jumpStart.duration - 1e-4);
    if (this.actions.land) this.actions.land.time = Math.min(this.oneShotTime, this.clips.land.duration - 1e-4);

    // Final weights = state weight x weight inside the state.
    const w = this.stateWeights;
    const fw = this.finalWeights;
    for (const k of Object.keys(this.actions)) fw[k] = 0;
    for (const k of ['idle', ...LOCO_CLIPS]) if (this.actions[k]) fw[k] = w.locomotion * this.locoWeights[k];
    const air = this.actions.fall ? 'fall' : 'idle';
    fw[air] = (fw[air] ?? 0) + w.air;
    fw[this.hasJump ? 'jumpStart' : air] += w.jump;
    fw[this.hasLand ? 'land' : 'idle'] += w.land;
    for (const [k, a] of Object.entries(this.actions)) a.weight = fw[k];

    this.mixer.update(0); // apply poses at the manually set times
    this._updateLean(dt, s);
  }

  /** Snapshot for the debug overlay. */
  getDebugInfo() {
    const clips = Object.entries(this.finalWeights)
      .filter(([, w]) => w > 0.01)
      .sort((a, b) => b[1] - a[1]);
    const tr = this.transition;
    return {
      state: this.state,
      clips,
      transition: tr ? `${tr.from} → ${tr.to} ${Math.round(tr.progress * 100)}%` : '—',
      speed: this.speed,
      playbackRate: this.playbackRate,
      phase: this.phase,
    };
  }
}
