import * as THREE from 'three';

// Boss telegraphs and shot effects (unlit, additive; no extra lights):
//   laser   - aim line from the muzzle to the first thing it touches. Tracking: steady
//             red. Locked (dodge window): blinking white-red.
//   ring    - slam radius on the floor; the inner disc fills as the slam approaches.
//   wave    - shockwave ring expanding to the radius at the slam.
//   tracers / muzzle flash - burst shots.

const add = (o, parent) => (parent.add(o), o);
const basic = (color, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

export class BossFX {
  constructor(scene) {
    this.group = add(new THREE.Group(), scene);
    this.group.name = 'BossFX';
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2); // +Z, length 1
    this.laser = add(new THREE.Mesh(beamGeo, basic(0xff2a3a, 0.8)), this.group);
    this.laser.visible = false;
    this.laserDot = add(new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), basic(0xff4050, 0.9)), this.group);
    this.laserDot.visible = false;

    this.tracers = [];
    for (let i = 0; i < 10; i++) {
      const m = add(new THREE.Mesh(beamGeo, basic(0xffd27a, 0.9)), this.group);
      m.visible = false;
      m.userData.t = 0;
      this.tracers.push(m);
    }
    this._ti = 0;
    this.flash = add(new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), basic(0xffc060, 1)), this.group);
    this.flash.visible = false;
    this.flash.userData.t = 0;

    const ringGeo = new THREE.RingGeometry(0.94, 1, 64).rotateX(-Math.PI / 2);
    const discGeo = new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2);
    this.ring = add(new THREE.Mesh(ringGeo, basic(0xff2a3a, 0.9)), this.group);
    this.disc = add(new THREE.Mesh(discGeo, basic(0xff2a3a, 0.25)), this.group);
    this.wave = add(new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64).rotateX(-Math.PI / 2), basic(0xffb060, 1)), this.group);
    this.ring.visible = this.disc.visible = this.wave.visible = false;
    this.wave.userData = { t: 0, r: 1, at: new THREE.Vector3() };
    this._time = 0;
  }

  _beam(mesh, a, b, radius) {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 1e-4) return (mesh.visible = false);
    mesh.position.copy(a);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.divideScalar(len));
    mesh.scale.set(radius, radius, len);
    mesh.visible = true;
  }

  /** mode: null (off) | 'track' | 'lock' */
  setLaser(mode, from, to) {
    if (!mode) {
      this.laser.visible = this.laserDot.visible = false;
      return;
    }
    const blink = mode === 'lock' ? (Math.sin(this._time * 40) > 0 ? 1 : 0.25) : 0.55 + 0.25 * Math.sin(this._time * 12);
    this.laser.material.color.set(mode === 'lock' ? 0xff8090 : 0xff2a3a);
    this.laser.material.opacity = blink;
    this._beam(this.laser, from, to, mode === 'lock' ? 0.035 : 0.022);
    this.laserDot.position.copy(to);
    this.laserDot.scale.setScalar(mode === 'lock' ? 0.12 : 0.08);
    this.laserDot.material.opacity = blink;
    this.laserDot.visible = true;
  }

  shot(from, to) {
    const m = this.tracers[this._ti++ % this.tracers.length];
    this._beam(m, from, to, 0.03);
    m.userData.t = 0.07;
    this.flash.position.copy(from);
    this.flash.scale.setScalar(0.22);
    this.flash.visible = true;
    this.flash.userData.t = 0.05;
  }

  /** Slam telegraph at the boss's feet; f = 0..1 time to impact. null hides it. */
  setRing(at, radius, f) {
    if (!at) {
      this.ring.visible = this.disc.visible = false;
      return;
    }
    this.ring.position.set(at.x, at.y + 0.04, at.z);
    this.ring.scale.setScalar(radius);
    this.ring.material.opacity = 0.6 + 0.4 * Math.sin(this._time * 18);
    this.disc.position.set(at.x, at.y + 0.03, at.z);
    this.disc.scale.setScalar(Math.max(0.05, radius * f));
    this.disc.material.opacity = 0.18 + 0.22 * f;
    this.ring.visible = this.disc.visible = true;
  }

  shockwave(at, radius) {
    this.wave.userData.t = 0.35;
    this.wave.userData.r = radius;
    this.wave.userData.at.copy(at);
    this.wave.visible = true;
  }

  clear() {
    this.setLaser(null);
    this.setRing(null);
    for (const t of this.tracers) t.visible = false;
    this.flash.visible = this.wave.visible = false;
  }

  update(dt) {
    this._time += dt;
    for (const m of this.tracers) {
      if (!m.visible) continue;
      m.userData.t -= dt;
      m.material.opacity = Math.max(0, m.userData.t / 0.07);
      if (m.userData.t <= 0) m.visible = false;
    }
    if (this.flash.visible && (this.flash.userData.t -= dt) <= 0) this.flash.visible = false;
    const w = this.wave.userData;
    if (this.wave.visible) {
      w.t -= dt;
      const f = 1 - Math.max(0, w.t) / 0.35;
      this.wave.position.set(w.at.x, w.at.y + 0.05, w.at.z);
      this.wave.scale.setScalar(Math.max(0.1, w.r * f));
      this.wave.material.opacity = 1 - f * 0.8;
      if (w.t <= 0) this.wave.visible = false;
    }
  }
}
