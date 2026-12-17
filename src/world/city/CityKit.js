import * as THREE from 'three';
import { makeCityTextures, rng } from './CityTextures.js';

// Building kit for the Phase 7 city.
//
// Geometry is emitted into batches keyed by (section, material) and merged into one
// mesh per batch at the end (a few dozen draw calls for the whole city; per-section
// batches keep frustum culling useful). UVs are world-space metres divided by the
// material's tile size, so textures line up across neighbouring boxes. Every solid
// gets an axis-aligned box collider in the existing CollisionWorld (the collision
// system is unchanged: AABBs only). Curved shapes (ramps, bowls, pipes) are visual;
// their collision is boxes / steps placed by the section builders.
//
// Ink outlines: box edges go into one LineSegments per section (comic look).
// Camera collision: CityRayTarget ray-casts the collider boxes directly (exact and
// cheap) instead of the merged triangle meshes.

const MATS = {
  concrete: { tex: 'concrete', tile: 4 },
  concreteDark: { tex: 'concreteDark', tile: 4 },
  skate: { tex: 'skate', tile: 6 },
  asphalt: { tex: 'asphalt', tile: 6 },
  tiles: { tex: 'tiles', tile: 2 },
  brick: { tex: 'brick', tile: 3 },
  facade: { tex: 'facade', tile: 12 },
  roof: { tex: 'roof', tile: 6 },
  metal: { tex: 'metal', tile: 2 },
  container: { tex: 'corrugated', tile: 2.5 },
  wood: { tex: 'wood', tile: 1.2 },
  hazard: { tex: 'hazard', tile: 1 },
  paint: { tex: null },
  chain: { tex: 'chain', tile: 1, alphaTest: 0.4, double: true, noShadow: true },
  graffiti: { tex: 'graffiti', atlas: true, alphaTest: 0.45, decal: true, noShadow: true },
  posters: { tex: 'posters', atlas: true, alphaTest: 0.45, decal: true, noShadow: true },
  neon: { tex: 'neon', atlas: true, basic: true, decal: true, noShadow: true },
  glow: { tex: null, basic: true, noShadow: true },
};

const ATLAS = { graffiti: [4, 4], posters: [4, 2], neon: [2, 4] };

