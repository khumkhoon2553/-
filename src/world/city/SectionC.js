import { GRAFFITI as G, NEON } from './CityTextures.js';
import { CityKit } from './CityKit.js';

// SECTION C — Multi-Story Boss Structure (x -24..24, z -170..-216).
//
// An unfinished concrete frame around an OPEN CENTRAL VOID that widens with height
// (a terraced atrium): L1 (4 m) void 26 x 22 m, L2 (8 m) 33 x 29 m, L3 (12 m)
// 40 x 36 m, roof strip L4 (16 m) on the north side with the END point. The ground
// floor centre (26 x 22 m, open to the sky) is the future boss arena — nothing is
// built in it; every climb sits at its edges.
//
// Floor-to-floor routes (stairs always; parkour as alternatives):
//   L0 -> L1  east stairs | west: running wall climb 2.0 m onto formwork, wall climb
//             2.0 m onto L1 | south: mantle 1.35 -> 1.35 -> 1.3 (block chain)
//   L1 -> L2  west stairs | east strip: mantle chain 1.35 / 1.35 / 1.3 (run south)
//   L2 -> L3  east stairs | north strip: mantle chain (run west) | I-beam across the void
//             (0.5 m wide, with a suspended platform) links the west and east L2 rings
//   L3 -> L4  north stairs to the roof strip -> END platform
// Each upper void edge steps back 3.5 m, so the strip in front of the next floor's
// edge is open to the sky (room for the climbs). Outer edges: walls (L0) and 1.1 m
// parapets that can't be vaulted (4 m drop behind). Falling into the void lands in
// the arena (in bounds).

const O = [-24, -216, 24, -170];
const V1 = [-13, -204, 13, -182];
const V2 = [-16.5, -207.5, 16.5, -178.5];
const V3 = [-20, -211, 20, -175];
const L4 = [-24, -216, 24, -213.5];

const S01 = [19.5, -189.4, 23, -184]; // L0 -> L1 (east)
const S12 = [-23, -189.4, -19.5, -184]; // L1 -> L2 (west)
const S23 = [20.3, -189.4, 23.7, -184]; // L2 -> L3 (east)
const S34 = [6, -215.6, 11.4, -212.2]; // L3 -> L4 (north, rising toward -x: lands on the END side)
const S34hole = [6, -215.6, 11.4, -213.5];

