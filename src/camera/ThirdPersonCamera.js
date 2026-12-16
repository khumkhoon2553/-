import * as THREE from 'three';
import { clamp, damp } from '../utils/math.js';

// Orbit/follow camera with over-the-shoulder offset, smoothing, wall collision
// and a sprint FOV kick. yaw = 0 places the camera on +Z looking toward -Z.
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

    this.getRight(this._right);
    this._shoulder.copy(this.pivot).addScaledVector(this._right, c.shoulderOffset);
    const cp = Math.cos(this.pitch);
    this._dir.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);

    // Pull the camera in front of walls between the shoulder pivot and the camera.
    this.raycaster.set(this._shoulder, this._dir);
    this.raycaster.far = this.distance + c.collisionPadding;
    const hit = this.raycaster.intersectObjects(this.blockers, false)[0];
    const allowed = hit ? Math.max(0.3, hit.distance - c.collisionPadding) : this.distance;
    this.currentDistance = allowed < this.currentDistance ? allowed : damp(this.currentDistance, allowed, 6, dt);

    this.camera.position.copy(this._shoulder).addScaledVector(this._dir, this.currentDistance);
    this.camera.lookAt(this._shoulder);

    const fov = c.fov + c.sprintFovBoost * sprintRatio;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = dt > 0 ? damp(this.camera.fov, fov, 4, dt) : fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
