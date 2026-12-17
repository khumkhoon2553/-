import * as THREE from 'three';

// Obstacle detection against the level's AABB colliders.
//
// scan() casts horizontal rays ahead of the player at several heights, takes the
// nearest face, snaps the traversal direction to that face's normal and measures:
//   height  top of the solid stack at the face, relative to the player's feet
//   base    how far above the feet the obstacle starts (bars/overhangs have a gap)
//   depth   distance across the top until it drops away (Infinity: platform/roof)
//   width   free top surface to the left/right of the crossing line
//   landing floor height beyond the far edge and how much clear floor follows
//   clear   free height above the top (ceilings, bars over a ledge)
// Classification into vault / mantle / ledge happens in ParkourController.

const RAY_HEIGHTS = [0.5, 0.75, 1.0, 1.3, 1.6, 1.9, 2.2, 2.5];
const LATERAL = [-0.22, 0, 0.22];
const MAX_ANGLE_COS = Math.cos(THREE.MathUtils.degToRad(50)); // approach angle to the face
const IN = 0.02; // inset used for "just inside the face" samples

const _o = new THREE.Vector3();
const _p = new THREE.Vector3();

export class ObstacleProbe {
  constructor(collision) {
    this.collision = collision;
  }

  get colliders() {
    return this.collision.colliders;
  }

  /** Highest collider top <= maxY whose footprint contains (x, z). -Infinity if none. */
  topAt(x, z, maxY) {
    let best = -Infinity;
    for (const { box: b } of this.colliders) {
      if (x <= b.min.x || x >= b.max.x || z <= b.min.z || z >= b.max.z) continue;
      if (b.max.y <= maxY + 1e-6 && b.max.y > best) best = b.max.y;
    }
    return best;
  }

  /** Lowest collider bottom >= minY above (x, z). Infinity if none. */
  ceilingAt(x, z, minY) {
    let best = Infinity;
    for (const { box: b } of this.colliders) {
      if (x <= b.min.x || x >= b.max.x || z <= b.min.z || z >= b.max.z) continue;
      if (b.min.y >= minY - 1e-6 && b.min.y < best) best = b.min.y;
    }
    return best;
  }

  /** True if the point is inside any collider (shrunk by tol on every side). */
  solidAt(x, y, z, tol = 0) {
    for (const { box: b } of this.colliders) {
      if (x > b.min.x + tol && x < b.max.x - tol && y > b.min.y + tol && y < b.max.y - tol && z > b.min.z + tol && z < b.max.z - tol) return true;
    }
    return false;
  }

