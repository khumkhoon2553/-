import * as THREE from 'three';
import { canonicalBoneName } from '../character/Rig.js';

// Bakes Mixamo clips (authored on Mixamo's default skeleton) onto the player rig.
//
// Both skeletons are T-posed, face +Z, Y up, left on +X. For every bone the
// rotation *relative to its own rest orientation* is transferred in a shared
// (character) space:
//     D(t)        = Wsrc(t) * WsrcRest^-1
//     Wtgt(t)     = D(t) * WtgtRest
//     localTgt(t) = WtgtParent(t)^-1 * Wtgt(t)
// This is independent of each rig's bone-local axes, so it corrects the player
// rig's differently-rolled right-arm bones. Hips translation is scaled by the
// hips-height ratio (leg-length ratio) and converted from cm to rig meters.

export const BAKE_FPS = 30;
const FOOT_BONES = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'];
/** Joints recorded (rig space, per baked frame) for traversal clips: analysis + collision checks. */
export const TRACE_JOINTS = [
  'Hips', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
];

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);

/** Rest data + sampling for a skeleton loaded from an animation FBX. */
export class SourceSkeleton {
  constructor(root) {
    this.root = root;
    root.updateMatrixWorld(true);
    this.bones = new Map();
    root.traverse((o) => {
      if (o.isBone) this.bones.set(canonicalBoneName(o.name), o);
    });
    const rootInv = root.matrixWorld.clone().invert();
    const rootQInv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.rootInv = rootInv;
    this.rootQInv = rootQInv;
    this.restLocal = new Map();
    this.restWorldQInv = new Map();
    this.restPos = new Map();
    for (const [name, b] of this.bones) {
      this.restLocal.set(name, { q: b.quaternion.clone(), p: b.position.clone() });
      this.restWorldQInv.set(name, rootQInv.clone().multiply(b.getWorldQuaternion(_q)).invert());
      this.restPos.set(name, b.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv));
    }
    this.hipsHeight = this.restPos.get('Hips').y;
    this.mixer = new THREE.AnimationMixer(root);
  }

  /** Pose the skeleton at time t of clip. */
  sample(clip, t) {
    const action = this.mixer.clipAction(clip);
    // reset() each time: a finished LoopOnce action pauses itself and would stop following t.
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    action.time = Math.min(t, clip.duration);
    this.mixer.update(0);
    this.root.updateMatrixWorld(true);
  }

  worldQ(name, out) {
    return out.copy(this.rootQInv).multiply(this.bones.get(name).getWorldQuaternion(_q2));
  }

  worldPos(name, out) {
    return this.bones.get(name).getWorldPosition(out).applyMatrix4(this.rootInv);
  }

  reset() {
    this.mixer.stopAllAction();
    for (const [name, b] of this.bones) {
      const r = this.restLocal.get(name);
      b.quaternion.copy(r.q);
      b.position.copy(r.p);
    }
    this.root.updateMatrixWorld(true);
  }

  /** Per-frame foot heights and hips height (source units) for segment detection. */
  analyze(clip) {
    const frames = Math.round(clip.duration * BAKE_FPS) + 1;
    const out = { footMin: [], hipsY: [] };
    for (let i = 0; i < frames; i++) {
      this.sample(clip, i / BAKE_FPS);
      let m = Infinity;
      for (const n of FOOT_BONES) if (this.bones.has(n)) m = Math.min(m, this.worldPos(n, _v).y);
      out.footMin.push(m);
      out.hipsY.push(this.worldPos('Hips', _v).y);
    }
    this.reset();
    return out;
  }
}

