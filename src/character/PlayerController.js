import * as THREE from 'three';
import { clamp, dampAngle, wrapAngle } from '../utils/math.js';

export const PlayerState = Object.freeze({
  IDLE: 'idle',
  RUN: 'run',
  SPRINT: 'sprint',
  JUMP: 'jump',
  FALL: 'fall',
  // Reserved for later phases (not implemented yet):
  CROUCH: 'crouch',
  SLIDE: 'slide',
  VAULT: 'vault',
  CLIMB: 'climb',
  WALLRUN: 'wallrun',
  COVER: 'cover',
});

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _delta = new THREE.Vector3();

// Momentum-based kinematic controller: camera-relative input, run -> sprint
// speed build-up, direction turning with skid on sharp reversals, preserved
// air momentum, coyote time, jump buffering and variable jump height.
export class PlayerController {
  constructor({ input, collision, cameraRig, character, config, physics }) {
    this.input = input;
    this.collision = collision;
    this.cameraRig = cameraRig;
    this.character = character;
    this.cfg = config;
    this.physics = physics;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.moveDir = new THREE.Vector3(0, 0, -1);
    this.body = { position: this.position, radius: config.radius, height: config.height };
    this.respawn();
  }

  respawn() {
    this.position.set(...this.cfg.spawn);
    this.velocity.set(0, 0, 0);
    this.facing = this.cfg.spawnFacing;
    this.grounded = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.justJumped = false;
    this.landed = false;
    this.landImpact = 0;
    this.state = PlayerState.FALL;
    this.contacts = [];
  }

  get horizontalSpeed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get sprintRatio() {
    const { runSpeed, sprintSpeed } = this.cfg;
    return clamp((this.horizontalSpeed - runSpeed) / (sprintSpeed - runSpeed), 0, 1);
  }

  update(dt) {
    const cfg = this.cfg;
    const input = this.input;
    if (input.wasActionPressed('reset') || this.position.y < cfg.killY) {
      this.respawn();
      this.cameraRig.snapTo(this.position);
    }

    this.jumpBufferTimer = input.wasActionPressed('jump') ? cfg.jumpBuffer : Math.max(0, this.jumpBufferTimer - dt);
    this.coyoteTimer = this.grounded ? cfg.coyoteTime : Math.max(0, this.coyoteTimer - dt);

    const ix = (input.isActionDown('right') ? 1 : 0) - (input.isActionDown('left') ? 1 : 0);
    const iz = (input.isActionDown('forward') ? 1 : 0) - (input.isActionDown('back') ? 1 : 0);
    this.cameraRig.getForward(_fwd);
    this.cameraRig.getRight(_right);
    _dir.set(0, 0, 0).addScaledVector(_fwd, iz).addScaledVector(_right, ix);
    const hasInput = _dir.lengthSq() > 1e-6;
    if (hasInput) _dir.normalize();
    const sprinting = hasInput && input.isActionDown('sprint');

    this._horizontal(dt, hasInput, sprinting);
    this._vertical(dt);
    this._integrate(dt);
    this._facingUpdate(dt);
    this._stateUpdate();

    this.character.root.position.copy(this.position);
    this.character.root.rotation.y = this.facing;
  }

