import * as THREE from 'three';
import { clamp } from '../utils/math.js';
import { ObstacleProbe } from './ObstacleProbe.js';

// Context-sensitive traversal (hold Space while moving): vaults, mantles, the
// running wall climb and (Phase 7) bar swings at the level's designated swing bars.
//
// Each action is a Segment: a traversal clip's extracted root motion, mapped into the
// world and warped to the detected obstacle:
//   vault      approach scaled so the planted hand lands on the obstacle top, body
//              raised/lowered by the height difference (smooth bump), landing ramp
//   mantle     anchored rigidly to the ledge edge (hands on the edge)
//   wall climb approach scaled to reach the wall, then anchored to the ledge
//   swing      anchored to the bar (hands pinned to it while hanging), take-off and
//              landing floors measured and blended in while airborne
// Before a segment starts it is validated: every traced joint, every frame, must stay
// out of the level geometry, planted feet must be on a floor, and the end pose must
// fit. Clips come from per-action pools in random order (no immediate repeat); the
// first compatible clip that validates is performed.
//
// While a segment runs the controller owns the player's position and facing (no
// collision response): the path was proven clear, and the player is placed exactly on
// it. The difference between where the player was and where the clip starts is blended
// out over the clip's fade-in (same duration as the animation crossfade).

const FPS = 30;
const AIR_HEIGHTS = [0.1, 0.4, 0.7, 1.0, 1.3, 1.6, 1.9, 2.2];
const MIDPOINTS = [
  ['Hips', 'Spine2'], ['Spine2', 'Head'], ['LeftUpLeg', 'LeftLeg'], ['LeftLeg', 'LeftFoot'],
  ['RightUpLeg', 'RightLeg'], ['RightLeg', 'RightFoot'], ['LeftArm', 'LeftForeArm'], ['RightArm', 'RightForeArm'],
];

// Tuning (meters, m/s, seconds).
export const PARKOUR = {
  rate: [0.9, 1.5], // playback speed range used for speed matching (vaults)
  approachScale: [0.8, 1.35], // vault / wall-climb approach warp range
  vaultHeight: [0.45, 1.1], // obstacle height relative to the feet
  vaultMaxDepth: 1.2,
  vaultHeightAdjust: [-0.25, 0.2], // clip contact height -> obstacle height
  vaultLanding: [-0.6, 0.25], // landing floor relative to take-off floor
  sprintVaultMinSpeed: 5.0, // below: low-vault pool first; above: running-vault pool
  speedVaultMinSpeed: 6.0, // full sprint: speed-vault pool first (when it has clips)
  highVaultMinHeight: 0.95, // taller obstacles: high-vault pool first (when it has clips)
  mantleHeight: [0.95, 1.65],
  mantleMinDepth: 0.7,
  wallClimbMinSpeed: 2.2,
  wallClimbHeight: [1.65, 2.45], // taller than a mantle, not too high: fast wall climb
  wallClimbHeightAdjust: [-0.4, 0.65],
  wallClimbRate: [1.35, 1.7],
  mantleRate: 1.9,
  mantleShift: [0, 0.12, -0.12, 0.24, -0.24], // sideways fits tried in order (m)
  // Hold Space while moving: the action the obstacle ahead suits starts automatically
  // at the clip's trigger distance (or straight away if already a little closer).
  hold: { minSpeed: 1.5, range: 4.0, lateScale: 0.6, cooldown: 0.2 },
  exitCarry: 0.75, // mantle / wall climb leave with this share of the entry speed (capped at run)
  minWidth: 0.3, // free top surface each side of the crossing line
  vaultMinWidth: 0.15, // posts / wall ends: the hand and body are checked per clip
  fade: { vault: 0.15, mantle: 0.12, wallClimb: 0.15, swing: 0.2 },
  exitFade: { vault: 0.25, mantle: 0.22, wallClimb: 0.25, swing: 0.25 },
  // Phase 7 swing bars: run at a bar (roughly square to it) with Space held.
  swing: {
    minSpeed: 2.0,
    maxAngle: 0.7, // input direction vs. the bar's normal: |cos| >= this
    endMargin: 0.45, // hands stay this far inside the bar's ends
    barHeight: [-0.25, 0.35], // bar above the take-off floor vs. the clip's grip height
    landing: [-0.8, 0.25], // landing floor vs. take-off floor
    approachRate: [1.0, 1.7], // run-in playback (speed matched)
    swingRate: 1.1, // hang / release / landing playback
    hint: 7, // m: "hold Space" prompt range
  },
};

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _r = new THREE.Vector3();
const smoothstep = (e0, e1, x) => {
  if (e1 <= e0) return x >= e1 ? 1 : 0;
  const u = clamp((x - e0) / (e1 - e0), 0, 1);
  return u * u * (3 - 2 * u);
};
const lerpAngle = (a, b, u) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * u;

function sampleVec(arr, t, out, loop = false) {
  const n = arr.length;
  let f = t * FPS;
  if (loop) f = ((f % n) + n) % n;
  else f = clamp(f, 0, n - 1);
  const i = Math.floor(f);
  const u = f - i;
  const a = arr[i];
  const b = arr[loop ? (i + 1) % n : Math.min(i + 1, n - 1)];
  return out.set(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);
}

let segmentId = 0;

/**
 * How far point p is inside box b beyond the allowed tolerance (<= 0: fine).
 * Resting on a top surface (rolls, palms, feet on a vault top) may sink up to
 * TOP_CONTACT; side and bottom faces use the joint's tolerance.
 */
