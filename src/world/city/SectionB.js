import * as THREE from 'three';
import { GRAFFITI as G, NEON } from './CityTextures.js';

// SECTION B — Skate Park Arena (x -25..25, z -112..-160, floor y = 0).
//
// Entered from the terrace (4.4 m) via the stairs under the SKATE arch. Wide open
// centre around a raised bowl, quarter / half pipes on the west and north, an
// elevated stand on the east (2.4 m: stairs or running wall climb), containers,
// ledges and rails. Collision is boxes only: pipe and bowl curves are visual; the
// walkable / climbable parts are steps and decks underneath them.
//
// Cover (existing Cover System: faces >= 0.9 m, solid from 0.45 to 0.85 m):
//   low  (0.9-1.45 m): jersey barriers 1.0 m, ledges 1.0 m, bowl rim 1.4 m
//   high (>= 1.45 m):  utility boxes 1.6 m, containers 2.6 m, columns, stand 2.4 m,
//                      pipe decks 1.8 m
// spread so every part of the open centre is within a few metres of cover, with
// several approach paths and elevations (floor, ledges, decks, stand, container top,
// terrace). No enemies / encounters: layout only.

/**
 * Curved transition (visual): profile s = R sin t, y = R (1 - cos t), t in [0, pi/2],
 * from the toe (s = 0) toward the wall (s = R). axis: direction of the run ('x' | 'z');
 * dir: +1 / -1 = which way s grows along the other horizontal axis.
 */
export function transition(k, axis, toe, dir, from, to, R, { y0 = 0, mat = 'skate', tint = 0xffffff, seg = 8 } = {}) {
  const pts = [];
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * (Math.PI / 2);
    pts.push([R * Math.sin(t), y0 + R * (1 - Math.cos(t)), t]);
  }
  const W = (run, s, y) => (axis === 'x' ? [run, y, toe + dir * s] : [toe + dir * s, y, run]);
  for (let i = 0; i < seg; i++) {
    const [s0, y0a, t0] = pts[i];
    const [s1, y1a, t1] = pts[i + 1];
    const tm = (t0 + t1) / 2;
    // normal: toward the open side (back toward the toe) and up
    const ns = -Math.sin(tm) * dir;
    const ny = Math.cos(tm);
    const n = axis === 'x' ? [0, ny, ns] : [ns, ny, 0];
    let quad = [W(from, s0, y0a), W(to, s0, y0a), W(to, s1, y1a), W(from, s1, y1a)];
    const a = new THREE.Vector3(...quad[1]).sub(new THREE.Vector3(...quad[0]));
    const b = new THREE.Vector3(...quad[2]).sub(new THREE.Vector3(...quad[0]));
    if (a.cross(b).dot(new THREE.Vector3(...n)) < 0) quad = [quad[1], quad[0], quad[3], quad[2]];
    const L = (s0 + s1) / 2;
    k.quad(mat, quad, n, [[from / 6, L / 6], [to / 6, L / 6], [to / 6, (L + 0.2) / 6], [from / 6, (L + 0.2) / 6]], k._color(tint));
  }
}

/**
 * Quarter pipe: radius R (= deck height), deck depth `deck` behind the curve.
 * Collision: a 0.3 m step under the lower curve, then the deck block (its face 1.5 m
 * above the step: mantle) — or a running wall climb from the floor straight onto it.
 */
