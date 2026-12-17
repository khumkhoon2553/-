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

    // Retargeted clips' natural ground speeds on this rig: walk 1.16, run 3.19, sprint
    // 4.19 m/s. Phase 3 tuning runs faster (clips play ~1.4-1.6x, stride-synced).
    runSpeed: 4.5,
    sprintSpeed: 6.6,
    groundAccel: 12, // 0 -> run in ~0.3 s (passes through the walk blend)
    sprintAccel: 6, // run -> sprint (momentum build-up)
    groundDecel: 14,
    overspeedDecel: 3.0, // above the target speed with input held (momentum from parkour): bleed off gently
    groundTurnSpeed: 11, // rad/s the velocity direction can rotate on the ground
    skidDot: -0.45, // input vs. velocity dot below this = sharp reversal -> skid
    skidDecel: 34,
    airAccel: 9,
    airMinControlSpeed: 2.5, // air steering speed cap when jumping from low speed
    turnSharpness: 14, // visual facing damping

    gravity: 26,
    fallGravityMultiplier: 1.2,
    // Phase 4: there is no standalone jump. Space is the hold-to-traverse parkour key
    // (vault / mantle / running wall climb).
    coyoteTime: 0.12, // grace time off a ledge before a slide counts as airborne
    maxFallSpeed: 45,

    // --- Phase 2: crouch & slide ---------------------------------------------
    // Collision heights come from the retargeted clips' real body height on this
    // rig: Crouched Walking reaches 1.48 m (a stooped sneak), Running Slide's hold
    // pose 0.63-0.73 m. Crouch tunnels therefore need >= 1.55 m clearance.
    crouchHeight: 1.5,
    slideHeight: 0.9,
    crouchSpeed: 1.15, // Crouched Walking's natural speed on this rig: 1.00 m/s
    crouchAccel: 10,
    slideMinSpeed: 5.3, // must be sprinting (run 4.5 is too slow)
    slideBoost: 0.5, // small push on entry; capped by slideMaxSpeed
    slideMaxSpeed: 7.4,
    slideFriction: 3.2, // m/s² while sliding (~0.33 g kinetic friction)
    slideExitSpeed: 2.4,
    slideMaxTime: 1.6,
    slideTurnRate: 1.1, // rad/s of steering while sliding
    slideForcedSpeed: 1.6, // minimum speed while stuck under an obstacle too low to crouch
    walkStateMax: 2.0, // below this ground speed the state reads WALK
    landStateImpact: 6.5, // fall speed that counts as a LAND state
    landStateTime: 0.2,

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
    crouchPivotHeight: 1.15,
    slidePivotHeight: 0.8,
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
