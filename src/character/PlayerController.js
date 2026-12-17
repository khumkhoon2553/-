import * as THREE from 'three';
import { clamp, dampAngle, wrapAngle } from '../utils/math.js';

export const PlayerState = Object.freeze({
  IDLE: 'idle',
  WALK: 'walk',
  RUN: 'run',
  SPRINT: 'sprint',
  JUMP: 'jump',
  FALL: 'fall',
  LAND: 'land',
  CROUCH: 'crouch',
  CROUCH_WALK: 'crouch_walk',
  SLIDE: 'slide',
  // Traversal (ParkourController, hold Space):
  VAULT: 'vault',
  MANTLE: 'mantle',
  CLIMB: 'climb', // running wall climb
  SWING: 'swing', // Phase 7: bar swing
  // Cover (CoverController, Phase 5):
  COVER: 'cover',
  COVER_MOVE: 'cover_move',
  COVER_TRANSITION: 'cover_transition',
  COVER_TURN: 'cover_turn',
  COVER_AIM: 'cover_aim',
});

/** Body posture: decides collision height and which movement rules apply. */
export const Posture = Object.freeze({ STAND: 'stand', CROUCH: 'crouch', SLIDE: 'slide' });

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _delta = new THREE.Vector3();

// Momentum-based kinematic controller: camera-relative input, run -> sprint
// speed build-up, direction turning with skid on sharp reversals, preserved air
// momentum. There is no standalone jump: Space is the hold-to-traverse button, and the
// only ways off the ground are parkour actions and walking off ledges.
//
// Posture layer (Phase 2):
//   C            toggle crouch (grounded). Standing up needs overhead clearance;
//                if blocked, the stand is queued and happens once clear.
//   Shift + C    slide, if sprinting fast enough (otherwise crouch).
//   Slide        keeps momentum, loses speed to friction, limited steering; ends when
//                slow or after slideMaxTime. Ends standing if there's room, crouched
//                if only crouch fits, and keeps sliding slowly if neither fits.
//
// Traversal layer: while Space is held and the player moves, an optional
// ParkourController (vault, mantle, running wall climb) may start an action. A running action owns
// position and facing; crouch, slide and other actions are ignored until it hands
// control back.
//
// Cover layer (Phase 5): F takes cover via an optional CoverController (only on the
// ground, not sliding, and never while a parkour action is running).
// In cover it owns the body: Space (parkour), C and Shift+C do nothing until the
// player leaves cover with S or F.
// Priority each frame: running parkour action > cover > F (enter cover) >
// hold-Space parkour > normal movement.
//
// Weapon layer (Phase 6, optional WeaponController): its request (read before this
// update) can ask for an aim (passed to cover as ctx.aim), turn the body toward the aim
// (aiming / hip fire: walk speed at most, the body may turn up to strafeMax toward the
// move direction, moving backward plays the locomotion backward) and block sprinting
// (so no slide either). It never starts or interrupts parkour.
export class PlayerController {
  constructor({ input, collision, cameraRig, character, config, physics, parkour = null, cover = null, weapon = null }) {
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
    // Collision height over time during the slide drop-in (set from the slide clip).
    this.parkour = parkour;
    parkour?.attach(this);
    this.cover = cover;
    cover?.attach(this);
    this.coverPrompt = null;
    this.weapon = weapon;
    this.locoReverse = false;
    this._ctx = {
      aim: false, aimYaw: 0,
      dir: new THREE.Vector3(), hasInput: false, spaceHeld: false, spacePressed: false, crouchPressed: false, dt: 0,
      ix: 0, iz: 0, forwardPressed: false, coverPressed: false, camForward: new THREE.Vector3(), camRight: new THREE.Vector3(),
    };
    this.slideProfile = { dropDuration: 0.25, heightAt: (t) => config.height + (config.slideHeight - config.height) * Math.min(1, t / 0.25) };
    this.respawn();
  }

  /**
   * Back to the spawn point: the level's current checkpoint if one is set
   * (spawnPoint = { pos, facing }, Phase 7), otherwise CONFIG.player.spawn.
   */
  respawn() {
    this.parkour?.cancel();
    this.cover?.cancel();
    const sp = this.spawnPoint;
    this.position.set(...(sp?.pos ?? this.cfg.spawn));
    this.velocity.set(0, 0, 0);
    this.facing = sp?.facing ?? this.cfg.spawnFacing;
    this.grounded = false;
    this.justJumped = false;
    this.landed = false;
    this.landImpact = 0;
    this.state = PlayerState.FALL;
    this.contacts = [];
    this.posture = Posture.STAND;
    this.body.height = this.cfg.height;
    this.standQueued = false;
    this.standBlocked = false;
    this.slideTime = 0;
    this.slideStartSpeed = 0;
    this.slideForced = false;
    this.airTime = 0;
    this.landTimer = 0;
    this.character.root.position.copy(this.position);
    this.character.root.rotation.y = this.facing;
    this.onRespawn?.();
  }