/** Rest data for the player rig, in rig space (character frame, meters). */
export class TargetSkeleton {
  constructor(rig) {
    this.rig = rig;
    this.order = [...rig.bones.keys()]; // traversal order: parents before children
    this.info = new Map();
    const frameInv = rig.frame.matrixWorld.clone().invert();
    for (const name of this.order) {
      const bone = rig.bones.get(name);
      const rest = rig.rest.get(name);
      const parentName = bone.parent?.isBone ? canonicalBoneName(bone.parent.name) : null;
      this.info.set(name, {
        bone,
        trackName: bone.name,
        parentName,
        restWorldQ: rest.parentQ.clone().multiply(rest.local),
        restLocalQ: rest.local.clone(),
        restLocalP: bone.position.clone(),
        restLocalS: bone.scale.clone(),
        // Static rig-space matrix of a non-bone parent (only the Hips' Armature parent).
        staticParent: parentName ? null : frameInv.clone().multiply(bone.parent.matrixWorld),
        staticParentQ: parentName ? null : rest.parentQ.clone(),
      });
    }
    this.hipsHeight = rig.rest.get('Hips').position.y;
    // Highest point of the character (ears/hat) expressed in the Head bone's rest frame,
    // so per-frame "top of head" follows head tilt. Bounds come from the skinned rest pose.
    rig.frame.updateWorldMatrix(true, true);
    const top = new THREE.Box3().setFromObject(rig.frame).applyMatrix4(frameInv).max.y;
    const headRest = rig.rest.get('Head');
    this.restTopY = top;
    // Point (not vector): FK matrices include the model's normalization scale.
    const headRigInv = frameInv.clone().multiply(rig.bones.get('Head').matrixWorld).invert();
    this.headTopLocal = new THREE.Vector3(headRest.position.x, top, headRest.position.z).applyMatrix4(headRigInv);
    this.restFootY = {};
    for (const n of FOOT_BONES) this.restFootY[n] = rig.rest.get(n)?.position.y ?? 0;
  }
}

