import * as THREE from 'three';

// Bake-time analysis of traversal clips (vault / mantle / running wall climb).
//
// Input: joint positions per baked frame in rig space (meters, +Z = the clip's travel
// direction, y = 0 = the floor the clip was authored on), measured on the *player rig*
// after retargeting, so contact heights reflect this character's proportions.
//
// Output:
//   root  per-frame root positions. The clip plays in place relative to this root and
//         the parkour controller moves the character along it (warped to the obstacle).
//         XZ = smoothed hips path; Y = 0 for vaults (the jump arc stays in the pose),
//         lowest foot sole (monotone) for mantles / wall climbs, so the root ends on the top.
//   meta  measurements used to match a clip to an obstacle (see per-kind docs).

const FPS = 30;
const FEET = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'];
const PALM = 0.035; // wrist bone height above the surface the palm rests on
const CONTACT = 0.045;
const PLANT_SPEED = 1.3; // m/s: a hand moving slower than this (above knee height) is planted // a foot sole within this height counts as on the floor
// Joints that must stay out of a wall below a ledge (feet/shins are allowed a little
// overlap: wall-climb clips press the toes "into" the wall).
const BODY = ['Hips', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg'];

function smooth(values, radius) {
  const n = values.length;
  return values.map((_, i) => {
    let s = 0;
    let c = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = Math.min(n - 1, Math.max(0, i + k));
      s += values[j];
      c++;
    }
    return s / c;
  });
}

function makeHelpers({ joints, restFootY }) {
  const n = joints.Hips.length;
  const J = (name, f) => joints[name][Math.min(n - 1, Math.max(0, f))];
  const sole = (f) => {
    let m = Infinity;
    for (const b of FEET) if (joints[b]) m = Math.min(m, J(b, f).y - (restFootY[b] ?? 0));
    return m;
  };
  const handMid = (f) => J('LeftHand', f).clone().add(J('RightHand', f)).multiplyScalar(0.5);
  const hipsX = smooth(joints.Hips.map((p) => p.x), 4);
  const hipsZ = smooth(joints.Hips.map((p) => p.z), 4);
  return { n, J, sole, handMid, hipsX, hipsZ };
}

/** Longest run of consecutive frames satisfying pred: [first, last] or null. */
function longestRun(n, pred, from = 0, to = n - 1) {
  let best = null;
  let start = -1;
  for (let f = from; f <= to + 1; f++) {
    const ok = f <= to && pred(f);
    if (ok && start < 0) start = f;
    if (!ok && start >= 0) {
      if (!best || f - 1 - start > best[1] - best[0]) best = [start, f - 1];
      start = -1;
    }
  }
  return best;
}

/** Wall plane in front of a hanging/climbing body: grip + fingers, pushed out if the torso would be inside. */
function edgePlane(h, grip, top, frames) {
  let edge = grip.z + 0.03;
  for (const f of frames) {
    for (const j of BODY) {
      const p = h.J(j, f);
      if (p.y < top - 0.05) edge = Math.max(edge, p.z + 0.04);
    }
  }
  return edge;
}