export const TOP_CONTACT = 0.08;
export function penetration(p, b, tol) {
  const dx = Math.min(p.x - b.min.x, b.max.x - p.x);
  const dz = Math.min(p.z - b.min.z, b.max.z - p.z);
  const dBottom = p.y - b.min.y;
  const dTop = b.max.y - p.y;
  if (dx <= 0 || dz <= 0 || dBottom <= 0 || dTop <= 0) return 0;
  const side = Math.min(dx, dz, dBottom);
  if (dTop <= side) return dTop - Math.max(tol, TOP_CONTACT); // nearest face is the top: a contact
  return Math.min(side, dTop) - tol;
}

/** One traversal clip mapped into the world. */
class Segment {
  constructor(o) {
    Object.assign(this, o);
    this.id = ++segmentId;
    this.t = this.t0;
    this.elapsed = 0;
    this.entry = new THREE.Vector3();
    this.vert ??= () => 0;
    this.fwdAdj ??= () => 0;
  }

  get meta() {
    return this.clip.meta;
  }

  /** Forward warp of the clip's root z. Anchored segments (uk === null) are not warped. */
  F(z) {
    const u = z - this.zRef;
    if (this.uk === null) return u;
    return u <= this.uk ? this.a * u : this.a * this.uk + (u - this.uk);
  }

  /** World position of clip-space point p (frame root rootC, clip time t). */
  toWorld(p, rootC, t, out) {
    out.copy(this.origin)
      .addScaledVector(this.side, rootC.x - this.xRef + (p.x - rootC.x))
      .addScaledVector(this.fwd, this.F(rootC.z) + (p.z - rootC.z) + this.fwdAdj(t));
    out.y = this.origin.y + rootC.y + this.vert(t) + (p.y - rootC.y);
    return out;
  }

  rootWorld(t, out) {
    const r = sampleVec(this.clip.root, t, _r, this.loop);
    return this.toWorld(r, r, t, out);
  }

  /** Root with the entry offset blended out. */
  displayRoot(out) {
    this.rootWorld(this.t, out);
    const k = 1 - clamp(this.elapsed / this.fadeIn, 0, 1);
    return out.addScaledVector(this.entry, k);
  }

  displayYaw() {
    return lerpAngle(this.startYaw, this.yaw, clamp(this.elapsed / this.fadeIn, 0, 1));
  }

  /** Clip-space frame indices covered by this segment. */
  frames() {
    const n = this.clip.root.length;
    if (this.loop) return [...Array(n).keys()];
    const out = [];
    for (let f = Math.max(0, Math.floor(this.t0 * FPS)); f <= Math.min(n - 1, Math.ceil(this.t1 * FPS)); f++) out.push(f);
    return out;
  }
}

export class ParkourController {
  /**
   * @param {{ collision, pools: import('./ClipPool.js').PoolRegistry, config, rng? }} o
   */
  constructor({ collision, pools, config, rng = Math.random }) {
    this.collision = collision;
    this.probe = new ObstacleProbe(collision);
    this.pools = pools;
    this.cfg = config; // CONFIG.player
    this.rng = rng;
    this.player = null;
    this.segment = null;
    this.action = null; // 'vault' | 'mantle' | 'wallClimb' | 'swing'
    this.swingBars = []; // Phase 7: designated bars (setSwingBars)
    this.pending = null; // vault pre-selection for the obstacle ahead
    this._slots = new WeakMap(); // clip -> obstacle key -> free slot
    this.cooldown = 0; // seconds before the next action may start (no re-trigger loops)
    this.waiting = false; // last attempt is waiting for its trigger distance
    this.lastExitFade = 0.25;
    this.lastResult = null; // last decision, for the debug overlay / tests
    this.stats = { started: {}, rejected: {} };
  }

  get active() {
    return !!this.segment;
  }

  attach(player) {
    this.player = player;
  }

  /**
   * Phase 7: register swing bars. Each bar: { a, b } (THREE.Vector3 ends at the bar
   * top the hands grip, same height). Only these bars can be swung on.
   */
  setSwingBars(bars = []) {
    this.swingBars = bars.map((bar) => {
      const axis = bar.b.clone().sub(bar.a).setY(0);
      const len = axis.length();
      axis.divideScalar(len);
      return {
        ...bar,
        center: bar.a.clone().add(bar.b).multiplyScalar(0.5),
        axis,
        normal: new THREE.Vector3(axis.z, 0, -axis.x),
        half: len / 2,
        y: Math.max(bar.a.y, bar.b.y),
      };
    });
  }

  /** Swing bar ahead in prompt range (for the HUD), or null. */
  swingHint(dir) {
    const p = this.player;
    if (!p || this.segment || !p.grounded || !this.pools.has('swing')) return null;
    for (const bar of this.swingBars) if (this._barGeom(bar, p.position, dir, PARKOUR.swing.hint)) return bar;
    return null;
  }

  /** Bar relative to a player at pos moving along dir: { fwd, dist, lateral, dH } or null. */
  _barGeom(bar, pos, dir, maxDist) {
    const S = PARKOUR.swing;
    const dn = dir.x * bar.normal.x + dir.z * bar.normal.z;
    if (Math.abs(dn) < S.maxAngle) return null;
    const fwd = bar.normal.clone().multiplyScalar(Math.sign(dn));
    const rx = bar.center.x - pos.x;
    const rz = bar.center.z - pos.z;
    const dist = rx * fwd.x + rz * fwd.z;
    if (dist < 0.2 || dist > maxDist) return null;
    const lateral = -(rx * bar.axis.x + rz * bar.axis.z);
    if (Math.abs(lateral) > bar.half - S.endMargin) return null;
    const dH = bar.y - pos.y;
    if (dH < 1.2 || dH > 2.4) return null;
    return { fwd, dist, lateral, dH };
  }

  cancel() {
    this.segment = null;
    this.action = null;
    this.pending = null;
  }

