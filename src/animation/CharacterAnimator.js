import * as THREE from 'three';
import { clamp, damp } from '../utils/math.js';

// Clip-driven animation state machine for the player.
//
// Every state maps to a set of clip weights that sums to 1 (see _stateClips), and
// states are crossfaded by weights that also sum to 1, so the final action weights
// always sum to 1 — the mixer never blends toward the rest (T) pose.
//
// States
//   locomotion   idle / walk / run / sprint, 1D blend by speed
//   jump, air, land
//   crouch       crouchIdle / crouchWalk, 1D blend by speed
//   crouchEnter  Standing To Crouched (one-shot, when crouching from a standstill)
//   crouchExit   Crouch To Stand      (one-shot, when standing up from a standstill)
//   slide        Running Slide: drop-in, then the hold pose stretched over the slide
//   slideExit    Running Slide: get-up into running
//   traversal    vault / mantle / running wall climb clips. The parkour controller
//                sets the clip and its time each frame; a clip change inside the
//                state crossfades over the segment's fade-in, the same time the
//                controller blends the body position.
//   cover        back-to-wall cover clips (when the cover controller asks for them):
//                per height (low / high) a Left and a Right sneak loop plus their held
//                idle frames, blended by the signed sideways speed and the lead side;
//                low <-> high crossfade; the cover turn one-shot (lead side switch) on
//                top. While this state shows, the visual is shifted toward the wall by
//                the measured depth of the clips (the collision body stays put).
//                Without cover clips (or during gap dashes, outer corners and the exit
//                step) cover uses the old fallback: crouch posture for low cover,
//                standing locomotion for high cover. No lean in cover.
//
// Walk/run/sprint share one stride phase aligned on the left heel strike; crouch
// walk has its own. Phases advance by ground speed / stride length so foot travel
// matches the capsule's travel.

export const AnimState = Object.freeze({
  LOCOMOTION: 'locomotion',
  JUMP: 'jump',
  AIR: 'air',
  LAND: 'land',
  CROUCH: 'crouch',
  CROUCH_ENTER: 'crouchEnter',
  CROUCH_EXIT: 'crouchExit',
  SLIDE: 'slide',
  SLIDE_EXIT: 'slideExit',
  TRAVERSAL: 'traversal',
  COVER: 'cover',
});

const STATES = Object.values(AnimState);
const LOCO_CLIPS = ['walk', 'run', 'sprint'];

/** Slide drop-in plays faster than authored so the body is low ~0.3 s after pressing. */
export const SLIDE_DROP_RATE = 1.6;
const SLIDE_GETUP_RATE = 1.25;

// Crossfade durations (seconds), "from>to". Unlisted pairs use DEFAULT_FADE.
const DEFAULT_FADE = 0.2;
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
  // crouch
  'locomotion>crouchEnter': 0.12,
  'locomotion>crouch': 0.25,
  'land>crouch': 0.2,
  'land>crouchEnter': 0.12,
  'air>crouch': 0.15,
  'crouchEnter>crouch': 0.15,
  'crouchEnter>crouchExit': 0.15,
  'crouch>crouchExit': 0.12,
  'crouch>locomotion': 0.3,
  'crouch>air': 0.25,
  'crouch>jump': 0.1,
  'crouchExit>locomotion': 0.25,
  'crouchExit>crouchEnter': 0.15,
  'crouchExit>crouch': 0.2,
  // slide
  'locomotion>slide': 0.1,
  'slide>slideExit': 0.04, // same clip, time continues — no real blend needed
  'slide>crouch': 0.3,
  'slide>locomotion': 0.3,
  'slide>jump': 0.1,
  'slide>air': 0.2,
  'slideExit>locomotion': 0.3,
  'slideExit>jump': 0.1,
  'slideExit>crouch': 0.25,
};

