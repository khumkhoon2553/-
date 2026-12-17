// Phase 6 — UZI weapon configuration. Every weapon number lives here: stats, how the
// model is mounted in the hand, the procedural holding poses, the aim camera and the
// effects. Game mechanics are fictional (arcade values, not real-world data).
//
// Model: assets/models/uzi.glb (Tripo, read-only). Measured in its own scene space:
// 0.98 x 0.78 x 0.26 units, barrel along -X (muzzle at x = -0.49), up +Y, grip +
// magazine hanging down to y = 0 around x = 0.15. The file carries a 9-joint auto-rig
// whose skin is the identity, so it is rendered as a plain mesh (same geometry and
// original material / textures; the file itself is never modified).

export const WEAPON = {
  model: {
    url: `${import.meta.env?.BASE_URL ?? "/"}models/uzi.glb`,
    length: 0.44, // in-game length (m); the model is scaled uniformly to this
    // Points in model scene units.
    grip: [0.15, 0.3, -0.03], // palm centre on the pistol grip
    muzzle: [-0.49, 0.57, -0.03], // bore exit
    support: [-0.17, 0.36, -0.03], // under the front of the receiver (left hand)
    magazineBase: [0.12, 0.02, -0.03], // bottom of the magazine (reload)
    forward: [-1, 0, 0], // barrel direction
    up: [0, 1, 0],
  },

  // Mount in the right hand. The hand frame comes from the finger bones (wrist ->
  // middle knuckle = barrel, index -> pinky knuckle line = down the grip); these values
  // fine-tune it. Offsets in metres along the hand frame, rotations in degrees.
  attach: {
    bone: 'RightHand',
    along: 0.072, // from the wrist toward the knuckles
    palm: 0.03, // out of the palm (the gun sits against it)
    up: 0.005, // toward the thumb / index side
    pitch: -4, // + muzzle up relative to the fingers
    yaw: 3, // + muzzle toward the thumb side
    roll: 0,
    fallback: { position: [-0.25, 1.0, 0.3] }, // no hand bone (fallback mannequin): rig space
  },

  stats: {
    magazine: 32,
    reserve: 128,
    maxReserve: 224,
    fireInterval: 0.09, // s between rounds (automatic while held)
    reloadTime: 1.7,
    autoReload: true, // pulling the trigger on an empty magazine starts a reload
    range: 120,
    damage: 12, // for the Phase 7 combat system (no health system yet)
    spreadHip: 2.6, // degrees (cone half-angle)
    spreadAim: 0.7,
    spreadMove: 1.2, // added at full movement speed
    spreadPerShot: 0.35, // bloom per round, decays
    spreadMaxBloom: 2.0,
    bloomRecovery: 6, // deg/s
    raiseTime: 0.14, // hip fire: gun comes up before the first round
    hipHold: 0.45, // s the gun stays raised after the last hip-fire round
  },

  recoil: {
    cameraPitch: 0.009, // rad per round, recovers
    cameraYaw: 0.004, // random +-
    climb: 0.25, // share of the pitch kick that stays (muzzle climb)
    recovery: 14,
    kickBack: 0.035, // m the gun moves back along the barrel
    kickPitch: 5, // deg muzzle flip
    kickRecovery: 22,
  },

  // Procedural holding poses (metres / degrees, relative to the right shoulder joint
  // and the body frame: forward, left, down). The arm reaches them with two-bone IK.
  poses: {
    aim: { reach: 0.42, left: 0.1, down: 0.03 },
    carry: { forward: 0.3, left: 0.13, down: 0.34, pitch: -28, yaw: 10, roll: 0 },
    coverHold: { forward: 0.25, left: 0.05, down: 0.17, pitch: 60, yaw: -8, roll: 0 },
    reload: { forward: 0.3, left: 0.16, down: 0.24, pitch: -8, yaw: 18, roll: 55 },
    poleDown: 0.35, // elbow hint
    poleOut: 0.3,
    poleBack: 0.15,
    spinePitchShare: 0.55, // share of the aim pitch taken by the spine
    spineYawMax: 50, // deg the spine twists toward the aim (rest: body facing)
    fade: { traversal: 0.1, back: 0.25, aim: 0.12, reload: 0.15 },
  },

  aimCamera: {
    distance: 1.55,
    shoulder: 0.72, // right-shoulder offset (clears the large hood)
    pivotRaise: 0.06,
    fov: 47,
    rate: 12, // blend speed (1/s)
  },

  movement: {
    aimSpeed: 2.4, // max ground speed while aiming (no sprint)
    strafeMax: 45, // deg the body may turn from the aim toward the move direction
    facingRate: 18,
  },

  effects: {
    flashTime: 0.05,
    flashSize: 0.32,
    flashLight: 5,
    tracerTime: 0.06,
    tracerEvery: 2, // every Nth round draws a tracer
    impactTime: 0.14,
    decalTime: 6,
    maxDecals: 40,
  },
};
