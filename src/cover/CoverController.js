import * as THREE from 'three';
import { clamp, dampAngle, wrapAngle } from '../utils/math.js';

// Phase 5 cover system. F takes cover at a nearby valid surface (never automatically),
// A / D move along it, W at an edge takes the transition there (next cover across a
// gap, round an outer corner, or into an inner corner), S or F leaves cover.
//
// Valid cover: a flat vertical face, with the player standing on level ground in front
// of it and facing roughly toward it (character or camera), that is
//   - at least COVER.minHeight tall (low cover < lowMax: crouched; else standing),
//   - continuous from 0.45 m to 0.85 m above the floor (no posts / bars / gaps under),
//   - at least minWidth wide around the cover spot,
// and reachable: the straight path from the player to the spot is clear for the body
// (the detection ray stops at the first face it hits, so cover can't be taken through
// a wall), and the body fits at the spot.
//
// In cover the controller owns position and facing (no collision response): every
// step is validated against the level before it is taken, the body is held a fixed
// gap off the face, and it stops edgeHold inside the face end. Adjacent, flush cover
// blocks form one surface; the cover height is re-read as the player moves, so a low
// section continues into a high one (posture changes crouch <-> stand).
// Animation: with the cover clips loaded for the current height (setAnimSet), the
// character keeps its back to the wall and plays the Left / Right sneaks at about their
// natural sideways speed (clipSpeedLow / High); reversing direction stops, then plays
// the cover turn, whose sideways root motion moves the body. Gap dashes, outer corners
// and the exit step use the fallback clips (facing along the move). Without cover clips
// the fallback is used throughout: low cover = crouch idle / crouch walk, high cover =
// idle / walk; moving faces along the cover, idle turns the back partly to the wall.
// Every move (enter, exit, transitions, turns) is a short interpolated path, so nothing
// snaps.
//
// Aiming from cover (Phase 6: ctx.aim = right mouse held, from idle / move): low cover —
// stand up behind it and aim over it; high cover — only at a face end: step out
// peekDist past the edge and aim. The body turns toward the aim within aimArc of
// "away from the wall"; A / D are ignored, S / F still leave. Releasing returns to the
// cover pose. Firing (weapon system) is allowed only while aimActive. In the middle of
// high cover there is nothing to aim past: the prompt says so.

export const COVER = {
  range: 1.3, // max distance from the body surface to the face to take cover (m)
  gap: 0.06, // body clearance from the face
  minHeight: 0.9, // cover top above the floor
  lowMax: 1.45, // below: low cover (crouched); from here up: high cover (standing)
  minWidth: 0.6, // face width around the cover spot
  edgeHold: 0.22, // the body centre stays this far inside the face end
  reach: 0.62, // stop this far (centre) from anything ahead along the cover: arms / head of the clips reach ~0.55 m
  speedLow: 1.5,
  speedHigh: 1.7,
  clipSpeedLow: 0.85, // with cover clips: crouched sneaks ~0.76 m/s natural (1.1x)
  clipSpeedHigh: 0.95, // standing cover sneaks ~0.83 m/s natural (1.15x)
  turnPlayback: 1.5, // cover turn plays faster than authored (1.0 / 0.93 s)
  aimMoveTime: 0.16, // pop up / step out (and back) for a cover aim
  peekDist: 0.6, // high cover: step this far along the face past the edge
  aimArc: 1.45, // rad either side of "away from the wall" the body may turn while aiming
  accel: 9,
  enterSpeed: 2.6,
  enterTime: [0.2, 0.45],
  exitDist: 0.4,
  exitTime: 0.22,
  dashSpeed: 3.2, // crossing a gap to the next cover (crouched)
  cornerSpeed: 1.5,
  maxGap: 3.0,
  cornerMargin: 0.45, // how far round an outer corner the body ends up
  facingIdle: 0.65, // idle: share of the facing along the cover (the rest turns the back to the wall)
  turnRate: 9,
  faceRate: 5, // facing blend speed (1/s)
  maxAngle: 1.45, // cover must be within ~83° of the character or camera facing
  scanDirs: 32,
};

const H_LOW = 0.45;
const H_MID = 0.85;
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Vector3();
const _v = new THREE.Vector3();
const tangentOf = (n, out = new THREE.Vector3()) => out.set(n.z, 0, -n.x); // "right" when facing the face