  /** Use the slide clip's real body height while dropping into the slide. */
  setSlideProfile(profile) {
    if (profile) this.slideProfile = profile;
  }

  heightFor(posture) {
    if (posture === Posture.CROUCH) return this.cfg.crouchHeight;
    if (posture === Posture.SLIDE) return this.cfg.slideHeight;
    return this.cfg.height;
  }

  /** True if a body of height h fits at the current position. */
  canFit(h) {
    return !this.collision.intersectsAny(this.position, this.body.radius, h);
  }

  _setPosture(p) {
    this.posture = p;
    this.body.height = this.heightFor(p);
    if (p !== Posture.CROUCH) this.standQueued = false;
    if (p !== Posture.SLIDE) this.slideForced = false;
  }

  _startSlide() {
    const cfg = this.cfg;
    const v = this.velocity;
    const hs = Math.hypot(v.x, v.z);
    const speed = Math.min(cfg.slideMaxSpeed, hs + cfg.slideBoost);
    this.moveDir.set(v.x / hs, 0, v.z / hs);
    v.x = this.moveDir.x * speed;
    v.z = this.moveDir.z * speed;
    this.slideStartSpeed = speed;
    this.slideTime = 0;
    this.posture = Posture.SLIDE; // height follows the drop profile, see _postureAfterMove
    this.slideForced = false;
  }

  /** Leave the slide into the tallest posture that fits. Returns false if none fits. */
  _endSlide() {
    if (this.canFit(this.cfg.height)) {
      this._setPosture(Posture.STAND);
      return true;
    }
    if (this.canFit(this.cfg.crouchHeight)) {
      this._setPosture(Posture.CROUCH);
      this.standQueued = true; // stand up automatically once out from under the obstacle
      return true;
    }
    return false;
  }

  _postureInput() {
    const cfg = this.cfg;
    const input = this.input;
    if (input.wasActionPressed('crouch') && this.grounded) {
      if (this.posture === Posture.STAND) {
        const sprintSlide = input.isActionDown('sprint') && this.horizontalSpeed >= cfg.slideMinSpeed;
        if (sprintSlide) this._startSlide();
        else this._setPosture(Posture.CROUCH);
      } else if (this.posture === Posture.CROUCH) {
        if (this.canFit(cfg.height)) this._setPosture(Posture.STAND);
        else this.standQueued = !this.standQueued; // blocked: queue (or cancel) standing up
      }
      // Posture.SLIDE: C is ignored — no second slide, no standing mid-slide.
    }
    if (this.posture === Posture.CROUCH && this.standQueued && this.canFit(cfg.height)) this._setPosture(Posture.STAND);
    this.standBlocked = this.posture === Posture.CROUCH && this.standQueued;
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

    this.justJumped = false;

    const ix = (input.isActionDown('right') ? 1 : 0) - (input.isActionDown('left') ? 1 : 0);
    const iz = (input.isActionDown('forward') ? 1 : 0) - (input.isActionDown('back') ? 1 : 0);
    this.cameraRig.getForward(_fwd);
    this.cameraRig.getRight(_right);
    _dir.set(0, 0, 0).addScaledVector(_fwd, iz).addScaledVector(_right, ix);
    const hasInput = _dir.lengthSq() > 1e-6;
    if (hasInput) _dir.normalize();
    const wr = this.weapon?.request;
    const sprinting = hasInput && input.isActionDown('sprint') && !wr?.noSprint;

    // Traversal (hold Space): a running action owns the body; otherwise one may start.
    const ctx = this._ctx;
    ctx.dir.copy(_dir);
    ctx.hasInput = hasInput;
    ctx.spaceHeld = input.isActionDown('parkour');
    ctx.spacePressed = input.wasActionPressed('parkour');
    ctx.crouchPressed = input.wasActionPressed('crouch');
    ctx.dt = dt;
    ctx.ix = ix;
    ctx.iz = iz;
    ctx.forwardPressed = input.wasActionPressed('forward');
    ctx.coverPressed = input.wasActionPressed('cover');
    ctx.camForward.copy(_fwd);
    ctx.camRight.copy(_right);
    ctx.aim = !!wr?.aim;
    ctx.aimYaw = wr?.aimYaw ?? 0;
    this.locoReverse = false;
    // Cover: never while a parkour action is running.
    if (this.cover && !this.parkour?.active) {
      if (this.cover.active) {
        this.cover.update(dt, ctx);
        this.coverPrompt = this.cover.prompt();
        return this._traversalFrame(dt);
      }
      if (ctx.coverPressed && this.cover.tryEnter(ctx)) {
        this.cover.update(dt, ctx);
        this.coverPrompt = this.cover.prompt();
        return this._traversalFrame(dt);
      }
      this.coverPrompt = this.cover.hint(ctx, dt);
    } else this.coverPrompt = null;
    if (this.parkour && (this.parkour.active || this.parkour.tryStart(ctx))) {
      if (this.parkour.active) this.parkour.update(dt, ctx);
      return this._traversalFrame(dt);
    }

    this._postureInput();
    if (this.posture === Posture.SLIDE) this._slideHorizontal(dt, hasInput);
    else this._horizontal(dt, hasInput, sprinting && this.posture === Posture.STAND);
    this._vertical(dt);
    this._integrate(dt);
    this._postureAfterMove(dt);
    this._facingUpdate(dt);
    this._stateUpdate(dt);
    this.cameraRig.setPivotHeight?.(this._cameraPivot());

    this.character.root.position.copy(this.position);
    this.character.root.rotation.y = this.facing;
  }