const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function buildSectionC(k, route) {
  k.section('C');
  // ---------------------------------------------------------------- approach street + neighbours
  k.quad('asphalt', [[-24, 0.012, -160], [24, 0.012, -160], [24, 0.012, -170], [-24, 0.012, -170]], [0, 1, 0], [[-4, 26.7], [4, 26.7], [4, 28.3], [-4, 28.3]], k._color(0xffffff));
  for (let x = -20; x <= 20; x += 5) k.deco(x - 1.2, 0, -165.1, x + 1.2, 0.02, -164.9, { mat: 'glow', tint: 0xf0f0f0 });
  k.building(-40, -216, -24, -160, 9, { tint: 0xc8f2e6 });
  k.building(24, -216, 40, -160, 9, { tint: 0xffd2c2 });
  k.building(-40, -240, 40, -216, 10, { tint: 0xd9c8ff, details: false });
  for (const [x, z] of [[-8, -168.5], [8, -168.5], [-15, -162], [15, -162]]) k.cylinder([x, 0, z], [x, 0.75, z], 0.16, 'paint', 0xff8a3d, 8);
  k.lamp(-22.5, -165, { dir: [1, 0] });
  k.lamp(22.5, -165, { dir: [-1, 0] });
  // overpass crossing high above the street (landmark, unreachable)
  k.deco(-160, 13, -168, 160, 14.2, -161, { mat: 'concrete', tint: 0xd6d0e2, outline: true });
  k.deco(-160, 14.2, -168, 160, 15.1, -167.7, { mat: 'concreteDark', tint: 0xe6e0f0 });
  k.deco(-160, 14.2, -161.3, 160, 15.1, -161, { mat: 'concreteDark', tint: 0xe6e0f0 });
  for (const x of [-100, -52, 52, 100]) k.deco(x - 1.2, 0, -166, x + 1.2, 13, -163, { mat: 'concrete', tint: 0xcfc8dc, outline: true });
  k.decal('graffiti', G.tag1, -10, 13.6, -161, 'pz', 6, 1.1);
  k.decal('graffiti', G.tag3, 12, 13.6, -161, 'pz', 6, 1.1);
  k.decal('graffiti', G.crown, 0, 13.6, -161, 'pz', 1.1, 1.1);

  // ---------------------------------------------------------------- slabs
  const slabO = { mat: 'concrete', top: 'concreteDark', tint: 0xe0dbe8 };
  k.quad('concrete', [[-23.6, 0.012, -170.4], [23.6, 0.012, -170.4], [23.6, 0.012, -215.6], [-23.6, 0.012, -215.6]], [0, 1, 0], [[-6, 42.6], [6, 42.6], [6, 53.9], [-6, 53.9]], k._color(0xd6d0de));
  k.slab(O, [V1, S01], 4, slabO);
  k.slab(O, [V2, S12], 8, slabO);
  k.slab(O, [V3, S23], 12, slabO);
  k.slab(L4, [S34hole], 16, slabO);

  // ---------------------------------------------------------------- stairs
  k.stairs(...S01, 0, 4, '-z', { maxRise: 0.34 });
  k.stairs(...S12, 4, 8, '-z', { maxRise: 0.34 });
  k.stairs(...S23, 8, 12, '-z', { maxRise: 0.34 });
  k.stairs(...S34, 12, 16, '-x', { maxRise: 0.34 });
  // Stairwell guard walls on the outer side: without them the upper steps are within
  // step-up reach of the parapet tops (walkable escape along the outer edge).
  k.solid(-23.75, 4, -189.4, -23, 7.6, -184, { mat: 'concrete', tint: 0xc8c0d6 });
  k.solid(23.7, 8, -189.4, 24, 11.6, -184, { mat: 'concrete', tint: 0xc8c0d6 });
  k.solid(6, 12, -215.75, 11.4, 15.6, -215.6, { mat: 'concrete', tint: 0xc8c0d6 });

  // ---------------------------------------------------------------- outer walls / parapets
  const wall = { mat: 'concrete', tint: 0xd8d2e2 };
  k.wallRun('x', -170.2, -24, 24, 0, 3.6, 0.4, { ...wall, openings: [[-4, 4]] });
  k.wallRun('x', -215.8, -24, 24, 0, 3.6, 0.4, wall);
  k.wallRun('z', -23.8, -215.6, -170.4, 0, 3.6, 0.4, wall);
  k.wallRun('z', 23.8, -215.6, -170.4, 0, 3.6, 0.4, wall);
  const par = { mat: 'concreteDark', tint: 0xe8e2f0 };
  for (const y of [4, 8, 12]) {
    k.wallRun('x', -170.125, -24, 24, y, 1.1, 0.25, par);
    k.wallRun('x', -215.875, -24, 24, y, 1.1, 0.25, par);
    k.wallRun('z', -23.875, -215.75, -170.25, y, 1.1, 0.25, par);
    k.wallRun('z', 23.875, -215.75, -170.25, y, 1.1, 0.25, par);
  }
  k.wallRun('x', -215.875, -24, 24, 16, 1.1, 0.25, par);
  k.wallRun('z', -23.875, -215.75, -213.5, 16, 1.1, 0.25, par);
  k.wallRun('z', 23.875, -215.75, -213.5, 16, 1.1, 0.25, par);
  k.railing('x', -213.56, -23.75, 23.75, 16, { openings: [[6, 11.4]], tint: 0xffd23f });
  // entrance canopy + graffiti on the facade
  k.deco(-5, 3.6, -170.6, 5, 4.0, -169.0, { mat: 'paint', tint: 0x2a2140, outline: true });
  k.decal('graffiti', G.tag0, -14, 1.8, -170.4, 'pz', 7, 2.6);
  k.decal('graffiti', G.tag6, 14, 1.8, -170.4, 'pz', 7, 2.6);
  k.decal('graffiti', G.catPink, -8, 2, -170.4, 'pz', 2.6, 2.6);
  k.decal('graffiti', G.crown, 8, 2, -170.4, 'pz', 2.4, 2.4);
  k.neonSign(NEON.danger, 0, 4.6, -169.95, 'pz', 2.4, 1.1);

  // ---------------------------------------------------------------- parkour climbs
  const cmat = { mat: 'concrete', tint: 0xc8c0d6 };
  const form = { mat: 'wood', tint: 0xf3dcb0 };
  // L0 -> L1 west: formwork block 2.0 m, then 2.0 m to L1 (core under the slab edge)
  k.solid(-14, 0, -197, -13, 3.6, -191, cmat);
  k.solid(-13, 0, -197, -9, 2.0, -191, form);
  k.decal('graffiti', G.arrow, -9, 1.0, -194, 'px', 1.4, 1.4, { rot: Math.PI / 2 });
  // L0 -> L1 south: block chain 1.35 / 2.7 / slab 4.0
  k.solid(-6, 0, -182, -1, 3.6, -181, cmat);
  k.solid(-6, 0, -184.5, -1, 2.7, -182, cmat); // 2.5 m deep steps
  k.solid(-6, 0, -187, -1, 1.35, -184.5, { mat: 'metal', tint: 0x9aa0b8 });
  // L1 -> L2 east strip chain (2.5 m deep steps: run-up between mantles), run toward -z
  k.solid(13, 4, -208.5, 16.5, 7.6, -207.5, cmat);
  k.solid(13, 4, -207.5, 16.5, 6.7, -205, cmat);
  k.solid(13, 4, -205, 16.5, 5.35, -202.5, form);
  // L2 -> L3 north strip chain, run toward -x onto the L3 west wing
  k.solid(-21, 8, -211, -20, 11.6, -207.5, cmat);
  k.solid(-20, 8, -211, -17.5, 10.7, -207.5, cmat);
  k.solid(-17.5, 8, -211, -15, 9.35, -207.5, form);
  // I-beam across the void at L2 + suspended platform
  k.solid(-16.5, 7.6, -193.25, 16.5, 8.0, -192.75, { mat: 'paint', tint: 0xe2453a });
  k.deco(-16.5, 7.3, -193.1, 16.5, 7.6, -192.9, { mat: 'paint', tint: 0xb8352c });
  k.solid(-2.5, 7.7, -195.5, 2.5, 8.0, -190.5, { mat: 'wood', tint: 0xffffff });
  for (const [x, z] of [[-2.4, -195.4], [2.4, -195.4], [2.4, -190.6], [-2.4, -190.6]]) k.line([x, 8.0, z], [x * 0.3, 19, z * 0.5 + -193 * 0.5]);

  // ---------------------------------------------------------------- pillars (keep-outs: stairs, holes, climbs)
  const pillars = [];
  const add = (y0, y1, x, z, keep) => {
    const r = [x - 0.4, z - 0.4, x + 0.4, z + 0.4];
    if (keep.some((q) => overlaps(r, q))) return;
    pillars.push([x, z]);
    k.solid(x - 0.4, y0, z - 0.4, x + 0.4, y1, z + 0.4, { mat: 'concrete', tint: 0xd0c8dc });
  };
  {
    const keep = [S01, [-14, -197, -9, -191], [-6, -187, -1, -181], [-4.5, -182, 4.5, -170]];
    for (const x of [-13.6, 13.6]) for (const z of [-185, -190, -195, -200]) add(0, 3.6, x, z, keep);
    for (const z of [-181.4, -204.6]) for (const x of [-10, -5, 0, 5, 10]) add(0, 3.6, x, z, keep);
    for (const x of [-18.5, 18.5]) for (const z of [-178, -186, -194, -202, -210]) add(0, 3.6, x, z, keep);
    for (const z of [-175.5, -210.5]) for (const x of [-12, -7, 7, 12]) add(0, 3.6, x, z, keep);
  }
  {
    const keep = [S12, S01, [13, -208.5, 16.5, -202.5]];
    for (const x of [-17.1, 17.1]) for (const z of [-182, -188, -194, -200, -206]) add(4, 7.6, x, z, keep);
    for (const z of [-177.9, -208.1]) for (const x of [-12, -6, 0, 6, 12]) add(4, 7.6, x, z, keep);
    for (const x of [-21, 21]) for (const z of [-178, -194, -210]) add(4, 7.6, x, z, keep);
  }
  {
    const keep = [S23, S12, [-21, -211, -15, -207.5], [-17.5, -194, -16.5, -192], [16.5, -194, 17.5, -192]];
    for (const x of [-20.6, 20.6]) for (const z of [-180, -187, -194, -201, -208]) add(8, 11.6, x, z, keep);
    for (const z of [-174.4, -211.6]) for (const x of [-14, -7, 0, 7, 14]) add(8, 11.6, x, z, keep);
  }
  {
    const keep = [S34, S23];
    for (const x of [-20, -14, -8, -2, 14, 20]) add(12, 15.6, x, -214.1, keep);
  }

  // ---------------------------------------------------------------- void edge railings (partial, temporary)
  k.railing('x', -178.44, -16.5, 16.5, 8, { openings: [[-8, 8]], tint: 0xffd23f });
  k.railing('x', -174.94, -20, 20, 12, { openings: [[-10, 10]], tint: 0xffd23f });
  k.railing('z', -20.06, -207.5, -175, 12, { openings: [[-200, -186]], tint: 0xffd23f });

  // ---------------------------------------------------------------- exposed steel frame above the void
  const red = 0xe2453a;
  for (const [x, z] of [[-20, -211], [20, -211], [-20, -175], [20, -175]]) k.deco(x - 0.3, 12, z - 0.3, x + 0.3, 19.6, z + 0.3, { mat: 'paint', tint: red, outline: true });
  k.deco(-20.3, 19.3, -211.3, 20.3, 19.9, -210.7, { mat: 'paint', tint: red, outline: true });
  k.deco(-20.3, 19.3, -175.3, 20.3, 19.9, -174.7, { mat: 'paint', tint: red, outline: true });
  k.deco(-20.3, 19.3, -211.3, -19.7, 19.9, -174.7, { mat: 'paint', tint: red, outline: true });
  k.deco(19.7, 19.3, -211.3, 20.3, 19.9, -174.7, { mat: 'paint', tint: red, outline: true });
  for (const z of [-202, -193, -184]) k.deco(-20.3, 19.3, z - 0.25, 20.3, 19.8, z + 0.25, { mat: 'paint', tint: 0xb8352c, outline: true });
  // steel I-beam edges along the V1 / V2 slab edges (visual)
  for (const [V, y] of [[V1, 3.45], [V2, 7.45], [V3, 11.45]]) {
    k.deco(V[0], y, V[1] - 0.12, V[2], y + 0.15, V[1], { mat: 'paint', tint: 0xb8352c });
    k.deco(V[0], y, V[3], V[2], y + 0.15, V[3] + 0.12, { mat: 'paint', tint: 0xb8352c });
  }
  // cantilever scaffold on the south facade (visual, above the entrance)
  for (let x = -22; x <= 22; x += 2.75) k.cylinder([x, 4.4, -169.0], [x, 16.4, -169.0], 0.04, 'metal', 0xaab2c8, 6);
  for (let y = 4.4; y <= 16.5; y += 2) {
    k.cylinder([-22, y, -169.0], [22, y, -169.0], 0.035, 'metal', 0xaab2c8, 6);
    k.deco(-22, y - 0.06, -169.6, 22, y, -169.05, { mat: 'wood', tint: 0xffffff });
  }
  k.quad('chain', [[-22, 5, -168.95], [22, 5, -168.95], [22, 16, -168.95], [-22, 16, -168.95]], [0, 0, 1], [[-22, 5], [22, 5], [22, 16], [-22, 16]], k._color(0xc39bff));
  // tower crane NE (visual) with a hook over the arena
  {
    const x = 30;
    const z = -206;
    const top = 38;
    for (const [dx, dz] of [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]]) k.cylinder([x + dx, 9, z + dz], [x + dx, top, z + dz], 0.09, 'paint', red, 6);
    for (let y = 9; y < top; y += 2.2) {
      k.line([x - 0.7, y, z - 0.7], [x + 0.7, y + 2.2, z - 0.7]);
      k.line([x - 0.7, y, z + 0.7], [x + 0.7, y + 2.2, z + 0.7]);
    }
    k.deco(x - 1, top, z - 1, x + 1, top + 2, z + 1, { mat: 'paint', tint: 0xffd23f, outline: true });
    k.deco(x - 42, top + 2, z - 0.6, x + 9, top + 2.9, z + 0.6, { mat: 'paint', tint: red, outline: true });
    k.deco(x + 5, top + 0.8, z - 1.1, x + 9, top + 2, z + 1.1, { mat: 'concrete', tint: 0xb8b2c2, outline: true });
    k.line([x, top + 7, z], [x - 42, top + 2.9, z]);
    k.line([x, top + 7, z], [x + 9, top + 2.9, z]);
    k.cylinder([x, top + 2.9, z], [x, top + 7, z], 0.1, 'paint', red, 6);
    k.line([x - 30, top + 2, z + 13 * 0], [x - 30, 24, -193]);
    k.deco(x - 30.6, 22.8, -193.6, x - 29.4, 24, -192.4, { mat: 'paint', tint: 0xffd23f, outline: true });
  }

  // ---------------------------------------------------------------- arena dressing (edges only, centre open)
  k.decal('graffiti', G.cat, 0, 0.03, -193, 'py', 12, 12, { off: 0.03, tint: 0xffffff });
  for (const [x0, z0, x1, z1] of [[-13, -182.3, 13, -182], [-13, -204, 13, -203.7], [-13, -204, -12.7, -182], [12.7, -204, 13, -182]]) {
    k.deco(x0, 0.015, z0, x1, 0.03, z1, { mat: 'hazard', top: 'hazard' });
  }
  k.decal('graffiti', G.tag2, -13, 1.6, -186, 'px', 5, 2.4);
  k.decal('graffiti', G.tag5, 13, 1.6, -186, 'nx', 5, 2.4);
  k.decal('graffiti', G.wave, 0, 1.6, -204, 'pz', 9, 2.6);
  k.decal('graffiti', G.tag4, -16.5, 5.6, -200, 'px', 5, 2.2);
  k.decal('graffiti', G.catPink, 16.5, 5.6, -186, 'nx', 2.6, 2.6);
  k.decal('graffiti', G.tag3, 0, 9.6, -207.5, 'pz', 8, 2.4);
  k.decal('graffiti', G.crown, -20, 13.6, -193, 'px', 2.4, 2.4);
  // cement bags, rebar bundles, a skip (visual + low colliders) on the ground ring
  k.solid(-22.5, 0, -212, -19.5, 0.7, -209, { mat: 'paint', tint: 0xd8cfc0 });
  k.solid(15, 0, -214.5, 21, 1.2, -212, { mat: 'metal', tint: 0xffd23f });
  for (let i = 0; i < 6; i++) k.cylinder([-21 + i * 0.12, 0.08, -178], [-21 + i * 0.12, 0.08, -172], 0.03, 'metal', 0x8a6a5a, 4);

  // ---------------------------------------------------------------- END platform (roof L4)
  k.solid(-3, 16, -216, 3, 16.3, -213.5, { mat: 'metal', tint: 0x9b5cff, top: 'tiles' });
  k.deco(-3.2, 16.3, -215.9, 3.2, 20.2, -215.7, { mat: 'paint', tint: 0x2a2140, outline: true });
  k.decal('neon', NEON.end, 0, 18.7, -215.7, 'pz', 5.2, 2.6, { off: 0.01 });
  k.decal('neon', NEON.crown, 0, 16.9, -215.7, 'pz', 1.6, 0.8, { off: 0.01 });

  // ---------------------------------------------------------------- route data
  route.zones.push([-24, -216, 24, -160]);
  route.checkpoints.push(
    { id: 'C0', section: 'C', name: 'Construction site', pos: [0, 0, -164.5], facing: Math.PI, box: [-24, -1, -169.9, 24, 3, -160.5] },
    { id: 'C1', section: 'C', name: 'Central arena', pos: [0, 0, -186], facing: Math.PI, box: [-13, -1, -204, 13, 3, -182] },
    { id: 'C2', section: 'C', name: 'Level 1', pos: [21.25, 4, -191], facing: Math.PI, box: [-24, 3.9, -216, 24, 6.5, -170] },
    { id: 'C3', section: 'C', name: 'Level 2', pos: [-21.25, 8, -191], facing: Math.PI, box: [-24, 7.9, -216, 24, 10.5, -170] },
    { id: 'C4', section: 'C', name: 'Level 3', pos: [22, 12, -191], facing: Math.PI, box: [-24, 11.9, -216, 24, 14.5, -170] },
  );
  route.end = { name: 'END', box: [-3.5, 15.9, -216, 3.5, 19, -213.5] };
  route.pillarsC = pillars.length;
  route.cSlabs = { L1: CityKit.subtract(O, [V1, S01]).length };
}