  /** Animation request for CharacterAnimator (null when not traversing). */
  animState() {
    const s = this.segment;
    if (!s) return null;
    return { key: s.key, time: s.t, fade: s.fadeIn, id: s.id, loop: s.loop, action: this.action };
  }

  debugInfo() {
    const s = this.segment;
    return {
      action: this.action ?? '—',
      clip: s ? `${s.key} ${s.rate.toFixed(2)}x${s.a !== undefined && s.uk !== null ? ` warp ${s.a.toFixed(2)}` : ''}` : '—',
      last: this.lastResult,
    };
  }

  // ---------------------------------------------------------------------------
  // Starting actions
  // ---------------------------------------------------------------------------

  /**
   * Called by the player every frame while not traversing.
   * ctx: { dir (camera-relative input, unit), hasInput, spaceHeld, dt }
   * Parkour is hold-to-traverse: while Space is held and the player is moving, the
   * action the obstacle ahead suits starts automatically at its trigger distance.
   * Returns true if a traversal started (the player must skip its own movement).
   */
  tryStart(ctx) {
    const p = this.player;
    this.cooldown = Math.max(0, this.cooldown - (ctx.dt ?? 0));
    if (p.posture !== 'stand' || !ctx.spaceHeld || !ctx.hasInput || this.cooldown > 0) {
      this.pending = null;
      return false;
    }
    // Phase 7: a swing bar ahead takes priority (its gap has no other way across).
    if (p.grounded && this.swingBars.length && this.pools.has('swing')) {
      const r = this._trySwing(ctx);
      if (r !== null) return r;
    }
    if (!p.grounded) {
      // Airborne (falling off a ledge): mantle a ledge in reach.
      this.pending = null;
      const probe = this.probe.scan(p.position, ctx.dir, 1.0, AIR_HEIGHTS);
      if (!probe || probe.dist > 0.8 || ctx.dir.dot(probe.fwd) < 0.3) return false;
      const floor = this.probe.topAt(p.position.x, p.position.z, p.position.y + 0.01);
      const floorY = floor > -Infinity ? floor : p.position.y;
      if (probe.base + p.position.y - floorY > 0.5) return false; // overhang / bar
      return this._isMantleable(probe, floorY, true) ? this._tryMantle(probe, true) : false;
    }
    if (p.horizontalSpeed < PARKOUR.hold.minSpeed) {
      this.pending = null;
      return false; // never from a standstill
    }
    const probe = this.probe.scan(p.position, ctx.dir, PARKOUR.hold.range);
    if (!probe || probe.dist > 3.6 + (this._isWallClimbable(probe) ? 0.4 : 0)) {
      this.pending = null;
      return false;
    }
    if (this._isVaultable(probe)) return this._tryVault(probe, ctx);
    this.pending = null;
    if (this._isMantleable(probe, p.position.y)) return this._tryMantle(probe, false);
    if (this._isWallClimbable(probe)) return this._tryWallClimb(ctx, probe);
    return false;
  }

  _isWallClimbable(pr) {
    const [h0, h1] = PARKOUR.wallClimbHeight;
    return pr.height >= h0 && pr.height <= h1 && pr.base < 0.3 && pr.depth >= PARKOUR.mantleMinDepth &&
      pr.clear > this.cfg.crouchHeight + 0.02 && this._wideEnough(pr, 0.1);
  }

  _wideEnough(probe, extra = 0) {
    return probe.widthL >= PARKOUR.minWidth + extra && probe.widthR >= PARKOUR.minWidth + extra;
  }

  _isVaultable(pr) {
    const [h0, h1] = PARKOUR.vaultHeight;
    return (
      pr.height >= h0 && pr.height <= h1 && pr.base < 0.3 && pr.depth <= PARKOUR.vaultMaxDepth &&
      pr.landingY !== null && pr.widthL >= PARKOUR.vaultMinWidth && pr.widthR >= PARKOUR.vaultMinWidth && pr.clear > 1.2 && pr.wallOnTop === Infinity
    );
  }

  _isMantleable(pr, floorY, airborne = false) {
    const h = pr.top - floorY;
    const [h0, h1] = PARKOUR.mantleHeight;
    const baseOk = airborne ? pr.base + this.player.position.y - floorY < 0.3 : pr.base < 0.3;
    return h >= h0 && h <= h1 && baseOk && pr.depth >= PARKOUR.mantleMinDepth && pr.clear > this.cfg.crouchHeight + 0.02 && pr.wallOnTop > 0.8 && this._wideEnough(pr, 0.05);
  }

  /** Common segment frame for a probe: origin, axes, yaw. */
  _frame(probe) {
    return { fwd: probe.fwd.clone(), side: probe.side.clone(), yaw: Math.atan2(probe.fwd.x, probe.fwd.z) };
  }

  /**
   * Vault pools to try, in priority order (clips of the first pool are preferred):
   *   walk / run  -> low vault       ("Run -> Low Vault -> Run")
   *   sprint      -> running vault   ("Sprint -> Running Vault -> Sprint"), speed vault
   *                  pool first when it has clips and the player is at full sprint
   *   tall (>0.95 m) obstacles try the high-vault pool first.
   * Each falls back to the other pools when none of its clips fits.
   */
  _vaultPools(speed, height) {
    const list = [];
    if (height > PARKOUR.highVaultMinHeight) list.push('highVault');
    if (speed < PARKOUR.sprintVaultMinSpeed) list.push('lowVault', 'runningVault', 'speedVault');
    else if (speed > PARKOUR.speedVaultMinSpeed) list.push('speedVault', 'runningVault', 'lowVault');
    else list.push('runningVault', 'speedVault', 'lowVault');
    return list.filter((n) => this.pools.has(n));
  }