// Cover blending (seconds).
const COVER_FADE = 0.25; // into / out of the cover state
const COVER_HEIGHT_FADE = 0.3; // low <-> high section
const COVER_SIDE_FADE = 0.2; // lead side switch without a turn clip
const COVER_TURN_FADE = { high: [0.15, 0.2], low: [0.25, 0.3] }; // turn in / out (low: longer, its hips sit lower)
const COVER_WALL_MARGIN = 0.06; // m left between the rearmost vertex and the wall

const LAND_MIN_IMPACT = 6.5; // m/s fall speed below which landing blends straight to locomotion
const LAND_MAX_SPEED = 2.2; // m/s horizontal: faster landings keep running (roll-through)
const AIR_DELAY = 0.12; // s off the ground before the fall loop starts (ledges, step-downs)
const STILL_SPEED = 0.6; // below this, crouch/stand transitions use the one-shot clips
const GETUP_MIN_SPEED = 1.5; // slide ends into the get-up clip only if still moving

export class CharacterAnimator {
  /**
   * @param {import('../character/CharacterModel.js').CharacterModel} character
   * @param {Record<string, object>} clips  baked clips from loadAnimationLibrary
   * @param {object} moveCfg  CONFIG.player (speeds define blend points)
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
    this.has = (k) => !!clips[k];

    this.state = AnimState.LOCOMOTION;
    this.stateWeights = Object.fromEntries(STATES.map((s) => [s, s === AnimState.LOCOMOTION ? 1 : 0]));
    this.transition = null; // { from, to, duration, progress }
    this.stateTime = 0;
    this.prevPosture = 'stand';
    this.times = { idle: 0, fall: 0, crouchIdle: 0, jumpStart: 0, land: 0, standToCrouch: 0, crouchToStand: 0, slide: 0 };
    this.phase = 0;
    this.crouchPhase = 0;
    this.airborneTime = 0;
    this.speed = 0;
    this.groundSpeed = 0;
    this.lean = 0;
    this.prevFacing = null;
    this.locoWeights = { idle: 1, walk: 0, run: 0, sprint: 0 };
    this.crouchBlend = 0;
    this.playbackRate = 0;
    this.finalWeights = {};

    // Blend points (ground speed at which each clip is fully weighted).
    this.points = {
      walk: clips.walk?.naturalSpeed || 1.2,
      run: moveCfg.runSpeed,
      sprint: moveCfg.sprintSpeed,
      crouchWalk: moveCfg.crouchSpeed,
    };
    this.slideMarks = clips.slide?.markers ?? null;
    // Traversal clips active inside the traversal state: [{ key, time, w }], weights sum to 1.
    this.trav = [];
    this.travId = null;
    this.travFade = 0.2;
    this._travWeightPrev = 0;
    this._covWeightPrev = 0;

    // Cover clip sets per height (null = fall back to crouch / locomotion clips).
    const set = (h) => {
      const L = `cover${h}L`, R = `cover${h}R`;
      if (!clips[L] || !clips[R]) return null;
      return { L, R, LI: `${L}Idle`, RI: `${R}Idle`, turn: clips[`cover${h}Turn`] ? `cover${h}Turn` : null };
    };
    this.coverSets = { low: set('Low'), high: set('High') };
    this.cov = { lowW: 1, sideW: 1, moveW: 0, turnW: 0, turnKey: null, turnTime: 0, turnH: 'high', phase: {}, lateral: 0, wallDist: 0, offset: 0 };
    this.coverDepth = this._measureCoverDepth();
  }

  /** What the cover controller can use: speeds and turn clips per height (or null). */
  coverAnimSet() {
    const out = {};
    for (const h of ['low', 'high']) {
      const s = this.coverSets[h];
      if (!s) { out[h] = null; continue; }
      const t = s.turn && this.clips[s.turn];
      out[h] = {
        speed: (Math.abs(this.clips[s.L].lateralSpeed) + Math.abs(this.clips[s.R].lateralSpeed)) / 2,
        turn: t ? { duration: t.duration, root: t.root } : null,
      };
    }
    return out.low || out.high ? out : null;
  }