function toonGradient() {
  const data = new Uint8Array([95, 95, 95, 255, 165, 165, 165, 255, 225, 225, 225, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** Ray target for ThirdPersonCamera: intersects the collision world's boxes. */
export class CityRayTarget extends THREE.Object3D {
  constructor(collision) {
    super();
    this.collision = collision;
    this._p = new THREE.Vector3();
  }

  raycast(raycaster, intersects) {
    const ray = raycaster.ray;
    let best = null;
    for (const c of this.collision.colliders) {
      if (c.noCamera) continue;
      if (c.box.containsPoint(ray.origin)) continue; // pivot inside a thin prop: ignore it
      const hit = ray.intersectBox(c.box, this._p);
      if (!hit) continue;
      const d = ray.origin.distanceTo(hit);
      if (d < raycaster.near || d > raycaster.far) continue;
      if (!best || d < best.distance) best = { distance: d, point: hit.clone(), object: this };
    }
    if (best) intersects.push(best);
  }
}

export class CityKit {
  constructor(level, { aniso = 1 } = {}) {
    this.level = level;
    this.collision = level.collision;
    this.tex = makeCityTextures(aniso);
    this.gradient = toonGradient();
    this.materials = {};
    this.batches = new Map();
    this.lines = new Map();
    this.sectionName = 'A';
    this.r = rng(7);
    this.stats = { boxes: 0, colliders: 0, decals: 0 };
  }

  section(name) {
    this.sectionName = name;
    return this;
  }

  material(key) {
    if (this.materials[key]) return this.materials[key];
    const d = MATS[key];
    const map = d.tex ? this.tex[d.tex] : null;
    const common = { map, vertexColors: true, transparent: false, alphaTest: d.alphaTest ?? 0, side: d.double ? THREE.DoubleSide : THREE.FrontSide };
    const m = d.basic
      ? new THREE.MeshBasicMaterial({ ...common, toneMapped: false, fog: true })
      : new THREE.MeshToonMaterial({ ...common, gradientMap: this.gradient });
    if (d.decal) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    m.name = `city-${key}`;
    this.materials[key] = m;
    return m;
  }

  _batch(mat) {
    const key = `${this.sectionName}|${mat}`;
    let b = this.batches.get(key);
    if (!b) {
      b = { mat, section: this.sectionName, pos: [], nor: [], uv: [], col: [], idx: [] };
      this.batches.set(key, b);
    }
    return b;
  }

  _lines() {
    let l = this.lines.get(this.sectionName);
    if (!l) this.lines.set(this.sectionName, (l = []));
    return l;
  }

  /** Quad: corners BL, BR, TR, TL (counter-clockwise seen from the front), uv per corner. */
  quad(mat, p, n, uv, color) {
    const b = this._batch(mat);
    const base = b.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      b.pos.push(p[i][0], p[i][1], p[i][2]);
      b.nor.push(n[0], n[1], n[2]);
      b.uv.push(uv[i][0], uv[i][1]);
      b.col.push(color.r, color.g, color.b);
    }
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  _color(tint) {
    return tint instanceof THREE.Color ? tint : new THREE.Color(tint ?? 0xffffff);
  }

  /**
   * Box faces. mats: { side, top, bottom } (null = skip face), or one key for all.
   * skip: set of 'px','nx','py','ny','pz','nz' to leave out (hidden faces).
   */
  boxFaces(x0, y0, z0, x1, y1, z1, { mat = 'concrete', top, bottom = null, tint, topTint, skip = null, uvOff = [0, 0] } = {}) {
    const side = mat;
    top = top === undefined ? mat : top;
    const col = this._color(tint);
    const tcol = topTint !== undefined ? this._color(topTint) : col;
    const T = (k) => (k && MATS[k].tile) || 1;
    const [ou, ov] = uvOff;
    const face = (k, m, corners, n, uvs, c) => {
      if (!m || (skip && skip.has(k))) return;
      const t = T(m);
      this.quad(m, corners, n, uvs.map(([u, v]) => [(u + ou) / t, (v + ov) / t]), c);
    };
    face('px', side, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [[-z1, y0], [-z0, y0], [-z0, y1], [-z1, y1]], col);
    face('nx', side, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[z0, y0], [z1, y0], [z1, y1], [z0, y1]], col);
    face('pz', side, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], col);
    face('nz', side, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [[-x1, y0], [-x0, y0], [-x0, y1], [-x1, y1]], col);
    face('py', top, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]], tcol);
    face('ny', bottom, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], col);
    this.stats.boxes++;
  }

  outline(x0, y0, z0, x1, y1, z1, e = 0.008) {
    const L = this._lines();
    x0 -= e; y0 -= e; z0 -= e; x1 += e; y1 += e; z1 += e;
    const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) L.push(...c[a], ...c[b]);
  }

  line(a, b) {
    this._lines().push(a[0], a[1], a[2], b[0], b[1], b[2]);
  }

  /** Invisible collider (AABB). */
  collider(x0, y0, z0, x1, y1, z1, type = 'solid', extra = null) {
    const box = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    const c = this.collision.add(box, { type });
    if (extra) Object.assign(c, extra);
    this.level.blocks.push(c);
    this.stats.colliders++;
    return c;
  }

  /** Solid box: visual + collider. Coordinates are min/max corners. */
  solid(x0, y0, z0, x1, y1, z1, o = {}) {
    this.boxFaces(x0, y0, z0, x1, y1, z1, o);
    if (o.outline !== false) this.outline(x0, y0, z0, x1, y1, z1);
    return this.collider(x0, y0, z0, x1, y1, z1, o.type ?? 'solid');
  }

  /** Visual-only box. */
  deco(x0, y0, z0, x1, y1, z1, o = {}) {
    this.boxFaces(x0, y0, z0, x1, y1, z1, o);
    if (o.outline) this.outline(x0, y0, z0, x1, y1, z1);
  }

  /** Arbitrary BufferGeometry baked into a batch. uv: 'keep' | 'world'. */
  geom(g, matrix, mat, tint, { uv = 'world', tile } = {}) {
    const b = this._batch(mat);
    const src = g.index ? g.toNonIndexed() : g;
    const P = src.attributes.position;
    const N = src.attributes.normal;
    const U = src.attributes.uv;
    const nm = new THREE.Matrix3().getNormalMatrix(matrix);
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const col = this._color(tint);
    const t = tile ?? MATS[mat].tile ?? 1;
    const base = b.pos.length / 3;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(matrix);
      n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      b.pos.push(v.x, v.y, v.z);
      b.nor.push(n.x, n.y, n.z);
      if (uv === 'keep' && U) b.uv.push(U.getX(i), U.getY(i));
      else {
        const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
        if (ay >= ax && ay >= az) b.uv.push(v.x / t, -v.z / t);
        else if (ax >= az) b.uv.push(-Math.sign(n.x) * v.z / t, v.y / t);
        else b.uv.push(Math.sign(n.z) * v.x / t, v.y / t);
      }
      b.col.push(col.r, col.g, col.b);
      b.idx.push(base + i);
    }
    if (src !== g) src.dispose();
  }

  /** Cylinder along an axis between two points. */
  cylinder(a, b, r, mat = 'metal', tint, seg = 10) {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const len = A.distanceTo(B);
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1, false);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    m.compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    this.geom(g, m, mat, tint);
    g.dispose();
  }

  /** Cable with sag between two points (ink line). */
  cable(a, b, sag = 0.6, n = 10) {
    let prev = a;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
      this.line(prev, p);
      prev = p;
    }
  }

  /**
   * Flat decal (atlas tile) on a face. normal: 'px' | 'nx' | 'pz' | 'nz' | 'py'.
   * (cx, cy, cz) = centre on the surface, w x h in metres.
   */
  decal(atlas, tile, cx, cy, cz, normal, w, h, { tint = 0xffffff, rot = 0, off = 0.025 } = {}) {
    const [cols, rows] = ATLAS[atlas];
    const u0 = (tile % cols) / cols;
    const u1 = u0 + 1 / cols;
    const row = Math.floor(tile / cols);
    const v1 = 1 - row / rows;
    const v0 = v1 - 1 / rows;
    const hw = w / 2;
    const hh = h / 2;
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const local = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => [x * cr - y * sr, x * sr + y * cr]);
    let p;
    let n;
    switch (normal) {
      case 'px': p = local.map(([x, y]) => [cx + off, cy + y, cz - x]); n = [1, 0, 0]; break;
      case 'nx': p = local.map(([x, y]) => [cx - off, cy + y, cz + x]); n = [-1, 0, 0]; break;
      case 'pz': p = local.map(([x, y]) => [cx + x, cy + y, cz + off]); n = [0, 0, 1]; break;
      case 'nz': p = local.map(([x, y]) => [cx - x, cy + y, cz - off]); n = [0, 0, -1]; break;
      default: p = local.map(([x, y]) => [cx + x, cy + off, cz - y]); n = [0, 1, 0];
    }
    this.quad(atlas, p, n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], this._color(tint));
    this.stats.decals++;
  }

  // -------------------------------------------------------------------------------
  // Composite helpers
  // -------------------------------------------------------------------------------

  /**
   * Building block: collider = full box; ground floor band (concrete / brick / shop),
   * facade above, roof on top, a rooftop lip. Returns the collider.
   */
  building(x0, z0, x1, z1, h, { tint = 0xf2d8ec, wall = 'facade', base = 'concrete', baseTint = 0xd8d2e2, baseH = 3, roof = 'roof', lip = true, collide = true, details = true, y0 = 0 } = {}) {
    const c = collide ? this.collider(x0, y0, z0, x1, y0 + h, z1, 'building') : null;
    const bh = Math.min(baseH, h);
    if (bh > 0) this.boxFaces(x0, y0, z0, x1, y0 + bh, z1, { mat: base, top: null, tint: baseTint });
    if (h > bh) this.boxFaces(x0, y0 + bh, z0, x1, y0 + h, z1, { mat: wall, top: roof, tint, topTint: 0xffffff, uvOff: [0, -bh] });
    else this.boxFaces(x0, y0, z0, x1, y0 + h, z1, { mat: base, side: null, top: roof, skip: new Set(['px', 'nx', 'pz', 'nz']) });
    this.outline(x0, y0, z0, x1, y0 + h, z1);
    if (lip && h > 4) {
      const t = 0.3;
      const y = y0 + h;
      this.deco(x0, y, z0, x1, y + 0.45, z0 + t, { mat: 'concreteDark', tint: 0xe8e2f0 });
      this.deco(x0, y, z1 - t, x1, y + 0.45, z1, { mat: 'concreteDark', tint: 0xe8e2f0 });
      this.deco(x0, y, z0 + t, x0 + t, y + 0.45, z1 - t, { mat: 'concreteDark', tint: 0xe8e2f0 });
      this.deco(x1 - t, y, z0 + t, x1, y + 0.45, z1 - t, { mat: 'concreteDark', tint: 0xe8e2f0 });
    }
    if (details && h > 7) this._facadeDetails(x0, z0, x1, z1, h, y0);
    return c;
  }

  /** AC units, pipes and small balconies on a building's faces (visual only). */
  _facadeDetails(x0, z0, x1, z1, h, y0) {
    const r = this.r;
    const faces = [
      ['pz', (s) => [x0 + s * (x1 - x0), z1]], ['nz', (s) => [x0 + s * (x1 - x0), z0]],
      ['px', (s) => [x1, z0 + s * (z1 - z0)]], ['nx', (s) => [x0, z0 + s * (z1 - z0)]],
    ];
    for (const [f, at] of faces) {
      const len = f === 'pz' || f === 'nz' ? x1 - x0 : z1 - z0;
      const n = Math.floor(len / 7);
      for (let i = 0; i < n; i++) {
        if (r() < 0.45) continue;
        const [x, z] = at((i + 0.5 + (r() - 0.5) * 0.3) / Math.max(1, n));
        const y = y0 + 4 + Math.floor(r() * Math.max(1, (h - 6) / 3)) * 3;
        const out = 0.55;
        const w = 0.9;
        const hh = 0.6;
        const o = { mat: 'metal', tint: 0xe6e9f0, outline: true };
        if (f === 'pz') this.deco(x - w / 2, y, z, x + w / 2, y + hh, z + out, o);
        if (f === 'nz') this.deco(x - w / 2, y, z - out, x + w / 2, y + hh, z, o);
        if (f === 'px') this.deco(x, y, z - w / 2, x + out, y + hh, z + w / 2, o);
        if (f === 'nx') this.deco(x - out, y, z - w / 2, x, y + hh, z + w / 2, o);
      }
    }
  }

  /**
   * Straight wall run with openings. axis 'x': runs along x at z = c (thickness t centred
   * on c unless `inside` offsets it); 'z': along z at x = c. openings: [[a, b], ...].
   */
  wallRun(axis, c, from, to, y0, h, t, { openings = [], mat = 'concrete', tint, top, collide = true, type = 'wall', align = 0 } = {}) {
    const segs = [];
    let a = from;
    for (const [o0, o1] of [...openings].sort((p, q) => p[0] - q[0])) {
      if (o0 > a) segs.push([a, o0]);
      a = Math.max(a, o1);
    }
    if (a < to) segs.push([a, to]);
    const c0 = c - t / 2 + align * t / 2;
    const c1 = c0 + t;
    for (const [s0, s1] of segs) {
      if (s1 - s0 < 0.01) continue;
      const box = axis === 'x' ? [s0, y0, c0, s1, y0 + h, c1] : [c0, y0, s0, c1, y0 + h, s1];
      if (collide) this.solid(...box, { mat, tint, top, type });
      else this.deco(...box, { mat, tint, top, outline: true });
    }
  }

  /** Chain-link fence along a line (collider: thin full-height box). */
  fence(axis, c, from, to, h = 3.2, { openings = [], y0 = 0 } = {}) {
    const t = 0.08;
    const segs = [];
    let a = from;
    for (const [o0, o1] of [...openings].sort((p, q) => p[0] - q[0])) {
      if (o0 > a) segs.push([a, o0]);
      a = Math.max(a, o1);
    }
    if (a < to) segs.push([a, to]);
    for (const [s0, s1] of segs) {
      const box = axis === 'x' ? [s0, y0, c - t / 2, s1, y0 + h, c + t / 2] : [c - t / 2, y0, s0, c + t / 2, y0 + h, s1];
      this.collider(...box, 'fence');
      // mesh panel (both sides via double-sided material)
      if (axis === 'x') this.quad('chain', [[s0, y0, c], [s1, y0, c], [s1, y0 + h, c], [s0, y0 + h, c]], [0, 0, 1], [[s0, y0], [s1, y0], [s1, y0 + h], [s0, y0 + h]], this._color(0xffffff));
      else this.quad('chain', [[c, y0, s1], [c, y0, s0], [c, y0 + h, s0], [c, y0 + h, s1]], [1, 0, 0], [[-s1, y0], [-s0, y0], [-s0, y0 + h], [-s1, y0 + h]], this._color(0xffffff));
      // posts + top rail
      const n = Math.max(1, Math.round((s1 - s0) / 2.5));
      for (let i = 0; i <= n; i++) {
        const s = s0 + ((s1 - s0) * i) / n;
        const p = axis === 'x' ? [s, c] : [c, s];
        this.cylinder([p[0], y0, p[1]], [p[0], y0 + h + 0.05, p[1]], 0.045, 'paint', 0x6a6580, 6);
      }
      const A = axis === 'x' ? [s0, y0 + h, c] : [c, y0 + h, s0];
      const B = axis === 'x' ? [s1, y0 + h, c] : [c, y0 + h, s1];
      this.cylinder(A, B, 0.035, 'paint', 0x6a6580, 6);
    }
  }

  /** Metal railing (posts + rails) with a thin collider. */
  railing(axis, c, from, to, y0, { h = 1.1, openings = [], tint = 0x8a83a6, collide = true } = {}) {
    const segs = [];
    let a = from;
    for (const [o0, o1] of [...openings].sort((p, q) => p[0] - q[0])) {
      if (o0 > a) segs.push([a, o0]);
      a = Math.max(a, o1);
    }
    if (a < to) segs.push([a, to]);
    const t = 0.12;
    for (const [s0, s1] of segs) {
      if (collide) {
        const box = axis === 'x' ? [s0, y0, c - t / 2, s1, y0 + h, c + t / 2] : [c - t / 2, y0, s0, c + t / 2, y0 + h, s1];
        this.collider(...box, 'railing');
      }
      const n = Math.max(1, Math.round((s1 - s0) / 1.5));
      for (let i = 0; i <= n; i++) {
        const s = s0 + ((s1 - s0) * i) / n;
        const p = axis === 'x' ? [s, c] : [c, s];
        this.cylinder([p[0], y0, p[1]], [p[0], y0 + h, p[1]], 0.04, 'paint', tint, 6);
      }
      for (const yy of [h, h * 0.5]) {
        const A = axis === 'x' ? [s0, y0 + yy, c] : [c, y0 + yy, s0];
        const B = axis === 'x' ? [s1, y0 + yy, c] : [c, y0 + yy, s1];
        this.cylinder(A, B, 0.035, 'paint', tint, 6);
      }
    }
  }

  /**
   * Straight stair flight inside [x0,x1] x [z0,z1] rising from y0 to y1 toward `dir`
   * ('-z' | '+z' | '-x' | '+x'). Risers <= maxRise (auto step-up is 0.42 m).
   */
  stairs(x0, z0, x1, z1, y0, y1, dir, { maxRise = 0.4, mat = 'concrete', tint = 0xe4dfec } = {}) {
    const n = Math.ceil((y1 - y0) / maxRise - 1e-6);
    const rise = (y1 - y0) / n;
    const along = dir[1] === 'z' ? [z0, z1] : [x0, x1];
    const len = along[1] - along[0];
    const step = len / n;
    for (let i = 0; i < n; i++) {
      const top = y0 + rise * (i + 1);
      // i = 0 is the lowest step, at the start of the run (opposite end to `dir`)
      const k = dir[0] === '-' ? n - 1 - i : i;
      const a = along[0] + step * k;
      const b = a + step;
      if (dir[1] === 'z') this.solid(x0, y0, a, x1, top, b, { mat, tint });
      else this.solid(a, y0, z0, b, top, z1, { mat, tint });
    }
  }

  /** Shipping container (solid) with corrugated walls and door end detail. */
  container(x0, y0, z0, x1, z1, { tint = 0xff6b5a, h = 2.6, doors = 'px' } = {}) {
    const c = this.solid(x0, y0, z0, x1, y0 + h, z1, { mat: 'container', tint, top: 'container', type: 'container' });
    // door bars
    const bars = 4;
    for (let i = 1; i <= bars; i++) {
      if (doors === 'px' || doors === 'nx') {
        const x = doors === 'px' ? x1 + 0.03 : x0 - 0.03;
        const z = z0 + ((z1 - z0) * i) / (bars + 1);
        this.cylinder([x, y0 + 0.15, z], [x, y0 + h - 0.15, z], 0.03, 'paint', 0x3a3050, 5);
      } else {
        const z = doors === 'pz' ? z1 + 0.03 : z0 - 0.03;
        const x = x0 + ((x1 - x0) * i) / (bars + 1);
        this.cylinder([x, y0 + 0.15, z], [x, y0 + h - 0.15, z], 0.03, 'paint', 0x3a3050, 5);
      }
    }
    return c;
  }

  /** Jersey barrier: sloped concrete profile (visual) + box collider, hazard band. */
  barrier(axis, cx, cz, len, { h = 0.85, d = 0.6, tint = 0xf2eef6 } = {}) {
    const hw = d / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw * 0.75, h * 0.3);
    shape.lineTo(hw * 0.35, h);
    shape.lineTo(-hw * 0.35, h);
    shape.lineTo(-hw * 0.75, h * 0.3);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
    const m = new THREE.Matrix4();
    if (axis === 'x') m.makeRotationY(Math.PI / 2).setPosition(cx - len / 2, 0, cz);
    else m.makeTranslation(cx, 0, cz - len / 2);
    this.geom(g, m, 'concrete', tint);
    g.dispose();
    const box = axis === 'x' ? [cx - len / 2, 0, cz - hw, cx + len / 2, h, cz + hw] : [cx - hw, 0, cz - len / 2, cx + hw, h, cz + len / 2];
    // hazard band (decal-like strip)
    if (axis === 'x') {
      this.deco(cx - len / 2, h * 0.55, cz - hw * 0.62, cx + len / 2, h * 0.72, cz + hw * 0.62, { mat: 'hazard', top: null });
    } else {
      this.deco(cx - hw * 0.62, h * 0.55, cz - len / 2, cx + hw * 0.62, h * 0.72, cz + len / 2, { mat: 'hazard', top: null });
    }
    this.outline(...box);
    return this.collider(...box, 'barrier');
  }

  /** Street lamp (visual): pole, arm, glowing head. */
  lamp(x, z, { y = 0, h = 5.5, dir = [0, 1], color = 0xfff1c4 } = {}) {
    this.cylinder([x, y, z], [x, y + h, z], 0.08, 'paint', 0x4a4560, 8);
    const ax = x + dir[0] * 1.1;
    const az = z + dir[1] * 1.1;
    this.cylinder([x, y + h, z], [ax, y + h + 0.1, az], 0.05, 'paint', 0x4a4560, 6);
    this.deco(ax - 0.25, y + h - 0.12, az - 0.18, ax + 0.25, y + h + 0.05, az + 0.18, { mat: 'paint', tint: 0x4a4560 });
    this.deco(ax - 0.2, y + h - 0.16, az - 0.14, ax + 0.2, y + h - 0.12, az + 0.14, { mat: 'glow', tint: color });
  }

  /** Neon sign: atlas tile on a dark panel, facing `normal`. */
  neonSign(tile, cx, cy, cz, normal, w, h, { bracket = true } = {}) {
    const d = 0.12;
    if (normal === 'pz' || normal === 'nz') {
      const z0 = normal === 'pz' ? cz : cz - d;
      this.deco(cx - w / 2, cy - h / 2, z0, cx + w / 2, cy + h / 2, z0 + d, { mat: 'paint', tint: 0x2a2140 });
      this.decal('neon', tile, cx, cy, normal === 'pz' ? cz + d : cz - d, normal, w * 0.98, h * 0.98, { off: 0.01 });
    } else {
      const x0 = normal === 'px' ? cx : cx - d;
      this.deco(x0, cy - h / 2, cz - w / 2, x0 + d, cy + h / 2, cz + w / 2, { mat: 'paint', tint: 0x2a2140 });
      this.decal('neon', tile, normal === 'px' ? cx + d : cx - d, cy, cz, normal, w * 0.98, h * 0.98, { off: 0.01 });
    }
    if (bracket) this.outline(cx - 0.02, cy - h / 2, cz - 0.02, cx + 0.02, cy + h / 2, cz + 0.02, 0);
  }

  /** Billboard on two legs with a poster-atlas / graffiti tile face. */
  billboard(cx, y, cz, normal, w, h, atlas, tile, base = 0) {
    const leg = (dx) => {
      if (normal === 'pz' || normal === 'nz') this.cylinder([cx + dx, base, cz], [cx + dx, y + 0.2, cz], 0.12, 'paint', 0x5a5370, 8);
      else this.cylinder([cx, base, cz + dx], [cx, y + 0.2, cz + dx], 0.12, 'paint', 0x5a5370, 8);
    };
    leg(-w * 0.3);
    leg(w * 0.3);
    if (normal === 'pz' || normal === 'nz') this.deco(cx - w / 2 - 0.15, y, cz - 0.15, cx + w / 2 + 0.15, y + h + 0.3, cz + 0.15, { mat: 'paint', tint: 0x2a2140, outline: true });
    else this.deco(cx - 0.15, y, cz - w / 2 - 0.15, cx + 0.15, y + h + 0.3, cz + w / 2 + 0.15, { mat: 'paint', tint: 0x2a2140, outline: true });
    const off = 0.16;
    const p = { pz: [cx, cz + off], nz: [cx, cz - off], px: [cx + off, cz], nx: [cx - off, cz] }[normal];
    if (atlas === 'neon') this.decal('neon', tile, p[0], y + 0.15 + h / 2, p[1], normal, w, h, { off: 0.005 });
    else this.decal(atlas, tile, p[0], y + 0.15 + h / 2, p[1], normal, w, h, { off: 0.005 });
  }

  /** Rectangles of `outer` not covered by `holes` (all [x0, z0, x1, z1]). */
  static subtract(outer, holes) {
    const xs = new Set([outer[0], outer[2]]);
    const zs = new Set([outer[1], outer[3]]);
    for (const h of holes) {
      for (const x of [h[0], h[2]]) if (x > outer[0] && x < outer[2]) xs.add(x);
      for (const z of [h[1], h[3]]) if (z > outer[1] && z < outer[3]) zs.add(z);
    }
    const X = [...xs].sort((a, b) => a - b);
    const Z = [...zs].sort((a, b) => a - b);
    const inHole = (x, z) => holes.some((h) => x > h[0] && x < h[2] && z > h[1] && z < h[3]);
    const rows = [];
    for (let j = 0; j < Z.length - 1; j++) {
      const row = [];
      let start = null;
      for (let i = 0; i < X.length - 1; i++) {
        const free = !inHole((X[i] + X[i + 1]) / 2, (Z[j] + Z[j + 1]) / 2);
        if (free && start === null) start = X[i];
        if (!free && start !== null) { row.push([start, X[i]]); start = null; }
      }
      if (start !== null) row.push([start, X[X.length - 1]]);
      rows.push({ z0: Z[j], z1: Z[j + 1], row });
    }
    // merge identical consecutive rows
    const out = [];
    let open = [];
    for (const { z0, z1, row } of rows) {
      const next = [];
      for (const [a, b] of row) {
        const o = open.find((r) => r[0] === a && r[2] === b && r[3] === z0);
        if (o) { o[3] = z1; next.push(o); } else { const r = [a, z0, b, z1]; out.push(r); next.push(r); }
      }
      open = next;
    }
    return out;
  }

  /** Floor slab (top at yTop, thickness t) over `outer` minus holes. */
  slab(outer, holes, yTop, { t = 0.4, mat = 'concrete', top = 'concreteDark', tint = 0xe0dbe8 } = {}) {
    for (const [x0, z0, x1, z1] of CityKit.subtract(outer, holes)) this.solid(x0, yTop - t, z0, x1, yTop, z1, { mat, top, tint, type: 'floor' });
  }

  /** Merge every batch into meshes and add them (plus ink lines) to the level group. */
  finalize() {
    const group = this.level.group;
    const meshes = [];
    for (const b of this.batches.values()) {
      if (!b.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g.setIndex(b.idx);
      g.computeBoundingSphere();
      g.computeBoundingBox();
      const mesh = new THREE.Mesh(g, this.material(b.mat));
      mesh.name = `city-${b.section}-${b.mat}`;
      mesh.castShadow = !MATS[b.mat].noShadow && !MATS[b.mat].basic;
      mesh.receiveShadow = !MATS[b.mat].basic;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      group.add(mesh);
      meshes.push(mesh);
    }
    const lineMat = new THREE.LineBasicMaterial({ color: 0x1b1530, transparent: true, opacity: 0.55, fog: true });
    for (const [section, arr] of this.lines) {
      if (!arr.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      g.computeBoundingSphere();
      const l = new THREE.LineSegments(g, lineMat);
      l.name = `city-${section}-ink`;
      l.matrixAutoUpdate = false;
      group.add(l);
      meshes.push(l);
    }
    this.batches.clear();
    this.lines.clear();
    let tris = 0;
    for (const m of meshes) if (m.isMesh) tris += m.geometry.index.count / 3;
    this.stats.meshes = meshes.length;
    this.stats.triangles = tris;
    return meshes;
  }
}