  /** Playback rate + approach warp that best match the player's speed (null: incompatible). */
  _speedMatch(v, clipSpeed) {
    if (clipSpeed <= 0.1) return null;
    const r = clamp(v / clipSpeed, ...PARKOUR.rate);
    const a = clamp(v / (r * clipSpeed), ...PARKOUR.approachScale);
    const w = r * a * clipSpeed;
    if (w < 0.78 * v || w > 1.3 * v + 0.3) return null;
    return { r, a };
  }

  _vaultFits(clip, probe, v) {
    const m = clip.meta;
    if (!this._speedMatch(v, m.approachSpeed)) return false;
    if (m.handContact) {
      const dh = probe.height - m.height;
      if (dh < PARKOUR.vaultHeightAdjust[0] || dh > PARKOUR.vaultHeightAdjust[1]) return false;
      // The planted hand must land on the top, not past its side edge.
      const lateral = m.contact.x - sampleVec(clip.root, m.contactStart, _r).x;
      if (lateral > probe.widthR - 0.05 || -lateral > probe.widthL - 0.05) return false;
      if (this._vaultInset(clip, probe) === null) return false; // body path would cross the obstacle
    } else if (probe.height + 0.1 - m.clearance > 0.1) return false;
    const dl = probe.landingY - this.player.position.y;
    return dl >= PARKOUR.vaultLanding[0] && dl <= PARKOUR.vaultLanding[1];
  }

  /**
   * Free slot a hand-contact vault leaves for the obstacle (clip-space z): body points
   * (hands / forearms excluded) clearly below the authored top and laterally over this obstacle
   * bound its near and far faces. Side vaults whose legs swing past a narrow post only
   * fit narrow obstacles this way. Cached per obstacle.
   */
  _vaultSlot(clip, probe) {
    let cache = this._slots.get(clip);
    if (!cache) this._slots.set(clip, (cache = new Map()));
    const hit = cache.get(probe.key);
    if (hit && hit.wl === probe.widthL && hit.wr === probe.widthR && hit.d === probe.depth) return hit;
    const m = clip.meta;
    const x0 = sampleVec(clip.root, m.start, _r).x;
    const f0 = Math.floor(m.start * FPS);
    const f1 = Math.ceil(m.end * FPS);
    let near = m.contact.z - 2;
    let far = m.contact.z + 2;
    for (const j in clip.joints) {
      if (/Hand|ForeArm/.test(j)) continue;
      const arr = clip.joints[j];
      for (let f = f0; f <= f1; f++) {
        const q = arr[f];
        if (q.y >= m.height - (TOP_CONTACT - 0.01)) continue; // brushing the top is a contact
        const lat = q.x - x0;
        if (lat > probe.widthR + 0.05 || -lat > probe.widthL + 0.05) continue; // passes beside it
        if (q.z < m.contact.z) near = Math.max(near, q.z);
        else far = Math.min(far, q.z);
      }
    }
    const out = { near, far, wl: probe.widthL, wr: probe.widthR, d: probe.depth };
    cache.set(probe.key, out);
    return out;
  }

  /**
   * Hand plant inset past the obstacle's near face, with the obstacle centred in the
   * clip's free slot. Null when the obstacle does not fit the slot.
   */
  _vaultInset(clip, probe) {
    const m = clip.meta;
    const depth = probe.depth;
    if (!m.handContact) return Math.min(depth / 2, 0.25);
    const { near: nf, far: ff } = this._vaultSlot(clip, probe);
    const slot = ff - nf;
    if (depth + 0.06 > slot) return null;
    const near = nf + (slot - depth) / 2;
    const inset = clamp(m.contact.z - near, 0.04, depth - 0.04);
    if (m.contact.z - inset < nf + 0.03 || m.contact.z - inset + depth > ff - 0.03) return null;
    return inset;
  }

  /** Approach geometry of a vault clip: root path to the hand plant. */
  _vaultApproach(e) {
    const m = e.clip.meta;
    const root0 = sampleVec(e.clip.root, m.start, new THREE.Vector3());
    const rootC = sampleVec(e.clip.root, m.contactStart, new THREE.Vector3());
    return { root0, uk: rootC.z - root0.z, handLead: m.contact.z - rootC.z };
  }

