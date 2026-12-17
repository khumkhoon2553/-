import * as THREE from 'three';
import { buildCity } from './city/buildCity.js';

// Level geometry. build() makes the Phase 7 graffiti city (START -> A urban parkour
// district -> B skate park -> C multi-story boss structure -> END, see world/city/);
// build({ layout: 'sandbox' }) makes the Phases 1-6 test courses (kept for testing,
// open with ?level=sandbox). Every block is tagged with a `type` so later systems can
// query it (cover, slide-under, vault, ...). Static models can be registered with
// addStaticModel().

const PALETTE = {
  ground: 0x8d939b,
  platform: 0xd6dbe2,
  route: 0xff7a33, // main parkour line
  cover: 0x3fa392, // cover (Phase 5: F to take cover)
  wall: 0x6f7784,
  tallwall: 0x5a7bd8, // tall, long, flat walls (4 m)
  slide: 0xe6b630, // slide-under obstacle (clearance below crouch height)
  crouch: 0x9b6fd6, // crouch-under obstacle (clearance below standing height)
  mantle: 0x4fa3d1, // mantle ledge (1.0-1.6 m)
  climb: 0x7b8b9e, // high wall / ledge to grab and climb (1.7-3 m)
  toohigh: 0x5a5f69, // deliberately out of reach
  vault: 0xff9f66, // future vault-height obstacle
};

function makeGridTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(0,0,0,0.10)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const t = (i / 4) * size;
    ctx.beginPath(); ctx.moveTo(t, 0); ctx.lineTo(t, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, t); ctx.lineTo(size, t); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 6;
  ctx.strokeRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Box geometry whose UVs are in meters, so the grid stays 1 tile = 1 m on every block. */
function makeBoxGeometry(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x,-x,+y,-y,+z,-z
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, uv.getX(idx) * dims[f][0], uv.getY(idx) * dims[f][1]);
    }
  }
  return g;
}

export class Level {
  constructor(scene, collision, maxAnisotropy = 1) {
    this.scene = scene;
    this.collision = collision;
    this.group = new THREE.Group();
    this.group.name = 'Level';
    scene.add(this.group);
    /** Meshes the camera should not pass through. */
    this.cameraBlockers = [];
    this.blocks = [];
    this.grid = makeGridTexture();
    this.grid.anisotropy = maxAnisotropy;
    this.aniso = maxAnisotropy;
    this.materials = new Map();
    this.layout = null;
    /** Phase 7 route (checkpoints, zones, swing bars, end) — city layout only. */
    this.route = null;
  }

  _material(type) {
    if (!this.materials.has(type)) {
      this.materials.set(
        type,
        new THREE.MeshStandardMaterial({ color: PALETTE[type] ?? PALETTE.platform, map: this.grid, roughness: 0.85, metalness: 0.0 }),
      );
    }
    return this.materials.get(type);
  }

