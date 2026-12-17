import * as THREE from 'three';
import { GRAFFITI as G, NEON } from './CityTextures.js';

// SECTION A — Urban Parkour District (z +14 -> -112, travel mostly toward -Z).
//
// Route (every step uses the existing movement set; heights from PARKOUR limits):
//   courtyard (spawn) -> alley: jersey barrier 0.85 m (vault), pallet stack 0.6 m
//   (vault), brick wall 1.35 m x 1.0 m (mantle, drop off the back), duct with 1.6 m
//   clearance (crouch / slide under)
//   -> construction yard: dumpster 1.3 m (mantle) -> container 2.6 m (mantle +1.3)
//      [or pallets 1.0 m -> container +1.6] -> run along the container -> garage wall
//      +2.0 m (running wall climb) onto the 4.6 m roofs
//   -> garage roof: duct 0.9 m (vault) -> plank bridge over a 2 m gap
//   -> roof R2: raised roof +1.4 m (mantle) -> SWING BAR 1 over a 1.8 m gap
//   -> roof R3 -> viaduct deck +1.3 m (mantle, only at the gap in the railing)
//   -> along the track: trolley 0.95 m (vault), equipment housing 1.5 m (mantle)
//   -> gap in the north railing: drop 2.9 m onto roof R4 -> pipes 0.75 m (vault)
//   -> SWING BAR 2 over a 1.8 m gap onto the skatepark terrace (Section B).
// Boundaries: buildings (>= 4.6 m walls), 3.2 m fences, 1.0 m roof parapets that
// can't be vaulted (no landing within reach behind them) or mantled (0.3 m thick),
// viaduct railings and closed gates. Gaps / streets below are out of bounds
// (respawn at the last checkpoint).

const TINT = {
  pink: 0xf7c6e6, lilac: 0xd9c8ff, sky: 0xbfd8ff, cream: 0xfff0c9, mint: 0xc8f2e6,
  peach: 0xffd2c2, grey: 0xe6e0f0, brickRed: 0xe39a92, brickPurple: 0xbca2e0,
};

/** Swing bar gantry: two posts from the street, a cross tube and the bar (visual). */
function swingGantry(k, x0, x1, z, y, groundY = 0) {
  const r = 0.045;
  k.cylinder([x0 - 0.2, groundY, z], [x0 - 0.2, y + 0.45, z], 0.11, 'paint', 0xffd23f, 8);
  k.cylinder([x1 + 0.2, groundY, z], [x1 + 0.2, y + 0.45, z], 0.11, 'paint', 0xffd23f, 8);
  k.cylinder([x0 - 0.2, y + 0.45, z], [x1 + 0.2, y + 0.45, z], 0.08, 'paint', 0xffd23f, 8);
  k.cylinder([x0 - 0.25, y - r, z], [x1 + 0.25, y - r, z], r, 'paint', 0xd8d8e8, 10); // the bar (top at y)
  // hazard bands on the posts
  for (const x of [x0 - 0.2, x1 + 0.2]) k.deco(x - 0.13, y - 0.6, z - 0.13, x + 0.13, y - 0.2, z + 0.13, { mat: 'hazard', top: null });
}