  _tryVault(probe, ctx) {
    const p = this.player;
    const v = p.horizontalSpeed;
    const insetFor = (m, clip) => this._vaultInset(clip, probe);
    // Re-plan when the obstacle changes or the approach speed has changed noticeably
    // (clip compatibility depends on speed: a slow approach suits the low vault).
    if (!this.pending || this.pending.key !== probe.key || Math.abs(this.pending.v - v) > 0.4 || Math.abs(this.pending.y - p.position.y) > 0.05) {
      // New obstacle ahead: list compatible clips in random order and validate each one
      // where it would start (its trigger distance), so the random pick can only land
      // on clips that fit this obstacle and the geometry around it.
      const order = [];
      for (const name of this._vaultPools(v, probe.height)) {
        const pool = this.pools.get(name);
        for (const e of pool.order((clip) => this._vaultFits(clip, probe, v), this.rng)) {
          const match = this._speedMatch(v, e.clip.meta.approachSpeed);
          const ap = this._vaultApproach(e);
          const distAt = match.a * ap.uk + ap.handLead - insetFor(e.clip.meta, e.clip);
          if (distAt < probe.dist + 1e-3) { // trigger point still ahead: validate there
            const origin = probe.face.clone().addScaledVector(probe.fwd, -distAt);
            // Floor at the trigger point (the player may still be on a step or ramp).
            const fy = this.probe.topAt(origin.x, origin.z, p.position.y + 0.45);
            origin.y = fy > -Infinity ? fy : p.position.y;
            const seg = this._vaultSegment(e, probe, match.a, match.r, ap.root0, origin);
            const why = this._validate(seg);
            if (why) { this._reject('vault', `${e.key}: ${why}`); continue; }
          }
          order.push({ ...e, pool });
        }
        // Pools stay in priority order; later pools are the fallback if every clip of
        // the preferred pool fails at its trigger point.
      }
      this.pending = { key: probe.key, order, v, y: p.position.y };
      if (!order.length) this._reject('vault', 'no compatible clip');
    }
    const pend = this.pending;
    while (pend.order.length) {
      const e = pend.order[0];
      const m = e.clip.meta;
      const match = this._speedMatch(v, m.approachSpeed);
      if (!match) { pend.order.shift(); continue; }
      const ap = this._vaultApproach(e);
      const aNeed = (probe.dist + insetFor(m, e.clip) - ap.handLead) / ap.uk;
      if (aNeed > match.a + 1e-3) return false; // not there yet: wait for the trigger distance
      if (aNeed < PARKOUR.hold.lateScale) { pend.order.shift(); this._reject('vault', `${e.key}: too close`); continue; }
      const seg = this._vaultSegment(e, probe, aNeed, clamp(v / (aNeed * m.approachSpeed), ...PARKOUR.rate), ap.root0);
      const why = this._validate(seg);
      if (why) { pend.order.shift(); this._reject('vault', `${e.key}: ${why}`); continue; }
      this.pending = null;
      return this._begin(seg, 'vault', e.pool);
    }
    return false;
  }

  _vaultSegment(e, probe, a, rate, root0, origin = null) {
    const p = this.player;
    const m = e.clip.meta;
    const fr = this._frame(probe);
    const y0 = origin ? origin.y : p.position.y;
    const dH = m.handContact ? probe.height - m.height : Math.max(0, probe.height + 0.1 - m.clearance);
    const dL = probe.landingY - y0;
    // Body raised/lowered only while airborne (feet stay planted on the floor), and the
    // floor height eased from take-off to landing level after the hand leaves the top.
    // Hand kept on the top until touch-down (side vaults): blend across the landing.
    const rise0 = Math.min(m.takeoff, m.contactStart);
    const late = m.contactEnd > m.landing - 4 / FPS;
    const fall0 = late ? m.landing - 6 / FPS : m.contactEnd;
    const fall1 = late ? m.landing + 1 / FPS : m.landing;
    const vertBody = (t) => {
      if (t < m.contactStart) return dH * smoothstep(rise0, m.contactStart, t);
      if (t <= fall0) return dH;
      return dH * (1 - smoothstep(fall0, fall1, t));
    };
    const vertFloor = (t) => dL * smoothstep(fall0, m.landing, t);
    const vert = (t) => vertBody(t) + vertFloor(t);
    // Origin: the player's feet projected to keep the lateral position; root path starts here.
    return new Segment({
      clip: e.clip, key: e.key, kind: 'vault', loop: false,
      t0: m.start, t1: m.end, rate,
      ...fr,
      origin: origin ? new THREE.Vector3(origin.x, y0, origin.z) : new THREE.Vector3(p.position.x, y0, p.position.z),
      xRef: root0.x, zRef: root0.z,
      a, uk: sampleVec(e.clip.root, m.contactStart, _b).z - root0.z,
      vert, vertFloor,
      fadeIn: PARKOUR.fade.vault,
      end: { posture: 'stand', exitSpeed: m.exitSpeed * rate, fade: PARKOUR.exitFade.vault, floorY: probe.landingY },
      dH, dL,
    });
  }

  /** Anchored segment: clip edge plane / ledge top mapped onto the world ledge. */
  _ledgeSegment(e, probe, kind, { topC, t0 = 0, t1, loop = false, rate = 1, fadeIn, lateral = null }) {
    const m = e.clip.meta;
    const fr = this._frame(probe);
    const p = this.player;
    // Keep the player's lateral position along the wall (the grip centre goes there).
    const lat = lateral ?? 0;
    const origin = probe.face.clone().addScaledVector(fr.side, lat);
    origin.y = probe.top - topC;
    return new Segment({
      clip: e.clip, key: e.key, kind, loop,
      t0, t1: t1 ?? m.end, rate,
      ...fr,
      origin,
      xRef: m.grip.x, zRef: m.edge,
      a: 1, uk: null,
      fadeIn,
      ledge: { probe, top: probe.top, face: probe.face.clone(), lateral: lat },
      startPosY: p.position.y,
    });
  }

  _tryMantle(probe, airborne) {
    const p = this.player;
    const pool = this.pools.get('mantle');
    if (!pool?.size) return this._reject('mantle', 'no mantle clips');
    const floorY = airborne ? this.probe.topAt(p.position.x, p.position.z, p.position.y + 0.01) : p.position.y;
    const h = probe.top - floorY;
    for (const e of pool.order((clip) => Math.abs(h - clip.meta.top) <= 0.35, this.rng)) {
      const m = e.clip.meta;
      // Trigger distance: the clip starts with the hips this far from the wall.
      const r0 = sampleVec(e.clip.root, 0, new THREE.Vector3());
      if (!airborne && probe.dist > m.edge - r0.z + 0.3) { this.waiting = true; return false; } // keep running in
      // Start where the clip's body height matches the player's (jump-mantle starts later).
      let t0 = 0;
      const n = e.clip.root.length;
      for (let f = 0; f < n / 2; f++) {
        t0 = f / FPS;
        if (probe.top - m.top + e.clip.root[f].y >= p.position.y - 0.03) break;
      }
      if (t0 >= (n / 2 - 1) / FPS) { this._reject('mantle', `${e.key}: too low to start`); continue; }
      // Centred on the player first; right next to a side wall the
      // clip's arms / end pose may not fit, so small sideways shifts are tried too.
      let why = null;
      for (const lateral of PARKOUR.mantleShift) {
        const seg = this._ledgeSegment(e, probe, 'mantle', { topC: m.top, t0, rate: PARKOUR.mantleRate, fadeIn: PARKOUR.fade.mantle, lateral });
        seg.end = { posture: 'auto', exitSpeed: 0, carry: true, fade: PARKOUR.exitFade.mantle, floorY: probe.top };
        why = this._validate(seg);
        if (!why) return this._begin(seg, 'mantle', pool);
      }
      this._reject('mantle', `${e.key}: ${why}`);
    }
    return false;
  }