function frameTimes(start, end) {
  const n = Math.max(1, Math.round((end - start) * BAKE_FPS));
  const times = [];
  for (let i = 0; i <= n; i++) times.push(Math.min(end, start + i / BAKE_FPS));
  return times;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Bake `clip` from `src` onto `tgt`.
 * opts: name, start, end (seconds in source clip), loop,
 *       inPlace     remove XZ travel (linear detrend + centering; locomotion loops),
 *       lockXZ      pin hips XZ over the origin every frame (slides: physics moves the body),
 *       anchorFeet  'start' | 'mean': shift so the ankles' midpoint sits on the origin
 *                   (crouch/stand clips keep the hips' natural shift over the feet),
 *       removeRise  drop upward hips motion (physics does the jumping),
 *       groundAlign true: lowest foot/toe over the clip rests at its rest-pose height;
 *                   'ends': same, using only the first/last frames.
 *       extractRoot (traversal clips) fn({ joints, topHeights, restFootY, n }) -> Vector3[]:
 *                   per-frame root positions (rig space) removed from the hips track, so the
 *                   clip plays in place and the game moves the character along the root.
 *                   `joints` (TRACE_JOINTS, positions before root removal) are returned too.
 * Returns { clip, duration, loop, naturalSpeed, phaseOffset, stride, groundOffset,
 *           yawCorrection, topHeights (rig-space top-of-head height per baked frame) }.
 */
export function bakeClip(src, clip, tgt, opts = {}) {
  const start = opts.start ?? 0;
  const end = opts.end ?? clip.duration;
  const loop = !!opts.loop;
  // For loops, sample [start, end) and close the loop with a copy of the first frame.
  const times = frameTimes(start, end);
  const sampleCount = loop ? times.length - 1 : times.length;
  const scale = tgt.hipsHeight / src.hipsHeight; // source units -> rig meters, leg-length matched

  const quats = new Map(tgt.order.map((n) => [n, []]));
  const hipsDelta = [];
  const hipsRest = src.restPos.get('Hips');
  const world = new Map();
  const yawSum = new THREE.Vector2();
  const srcFeet = [];
  const frameYaw = new THREE.Vector2();
  const torsoYawPerFrame = [];

  for (let f = 0; f < sampleCount; f++) {
    src.sample(clip, times[f]);
    world.clear();
    for (const name of tgt.order) {
      const t = tgt.info.get(name);
      const parentW = t.parentName ? world.get(t.parentName) : t.staticParentQ;
      const w = new THREE.Quaternion();
      if (src.bones.has(name)) {
        src.worldQ(name, w).multiply(src.restWorldQInv.get(name)).multiply(t.restWorldQ);
      } else {
        w.copy(parentW).multiply(t.restLocalQ);
      }
      world.set(name, w);
      const local = _q.copy(parentW).invert().multiply(w);
      const arr = quats.get(name);
      const prev = arr.length ? arr[arr.length - 1] : null;
      if (prev && prev.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w); // keep keys continuous
      arr.push(local.clone());
    }
    hipsDelta.push(src.worldPos('Hips', new THREE.Vector3()).sub(hipsRest).multiplyScalar(scale));
    // Torso facing this frame: average of pelvis and shoulder-line yaw (unit vectors).
    for (const [l, r] of [['LeftUpLeg', 'RightUpLeg'], ['LeftShoulder', 'RightShoulder']]) {
      if (!src.bones.has(l) || !src.bones.has(r)) continue;
      const lat = src.worldPos(l, new THREE.Vector3()).sub(src.worldPos(r, _v));
      const yaw = Math.atan2(-lat.z, lat.x); // 0 = facing +Z, + = rotated about +Y
      yawSum.x += Math.cos(yaw);
      yawSum.y += Math.sin(yaw);
      frameYaw.x += Math.cos(yaw);
      frameYaw.y += Math.sin(yaw);
    }
    torsoYawPerFrame.push(Math.atan2(frameYaw.y, frameYaw.x));
    frameYaw.set(0, 0);
    srcFeet.push(FOOT_BONES.map((b) => (src.bones.has(b) ? src.worldPos(b, new THREE.Vector3()) : null)));
  }
  src.reset();

  // --- Facing normalization ----------------------------------------------------
  // Mixamo's standing/air clips use an angled stance (pelvis ~-43°, shoulders ~-20..-34°)
  // which would make the character idle/fly turned away from its movement direction.
  // Rotate the whole clip about the vertical axis so the average torso faces +Z;
  // the authored stance is kept, only re-aimed. Locomotion loops average ~0°.
  //
  // faceForward: 'travel' instead aims the direction of *movement* at +Z — for clips
  // that travel with a side-on torso (sneak walk, baseball slide), where aiming the
  // torso would make the legs run diagonally. Travel = root motion if the source has
  // it, otherwise the reverse of the planted foot's motion (in-place loops).
  let yawCorrection = 0;
  let travelYaw = null;
  {
    const root = hipsDelta[hipsDelta.length - 1].clone().sub(hipsDelta[0]);
    root.y = 0;
    if (root.length() > 0.3) {
      travelYaw = Math.atan2(root.x, root.z);
    } else if (srcFeet.length > 2) {
      const sum = new THREE.Vector3();
      for (let f = 0; f < srcFeet.length - 1; f++) {
        let bi = -1, bh = Infinity;
        FOOT_BONES.forEach((b, i) => {
          if (!srcFeet[f][i]) return;
          const h = srcFeet[f][i].y - src.restPos.get(b).y;
          if (h < bh) { bh = h; bi = i; }
        });
        if (bi < 0 || bh > 3) continue; // source cm: not planted
        sum.add(srcFeet[f + 1][bi].clone().sub(srcFeet[f][bi]));
      }
      sum.y = 0;
      if (sum.length() > 1e-3) travelYaw = Math.atan2(-sum.x, -sum.z);
    }
  }
  const torsoYaw = yawSum.x || yawSum.y ? Math.atan2(yawSum.y, yawSum.x) : 0;
  const ff = opts.faceForward;
  // Per-frame correction: constant, or blended { from, to } (smoothstep over the clip).
  let correctionAt = null;
  if (ff && typeof ff === 'object') {
    yawCorrection = ff.to;
    const span = Math.max(1, hipsDelta.length - 1);
    correctionAt = (f) => {
      const u = f / span;
      const w = u * u * (3 - 2 * u);
      return ff.from + (ff.to - ff.from) * w;
    };
  } else if (ff !== false) {
    const aimYaw = ff === 'travel' && travelYaw !== null ? travelYaw : torsoYaw;
    yawCorrection = -aimYaw;
    correctionAt = () => yawCorrection;
  }
  if (correctionAt) {
    const P = tgt.info.get('Hips').staticParentQ;
    const Pinv = P.clone().invert();
    const R = new THREE.Quaternion();
    quats.get('Hips').forEach((q, f) => {
      R.setFromAxisAngle(_up, correctionAt(f));
      q.premultiply(Pinv.clone().multiply(R).multiply(P)); // local' = P^-1 R P local
      hipsDelta[f].applyQuaternion(R);
    });
  }

  // --- Root (hips) translation post-processing -------------------------------
  const n = hipsDelta.length;
  let rootTravelSpeed = 0;
  if (opts.inPlace && n > 1) {
    const first = hipsDelta[0].clone();
    const last = hipsDelta[n - 1].clone();
    // Loops: the travel per cycle is (last - first) extrapolated one frame (closing frame).
    const travel = last.clone().sub(first).multiplyScalar(loop ? n / (n - 1) : 1);
    rootTravelSpeed = Math.hypot(travel.x, travel.z) / (end - start);
    let mx = 0, mz = 0;
    hipsDelta.forEach((d, i) => {
      const u = loop ? i / n : i / (n - 1);
      d.x -= first.x + travel.x * u;
      d.z -= first.z + travel.z * u;
      mx += d.x; mz += d.z;
    });
    mx /= n; mz /= n;
    for (const d of hipsDelta) { d.x -= mx; d.z -= mz; }
  }
  if (opts.lockXZ) for (const d of hipsDelta) { d.x = 0; d.z = 0; }
  if (opts.removeRise) for (const d of hipsDelta) d.y = Math.min(d.y, 0);

  // --- Forward kinematics in rig space for foot metrics -----------------------
  const hipsInfo = tgt.info.get('Hips');
  const hipsParentInv = hipsInfo.staticParent.clone().invert();
  const restHipsRig = tgt.rig.rest.get('Hips').position;
  const feet = FOOT_BONES.map(() => []);
  const heads = [];
  const trace = opts.extractRoot ? Object.fromEntries(TRACE_JOINTS.filter((j) => tgt.info.has(j)).map((j) => [j, []])) : null;
  const fk = (f, hipsLocalPos) => {
    const mats = new Map();
    for (const name of tgt.order) {
      const t = tgt.info.get(name);
      const parentM = t.parentName ? mats.get(t.parentName) : t.staticParent;
      const p = name === 'Hips' ? hipsLocalPos : t.restLocalP;
      const m = new THREE.Matrix4().compose(p, quats.get(name)[f], t.restLocalS);
      mats.set(name, m.premultiply(parentM));
    }
    return mats;
  };
  const hipsLocal = hipsDelta.map((d) => restHipsRig.clone().add(d).applyMatrix4(hipsParentInv));
  for (let f = 0; f < n; f++) {
    const mats = fk(f, hipsLocal[f]);
    FOOT_BONES.forEach((b, i) => feet[i].push(new THREE.Vector3().setFromMatrixPosition(mats.get(b))));
    heads.push(tgt.headTopLocal.clone().applyMatrix4(mats.get('Head'))); // top of head/ears, rig space
    if (trace) for (const j in trace) trace[j].push(new THREE.Vector3().setFromMatrixPosition(mats.get(j)));
  }

  // Feet anchoring (XZ) and ground alignment (Y): one rigid shift of the whole pose.
  const shift = new THREE.Vector3();
  if (opts.anchorFeet) {
    const frames = opts.anchorFeet === 'start' ? [0] : [...Array(n).keys()];
    for (const f of frames) {
      shift.x += (feet[0][f].x + feet[1][f].x) / 2; // LeftFoot / RightFoot ankles
      shift.z += (feet[0][f].z + feet[1][f].z) / 2;
    }
    shift.x /= frames.length;
    shift.z /= frames.length;
  }
  let groundOffset = 0;
  if (opts.groundAlign) {
    // 'ends': only the first/last frames count (slides: mid-clip the hip and thigh
    // are the ground contact while the feet kick up).
    const use = (f) => opts.groundAlign !== 'ends' || f < 3 || f >= n - 3;
    let lowest = Infinity;
    FOOT_BONES.forEach((b, i) => {
      feet[i].forEach((p, f) => {
        if (use(f)) lowest = Math.min(lowest, p.y - tgt.restFootY[b]);
      });
    });
    groundOffset = lowest;
    shift.y = lowest;
  }
  if (shift.lengthSq() > 0) {
    for (const d of hipsDelta) d.sub(shift);
    for (const arr of feet) for (const p of arr) p.sub(shift);
    for (const p of heads) p.sub(shift);
    if (trace) for (const j in trace) for (const p of trace[j]) p.sub(shift);
    hipsLocal.forEach((_, i) => hipsLocal[i].copy(restHipsRig).add(hipsDelta[i]).applyMatrix4(hipsParentInv));
  }

  // Locomotion metrics. Ground speed = how fast the planted contact point (heel or
  // toe, whichever is lowest) slides backward under the body *of this rig*, which
  // accounts for its leg proportions. Root travel (source clips with root motion,
  // scaled by hips height) is only a fallback: it ignores proportion differences.
  let naturalSpeed = 0;
  let phaseOffset = 0;
  let speedSource = 'none';
  if (loop && n > 2) {
    const speeds = [];
    for (let f = 0; f < n; f++) {
      const g = (f + 1) % n;
      let best = null;
      FOOT_BONES.forEach((b, i) => {
        const h = feet[i][f].y - tgt.restFootY[b];
        if (!best || h < best.h) best = { i, h };
      });
      if (best.h > 0.03) continue; // nothing in contact this frame
      speeds.push(-(feet[best.i][g].z - feet[best.i][f].z) * BAKE_FPS);
    }
    naturalSpeed = median(speeds.filter((v) => v > 0));
    if (naturalSpeed > 0) speedSource = 'foot';
    if (naturalSpeed <= 0 && rootTravelSpeed > 0.3) {
      naturalSpeed = rootTravelSpeed;
      speedSource = 'root';
    }
    // Phase 0 = left foot furthest forward (around heel strike).
    let far = -Infinity;
    feet[0].forEach((p, f) => {
      if (p.z > far) { far = p.z; phaseOffset = f / n; }
    });
  }

  // Sideways loops (cover sneaks): the same planted-foot measure along X. Signed:
  // + = the body travels toward +X (the character's left). holdTime is a calm
  // double-support frame (both feet down, hips near their mean height) that can be
  // held as the idle pose of the loop — the loop starts from it, so start / stop
  // never pops.
  let lateralSpeed = 0;
  let holdTime = 0;
  if (loop && n > 2) {
    const speeds = [];
    const footH = (f, side) => Math.min(...[side, side + 2].map((i) => feet[i][f].y - tgt.restFootY[FOOT_BONES[i]]));
    for (let f = 0; f < n; f++) {
      const g = (f + 1) % n;
      const i = footH(f, 0) <= footH(f, 1) ? 0 : 1;
      if (footH(f, i) > 0.03) continue;
      const lo = feet[i][f].y - tgt.restFootY[FOOT_BONES[i]] <= feet[i + 2][f].y - tgt.restFootY[FOOT_BONES[i + 2]] ? i : i + 2;
      speeds.push(-(feet[lo][g].x - feet[lo][f].x) * BAKE_FPS);
    }
    const sign = Math.sign(speeds.reduce((a, b) => a + b, 0));
    lateralSpeed = sign * median(speeds.filter((v) => Math.sign(v) === sign).map(Math.abs));
    const meanY = hipsDelta.reduce((a, d) => a + d.y, 0) / n;
    let best = Infinity;
    for (let f = 0; f < n; f++) {
      const score = Math.max(footH(f, 0), footH(f, 1)) + 0.5 * Math.abs(hipsDelta[f].y - meanY);
      if (score < best) { best = score; holdTime = f / BAKE_FPS; }
    }
  }

  // --- Root motion extraction (traversal clips) --------------------------------
  let root = null;
  let meta = null;
  if (opts.extractRoot) {
    const res = opts.extractRoot({ joints: trace, topHeights: heads.map((p) => p.y), restFootY: tgt.restFootY, n });
    root = res.root;
    meta = res.meta ?? null;
    hipsDelta.forEach((d, i) => d.sub(root[i]));
    // Optional per-frame pose lift (keeps big-headed rigs from rolling through the floor).
    if (res.lift) {
      res.lift.forEach((y, i) => {
        if (!y) return;
        hipsDelta[i].y += y;
        heads[i].y += y;
        for (const j in trace) trace[j][i].y += y;
      });
    }
    hipsLocal.forEach((_, i) => hipsLocal[i].copy(restHipsRig).add(hipsDelta[i]).applyMatrix4(hipsParentInv));
  }

  // --- Build tracks -------------------------------------------------------
  const keyTimes = [];
  for (let f = 0; f < times.length; f++) keyTimes.push(times[f] - start);
  const tracks = [];
  for (const name of tgt.order) {
    if (!src.bones.has(name)) continue;
    const arr = quats.get(name);
    const values = [];
    for (let f = 0; f < times.length; f++) {
      let q = arr[loop && f === sampleCount ? 0 : f];
      if (loop && f === sampleCount && arr[f - 1].dot(q) < 0) q = q.clone().set(-q.x, -q.y, -q.z, -q.w);
      values.push(q.x, q.y, q.z, q.w);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${tgt.info.get(name).trackName}.quaternion`, keyTimes, values));
  }
  const pv = [];
  for (let f = 0; f < times.length; f++) {
    const p = hipsLocal[loop && f === sampleCount ? 0 : f];
    pv.push(p.x, p.y, p.z);
  }
  tracks.push(new THREE.VectorKeyframeTrack(`${hipsInfo.trackName}.position`, keyTimes, pv));

  const duration = end - start;
  const baked = new THREE.AnimationClip(opts.name ?? clip.name, duration, tracks);
  return {
    clip: baked,
    duration,
    loop,
    naturalSpeed,
    phaseOffset,
    stride: naturalSpeed * duration, // meters travelled per full cycle
    speedSource,
    lateralSpeed, // sideways loops: signed planted-foot speed along X (+ = toward the character's left)
    lateralStride: Math.abs(lateralSpeed) * duration,
    holdTime, // loops: calm double-support frame usable as a held idle pose
    groundOffset,
    yawCorrection,
    torsoYaw,
    travelYaw,
    torsoYawStart: torsoYawPerFrame[0] ?? 0,
    torsoYawEnd: torsoYawPerFrame[torsoYawPerFrame.length - 1] ?? 0,
    topHeights: heads.map((p) => p.y), // highest point of the head per frame (m)
    root, // traversal clips: per-frame root (rig space) removed from the pose
    joints: trace, // traversal clips: per-frame joint positions incl. root motion
    meta,
  };
}