export function buildSectionA(k, route) {
  k.section('A');
  // ---------------------------------------------------------------- floors (visual)
  k.quad('tiles', [[-6, 0.012, 14], [6, 0.012, 14], [6, 0.012, 4], [-6, 0.012, 4]], [0, 1, 0], [[-3, -7], [3, -7], [3, -2], [-3, -2]], k._color(0xffffff));
  k.quad('concrete', [[-9, 0.012, -26], [8, 0.012, -26], [8, 0.012, -46], [-9, 0.012, -46]], [0, 1, 0], [[-9 / 4, 26 / 4], [2, 26 / 4], [2, 46 / 4], [-9 / 4, 46 / 4]], k._color(0xe8e2ee));

  // ---------------------------------------------------------------- start courtyard
  k.building(-10, 14, 10, 26, 12, { tint: TINT.pink });
  k.building(-20, 4, -6, 14, 10, { tint: TINT.lilac });
  k.building(6, 4, 20, 14, 14, { tint: TINT.sky });
  // vending machines (pink / blue), bench, bins
  k.solid(-5.9, 0, 7, -5.1, 1.9, 8, { mat: 'paint', tint: 0xff4fb8 });
  k.deco(-5.1, 0.6, 7.1, -5.06, 1.8, 7.9, { mat: 'glow', tint: 0xffd6f0 });
  k.solid(-5.9, 0, 8.15, -5.1, 1.9, 9.15, { mat: 'paint', tint: 0x3fa8ff });
  k.deco(-5.1, 0.6, 8.25, -5.06, 1.8, 9.05, { mat: 'glow', tint: 0xd6f0ff });
  k.solid(2.8, 0, 11.6, 5.2, 0.5, 12.1, { mat: 'wood', tint: 0xffffff });
  k.cylinder([5.3, 0, 6.2], [5.3, 1.0, 6.2], 0.32, 'paint', 0x7a3cf0, 10);
  k.collider(4.98, 0, 5.88, 5.62, 1.0, 6.52);
  k.lamp(4.6, 5.2, { dir: [-1, 0] });
  k.lamp(-4.6, 12.6, { dir: [1, 0] });
  // START banner over the alley mouth + murals
  k.deco(-2.4, 5.2, 3.85, 2.4, 6.6, 4.1, { mat: 'paint', tint: 0x2a2140, outline: true });
  k.decal('neon', NEON.start, 0, 5.9, 4.1, 'pz', 2.6, 1.3, { off: 0.012 });
  k.decal('graffiti', G.tag0, 6, 2.6, 9.5, 'nx', 6, 3.6);
  k.decal('graffiti', G.cat, -6, 3.4, 11.2, 'px', 3.2, 3.2);
  k.decal('graffiti', G.stars, -6, 1.4, 5.6, 'px', 2.4, 2.4);
  k.decal('posters', 0, -2, 1.5, 13.99, 'nz', 0.9, 1.35);
  k.decal('posters', 4, -0.8, 1.5, 13.99, 'nz', 0.9, 1.35);
  k.decal('graffiti', G.tag3, 3, 3, 13.99, 'nz', 5, 3);
  k.decal('graffiti', G.arrow, 0, 0.02, 6.5, 'py', 1.6, 1.6, { rot: -Math.PI / 2, tint: 0xffffff });
  k.cable([-6, 8.5, 12], [6, 9.5, 6], 0.9);
  k.cable([-6, 9.0, 6], [6, 9.0, 12], 0.7);

  // ---------------------------------------------------------------- alley (x -2.4..2.4)
  k.building(-18, -26, -2.4, 4, 9, { tint: TINT.cream });
  k.building(2.4, -26, 16, 4, 11, { tint: TINT.mint, wall: 'brick', base: 'brick', baseTint: TINT.brickPurple });
  // 1) jersey barrier (vault)
  k.barrier('x', 0, -3, 4.8, { h: 0.85, d: 0.6 });
  // 2) pallet stack (low vault)
  k.solid(-2.4, 0, -10.5, 2.4, 0.6, -9.5, { mat: 'wood', tint: 0xffffff });
  // 3) brick wall (mantle, then drop off the back)
  k.solid(-2.4, 0, -17, 2.4, 1.35, -16, { mat: 'brick', tint: TINT.brickRed, top: 'concreteDark' });
  k.decal('graffiti', G.tag1, 0, 0.7, -16, 'pz', 3.4, 1.25);
  // 4) duct with 1.6 m clearance (crouch / slide under)
  k.solid(-2.4, 1.6, -22.4, 2.4, 2.4, -21.8, { mat: 'metal', tint: 0xcfd6e6 });
  k.deco(-2.4, 1.6, -21.79, 2.4, 1.78, -21.76, { mat: 'hazard', top: null });
  k.cylinder([-2.4, 2.9, -22.1], [2.4, 2.9, -22.1], 0.25, 'metal', 0xb8c0d8, 10);
  // alley dressing: graffiti both walls, posters, pipes, trash, fire escape, cables
  [[-2.4, 'px', -6, G.tag2, 4, 2.6], [-2.4, 'px', -13, G.wave, 4, 2.4], [-2.4, 'px', -20, G.catPink, 2.6, 2.6],
    [2.4, 'nx', 0, G.tag4, 4.4, 2.8], [2.4, 'nx', -7.5, G.crown, 2.2, 2.2], [2.4, 'nx', -13.5, G.tag5, 4.4, 2.8], [2.4, 'nx', -24, G.chevrons, 2.2, 2.2]]
    .forEach(([x, n, z, t, w, h]) => k.decal('graffiti', t, x, 1.0 + h / 2, z, n, w, h));
  for (const [z, p] of [[-4.8, 1], [-12, 2], [-18.5, 5]]) k.decal('posters', p, 2.4, 1.6, z, 'nx', 0.8, 1.2);
  k.cylinder([-2.25, 0, -8], [-2.25, 9, -8], 0.09, 'metal', 0x9aa0b8, 8);
  k.cylinder([2.25, 0, -18.8], [2.25, 11, -18.8], 0.09, 'metal', 0x9aa0b8, 8);
  for (const [x, z] of [[-1.9, -6.5], [-2.0, -14], [1.8, -19.6], [1.9, -12.2]]) k.deco(x - 0.3, 0, z - 0.25, x + 0.3, 0.42, z + 0.25, { mat: 'paint', tint: 0x2a2140, outline: true });
  for (let i = 0; i < 4; i++) {
    const y = 3.2 + i * 2.6;
    k.deco(1.4, y, -12.2, 2.4, y + 0.08, -9.8, { mat: 'paint', tint: 0x4a4560, outline: true });
    k.cylinder([1.4, y, -12.2], [1.4, y + 1.0, -12.2], 0.03, 'paint', 0x4a4560, 5);
    k.cylinder([1.4, y, -9.8], [1.4, y + 1.0, -9.8], 0.03, 'paint', 0x4a4560, 5);
    k.cylinder([1.4, y + 1.0, -12.2], [1.4, y + 1.0, -9.8], 0.03, 'paint', 0x4a4560, 5);
  }
  k.neonSign(NEON.open, 2.4, 4.2, -4.5, 'nx', 1.8, 0.9);
  for (const z of [-2, -9, -15, -21]) k.cable([-2.4, 6.5 + (z % 3) * 0.3, z], [2.4, 7.2, z - 1.5], 0.5);
  k.lamp(-2.0, -12.5, { y: 0, h: 4.6, dir: [1, 0] });

  // ---------------------------------------------------------------- construction yard
  // bounds: garage (west, 4.6 m), building N1 (north), fence (east), alley blocks (south)
  k.building(-9, -66, 10, -46, 10, { tint: TINT.peach });
  k.fence('z', 8, -46, -26, 3.2);
  // closed roll-up gate on N1 + graffiti
  k.deco(-1, 0, -46.12, 4, 3.4, -46, { mat: 'metal', tint: 0x9aa0b8, outline: true });
  k.deco(-1, 3.4, -46.2, 4, 3.8, -46, { mat: 'hazard', top: null });
  k.decal('graffiti', G.tag6, 1.5, 1.8, -46.12, 'pz', 4.6, 3);
  k.decal('graffiti', G.smile, -6, 2.4, -46, 'pz', 2.6, 2.6);
  // garage G1 (roof 4.6 m) — the yard's west wall
  k.building(-18, -50, -9, -26, 4.6, { tint: TINT.brickRed, wall: 'brick', base: 'concrete', baseH: 1.0, lip: false });
  k.decal('graffiti', G.tag2, -9, 3.2, -31, 'px', 5, 2.6);
  k.decal('graffiti', G.throwie, -9, 3.4, -46.5, 'px', 3, 2.2);
  // container C1 against the garage + dumpster + pallets (two ways up)
  k.container(-9, 0, -42, -3, -39.5, { tint: 0x4f7cff, doors: 'px' });
  k.decal('graffiti', G.tag5, -6, 1.4, -39.5, 'pz', 4.2, 1.9);
  k.solid(-6.2, 0, -39.5, -4.2, 1.3, -38.1, { mat: 'metal', tint: 0x3fa37a });
  k.deco(-6.25, 1.3, -39.55, -4.15, 1.38, -38.05, { mat: 'paint', tint: 0x2a8060, outline: true });
  k.solid(-2.9, 0, -42, -1.5, 1.0, -39.5, { mat: 'wood', tint: 0xffffff });
  // the climb spot: graffiti arrow pointing up the garage wall
  k.decal('graffiti', G.arrow, -9, 3.6, -40.7, 'px', 1.4, 1.4, { rot: Math.PI / 2 });
  // red steel frame (two storeys, visual beams, solid columns)
  {
    const red = 0xe2453a;
    const cols = [[2.2, -29.5], [6.8, -29.5], [2.2, -34], [6.8, -34]];
    for (const [x, z] of cols) k.solid(x - 0.15, 0, z - 0.15, x + 0.15, 6.4, z + 0.15, { mat: 'paint', tint: red });
    for (const y of [3.0, 6.1]) {
      k.deco(2.05, y, -29.65, 6.95, y + 0.3, -29.35, { mat: 'paint', tint: red, outline: true });
      k.deco(2.05, y, -34.15, 6.95, y + 0.3, -33.85, { mat: 'paint', tint: red, outline: true });
      k.deco(2.05, y, -34.15, 2.35, y + 0.3, -29.35, { mat: 'paint', tint: red, outline: true });
      k.deco(6.65, y, -34.15, 6.95, y + 0.3, -29.35, { mat: 'paint', tint: red, outline: true });
    }
    k.deco(2.2, 3.3, -34, 6.8, 3.4, -29.5, { mat: 'wood', tint: 0xffffff });
  }
  // tower crane (visual) in the NE corner
  {
    const red = 0xe2453a;
    k.solid(4.5, 0, -44.8, 7.0, 0.8, -42.3, { mat: 'concrete', tint: 0xd6d2de });
    const x = 5.75, z = -43.55, top = 30;
    for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]]) k.cylinder([x + dx, 0.8, z + dz], [x + dx, top, z + dz], 0.08, 'paint', red, 6);
    for (let y = 2; y < top; y += 2) {
      k.line([x - 0.6, y, z - 0.6], [x + 0.6, y + 2, z - 0.6]);
      k.line([x + 0.6, y, z + 0.6], [x - 0.6, y + 2, z + 0.6]);
      k.line([x - 0.6, y, z + 0.6], [x - 0.6, y + 2, z - 0.6]);
      k.line([x + 0.6, y, z - 0.6], [x + 0.6, y + 2, z + 0.6]);
    }
    k.deco(x - 0.9, top, z - 0.9, x + 0.9, top + 1.8, z + 0.9, { mat: 'paint', tint: 0xffd23f, outline: true });
    k.deco(x - 26, top + 1.8, z - 0.5, x + 8, top + 2.6, z + 0.5, { mat: 'paint', tint: red, outline: true });
    k.deco(x + 5, top + 0.6, z - 1, x + 8, top + 1.8, z + 1, { mat: 'concrete', tint: 0xb8b2c2, outline: true });
    k.cylinder([x, top + 2.6, z], [x, top + 6, z], 0.1, 'paint', red, 6);
    k.line([x, top + 6, z], [x - 26, top + 2.6, z]);
    k.line([x, top + 6, z], [x + 8, top + 2.6, z]);
    k.line([x - 18, top + 1.8, z], [x - 18, 12, z]);
    k.deco(x - 18.3, 11.4, z - 0.3, x - 17.7, 12, z + 0.3, { mat: 'paint', tint: 0xffd23f, outline: true });
  }
  // construction dressing: barrier, cement bags, pipe stack, port-a-loo, cones
  k.barrier('z', 3.5, -40, 3, { h: 1.0 });
  k.solid(-1, 0, -45.6, 1.6, 0.7, -44.2, { mat: 'paint', tint: 0xd8cfc0 });
  for (let i = 0; i < 4; i++) k.cylinder([-8.6, 0.2 + (i % 2) * 0.35, -28 - i * 0.4], [-4.6, 0.2 + (i % 2) * 0.35, -28 - i * 0.4], 0.18, 'metal', 0xaab2c8, 10);
  k.collider(-8.8, 0, -29.6, -4.4, 0.75, -27.6);
  k.solid(6.5, 0, -27.4, 7.8, 2.4, -26.2, { mat: 'paint', tint: 0x3fa8ff });
  for (const [x, z] of [[-1.5, -27.5], [1.6, -27.4], [0.5, -36], [-2.4, -36.6]]) {
    k.cylinder([x, 0, z], [x, 0.7, z], 0.14, 'paint', 0xff8a3d, 8);
  }
  k.lamp(-8.4, -33, { dir: [1, 0] });
  k.lamp(7.4, -44.5, { dir: [-1, 0] });

  // ---------------------------------------------------------------- garage roof (4.6)
  const pY = 4.6;
  const par = { mat: 'concreteDark', tint: 0xe8e2f0 };
  k.wallRun('z', -9.15, -50, -26, pY, 1.0, 0.3, { ...par, openings: [[-44, -37]] });
  k.wallRun('z', -17.85, -50, -26, pY, 1.0, 0.3, par);
  k.wallRun('x', -26.15, -18, -9, pY, 1.0, 0.3, par);
  k.wallRun('x', -49.85, -18, -9, pY, 1.0, 0.3, { ...par, openings: [[-14, -12]] });
  k.solid(-17.7, pY, -46.4, -9.3, pY + 0.9, -45.6, { mat: 'metal', tint: 0xcfd6e6 }); // rooftop duct (vault)
  k.solid(-16, pY, -32, -14, pY + 0.6, -29, { mat: 'metal', tint: 0x9fd8ff }); // skylight
  k.cylinder([-11, pY, -28], [-11, pY + 4, -28], 0.05, 'paint', 0x4a4560, 6);
  k.decal('graffiti', G.tag0, -9.3, pY + 0.5, -33, 'nx', 2.2, 0.9);

  // plank bridge over the 2 m gap (z -52..-50)
  k.solid(-13.4, pY - 0.12, -52.2, -12.6, pY, -49.8, { mat: 'wood', tint: 0xffffff });

  // ---------------------------------------------------------------- roof R2 (4.6) + raised R2b (6.0)
  k.building(-19, -59, -9, -52, 4.6, { tint: TINT.lilac, lip: false });
  k.building(-19, -66, -9, -59, 6.0, { tint: TINT.lilac, lip: false });
  k.wallRun('x', -51.85, -19, -9, pY, 1.0, 0.3, { ...par, openings: [[-14, -12]] });
  k.wallRun('z', -18.85, -59, -52, pY, 1.0, 0.3, par);
  const qY = 6.0;
  k.wallRun('z', -18.85, -66, -59, qY, 1.0, 0.3, par);
  k.wallRun('x', -65.85, -19, -9, qY, 1.0, 0.3, { ...par, openings: [[-14.15, -12.85]] });
  k.solid(-18.5, pY, -58.5, -16, pY + 2.6, -55.2, { mat: 'concrete', tint: 0xd9c8ff }); // stair hut
  k.deco(-17.7, pY, -55.22, -16.8, pY + 2.0, -55.18, { mat: 'metal', tint: 0x5a5370 });
  k.decal('graffiti', G.tag4, -12, qY - 0.7, -59, 'pz', 3.2, 1.2);
  // water tank on legs (collider box)
  k.collider(-18.4, qY, -64.6, -16.2, qY + 3.6, -62.4);
  for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]]) k.cylinder([-17.3 + dx, qY, -63.5 + dz], [-17.3 + dx, qY + 1.5, -63.5 + dz], 0.06, 'paint', 0x4a4560, 6);
  k.cylinder([-17.3, qY + 1.5, -63.5], [-17.3, qY + 3.5, -63.5], 1.05, 'wood', 0xffffff, 14);
  // swing bar 1 (gap z -67.8..-66): bar 0.6 m past the take-off edge, 1.75 m above the roof
  const bar1 = { a: new THREE.Vector3(-15, qY + 1.75, -66.6), b: new THREE.Vector3(-12, qY + 1.75, -66.6), name: 'swing-1' };
  swingGantry(k, -15, -12, -66.6, qY + 1.75);
  route.swingBars.push(bar1);
  k.neonSign(NEON.arrow, -9, qY + 2.6, -63.5, 'nx', 1.6, 0.8);
  k.decal('graffiti', G.chevrons, -13.5, 0.02 + qY, -64.6, 'py', 1.1, 1.1, { rot: Math.PI / 2 });

  // ---------------------------------------------------------------- roof R3 (6.0)
  k.building(-19, -80, -9, -67.8, 6.0, { tint: TINT.grey, lip: false });
  k.building(-9, -80, 6, -66, 9.5, { tint: TINT.pink });
  k.wallRun('z', -18.85, -80, -67.8, qY, 1.0, 0.3, par);
  k.wallRun('x', -67.95, -19, -9, qY, 1.0, 0.3, { ...par, openings: [[-14.15, -12.85]] });
  k.solid(-12, qY, -76, -10, qY + 0.8, -74.6, { mat: 'metal', tint: 0xe6e9f0 }); // AC unit
  k.solid(-18.5, qY, -78.6, -16.6, qY + 2.4, -76, { mat: 'concrete', tint: 0xc8f2e6 });
  k.decal('graffiti', G.crown, -9, qY + 2.2, -72, 'nx', 2, 2);

  // ---------------------------------------------------------------- elevated railway (deck 7.3)
  const dY = 7.3;
  k.solid(-90, 5.8, -88, 100, dY, -80, { mat: 'concrete', tint: 0xd6d0e2, top: 'concreteDark' });
  k.decal('graffiti', G.tag3, -30, 6.5, -80, 'pz', 4, 1.3);
  k.decal('graffiti', G.tag1, 30, 6.5, -80, 'pz', 4, 1.3);
  for (let x = -84; x <= 96; x += 15) {
    if (x > -21 && x < -7) continue;
    k.solid(x - 1, 0, -86, x + 1, 5.8, -82, { mat: 'concrete', tint: 0xcfc8dc });
    k.deco(x - 1.02, 0, -86.02, x + 1.02, 1.0, -81.98, { mat: 'hazard', top: null });
    k.decal('graffiti', x % 2 ? G.cat : G.catPink, x, 3.0, -81.98, 'pz', 1.9, 1.9);
  }
  k.railing('x', -80.06, -90, 100, dY, { openings: [[-16, -11]] });
  k.railing('x', -87.94, -90, 100, dY, { openings: [[12, 16.5]] });
  // tracks (visual)
  for (const z of [-82.95, -81.45, -86.55, -85.05]) k.deco(-90, dY, z - 0.05, 100, dY + 0.14, z + 0.05, { mat: 'metal', tint: 0x8a8aa0 });
  for (let x = -60; x <= 60; x += 0.9) {
    k.deco(x - 0.12, dY, -83.4, x + 0.12, dY + 0.06, -81.0, { mat: 'wood', tint: 0x9a8878 });
    if (x > 6) k.deco(x - 0.12, dY, -87.0, x + 0.12, dY + 0.06, -84.6, { mat: 'wood', tint: 0x9a8878 });
  }
  // parked train on the north track (x -40..6)
  for (const [x0, x1] of [[-40, -24.5], [-24, -8.5], [-8, 6]]) {
    k.solid(x0, dY, -87.6, x1, dY + 3.6, -84.4, { mat: 'metal', tint: 0xeceaf4 });
    k.deco(x0, dY + 1.0, -84.38, x1, dY + 1.3, -84.36, { mat: 'paint', tint: 0x9b5cff });
    k.deco(x0 + 0.4, dY + 1.7, -84.37, x1 - 0.4, dY + 2.7, -84.35, { mat: 'paint', tint: 0x2a2140 });
    for (let x = x0 + 2; x < x1 - 1; x += 4.5) k.deco(x, dY + 0.3, -84.39, x + 1.3, dY + 2.9, -84.34, { mat: 'metal', tint: 0xb8b6c8 });
    k.decal('graffiti', G.tag6, (x0 + x1) / 2, dY + 0.75, -84.34, 'pz', 4, 1.2);
  }
  // closed maintenance gates (west: across the free lane; east: whole deck)
  k.fence('z', -22, -84.4, -80.06, 3.0, { y0: dY });
  k.fence('z', 24, -87.94, -80.06, 3.0, { y0: dY });
  // track obstacles: trolley (vault), equipment housing across the deck (mantle)
  k.solid(-4.55, dY, -84.4, -3.45, dY + 0.95, -80.06, { mat: 'paint', tint: 0xffd23f });
  k.solid(7.5, dY, -87.94, 9.0, dY + 1.5, -80.06, { mat: 'metal', tint: 0xb8c0d8 });
  k.decal('graffiti', G.tag2, 7.5, dY + 0.8, -84, 'nx', 4, 1.3);
  // catenary masts + wires (visual)
  for (let x = -80; x <= 90; x += 20) {
    k.cylinder([x, dY, -88.3], [x, dY + 6, -88.3], 0.1, 'paint', 0x6a6580, 6);
    k.cylinder([x, dY + 5.6, -88.3], [x, dY + 5.6, -81.5], 0.06, 'paint', 0x6a6580, 6);
  }
  k.line([-90, dY + 5.2, -82.2], [100, dY + 5.2, -82.2]);
  k.line([-90, dY + 5.2, -85.8], [100, dY + 5.2, -85.8]);
  k.neonSign(NEON.arrow, 20, dY + 2.2, -80.2, 'pz', 1.6, 0.8);

  // ---------------------------------------------------------------- roof R4 (4.4) and swing 2
  const rY = 4.4;
  k.building(8, -100, 22, -88, rY, { tint: TINT.sky, lip: false });
  k.building(22, -112, 34, -88, 12, { tint: TINT.lilac });
  k.wallRun('z', 8.15, -100, -88, rY, 1.0, 0.3, par);
  k.wallRun('x', -99.85, 8, 22, rY, 1.0, 0.3, { ...par, openings: [[14.35, 15.65]] });
  k.solid(8.3, rY, -93.6, 22, rY + 0.75, -93, { mat: 'metal', tint: 0xaab2c8 }); // pipe bundle (vault)
  for (const y of [0.2, 0.55]) k.cylinder([8.3, rY + y, -93.3], [22, rY + y, -93.3], 0.17, 'metal', 0xb8c0d8, 8);
  k.solid(17.5, rY, -98.6, 21.6, rY + 2.4, -95.4, { mat: 'concrete', tint: 0xfff0c9 });
  k.billboard(10.5, rY + 3.2, -95, 'pz', 4, 2.4, 'graffiti', G.catPink, rY);
  const bar2 = { a: new THREE.Vector3(13.5, rY + 1.75, -100.6), b: new THREE.Vector3(16.5, rY + 1.75, -100.6), name: 'swing-2' };
  swingGantry(k, 13.5, 16.5, -100.6, rY + 1.75);
  route.swingBars.push(bar2);
  k.decal('graffiti', G.chevrons, 15, 0.02 + rY, -98.8, 'py', 1.1, 1.1, { rot: Math.PI / 2 });

  // ---------------------------------------------------------------- outer streets (out of bounds)
  k.building(-34, -50, -22, -26, 14, { tint: TINT.cream });
  k.building(-34, -80, -24, -52, 11, { tint: TINT.mint });
  k.building(-34, -26, -22, 4, 12, { tint: TINT.peach });
  k.building(16, -26, 30, 4, 9, { tint: TINT.pink });
  k.building(12, -66, 26, -30, 13, { tint: TINT.grey });
  k.building(10, -80, 24, -68, 8, { tint: TINT.cream });
  // parked truck behind the yard fence (visual)
  k.deco(9.5, 0.4, -40, 12, 3.2, -32, { mat: 'paint', tint: 0xffffff, outline: true });
  k.decal('graffiti', G.tag5, 9.5, 1.9, -36, 'nx', 5, 1.8);

  // ---------------------------------------------------------------- route data
  route.zones.push([-6, 4, 6, 14], [-2.4, -26, 2.4, 4], [-9, -46, 8, -26]);
  route.checkpoints.push(
    { id: 'A0', section: 'A', name: 'Urban District — start', pos: [0, 0, 10], facing: Math.PI, box: [-6, -1, 4, 6, 3, 14] },
    { id: 'A1', section: 'A', name: 'Construction yard', pos: [0, 0, -28.5], facing: Math.PI, box: [-9, -1, -46, 8, 3, -26] },
    { id: 'A2', section: 'A', name: 'Rooftops', pos: [-12.5, pY, -38], facing: Math.PI, box: [-17.7, pY - 0.2, -45, -9.3, pY + 2.5, -27] },
    { id: 'A3', section: 'A', name: 'Rooftops — after the swing', pos: [-13.5, qY, -71.5], facing: Math.PI, box: [-18.7, qY - 0.2, -79.5, -9, qY + 2.5, -68.2] },
    { id: 'A4', section: 'A', name: 'Elevated railway', pos: [-12, dY, -82.3], facing: Math.PI / 2, box: [-16, dY - 0.2, -84.4, -5, dY + 2.5, -80.06] },
    { id: 'A5', section: 'A', name: 'Last rooftop', pos: [15, rY, -90.5], facing: Math.PI, box: [8.3, rY - 0.2, -99.7, 22, rY + 2.5, -88] },
  );
}