export class CoverController {
  constructor({ collision, probe, config }) {
    this.collision = collision;
    this.probe = probe; // ObstacleProbe (shared)
    this.cfg = config; // CONFIG.player
    this.player = null;
    this.active = false;
    this.mode = null; // 'enter' | 'idle' | 'move' | 'transition' | 'exit'
    this.n = new THREE.Vector3(); // face normal (toward the player)
    this.t = new THREE.Vector3(); // tangent, right when facing the face
    this.dir = 1; // last move direction along t
    this.along = 0; // signed speed along t
    this.faceB = 1; // facing blend: +-1 along t, 0 = back to the wall
    this.low = true;
    this.height = 0;
    this.floorY = 0;
    this.path = null;
    this.edge = null; // { side, kind, pts, frame, label }
    this.entryPosture = 'stand';
    this.lastResult = null;
    this._hintT = 0;
    this._hint = null;
    this.turn = null; // cover turn in progress (clip mode)
    this.aim = null; // cover aim (pop up / step out) in progress
    this.aimHint = null;
    this.anim = null; // cover clip capabilities from the animator (null: fallback clips)
    this.stats = { enters: 0, exits: 0, turns: 0, transitions: { gap: 0, outer: 0, inner: 0 }, rejected: {} };
  }

  /** Cover clips available per height: { low, high } of { speed, turn } | null. */
  setAnimSet(set) {
    this.anim = set ?? null;
  }

  /** Cover clip set for the current height, or null (fallback clips). */
  _clips() {
    return this.anim?.[this.low ? 'low' : 'high'] ?? null;
  }

  attach(player) {
    this.player = player;
  }

  get D() {
    return this.cfg.radius + COVER.gap;
  }

  cancel() {
    this.active = false;
    this.mode = null;
    this.path = null;
    this.edge = null;
    this.along = 0;
    this.turn = null;
    this.aim = null;
  }

  /** A cover aim is up (the weapon may fire). */
  get aimActive() {
    return !!this.aim && !this.aim.back && this.aim.t >= COVER.aimMoveTime * 0.6;
  }

  _reject(why) {
    this.lastResult = `cover rejected: ${why}`;
    this.stats.rejected[why] = (this.stats.rejected[why] ?? 0) + 1;
    return false;
  }

  _bodyH(low) {
    return low ? this.cfg.crouchHeight : this.cfg.height;
  }

  _fits(pos, h) {
    return !this.collision.intersectsAny(pos, this.cfg.radius, h);
  }

