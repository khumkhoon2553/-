// Central tuning values. Units: meters, seconds, radians.
export const CONFIG = {
  character: {
    // Served from assets/ (Vite publicDir). The original GLB is read-only to the game.
    url: `${import.meta.env.BASE_URL}models/playercharactor.glb`,
    targetHeight: 1.8, // source model is ~0.98 units tall; normalized at load time
  },

  animation: {
    // Mixamo FBX clips (Without Skin), retargeted onto the character at load time.
    baseUrl: `${import.meta.env.BASE_URL}animations/`,
    required: ['idle', 'walk', 'run', 'sprint', 'fall'],
  },

  player: {
    spawn: [0, 0, 8],
    spawnFacing: Math.PI, // facing -Z (toward the course)
    radius: 0.32,
    height: 1.8,

    // Tuned to the retargeted clips' natural ground speeds on this rig
    // (walk 1.16, run 3.19, sprint 4.19 m/s) so playback stays ~1.2-1.3x and feet don't slide.
    runSpeed: 3.8,
    sprintSpeed: 5.7,
    groundAccel: 12, // 0 -> run in ~0.3 s (passes through the walk blend)
    sprintAccel: 5, // run -> sprint (momentum build-up)
    groundDecel: 14,
    groundTurnSpeed: 11, // rad/s the velocity direction can rotate on the ground
    skidDot: -0.45, // input vs. velocity dot below this = sharp reversal -> skid
    skidDecel: 34,
    airAccel: 9,
    airMinControlSpeed: 2.5, // air steering speed cap when jumping from low speed
    turnSharpness: 14, // visual facing damping

    gravity: 26,
    fallGravityMultiplier: 1.2, // keeps the 4 m sprint gap clearable at sprintSpeed (level unchanged)
    lowJumpGravityMultiplier: 2.4, // released jump early -> shorter hop
    jumpSpeed: 9.2, // ~1.6 m apex with jump held; airtime keeps the 4 m sprint gap clearable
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
