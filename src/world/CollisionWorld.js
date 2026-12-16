// Minimal kinematic collision: the player is an axis-aligned box (feet at `position`,
// half-width `radius`, `height`) resolved against static AABB colliders, axis by axis.
// Deliberately simple and deterministic; can be swapped for a physics engine
// (e.g. Rapier) later behind the same moveBody/snapToGround API.

const EPS = 1e-5;
const H_AXES = ['x', 'z'];

export class CollisionWorld {
  constructor() {
    /** @type {{box: import('three').Box3, type: string, mesh?: import('three').Object3D}[]} */
    this.colliders = [];
    this._result = {
      grounded: false,
      hitCeiling: false,
      blockedX: false,
      blockedZ: false,
      stepped: false,
      contacts: [],
    };
  }

  add(box, meta = {}) {
    const collider = { box, type: meta.type ?? 'solid', mesh: meta.mesh ?? null };
    this.colliders.push(collider);
    return collider;
  }

  _intersects(b, p, r, h) {
    return (
      p.x - r < b.max.x - EPS &&
      p.x + r > b.min.x + EPS &&
      p.z - r < b.max.z - EPS &&
      p.z + r > b.min.z + EPS &&
      p.y < b.max.y - EPS &&
      p.y + h > b.min.y + EPS
    );
  }

  intersectsAny(p, r, h) {
    for (const c of this.colliders) if (this._intersects(c.box, p, r, h)) return c;
    return null;
  }

  /**
   * Move a body by `delta` (should be small; caller substeps).
   * opts.canStep / opts.stepHeight enable automatic step-up onto low ledges.
   * The returned object is reused between calls.
   */
  moveBody(body, delta, opts = {}) {
    const p = body.position;
    const r = body.radius;
    const h = body.height;
    const res = this._result;
    res.grounded = res.hitCeiling = res.blockedX = res.blockedZ = res.stepped = false;
    res.contacts.length = 0;

    for (const axis of H_AXES) {
      const d = delta[axis];
      if (d === 0) continue;
      p[axis] += d;
      for (const c of this.colliders) {
        const b = c.box;
        if (!this._intersects(b, p, r, h)) continue;

        if (opts.canStep) {
          const rise = b.max.y - p.y;
          if (rise > 0 && rise <= opts.stepHeight) {
            const oldY = p.y;
            p.y = b.max.y;
            if (!this.intersectsAny(p, r, h)) {
              res.stepped = true;
              continue;
            }
            p.y = oldY;
          }
        }

        p[axis] = d > 0 ? b.min[axis] - r : b.max[axis] + r;
        if (axis === 'x') res.blockedX = true;
        else res.blockedZ = true;
        res.contacts.push({ collider: c, axis, normal: d > 0 ? -1 : 1 });
      }
    }

    const dy = delta.y;
    if (dy !== 0) {
      p.y += dy;
      for (const c of this.colliders) {
        const b = c.box;
        if (!this._intersects(b, p, r, h)) continue;
        if (dy < 0) {
          p.y = b.max.y;
          res.grounded = true;
        } else {
          p.y = b.min.y - h;
          res.hitCeiling = true;
        }
      }
    }
    return res;
  }

  /** Drop the body onto the highest surface within `maxDrop` below its feet. */
  snapToGround(body, maxDrop) {
    const p = body.position;
    const r = body.radius;
    let best = -Infinity;
    for (const { box: b } of this.colliders) {
      if (p.x - r >= b.max.x || p.x + r <= b.min.x || p.z - r >= b.max.z || p.z + r <= b.min.z) continue;
      const top = b.max.y;
      if (top <= p.y + EPS && top >= p.y - maxDrop && top > best) best = top;
    }
    if (best === -Infinity) return false;
    const oldY = p.y;
    p.y = best;
    if (this.intersectsAny(p, r, body.height)) {
      p.y = oldY;
      return false;
    }
    return true;
  }
}
