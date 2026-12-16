import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { SourceSkeleton, TargetSkeleton, bakeClip, BAKE_FPS } from './Retargeter.js';

// Mixamo clips in assets/animations/ (FBX Binary, Without Skin, 30 fps).
// Segments are detected from foot contact so trimming doesn't depend on hand-picked frames.
export const CLIP_SPECS = {
  idle: { file: 'Idle.fbx', loop: true, groundAlign: true, inPlace: true },
  walk: { file: 'Walk.fbx', loop: true, groundAlign: true, inPlace: true },
  run: { file: 'Run.fbx', loop: true, groundAlign: true, inPlace: true },
  sprint: { file: 'Sprint.fbx', loop: true, groundAlign: true, inPlace: true }, // source has root motion
  jumpStart: { file: 'Jump.fbx', segment: 'takeoff', removeRise: true, inPlace: true },
  fall: { file: 'Falling.fbx', loop: true, inPlace: true },
  land: { file: 'Land.fbx', segment: 'touchdown', groundAlign: true, inPlace: true },
};

const CONTACT_EPS = 3; // source units (cm): foot counts as on the ground within this height

/** Find the [start, end] (seconds) of a sub-segment of a one-shot clip. */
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
  throw new Error(`Unknown segment "${segment}"`);
}

/**
 * Load and retarget every clip in CLIP_SPECS onto the character rig.
 * Returns { clips: {key: bakedInfo}, errors: [{key, file, message}] }.
 */
export async function loadAnimationLibrary(baseUrl, rig, { onProgress, loader = new FBXLoader() } = {}) {
  const target = new TargetSkeleton(rig);
  const entries = Object.entries(CLIP_SPECS);
  const clips = {};
  const errors = [];
  let done = 0;
  await Promise.all(
    entries.map(async ([key, spec]) => {
      try {
        const fbx = await loader.loadAsync(`${baseUrl}${spec.file}`);
        const source = fbx.animations?.[0];
        if (!source) throw new Error('file contains no animation');
        const src = new SourceSkeleton(fbx);
        if (!src.bones.has('Hips')) throw new Error('no Mixamo Hips bone in file');
        const [start, end] = findSegment(src, source, spec.segment);
        clips[key] = { ...bakeClip(src, source, target, { ...spec, name: key, start, end }), file: spec.file, start, end };
      } catch (err) {
        errors.push({ key, file: spec.file, message: err.message });
      } finally {
        onProgress?.(++done / entries.length);
      }
    }),
  );
  return { clips, errors };
}