function vault(h, data) {
  const { n, J, sole } = h;
  // Airborne phase = longest stretch with both feet off the floor.
  const air = longestRun(n, (f) => sole(f) > CONTACT + 0.02);
  if (!air) throw new Error('vault clip: no airborne phase found');
  const takeoff = Math.max(0, air[0] - 1);
  const landing = Math.min(n - 1, air[1] + 1);

  // Hand plant: a hand that stays still above knee height around the airborne phase.
  const handSpeed = (name, f) => J(name, f + 1).distanceTo(J(name, f)) * FPS;
  let plant = null;
  for (const hand of ['LeftHand', 'RightHand']) {
    // Vault plants are brief (2-4 frames at 30 fps) — the body keeps moving over the hand.
    const run = longestRun(n - 1, (f) => J(hand, f).y > 0.3 && handSpeed(hand, f) < PLANT_SPEED, Math.max(0, takeoff - 6), landing);
    if (run && run[1] - run[0] >= 1 && (!plant || run[1] - run[0] > plant.run[1] - plant.run[0])) plant = { hand, run };
  }
  let contact; // the point that has to sit on the obstacle top (clip space)
  let height; // obstacle height the clip was authored for (null: no hand contact)
  let contactFrames;
  if (plant) {
    const pts = [];
    for (let f = plant.run[0]; f <= plant.run[1]; f++) pts.push(J(plant.hand, f));
    // Both hands planted together (two-hand vault): use their midpoint.
    const other = plant.hand === 'LeftHand' ? 'RightHand' : 'LeftHand';
    const mid = Math.round((plant.run[0] + plant.run[1]) / 2);
    const both = Math.abs(J(other, mid).y - J(plant.hand, mid).y) < 0.06 && handSpeed(other, mid) < PLANT_SPEED;
    if (both) for (let f = plant.run[0]; f <= plant.run[1]; f++) pts.push(J(other, f));
    contact = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    height = contact.y - PALM;
    contactFrames = plant.run;
  } else {
    // Dive / no-hands vault: the obstacle sits under the highest point of the arc.
    let peak = air[0];
    for (let f = air[0]; f <= air[1]; f++) if (J('Hips', f).y > J('Hips', peak).y) peak = f;
    contact = J('Hips', peak).clone();
    contactFrames = [peak, peak];
    height = null;
  }
  // Lowest body point passing over +-0.2 m around the contact point (hands excluded):
  // the tallest obstacle the clip clears there without raising the body.
  let clearance = Infinity;
  for (let f = takeoff; f <= landing; f++) {
    for (const j in data.joints) {
      if (/Hand|ForeArm/.test(j)) continue;
      const p = J(j, f);
      if (Math.abs(p.z - contact.z) < 0.3) clearance = Math.min(clearance, p.y);
    }
  }

  // Floor contact: on this rig (large head) Mixamo rolls would push the head through the
  // floor. Lift the pose just enough that the lowest body point rests on the floor —
  // exactly that much per frame (it is continuous already), so planted feet stay down.
  const lowest = [];
  for (let f = 0; f < n; f++) {
    let lo = Math.min(data.topHeights[f], sole(f)); // feet: sole height, not the ankle bone
    for (const j in data.joints) if (!FEET.includes(j)) lo = Math.min(lo, J(j, f).y);
    lowest.push(lo);
  }
  const need = lowest.map((lo) => Math.max(0, -0.01 - lo));
  const lift = smooth(need, 1).map((y, f) => Math.max(y, need[f]));
  const lifted = lift.some((y) => y > 0.005);

  // Root: smoothed hips XZ, floor height constant (the arc stays in the pose).
  const root = [];
  for (let f = 0; f < n; f++) root.push(new THREE.Vector3(h.hipsX[f], 0, h.hipsZ[f]));
  const speed = (f) => (root[Math.min(n - 1, f + 1)].z - root[f].z) * FPS;
  // Approach speed: just before takeoff. Start where the clip is already moving at
  // that pace (Low Vault starts from a standstill and walks in).
  const pre = [];
  for (let f = Math.max(0, takeoff - 12); f < Math.max(1, takeoff - 1); f++) pre.push(speed(f));
  const approachSpeed = pre.sort((a, b) => a - b)[Math.floor(pre.length / 2)] || speed(0);
  let start = 0;
  while (start < takeoff - 6 && speed(start) < 0.75 * approachSpeed) start++;
  // End: shortly after the body is upright again (rolls and crouched landings recover).
  const tops = data.topHeights;
  let upright = landing;
  while (upright < n - 1 && tops[upright] < 1.5) upright++;
  let end = Math.min(n - 1, Math.max(landing + 8, upright + 5));
  // ...and before it comes to a stop (Low Vault ends standing still).
  while (end > landing + 4 && speed(end - 1) < 0.25 * approachSpeed) end--;
  const exitSpeed = (root[end].z - root[Math.max(0, end - 5)].z) * (FPS / 5);


  return {
    root,
    lift: lifted ? lift : null,
    meta: {
      kind: 'vault',
      maxLift: lifted ? Math.max(...lift) : 0,
      start: start / FPS,
      end: end / FPS,
      takeoff: takeoff / FPS,
      landing: landing / FPS,
      contactStart: contactFrames[0] / FPS,
      contactEnd: contactFrames[1] / FPS,
      contact: { x: contact.x, y: contact.y, z: contact.z },
      handContact: !!plant,
      height, // authored obstacle height (m) or null
      clearance, // body clearance over the obstacle (m)
      approachSpeed,
      exitSpeed,
      startRootZ: root[start].z,
      sole: Array.from({ length: n }, (_, f) => sole(f)),
    },
  };
}

