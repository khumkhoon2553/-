import * as THREE from 'three';
import { basisQuat } from './WeaponModel.js';

// Procedural weapon-holding layer, applied after the animation mixer each frame (the
// mixer rewrites every animated bone next frame, so nothing accumulates).
//
//   1. spine twist / bend toward the aim direction (yaw beyond the body facing, pitch)
//   2. right arm: two-bone IK so the gun (mounted in the hand) reaches the blended pose
//      target — position + orientation — then the hand takes the gun's orientation
//   3. left arm: two-bone IK to a point on the gun (support grip while aiming, the
//      magazine during a reload)
// Every step is blended with the animated pose by its weight, so poses fade in and out.
//
// Pose targets are gun transforms in world space built from the right shoulder joint and
// the body frame (WEAPON.poses): aim (barrel at the aim point), carry (low ready),
// coverHold (muzzle up at the chest), reload.

const UP = new THREE.Vector3(0, 1, 0);
const D2R = Math.PI / 180;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _t = new THREE.Vector3();
const _e = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();

function setWorldQuat(bone, worldQ) {
  bone.parent.getWorldQuaternion(_q2).invert();
  bone.quaternion.copy(_q2).multiply(worldQ);
}

/** Rotate bone (in world space) so that its from-direction points along to. */
function rotateToward(bone, from, to) {
  if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
  _q.setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  const w = bone.getWorldQuaternion(new THREE.Quaternion());
  setWorldQuat(bone, _q.multiply(w));
  bone.updateMatrixWorld(true);
}

/** Two-bone IK: upper -> lower -> end, end reaches target, elbow toward pole. */
export function solveTwoBone(upper, lower, end, target, pole) {
  upper.getWorldPosition(_a);
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  const l1 = _a.distanceTo(_b);
  const l2 = _b.distanceTo(_c);
  _t.copy(target).sub(_a);
  const d = Math.min(Math.max(_t.length(), Math.abs(l1 - l2) + 1e-3), (l1 + l2) * 0.999);
  const dir = _t.normalize();
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _p.copy(pole).sub(_a);
  _p.addScaledVector(dir, -_p.dot(dir));
  if (_p.lengthSq() < 1e-8) _p.set(0, -1, 0).addScaledVector(dir, -dir.y);
  _p.normalize();
  _e.copy(_a).addScaledVector(dir, l1 * cosA).addScaledVector(_p, l1 * sinA); // elbow
  rotateToward(upper, _b.clone().sub(_a), _e.clone().sub(_a));
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  const reach = _a.clone().addScaledVector(dir, d); // clamped target
  rotateToward(lower, _c.clone().sub(_b), reach.sub(_b));
}

export class WeaponPose {
  /**
   * @param {import('../character/CharacterModel.js').CharacterModel} character
   * @param {import('./WeaponModel.js').WeaponModel} model
   * @param {object} cfg WEAPON
   */
  constructor(character, model, cfg) {
    this.character = character;
    this.model = model;
    this.cfg = cfg;
    const rig = character.rig;
    const g = (n) => rig?.get(n) ?? null;
    this.spine = ['Spine', 'Spine1', 'Spine2'].map(g).filter(Boolean);
    this.right = [g('RightArm'), g('RightForeArm'), g('RightHand')];
    this.left = [g('LeftArm'), g('LeftForeArm'), g('LeftHand')];
    this.leftFingers = [g('LeftHandMiddle1'), g('LeftHandIndex1'), g('LeftHandPinky1')];
    this.ok = !!model.bone && this.right.every(Boolean);
    this.leftOk = this.ok && this.left.every(Boolean) && this.leftFingers.every(Boolean);
    this._saved = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
    this.lastTargets = {};
  }

  _body(facing) {
    const f = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
    const l = new THREE.Vector3(f.z, 0, -f.x); // character's left (= gun-space +X)
    return { f, l };
  }