  /**
   * Rearmost point of the upper body (skinned vertices bound mainly to the spine, neck,
   * head, shoulders, arms or hands; m behind the feet origin, character space) for each
   * cover clip over a few sampled frames: puts the back / head / palms on the wall.
   * Lower-body geometry (legs and whatever hangs from them, e.g. a coat tail) is left
   * out — it trails behind the body even in the plain idle and would push the back off
   * the wall.
   */
  _measureCoverDepth() {
    const keys = Object.keys(this.clips).filter((k) => this.clips[k].cover && this.actions[k]);
    if (!keys.length) return {};
    const UPPER = /Spine|Neck|Head|Shoulder|Arm|Hand/;
    const meshes = [];
    this.character.model.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const g = o.geometry.attributes;
      if (!g.skinIndex || !g.skinWeight) return;
      const n = g.position.count;
      const step = Math.max(1, Math.floor(n / 4000));
      const idx = [];
      for (let i = 0; i < n; i += step) {
        let bi = 0;
        for (let j = 1; j < 4; j++) if (g.skinWeight.getComponent(i, j) > g.skinWeight.getComponent(i, bi)) bi = j;
        const bone = o.skeleton.bones[g.skinIndex.getComponent(i, bi)];
        if (bone && UPPER.test(bone.name)) idx.push(i);
      }
      if (idx.length) meshes.push({ m: o, idx });
    });
    const visual = this.character.visual;
    const inv = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const depth = {};
    for (const a of Object.values(this.actions)) a.weight = 0;
    for (const k of keys) {
      const a = this.actions[k];
      const c = this.clips[k];
      a.weight = 1;
      let minZ = Infinity;
      const frames = c.idleOf ? [c.holdTime] : [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i / 7) * (c.duration - 1e-3));
      for (const t of frames) {
        a.time = t;
        this.mixer.update(0);
        this.character.root.updateMatrixWorld(true);
        inv.copy(visual.matrixWorld).invert();
        for (const { m, idx } of meshes) {
          for (const i of idx) {
            m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
            if (v.z < minZ) minZ = v.z;
          }
        }
      }
      a.weight = 0;
      a.time = 0;
      if (Number.isFinite(minZ)) depth[k] = Math.max(0, -minZ);
    }
    this.mixer.update(0);
    return depth;
  }

  /**
   * Collision height over time during the slide drop-in, from the slide clip's real
   * body height at the drop playback rate. Returns null if there is no slide clip.
   */
  slideProfile() {
    const c = this.clips.slide;
    if (!c?.markers) return null;
    const h = c.topHeights;
    const fps = (h.length - 1) / c.duration;
    const dropEnd = c.markers.dropEnd;
    return {
      dropDuration: dropEnd / SLIDE_DROP_RATE,
      heightAt: (t) => {
        const ct = Math.min(dropEnd, t * SLIDE_DROP_RATE) * fps;
        const i = Math.floor(ct);
        const f = ct - i;
        return h[Math.min(i, h.length - 1)] * (1 - f) + h[Math.min(i + 1, h.length - 1)] * f;
      },
    };
  }

  _enter(state, duration = null) {
    if (state === this.state) return;
    const key = `${this.state}>${state}`;
    this.transition = { from: this.state, to: state, duration: duration ?? FADES[key] ?? DEFAULT_FADE, progress: 0 };
    this.state = state;
    this.stateTime = 0;
    const t = this.times;
    if (state === AnimState.JUMP) t.jumpStart = 0;
    if (state === AnimState.LAND) t.land = 0;
    if (state === AnimState.CROUCH_ENTER) t.standToCrouch = 0;
    if (state === AnimState.CROUCH_EXIT) t.crouchToStand = 0;
    if (state === AnimState.SLIDE) t.slide = 0;
    if (state === AnimState.SLIDE_EXIT && this.slideMarks) t.slide = Math.max(t.slide, this.slideMarks.holdEnd);
  }

  _updateStateMachine(dt, s) {
    this.airborneTime = s.grounded ? 0 : this.airborneTime + dt;
    const st = this.state;
    const posture = s.posture ?? 'stand';
    const prev = this.prevPosture;
    this.prevPosture = posture;
    const S = AnimState;
    const airborne = !s.grounded && (this.airborneTime > AIR_DELAY || s.velY < -3);

    // --- traversal (parkour controller drives the clip) -----------------------------
    if (s.traversal) {
      if (st !== S.TRAVERSAL) this._enter(S.TRAVERSAL, s.traversal.fade);
      return;
    }
    if (st === S.TRAVERSAL) {
      const fade = s.traversalExitFade ?? 0.25;
      this.airborneTime = 0;
      if (!s.grounded) return this._enter(S.AIR, fade);
      return this._enter(posture === 'crouch' ? S.CROUCH : S.LOCOMOTION, fade);
    }

    // --- cover clips (cover controller decides when they apply) ---------------------
    if (s.cover?.anim && (this.coverSets.low || this.coverSets.high)) {
      if (st !== S.COVER) this._enter(S.COVER, COVER_FADE);
      return;
    }
    if (st === S.COVER) {
      this.airborneTime = 0;
      return this._enter(posture === 'crouch' ? S.CROUCH : S.LOCOMOTION, COVER_FADE);
    }

    if (s.jumped && this.has('jumpStart')) return this._enter(S.JUMP);

    // --- slide ------------------------------------------------------------------
    if (posture === 'slide') {
      if (st !== S.SLIDE && this.has('slide')) this._enter(S.SLIDE);
      return;
    }
    if (prev === 'slide') {
      if (airborne) return this._enter(S.AIR);
      if (posture === 'crouch') return this._enter(S.CROUCH);
      if (this.has('slide') && this.speed > GETUP_MIN_SPEED) return this._enter(S.SLIDE_EXIT);
      return this._enter(S.LOCOMOTION);
    }

    // --- airborne (any posture) -------------------------------------------------
    if (st === S.JUMP) {
      if (s.grounded && this.stateTime > 0.05) return this._landed(s, posture);
      if (this.times.jumpStart >= this.clips.jumpStart.duration * 0.85 || s.velY < -1.5) return this._enter(S.AIR);
      return;
    }
    if (st === S.AIR) {
      if (s.grounded) this._landed(s, posture);
      return;
    }
    if (airborne) return this._enter(S.AIR);

    // --- crouch -----------------------------------------------------------------
    if (posture === 'crouch') {
      if (prev !== 'crouch') {
        const still = this.speed < STILL_SPEED && (st === S.LOCOMOTION || st === S.LAND || st === S.CROUCH_EXIT);
        return this._enter(still && this.has('standToCrouch') ? S.CROUCH_ENTER : S.CROUCH);
      }
      if (st === S.CROUCH_ENTER) {
        const dur = this.clips.standToCrouch.duration;
        const movingAway = this.speed > 0.8 && this.times.standToCrouch > 0.15;
        if (movingAway || this.times.standToCrouch >= dur - FADES['crouchEnter>crouch']) this._enter(S.CROUCH);
        return;
      }
      if (st !== S.CROUCH) this._enter(S.CROUCH);
      return;
    }

    // --- standing ---------------------------------------------------------------
    if (prev === 'crouch') {
      const still = this.speed < STILL_SPEED && (st === S.CROUCH || st === S.CROUCH_ENTER);
      return this._enter(still && this.has('crouchToStand') ? S.CROUCH_EXIT : S.LOCOMOTION);
    }
    if (st === S.CROUCH_EXIT) {
      const dur = this.clips.crouchToStand.duration;
      const moving = this.speed > 1.0 && this.times.crouchToStand > 0.2;
      if (moving || this.times.crouchToStand >= dur - FADES['crouchExit>locomotion']) this._enter(S.LOCOMOTION);
      return;
    }
    if (st === S.SLIDE_EXIT) {
      const { holdEnd } = this.slideMarks;
      const getupDone = (this.times.slide - holdEnd) / (this.clips.slide.duration - holdEnd);
      if (getupDone >= 0.7 || this.speed < 0.5) this._enter(S.LOCOMOTION);
      return;
    }
    if (st === S.LAND) {
      const dur = this.clips.land.duration;
      // Leave early if the player starts moving; otherwise let the recovery finish.
      if ((this.speed > 1.2 && this.times.land > 0.15) || this.times.land >= dur - FADES['land>locomotion']) {
        this._enter(S.LOCOMOTION);
      }
      return;
    }
    if (st !== S.LOCOMOTION) this._enter(S.LOCOMOTION);
  }

  _landed(s, posture) {
    if (posture === 'crouch') return this._enter(AnimState.CROUCH);
    const hard = s.landImpact >= LAND_MIN_IMPACT;
    if (this.has('land') && hard && this.speed < LAND_MAX_SPEED) this._enter(AnimState.LAND);
    else this._enter(AnimState.LOCOMOTION);
  }

  _updateStateWeights(dt) {
    const tr = this.transition;
    const w = this.stateWeights;
    if (!tr) return;
    tr.progress = Math.min(1, tr.progress + dt / tr.duration);
    const target = tr.to;
    const others = 1 - w[target];
    const newTarget = Math.min(1, w[target] + dt / tr.duration);
    const remain = 1 - newTarget;
    for (const st of STATES) {
      if (st === target) continue;
      w[st] = others > 1e-6 ? (w[st] / others) * remain : 0;
    }
    w[target] = newTarget;
    if (tr.progress >= 1 || newTarget >= 1) {
      for (const st of STATES) w[st] = st === target ? 1 : 0;
      this.transition = null;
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
    this.phase = (((this.phase + (this.reverse ? -1 : 1) * cyclesPerSec * dt) % 1) + 1) % 1; // reverse: aiming backpedal
    let authored = 0;
    for (const k of LOCO_CLIPS) if (this.clips[k] && lw[k] > 0) authored += lw[k] / (strideW || 1) / this.clips[k].duration;
    this.playbackRate = authored > 0 ? cyclesPerSec / authored : 0;

    for (const k of LOCO_CLIPS) {
      const a = this.actions[k];
      if (!a) continue;
      const c = this.clips[k];
      a.time = (((this.phase + c.phaseOffset) % 1) * c.duration) % c.duration;
    }
  }

  _updateCrouch(dt) {
    this.crouchBlend = clamp(this.speed / this.points.crouchWalk, 0, 1);
    const c = this.clips.crouchWalk;
    if (c?.stride > 0) {
      this.crouchPhase = (((this.crouchPhase + (this.reverse ? -1 : 1) * (this.groundSpeed / c.stride) * dt) % 1) + 1) % 1;
      this.actions.crouchWalk.time = (((this.crouchPhase + c.phaseOffset) % 1) * c.duration) % c.duration;
    }
    if (this.state === AnimState.CROUCH && c?.stride > 0) {
      this.playbackRate = (this.groundSpeed / c.stride) * c.duration;
    }
  }

  _updateSlide(dt, s) {
    const m = this.slideMarks;
    if (!m) return;
    const t = this.times;
    if (this.state === AnimState.SLIDE) {
      if (t.slide < m.dropEnd) {
        t.slide = Math.min(m.dropEnd, t.slide + dt * SLIDE_DROP_RATE);
      } else {
        // Hold pose stretched over the slide: follows speed decay, never runs backwards.
        const target = m.dropEnd + (m.holdEnd - m.dropEnd) * (s.slideProgress ?? 0);
        t.slide = Math.max(t.slide, Math.min(m.holdEnd, target));
      }
    } else if (this.state === AnimState.SLIDE_EXIT) {
      t.slide = Math.min(this.clips.slide.duration - 1e-4, t.slide + dt * SLIDE_GETUP_RATE);
    }
    this.actions.slide.time = Math.min(t.slide, this.clips.slide.duration - 1e-4);
  }

  /** Track the traversal clip requested by the controller; crossfade when it changes. */
  _updateTraversal(dt, s) {
    const req = s.traversal;
    if (req) {
      if (req.id !== this.travId) {
        this.travId = req.id;
        this.travFade = Math.max(1e-3, req.fade);
        // A traversal that starts fresh (state not showing yet) needs no inner blend:
        // the state crossfade from locomotion covers it.
        const fresh = this._travWeightPrev < 1e-3;
        this.trav = fresh ? [] : this.trav.filter((e) => e.key !== req.key);
        this.trav.push({ key: req.key, time: req.time, w: this.trav.length ? 0 : 1 });
      }
      const cur = this.trav[this.trav.length - 1];
      cur.time = req.time;
      // Linear crossfade (matches the controller's linear position blend). The other
      // entries share the remainder in proportion, so the weights always sum to 1.
      const nw = Math.min(1, cur.w + dt / this.travFade);
      const others = this.trav.reduce((sum, e) => (e === cur ? sum : sum + e.w), 0);
      for (const e of this.trav) if (e !== cur) e.w = others > 1e-6 ? (e.w / others) * (1 - nw) : 0;
      cur.w = others > 1e-6 ? nw : 1;
      this.trav = this.trav.filter((e) => e === cur || e.w > 1e-4);
      if (this.trav.length === 1) cur.w = 1;
    }
    for (const e of this.trav) {
      const a = this.actions[e.key];
      const c = this.clips[e.key];
      if (!a || !c) continue;
      a.time = c.loop ? e.time % c.duration : Math.min(e.time, c.duration - 1e-4);
    }
  }

  /** Cover blend parameters and clip times (state weights are handled by the state machine). */
  _updateCover(dt, s) {
    const c = this.cov;
    const cv = s.cover;
    const lin = (cur, target, time) => (target > cur ? Math.min(target, cur + dt / time) : Math.max(target, cur - dt / time));
    if (cv?.anim) {
      c.wallDist = cv.wallDist;
      c.lateral = cv.lateral;
      c.lowW = lin(c.lowW, cv.low ? 1 : 0, COVER_HEIGHT_FADE);
      if (this._covWeightPrev < 1e-3) {
        // Fresh entry: no inner blends, start from the requested pose.
        c.lowW = cv.low ? 1 : 0;
        c.sideW = cv.side > 0 ? 1 : 0;
        c.turnW = 0;
        c.phase = {};
      }
      const turn = cv.turn;
      const h = cv.low ? 'low' : 'high';
      if (turn && this.coverSets[turn.height]?.turn) {
        c.turnKey = this.coverSets[turn.height].turn;
        c.turnH = turn.height;
        c.turnTime = turn.time;
        c.turnW = lin(c.turnW, 1, COVER_TURN_FADE[turn.height][0]);
      } else {
        c.turnW = lin(c.turnW, 0, COVER_TURN_FADE[c.turnH][1]);
      }
      // The lead side follows the controller; under a turn it switches quickly (hidden).
      c.sideW = lin(c.sideW, cv.side > 0 ? 1 : 0, c.turnW > 0.5 ? 0.08 : COVER_SIDE_FADE);
      const set = this.coverSets[h];
      const nat = set ? (Math.abs(this.clips[set.L].lateralSpeed) + Math.abs(this.clips[set.R].lateralSpeed)) / 2 : 1;
      c.moveW = damp(c.moveW, clamp(Math.abs(c.lateral) / (nat * 0.6), 0, 1), 12, dt);
      if (this.state === AnimState.COVER) this.playbackRate = Math.abs(c.lateral) / (nat || 1);
    }
    // Clip times. Moving loops start at their hold frame (phase 0), so leaving the
    // held idle pose of the same clip never pops; they rewind once fully idle.
    for (const set of Object.values(this.coverSets)) {
      if (!set) continue;
      for (const k of [set.L, set.R]) {
        const clip = this.clips[k];
        if (c.moveW < 0.01) c.phase[k] = 0;
        else if (clip.lateralStride > 0) c.phase[k] = ((c.phase[k] ?? 0) + (Math.abs(c.lateral) / clip.lateralStride) * dt) % 1;
        const start = clip.holdTime / clip.duration;
        this.actions[k].time = (((c.phase[k] ?? 0) + start) % 1) * clip.duration;
        this.actions[`${k}Idle`].time = clip.holdTime;
      }
    }
    if (c.turnKey) this.actions[c.turnKey].time = clamp(c.turnTime, 0, this.clips[c.turnKey].duration - 1e-4);
  }

  _coverClips(crouch) {
    const c = this.cov;
    const w = {};
    const add = (k, v) => { if (v > 0) w[k] = (w[k] ?? 0) + v; };
    const tw = c.turnKey ? c.turnW : 0;
    add(c.turnKey, tw);
    for (const [h, hw] of [['low', c.lowW], ['high', 1 - c.lowW]]) {
      const scale = (1 - tw) * hw;
      if (scale <= 0) continue;
      const set = this.coverSets[h];
      if (!set) {
        const fb = h === 'low' ? crouch() : { idle: 1 - c.moveW, walk: c.moveW };
        for (const [k, v] of Object.entries(fb)) add(k, v * scale);
        continue;
      }
      add(set.L, scale * c.sideW * c.moveW);
      add(set.LI, scale * c.sideW * (1 - c.moveW));
      add(set.R, scale * (1 - c.sideW) * c.moveW);
      add(set.RI, scale * (1 - c.sideW) * (1 - c.moveW));
    }
    return w;
  }

  /** Clip weights (summing to 1) that a state stands for. */
  _stateClips(state) {
    const has = this.has;
    const S = AnimState;
    const crouch = () =>
      has('crouchIdle') && has('crouchWalk')
        ? { crouchIdle: 1 - this.crouchBlend, crouchWalk: this.crouchBlend }
        : { idle: 1 - this.crouchBlend, walk: this.crouchBlend };
    switch (state) {
      case S.LOCOMOTION: return this.locoWeights;
      case S.JUMP: return has('jumpStart') ? { jumpStart: 1 } : { fall: 1 };
      case S.AIR: return { fall: 1 };
      case S.LAND: return has('land') ? { land: 1 } : { idle: 1 };
      case S.CROUCH: return crouch();
      case S.CROUCH_ENTER: return has('standToCrouch') ? { standToCrouch: 1 } : crouch();
      case S.CROUCH_EXIT: return has('crouchToStand') ? { crouchToStand: 1 } : { idle: 1 };
      case S.SLIDE:
      case S.SLIDE_EXIT: return has('slide') ? { slide: 1 } : crouch();
      case S.COVER: return this._coverClips(crouch);
      case S.TRAVERSAL: {
        if (!this.trav.length) return { idle: 1 };
        const w = {};
        for (const e of this.trav) w[e.key] = (w[e.key] ?? 0) + e.w;
        return w;
      }
      default: return { idle: 1 };
    }
  }

  _updateLean(dt, s) {
    // Bank into turns, pivoting at the feet — on top of standing locomotion only.
    let yawRate = 0;
    if (this.prevFacing !== null && dt > 0) {
      let d = s.facing - this.prevFacing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      yawRate = d / dt;
    }
    this.prevFacing = s.facing;
    const target = s.grounded && !s.traversal && !s.cover ? clamp(-yawRate * this.speed * 0.022, -0.2, 0.2) * this.stateWeights.locomotion : 0;
    this.lean = damp(this.lean, target, 8, dt);
    this.character.visual.rotation.z = this.lean;
  }

  /**
   * @param {number} dt
   * @param {{speed:number, grounded:boolean, velY:number, landed:boolean, landImpact:number,
   *          jumped:boolean, facing:number, posture:string, slideProgress:number}} s
   */
  update(dt, s) {
    // Smoothed speed drives blend weights; raw ground speed drives stride phases.
    if (s.grounded) this.groundSpeed = s.speed;
    this.speed = damp(this.speed, s.grounded ? s.speed : this.speed, 14, dt);
    this.stateTime += dt;
    this.reverse = !!s.locoReverse;
    this._updateStateMachine(dt, s);
    this._updateStateWeights(dt);
    this._updateLocomotion(dt);
    this._updateCrouch(dt);
    this._updateSlide(dt, s);
    this._updateTraversal(dt, s);
    this._updateCover(dt, s);

    // One-shot and free-running clip times.
    const t = this.times;
    const S = AnimState;
    const clampT = (k) => Math.min(t[k], (this.clips[k]?.duration ?? 1) - 1e-4);
    if (this.state === S.JUMP) t.jumpStart += dt;
    if (this.state === S.LAND) t.land += dt;
    if (this.state === S.CROUCH_ENTER) t.standToCrouch += dt;
    if (this.state === S.CROUCH_EXIT) t.crouchToStand += dt;
    t.idle = (t.idle + dt) % (this.clips.idle?.duration || 1);
    t.fall = (t.fall + dt) % (this.clips.fall?.duration || 1);
    t.crouchIdle = (t.crouchIdle + dt) % (this.clips.crouchIdle?.duration || 1);
    for (const k of ['idle', 'fall', 'crouchIdle']) if (this.actions[k]) this.actions[k].time = t[k];
    for (const k of ['jumpStart', 'land', 'standToCrouch', 'crouchToStand']) if (this.actions[k]) this.actions[k].time = clampT(k);

    // Final weights = sum over states of (state weight x clip weights of that state).
    const fw = this.finalWeights;
    for (const k of Object.keys(this.actions)) fw[k] = 0;
    for (const st of STATES) {
      const sw = this.stateWeights[st];
      if (sw <= 0) continue;
      for (const [k, cw] of Object.entries(this._stateClips(st))) {
        if (cw > 0 && k in fw) fw[k] += sw * cw;
      }
    }
    for (const [k, a] of Object.entries(this.actions)) a.weight = fw[k];

    this._travWeightPrev = this.stateWeights.traversal;
    this._covWeightPrev = this.stateWeights.cover;
    this.mixer.update(0); // apply poses at the manually set times
    this._updateLean(dt, s);
    this._updateWallOffset(dt, fw);
  }

  /**
   * Cover: shift the visual toward the wall (local -Z, the back) so the back / palms of
   * the cover clips touch it. Each cover clip contributes its own offset by its weight,
   * so the shift fades in and out with the clips.
   */
  _updateWallOffset(dt, fw) {
    const c = this.cov;
    let off = 0;
    for (const [k, d] of Object.entries(this.coverDepth)) {
      if (fw[k] > 0) off += fw[k] * Math.max(0, c.wallDist - COVER_WALL_MARGIN - d);
    }
    c.offset = damp(c.offset, off, 14, dt);
    if (c.offset < 1e-4 && off === 0) c.offset = 0;
    this.character.visual.position.z = -c.offset;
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
      phase: this.state === AnimState.CROUCH ? this.crouchPhase : this.phase,
      traversal: this.trav.map((e) => `${e.key}@${e.time.toFixed(2)}s`).join(' + ') || null,
      coverOffset: this.cov.offset,
    };
  }
}
