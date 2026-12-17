import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { SourceSkeleton, TargetSkeleton, bakeClip, BAKE_FPS } from './Retargeter.js';
import { analyzeTraversal } from '../parkour/ClipAnalysis.js';

// Mixamo clips in assets/animations/ (FBX Binary, Without Skin, 30 fps).
// Segments are detected from foot contact / body height, not hand-picked frames.
//
// faceForward (see bakeClip): 'travel' for clips that move (aim the direction of
// travel, not a side-on torso); default aims the average torso; { from, to } names
// two other clips and blends between their corrections across a transition clip so
// it chains seamlessly with both (Mixamo's transitions match their idles' facing).
export const CLIP_SPECS = {
  idle: { file: 'Idle.fbx', loop: true, groundAlign: true, inPlace: true },
  walk: { file: 'Walk.fbx', loop: true, groundAlign: true, inPlace: true, faceForward: 'travel' },
  run: { file: 'Run.fbx', loop: true, groundAlign: true, inPlace: true, faceForward: 'travel' },
  sprint: { file: 'Sprint.fbx', loop: true, groundAlign: true, inPlace: true, faceForward: 'travel' }, // source has root motion
  jumpStart: { file: 'Jump.fbx', segment: 'takeoff', removeRise: true, inPlace: true },
  fall: { file: 'Falling.fbx', loop: true, inPlace: true },
  land: { file: 'Land.fbx', segment: 'touchdown', groundAlign: true, inPlace: true },

  // Phase 2 — crouch & slide (Mixamo default file names, kept as delivered).
  crouchIdle: { file: 'Crouching Idle.fbx', loop: true, groundAlign: true, anchorFeet: 'mean' },
  // Side-on sneak (torso -45°) that travels straight ahead.
  crouchWalk: { file: 'Crouched Walking.fbx', loop: true, groundAlign: true, inPlace: true, faceForward: 'travel' },
  standToCrouch: {
    file: 'Standing To Crouched.fbx', segment: 'motion', groundAlign: true, anchorFeet: 'start',
    faceForward: { from: 'idle', to: 'crouchIdle' },
  },
  crouchToStand: {
    file: 'Crouch To Stand.fbx', segment: 'motion', groundAlign: true, anchorFeet: 'start',
    faceForward: { from: 'crouchIdle', to: 'idle' },
  },
  // Running Slide = drop-in, hold, get-up (markers from body height after baking).
  // Baseball-style slide: side-on torso, travels straight ahead.
  slide: { file: 'Running Slide.fbx', groundAlign: 'ends', lockXZ: true, faceForward: 'travel', slideMarkers: true },
};

// Phase 3 — traversal clip pools. Every file named <Prefix>.fbx or <Prefix>_<NN>.fbx in
// assets/animations/ joins that pool automatically (the file list comes from the build's
// animation manifest), so variations are added by dropping files in — no code changes.
// Traversal clips keep their root motion: it is extracted at bake time (ClipAnalysis)
// and the parkour controller moves the character along it, fitted to the obstacle.
export const TRAVERSAL_POOLS = {
  lowVault: { prefix: 'LowVault', kind: 'vault' },
  runningVault: { prefix: 'RunningVault', kind: 'vault' },
  highVault: { prefix: 'HighVault', kind: 'vault' },
  speedVault: { prefix: 'SpeedVault', kind: 'vault' },
  mantle: { prefix: 'Mantle', kind: 'mantle' },
  wallClimb: { prefix: 'RunningWallClimb', kind: 'wallClimb' },
  // Phase 7: bar swing across a gap (designated swing bars only, see Level.swingBars).
  swing: { prefix: 'Run And Swing', kind: 'swing' },
};

const KIND_BAKE = {
  vault: { faceForward: 'travel', groundAlign: 'ends' },
  wallClimb: { faceForward: 'travel' },
  swing: { faceForward: 'travel' },
  mantle: {},
};

/** Traversal clip specs for the files present (keys = file base names). */
export function traversalSpecs(files = []) {
  const specs = {};
  for (const file of files) {
    for (const [pool, def] of Object.entries(TRAVERSAL_POOLS)) {
      const m = new RegExp(`^${def.prefix}(?:_(\\d+))?\\.fbx$`, 'i').exec(file);
      if (!m) continue;
      specs[file.replace(/\.fbx$/i, '')] = { file, pool, kind: def.kind, traversal: true, ...KIND_BAKE[def.kind] };
    }
  }
  return specs;
}