/** Lowest sole, forced non-decreasing and capped at `cap`: the root climbs with the feet. */
function climbingRootY(h, from, cap) {
  const ys = [];
  let m = -Infinity;
  for (let f = 0; f < h.n; f++) {
    const s = Math.max(0, Math.min(cap, h.sole(f)));
    if (f >= from) m = Math.max(m, s);
    ys.push(f >= from ? m : s);
  }
  return smooth(ys, 3).map((y, f) => (f === h.n - 1 ? Math.min(cap, ys[f]) : Math.min(cap, y)));
}

function ledge(h, data, kind) {
  const { n, J, sole, handMid } = h;
  // Grip: hands on the ledge. A mantle starts gripping; the wall climb grips after
  // running up the wall (first frame of the hand plateau, hands then push up further).
  let gripFrame = 0;
  if (kind === 'wallClimb') {
    const ys = [];
    for (let f = 0; f < n; f++) ys.push(handMid(f).y);
    gripFrame = ys.findIndex((y) => y > Math.max(...ys) - 0.025);
    for (let f = 1; f < n - 1; f++) {
      if (ys[f] > 1.5 && Math.abs(ys[f + 1] - ys[f]) < 0.004) { gripFrame = f; break; }
    }
  }
  const grip = handMid(gripFrame);
  // Ledge top the clip ends on (mantle / wall climb end standing or crouched on it).
  const top = sole(n - 1);
  const gripDrop = top - grip.y; // ledge top above the wrists

  const frames = [];
  const lastCheck = n - 1;
  for (let f = kind === 'wallClimb' ? gripFrame : 0; f <= lastCheck; f++) frames.push(f);
  const edge = edgePlane(h, grip, top ?? grip.y + 0.15, frames);

  // Wall foot plant (wall climb): first foot well above the floor that stops moving forward.
  let wallFrame = null;
  if (kind === 'wallClimb') {
    for (let f = 2; f < gripFrame; f++) {
      const lf = J('LeftToeBase', f), rf = J('RightToeBase', f);
      const foot = lf.y > rf.y ? lf : rf;
      const prev = lf.y > rf.y ? J('LeftToeBase', f - 1) : J('RightToeBase', f - 1);
      if (foot.y > 0.25 && foot.z - prev.z < 0.015) { wallFrame = f; break; }
    }
    if (wallFrame === null) wallFrame = Math.max(1, gripFrame - 6);
  }

  const rootY = climbingRootY(h, kind === 'wallClimb' ? wallFrame : 0, top);
  const root = [];
  for (let f = 0; f < n; f++) {
    root.push(new THREE.Vector3(h.hipsX[f], rootY[f], h.hipsZ[f]));
  }
  // End: shortly after the feet reach the top (the standing-still tail is left to the
  // exit crossfade).
  let endFrame = n - 1;
  {
    let f = Math.max(gripFrame, kind === 'wallClimb' ? wallFrame : 0);
    while (f < n - 1 && (sole(f) < top - 0.03 || h.hipsZ[f] < edge + 0.06)) f++; // on the top, body past the edge
    endFrame = Math.min(n - 1, f + 4);
  }
  const approachSpeed = kind === 'wallClimb' ? (root[Math.min(n - 1, 8)].z - root[0].z) * (FPS / 8) : 0;
  return {
    root,
    meta: {
      kind,
      start: 0,
      end: endFrame / FPS,
      gripFrame,
      grip: { x: grip.x, y: grip.y, z: grip.z },
      edge, // wall plane (clip z) below the ledge
      top, // ledge top height in the clip (m), for clips that end on it
      gripDrop,
      soleAtGrip: sole(gripFrame),
      startSole: sole(0),
      wallFrame,
      approachSpeed,
      sole: Array.from({ length: n }, (_, f) => sole(f)),
    },
  };
}

