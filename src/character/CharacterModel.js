import * as THREE from 'three';
import { Rig, canonicalBoneName } from './Rig.js';

// Hierarchy:
//   root     (world position + facing yaw, driven by PlayerController)
//   └ visual (rig space; procedural offsets like run bob)
//     └ orient (auto-orientation + uniform scale + centering of the source model)
//       └ gltf.scene (untouched hierarchy: node_0 -> Armature -> mesh + mixamorig bones)
export class CharacterModel {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'Character';
    this.visual = new THREE.Group();
    this.visual.name = 'CharacterVisual';
    this.root.add(this.visual);
    this.model = null;
    this.rig = null;
    this.animations = [];
    this.isFallback = false;
  }

  async load(assetLoader, url, targetHeight, maxAnisotropy = 1) {
    const gltf = await assetLoader.loadGLTF(url);
    const model = gltf.scene;
    this.model = model;
    this.animations = gltf.animations ?? [];

    const orient = new THREE.Group();
    orient.name = 'CharacterOrient';
    orient.add(model);
    this.visual.add(orient);

    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      // Skinned bounds come from the bind pose; avoid incorrect culling once posed.
      if (o.isSkinnedMesh) o.frustumCulled = false;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
          if (m[key]) m[key].anisotropy = maxAnisotropy;
        }
      }
    });

    this._normalize(orient, model, targetHeight);
    this.rig = new Rig(model, this.visual);
    return this;
  }

  _findBone(model, name) {
    let found = null;
    model.traverse((o) => {
      if (!found && o.isBone && canonicalBoneName(o.name) === name) found = o;
    });
    return found;
  }

  /** Face +Z, scale to targetHeight, put feet on y=0 and hips over the origin. */
  _normalize(orient, model, targetHeight) {
    this.root.updateWorldMatrix(true, true);
    const pos = (b) => b.getWorldPosition(new THREE.Vector3());
    const [hips, lf, rf, lt, rt] = ['Hips', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'].map((n) =>
      this._findBone(model, n),
    );

    if (lf && rf && lt && rt) {
      const fwd = pos(lt).add(pos(rt)).sub(pos(lf)).sub(pos(rf));
      fwd.y = 0;
      if (fwd.lengthSq() > 1e-8) orient.rotation.y = -Math.atan2(fwd.x, fwd.z);
    }
    this.root.updateWorldMatrix(true, true);

    let box = new THREE.Box3().setFromObject(orient);
    const height = box.max.y - box.min.y;
    if (height > 1e-4) orient.scale.setScalar(targetHeight / height);
    this.root.updateWorldMatrix(true, true);

    box = new THREE.Box3().setFromObject(orient);
    const center = hips ? pos(hips) : box.getCenter(new THREE.Vector3());
    orient.position.set(-center.x, -box.min.y, -center.z);
    this.root.updateWorldMatrix(true, true);
    this.sourceHeight = height;
  }

  /** Simple capsule mannequin used only if the GLB fails to load. */
  useFallback() {
    this.isFallback = true;
    this.rig = null;
    const mat = new THREE.MeshStandardMaterial({ color: 0x30343b, roughness: 0.6 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xff7a33, roughness: 0.4 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.9, 6, 12), mat);
    body.position.y = 0.75;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), mat);
    head.position.y = 1.58;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.1), accent);
    visor.position.set(0, 1.6, 0.16); // shows facing (+Z)
    for (const m of [body, head, visor]) {
      m.castShadow = true;
      this.visual.add(m);
    }
  }
}