  /** End of a frame in which a traversal action or cover moved the body. */
  _traversalFrame(dt) {
    this.landed = false;
    this.landImpact = 0;
    this.airTime = 0;
    this._stateUpdate(dt);
    this.cameraRig.setPivotHeight?.(this._cameraPivot());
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
        const crouched = this.posture === Posture.CROUCH;
        let target = crouched ? cfg.crouchSpeed : sprinting ? cfg.sprintSpeed : cfg.runSpeed;
        if (this.weapon?.request.face) target = Math.min(target, this.weapon.cfg.movement.aimSpeed);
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
            const accel = crouched ? cfg.crouchAccel : speed < cfg.runSpeed ? cfg.groundAccel : cfg.sprintAccel;
            speed = Math.min(target, speed + accel * dt);
          } else {
            // Faster than the target (after a slide or traversal exit): ease
            // down to it instead of braking hard, so momentum carries.
            speed = Math.max(target, speed - (crouched ? cfg.groundDecel : cfg.overspeedDecel) * dt);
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

  _slideHorizontal(dt, hasInput) {
    const cfg = this.cfg;
    const v = this.velocity;
    let speed = Math.hypot(v.x, v.z);
    if (speed > 0.05) this.moveDir.set(v.x / speed, 0, v.z / speed);
    if (this.grounded) speed = Math.max(0, speed - cfg.slideFriction * dt);
    if (this.slideForced) speed = Math.max(speed, cfg.slideForcedSpeed); // squeezing under an obstacle
    if (hasInput) {
      // Limited steering: the slide direction bends slowly toward the input.
      const cur = Math.atan2(this.moveDir.x, this.moveDir.z);
      const want = wrapAngle(Math.atan2(_dir.x, _dir.z) - cur);
      const step = clamp(want, -cfg.slideTurnRate * dt, cfg.slideTurnRate * dt);
      this.moveDir.set(Math.sin(cur + step), 0, Math.cos(cur + step));
    }
    v.x = this.moveDir.x * speed;
    v.z = this.moveDir.z * speed;
  }

  _postureAfterMove(dt) {
    const cfg = this.cfg;
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    if (this.posture !== Posture.SLIDE) return;
    this.slideTime += dt;
    // Collision height follows the body while dropping in (only ever shrinks here).
    this.body.height = Math.min(this.body.height, Math.max(cfg.slideHeight, this.slideProfile.heightAt(this.slideTime)));
    if (!this.grounded && this.airTime > cfg.coyoteTime) {
      this._endSlide() || this._setPosture(Posture.CROUCH); // slid off a ledge
      return;
    }
    const slow = this.horizontalSpeed < cfg.slideExitSpeed && !this.slideForced;
    if (slow || this.slideTime >= cfg.slideMaxTime || this.slideForced) {
      this.slideForced = !this._endSlide();
    }
  }

  _cameraPivot() {
    const c = this.cameraRig.cfg;
    if (this.posture === Posture.SLIDE) return c.slidePivotHeight;
    if (this.posture === Posture.CROUCH) return c.crouchPivotHeight;
    return c.pivotHeight;
  }

  _vertical(dt) {
    const cfg = this.cfg;
    const v = this.velocity;
    const g = cfg.gravity * (v.y < 0 ? cfg.fallGravityMultiplier : 1);
    v.y = Math.max(v.y - g * dt, -cfg.maxFallSpeed);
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
      if (r.contacts.length) this.contacts.push(...r.contacts); // collision contacts (debug / future use)
    }

    if (!grounded && wasGrounded && !this.justJumped && v.y <= 0) {
      grounded = this.collision.snapToGround(this.body, cfg.groundSnap);
    }
    if (grounded && v.y < 0) v.y = 0;

    this.landed = grounded && !wasGrounded;
    this.landImpact = this.landed ? Math.max(0, fallSpeed) : 0;
    if (this.landed && this.landImpact >= cfg.landStateImpact) this.landTimer = cfg.landStateTime;
    this.grounded = grounded;
  }