  /** Gun world transform for a body-relative pose. */
  _bodyPose(p, shoulder, body) {
    const pos = shoulder.clone().addScaledVector(body.f, p.forward).addScaledVector(body.l, p.left).addScaledVector(UP, -p.down);
    const q = basisQuat(body.l, UP, body.f);
    q.multiply(_q.setFromEuler(new THREE.Euler(-p.pitch * D2R, p.yaw * D2R, p.roll * D2R, 'YXZ')));
    return { pos, q };
  }

  /** Gun world transform pointing at the aim point. */
  _aimPose(shoulder, body, aimPoint, aimDir, recoil) {
    const p = this.cfg.poses.aim;
    const dirH = aimDir.clone().setY(0);
    if (dirH.lengthSq() < 1e-6) dirH.copy(body.f);
    dirH.normalize();
    const leftH = new THREE.Vector3(dirH.z, 0, -dirH.x);
    const pos = shoulder.clone().addScaledVector(aimDir, p.reach).addScaledVector(leftH, p.left).addScaledVector(UP, -p.down);
    const F = aimPoint.clone().sub(pos);
    if (F.length() < 1.0) F.copy(aimDir);
    F.normalize();
    const X = new THREE.Vector3().crossVectors(UP, F);
    if (X.lengthSq() < 1e-6) X.copy(leftH);
    X.normalize();
    const U = new THREE.Vector3().crossVectors(F, X);
    const q = basisQuat(X, U, F);
    if (recoil) {
      pos.addScaledVector(F, -recoil.back);
      q.multiply(_q.setFromAxisAngle(_s.set(1, 0, 0), -recoil.pitch * D2R));
    }
    return { pos, q };
  }

  _spine(w, yaw, pitch, body) {
    if (w <= 0 || !this.spine.length) return;
    const n = this.spine.length;
    const qy = new THREE.Quaternion().setFromAxisAngle(UP, (yaw * w) / n);
    const fwd = body.f.clone().applyAxisAngle(UP, yaw * w);
    const axis = new THREE.Vector3().crossVectors(fwd, UP).normalize();
    const qp = new THREE.Quaternion().setFromAxisAngle(axis, (pitch * w) / n);
    const delta = qp.multiply(qy);
    for (const b of this.spine) {
      const wq = b.getWorldQuaternion(new THREE.Quaternion());
      setWorldQuat(b, delta.clone().multiply(wq));
      b.updateMatrixWorld(true);
    }
  }

  _saveArm(arm) {
    arm.forEach((b, i) => this._saved[i].copy(b.quaternion));
  }

  _blendArm(arm, w) {
    if (w >= 1) return;
    arm.forEach((b, i) => {
      const solved = b.quaternion.clone();
      b.quaternion.copy(this._saved[i]).slerp(solved, w);
    });
    arm[0].updateMatrixWorld(true);
  }

  /** Left hand to a world point, palm toward the gun (normal), fingers along fdir. */
  _left(w, point, normal, fdir, body) {
    if (w <= 1e-3 || !this.leftOk) return;
    const [ua, la, hand] = this.left;
    this._saveArm(this.left);
    // Current hand basis (rigid with the hand): fingers, thumb side, palm normal.
    const H = hand.getWorldPosition(new THREE.Vector3());
    const [mid, idx, pinky] = this.leftFingers.map((b) => b.getWorldPosition(new THREE.Vector3()));
    const F0 = mid.sub(H).normalize();
    const K0 = idx.sub(pinky);
    K0.addScaledVector(F0, -K0.dot(F0)).normalize();
    const N0 = new THREE.Vector3().crossVectors(F0, K0);
    const F1 = fdir.clone().addScaledVector(normal, -fdir.dot(normal)).normalize();
    const N1 = normal.clone().normalize();
    const K1 = new THREE.Vector3().crossVectors(N1, F1);
    const qCur = hand.getWorldQuaternion(new THREE.Quaternion());
    const qWant = basisQuat(F1, K1, N1).multiply(basisQuat(F0, K0, N0).invert()).multiply(qCur);
    const wristT = point.clone().addScaledVector(N1, -0.03).addScaledVector(F1, -0.06);
    const sh = ua.getWorldPosition(new THREE.Vector3());
    const pole = sh.clone().addScaledVector(UP, -0.35).addScaledVector(body.l, 0.3).addScaledVector(body.f, -0.15);
    solveTwoBone(ua, la, hand, wristT, pole);
    setWorldQuat(hand, qWant);
    hand.updateMatrixWorld(true);
    this._blendArm(this.left, w);
  }