  _horizontal(dt, hasInput, sprinting) {
    const cfg = this.cfg;
    const v = this.velocity;
    let speed = Math.hypot(v.x, v.z);

    if (this.grounded) {
      if (speed > 0.05) this.moveDir.set(v.x / speed, 0, v.z / speed);
      if (hasInput) {
        const target = sprinting ? cfg.sprintSpeed : cfg.runSpeed;
        const dot = this.moveDir.dot(_dir);
        if (speed > cfg.runSpeed * 0.5 && dot < cfg.skidDot) {
          speed = Math.max(0, speed - cfg.skidDecel * dt); // skid before reversing
        } else {
          if (speed <= 0.05) {
            this.moveDir.copy(_dir);
          } else {
            const cur = Math.atan2(this.moveDir.x, this.moveDir.z);
            const step = clamp(wrapAngle(Math.atan2(_dir.x, _dir.z) - cur), -cfg.groundTurnSpeed * dt, cfg.groundTurnSpeed * dt);
            this.moveDir.set(Math.sin(cur + step), 0, Math.cos(cur + step));
          }
          if (speed < target) {
            const accel = speed < cfg.runSpeed ? cfg.groundAccel : cfg.sprintAccel;
            speed = Math.min(target, speed + accel * dt);
          } else {
            speed = Math.max(target, speed - cfg.groundDecel * dt);
          }
        }
      } else {
        speed = Math.max(0, speed - cfg.groundDecel * dt);
      }
      v.x = this.moveDir.x * speed;
      v.z = this.moveDir.z * speed;
    } else if (hasInput) {
      // Air: steer but never gain speed beyond takeoff momentum.
      const limit = Math.max(speed, cfg.airMinControlSpeed);
      v.x += _dir.x * cfg.airAccel * dt;
      v.z += _dir.z * cfg.airAccel * dt;
      const ns = Math.hypot(v.x, v.z);
      if (ns > limit) {
        v.x *= limit / ns;
        v.z *= limit / ns;
      }
    }
  }

  _vertical(dt) {
    const cfg = this.cfg;
    const v = this.velocity;
    let g = cfg.gravity;
    if (v.y < 0) g *= cfg.fallGravityMultiplier;
    else if (v.y > 0 && !this.input.isActionDown('jump')) g *= cfg.lowJumpGravityMultiplier;
    v.y = Math.max(v.y - g * dt, -cfg.maxFallSpeed);

    this.justJumped = false;
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      v.y = cfg.jumpSpeed;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.justJumped = true;
    }
  }

  _integrate(dt) {
    const cfg = this.cfg;
    const v = this.velocity;
    const wasGrounded = this.grounded;
    const fallSpeed = -v.y;

    _delta.copy(v).multiplyScalar(dt);
    const steps = Math.max(1, Math.ceil(_delta.length() / this.physics.maxSubstepDistance));
    _delta.divideScalar(steps);

    let grounded = false;
    this.contacts.length = 0;
    const opts = { canStep: wasGrounded && !this.justJumped, stepHeight: cfg.stepHeight };
    for (let i = 0; i < steps; i++) {
      const r = this.collision.moveBody(this.body, _delta, opts);
      if (r.grounded) grounded = true;
      if (r.hitCeiling && v.y > 0) {
        v.y = 0;
        _delta.y = 0;
      }
      if (r.blockedX) {
        v.x = 0;
        _delta.x = 0;
      }
      if (r.blockedZ) {
        v.z = 0;
        _delta.z = 0;
      }
      if (r.contacts.length) this.contacts.push(...r.contacts); // for future wall-run / vault / cover
    }

    if (!grounded && wasGrounded && !this.justJumped && v.y <= 0) {
      grounded = this.collision.snapToGround(this.body, cfg.groundSnap);
    }
    if (grounded && v.y < 0) v.y = 0;

    this.landed = grounded && !wasGrounded;
    this.landImpact = this.landed ? Math.max(0, fallSpeed) : 0;
    this.grounded = grounded;
  }

  _facingUpdate(dt) {
    const v = this.velocity;
    if (Math.hypot(v.x, v.z) > 0.3) {
      const sharp = this.grounded ? this.cfg.turnSharpness : this.cfg.turnSharpness * 0.35;
      this.facing = dampAngle(this.facing, Math.atan2(v.x, v.z), sharp, dt);
    }
  }

  _stateUpdate() {
    const hs = this.horizontalSpeed;
    if (!this.grounded) this.state = this.velocity.y > 0 ? PlayerState.JUMP : PlayerState.FALL;
    else if (hs < 0.15) this.state = PlayerState.IDLE;
    else if (hs > this.cfg.runSpeed + 0.25) this.state = PlayerState.SPRINT;
    else this.state = PlayerState.RUN;
  }

  getAnimationState() {
    return {
      speed: this.horizontalSpeed,
      grounded: this.grounded,
      velY: this.velocity.y,
      landed: this.landed,
      landImpact: this.landImpact,
      jumped: this.justJumped,
      facing: this.facing,
      state: this.state,
    };
  }
}