// Cover clips (optional: loaded only if the file is present; without them cover falls
// back to the crouch / standing locomotion clips). Back-to-wall clips that walk straight
// sideways in the source, so they keep the source facing (faceForward: false) — aiming
// the torso would bend the walk toward / away from the wall, 'travel' would turn it 90°.
// "Left" = toward the character's own left (toward screen right when the camera looks
// at the wall). The turns go from the Left lead pose to the Right lead pose (played in
// reverse for Right -> Left); their sideways root motion is extracted so the cover
// controller moves the body along it.
export const COVER_SPECS = {
  coverHighL: { file: 'Left Cover Sneak.fbx', cover: 'high', side: 1 },
  coverHighR: { file: 'Right Cover Sneak.fbx', cover: 'high', side: -1 },
  coverLowL: { file: 'Crouched Sneaking Left.fbx', cover: 'low', side: 1 },
  coverLowR: { file: 'Crouched Sneaking Right.fbx', cover: 'low', side: -1 },
  coverHighTurn: { file: 'Standing Cover Turn.fbx', cover: 'high', turn: true },
  coverLowTurn: { file: 'Crouch Cover Turn.fbx', cover: 'low', turn: true },
};

/** Cover clip specs for the files present (all of them if no file list is known). */
export function coverSpecs(files = []) {
  const have = new Set(files.map((f) => f.toLowerCase()));
  const specs = {};
  for (const [key, def] of Object.entries(COVER_SPECS)) {
    if (files.length && !have.has(def.file.toLowerCase())) continue;
    specs[key] = def.turn
      ? { ...def, groundAlign: true, faceForward: false, lateralRoot: true }
      : { ...def, loop: true, groundAlign: true, inPlace: true, faceForward: false, holdIdle: true };
  }
  return specs;
}

/** Root motion of a cover turn: the hips' sideways (X) travel from the first frame. */
function lateralRoot({ joints, n }) {
  const h = joints.Hips;
  const root = [];
  for (let i = 0; i < n; i++) root.push(new THREE.Vector3(h[i].x - h[0].x, 0, 0));
  return { root, meta: { shiftX: root[n - 1].x } };
}

const CONTACT_EPS = 3; // source units (cm): foot counts as on the ground within this height

/**
 * Find the [start, end, markers?] (seconds) of a sub-segment of a one-shot clip.
 * Markers are relative to `start`.
 */
export function findSegment(src, clip, segment) {
  if (!segment) return [0, clip.duration];
  const a = src.analyze(clip);
  const n = a.footMin.length;
  const ground = Math.min(...a.footMin);
  const onGround = (i) => a.footMin[i] <= ground + CONTACT_EPS;
  const t = (i) => Math.min(clip.duration, i / BAKE_FPS);

  if (segment === 'takeoff') {
    // Deepest crouch -> first airborne frame (takeoff) -> apex. Start a few frames
    // before takeoff so the push-off extension is visible; in-game the jump is instant.
    let crouch = 0;
    let apex = 0;
    for (let i = 0; i < n; i++) if (a.hipsY[i] > a.hipsY[apex]) apex = i;
    for (let i = 0; i < apex; i++) if (a.hipsY[i] < a.hipsY[crouch]) crouch = i;
    let takeoff = crouch;
    while (takeoff < apex && onGround(takeoff)) takeoff++;
    return [t(Math.max(crouch, takeoff - 4)), t(apex)];
  }
  if (segment === 'touchdown') {
    // Skip the airborne lead-in: start one frame before the feet reach the ground.
    let touch = 0;
    while (touch < n - 1 && !onGround(touch)) touch++;
    return [t(Math.max(0, touch - 1)), clip.duration];
  }
  if (segment === 'motion') {
    // Trim the static lead-in/tail of a transition (e.g. Crouch To Stand is 3.3 s
    // but only ~1.3 s of it moves): keep from first to last frame where the hips
    // height differs noticeably from the start / final pose.
    const MOVE = 1.5; // cm
    let s0 = 0;
    while (s0 < n - 1 && Math.abs(a.hipsY[s0 + 1] - a.hipsY[0]) < MOVE) s0++;
    let e0 = n - 1;
    while (e0 > s0 && Math.abs(a.hipsY[e0 - 1] - a.hipsY[n - 1]) < MOVE) e0--;
    return [t(Math.max(0, s0 - 1)), t(Math.min(n - 1, e0 + 1))];
  }
  throw new Error(`Unknown segment "${segment}"`);
}