  _facingUpdate(dt) {
    const v = this.velocity;
    const wr = this.weapon?.request;
    if (wr?.face && this.posture !== Posture.SLIDE) {
      // Aiming / hip fire: face the aim; moving, turn at most strafeMax toward the move
      // direction (the spine twists the rest); moving backward plays locomotion backward.
      const mv = this.weapon.cfg.movement;
      const max = (mv.strafeMax * Math.PI) / 180;
      let target = wr.aimYaw;
      if (Math.hypot(v.x, v.z) > 0.3) {
        let d = wrapAngle(Math.atan2(v.x, v.z) - wr.aimYaw);
        if (Math.abs(d) > Math.PI * 0.62) {
          this.locoReverse = true;
          d = wrapAngle(d + Math.PI);
        }
        target = wr.aimYaw + clamp(d, -max, max);
      }
      this.facing = dampAngle(this.facing, target, mv.facingRate, dt);
      return;
    }
    if (Math.hypot(v.x, v.z) > 0.3) {
      let sharp = this.grounded ? this.cfg.turnSharpness : this.cfg.turnSharpness * 0.35;
      if (this.posture === Posture.SLIDE) sharp *= 0.5; // the body follows the slide line lazily
      this.facing = dampAngle(this.facing, Math.atan2(v.x, v.z), sharp, dt);
    }
  }

  _stateUpdate(dt) {
    const hs = this.horizontalSpeed;
    const cfg = this.cfg;
    this.landTimer = Math.max(0, this.landTimer - dt);
    const action = this.parkour?.action;
    if (action) {
      this.state = { vault: PlayerState.VAULT, mantle: PlayerState.MANTLE, wallClimb: PlayerState.CLIMB, swing: PlayerState.SWING }[action] ?? action;
      return;
    }
    if (this.cover?.active) {
      this.state = this.cover.stateName();
      return;
    }
    if (this.posture === Posture.SLIDE) this.state = PlayerState.SLIDE;
    else if (!this.grounded) this.state = this.velocity.y > 0 ? PlayerState.JUMP : PlayerState.FALL;
    else if (this.posture === Posture.CROUCH) this.state = hs < 0.15 ? PlayerState.CROUCH : PlayerState.CROUCH_WALK;
    else if (this.landTimer > 0 && hs < cfg.walkStateMax) this.state = PlayerState.LAND;
    else if (hs < 0.15) this.state = PlayerState.IDLE;
    else if (hs < cfg.walkStateMax) this.state = PlayerState.WALK;
    else if (hs > cfg.runSpeed + 0.25) this.state = PlayerState.SPRINT;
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
      posture: this.posture,
      slideTime: this.slideTime,
      // 0 at slide start -> 1 when speed has decayed to the exit speed.
      slideProgress:
        this.posture === Posture.SLIDE
          ? clamp((this.slideStartSpeed - this.horizontalSpeed) / Math.max(0.1, this.slideStartSpeed - this.cfg.slideExitSpeed), 0, 1)
          : 0,
      slideForced: this.slideForced,
      traversal: this.parkour?.animState() ?? null,
      traversalExitFade: this.parkour?.lastExitFade ?? 0.25,
      // Cover: the cover controller's animation request (null when not in cover).
      cover: this.cover?.active ? this.cover.animState() : null,
      locoReverse: this.locoReverse, // aiming while moving backward
    };
  }
}