/**
 * Swing ("Run And Swing"): run in, jump, catch an overhead bar with both hands, swing
 * the legs through under it, let go and land on the far side at the take-off height.
 * Root: smoothed hips XZ, y = 0 (the arc stays in the pose, as for vaults).
 * meta:
 *   grip      both hands on the bar (clip space, mean over the hang) — the anchor
 *   takeoff   last frame the feet touch the floor before the hang
 *   catchT    first frame of the hang (hands on the bar)
 *   release   last frame of the hang
 *   landing   first frame the feet touch the floor again
 *   gapStart / gapEnd  clip z range the feet are off the floor (no floor allowed
 *             above the take-off height in between: validated per frame)
 */
function swing(h, data) {
  const { n, J, sole, handMid } = h;
  const handSpeed = (f) => handMid(Math.min(n - 1, f + 1)).distanceTo(handMid(f)) * FPS;
  // Hang = longest run of frames with both hands above the standing head and (almost) still.
  const head = data.topHeights[0];
  const hang = longestRun(n - 1, (f) => handMid(f).y > head && handSpeed(f) < 0.9);
  if (!hang || hang[1] - hang[0] < 6) throw new Error('swing clip: no hang on a bar found');
  const pts = [];
  for (let f = hang[0]; f <= hang[1]; f++) pts.push(handMid(f));
  const grip = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
  grip.y = Math.max(...pts.map((p) => p.y)); // bar top: the highest the hands sit on it
  let takeoff = hang[0];
  while (takeoff > 0 && sole(takeoff) > CONTACT + 0.02) takeoff--;
  let landing = hang[1];
  while (landing < n - 1 && sole(landing) > CONTACT + 0.02) landing++;
  const root = [];
  for (let f = 0; f < n; f++) root.push(new THREE.Vector3(h.hipsX[f], 0, h.hipsZ[f]));
  const speed = (f) => (root[Math.min(n - 1, f + 1)].z - root[f].z) * FPS;
  const pre = [];
  for (let f = Math.max(0, takeoff - 10); f < Math.max(1, takeoff - 1); f++) pre.push(speed(f));
  const approachSpeed = pre.sort((a, b) => a - b)[Math.floor(pre.length / 2)] || speed(0);
  let start = 0;
  while (start < takeoff - 6 && speed(start) < 0.75 * approachSpeed) start++;
  const tops = data.topHeights;
  let upright = landing;
  while (upright < n - 1 && tops[upright] < 1.5) upright++;
  const end = Math.min(n - 1, Math.max(landing + 6, upright + 3));
  const exitSpeed = (root[end].z - root[Math.max(0, end - 5)].z) * (FPS / 5);
  const footZ = (f) => Math.min(...FEET.filter((b) => data.joints[b]).map((b) => J(b, f).z));
  const footZmax = (f) => Math.max(...FEET.filter((b) => data.joints[b]).map((b) => J(b, f).z));
  // Lowest body point while hanging (how far below the bar the swing reaches).
  let lowest = Infinity;
  for (let f = hang[0]; f <= hang[1]; f++) lowest = Math.min(lowest, sole(f));
  return {
    root,
    meta: {
      kind: 'swing',
      start: start / FPS,
      end: end / FPS,
      takeoff: takeoff / FPS,
      catchT: hang[0] / FPS,
      release: hang[1] / FPS,
      landing: landing / FPS,
      grip: { x: grip.x, y: grip.y, z: grip.z },
      gapStart: footZmax(takeoff),
      gapEnd: footZ(landing),
      lowest,
      approachSpeed,
      exitSpeed,
      startRootZ: root[start].z,
      sole: Array.from({ length: n }, (_, f) => sole(f)),
    },
  };
}

/** extractRoot callback for bakeClip: { root, meta } for a traversal clip of `kind`. */
export function analyzeTraversal(kind, data) {
  const h = makeHelpers(data);
  if (kind === 'vault') return vault(h, data);
  if (kind === 'swing') return swing(h, data);
  return ledge(h, data, kind);
}
