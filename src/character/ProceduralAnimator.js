import * as THREE from 'three';
import { clamp, damp, lerp, TAU } from '../utils/math.js';

// Temporary procedural animation layer for the un-animated rig:
// lowers arms out of the T-pose and drives idle / run / sprint / air / landing
// poses from movement state. It writes bone rotations directly, so it will be
// replaced (or reduced to an additive layer) once real clips are played with
// THREE.AnimationMixer in Phase 2.

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const BACK = new THREE.Vector3(0, 0, -1);
const DOWN = new THREE.Vector3(0, -1, 0);
const RIGHT_AXIS = new THREE.Vector3(1, 0, 0); // rotation about +X tips +Y toward +Z (forward)

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _axis = new THREE.Vector3();

const POSE_KEYS = ['thighL', 'thighR', 'kneeL', 'kneeR', 'armFwdL', 'armFwdR', 'armOut', 'elbow', 'lean', 'twist', 'curl'];

export class ProceduralAnimator {
  constructor(character, moveConfig) {
    this.character = character;
    this.cfg = moveConfig;
    this.rig = character.rig && character.rig.isHumanoid ? character.rig : null;
    this.phase = 0;
    this.time = 0;
    this.moveW = 0;
    this.sprintW = 0;
    this.airW = 0;
    this.landW = 0;
    this.leadSign = 1;
    this.wasGrounded = true;
    this.pose = Object.fromEntries(POSE_KEYS.map((k) => [k, 0]));
    this._ground = { ...this.pose };
    this._air = { ...this.pose };
    if (this.rig) this._prepare();
  }

  _prepare() {
    const rest = this.rig.rest;
    const hips = rest.get('Hips').position;
    // Which side of the body is "Left" in rig space (should be +X when facing +Z).
    this.leftSign = rest.get('LeftArm').position.x >= hips.x ? 1 : -1;
    const axisToward = (name, toward) => new THREE.Vector3().crossVectors(rest.get(name).dir, toward).normalize();
    this.axes = {};
    for (const s of ['Left', 'Right']) {
      this.axes[`${s}UpLeg`] = axisToward(`${s}UpLeg`, FWD); // + = swing forward
      this.axes[`${s}Leg`] = axisToward(`${s}Leg`, BACK); // + = knee bend
      this.axes[`${s}ForeArm`] = axisToward(`${s}ForeArm`, FWD); // + = elbow bend
    }
    this.fingers = [...this.rig.bones.keys()]
      .filter((n) => /Hand(Index|Middle|Ring|Pinky)[123]$/.test(n) && rest.get(n).length > 0)
      .map((n) => ({ name: n, axis: axisToward(n, DOWN) }));
  }

