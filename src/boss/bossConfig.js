// Final boss encounter tuning (all boss numbers live here).
//
// Arena: Section C, L0 floor under the open central void (see world/city/SectionC.js).
// Coordinates are world metres; the route runs toward -z, the arena entrance is at
// z = -170, the void floor spans x -13..13, z -204..-182.

const BASE = import.meta.env?.BASE_URL ?? '/';

export const BOSS = {
  name: 'THE TAG KING', // invented name
  modelUrl: `${BASE}models/ENEMYBOSS.glb`, // original asset, read-only
  gunUrl: `${BASE}models/ENIMYBOSSGUN.glb`, // original asset, read-only (heavy: loaded in the background)
  height: 2.4, // m (player 1.8)

  // Clips from assets/animations baked onto the boss rig (same Mixamo skeleton names).
  clips: ['idle', 'walk', 'run', 'crouchIdle', 'standToCrouch', 'crouchToStand', 'land', 'fall'],

  spawn: { pos: [2, 0, -199], facing: 0 }, // kneeling at the back of the arena, facing the entrance
  // Encounter starts when the player is inside this box (x0, y0, z0, x1, y1, z1): the void floor.
  trigger: [-13, -0.5, -204, 13, 3.5, -182.5],
  // The boss stays on the open void floor (centre clamped to this rect, x0, z0, x1, z1);
  // it never enters the climb blocks, stairs or pillar rows at the edges.
  leash: [-8.4, -203.4, 12.4, -188],
  retryCheckpoint: 'C1', // player restart point (arena entrance)

  health: 450,
  headMultiplier: 1.5,
  body: { radius: 0.55, height: 2.3 }, // movement body (CollisionWorld) and player push-out
  hitbox: { bodyPad: 0.34, headRadius: 0.27 },

  introTime: 2.6, // s: rise from kneeling + roar (invulnerable)
  turnRate: 4.4, // rad/s (3.2 -> 4.4: snappier facing)
  walkSpeed: 2.2, // m/s (1.5 -> 1.9 -> 2.2)
  runSpeed: 4.9, // 4.0 -> 4.6 -> 4.9
  runBeyond: 10, // m: run when farther than this (15 -> 12 -> 10)
  keepRange: [6, 12], // preferred distance band for the burst; strafes inside it
  minMoveTime: 0.65, // s of movement between attacks (1.1 -> 0.8 -> 0.65; still no back-to-back attacks)
  strafe: { speed: 2.0, switchTime: [1.2, 2.4] }, // circles the player inside keepRange instead of standing idle
  // Pressure phases by health fraction: movement speed / minMoveTime / recovery scale.
  phases: [
    { below: 1.0, speed: 1.0, move: 1.0, recovery: 1.0 },
    { below: 0.5, speed: 1.12, move: 0.85, recovery: 0.85 }, // enraged
    { below: 0.25, speed: 1.22, move: 0.7, recovery: 0.75 }, // frenzy
  ],
  // Attack choice: weighted random among the attacks valid at the current range, never
  // the same variant three times in a row. Weights per phase index.
  weights: {
    snap: [3, 3, 3], // fast attack
    burst: [4, 3, 2],
    heavy: [0, 2, 3], // heavy attack (from the enraged phase on)
    slam: [4, 4, 4], // area attack (close)
    stomp: [3, 3, 4], // short-range attack (very close)
    roar: [2, 3, 4], // heavy charged attack (long telegraph)
  },
  // Chasing gunfire: during a burst the locked aim turns toward the player at a limited
  // rate (sprinting sideways or cover still escapes it) and the boss walks forward.
  // Long bursts can hit again every `rehit` seconds (each segment = one attack id).
  chase: { trackDeg: 26, walk: 1.1, rehit: 0.55 },
  // Roar: long charge (glow + big ring + rising roar + HUD warning), then a blast that hits
  // everything within `radius` that the boss can see. Dodge: get out of the ring, or put
  // cover / a wall between you and the boss (cover F works). Then a long recovery.
  roar: { range: 12, radius: 9, prep: 2.4, damage: 40, recovery: 2.0, cooldown: 9, maxHeight: 2.5 },
  stuck: { checkTime: 0.7, minRatio: 0.3, sidestepTime: 1.0 },

  burst: {
    range: 26,
    prep: 1.15, // s of laser tracking (telegraph)
    lock: 0.5, // s at the end of prep: laser stops tracking and blinks (dodge window)
    shots: 10, // 6 -> 10 (longer sustained fire)
    interval: 0.1,
    spreadDeg: 1.2,
    damage: 18, // applied at most once per burst (one attack = one hit)
    recovery: 1.0, // 1.2 -> 1.0
    enrage: { prep: 0.95, shots: 14 }, // below 50% health (8 -> 14)
    // Variants (same laser telegraph; lock = blinking dodge window before firing).
    snap: { prep: 0.75, lock: 0.35, shots: 3, interval: 0.08, damage: 12, recovery: 0.8, range: 22 }, // fast attack
    heavy: { prep: 1.35, lock: 0.55, shots: 22, interval: 0.085, damage: 18, recovery: 1.4, range: 30 }, // heavy attack: ~1.9 s of chasing fire
  },
  slam: {
    range: 4.6, // m: used when the player is this close
    radius: 4.4, // m: damage radius (shown by the ground ring)
    prep: 1.2, // s: ring fills; leave the circle to evade
    damage: 28,
    maxHeight: 1.2, // m above the boss's floor: higher players are not hit
    recovery: 1.2, // 1.4 -> 1.2
    cooldown: 3.2, // 4 -> 3.2
    // Short-range stomp: smaller ring, faster wind-up (still readable: ring + crouch).
    stomp: { range: 2.8, radius: 3.0, prep: 0.75, damage: 16, recovery: 0.9, cooldown: 2.4 },
  },
  stagger: { damage: 90, window: 2.5, time: 0.8, cooldown: 4 }, // hit reaction on burst damage

  // Ammo stations on the arena floor (outside the boss's leash): walk into them.
  ammo: { points: [[10.5, -207.5], [-10.5, -178.8]], amount: 64, cooldown: 12, radius: 1.0 },

  gun: {
    // Gun-space anchors of ENIMYBOSSGUN.glb (+Z barrel, +Y up; measured by slicing the mesh).
    grip: [-0.03, 0.14, -0.29],
    muzzle: [-0.045, 0.265, 0.5],
    length: 1.25, // m in game (source mesh is 1.0 long)
  },
};

export const PLAYER_HEALTH = {
  max: 100,
  invulnerable: 0.4, // s after any hit
  retryDelay: 1.2, // s before Enter restarts the encounter
  autoRetry: 6, // s: restart automatically if Enter is not pressed
};