  /** Body fits at every point along the polyline (0.08 m steps). */
  _pathClear(pts, h) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.08));
      for (let k = 1; k <= n; k++) if (!this._fits(_v.copy(a).lerp(b, k / n), h)) return false;
    }
    return true;
  }

  /**
   * The cover face with normal n behind body position pos (centre), about `dist` away
   * (tol: allowed difference). Returns { t, top, height } or null.
   */
  _faceAt(pos, n, dist = this.D, tol = 0.12) {
    _d.copy(n).negate();
    let res = null;
    for (const h of [H_LOW, H_MID]) {
      _o.set(pos.x, this.floorY + h, pos.z);
      const r = this.probe._ray(_o, _d, dist + tol + 0.05);
      if (!r || r.normal.dot(n) < 0.99 || Math.abs(r.t - dist) > tol) return null;
      if (res && Math.abs(r.t - res.t) > 0.02) return null; // not one flat face
      res ??= { t: r.t };
    }
    _q.copy(pos).addScaledVector(n, -(res.t + 0.02));
    res.top = this.probe.stackTop(_q.x, _q.z, this.floorY + H_LOW);
    res.height = res.top - this.floorY;
    return res.height >= COVER.minHeight ? res : null;
  }

  /** Valid standing spot in front of the face: face behind, face edgeHold either side. */
  _spotOk(pos, n, t) {
    const f = this._faceAt(pos, n);
    if (!f) return null;
    const half = Math.max(COVER.edgeHold, COVER.minWidth / 2);
    if (!this._faceAt(_q.copy(pos).addScaledVector(t, half), n)) return null;
    if (!this._faceAt(_q.copy(pos).addScaledVector(t, -half), n)) return null;
    return f;
  }

  _floorOk(pos) {
    const f = this.probe.topAt(pos.x, pos.z, this.floorY + 0.05);
    return Math.abs(f - this.floorY) < 0.03;
  }

  // ---------------------------------------------------------------------------
  // Detection / enter
  // ---------------------------------------------------------------------------

  /** Best cover spot near the player, or null (sets lastResult on rejection). */
  _find(ctx, quiet = false) {
    const p = this.player;
    const rej = (why) => (quiet ? null : (this._reject(why), null));
    this.floorY = p.position.y;
    const f = new THREE.Vector3(Math.sin(p.facing), 0, Math.cos(p.facing));
    const cam = ctx.camForward;
    const cosMax = Math.cos(COVER.maxAngle);
    let best = null;
    for (let i = 0; i < COVER.scanDirs; i++) {
      const a = (i / COVER.scanDirs) * Math.PI * 2;
      const d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      const align = Math.max(d.dot(f), cam ? d.dot(cam) : -1);
      if (align < cosMax) continue;
      _o.set(p.position.x, this.floorY + H_LOW, p.position.z);
      const r = this.probe._ray(_o, d, this.cfg.radius + COVER.range);
      if (!r || r.normal.dot(d) > -0.5) continue; // nothing, or too oblique
      const plane = r.t * -d.dot(r.normal); // perpendicular distance to the face
      const score = plane + (1 - align) * 0.6;
      if (!best || score < best.score) best = { score, n: r.normal.clone(), plane };
    }
    if (!best) return rej('no cover surface in reach / in view');
    const n = best.n;
    const t = tangentOf(n);
    // Spot: straight in front of the player on the face; shifted along it (<= 0.6 m)
    // if the player is near an end, so the face covers the body.
    const base = p.position.clone().addScaledVector(n, this.D - best.plane);
    let spot = null;
    let face = null;
    for (const s of [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6]) {
      const q = base.clone().addScaledVector(t, s);
      const fc = this._spotOk(q, n, t);
      if (fc) { spot = q; face = fc; break; }
    }
    if (!spot) {
      const fc = this._faceAt(base, n, this.D, 0.2);
      if (!fc) return rej('surface too low, gapped or not flat (not cover)');
      return rej('cover too narrow');
    }
    if (!this._floorOk(spot)) return rej('no level floor at the cover spot');
    const low = face.height < COVER.lowMax;
    const h = this._bodyH(low);
    if (!this._fits(spot, h)) return rej('no room at the cover spot');
    if (!this._pathClear([p.position.clone(), spot], Math.min(h, p.body.height))) return rej('path to the cover is blocked');
    if (!low && p.posture !== 'stand' && !this._fits(p.position, this.cfg.height)) return rej('no room to stand for high cover');
    return { n, t, spot, face, low };
  }

  /** F pressed: take cover if a valid surface is near. */
  tryEnter(ctx) {
    const p = this.player;
    if (!p.grounded) return this._reject('airborne');
    if (p.posture === 'slide') return this._reject('sliding');
    const c = this._find(ctx);
    if (!c) return false;
    this.n.copy(c.n);
    this.t.copy(c.t);
    this.low = c.low;
    this.height = c.face.height;
    this.entryPosture = p.posture;
    // Move along the cover toward where the player was facing / heading.
    const f = new THREE.Vector3(Math.sin(p.facing), 0, Math.cos(p.facing));
    const ft = f.dot(this.t);
    this.dir = Math.abs(ft) > 0.2 ? Math.sign(ft) : Math.sign(ctx.camRight.dot(this.t)) || 1;
    this.along = 0;
    this.edge = null;
    this.turn = null;
    this._setPosture(c.low);
    // Facing blend continues from the current facing (clip mode turns it to the wall).
    this.faceB = this._clips() ? Math.max(-1, Math.min(1, f.dot(this.t))) : this.dir * COVER.facingIdle;
    const dist = p.position.distanceTo(c.spot);
    const dur = Math.min(COVER.enterTime[1], Math.max(COVER.enterTime[0], dist / COVER.enterSpeed));
    this.path = { pts: [p.position.clone(), c.spot], dur, t: 0, kind: 'enter' };
    this.mode = 'enter';
    this.active = true;
    this.stats.enters++;
    this.lastResult = `cover: ${c.low ? 'low' : 'high'} (${c.face.height.toFixed(2)} m)`;
    return true;
  }

  _setPosture(low) {
    const p = this.player;
    if (low && p.posture !== 'crouch') p._setPosture('crouch');
    else if (!low && p.posture !== 'stand' && p.canFit(this.cfg.height)) p._setPosture('stand');
  }

  /** "F — take cover" hint (throttled scan, no side effects). */
  hint(ctx, dt) {
    this._hintT -= dt;
    if (this._hintT <= 0) {
      this._hintT = 0.12;
      const p = this.player;
      const eligible = p.grounded && p.posture !== 'slide';
      const keep = this.lastResult;
      this._hint = eligible && this._find(ctx, true) ? 'F — take cover' : null;
      this.lastResult = keep;
    }
    return this._hint;
  }

  prompt() {
    if (!this.active) return this._hint;
    if (this.mode === 'aim') return this.aim?.kind === 'peek' ? 'Aiming past the edge · LMB fire · release RMB to return' : 'Aiming over cover · LMB fire · release RMB to return';
    if (this.aimHint && (this.mode === 'idle' || this.mode === 'move')) return `Aim: ${this.aimHint}`;
    if (this.mode === 'idle' || this.mode === 'move' || this.mode === 'turn') return this.edge ? this.edge.label : 'A / D move · S or F leave cover';
    return null;
  }

  // ---------------------------------------------------------------------------
  // In cover
  // ---------------------------------------------------------------------------

  update(dt, ctx) {
    const p = this.player;
    p.grounded = true;
    if (this.path) return this._followPath(dt);

    // Leave: F, or S (step away from the cover) — also mid-turn.
    if (ctx.coverPressed || ctx.iz < 0) return this._startExit(ctx.coverPressed ? 'F' : 'S');
    if (this.turn) return this._updateTurn(dt);
    if (!ctx.aim) this.aimHint = null;
    if (this.aim || (ctx.aim && (this.mode === 'idle' || this.mode === 'move'))) {
      if (this._updateAim(dt, ctx)) return;
    }

    // Screen-relative A / D: D moves toward screen right along the cover. If the camera
    // looks along the cover, D moves to the right as seen facing the cover.
    const proj = ctx.camRight.dot(this.t);
    const s = Math.abs(proj) > 0.3 ? Math.sign(proj) * ctx.ix : ctx.ix;
    const clips = this._clips();
    const speed = clips ? (this.low ? COVER.clipSpeedLow : COVER.clipSpeedHigh) : this.low ? COVER.speedLow : COVER.speedHigh;
    let want = s * speed;
    if (s !== 0 && this.edge && this.edge.side !== Math.sign(s)) this.edge = null; // moving away from the edge
    // Clip mode, reversing: stop, then the cover turn switches the lead side (if the
    // body fits where the turn's root motion ends; otherwise the sides crossfade).
    if (clips?.turn && s !== 0 && Math.sign(s) !== this.dir) {
      want = 0;
      if (Math.abs(this.along) < 0.05) {
        this.along = 0;
        if (this._startTurn(Math.sign(s), clips.turn)) return this._updateTurn(dt);
        this.dir = Math.sign(s);
      }
    }
    const dv = COVER.accel * dt;
    this.along = want > this.along ? Math.min(want, this.along + dv) : Math.max(want, this.along - dv);

    if (Math.abs(this.along) > 1e-3) {
      const sg = Math.sign(this.along);
      this.dir = sg;
      const next = p.position.clone().addScaledVector(this.t, this.along * dt);
      const hold = this._faceAt(_v.copy(next).addScaledVector(this.t, sg * COVER.edgeHold), this.n);
      const face = hold && this._faceAt(next, this.n);
      const h = this._bodyH(face ? face.height < COVER.lowMax : this.low);
      if (!hold || !face) {
        this.along = 0;
        this.edge ??= this._edgeTransition(sg);
      } else if (this._aheadDist(next, sg) < COVER.reach) {
        this.along = 0; // wall / obstacle ahead within arm's reach: stop before the hands touch it
        this.edge ??= this._innerTransition(sg);
      } else if (!this._fits(_v.copy(next).addScaledVector(this.n, this.D - face.t), Math.max(h, p.body.height))) {
        this.along = 0;
        this.edge ??= this._innerTransition(sg);
      } else {
        next.addScaledVector(this.n, this.D - face.t); // stay flush with the face
        p.position.copy(next);
        this.height = face.height;
        const low = face.height < COVER.lowMax;
        if (low !== this.low && (low || p.canFit(this.cfg.height))) {
          this.low = low;
          this._setPosture(low);
        }
        if (this.edge && this.edge.side === sg) this.edge = null;
      }
    }
    this.mode = Math.abs(this.along) > 0.05 ? 'move' : 'idle';

    // W at an edge: take the transition there.
    if (ctx.forwardPressed && this.edge?.kind) return this._startTransition(this.edge);

    p.velocity.copy(this.t).multiplyScalar(this.along);
    p.velocity.y = 0;
    this._face(dt, clips ? 0 : this.mode === 'move' ? this.dir : this.dir * COVER.facingIdle);
  }

  /**
   * Start the cover turn toward newDir. The clip goes from the Left lead (+1 along t:
   * with the back to the wall, the character's left is +t) to the Right lead; it is
   * played backwards for Right -> Left. Its root X is the body's travel along t.
   */
  _startTurn(newDir, clip) {
    const p = this.player;
    const reverse = newDir > 0;
    const dur = clip.duration;
    const rootX = (time) => {
      const r = clip.root;
      if (!r?.length) return 0;
      const f = Math.max(0, Math.min(r.length - 1, time * 30));
      const i = Math.floor(f);
      const j = Math.min(r.length - 1, i + 1);
      return r[i].x + (r[j].x - r[i].x) * (f - i);
    };
    const timeAt = (u) => (reverse ? dur * (1 - u) : dur * u);
    const x0 = rootX(timeAt(0));
    const offsetAt = (u) => rootX(timeAt(u)) - x0;
    const total = offsetAt(1);
    if (Math.abs(total) > 1e-3) {
      // The body must fit, flush on the face, where the turn ends.
      const q = p.position.clone().addScaledVector(this.t, total);
      const face = this._faceAt(q, this.n);
      const hold = face && this._faceAt(_v.copy(q).addScaledVector(this.t, Math.sign(total) * COVER.edgeHold), this.n);
      if (!face || !hold || this._aheadDist(q, Math.sign(total)) < COVER.reach - 0.05) return false;
      if (!this._pathClear([p.position.clone(), q.addScaledVector(this.n, this.D - face.t)], p.body.height)) return false;
    }
    this.turn = {
      from: this.dir, to: newDir, t: 0, dur: dur / COVER.turnPlayback, timeAt, offsetAt, x: 0,
      height: this.low ? 'low' : 'high',
    };
    this.edge = null;
    this.stats.turns++;
    this.lastResult = `cover turn → ${newDir > 0 ? 'left lead' : 'right lead'}`;
    return true;
  }

  _updateTurn(dt) {
    const p = this.player;
    const tr = this.turn;
    tr.t = Math.min(tr.dur, tr.t + dt);
    const u = tr.t / tr.dur;
    const x = tr.offsetAt(u);
    const next = p.position.clone().addScaledVector(this.t, x - tr.x);
    const face = this._faceAt(next, this.n);
    if (face) {
      next.addScaledVector(this.n, this.D - face.t);
      p.velocity.copy(next).sub(p.position).divideScalar(Math.max(dt, 1e-4));
      p.position.copy(next);
    } else p.velocity.set(0, 0, 0);
    p.velocity.y = 0;
    tr.x = x;
    this.mode = 'turn';
    this._face(dt, 0);
    if (u >= 1) {
      this.turn = null;
      this.dir = tr.to;
      this.along = 0;
      this.mode = 'idle';
      p.velocity.set(0, 0, 0);
    }
  }

  _aimStart() {
    const p = this.player;
    const deny = (why) => {
      this.aimHint = why;
      return null;
    };
    if (this.low) {
      if (p.posture !== 'stand') {
        if (!p.canFit(this.cfg.height)) return deny('no room to stand up');
        p._setPosture('stand');
      }
      return { kind: 'over', t: 0, back: false };
    }
    for (const sg of [this.dir, -this.dir]) {
      if (this._faceAt(_v.copy(p.position).addScaledVector(this.t, sg * (COVER.edgeHold + 0.06)), this.n)) continue; // not at this end
      const out = p.position.clone().addScaledVector(this.t, sg * COVER.peekDist);
      if (!this._fits(out, this.cfg.height) || !this._floorOk(out) || !this._pathClear([p.position.clone(), out], this.cfg.height)) continue;
      return { kind: 'peek', t: 0, back: false, base: p.position.clone(), out, side: sg };
    }
    return deny('move to a cover edge (high cover)');
  }

  /** Cover aim: returns true while it owns the frame. */
  _updateAim(dt, ctx) {
    const p = this.player;
    if (!this.aim) {
      this.aim = this._aimStart();
      if (!this.aim) return false;
      this.aimHint = null;
      this.edge = null;
      this.stats.aims = (this.stats.aims ?? 0) + 1;
      this.lastResult = `cover aim: ${this.aim.kind === 'peek' ? 'step out at the edge' : 'over the cover'}`;
    }
    const a = this.aim;
    if (!ctx.aim && !a.back) {
      a.back = true;
      a.t = 0;
    }
    a.t = Math.min(COVER.aimMoveTime, a.t + dt);
    const u0 = a.t / COVER.aimMoveTime;
    const u = u0 * u0 * (3 - 2 * u0);
    const prev = p.position.clone();
    if (a.kind === 'peek') p.position.copy(a.back ? a.out : a.base).lerp(a.back ? a.base : a.out, u);
    p.velocity.copy(p.position).sub(prev).divideScalar(Math.max(dt, 1e-4));
    p.velocity.y = 0;
    this.along = 0;
    this.mode = 'aim';
    if (!a.back) {
      const base = Math.atan2(-this.n.x, -this.n.z); // away from the wall
      p.facing = dampAngle(p.facing, base + clamp(wrapAngle(ctx.aimYaw - base), -COVER.aimArc, COVER.aimArc), 16, dt);
      p.moveDir.set(Math.sin(p.facing), 0, Math.cos(p.facing));
      return true;
    }
    this._face(dt, this._clips() ? 0 : this.dir * COVER.facingIdle);
    if (a.t >= COVER.aimMoveTime) {
      if (a.kind === 'over') this._setPosture(this.low);
      this.aim = null;
      this.mode = 'idle';
      p.velocity.set(0, 0, 0);
    }
    return true;
  }

  /** Animation request for the CharacterAnimator (s.cover). */
  animState() {
    const p = this.player;
    const k = this.path?.kind;
    const anim = !!this._clips() && !this.aim && (!this.path || k === 'enter' || (k === 'transition' && this.path.edge.kind === 'inner'));
    const tr = this.turn;
    // Sideways speed relative to the character (+ = toward its left).
    const lateral = tr ? 0 : p.velocity.x * Math.cos(p.facing) - p.velocity.z * Math.sin(p.facing);
    return {
      anim,
      low: this.low,
      side: tr ? (tr.t / tr.dur < 0.5 ? tr.from : tr.to) : this.dir,
      lateral,
      wallDist: this.D,
      turn: tr ? { height: tr.height, time: tr.timeAt(tr.t / tr.dur) } : null,
    };
  }

  /** Facing: blend from along-the-cover through "back to the wall" (never into it). */
  _face(dt, target) {
    const p = this.player;
    const k = 1 - Math.exp(-COVER.faceRate * 2 * dt);
    this.faceB += (target - this.faceB) * k;
    const b = Math.max(-1, Math.min(1, this.faceB));
    const v = _v.copy(this.t).multiplyScalar(b).addScaledVector(this.n, Math.sqrt(Math.max(0, 1 - b * b)));
    p.facing = dampAngle(p.facing, Math.atan2(v.x, v.z), COVER.turnRate, dt);
    p.moveDir.copy(this.t).multiplyScalar(this.dir);
  }

  /** The face ended ahead (side sg): next cover across a gap, or round the outer corner. */
  _edgeTransition(sg) {
    const p = this.player;
    const n = this.n;
    const t = this.t;
    const dash = this.cfg.crouchHeight;
    // 1) Gap: same-facing cover further along, nothing in the way.
    for (let d = COVER.edgeHold + 0.3; d <= COVER.maxGap + COVER.edgeHold + 0.5; d += 0.15) {
      const q = p.position.clone().addScaledVector(t, sg * d);
      if (!this._fits(q, dash)) break; // something in the way
      const f = this._faceAt(q, n, this.D + 0.15, 0.45); // the next cover may stand a bit in front / behind
      if (!f) continue;
      const spot = q.clone().addScaledVector(t, sg * COVER.edgeHold).addScaledVector(n, this.D - f.t);
      const fc = this._spotOk(spot, n, t);
      if (!fc || !this._floorOk(spot)) continue; // not wide enough here yet: look further along
      if (!this._fits(spot, this._bodyH(fc.height < COVER.lowMax))) continue;
      if (!this._pathClear([p.position.clone(), spot], dash)) break;
      const gap = d - COVER.edgeHold;
      return { side: sg, kind: 'gap', pts: [p.position.clone(), spot], n: n.clone(), dir: sg, speed: COVER.dashSpeed, label: `W — move to the next cover (${gap.toFixed(1)} m)` };
    }
    // 2) Outer corner: the side face of the same cover.
    let lo = 0;
    let hi = COVER.edgeHold; // the face ends between pos + lo and pos + hi
    for (let i = 0; i < 8; i++) {
      const m = (lo + hi) / 2;
      if (this._faceAt(_v.copy(p.position).addScaledVector(t, sg * m), n)) lo = m;
      else hi = m;
    }
    const edgeLine = p.position.clone().addScaledVector(t, sg * hi);
    const corner = edgeLine.clone().addScaledVector(n, -this.D); // on the face plane
    const n2 = t.clone().multiplyScalar(sg);
    const t2 = tangentOf(n2);
    const spot = corner.clone().addScaledVector(n2, this.D).addScaledVector(n, -COVER.cornerMargin);
    const fc = this._spotOk(spot, n2, t2);
    if (fc && this._floorOk(spot)) {
      const mid = corner.clone().addScaledVector(n, this.D).addScaledVector(n2, this.D);
      const pts = [p.position.clone(), edgeLine, mid, spot];
      const h = this._bodyH(fc.height < COVER.lowMax || this.low);
      if (this._pathClear(pts, h)) {
        return { side: sg, kind: 'outer', pts, n: n2, dir: Math.sign(n.clone().negate().dot(t2)), speed: COVER.cornerSpeed, label: 'W — go round the corner' };
      }
    }
    return { side: sg, kind: null, label: 'Cover edge — A / D back, S or F leave' };
  }

  /** Distance from the body centre to the nearest obstacle ahead along the cover. */
  _aheadDist(pos, sg) {
    _d.copy(this.t).multiplyScalar(sg);
    let best = Infinity;
    for (const h of this.low ? [0.3, 0.7, 1.05] : [0.3, 0.9, 1.5]) {
      _o.set(pos.x, this.floorY + h, pos.z);
      const r = this.probe._ray(_o, _d, COVER.reach + 0.2);
      if (r && r.t < best) best = r.t;
    }
    return best;
  }

  /** Blocked ahead by a wall at right angles: turn into the inner corner onto it. */
  _innerTransition(sg) {
    const p = this.player;
    _o.set(p.position.x, this.floorY + H_LOW, p.position.z);
    _d.copy(this.t).multiplyScalar(sg);
    const r = this.probe._ray(_o, _d, COVER.reach + 0.2);
    if (r && r.normal.dot(_d) < -0.99) {
      const n2 = r.normal.clone();
      const t2 = tangentOf(n2);
      const spot = p.position.clone().addScaledVector(_d, r.t - this.D);
      const fc = this._spotOk(spot.clone().addScaledVector(this.n, COVER.edgeHold), n2, t2) && this._faceAt(spot, n2);
      if (fc && this._fits(spot, this._bodyH(fc.height < COVER.lowMax || this.low))) {
        return { side: sg, kind: 'inner', pts: [p.position.clone(), spot], n: n2, dir: Math.sign(this.n.dot(t2)), speed: COVER.cornerSpeed, label: 'W — turn into the corner' };
      }
    }
    return { side: sg, kind: null, label: 'Blocked — A / D back, S or F leave' };
  }

  _startTransition(e) {
    // Re-validate the path right before moving (nothing moves in this level, but cheap).
    const dash = e.kind === 'gap';
    if (dash) this._setPosture(true);
    if (!this._pathClear(e.pts, this.player.body.height)) {
      this.edge = null;
      return this._reject('transition path blocked');
    }
    let len = 0;
    for (let i = 1; i < e.pts.length; i++) len += e.pts[i].distanceTo(e.pts[i - 1]);
    this.path = { pts: e.pts, dur: Math.max(0.15, len / e.speed), t: 0, kind: 'transition', edge: e, len };
    if (e.kind === 'inner') {
      // Turn onto the new wall right away (facing out of the corner, not into the wall).
      this.n.copy(e.n);
      tangentOf(this.n, this.t);
      this.dir = e.dir || 1;
      const fv = _v.set(Math.sin(this.player.facing), 0, Math.cos(this.player.facing));
      this.faceB = Math.max(-1, Math.min(1, fv.dot(this.t)));
    }
    this.mode = 'transition';
    this.stats.transitions[e.kind]++;
    this.lastResult = `cover transition: ${e.kind}`;
    this.edge = null;
    this.along = 0;
    return false;
  }

  _startExit(why) {
    const p = this.player;
    // Step back from the cover as far as the body fits (up to exitDist).
    let d = COVER.exitDist;
    while (d > 0 && !this._pathClear([p.position.clone(), p.position.clone().addScaledVector(this.n, d)], p.body.height)) d -= 0.05;
    d = Math.max(0, d);
    this.path = { pts: [p.position.clone(), p.position.clone().addScaledVector(this.n, d)], dur: COVER.exitTime, t: 0, kind: 'exit' };
    this.mode = 'exit';
    this.edge = null;
    this.turn = null;
    this.aim = null;
    this.along = 0;
    this.lastResult = `cover exit (${why})`;
    return false;
  }

  _samplePath(path, u, out) {
    const pts = path.pts;
    if (pts.length === 2) return out.copy(pts[0]).lerp(pts[1], u);
    let len = 0;
    const segs = [];
    for (let i = 1; i < pts.length; i++) { const l = pts[i].distanceTo(pts[i - 1]); segs.push(l); len += l; }
    let s = u * len;
    for (let i = 0; i < segs.length; i++) {
      if (s <= segs[i] || i === segs.length - 1) return out.copy(pts[i]).lerp(pts[i + 1], segs[i] > 0 ? Math.min(1, s / segs[i]) : 1);
      s -= segs[i];
    }
    return out.copy(pts.at(-1));
  }

  _followPath(dt) {
    const p = this.player;
    const path = this.path;
    path.t = Math.min(path.dur, path.t + dt);
    const lin = path.t / path.dur;
    // Enter / exit ease in and out; transitions move at a steady pace.
    const u = path.kind === 'transition' ? lin : lin * lin * (3 - 2 * lin);
    const prev = p.position.clone();
    this._samplePath(path, u, p.position);
    p.velocity.copy(p.position).sub(prev).divideScalar(Math.max(dt, 1e-4));
    p.velocity.y = 0;
    if (path.kind === 'transition' && path.edge.kind === 'inner') {
      this._face(dt, this._clips() ? 0 : this.dir * COVER.facingIdle);
    } else if (path.kind === 'transition') {
      const dv = _q.copy(p.velocity).setY(0);
      if (dv.lengthSq() > 1e-6) {
        dv.normalize();
        p.facing = dampAngle(p.facing, Math.atan2(dv.x, dv.z), COVER.turnRate * 1.5, dt);
      }
    } else if (path.kind === 'enter') {
      this._face(dt, this._clips() ? 0 : this.dir * COVER.facingIdle);
    }
    if (path.t < path.dur) return;

    // Path done.
    this.path = null;
    if (path.kind === 'exit') {
      this.active = false;
      this.mode = null;
      p.velocity.set(0, 0, 0);
      if (this.entryPosture === 'stand' && p.posture !== 'stand') {
        if (p.canFit(this.cfg.height)) p._setPosture('stand');
        else p.standQueued = true;
      }
      this.stats.exits++;
      return;
    }
    if (path.kind === 'transition') {
      const e = path.edge;
      this.n.copy(e.n);
      tangentOf(this.n, this.t);
      this.dir = e.dir || 1;
      const f = this._faceAt(p.position, this.n);
      if (f) {
        this.height = f.height;
        this.low = f.height < COVER.lowMax;
        this._setPosture(this.low);
      }
      // Facing continues from the move direction: re-express it as a facing blend.
      const fv = _v.set(Math.sin(p.facing), 0, Math.cos(p.facing));
      this.faceB = Math.max(-1, Math.min(1, fv.dot(this.t)));
      if (fv.dot(this.n) < 0) this.faceB = Math.sign(this.faceB || this.dir);
    }
    p.velocity.set(0, 0, 0);
    this.mode = 'idle';
  }

  stateName() {
    if (this.mode === 'transition') return 'cover_transition';
    if (this.mode === 'turn') return 'cover_turn';
    if (this.mode === 'aim') return 'cover_aim';
    if (this.mode === 'move') return 'cover_move';
    return 'cover';
  }

  debugInfo() {
    if (!this.active) return { state: '—', last: this.lastResult };
    return {
      state: `${this.mode} · ${this.low ? 'low' : 'high'} ${this.height.toFixed(2)} m · dir ${this.dir > 0 ? '+' : '-'} · ${this._clips() ? 'cover clips' : 'fallback clips'}${this.edge ? ` · edge ${this.edge.kind ?? 'end'}` : ''}`,
      last: this.lastResult,
    };
  }
}