  /**
   * @param {number} dt
   * @param {{speed:number, grounded:boolean, velY:number, landed:boolean, landImpact:number}} s
   */
  update(dt, s) {
    this.time += dt;
    const { runSpeed, sprintSpeed } = this.cfg;

    if (s.grounded) {
      this.moveW = damp(this.moveW, clamp(s.speed / runSpeed, 0, 1), 10, dt);
      this.sprintW = damp(this.sprintW, clamp((s.speed - runSpeed) / (sprintSpeed - runSpeed), 0, 1), 6, dt);
      const cycle = lerp(1.7, 3.0, this.sprintW); // meters per full stride cycle
      this.phase = (this.phase + (s.speed * dt * TAU) / cycle) % TAU;
    }
    if (this.wasGrounded && !s.grounded) this.leadSign = Math.sin(this.phase) >= 0 ? 1 : -1;
    this.wasGrounded = s.grounded;
    this.airW = damp(this.airW, s.grounded ? 0 : 1, s.grounded ? 20 : 9, dt);
    if (s.landed) this.landW = Math.max(this.landW, clamp(s.landImpact / 16, 0.2, 1));
    this.landW = damp(this.landW, 0, 7, dt);

    const m = this.moveW;
    const sp = this.sprintW;
    const sL = Math.sin(this.phase);
    const cL = Math.cos(this.phase);

    // Run-cycle bob + landing dip on the visual root (physics capsule unaffected).
    this.character.visual.position.y = (1 - this.airW) * m * (Math.abs(cL) * 0.05 - 0.025) - this.landW * 0.1;
    if (!this.rig) return;

    const legAmp = m * (0.55 + 0.25 * sp);
    const armAmp = m * (0.45 + 0.35 * sp);
    const breathe = Math.sin(this.time * 2.2) * 0.015 * (1 - m);
    const g = this._ground;
    g.thighL = sL * legAmp;
    g.thighR = -sL * legAmp;
    g.kneeL = 0.06 + m * (0.2 + Math.max(0, cL) * (0.9 + 0.5 * sp));
    g.kneeR = 0.06 + m * (0.2 + Math.max(0, -cL) * (0.9 + 0.5 * sp));
    g.armFwdL = -sL * armAmp;
    g.armFwdR = sL * armAmp;
    g.armOut = 0.16;
    g.elbow = 0.2 + 0.85 * m + 0.35 * sp;
    g.lean = 0.03 + 0.12 * m + 0.18 * sp + breathe;
    g.twist = sL * m * 0.14;
    g.curl = 0.35 + 0.3 * m;

    const a = this._air;
    const rising = s.velY > 0 ? 1 : 0;
    const lead = this.leadSign;
    const tuckLead = 0.55 + 0.3 * rising;
    a.thighL = lead > 0 ? tuckLead : -0.15;
    a.thighR = lead > 0 ? -0.15 : tuckLead;
    a.kneeL = lead > 0 ? 1.1 : 0.7;
    a.kneeR = lead > 0 ? 0.7 : 1.1;
    a.armFwdL = lead > 0 ? -0.35 : 0.55;
    a.armFwdR = lead > 0 ? 0.55 : -0.35;
    a.armOut = 0.55;
    a.elbow = 0.6;
    a.lean = 0.12;
    a.twist = 0;
    a.curl = 0.5;

    const p = this.pose;
    for (const k of POSE_KEYS) p[k] = lerp(g[k], a[k], this.airW);
    const lw = this.landW;
    p.thighL += 0.5 * lw;
    p.thighR += 0.5 * lw;
    p.kneeL += 1.0 * lw;
    p.kneeR += 1.0 * lw;
    p.lean += 0.3 * lw;

    this._apply(p);
  }

  _apply(p) {
    const rig = this.rig;
    const ax = this.axes;

    rig.setRigSpaceRotation('LeftUpLeg', _q.setFromAxisAngle(ax.LeftUpLeg, p.thighL));
    rig.setRigSpaceRotation('RightUpLeg', _q.setFromAxisAngle(ax.RightUpLeg, p.thighR));
    rig.setRigSpaceRotation('LeftLeg', _q.setFromAxisAngle(ax.LeftLeg, p.kneeL));
    rig.setRigSpaceRotation('RightLeg', _q.setFromAxisAngle(ax.RightLeg, p.kneeR));

    for (const side of ['Left', 'Right']) {
      const sign = side === 'Left' ? this.leftSign : -this.leftSign;
      const restDir = rig.rest.get(`${side}Arm`).dir;
      _v.set(sign * p.armOut, -1, 0.08).normalize(); // hanging direction
      _q2.setFromUnitVectors(restDir, _v); // T-pose -> arms down
      _axis.crossVectors(_v, FWD).normalize();
      _q.setFromAxisAngle(_axis, side === 'Left' ? p.armFwdL : p.armFwdR).multiply(_q2);
      rig.setRigSpaceRotation(`${side}Arm`, _q);
      rig.setRigSpaceRotation(`${side}ForeArm`, _q.setFromAxisAngle(ax[`${side}ForeArm`], p.elbow));
    }

    const leanPart = p.lean / 3;
    rig.setRigSpaceRotation('Hips', _q.setFromAxisAngle(UP, -p.twist * 0.5));
    rig.setRigSpaceRotation('Spine', _q.setFromAxisAngle(RIGHT_AXIS, leanPart));
    rig.setRigSpaceRotation('Spine1', _q.setFromAxisAngle(RIGHT_AXIS, leanPart));
    _q.setFromAxisAngle(RIGHT_AXIS, leanPart).premultiply(_q2.setFromAxisAngle(UP, p.twist));
    rig.setRigSpaceRotation('Spine2', _q);
    rig.setRigSpaceRotation('Neck', _q.setFromAxisAngle(RIGHT_AXIS, -p.lean * 0.6)); // keep gaze level

    for (const f of this.fingers) rig.setRigSpaceRotation(f.name, _q.setFromAxisAngle(f.axis, p.curl));
  }
}
