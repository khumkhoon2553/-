import * as THREE from 'three';

// Sandbox parkour level built from boxes. Every block is tagged with a `type`
// so later systems can query it (cover, wall-run, slide-under, vault, ...).
// Future Tripo environment GLBs can be registered with addStaticModel().

const PALETTE = {
  ground: 0x8d939b,
  platform: 0xd6dbe2,
  route: 0xff7a33, // main parkour line
  cover: 0x3fa392, // Phase 3 cover
  wall: 0x6f7784,
  wallrun: 0x5a7bd8, // future wall-run surface
  slide: 0xe6b630, // slide-under obstacle (clearance below crouch height)
  crouch: 0x9b6fd6, // crouch-under obstacle (clearance below standing height)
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
    this.materials = new Map();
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

  build() {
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

    // --- Far right: long tall wall for future wall-run ---------------
    B({ x: 17, z: -14, w: 0.6, h: 4, d: 24, type: 'wallrun' });
    B({ x: 21, z: -14, w: 0.6, h: 4, d: 24, type: 'wallrun' });

    // --- Free-run crates near spawn ----------------------------------
    B({ x: 4, z: 6, w: 1.2, h: 0.6, d: 1.2, type: 'platform' });
    B({ x: 5.5, z: 4.5, w: 1.2, h: 1.2, d: 1.2, type: 'platform' });
    B({ x: -3.5, z: 6.5, w: 1.6, h: 0.4, d: 1.6, type: 'platform' });
    B({ x: -4.5, z: 9, w: 1.4, h: 1.0, d: 1.4, type: 'platform' });

    this._buildPhase2Course();
    return this;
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
}