function quarterPipe(k, axis, toe, dir, from, to, { R = 1.8, deck = 2.2, tint = 0xffffff } = {}) {
  transition(k, axis, toe, dir, from, to, R, { tint });
  const s = (v) => toe + dir * v;
  const span = (a, b) => [Math.min(s(a), s(b)), Math.max(s(a), s(b))];
  const box = (sa, sb, y0, y1, o) => {
    const [c0, c1] = span(sa, sb);
    return axis === 'x' ? k.solid(from, y0, c0, to, y1, c1, o) : k.solid(c0, y0, from, c1, y1, to, o);
  };
  const hidden = (sa, sb, y0, y1) => {
    const [c0, c1] = span(sa, sb);
    return axis === 'x' ? k.collider(from, y0, c0, to, y1, c1, 'ramp') : k.collider(c0, y0, from, c1, y1, to, 'ramp');
  };
  hidden(0.73, 1.24, 0, 0.3); // step under the curve
  hidden(1.24, R, 0, R); // lid over the upper curve (flush with the deck)
  box(R, R + deck, 0, R, { mat: 'concrete', top: 'skate', tint: 0xdcd6e6 }); // deck
  // coping + side caps
  const cp = s(R);
  if (axis === 'x') k.cylinder([from, R, cp], [to, R, cp], 0.05, 'metal', 0xd8d8e8, 8);
  else k.cylinder([cp, R, from], [cp, R, to], 0.05, 'metal', 0xd8d8e8, 8);
  for (const run of [from, to]) {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * (Math.PI / 2);
      const t1 = ((i + 1) / n) * (Math.PI / 2);
      const sa = R * Math.sin(t0), sb = R * Math.sin(t1);
      const ya = R * (1 - Math.cos(t0)), yb = R * (1 - Math.cos(t1));
      // vertical sliver from the floor to the curve (side cap), both faces
      const [c0, c1] = span(sa, sb);
      const yTop = (ya + yb) / 2;
      if (axis === 'x') k.deco(run - 0.02, 0, c0, run + 0.02, yTop, c1, { mat: 'concrete', top: null, tint: 0xcfc8dc });
      else k.deco(c0, 0, run - 0.02, c1, yTop, run + 0.02, { mat: 'concrete', top: null, tint: 0xcfc8dc });
    }
  }
}

