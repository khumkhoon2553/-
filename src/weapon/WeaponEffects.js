import * as THREE from 'three';

// Shot feedback: muzzle flash (sprite + point light at the muzzle), tracers, impact
// sparks and small scorch marks. Everything is pooled and created up front, so firing
// never allocates or compiles shaders (the flash light exists from the start, dark).

function glowTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.35, outer);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class WeaponEffects {
  constructor(scene, muzzle, cfg) {
    this.cfg = cfg; // WEAPON.effects
    this.scene = scene;
    const flashTex = glowTexture('rgba(255,250,220,1)', 'rgba(255,170,60,0.85)');
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false;
    this.flash.position.set(0, 0, 0.06);
    muzzle.add(this.flash);
    this.light = new THREE.PointLight(0xffb060, 0, 5, 2);
    this.light.position.set(0, 0, 0.05);
    muzzle.add(this.light);
    this.flashT = 0;

    const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd890, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const tracerGeo = new THREE.BoxGeometry(0.012, 0.012, 1).translate(0, 0, 0.5);
    this.tracers = Array.from({ length: 10 }, () => {
      const m = new THREE.Mesh(tracerGeo, tracerMat.clone());
      m.visible = false;
      m.userData.t = 0;
      scene.add(m);
      return m;
    });
    const sparkTex = glowTexture('rgba(255,240,200,1)', 'rgba(255,150,50,0.7)');
    this.sparks = Array.from({ length: 16 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.visible = false;
      s.userData.t = 0;
      scene.add(s);
      return s;
    });
    const decalTex = glowTexture('rgba(20,18,16,0.95)', 'rgba(30,28,25,0.55)');
    const decalGeo = new THREE.PlaneGeometry(0.09, 0.09);
    this.decals = Array.from({ length: cfg.maxDecals }, () => {
      const d = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      d.visible = false;
      d.userData.t = 0;
      scene.add(d);
      return d;
    });
    this._ti = this._si = this._di = 0;
    this.counts = { flashes: 0, tracers: 0, impacts: 0 };
  }

  muzzleFlash() {
    this.flashT = this.cfg.flashTime;
    this.flash.visible = true;
    const s = this.cfg.flashSize * (0.8 + Math.random() * 0.4);
    this.flash.scale.set(s, s, s);
    this.flash.material.rotation = Math.random() * Math.PI;
    this.light.intensity = this.cfg.flashLight;
    this.counts.flashes++;
  }

  tracer(from, to) {
    const m = this.tracers[this._ti++ % this.tracers.length];
    const len = from.distanceTo(to);
    if (len < 0.2) return;
    m.position.copy(from);
    m.lookAt(to);
    m.scale.set(1, 1, Math.min(len, 14));
    m.visible = true;
    m.userData.t = this.cfg.tracerTime;
    m.material.opacity = 0.9;
    this.counts.tracers++;
  }

  impact(point, normal, mark = true) {
    const s = this.sparks[this._si++ % this.sparks.length];
    s.position.copy(point).addScaledVector(normal, 0.03);
    s.scale.setScalar(0.18 + Math.random() * 0.08);
    s.visible = true;
    s.userData.t = this.cfg.impactTime;
    this.counts.impacts++;
    if (!mark) return; // moving targets (boss): spark only, no bullet-hole decal
    const d = this.decals[this._di++ % this.decals.length];
    d.position.copy(point).addScaledVector(normal, 0.004);
    d.lookAt(d.position.clone().add(normal));
    d.rotateZ(Math.random() * Math.PI);
    d.visible = true;
    d.userData.t = this.cfg.decalTime;
    d.material.opacity = 1;
  }

  update(dt) {
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) {
        this.flash.visible = false;
        this.light.intensity = 0;
      }
    }
    for (const m of this.tracers) {
      if (!m.visible) continue;
      m.userData.t -= dt;
      m.material.opacity = Math.max(0, m.userData.t / this.cfg.tracerTime) * 0.9;
      if (m.userData.t <= 0) m.visible = false;
    }
    for (const s of this.sparks) {
      if (!s.visible) continue;
      s.userData.t -= dt;
      s.material.opacity = Math.max(0, s.userData.t / this.cfg.impactTime);
      if (s.userData.t <= 0) s.visible = false;
    }
    for (const d of this.decals) {
      if (!d.visible) continue;
      d.userData.t -= dt;
      if (d.userData.t < 1) d.material.opacity = Math.max(0, d.userData.t);
      if (d.userData.t <= 0) d.visible = false;
    }
  }
}