  /** Top of the contiguous solid column at (x, z) that contains height y. */
  stackTop(x, z, y) {
    let top = -Infinity;
    for (const { box: b } of this.colliders) {
      if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && y >= b.min.y - 1e-6 && y <= b.max.y + 1e-6) top = Math.max(top, b.max.y);
    }
    if (top === -Infinity) return top;
    for (let guard = 0; guard < 16; guard++) {
      let next = top;
      for (const { box: b } of this.colliders) {
        if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && b.min.y <= top + 0.02 && b.max.y > next) next = b.max.y;
      }
      if (next === top) break;
      top = next;
    }
    return top;
  }

  /** Bottom of the contiguous solid column at (x, z) that contains height y. */
  stackBase(x, z, y) {
    let base = Infinity;
    for (const { box: b } of this.colliders) {
      if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && y >= b.min.y - 1e-6 && y <= b.max.y + 1e-6) base = Math.min(base, b.min.y);
    }
    if (base === Infinity) return base;
    for (let guard = 0; guard < 16; guard++) {
      let next = base;
      for (const { box: b } of this.colliders) {
        if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && b.max.y >= base - 0.02 && b.min.y < next) next = b.min.y;
      }
      if (next === base) break;
      base = next;
    }
    return base;
  }

  /** Nearest face hit by a horizontal ray. Returns { t, collider, normal } or null. */
  _ray(origin, dir, maxT) {
    let best = null;
    for (const c of this.colliders) {
      const b = c.box;
      if (origin.y <= b.min.y || origin.y >= b.max.y) continue;
      let t0 = 0;
      let t1 = maxT;
      let axis = null;
      let sign = 0;
      for (const a of ['x', 'z']) {
        const o = origin[a];
        const d = dir[a];
        if (Math.abs(d) < 1e-9) {
          if (o <= b.min[a] || o >= b.max[a]) { t0 = Infinity; break; }
          continue;
        }
        let ta = (b.min[a] - o) / d;
        let tb = (b.max[a] - o) / d;
        let s = -1; // entering through the min face -> outward normal -1
        if (ta > tb) { [ta, tb] = [tb, ta]; s = 1; }
        if (ta > t0) { t0 = ta; axis = a; sign = s; }
        if (tb < t1) t1 = tb;
      }
      if (axis === null || t0 > t1 || t0 < 0 || t0 > maxT) continue; // started inside or missed
      if (!best || t0 < best.t) best = { t: t0, collider: c, normal: new THREE.Vector3(axis === 'x' ? sign : 0, 0, axis === 'z' ? sign : 0) };
    }
    return best;
  }

  /**
   * Look for an obstacle ahead of `pos` (feet) along `dir` (horizontal unit vector).
   * `heights` overrides the ray heights (relative to the feet).
   */
  scan(pos, dir, maxDist = 3.2, heights = RAY_HEIGHTS) {
    const lat = new THREE.Vector3(dir.z, 0, -dir.x);
    let hit = null;
    let hitH = 0;
    for (const h of heights) {
      for (const l of LATERAL) {
        _o.copy(pos).addScaledVector(lat, l);
        _o.y = pos.y + h;
        const r = this._ray(_o, dir, maxDist);
        if (r && (!hit || r.t < hit.t - 1e-4)) { hit = r; hitH = h; }
      }
    }
    if (!hit) return null;
    const n = hit.normal;
    const fwd = n.clone().negate();
    if (fwd.dot(dir) < MAX_ANGLE_COS) return null; // too oblique

    // Perpendicular distance from the player's centre to the face plane.
    const b = hit.collider.box;
    const axis = n.x !== 0 ? 'x' : 'z';
    const plane = n[axis] < 0 ? b.min[axis] : b.max[axis];
    const dist = (plane - pos[axis]) * fwd[axis];
    const face = pos.clone().addScaledVector(fwd, dist); // crossing point on the face (feet height)
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x); // clip +X for a clip facing fwd

    const q = face.clone().addScaledVector(fwd, IN);
    const top = this.stackTop(q.x, q.z, pos.y + hitH);
    const base = this.stackBase(q.x, q.z, pos.y + hitH);

    // Depth across the top.
    let depth = Infinity;
    let wallOnTop = Infinity;
    for (let k = 0.05; k <= 3.5; k += 0.05) {
      _p.copy(face).addScaledVector(fwd, k);
      const t = this.topAt(_p.x, _p.z, top + 0.25);
      if (t < top - 0.15) { depth = k - 0.025; break; }
      if (wallOnTop === Infinity && this.ceilingAt(_p.x, _p.z, top + 0.01) < top + 1.0) wallOnTop = k;
    }

    // Width of the top around the crossing line (half a body each side is needed).
    const mid = face.clone().addScaledVector(fwd, Math.min(Number.isFinite(depth) ? depth / 2 : 0.3, 0.3));
    const widthTo = (s) => {
      let w = 0;
      for (let k = 0.05; k <= 1.5; k += 0.05) {
        _p.copy(mid).addScaledVector(side, s * k);
        if (Math.abs(this.topAt(_p.x, _p.z, top + 0.05) - top) > 0.06) break;
        w = k;
      }
      return w;
    };
    const widthL = widthTo(-1);
    const widthR = widthTo(1);
    const clear = this.ceilingAt(mid.x, mid.z, top + 0.01) - top;

    // Landing beyond a shallow obstacle: floor height and clear floor length.
    let landingY = null;
    let landLen = 0;
    if (Number.isFinite(depth)) {
      const far = face.clone().addScaledVector(fwd, depth);
      _p.copy(far).addScaledVector(fwd, 0.3);
      const g = this.topAt(_p.x, _p.z, top - 0.15);
      if (g > -Infinity) {
        landingY = g;
        for (let k = 0.1; k <= 7; k += 0.2) {
          _p.copy(far).addScaledVector(fwd, k);
          const gk = this.topAt(_p.x, _p.z, g + 0.3);
          if (Math.abs(gk - g) > 0.3) break;
          if (this.solidAt(_p.x, g + 0.4, _p.z) || this.solidAt(_p.x, g + 1.2, _p.z)) break;
          landLen = k;
        }
      }
    }

    return {
      dist, // player centre -> face (m)
      fwd, // traversal direction (into the face)
      side,
      face, // crossing point on the face plane at the player's feet height
      top, // absolute top height
      height: top - pos.y,
      base: base - pos.y, // gap under the obstacle (bars, overhangs)
      depth,
      wallOnTop,
      widthL,
      widthR,
      clear,
      landingY,
      landLen,
      collider: hit.collider,
      key: `${this.colliders.indexOf(hit.collider)}:${axis}${n[axis] > 0 ? '+' : '-'}`,
    };
  }
}
