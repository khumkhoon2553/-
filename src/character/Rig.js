import * as THREE from 'three';

// Wraps the character's bone hierarchy (Mixamo naming, as produced by the Tripo
// auto-rig) without modifying it. Bones are addressed by canonical names
// ("Hips", "LeftArm", ...). GLTFLoader sanitizes "mixamorig:Hips" -> "mixamorigHips".
//
// Procedural poses are written as rotations expressed in *rig space* (the
// character frame: +Z forward, +Y up) applied on top of the rest pose, so code
// never depends on each bone's arbitrary local axes.

const PREFIX = /^mixamorig[:_]?/i;
export const canonicalBoneName = (name) => name.replace(PREFIX, '');

const REQUIRED = [
  'Hips', 'Spine', 'Neck', 'Head',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot',
  'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand',
];

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

export class Rig {
  /**
   * @param {THREE.Object3D} modelRoot  loaded gltf.scene
   * @param {THREE.Object3D} frame      object defining rig space (character visual root)
   */
  constructor(modelRoot, frame) {
    this.frame = frame;
    this.bones = new Map();
    this.skinnedMeshes = [];
    modelRoot.traverse((o) => {
      if (o.isBone) this.bones.set(canonicalBoneName(o.name), o);
      if (o.isSkinnedMesh) this.skinnedMeshes.push(o);
    });
    this.rest = new Map();
    this.captureRest();
  }

  get isHumanoid() {
    return this.skinnedMeshes.length > 0 && REQUIRED.every((n) => this.bones.has(n));
  }

  get missingBones() {
    return REQUIRED.filter((n) => !this.bones.has(n));
  }

  get(name) {
    return this.bones.get(name) ?? null;
  }

  captureRest() {
    this.frame.updateWorldMatrix(true, true);
    const frameQInv = this.frame.getWorldQuaternion(new THREE.Quaternion()).invert();
    const frameInv = this.frame.matrixWorld.clone().invert();
    for (const [name, bone] of this.bones) {
      const parentQ = bone.parent
        ? frameQInv.clone().multiply(bone.parent.getWorldQuaternion(_q))
        : new THREE.Quaternion();
      const position = bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(frameInv);
      const child = bone.children.find((c) => c.isBone);
      const dir = new THREE.Vector3(0, 1, 0);
      let length = 0;
      if (child) {
        const cp = child.getWorldPosition(_v).applyMatrix4(frameInv);
        dir.subVectors(cp, position);
        length = dir.length();
        if (length > 1e-6) dir.divideScalar(length);
        else dir.set(0, 1, 0);
      }
      this.rest.set(name, {
        local: bone.quaternion.clone(),
        parentQ,
        parentQInv: parentQ.clone().invert(),
        position, // rig space, meters
        dir, // rig space unit vector toward first child bone
        length,
      });
    }
  }

  resetPose() {
    for (const [name, bone] of this.bones) bone.quaternion.copy(this.rest.get(name).local);
  }

  /** bone.local = P^-1 * delta * P * rest  (delta in rig space, relative to rest pose). */
  setRigSpaceRotation(name, delta) {
    const bone = this.bones.get(name);
    if (!bone) return;
    const r = this.rest.get(name);
    bone.quaternion.copy(r.parentQInv).multiply(delta).multiply(r.parentQ).multiply(r.local);
  }
}
