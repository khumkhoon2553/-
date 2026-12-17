import * as THREE from 'three';
import { clamp, damp } from '../utils/math.js';

// Orbit/follow camera with over-the-shoulder offset, smoothing, wall collision
// and a sprint FOV kick. yaw = 0 places the camera on +Z looking toward -Z.
// Aim mode (Phase 6, setAim 0..1): closer, further over the right shoulder, narrower
// FOV; the shoulder offset is pulled in if a wall is beside the pivot. kick(): weapon
// recoil — a view offset that recovers plus a small lasting muzzle climb.
export class ThirdPersonCamera {
  constructor(camera, input, blockers, cfg) {
    this.camera = camera;
    this.input = input;
    this.blockers = blockers;
    this.cfg = cfg;
    this.yaw = 0;
    this.pitch = 0.22;
    this.distance = cfg.distance;
    this.currentDistance = cfg.distance;
    this.pivot = new THREE.Vector3();
    this.pivotHeight = cfg.pivotHeight;
    this.pivotHeightTarget = cfg.pivotHeight;
    this.initialized = false;
    this.raycaster = new THREE.Raycaster();
    this._desired = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._shoulder = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this.aimW = 0;
    this.aimCfg = null; // WEAPON.aimCamera (set by the weapon system)
    this.kickPitch = 0;
    this.kickYaw = 0;
    this.currentShoulder = cfg.shoulderOffset;
  }

  /** Aim blend 0..1 (smoothed by the caller). */
  setAim(w, aimCfg = this.aimCfg) {
    this.aimW = w;
    if (aimCfg) this.aimCfg = aimCfg;
  }

  /** Recoil: pitch kick (rad, up), yaw jitter (rad); `climb` share stays. */
  kick(pitch, yaw, climb = 0) {
    this.kickPitch -= pitch;
    this.kickYaw += yaw;
    const c = this.cfg;
    this.pitch = clamp(this.pitch - pitch * climb, c.minPitch, c.maxPitch);
  }

  /** Lower the follow pivot when crouching/sliding (smoothed in updatePosition). */
  setPivotHeight(h) {
    this.pivotHeightTarget = h;
  }

  getForward(out) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  getRight(out) {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  /** Apply mouse look. Run before the player update so movement uses this frame's yaw. */
  updateRotation() {
    const { x, y, wheel } = this.input.consumeMouse();
    const c = this.cfg;
    if (this.input.pointerLocked) {
      this.yaw -= x * c.sensitivity;
      this.pitch = clamp(this.pitch + y * c.sensitivity, c.minPitch, c.maxPitch);
    }
    if (wheel) this.distance = clamp(this.distance + wheel * 0.4, c.minDistance, c.maxDistance);
  }

  snapTo(target) {
    this.initialized = false;
    this.updatePosition(0, target, 0);
  }

  updatePosition(dt, target, sprintRatio = 0) {
    const c = this.cfg;
    this.pivotHeight = dt > 0 ? damp(this.pivotHeight, this.pivotHeightTarget, 6, dt) : this.pivotHeightTarget;
    this._desired.set(target.x, target.y + this.pivotHeight, target.z);
    if (!this.initialized) {
      this.pivot.copy(this._desired);
      this.initialized = true;
    } else {
      this.pivot.x = damp(this.pivot.x, this._desired.x, c.followSharpness, dt);
      this.pivot.z = damp(this.pivot.z, this._desired.z, c.followSharpness, dt);
      this.pivot.y = damp(this.pivot.y, this._desired.y, c.verticalSharpness, dt);
    }

    const a = this.aimCfg;
    const w = a ? this.aimW : 0;
    const mix = (x, y) => x + (y - x) * w;
    if (dt > 0) {
      this.kickPitch = damp(this.kickPitch, 0, a?.recoilRecovery ?? 14, dt);
      this.kickYaw = damp(this.kickYaw, 0, a?.recoilRecovery ?? 14, dt);
    }
    const pivot = this._desired.copy(this.pivot);
    if (w > 0) pivot.y += a.pivotRaise * w;
    this.getRight(this._right);
    // Shoulder offset, kept out of walls beside the pivot.
    const wantShoulder = mix(c.shoulderOffset, a?.shoulder ?? c.shoulderOffset);
    this.raycaster.set(pivot, this._right);
    this.raycaster.far = wantShoulder + c.collisionPadding;
    const side = this.raycaster.intersectObjects(this.blockers, false)[0];
    const shoulder = side ? Math.max(0, side.distance - c.collisionPadding) : wantShoulder;
    this.currentShoulder = shoulder < this.currentShoulder || dt <= 0 ? shoulder : damp(this.currentShoulder, shoulder, 8, dt);
    this._shoulder.copy(pivot).addScaledVector(this._right, this.currentShoulder);
    const pitch = this.pitch + this.kickPitch;
    const yaw = this.yaw + this.kickYaw;
    const cp = Math.cos(pitch);
    this._dir.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);

    // Pull the camera in front of walls between the shoulder pivot and the camera.
    this.raycaster.set(this._shoulder, this._dir);
    const dist = mix(this.distance, a?.distance ?? this.distance);
    this.raycaster.far = dist + c.collisionPadding;
    const hit = this.raycaster.intersectObjects(this.blockers, false)[0];
    const allowed = hit ? Math.max(0.3, hit.distance - c.collisionPadding) : dist;
    this.currentDistance = allowed < this.currentDistance ? allowed : damp(this.currentDistance, allowed, 6, dt);

    this.camera.position.copy(this._shoulder).addScaledVector(this._dir, this.currentDistance);
    this.camera.lookAt(this._shoulder);

    const fov = mix(c.fov + c.sprintFovBoost * sprintRatio, a?.fov ?? c.fov);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = dt > 0 ? damp(this.camera.fov, fov, w > 0 ? 14 : 4, dt) : fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