  /**
   * @param {object} s  { facing, weights: { carry, coverHold, reload, aim }, spineW,
   *   aimYaw (rad, aim relative to facing), aimPitch, aimPoint, aimDir, recoil,
   *   supportW, reloadHandW }
   */
  apply(s) {
    if (!this.ok) return;
    const body = this._body(s.facing);
    this.character.root.updateMatrixWorld(true);
    const maxYaw = this.cfg.poses.spineYawMax * D2R;
    this._spine(s.spineW, Math.max(-maxYaw, Math.min(maxYaw, s.aimYaw)), s.aimPitch * this.cfg.poses.spinePitchShare, body);

    const W = s.weights;
    const total = W.carry + W.coverHold + W.reload + W.aim;
    if (total <= 1e-3) return;
    const [ua, la, hand] = this.right;
    const shoulder = ua.getWorldPosition(new THREE.Vector3());
    const P = this.cfg.poses;
    const parts = [];
    if (W.carry > 0) parts.push([W.carry, this._bodyPose(P.carry, shoulder, body)]);
    if (W.coverHold > 0) parts.push([W.coverHold, this._bodyPose(P.coverHold, shoulder, body)]);
    if (W.reload > 0) parts.push([W.reload, this._bodyPose(P.reload, shoulder, body)]);
    if (W.aim > 0) parts.push([W.aim, this._aimPose(shoulder, body, s.aimPoint, s.aimDir, s.recoil)]);
    const pos = new THREE.Vector3();
    const q = parts[0][1].q.clone();
    let acc = 0;
    for (const [w, t] of parts) {
      pos.addScaledVector(t.pos, w / total);
      acc += w;
      if (acc > w) q.slerp(t.q, w / acc);
    }
    this.lastTargets = { pos: pos.clone(), q: q.clone() };
    // Desired hand transform = desired gun transform * inverse(mount).
    hand.getWorldScale(_s);
    const gun = _m.compose(pos, q, new THREE.Vector3(1, 1, 1));
    const handM = gun.clone().multiply(this.model.localInv);
    const hp = new THREE.Vector3();
    const hq = new THREE.Quaternion();
    handM.decompose(hp, hq, new THREE.Vector3());
    this._saveArm(this.right);
    const pole = shoulder.clone().addScaledVector(UP, -P.poleDown).addScaledVector(body.l, -P.poleOut).addScaledVector(body.f, -P.poleBack);
    solveTwoBone(ua, la, hand, hp, pole);
    setWorldQuat(hand, hq);
    hand.updateMatrixWorld(true);
    this._blendArm(this.right, Math.min(1, total));

    // Left hand: support grip (aim) or the magazine (reload).
    const gq = this.model.holder.getWorldQuaternion(new THREE.Quaternion());
    const gX = _a.set(1, 0, 0).applyQuaternion(gq).clone();
    const gY = _b.set(0, 1, 0).applyQuaternion(gq).clone();
    const gZ = _c.set(0, 0, 1).applyQuaternion(gq).clone();
    if (s.supportW > 1e-3) {
      // Under the receiver, palm up, fingers wrapping toward the gun's right side.
      this._left(s.supportW, this.model.support.getWorldPosition(new THREE.Vector3()), gY, gX.clone().negate().addScaledVector(gZ, 0.3), body);
    } else if (s.reloadHandW > 1e-3) {
      this._left(s.reloadHandW, this.model.magazineBase.getWorldPosition(new THREE.Vector3()), gY, gZ.clone().negate(), body);
    }
  }
}
