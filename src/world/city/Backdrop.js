import { GRAFFITI as G, NEON, rng } from './CityTextures.js';

// Distant city (visual only, no colliders except the street ground): a street grid of
// facade blocks around the playable core, a far skyline, the elevated railway running
// on into the distance, rooftop billboards / water towers. Fog fades it out.

const TINTS = [0xf7c6e6, 0xd9c8ff, 0xbfd8ff, 0xfff0c9, 0xc8f2e6, 0xffd2c2, 0xe6e0f0, 0xb5c8ff, 0xffc2e8];
const CORE = [-42, -242, 42, 28]; // x0, z0, x1, z1 — hand-built level inside

export function buildBackdrop(k) {
  k.section('Z');
  const r = rng(99);
  // street ground (the only collider here) + asphalt surface
  k.collider(-420, -1, -620, 420, 0, 260, 'ground');
  k.quad('asphalt', [[-420, 0, 260], [420, 0, 260], [420, 0, -620], [-420, 0, -620]], [0, 1, 0], [[-70, -43], [70, -43], [70, 103], [-70, 103]], k._color(0xffffff));
  // grid of blocks
  for (let gx = -214; gx <= 214; gx += 26) {
    for (let gz = 70; gz >= -360; gz -= 26) {
      const w = 14 + r() * 6;
      const d = 14 + r() * 6;
      const x0 = gx - w / 2;
      const z0 = gz - d / 2;
      const rect = [x0, z0, x0 + w, z0 + d];
      if (rect[0] < CORE[2] + 4 && rect[2] > CORE[0] - 4 && rect[1] < CORE[3] + 4 && rect[3] > CORE[1] - 4) continue;
      const dist = Math.hypot(gx, gz + 100);
      const h = 10 + r() * 22 + Math.min(40, dist / 6) * r();
      k.building(rect[0], rect[1], rect[2], rect[3], h, { tint: TINTS[Math.floor(r() * TINTS.length)], collide: false, details: dist < 120, lip: dist < 140 });
      if (r() < 0.22) {
        // rooftop billboard facing the core
        const face = Math.abs(gx) > Math.abs(gz + 100) ? (gx > 0 ? 'nx' : 'px') : (gz > -100 ? 'nz' : 'pz');
        const cx = (rect[0] + rect[2]) / 2;
        const cz = (rect[1] + rect[3]) / 2;
        const tile = [G.cat, G.tag0, G.tag3, G.crown, G.catPink, G.tag4][Math.floor(r() * 6)];
        k.billboard(cx, h + 2, cz, face, 8, 4.5, r() < 0.3 ? 'neon' : 'graffiti', r() < 0.3 ? [NEON.cat, NEON.open, NEON.crown, NEON.skate][Math.floor(r() * 4)] : tile, h);
      } else if (r() < 0.35) {
        const cx = rect[0] + 3;
        const cz = rect[1] + 3;
        k.cylinder([cx, h, cz], [cx, h + 3.2, cz], 1.3, 'wood', 0xffffff, 10);
      }
    }
  }
  // far skyline towers
  for (let i = 0; i < 18; i++) {
    const x = -260 + i * 30 + r() * 10;
    const z = -420 - r() * 60;
    const h = 60 + r() * 70;
    k.building(x, z, x + 18 + r() * 8, z + 18, h, { tint: TINTS[i % TINTS.length], collide: false, details: false, lip: false });
  }
  // elevated railway continuing east / west (visual)
  for (const [x0, x1] of [[-330, -90], [100, 330]]) {
    k.deco(x0, 5.8, -88, x1, 7.3, -80, { mat: 'concrete', tint: 0xd6d0e2, outline: true });
    for (let x = x0 + 8; x < x1; x += 15) k.deco(x - 1, 0, -86, x + 1, 5.8, -82, { mat: 'concrete', tint: 0xcfc8dc });
  }
  // a second train far east
  k.deco(150, 7.3, -83.6, 196, 10.9, -80.4, { mat: 'metal', tint: 0xeceaf4, outline: true });
  k.deco(150, 8.3, -80.38, 196, 8.6, -80.36, { mat: 'paint', tint: 0x9b5cff });
}