export function buildSectionB(k, route) {
  k.section('B');
  // ---------------------------------------------------------------- floor + bounds
  k.quad('skate', [[-25, 0.012, -112], [25, 0.012, -112], [25, 0.012, -160], [-25, 0.012, -160]], [0, 1, 0], [[-25 / 6, 112 / 6], [25 / 6, 112 / 6], [25 / 6, 160 / 6], [-25 / 6, 160 / 6]], k._color(0xffffff));
  k.building(-40, -112, 2, -100, 10, { tint: 0xd9c8ff });
  k.building(25, -160, 40, -112, 12, { tint: 0xbfd8ff, wall: 'brick', base: 'brick', baseTint: 0xbca2e0 });
  k.building(-40, -160, -25, -112, 10, { tint: 0xf7c6e6 });
  // hoarding to Section C (gate in the middle, with a vault barrier across it)
  k.wallRun('x', -160, -25, 25, 0, 3.0, 0.2, { openings: [[-2.5, 2.5]], mat: 'wood', tint: 0xb59ad6, type: 'hoarding' });
  k.barrier('x', 0, -160, 5.0, { h: 0.85, d: 0.6 });
  for (const x of [-2.75, 2.75]) {
    k.solid(x - 0.25, 0, -160.25, x + 0.25, 4.2, -159.75, { mat: 'hazard', tint: 0xffffff });
  }
  k.deco(-3, 4.2, -160.3, 3, 4.8, -159.7, { mat: 'paint', tint: 0x2a2140, outline: true });
  k.decal('neon', NEON.danger, 0, 4.5, -159.7, 'pz', 1.2, 0.6, { off: 0.01 });
  [[-21, G.tag0], [-15, G.cat], [-10, G.tag4], [9, G.tag6], [15, G.crown], [21, G.tag2]].forEach(([x, t]) => k.decal('graffiti', t, x, 1.7, -159.9, 'pz', 4, 2.6));

  // ---------------------------------------------------------------- terrace (4.4) = Section B entry
  const tY = 4.4;
  k.building(2, -112, 22, -101.8, tY, { tint: 0xfff0c9, lip: false, wall: 'brick', base: 'concrete', baseH: 1.2, baseTint: 0xe8e2ee });
  const par = { mat: 'concreteDark', tint: 0xe8e2f0 };
  k.wallRun('x', -101.95, 2, 22, tY, 1.0, 0.3, { ...par, openings: [[14.35, 15.65]] });
  k.wallRun('z', 2.15, -112, -101.8, tY, 1.0, 0.3, par);
  k.railing('x', -111.94, 2, 22, tY, { openings: [[10, 16]] });
  k.stairs(10, -117.6, 16, -112, 0, tY, '+z', { maxRise: 0.34 });
  // SKATE arch over the stairs
  for (const x of [9.6, 16.4]) k.solid(x - 0.2, tY, -112.2, x + 0.2, tY + 4.2, -111.8, { mat: 'paint', tint: 0xff4fb8 });
  k.deco(9.4, tY + 4.2, -112.25, 16.6, tY + 5.6, -111.75, { mat: 'paint', tint: 0x2a2140, outline: true });
  k.decal('neon', NEON.skate, 13, tY + 4.9, -111.75, 'pz', 2.8, 1.35, { off: 0.01 });
  k.decal('neon', NEON.skate, 13, tY + 4.9, -112.25, 'nz', 2.8, 1.35, { off: 0.01 });
  k.decal('graffiti', G.wave, 7, 2.2, -112, 'nz', 8, 3.4);
  k.decal('graffiti', G.tag3, 19.5, 2.2, -112, 'nz', 4, 2.6);
  k.decal('posters', 3, 17.5, 1.4, -112, 'nz', 0.9, 1.35);

  // ---------------------------------------------------------------- bowl (raised, rim 1.4 m)
  const rim = 1.4;
  const O = [-8, -143, 8, -127];
  const I = [-6, -141, 6, -129];
  k.solid(O[0], 0, O[1], O[2], rim, I[1], { mat: 'concrete', top: 'skate', tint: 0xe4dfec });
  k.solid(O[0], 0, I[3], O[2], rim, O[3], { mat: 'concrete', top: 'skate', tint: 0xe4dfec });
  k.solid(O[0], 0, I[1], I[0], rim, I[3], { mat: 'concrete', top: 'skate', tint: 0xe4dfec });
  k.solid(I[2], 0, I[1], O[2], rim, I[3], { mat: 'concrete', top: 'skate', tint: 0xe4dfec });
  k.quad('skate', [[I[0], 0.02, I[3]], [I[2], 0.02, I[3]], [I[2], 0.02, I[1]], [I[0], 0.02, I[1]]], [0, 1, 0], [[0, 0], [2, 0], [2, 2], [0, 2]], k._color(0xcfe6ff));
  transition(k, 'x', I[1] + 0.5, -1, I[0], I[2], 0.5, { tint: 0xcfe6ff });
  transition(k, 'x', I[3] - 0.5, 1, I[0], I[2], 0.5, { tint: 0xcfe6ff });
  transition(k, 'z', I[0] + 0.5, -1, I[1], I[3], 0.5, { tint: 0xcfe6ff });
  transition(k, 'z', I[2] - 0.5, 1, I[1], I[3], 0.5, { tint: 0xcfe6ff });
  k.cylinder([I[0], rim, I[1]], [I[2], rim, I[1]], 0.05, 'metal', 0xd8d8e8, 8);
  k.cylinder([I[0], rim, I[3]], [I[2], rim, I[3]], 0.05, 'metal', 0xd8d8e8, 8);
  k.cylinder([I[0], rim, I[1]], [I[0], rim, I[3]], 0.05, 'metal', 0xd8d8e8, 8);
  k.cylinder([I[2], rim, I[1]], [I[2], rim, I[3]], 0.05, 'metal', 0xd8d8e8, 8);
  k.decal('graffiti', G.tag1, 0, 0.7, O[3], 'pz', 6, 1.3);
  k.decal('graffiti', G.tag5, 0, 0.7, O[1], 'nz', 6, 1.3);
  k.decal('graffiti', G.catPink, O[0], 0.7, -135, 'nx', 1.3, 1.3);
  k.decal('graffiti', G.crown, O[2], 0.7, -135, 'px', 1.3, 1.3);
  k.decal('graffiti', G.cat, 0, 0.025, -135, 'py', 4.5, 4.5, { off: 0.03 });

  // ---------------------------------------------------------------- pipes
  quarterPipe(k, 'z', -21.2, -1, -142, -118, { deck: 1.999 }); // west wall (deck to x -25)
  quarterPipe(k, 'x', -155.2, -1, -22, -8, { deck: 2.699 }); // half pipe: north side
  quarterPipe(k, 'x', -151.2, 1, -22, -8, { deck: 2.2 }); // half pipe: south side
  k.decal('graffiti', G.tag2, -15, 1.0, -147.0, 'pz', 5, 1.6);
  k.decal('graffiti', G.wave, -25, 4.6, -130, 'px', 8, 3);
  k.decal('graffiti', G.tag6, -25, 4.2, -150, 'px', 5, 3);

  // ---------------------------------------------------------------- elevated stand (east, 2.4 m)
  const sY = 2.4;
  k.solid(18, 0, -148, 25, sY, -128, { mat: 'concrete', top: 'tiles', tint: 0xd9c8ff });
  k.stairs(14.5, -135, 18, -131, 0, sY, '+x', { maxRise: 0.34 });
  k.railing('z', 18.1, -148, -128, sY, { openings: [[-135, -131], [-143, -138.5]] });
  for (const z of [-146, -140, -134, -129.5]) k.solid(24.1, sY, z - 0.2, 24.5, sY + 4, z + 0.2, { mat: 'paint', tint: 0x9b5cff });
  k.deco(19, sY + 4, -148, 25, sY + 4.3, -128, { mat: 'metal', tint: 0xe6e0f0, outline: true });
  k.decal('graffiti', G.tag4, 18, 1.2, -144, 'nx', 4, 1.8);
  k.decal('graffiti', G.arrow, 18, 1.2, -140.7, 'nx', 1.4, 1.4, { rot: Math.PI / 2 });
  for (const z of [-145, -141, -127.5]) if (z < -128.5) k.solid(22.5, sY, z - 1.2, 23.0, sY + 0.5, z + 1.2, { mat: 'wood', tint: 0xffffff });

  // ---------------------------------------------------------------- containers (high cover / elevation)
  k.container(-18, 0, -124, -12, -121.5, { tint: 0xff6b5a, doors: 'px' });
  k.decal('graffiti', G.throwie, -15, 1.3, -121.5, 'pz', 3.6, 2);
  k.container(13, 0, -158, 15.5, -152, { tint: 0x9b5cff, doors: 'pz' });
  k.container(13, 2.6, -158, 15.5, -155, { tint: 0x3fa8ff, doors: 'nz' });
  k.solid(11.6, 0, -155.4, 13, 1.2, -154, { mat: 'wood', tint: 0xffffff }); // crate: way up the container
  k.decal('graffiti', G.tag0, 13, 1.3, -155, 'nx', 4.4, 1.9);

  // ---------------------------------------------------------------- low cover: barriers, ledges
  const bar = (axis, x, z) => k.barrier(axis, x, z, 3, { h: 1.0, d: 0.6 });
  bar('x', -13, -145.5);
  bar('z', 9, -124);
  bar('x', 6, -151.5);
  bar('z', -12, -135);
  bar('x', -4, -120);
  bar('x', 3, -146.5);
  bar('z', 20.5, -152);
  k.solid(-12.5, 0, -128.2, -9.5, 1.0, -127, { mat: 'concrete', top: 'metal', tint: 0xcfe6ff }); // manual pad
  k.solid(9.5, 0, -128, 10.7, 1.0, -125, { mat: 'concrete', top: 'metal', tint: 0xffd2c2 });
  // high cover: utility boxes
  for (const [x, z, t] of [[-18.3, -132.5, 0x40e0c0], [11, -140.5, 0xffd23f], [-2, -150.5, 0x40e0c0], [-20, -113.8, 0xffd23f]]) {
    k.solid(x - 0.7, 0, z - 0.45, x + 0.7, 1.6, z + 0.45, { mat: 'metal', tint: t });
    k.decal('posters', 6, x, 1.0, z + 0.45, 'pz', 0.5, 0.7);
  }
  // columns + truss billboard (high cover)
  for (const [x, z] of [[-6, -116], [0, -116]]) {
    k.solid(x - 0.5, 0, z - 0.5, x + 0.5, 5.4, z + 0.5, { mat: 'concrete', tint: 0xe4dfec });
    k.deco(x - 0.52, 0, z - 0.52, x + 0.52, 0.9, z + 0.52, { mat: 'hazard', top: null });
  }
  k.deco(-7, 5.4, -116.6, 1, 6.2, -115.4, { mat: 'paint', tint: 0x2a2140, outline: true });
  k.decal('posters', 0, -3, 5.8, -116.6, 'nz', 1.2, 0.8, { rot: Math.PI / 2 });
  // grind rails (vault 0.6 m)
  const rail = (axis, x, z, len) => {
    const h = 0.6;
    if (axis === 'z') {
      k.collider(x - 0.05, 0, z - len / 2, x + 0.05, h, z + len / 2, 'rail');
      k.cylinder([x, h - 0.04, z - len / 2], [x, h - 0.04, z + len / 2], 0.04, 'metal', 0xffd23f, 8);
      for (const zz of [z - len / 2 + 0.2, z + len / 2 - 0.2]) k.cylinder([x, 0, zz], [x, h, zz], 0.035, 'metal', 0x6a6580, 6);
    } else {
      k.collider(x - len / 2, 0, z - 0.05, x + len / 2, h, z + 0.05, 'rail');
      k.cylinder([x - len / 2, h - 0.04, z], [x + len / 2, h - 0.04, z], 0.04, 'metal', 0xffd23f, 8);
      for (const xx of [x - len / 2 + 0.2, x + len / 2 - 0.2]) k.cylinder([xx, 0, z], [xx, h, z], 0.035, 'metal', 0x6a6580, 6);
    }
  };
  rail('z', 6.5, -120.5, 4);
  rail('x', -16, -139.5, 4);
  // benches, bins, lamps, floodlights
  for (const [x0, z0, x1, z1] of [[24.3, -126, 24.8, -121], [-20, -112.9, -16, -112.4], [-6, -112.9, -2.5, -112.4]]) k.solid(x0, 0, z0, x1, 0.5, z1, { mat: 'wood', tint: 0xffffff });
  for (const [x, z] of [[-23.4, -113.6], [23.4, -158.4]]) {
    k.cylinder([x, 0, z], [x, 12, z], 0.18, 'paint', 0x4a4560, 8);
    k.collider(x - 0.2, 0, z - 0.2, x + 0.2, 12, z + 0.2);
    k.deco(x - 1.2, 12, z - 0.3, x + 1.2, 13.2, z + 0.3, { mat: 'paint', tint: 0x2a2140, outline: true });
    k.deco(x - 1.1, 12.1, z + (z > -130 ? -0.32 : 0.3), x + 1.1, 13.1, z + (z > -130 ? -0.3 : 0.32), { mat: 'glow', tint: 0xfff6dc });
  }
  for (const [x, z, d] of [[-22.5, -144.5, [1, 0]], [22.5, -116, [-1, 0]], [-5, -158.5, [0, 1]], [6, -113, [0, -1]]]) k.lamp(x, z, { dir: d });
  // landmark billboard on the east building
  k.billboard(31, 12 + 1.2, -136, 'nx', 10, 5, 'neon', NEON.cat, 12);
  k.decal('graffiti', G.catPink, 25, 6, -122, 'nx', 4.5, 4.5);
  k.decal('graffiti', G.tag3, 25, 3, -146, 'nx', 7, 3.4);
  k.decal('graffiti', G.stars, -25, 7, -118, 'px', 3, 3);
  for (const [x, z] of [[-30, -170], [30, -170]]) k.cable([x, 9, -112], [x * 0.2, 7.5, -159.9], 1.2);

  // ---------------------------------------------------------------- route data
  route.zones.push([-25, -160, 25, -112]);
  route.checkpoints.push(
    { id: 'B0', section: 'B', name: 'Skate Park', pos: [15, tY, -104.5], facing: Math.PI, box: [2.3, tY - 0.2, -111.9, 22, tY + 2.5, -102.1] },
    { id: 'B1', section: 'B', name: 'Skate Park — arena floor', pos: [13, 0, -120], facing: Math.PI, box: [-25, -1, -160, 25, 1.2, -118] },
  );
}
