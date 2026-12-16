// Central tuning values. Units: meters, seconds, radians.
export const CONFIG = {
  character: {
    // Served from assets/ (Vite publicDir). The original GLB is read-only to the game.
    url: `${import.meta.env.BASE_URL}models/playercharactor.glb`,
    targetHeight: 1.8, // source model is ~0.98 units tall; normalized at load time
  },

  player: {
    spawn: [0, 0, 8],
    spawnFacing: Math.PI, // facing -Z (toward the course)
    radius: 0.32,
    height: 1.8,

    runSpeed: 5.5,
    sprintSpeed: 9.5,
    groundAccel: 32, // 0 -> run
    sprintAccel: 7, // run -> sprint (momentum build-up)
    groundDecel: 26,
    groundTurnSpeed: 11, // rad/s the velocity direction can rotate on the ground
    skidDot: -0.45, // input vs. velocity dot below this = sharp reversal -> skid
    skidDecel: 34,
    airAccel: 9,
    airMinControlSpeed: 3.5, // air steering speed cap when jumping from low speed
    turnSharpness: 14, // visual facing damping

    gravity: 26,
    fallGravityMultiplier: 1.55,
    lowJumpGravityMultiplier: 2.4, // released jump early -> shorter hop
    jumpSpeed: 8.6, // ~1.4 m apex with jump held
    coyoteTime: 0.12,
    jumpBuffer: 0.14,
    maxFallSpeed: 45,

    stepHeight: 0.42, // auto step-up on small ledges/stairs
    groundSnap: 0.35, // stick to ground when running down steps
    killY: -25,
  },

  camera: {
    fov: 62,
    sprintFovBoost: 9,
    distance: 3.6,
    minDistance: 1.6,
    maxDistance: 7,
    pivotHeight: 1.55,
    shoulderOffset: 0.45, // over-the-shoulder framing (future aiming)
    sensitivity: 0.0022,
    minPitch: -0.45,
    maxPitch: 1.2,
    followSharpness: 14,
    verticalSharpness: 9,
    collisionPadding: 0.2,
  },

  physics: {
    maxDt: 1 / 20,
    maxSubstepDistance: 0.2, // prevents tunneling through thin blocks
  },
};