  _tryWallClimb(ctx, probe) {
    const p = this.player;
    const pool = this.pools.get('wallClimb');
    const hs = p.horizontalSpeed;
    if (!pool?.size || hs < PARKOUR.wallClimbMinSpeed) return false;
    if (!probe || !this._isWallClimbable(probe)) return false;
    for (const e of pool.order((clip) => {
      const dh = probe.height - clip.meta.top;
      return dh >= PARKOUR.wallClimbHeightAdjust[0] && dh <= PARKOUR.wallClimbHeightAdjust[1];
    }, this.rng)) {
      const m = e.clip.meta;
      const r0 = sampleVec(e.clip.root, 0, new THREE.Vector3());
      const rw = sampleVec(e.clip.root, m.wallFrame / FPS, new THREE.Vector3());
      const uk = rw.z - r0.z;
      const a = (probe.dist - (m.edge - rw.z)) / uk;
      if (a > 1.0) { this.waiting = true; continue; } // keep running in: start at the natural approach
      if (a < PARKOUR.hold.lateScale) { this._reject('wallClimb', `${e.key}: too close (warp ${a.toFixed(2)})`); continue; }
      const rate = clamp(hs / (a * m.approachSpeed), ...PARKOUR.wallClimbRate);
      const fr = this._frame(probe);
      const y0 = p.position.y;
      const dH = probe.height - m.top;
      // Height adjustment only once the feet have left the floor.
      let lastGround = 0;
      for (let f = 0; f < m.gripFrame; f++) if (m.sole[f] <= 0.03) lastGround = f;
      const tw = Math.max(lastGround + 1, m.wallFrame - 4) / FPS;
      const tg = Math.max(tw + 1 / FPS, m.gripFrame / FPS);
      const seg = new Segment({
        clip: e.clip, key: e.key, kind: 'wallClimb', loop: false, t0: 0, t1: m.end, rate, ...fr,
        origin: new THREE.Vector3(p.position.x, y0, p.position.z), xRef: r0.x, zRef: r0.z, a, uk,
        vert: (t) => dH * smoothstep(tw, tg, t),
        fadeIn: PARKOUR.fade.wallClimb,
        end: { posture: 'auto', exitSpeed: 0, carry: true, fade: PARKOUR.exitFade.wallClimb, floorY: probe.top },
      });
      const why = this._validate(seg);
      if (why) { this._reject('wallClimb', `${e.key}: ${why}`); continue; }
      return this._begin(seg, 'wallClimb', pool);
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Swing (Phase 7)
  // ---------------------------------------------------------------------------

  /** true: started, false: a bar is ahead (waiting / rejected), null: no bar involved. */
  _trySwing(ctx) {
    const p = this.player;
    const S = PARKOUR.swing;
    if (p.horizontalSpeed < S.minSpeed) return null;
    const pool = this.pools.get('swing');
    for (const bar of this.swingBars) {
      const g = this._barGeom(bar, p.position, ctx.dir, 4.5);
      if (!g) continue;
      let waiting = false;
      for (const e of pool.order(() => true, this.rng)) {
        const m = e.clip.meta;
        const dH = g.dH - m.grip.y;
        if (dH < S.barHeight[0] || dH > S.barHeight[1]) { this._reject('swing', `${e.key}: bar height ${g.dH.toFixed(2)} m`); continue; }
        // Start where the clip's distance from the hips to the catch point matches.
        const fA = Math.round(m.start * FPS);
        const fB = Math.round(m.takeoff * FPS) - 3;
        const distAt = (f) => m.grip.z - e.clip.root[f].z;
        if (g.dist > distAt(fA) + 0.05) { waiting = true; continue; } // keep running in
        if (g.dist < distAt(fB)) { this._reject('swing', `${e.key}: too close to the bar`); continue; }
        let f = fA;
        while (f < fB && distAt(f + 1) > g.dist) f++;
        const d0 = distAt(f);
        const d1 = distAt(f + 1);
        const t0 = (f + clamp((d0 - g.dist) / Math.max(1e-4, d0 - d1), 0, 1)) / FPS;
        const seg = this._swingSegment(e, bar, g, t0);
        if (typeof seg === 'string') { this._reject('swing', `${e.key}: ${seg}`); continue; }
        const why = this._validate(seg) ?? this._swingFloors(seg);
        if (why) { this._reject('swing', `${e.key}: ${why}`); continue; }
        return this._begin(seg, 'swing', pool);
      }
      this.waiting = waiting;
      return false;
    }
    return null;
  }

  _swingSegment(e, bar, g, t0) {
    const p = this.player;
    const S = PARKOUR.swing;
    const m = e.clip.meta;
    const J = e.clip.joints;
    const n = e.clip.root.length;
    const fwd = g.fwd;
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x); // clip +X for a clip facing fwd
    const yaw = Math.atan2(fwd.x, fwd.z);
    const floorY = p.position.y;
    const origin = bar.center.clone().addScaledVector(bar.axis, g.lateral);
    origin.y = floorY;
    // Hands pinned to the bar while hanging: per-frame body offsets (up, forward).
    const fC = Math.round(m.catchT * FPS);
    const fR = Math.round(m.release * FPS);
    const corrY = [];
    const corrZ = [];
    for (let f = 0; f < n; f++) {
      const k = Math.min(fR, Math.max(fC, f));
      corrY.push(g.dH - (J.LeftHand[k].y + J.RightHand[k].y) / 2);
      corrZ.push(m.grip.z - (J.LeftHand[k].z + J.RightHand[k].z) / 2);
    }
    const at = (arr, t) => {
      const x = clamp(t * FPS, 0, n - 1);
      const i = Math.floor(x);
      return arr[i] + (arr[Math.min(n - 1, i + 1)] - arr[i]) * (x - i);
    };
    // Landing floor under the feet at touch-down.
    const fL = Math.round(m.landing * FPS);
    let foot = null;
    for (const j of ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot']) {
      const q = J[j][fL];
      if (!foot || q.y < foot.y) foot = q;
    }
    const land = origin.clone().addScaledVector(side, foot.x - m.grip.x).addScaledVector(fwd, foot.z - m.grip.z);
    const ly = this.probe.topAt(land.x, land.z, floorY + S.landing[1] + 0.05);
    if (ly === -Infinity) return 'no landing floor';
    const dL = ly - floorY;
    if (dL < S.landing[0]) return `landing floor too low (${dL.toFixed(2)} m)`;
    const r0 = m.takeoff;
    const vert = (t) => {
      if (t <= m.catchT) return corrY[fC] * smoothstep(r0, m.catchT, t);
      if (t <= m.release) return at(corrY, t);
      return corrY[fR] + (dL - corrY[fR]) * smoothstep(m.release, m.landing, t);
    };
    const fwdAdj = (t) => {
      if (t <= m.catchT) return corrZ[fC] * smoothstep(r0, m.catchT, t);
      if (t <= m.release) return at(corrZ, t);
      return corrZ[fR] * (1 - smoothstep(m.release, m.landing, t));
    };
    // Run-in played speed-matched, easing to the swing rate before the catch.
    const approach = clamp(p.horizontalSpeed / Math.max(0.5, m.approachSpeed), ...S.approachRate);
    const rateAt = (t) => approach + (S.swingRate - approach) * smoothstep(r0 - 4 / FPS, m.catchT, t);
    return new Segment({
      clip: e.clip, key: e.key, kind: 'swing', loop: false,
      t0, t1: m.end, rate: approach, rateAt,
      fwd: fwd.clone(), side, yaw,
      origin,
      xRef: m.grip.x, zRef: m.grip.z,
      a: 1, uk: null,
      vert, fwdAdj,
      fadeIn: PARKOUR.fade.swing,
      end: { posture: 'auto', exitSpeed: 0, carry: true, fade: PARKOUR.exitFade.swing, floorY: ly },
      bar, floorY, dL,
    });
  }

  /** Swing floors: feet planted on the take-off floor before, on the landing floor after. */
  _swingFloors(seg) {
    const m = seg.meta;
    const J = seg.clip.joints;
    const root = new THREE.Vector3();
    const w = new THREE.Vector3();
    for (const f of seg.frames()) {
      if (m.sole[f] > 0.03) continue;
      const t = f / FPS;
      const before = t <= m.takeoff;
      if (!before && t < m.landing) continue;
      root.copy(seg.clip.root[f]);
      let foot = null;
      for (const j of ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot']) {
        seg.toWorld(J[j][f], root, t, w);
        if (!foot || w.y < foot.y) foot = w.clone();
      }
      const expected = before ? seg.floorY : seg.floorY + seg.dL;
      const floor = this.probe.topAt(foot.x, foot.z, expected + 0.12);
      if (floor === -Infinity || Math.abs(floor - expected) > 0.08) return `no floor under the feet (frame ${f})`;
    }
    return null;
  }

  _reject(action, why) {
    this.lastResult = `${action} rejected: ${why}`;
    this.stats.rejected[action] = (this.stats.rejected[action] ?? 0) + 1;
    return false;
  }

  // ---------------------------------------------------------------------------
  // Validation
  // ---------------------------------------------------------------------------

  /** Returns null if the segment is clear, otherwise a short reason. */
  _validate(seg, { skipEnd = false } = {}) {
    const J = seg.clip.joints;
    const m = seg.meta;
    const anchored = seg.uk === null;
    const onWall = anchored || seg.kind === 'wallClimb'; // feet pressed against a wall face
    const frames = seg.frames();
    const pts = [];
    const root = new THREE.Vector3();
    const tolFor = (j) => {
      if (/Hand/.test(j)) return 0.07;
      if (/Foot|Toe/.test(j)) return onWall ? 0.13 : 0.05;
      if (/Leg/.test(j)) return onWall ? 0.08 : 0.04;
      return 0.03;
    };
    for (const f of frames) {
      const t = f / FPS;
      root.copy(seg.clip.root[f]);
      for (const j in J) pts.push({ p: seg.toWorld(J[j][f], root, t, new THREE.Vector3()), tol: tolFor(j), j, f });
      for (const [a, b] of MIDPOINTS) {
        if (!J[a] || !J[b]) continue;
        _a.copy(J[a][f]).add(J[b][f]).multiplyScalar(0.5);
        pts.push({ p: seg.toWorld(_a, root, t, new THREE.Vector3()), tol: Math.max(tolFor(a), tolFor(b)), j: `${a}-${b}`, f });
      }
      // Top of the head (ears / hood): catches low ceilings and bars.
      _a.copy(J.Head[f]);
      _a.y = seg.clip.topHeights[f];
      pts.push({ p: seg.toWorld(_a, root, t, new THREE.Vector3()), tol: 0.04, j: 'HeadTop', f });
    }
    // Broadphase: colliders overlapping the swept points.
    const bounds = new THREE.Box3();
    for (const q of pts) bounds.expandByPoint(q.p);
    bounds.expandByScalar(0.05);
    const near = this.collision.colliders.filter((c) => c.box.intersectsBox(bounds));
    for (const q of pts) {
      for (const { box: b } of near) {
        if (penetration(q.p, b, q.tol) > 0) return `${q.j} hits geometry (frame ${q.f})`;
      }
    }
    // Planted feet must stand on a floor at the planned height (no floating / sinking).
    if (!anchored && m.sole) {
      for (const f of frames) {
        if (m.sole[f] > 0.03) continue;
        const t = f / FPS;
        root.copy(seg.clip.root[f]);
        let foot = null;
        for (const j of ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot']) {
          const w = seg.toWorld(J[j][f], root, t, new THREE.Vector3());
          if (!foot || w.y < foot.y) foot = w;
        }
        const expected = seg.origin.y + (seg.vertFloor ? seg.vertFloor(t) : 0);
        // Body raised/lowered while the feet are planted: 3 cm, or 7 cm in the last frames
        // around take-off / touch-down (toes pushing off / absorbing, hand on the top).
        const toTakeoff = Math.round(m.takeoff * FPS) - f;
        const fromLanding = f - Math.round(m.landing * FPS);
        const pushOff = m.takeoff != null && ((toTakeoff >= 0 && toTakeoff <= 3) || (fromLanding >= 0 && fromLanding <= 3));
        if (Math.abs(seg.vert(t) - (seg.vertFloor ? seg.vertFloor(t) : 0)) > (pushOff ? 0.07 : 0.03)) return `feet lifted off the floor (frame ${f})`;
        const floor = this.probe.topAt(foot.x, foot.z, expected + 0.12);
        if (floor === -Infinity || Math.abs(floor - expected) > 0.08) return `no floor under the feet (frame ${f})`;
      }
    }
    if (skipEnd || seg.loop) return null;
    // End pose: standing or crouched body must fit, on a floor.
    seg.rootWorld(seg.t1, root);
    const floor = this.probe.topAt(root.x, root.z, root.y + 0.05);
    if (floor === -Infinity || root.y - floor > 0.12) return 'end position unsupported';
    root.y = floor;
    const cfg = this.cfg;
    const needStand = seg.end?.posture === 'stand';
    const fitsStand = !this.collision.intersectsAny(root, cfg.radius, cfg.height);
    const fitsCrouch = fitsStand || !this.collision.intersectsAny(root, cfg.radius, cfg.crouchHeight);
    if (needStand ? !fitsStand : !fitsCrouch) return 'end position blocked';
    return null;
  }

  // ---------------------------------------------------------------------------
  // Running
  // ---------------------------------------------------------------------------

  _begin(seg, action, pool) {
    const p = this.player;
    seg.startYaw = p.facing;
    seg.entry.copy(p.position).sub(seg.rootWorld(seg.t0, _a));
    // A long blend would look like floating: large offsets mean the plan doesn't fit.
    this.segment = seg;
    this.action = action;
    pool?.markUsed(seg.key);
    this.stats.started[seg.key] = (this.stats.started[seg.key] ?? 0) + 1;
    this.lastResult = `${action}: ${seg.key} @${seg.rate.toFixed(2)}x${seg.uk !== null ? ` warp ${seg.a.toFixed(2)}` : ''}${seg.dH !== undefined ? ` dH ${seg.dH.toFixed(2)}` : ''}`;
    seg.entrySpeed = p.horizontalSpeed;
    if (seg.end && seg.end.carry) seg.end.exitSpeed = Math.min(this.cfg.runSpeed, seg.entrySpeed * PARKOUR.exitCarry);
    p.velocity.set(0, 0, 0);
    p.grounded = false;
    return true;
  }

  /**
   * Advance the running segment.
   */
  update(dt, ctx) {
    const seg = this.segment;
    const p = this.player;
    seg.elapsed += dt;
    seg.t += dt * (seg.rateAt ? seg.rateAt(seg.t) : seg.rate);
    let done = false;
    if (seg.loop) {
      if (seg.t >= seg.t1) seg.t -= seg.t1;
    } else if (seg.t >= seg.t1) {
      seg.t = seg.t1;
      done = true;
    }
    const prev = _b.copy(p.position);
    seg.displayRoot(p.position);
    if (dt > 0) p.velocity.copy(p.position).sub(prev).divideScalar(dt);
    p.facing = seg.displayYaw();

    if (done) this._finish(seg);
  }

  _finish(seg) {
    const p = this.player;
    const cfg = this.cfg;
    seg.rootWorld(seg.t1, p.position); // entry offset is fully blended out by now
    const floor = this.probe.topAt(p.position.x, p.position.z, p.position.y + 0.05);
    if (floor > -Infinity && p.position.y - floor < 0.15) p.position.y = floor;
    if (seg.end.posture === 'stand' || this.collision.intersectsAny(p.position, cfg.radius, cfg.height) === null) {
      p._setPosture('stand');
    } else {
      p._setPosture('crouch');
      p.standQueued = true; // stand up once out from under whatever is above
    }
    p.velocity.set(seg.fwd.x * seg.end.exitSpeed, 0, seg.fwd.z * seg.end.exitSpeed);
    p.moveDir.copy(seg.fwd);
    p.facing = seg.yaw;
    p.grounded = true;
    this.cooldown = PARKOUR.hold.cooldown;
    this.lastExitFade = seg.end.fade;
    this.segment = null;
    this.action = null;
  }
}
