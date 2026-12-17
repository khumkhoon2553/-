import * as THREE from 'three';

// Loads the existing UZI model (read-only) and mounts it in the character's hand.
//
// The model is rebuilt in a canonical "gun space" held by `holder`:
//   origin = palm centre on the grip, +Z = barrel (muzzle direction), +Y = up,
//   +X = the gun's left (the right palm's side), metres.
// Its skin is the identity, so a copy of its geometry is rendered as a plain mesh with
// the original material and textures; the loaded file and its data are not modified.
//
// The mount (holder's transform under the hand bone) is computed once from the hand's
// finger bones in the rest pose, plus the tunable offsets in WEAPON.attach.

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Rotation whose columns are the given basis vectors (x, y, z). */
export function basisQuat(x, y, z, out = new THREE.Quaternion()) {
  return out.setFromRotationMatrix(_m.makeBasis(x, y, z));
}

export class WeaponModel {
  constructor(cfg) {
    this.cfg = cfg;
    this.holder = new THREE.Group();
    this.holder.name = 'WeaponHolder';
    this.muzzle = new THREE.Object3D();
    this.support = new THREE.Object3D();
    this.magazineBase = new THREE.Object3D();
    this.holder.add(this.muzzle, this.support, this.magazineBase);
    this.mesh = null;
    this.bone = null;
    this.localInv = new THREE.Matrix4(); // inverse of the holder's mount transform
    this.info = null;
  }

  async load(loader) {
    const m = this.cfg.model;
    const gltf = await loader.loadGLTF(m.url);
    gltf.scene.updateMatrixWorld(true);
    let src = null;
    gltf.scene.traverse((o) => {
      if (o.isMesh && !src) src = o;
    });
    if (!src) throw new Error('weapon model has no mesh');

    // Model scene space -> gun space.
    const f = new THREE.Vector3(...m.forward).normalize();
    const u = new THREE.Vector3(...m.up).normalize();
    const x = new THREE.Vector3().crossVectors(u, f).normalize();
    const modelBasis = new THREE.Matrix4().makeBasis(x, u, f); // gun axes in model space
    const toGun = modelBasis.clone().invert();
    const geom = src.geometry.clone();
    geom.applyMatrix4(src.matrixWorld); // node transforms (skin is the identity)
    geom.deleteAttribute('skinIndex');
    geom.deleteAttribute('skinWeight');
    geom.computeBoundingBox();
    const size = geom.boundingBox.getSize(new THREE.Vector3());
    const modelLength = Math.abs(size.dot(f)) || size.length();
    const scale = m.length / modelLength;
    const grip = new THREE.Vector3(...m.grip);
    const toGunM = new THREE.Matrix4().makeScale(scale, scale, scale).multiply(toGun).multiply(new THREE.Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
    geom.applyMatrix4(toGunM);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    this.mesh = new THREE.Mesh(geom, src.material); // original material + textures
    this.mesh.name = 'UZI';
    this.mesh.castShadow = true;
    this.holder.add(this.mesh);
    const pt = (p) => new THREE.Vector3(...p).applyMatrix4(toGunM);
    this.muzzle.position.copy(pt(m.muzzle));
    this.support.position.copy(pt(m.support));
    this.magazineBase.position.copy(pt(m.magazineBase));
    const bb = geom.boundingBox;
    this.info = {
      file: m.url,
      modelSize: size.toArray().map((v) => +v.toFixed(3)),
      scale: +scale.toFixed(4),
      gameSize: bb.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)),
      material: src.material.name,
      maps: ['map', 'normalMap', 'metalnessMap', 'roughnessMap'].filter((k) => src.material[k]),
    };
    return this;
  }

  /**
   * Mount in the hand. Must run while the rig is in its rest pose (before the first
   * animation update). Falls back to a fixed spot on the visual root without a hand bone.
   */
  attach(character) {
    const a = this.cfg.attach;
    const rig = character.rig;
    const hand = rig?.get(a.bone);
    const need = ['RightHandMiddle1', 'RightHandIndex1', 'RightHandPinky1'];
    if (!hand || !need.every((n) => rig.get(n))) {
      this.bone = null;
      character.visual.add(this.holder);
      this.holder.position.set(...a.fallback.position);
      this.holder.quaternion.identity();
      this.holder.scale.setScalar(1);
      this.holder.updateMatrix();
      this.localInv.copy(this.holder.matrix).invert();
      return false;
    }
    rig.resetPose();
    character.root.updateMatrixWorld(true);
    const P = (n) => rig.get(n).getWorldPosition(new THREE.Vector3());
    const wrist = P(a.bone);
    const F = P('RightHandMiddle1').sub(wrist).normalize(); // barrel ~ fingers
    const K = P('RightHandIndex1').sub(P('RightHandPinky1'));
    const U = K.addScaledVector(F, -K.dot(F)).normalize(); // gun up ~ index side
    const X = new THREE.Vector3().crossVectors(U, F).normalize(); // palm side
    const q = basisQuat(X, U, F);
    const d2r = Math.PI / 180;
    q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-a.pitch * d2r, a.yaw * d2r, a.roll * d2r, 'YXZ')));
    const pos = wrist.clone().addScaledVector(F, a.along).addScaledVector(X, a.palm).addScaledVector(U, a.up);
    const world = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1)); // gun space is metres
    const local = hand.matrixWorld.clone().invert().multiply(world);
    hand.add(this.holder);
    local.decompose(this.holder.position, this.holder.quaternion, this.holder.scale);
    this.holder.updateMatrix();
    this.localInv.copy(this.holder.matrix).invert();
    this.bone = hand;
    return true;
  }

  /** World position of a holder child point. */
  worldPoint(obj, out = _v) {
    return obj.getWorldPosition(out);
  }
}
