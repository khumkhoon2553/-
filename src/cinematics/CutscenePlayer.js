import * as THREE from 'three';

// In-engine camera cutscenes: a list of shots, each a camera move (position + look-at,
// eased), optional caption, optional cut (quick fade through black). A shot with
// `toRig: true` ends on the live gameplay camera pose (whatever the third-person rig
// computed this frame), so the hand-off to gameplay has no jump.
//
// play(def, { onEnd }) starts a cutscene; skip() ends it early. onEnd runs exactly once
// per play(), whether the cutscene finishes or is skipped.

const ease = (t) => t * t * (3 - 2 * t);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _l = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const v3 = (a) => new THREE.Vector3(...a);

function lookQuat(pos, look, out) {
  _m.lookAt(pos, look, _up);
  return out.setFromRotationMatrix(_m);
}

export class CutscenePlayer {
  constructor(container) {
    this.active = null;
    this.root = document.createElement('div');
    this.root.className = 'cutscene hidden';
    this.root.innerHTML = `
      <div class="cs-bar cs-top"></div><div class="cs-bar cs-bottom"></div>
      <div class="cs-fade" data-el="fade"></div>
      <div class="cs-caption" data-el="caption"><div class="cs-title" data-el="title"></div><div class="cs-sub" data-el="sub"></div></div>
      <button class="cs-skip" data-el="skip" type="button">SKIP <span>Enter</span></button>
    `;
    container.appendChild(this.root);
    this.el = {};
    this.root.querySelectorAll('[data-el]').forEach((n) => (this.el[n.dataset.el] = n));
    this.el.skip.addEventListener('click', (e) => {
      e.stopPropagation();
      this.skip();
    });
  }

  get playing() {
    return !!this.active;
  }

  play(def, { onEnd = () => {} } = {}) {
    if (this.active) this._finish(true); // never two at once
    const shots = def.shots.map((s) => ({
      ...s,
      from: { pos: v3(s.from.pos), look: v3(s.from.look) },
      to: s.toRig ? null : { pos: v3(s.to.pos), look: v3(s.to.look) },
    }));
    this.active = { def, shots, i: 0, t: 0, total: 0, onEnd, ended: false };
    this.root.classList.remove('hidden');
    this.root.dataset.name = def.name;
    this._caption(null);
    this.el.fade.style.opacity = '1';
    this.plays = (this.plays ?? 0) + 1;
  }

  skip() {
    if (!this.active) return;
    this._finish(true);
  }

  _finish(skipped) {
    const a = this.active;
    if (!a || a.ended) return;
    a.ended = true;
    this.active = null;
    this.root.classList.add('hidden');
    this.last = { name: a.def.name, skipped, time: +a.total.toFixed(2) };
    a.onEnd({ skipped });
  }

  _caption(shot) {
    const c = shot?.caption ?? null;
    this.el.caption.classList.toggle('show', !!c);
    if (!c) return;
    this.el.title.textContent = c.title ?? '';
    this.el.sub.textContent = c.sub ?? '';
    this.el.caption.className = `cs-caption show ${c.style ?? ''}`;
  }

  /**
   * Advance and place the camera. Call after the gameplay camera rig has positioned the
   * camera this frame (its pose is the target of a `toRig` shot).
   */
  update(dt, camera) {
    const a = this.active;
    if (!a) return;
    const rigPos = camera.position.clone();
    const rigQuat = camera.quaternion.clone();
    a.t += dt;
    a.total += dt;
    let shot = a.shots[a.i];
    while (a.t >= shot.dur) {
      a.t -= shot.dur;
      a.i++;
      if (a.i >= a.shots.length) {
        this._finish(false);
        return; // camera keeps the rig pose
      }
      shot = a.shots[a.i];
    }
    if (this._lastShot !== shot) {
      this._lastShot = shot;
      this._caption(shot);
    }
    const k = ease(Math.min(1, a.t / shot.dur));
    // Fade: in at the start of the cutscene and at cuts, out never (the hand-off is a move).
    const fadeIn = a.i === 0 || shot.cut ? Math.max(0, 1 - a.t / 0.35) : 0;
    this.el.fade.style.opacity = fadeIn.toFixed(3);
    if (shot.toRig) {
      _p.copy(shot.from.pos).lerp(rigPos, k);
      lookQuat(shot.from.pos, shot.from.look, _q).slerp(rigQuat, k);
      camera.position.copy(_p);
      camera.quaternion.copy(_q);
    } else {
      _p.copy(shot.from.pos).lerp(shot.to.pos, k);
      _l.copy(shot.from.look).lerp(shot.to.look, k);
      camera.position.copy(_p);
      camera.quaternion.copy(lookQuat(_p, _l, _q));
    }
    camera.updateMatrixWorld();
  }

  info() {
    const a = this.active;
    return { playing: !!a, name: a?.def.name ?? null, shot: a ? a.i : null, time: a ? +a.total.toFixed(2) : null, plays: this.plays ?? 0, last: this.last ?? null };
  }
}
