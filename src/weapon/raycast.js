import * as THREE from 'three';

/**
 * First hit of a 3D ray against axis-aligned boxes (slab test).
 * items: [{ box: THREE.Box3, ... }]. dir must be normalized.
 * Returns { t, point, normal, item } or null. Rays starting inside a box hit it at t = 0
 * (normal = -dir), so a muzzle buried in a wall counts as blocked.
 */
export function rayBoxes(items, origin, dir, maxT, minT = 0) {
  let best = null;
  for (const item of items) {
    const b = item.box;
    let t0 = minT;
    let t1 = maxT;
    let axis = -1;
    let sign = 0;
    let ok = true;
    for (let a = 0; a < 3; a++) {
      const k = a === 0 ? 'x' : a === 1 ? 'y' : 'z';
      const o = origin[k];
      const d = dir[k];
      if (Math.abs(d) < 1e-12) {
        if (o < b.min[k] || o > b.max[k]) { ok = false; break; }
        continue;
      }
      let ta = (b.min[k] - o) / d;
      let tb = (b.max[k] - o) / d;
      let s = -1;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; s = 1; }
      if (ta > t0) { t0 = ta; axis = a; sign = s; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) { ok = false; break; }
    }
    if (!ok || t0 > t1 || (best && t0 >= best.t)) continue;
    const normal = new THREE.Vector3();
    if (axis < 0) normal.copy(dir).negate(); // started inside
    else normal.setComponent(axis, sign);
    best = { t: t0, normal, item };
  }
  if (best) best.point = origin.clone().addScaledVector(dir, best.t);
  return best;
}

/** True if the segment a -> b passes through any box. */
export function segmentBlocked(items, a, b) {
  const d = b.clone().sub(a);
  const len = d.length();
  if (len < 1e-6) return null;
  return rayBoxes(items, a, d.divideScalar(len), len);
}
