import * as THREE from 'three';

// Boss animation: Mixamo clips baked onto the boss rig (AnimationLibrary, `only` subset)
// played through one AnimationMixer with crossfades, plus procedural layers applied
// after the mixer each frame:
//   - aim: chest pitch / yaw toward the target (weight aimW);
//   - two-hand hold: right hand on the grip, left hand under the barrel (two-bone IK),
//     gun at low ready (barrel 40° down) blending to the aim direction;
//   - flinch: short lean back on each hit;
//   - topple: defeat fall around the feet (visual group rotation).
// The gun (ENIMYBOSSGUN.glb, original file) is not parented to a bone: it is placed in
// world space from the right hand position and the aim direction, so its long barrel
// stays straight whatever the hand bone's roll is.

const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const ID = new THREE.Quaternion();

/** Rotate a bone by a world-space rotation q (keeps its children attached). */
function rotateWorld(bone, q) {
  bone.parent.getWorldQuaternion(_pq);
  const inv = _pq.clone().invert();
  bone.quaternion.premultiply(inv.multiply(q).multiply(_pq));
  bone.updateMatrixWorld(true);
}

/** Analytic two-bone IK (world space) with a pole hint; weight w in [0, 1]. */
function twoBoneIK(upper, lower, end, target, pole, w) {
  if (w <= 1e-3) return;
  const s = upper.getWorldPosition(new THREE.Vector3());
  const e = lower.getWorldPosition(new THREE.Vector3());
  const h = end.getWorldPosition(new THREE.Vector3());
  const a = s.distanceTo(e);
  const b = e.distanceTo(h);
  const n = target.clone().sub(s);
  const d = THREE.MathUtils.clamp(n.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  n.normalize();
  const x = (a * a - b * b + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(0, a * a - x * x));
  const pv = pole.clone().sub(s);
  pv.addScaledVector(n, -pv.dot(n));
  if (pv.lengthSq() < 1e-8) pv.set(0, -1, 0);
  pv.normalize();
  const eDes = s.clone().addScaledVector(n, x).addScaledVector(pv, hh);
  _q.setFromUnitVectors(_a.copy(e).sub(s).normalize(), _b.copy(eDes).sub(s).normalize());
  rotateWorld(upper, _q.slerp(ID, 1 - w));
  const e2 = lower.getWorldPosition(new THREE.Vector3());
  const h2 = end.getWorldPosition(new THREE.Vector3());
  const reach = s.clone().addScaledVector(n, d);
  _q.setFromUnitVectors(_a.copy(h2).sub(e2).normalize(), _b.copy(reach).sub(e2).normalize());
  rotateWorld(lower, _q.slerp(ID, 1 - w));
}

export class BossAnimator {
  constructor(model, clips, cfg) {
    this.model = model;
    this.rig = model.rig;
    this.cfg = cfg;
    this.clips = clips;
    this.mixer = new THREE.AnimationMixer(model.model);
    this.actions = {};
    for (const [key, info] of Object.entries(clips)) {
      const a = this.mixer.clipAction(info.clip);
      if (info.loop) a.setLoop(THREE.LoopRepeat, Infinity);
      else {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions[key] = a;
    }
    this.current = null;
    this.aimW = 0;
    this.carryW = 1;
    this.aimDir = new THREE.Vector3(0, 0, 1);
    this.flinch = 0;
    this.topple = 0;
    this.toppleSide = 1;
    this.gun = null; // { root, grip, muzzle } once loaded
    this.gunDrop = null;
    this.muzzle = new THREE.Vector3(); // world muzzle (fallback: right hand)
    this.gunDir = new THREE.Vector3(0, 0, 1);
    this.k = cfg.height / 1.8; // proportions relative to the player rig
  }

  has(key) {
    return !!this.actions[key];
  }

  /** Crossfade to a clip. One-shots restart; loops keep their phase if already playing. */
  play(key, { fade = 0.25, rate = 1, restart = false } = {}) {
    const a = this.actions[key];
    if (!a) return false;
    if (this.current === key && !restart) {
      a.setEffectiveTimeScale(rate);
      return true;
    }
    const prev = this.current ? this.actions[this.current] : null;
    a.reset();
    a.enabled = true;
    a.setEffectiveTimeScale(rate);
    a.setEffectiveWeight(1);
    a.play();
    if (prev && prev !== a) a.crossFadeFrom(prev, fade, false);
    else a.fadeIn(fade);
    this.current = key;
    return true;
  }

  setRate(rate) {
    this.actions[this.current]?.setEffectiveTimeScale(rate);
  }

  /** 0..1 progress of the current clip (one-shots). */
  progress() {
    const a = this.actions[this.current];
    if (!a) return 1;
    return Math.min(1, a.time / a.getClip().duration);
  }

  naturalSpeed(key) {
    return this.clips[key]?.naturalSpeed || 1;
  }

  attachGun(gltfScene) {
    const root = new THREE.Group();
    root.name = 'BossGun';
    const g = this.cfg.gun;
    const holder = new THREE.Group();
    holder.scale.setScalar(g.length);
    holder.position.set(-g.grip[0], -g.grip[1], -g.grip[2]).multiplyScalar(g.length);
    holder.add(gltfScene);
    gltfScene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false; // 2.5M-triangle source mesh: no shadow pass
        o.receiveShadow = false;
      }
    });
    root.add(holder);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(g.muzzle[0] - g.grip[0], g.muzzle[1] - g.grip[1], g.muzzle[2] - g.grip[2]).multiplyScalar(g.length);
    root.add(muzzle);
    const support = new THREE.Object3D(); // left hand under the barrel
    support.position.set(0, 0.04, 0.17).multiplyScalar(g.length); // ~0.21 m ahead of the grip
    root.add(support);
    this.model.root.parent.add(root);
    this.gun = { root, muzzle, support };
  }

  /** Drop the gun to the floor (defeat). */
  dropGun(floorY) {
    if (!this.gun || this.gunDrop) return;
    this.gunDrop = { t: 0, y0: this.gun.root.position.y, floorY, q0: this.gun.root.quaternion.clone() };
  }

  resetPose() {
    this.topple = 0;
    this.flinch = 0;
    this.carryW = 1;
    this.aimW = 0;
    this.gunDrop = null;
    this.model.visual.rotation.set(0, 0, 0);
  }

  update(dt, { aimTarget = null, aimW = 0, carry = 1 } = {}) {
    this.mixer.update(dt);
    const k = 1 - Math.exp(-dt * 10);
    this.aimW += (aimW - this.aimW) * k;
    this.carryW += (carry - this.carryW) * (1 - Math.exp(-dt * 6));
    this.flinch *= Math.exp(-dt * 9);
    const root = this.model.root;
    // Defeat topple: rotate the visual around the feet, sideways.
    this.model.visual.rotation.z = this.toppleSide * this.topple * (Math.PI / 2) * 0.92;
    root.updateMatrixWorld(true);
    if (this.rig) this._procedural(aimTarget);
    this._placeGun(dt);
  }

  _procedural(aimTarget) {
    const rig = this.rig;
    const facing = this.model.root.rotation.y;
    const fwd = _c.set(Math.sin(facing), 0, Math.cos(facing)).clone();
    const left = new THREE.Vector3(Math.cos(facing), 0, -Math.sin(facing)); // model +X = character's left
    const right = left.clone().negate();
    const spine1 = rig.get('Spine1');
    const spine2 = rig.get('Spine2');

    // Hit flinch: lean back around the character's right axis.
    if (this.flinch > 1e-3 && spine1) rotateWorld(spine1, _q.setFromAxisAngle(right, -this.flinch));

    // Aim direction (target from the chest), split between chest pitch / yaw.
    const chest = spine2.getWorldPosition(new THREE.Vector3());
    if (aimTarget) this.aimDir.copy(aimTarget).sub(chest).normalize();
    const aw = this.aimW * this.carryW;
    if (aw > 1e-3 && spine2) {
      const pitch = Math.asin(THREE.MathUtils.clamp(this.aimDir.y, -0.9, 0.9));
      let yaw = Math.atan2(this.aimDir.x, this.aimDir.z) - facing;
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      yaw = THREE.MathUtils.clamp(yaw, -0.7, 0.7);
      rotateWorld(spine2, _q.setFromAxisAngle(UP, yaw * 0.6 * aw));
      rotateWorld(spine2, _q.setFromAxisAngle(right, -pitch * 0.55 * aw));
    }

    // Gun direction: low ready (40° down, slightly across the body) -> aim.
    const low = fwd.clone().multiplyScalar(Math.cos(0.7)).addScaledVector(UP, -Math.sin(0.7)).addScaledVector(left, 0.12).normalize();
    const dir = low.lerp(this.aimDir, this.aimW).normalize();
    this.gunDir.copy(dir);
    const cw = this.carryW;
    const rArm = rig.get('RightArm');
    const s = this.k;
    if (cw > 1e-3 && rArm) {
      const sh = rArm.getWorldPosition(new THREE.Vector3());
      // Grip in front of the right chest, toward the body centre: the boss's arms are
      // short (0.58 m), so the left hand can only reach a support point close in.
      const grip = sh.clone().addScaledVector(dir, 0.18 * s).addScaledVector(UP, -0.09 * s).addScaledVector(left, 0.2 * s);
      const pole = sh.clone().addScaledVector(UP, -1).addScaledVector(right, 0.7).addScaledVector(fwd, -0.3);
      twoBoneIK(rArm, rig.get('RightForeArm'), rig.get('RightHand'), grip, pole, cw);
    }
    // Place the gun now so the left hand can reach its support point.
    this._orientGun(dir);
    const lArm = rig.get('LeftArm');
    if (cw > 1e-3 && lArm && this.gun && !this.gunDrop) {
      const target = this.gun.support.getWorldPosition(new THREE.Vector3());
      const sh = lArm.getWorldPosition(new THREE.Vector3());
      const pole = sh.clone().addScaledVector(UP, -1).addScaledVector(left, 0.7).addScaledVector(fwd, -0.2);
      twoBoneIK(lArm, rig.get('LeftForeArm'), rig.get('LeftHand'), target, pole, cw);
    }
  }

  _orientGun(dir) {
    const hand = this.rig.get('RightHand').getWorldPosition(new THREE.Vector3());
    if (!this.gun) {
      this.muzzle.copy(hand).addScaledVector(dir, 0.4);
      return;
    }
    if (this.gunDrop) return;
    const z = dir.clone().normalize();
    const y = UP.clone().addScaledVector(z, -UP.dot(z)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    _m.makeBasis(x, y, z);
    this.gun.root.quaternion.setFromRotationMatrix(_m);
    this.gun.root.position.copy(hand);
    this.gun.root.updateMatrixWorld(true);
  }

  _placeGun(dt) {
    if (!this.gun) return;
    const d = this.gunDrop;
    if (d) {
      d.t = Math.min(1, d.t + dt / 0.45);
      const e = d.t * d.t;
      this.gun.root.position.y = d.y0 + (d.floorY + 0.12 - d.y0) * e;
      const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2).premultiply(
        new THREE.Quaternion().setFromAxisAngle(UP, this.model.root.rotation.y),
      );
      this.gun.root.quaternion.copy(d.q0).slerp(flat, e);
      this.gun.root.updateMatrixWorld(true);
    }
    this.gun.muzzle.getWorldPosition(this.muzzle);
  }
}