/**
 * Slide markers from the baked top-of-body height: the drop ends when the body is
 * within `band` of its lowest height, and the hold lasts while it stays there.
 * (The hips bottom out before the head does, so body height is the better signal.)
 */
export function slideMarkers(topHeights, band = 0.08) {
  let low = 0;
  topHeights.forEach((h, i) => {
    if (h < topHeights[low]) low = i;
  });
  const limit = topHeights[low] + band;
  let dropEnd = low;
  while (dropEnd > 0 && topHeights[dropEnd - 1] <= limit) dropEnd--;
  let holdEnd = low;
  while (holdEnd < topHeights.length - 1 && topHeights[holdEnd + 1] <= limit) holdEnd++;
  return { dropEnd: dropEnd / BAKE_FPS, holdEnd: holdEnd / BAKE_FPS, lowHeight: topHeights[low] };
}

/** Facing correction that bakeClip would apply for the default ('torso') mode. */
function torsoCorrection(baked) {
  return baked.yawCorrection;
}

/**
 * Load and retarget every clip in CLIP_SPECS (+ traversal pools found in `files`)
 * onto the character rig.
 * Returns { clips: {key: bakedInfo}, errors: [{key, file, message}] }.
 */
export async function loadAnimationLibrary(baseUrl, rig, { onProgress, loader = new FBXLoader(), files = [], only = null } = {}) {
  const target = new TargetSkeleton(rig);
  // `only`: bake just these clip keys (e.g. the boss rig needs a small subset).
  const entries = Object.entries({ ...CLIP_SPECS, ...traversalSpecs(files), ...coverSpecs(files) }).filter(([k]) => !only || only.includes(k));
  const clips = {};
  const errors = [];
  let done = 0;
  // 1) Fetch + parse all files in parallel.
  const sources = {};
  await Promise.all(
    entries.map(async ([key, spec]) => {
      try {
        const fbx = await loader.loadAsync(`${baseUrl}${encodeURIComponent(spec.file)}`);
        const source = fbx.animations?.[0];
        if (!source) throw new Error('file contains no animation');
        const src = new SourceSkeleton(fbx);
        if (!src.bones.has('Hips')) throw new Error('no Mixamo Hips bone in file');
        sources[key] = { src, source };
      } catch (err) {
        errors.push({ key, file: spec.file, message: err.message });
      }
    }),
  );

  // 2) Bake. Clips whose facing depends on other clips ({ from, to }) go last.
  const dependent = (spec) => typeof spec.faceForward === 'object' && spec.faceForward !== null;
  const ordered = [...entries.filter(([, s]) => !dependent(s)), ...entries.filter(([, s]) => dependent(s))];
  for (const [key, spec] of ordered) {
    if (!sources[key]) {
      onProgress?.(++done / entries.length);
      continue;
    }
    try {
      const { src, source } = sources[key];
      const [start, end] = findSegment(src, source, spec.segment);
      const opts = { ...spec, name: key, start, end };
      if (dependent(spec)) {
        const from = clips[spec.faceForward.from];
        const to = clips[spec.faceForward.to];
        if (!from || !to) throw new Error(`needs ${spec.faceForward.from} and ${spec.faceForward.to}`);
        opts.faceForward = { from: torsoCorrection(from), to: torsoCorrection(to) };
      }
      if (spec.traversal) opts.extractRoot = (data) => analyzeTraversal(spec.kind, data);
      if (spec.lateralRoot) opts.extractRoot = lateralRoot;
      const baked = bakeClip(src, source, target, opts);
      clips[key] = {
        ...baked,
        file: spec.file,
        start,
        end,
        markers: spec.slideMarkers ? slideMarkers(baked.topHeights) : null,
        pool: spec.pool ?? null,
        kind: spec.kind ?? null,
      };
      if (spec.pool && !clips[key].meta) clips[key].meta = { kind: spec.kind }; // pooled, no traversal data
      if (spec.cover) Object.assign(clips[key], { cover: spec.cover, side: spec.side ?? 0, turn: !!spec.turn });
      if (spec.holdIdle) {
        // Held idle pose of the sneak (its holdTime frame): a separate action, so it can
        // blend with the moving loop of the same clip.
        const clip = baked.clip.clone();
        clip.name = `${key}Idle`;
        clips[`${key}Idle`] = { ...clips[key], clip, loop: false, idleOf: key };
      }
    } catch (err) {
      errors.push({ key, file: spec.file, message: err.message });
    } finally {
      onProgress?.(++done / entries.length);
    }
  }
  return { clips, errors };
}