  /** Add a solid block. (x, z) = center on the ground plane, y = bottom. */
  addBlock({ x = 0, y = 0, z = 0, w = 1, h = 1, d = 1, type = 'platform' }) {
    const mesh = new THREE.Mesh(makeBoxGeometry(w, h, d), this._material(type));
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = type !== 'ground';
    mesh.receiveShadow = true;
    mesh.userData.blockType = type;
    this.group.add(mesh);
    const box = new THREE.Box3(new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2));
    const collider = this.collision.add(box, { type, mesh });
    this.cameraBlockers.push(mesh);
    this.blocks.push(collider);
    return collider;
  }

  /** Flat, non-colliding floor marking (lane lines, distance marks, start pads). */
  addDecal({ x = 0, z = 0, w = 1, d = 1, color = 0xffffff }) {
    if (!this._decalMats) this._decalMats = new Map();
    if (!this._decalMats.has(color)) {
      this._decalMats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this._decalMats.get(color));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.004, z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  /** A bar spanning the lane between two posts; bottom at `clear` (m). */
  _bar(x, z, width, clear, type) {
    const B = (o) => this.addBlock(o);
    B({ x: x - width / 2, z, w: 0.3, h: clear, d: 0.3, type: 'wall' });
    B({ x: x + width / 2, z, w: 0.3, h: clear, d: 0.3, type: 'wall' });
    B({ x, y: clear, z, w: width + 0.3, h: 0.3, d: 0.4, type });
  }

  /** Roofed tunnel along -Z: inner width w, clearance `clear`, from z0 to z1 (z0 > z1). */
  _tunnel(x, z0, z1, w, clear, type, wallH = 2.4) {
    const B = (o) => this.addBlock(o);
    const d = z0 - z1;
    const z = (z0 + z1) / 2;
    B({ x: x - w / 2 - 0.25, z, w: 0.5, h: wallH, d, type: 'wall' });
    B({ x: x + w / 2 + 0.25, z, w: 0.5, h: wallH, d, type: 'wall' });
    B({ x, y: clear, z, w: w + 1, h: wallH - clear, d, type });
  }

  /**
   * Hook for later phases: place a static environment model (e.g. a Tripo GLB)
   * and give it a box collider from its bounds.
   */
  addStaticModel(object3d, { type = 'solid', collider = true } = {}) {
    this.group.add(object3d);
    object3d.updateWorldMatrix(true, true);
    object3d.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.receiveShadow = true;
        this.cameraBlockers.push(o);
      }
    });
    if (collider) this.collision.add(new THREE.Box3().setFromObject(object3d), { type, mesh: object3d });
  }

  build({ layout = 'city' } = {}) {
    this.layout = layout;
    if (layout === 'sandbox') return this.buildSandbox();
    this.route = buildCity(this, { aniso: this.aniso });
    return this;
  }

  /** Phases 1-6 test courses. */
  buildSandbox() {
    this.layout = 'sandbox';
    const B = (o) => this.addBlock(o);

    // Ground (top surface at y = 0). Falling off the edge respawns the player.
    B({ x: 0, y: -1, z: -20, w: 120, h: 1, d: 120, type: 'ground' });

    // --- Main route (x = 0, heading -Z) -------------------------------
    B({ x: 0, z: 3, w: 3, h: 0.35, d: 1.4, type: 'platform' }); // step-up test (auto step)
    B({ x: 0, z: -1.5, w: 3, h: 0.9, d: 0.7, type: 'vault' }); // jump over (vault later)
    B({ x: 0, z: -6, w: 4, h: 1.2, d: 3, type: 'route' }); // jump up
    B({ x: 0, z: -12, w: 3.5, h: 1.2, d: 4, type: 'route' }); // 2.5 m gap (run jump)
    B({ x: 0, z: -21, w: 3.5, h: 1.2, d: 6, type: 'route' }); // 4 m gap (sprint jump)
    B({ x: 0, z: -25.5, w: 3.5, h: 2.2, d: 3, type: 'route' }); // climb steps (+1 m each)
    B({ x: 0, z: -28.5, w: 3.5, h: 3.2, d: 3, type: 'route' });
    B({ x: 0, z: -32.5, w: 6, h: 4.2, d: 5, type: 'route' }); // lookout

    // --- Left: stairs + elevated walkway with small gaps --------------
    for (let i = 0; i < 6; i++) B({ x: -8, z: 2 - i * 0.7, w: 3, h: 0.3 * (i + 1), d: 0.7, type: 'platform' });
    B({ x: -8, z: -4.35, w: 2.5, h: 1.8, d: 5, type: 'platform' }); // flush with top stair
    B({ x: -8, z: -10.5, w: 2.5, h: 1.8, d: 4, type: 'platform' }); // 1.5 m gaps
    B({ x: -8, z: -16, w: 2.5, h: 1.8, d: 4, type: 'platform' });
    B({ x: -8, z: -21.5, w: 1.0, h: 1.8, d: 4, type: 'platform' }); // narrow beam
    B({ x: -5.2, z: -25.5, w: 4, h: 2.2, d: 2, type: 'platform' }); // link toward main route

    // --- Far left: future slide / crouch obstacles -----------------
    B({ x: -14, z: -4, w: 0.3, h: 1.0, d: 0.3, type: 'wall' }); // slide-bar posts
    B({ x: -14, z: -8, w: 0.3, h: 1.0, d: 0.3, type: 'wall' });
    B({ x: -14, y: 1.0, z: -6, w: 0.4, h: 0.3, d: 4.3, type: 'slide' }); // bar
    B({ x: -17.5, z: -10, w: 0.5, h: 2.2, d: 6, type: 'wall' }); // low tunnel
    B({ x: -20.5, z: -10, w: 0.5, h: 2.2, d: 6, type: 'wall' });
    B({ x: -19, y: 1.1, z: -10, w: 3.5, h: 0.4, d: 6, type: 'slide' }); // roof (1.1 m clearance)

    // --- Right: cover playground (Phase 3) ---------------------------
    const cover = [
      [8, -2, 3, 0.5], [12, -4, 0.5, 3], [7, -8, 2.5, 0.5],
      [11, -10, 3, 0.5], [8.5, -14, 0.5, 2.5], [12.5, -16, 3, 0.5],
    ];
    for (const [x, z, w, d] of cover) B({ x, z, w, h: 1.1, d, type: 'cover' });
    B({ x: 10, z: -20, w: 2, h: 2.4, d: 0.6, type: 'cover' }); // tall cover
    B({ x: 6, z: -21, w: 0.6, h: 2.4, d: 2, type: 'cover' });

    // --- Far right: two long tall parallel walls (3.4 m apart, 4 m tall) -------
    B({ x: 17, z: -14, w: 0.6, h: 4, d: 24, type: 'tallwall' });
    B({ x: 21, z: -14, w: 0.6, h: 4, d: 24, type: 'tallwall' });

    // --- Free-run crates near spawn ----------------------------------
    B({ x: 4, z: 6, w: 1.2, h: 0.6, d: 1.2, type: 'platform' });
    B({ x: 5.5, z: 4.5, w: 1.2, h: 1.2, d: 1.2, type: 'platform' });
    B({ x: -3.5, z: 6.5, w: 1.6, h: 0.4, d: 1.6, type: 'platform' });
    B({ x: -4.5, z: 9, w: 1.4, h: 1.0, d: 1.4, type: 'platform' });

    this._buildPhase2Course();
    this._buildPhase3Course();
    this._buildPhase5Course();
    return this;
  }

  // --- Phase 3: vault & climb course (x = -27..-56, runs toward -Z) -----------------
  // Every lane starts at a green pad (z = 22). Obstacles sit on the ground (no
  // floating props) and are spaced so the player can get back up to speed.
  _buildPhase3Course() {
    const B = (o) => this.addBlock(o);
    const D = (o) => this.addDecal(o);
    const START = 0x2f9e5a;
    const lane = (x) => D({ x, z: 22, w: 3, d: 1.2, color: START });

    // A) Low vault lane (x = -29): bench, low wall, crate row, planter, waist-high wall.
    lane(-29);
    B({ x: -29, z: 12, w: 3, h: 0.55, d: 0.5, type: 'vault' });
    B({ x: -29, z: 4, w: 3, h: 0.7, d: 0.4, type: 'vault' });
    B({ x: -29, z: -4, w: 3, h: 0.85, d: 0.6, type: 'vault' });
    B({ x: -29, z: -12, w: 3, h: 0.6, d: 1.0, type: 'vault' });
    B({ x: -29, z: -20, w: 3, h: 0.95, d: 0.3, type: 'vault' });

    // A2) Side-vault posts (x = -23): 0.7 m wide posts ending 0.2 m left of the lane line.
    //     Side vaults whose legs swing out past the end of the obstacle (Low Vault) only
    //     fit obstacles like these; wide walls get the other vault variations.
    lane(-23);
    B({ x: -22.85, z: 12, w: 0.7, h: 0.84, d: 0.4, type: 'vault' });
    B({ x: -22.85, z: 4, w: 0.7, h: 0.75, d: 0.4, type: 'vault' });
    B({ x: -22.85, z: -4, w: 0.7, h: 0.9, d: 0.3, type: 'vault' });

    // B) Running-vault sequence (x = -35): medium barriers 0.75-1.0 m, 9 m apart —
    //    sprint through and every vault picks a (non-repeating) variation.
    lane(-35);
    [[10, 0.8], [1, 0.9], [-8, 0.75], [-17, 0.85], [-26, 1.0], [-35, 0.8]].forEach(([z, h]) =>
      B({ x: -35, z, w: 3, h, d: 0.35, type: 'vault' }));

    // C) Mantle ledges (x = -41): platforms 1.0 / 1.25 / 1.5 m, 3 m deep. Mantle up,
    //    walk off the back, next one.
    lane(-41);
    B({ x: -41, z: 10, w: 3, h: 1.0, d: 3, type: 'mantle' });
    B({ x: -41, z: 1, w: 3, h: 1.25, d: 3, type: 'mantle' });
    B({ x: -41, z: -8, w: 3, h: 1.5, d: 3, type: 'mantle' });

    // D) High walls (x = -47): 1.9 / 2.3 / 2.7 / 3.6 m walls with deep tops. Run + hold
    //    Space at the 1.9 / 2.3 m walls for the running wall climb. 2.7 and 3.6 m are
    //    out of reach (there is no ledge grab / hang).
    lane(-47);
    B({ x: -47, z: 8, w: 3, h: 1.9, d: 4, type: 'climb' });
    B({ x: -47, z: -3, w: 3, h: 2.3, d: 4, type: 'climb' });
    B({ x: -47, z: -14, w: 3, h: 2.7, d: 4, type: 'climb' });
    B({ x: -47, z: -26, w: 3, h: 3.6, d: 2, type: 'toohigh' });

    // E) Combined route (x = -53): low vault -> running vault -> mantle onto a 1.3 m
    //    deck -> running wall climb up the 2.0 m wall above it -> roof (the 2 m gap
    //    can't be jumped any more: drop down) -> final vault.
    lane(-53);
    B({ x: -53, z: 14, w: 3, h: 0.65, d: 0.4, type: 'vault' });
    B({ x: -53, z: 6, w: 3, h: 0.85, d: 0.35, type: 'vault' });
    B({ x: -53, z: -4.5, w: 3, h: 1.3, d: 7, type: 'mantle' }); // deck z -1..-8
    B({ x: -53, z: -11, w: 3, h: 3.3, d: 6, type: 'climb' }); // wall face at z -8 (2.0 m above the deck)
    B({ x: -53, z: -19, w: 3, h: 3.3, d: 6, type: 'climb' }); // 2 m roof gap (z -14..-16)
    B({ x: -53, z: -30, w: 3, h: 0.8, d: 0.4, type: 'vault' });
  }

  // --- Phase 2: crouch & slide course (x = 26..50, runs toward -Z) ---------------
  // Clearances: standing capsule 1.8 m, crouch 1.5 m, slide 0.9 m.
  //   crouch obstacles (purple) clear 1.6 m -> crouch or slide under
  //   slide obstacles  (yellow) clear 1.0 m -> slide only
  _buildPhase2Course() {
    const B = (o) => this.addBlock(o);
    const D = (o) => this.addDecal(o);
    const START = 0x2f9e5a;
    const LINE = 0xf2f2f2;

    // A) Slide test lane (x = 28): open floor with distance marks every metre from the
    //    line at z = 0. Sprint from the green pad, slide at the line, read the distance.
    D({ x: 28, z: -8, w: 0.08, d: 34, color: LINE });
    D({ x: 26.6, z: -8, w: 0.05, d: 34, color: LINE });
    D({ x: 29.4, z: -8, w: 0.05, d: 34, color: LINE });
    D({ x: 28, z: 7, w: 2.8, d: 1.2, color: START });
    for (let m = 0; m <= 16; m++) D({ x: 28, z: -m, w: m % 5 === 0 ? 2.8 : 1.4, d: m % 5 === 0 ? 0.12 : 0.06, color: m === 0 ? START : LINE });

    // B) Slide barriers (x = 33): three bars at 1.0 m, then a 4 m long slab at 1.0 m.
    //    Sliding out of speed under the slab keeps you sliding slowly until clear.
    D({ x: 33, z: 7, w: 3, d: 1.2, color: START });
    this._bar(33, -4, 3, 1.0, 'slide');
    this._bar(33, -14, 3, 1.0, 'slide');
    this._bar(33, -22, 3, 1.0, 'slide');
    this._tunnel(33, -28, -32, 3, 1.0, 'slide', 2.0);

    // C) Crouch obstacles (x = 38): a crouch bar, an 8 m crouch tunnel, then a
    //    tunnel with a dog-leg (a sidestep while crouched) and a crouch-height gap.
    D({ x: 38, z: 7, w: 3, d: 1.2, color: START });
    this._bar(38, -2, 3, 1.6, 'crouch');
    this._tunnel(38, -6, -14, 2.2, 1.6, 'crouch');
    this._tunnel(38, -18, -21, 1.6, 1.6, 'crouch');
    this._tunnel(39.4, -21, -24, 3.0, 1.6, 'crouch'); // wider joint section
    this._tunnel(40.8, -24, -27, 1.6, 1.6, 'crouch');
    // Window: a wall with a 1.6 m-tall opening at the bottom.
    B({ x: 36.5, z: -31, w: 1.6, h: 2.6, d: 0.4, type: 'wall' });
    B({ x: 41.0, z: -31, w: 3.0, h: 2.6, d: 0.4, type: 'wall' });
    B({ x: 38.4, y: 1.6, z: -31, w: 2.2, h: 1.0, d: 0.4, type: 'crouch' });

    // D) Narrow corridor (x = 44): 1.0 m wide, 14 m long, crouch section in the
    //    middle, slide slot near the end.
    D({ x: 44, z: 7, w: 1.0, d: 1.2, color: START });
    const cz = -7;
    B({ x: 43.25, z: cz, w: 0.5, h: 2.4, d: 14, type: 'wall' });
    B({ x: 44.75, z: cz, w: 0.5, h: 2.4, d: 14, type: 'wall' });
    B({ x: 44, y: 1.6, z: -6, w: 1.0, h: 0.8, d: 4, type: 'crouch' });
    B({ x: 44, y: 1.0, z: -12, w: 1.0, h: 0.3, d: 0.4, type: 'slide' });

    // E) Combined course (x = 49): sprint -> slide under the bar -> slide momentum
    //    carries into a crouch tunnel -> stand up -> jump up -> gap jump -> top.
    D({ x: 49, z: 9, w: 3, d: 1.2, color: START });
    D({ x: 49, z: -1, w: 3, d: 0.12, color: START }); // slide here
    this._bar(49, -4, 3, 1.0, 'slide');
    this._tunnel(49, -5, -11, 3, 1.6, 'crouch'); // a slide from the line ends inside
    B({ x: 49, z: -19, w: 3.5, h: 1.2, d: 3, type: 'route' });
    B({ x: 49, z: -24.5, w: 3.5, h: 1.2, d: 3, type: 'route' }); // 2.5 m gap
    B({ x: 49, z: -27.5, w: 3.5, h: 2.2, d: 3, type: 'route' }); // step up +1 m
  }

  // --- Phase 5: cover course (x = -4..-42, z = -38..-76) ---------------------------
  // Green pads at z = -38; walk up to a block and press F. Faces toward the pads (+Z)
  // unless noted. Low cover 0.9-1.4 m (crouched), high cover from 1.45 m (standing).
  _buildPhase5Course() {
    const B = (o) => this.addBlock({ type: 'cover', ...o });
    const D = (o) => this.addDecal(o);
    const START = 0x2f9e5a;
    const pad = (x) => D({ x, z: -38, w: 3, d: 1.2, color: START });

    // A) Long straight covers (x = -8): low 1.0 m x 10 m, then high 1.9 m x 10 m.
    pad(-8);
    B({ x: -8, z: -44, w: 10, h: 1.0, d: 0.6 });
    B({ x: -8, z: -54, w: 10, h: 1.9, d: 0.6 });

    // B) Connected sections (x = -21): flush blocks low 1.0 -> high 1.8 -> low 1.25 -> high 2.2
    //    form one surface; moving along it switches crouch <-> stand. Behind it: a
    //    gapped row (1.0 / 1.6 / 2.4 m gaps) of 2.5 m low covers.
    pad(-21);
    B({ x: -25.5, z: -44, w: 3, h: 1.0, d: 0.6 });
    B({ x: -22.5, z: -44, w: 3, h: 1.8, d: 0.6 });
    B({ x: -19.5, z: -44, w: 3, h: 1.25, d: 0.6 });
    B({ x: -16.5, z: -44, w: 3, h: 2.2, d: 0.6 });
    B({ x: -27.25, z: -52, w: 2.5, h: 1.1, d: 0.6 }); // gap 1.0 ->
    B({ x: -23.75, z: -52, w: 2.5, h: 1.1, d: 0.6 }); // gap 1.6 ->
    B({ x: -19.65, z: -52, w: 2.5, h: 1.1, d: 0.6 }); // gap 2.4 ->
    B({ x: -14.75, z: -52, w: 2.5, h: 1.1, d: 0.6 });

    // C) Corners and edges (x = -34): an L-shaped low wall (outer corner at its right
    //    end, inner corner where the arm meets it), a 1.6 x 1.6 m low box and a 2 x 2 m
    //    high box to go round, and a 4 m wall with free ends.
    pad(-34);
    B({ x: -36, z: -44, w: 5, h: 1.1, d: 0.6 }); // front face z -43.7, x -38.5..-33.5
    B({ x: -33.8, z: -46.3, w: 0.6, h: 1.1, d: 4 }); // arm behind its right end (inner corner on the -x side)
    B({ x: -39, z: -53, w: 1.6, h: 1.2, d: 1.6 }); // low box: 4 outer corners
    B({ x: -33, z: -53, w: 2, h: 2.0, d: 2 }); // high box: 4 outer corners
    B({ x: -36, z: -61, w: 4, h: 1.0, d: 0.6 }); // plain wall with two edges

    // D) Not cover (x = -8, z -62..-72): too low (0.6 m: vault it), a post (0.3 m
    //    wide), and a bar on posts (gap underneath).
    B({ x: -11, z: -64, w: 3, h: 0.6, d: 0.6, type: 'vault' });
    B({ x: -7, z: -64, w: 0.3, h: 1.6, d: 0.3, type: 'wall' });
    B({ x: -4.5, z: -64, w: 0.25, h: 1.2, d: 0.25, type: 'wall' });
    B({ x: -2.5, z: -64, w: 0.25, h: 1.2, d: 0.25, type: 'wall' });
    B({ x: -3.5, y: 0.9, z: -64, w: 2.3, h: 0.3, d: 0.25, type: 'wall' });
  }
}
