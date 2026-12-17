import * as THREE from 'three';
import { rayBoxes, segmentBlocked } from '../weapon/raycast.js';

// Final boss: state machine, movement, attacks, health and UZI hitboxes.
//
//   dormant ──(encounter starts)──> intro ──> approach
//   approach: walk / run toward the player, observe inside the preferred range, back
//             off when too close; at least minMoveTime between attacks.
//     -> burstPrep (laser tracks the player, then locks) -> burst (shots along the
//        locked line) -> recovery
//     -> slamPrep  (only when close: ground ring fills)  -> slam (shockwave) -> recovery
//   recovery -> approach
//   any vulnerable state --(enough damage in a short window)--> stagger -> approach
//   health 0 -> defeat (kneel, topple, gun dropped) -> dead
//
// Each attack has an id; the player can be damaged once per attack. UZI hits come in
// through WeaponController.registerTarget (body + head boxes, refreshed every frame
// from the bones), so world colliders in front of the boss still block the shots.

const _v = new THREE.Vector3();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _GLOW = new THREE.Color(1, 0.12, 0.02);
let ATTACK_ID = 1;

export class Boss {
  constructor({ model, animator, fx, collision, cfg }) {
    this.model = model;
    this.anim = animator;
    this.fx = fx;
    this.collision = collision;
    this.cfg = cfg;
    this.position = model.root.position;
    this.body = { position: this.position, radius: cfg.body.radius, height: cfg.body.height };
    this.hitboxes = [
      { box: new THREE.Box3(), noMark: true, boss: this, part: 'body', onHit: (h) => this.takeDamage(h.damage, 'body') },
      { box: new THREE.Box3(), noMark: true, boss: this, part: 'head', onHit: (h) => this.takeDamage(h.damage * cfg.headMultiplier, 'head') },
    ];
    this.listeners = [];
    this.stats = { hitsTaken: 0, damageTaken: 0, ignoredHits: 0, attacks: { burst: 0, slam: 0 }, shotsFired: 0, playerHits: 0, staggers: 0, sidesteps: 0 };
    this.reset();
  }

  on(fn) {
    this.listeners.push(fn);
  }

  _emit(type, data = {}) {
    for (const fn of this.listeners) fn({ type, ...data });
  }

  reset() {
    const s = this.cfg.spawn;
    this.position.set(...s.pos);
    this.floorY = s.pos[1];
    this.facing = s.facing;
    this.model.root.rotation.y = this.facing;
    this.hp = this.cfg.health;
    this.state = 'dormant';
    this.introHold = false;
    this.t = 0;
    this.moveT = 0;
    this.slamCd = 0;
    this.staggerCd = 0;
    this.recent = [];
    this.history = []; // last attack variants (no three in a row)
    this.strafeT = 0;
    this.strafeSign = 1;
    this.stompCd = 0;
    this.roarCd = 3; // no roar in the first seconds of the fight
    this._glow = 0;
    this.attack = null;
    this.aimPoint = new THREE.Vector3();
    this.lockedDir = null;
    this.stuck = { t: 0, moved: 0, wanted: 0, side: 0, sideT: 0, sign: 1 };
    this.anim.resetPose();
    this.anim.play('crouchIdle', { fade: 0 }) || this.anim.play('idle', { fade: 0 });
    this.fx.clear();
    this._updateHitboxes();
  }

  get alive() {
    return this.state !== 'defeat' && this.state !== 'dead';
  }

  get vulnerable() {
    return this.alive && this.state !== 'dormant' && this.state !== 'intro';
  }

  get enraged() {
    return this.hp <= this.cfg.health * 0.5;
  }

  startIntro() {
    if (this.state !== 'dormant') return;
    this._set('intro');
    this.anim.play('crouchToStand', { fade: 0.2 }) || this.anim.play('idle');
  }

  _set(state) {
    const prev = this.state;
    this.state = state;
    if (state !== 'roarPrep') this._glow = 0;
    if (prev === 'roarPrep' && state !== 'roar') this.fx.setRing(null); // charge interrupted (stagger / defeat / player down)
    this.t = 0;
    this._emit('state', { state, prev });
  }

  takeDamage(amount, part = 'body') {
    if (!this.vulnerable) {
      this.stats.ignoredHits++;
      return 0;
    }
    const applied = Math.min(this.hp, amount);
    this.hp -= applied;
    this.stats.hitsTaken++;
    this.stats.damageTaken += applied;
    this.anim.flinch = Math.min(0.22, this.anim.flinch + (part === 'head' ? 0.12 : 0.07));
    this._flash = 0.12;
    this._emit('damaged', { amount: applied, part, hp: this.hp });
    if (this.hp <= 0) {
      this._defeat();
      return applied;
    }
    // Stagger (hit reaction) on burst damage, never during the active strike.
    const now = this._clock ?? 0;
    this.recent.push({ t: now, a: applied });
    const st = this.cfg.stagger;
    this.recent = this.recent.filter((r) => now - r.t <= st.window);
    const sum = this.recent.reduce((s, r) => s + r.a, 0);
    if (sum >= st.damage && this.staggerCd <= 0 && this.state !== 'burst' && this.state !== 'slam') {
      this.recent.length = 0;
      this.staggerCd = st.cooldown;
      this.stats.staggers++;
      this.fx.setLaser(null);
      this.fx.setRing(null);
      this._set('stagger');
      this.anim.play('land', { fade: 0.1, restart: true }) || this.anim.play('idle');
    }
    return applied;
  }

  _defeat() {
    this.fx.clear();
    this._set('defeat');
    this.anim.play('standToCrouch', { fade: 0.2 }) || this.anim.play('idle');
    this.anim.dropGun(this.floorY);
    this.anim.toppleSide = Math.random() < 0.5 ? -1 : 1;
    this._emit('defeated');
  }

  /** Player chest point (aim target). */
  _chest(player) {
    return _v.copy(player.position).setY(player.position.y + player.body.height * 0.72).clone();
  }

  _playerBox(player) {
    const p = player.position;
    const r = player.body.radius;
    return { box: new THREE.Box3(new THREE.Vector3(p.x - r, p.y, p.z - r), new THREE.Vector3(p.x + r, p.y + player.body.height, p.z + r)), player: true };
  }

  _eye() {
    return this.position.clone().setY(this.floorY + this.cfg.height * 0.78);
  }

  hasLOS(player) {
    return !segmentBlocked(this.collision.colliders, this._eye(), this._chest(player));
  }

  _turnTo(yaw, rate, dt) {
    const d = wrap(yaw - this.facing);
    const step = rate * dt;
    this.facing = wrap(this.facing + THREE.MathUtils.clamp(d, -step, step));
    this.model.root.rotation.y = this.facing;
    return Math.abs(d);
  }

  /** Move with collision, clamp to the leash; feeds the stuck detector. */
  _move(dir, speed, dt) {
    const L = this.cfg.leash;
    const before = this.position.clone();
    const delta = dir.clone().multiplyScalar(speed * dt);
    this.collision.moveBody(this.body, delta, { canStep: false });
    this.position.x = THREE.MathUtils.clamp(this.position.x, L[0], L[2]);
    this.position.z = THREE.MathUtils.clamp(this.position.z, L[1], L[3]);
    this.position.y = this.floorY;
    const st = this.stuck;
    st.moved += before.distanceTo(this.position);
    st.wanted += speed * dt;
    st.t += dt;
    const S = this.cfg.stuck;
    if (st.t >= S.checkTime) {
      if (st.wanted > 0.2 && st.moved / st.wanted < S.minRatio && st.sideT <= 0) {
        st.sideT = S.sidestepTime;
        st.sign = -st.sign;
        this.stats.sidesteps++;
      }
      st.t = st.moved = st.wanted = 0;
    }
  }

  _updateHitboxes() {
    const rig = this.model.rig;
    const [body, head] = this.hitboxes;
    if (!rig) {
      body.box.setFromCenterAndSize(this.position.clone().setY(this.floorY + this.cfg.height / 2), new THREE.Vector3(1, this.cfg.height, 1));
      head.box.makeEmpty();
      return;
    }
    const b = body.box.makeEmpty();
    for (const n of ['Hips', 'Spine1', 'Spine2', 'Neck', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot']) b.expandByPoint(rig.get(n).getWorldPosition(_v));
    b.expandByVector(_v.set(this.cfg.hitbox.bodyPad, 0.12, this.cfg.hitbox.bodyPad));
    const hp = rig.get('Head').getWorldPosition(_v).clone();
    hp.y += this.cfg.hitbox.headRadius * 0.6;
    head.box.setFromCenterAndSize(hp, _v.setScalar(this.cfg.hitbox.headRadius * 2));
  }

  /** ctx: { player, health (PlayerHealth), passive (player down: no attacks) } */
  update(dt, ctx) {
    this._clock = (this._clock ?? 0) + dt;
    this.t += dt;
    this.slamCd = Math.max(0, this.slamCd - dt);
    this.stompCd = Math.max(0, (this.stompCd ?? 0) - dt);
    this.roarCd = Math.max(0, (this.roarCd ?? 0) - dt);
    this.staggerCd = Math.max(0, this.staggerCd - dt);
    const { player } = ctx;
    const toP = player.position.clone().sub(this.position).setY(0);
    const dist = toP.length();
    const yawToP = Math.atan2(toP.x, toP.z);
    const C = this.cfg;
    let aimTarget = null;
    let aimW = 0;
    let carry = 1;

    if (ctx.passive && this.alive && this.state !== 'dormant' && this.state !== 'intro' && this.state !== 'recovery') {
      this.fx.setLaser(null);
      this.fx.setRing(null);
      this._glow = 0;
      this._set('recovery'); // player down: stop attacking, stand and wait
      this.recoveryTime = 1e9;
    }

    switch (this.state) {
      case 'dormant':
        break;
      case 'intro': {
        this._turnTo(yawToP, C.turnRate * 0.6, dt);
        if (this.anim.current === 'crouchToStand' && this.anim.progress() >= 1) this.anim.play('idle', { fade: 0.3 });
        // introHold: a cutscene owns the intro; the AI starts when it releases the hold.
        if (this.t >= C.introTime && !this.introHold) {
          this.anim.play('idle', { fade: 0.3 });
          this.moveT = 0;
          this._set('approach');
          this._emit('combat');
        }
        break;
      }
      case 'approach': {
        this.moveT += dt;
        const los = this.hasLOS(player);
        const st = this.stuck;
        st.sideT = Math.max(0, st.sideT - dt);
        const ph = this.phase;
        let dir = null;
        let speed = 0;
        if (st.sideT > 0) {
          dir = new THREE.Vector3(toP.z, 0, -toP.x).normalize().multiplyScalar(st.sign);
          speed = C.walkSpeed;
        } else if (dist > C.runBeyond) {
          dir = toP.clone().normalize();
          speed = C.runSpeed;
        } else if (dist > C.keepRange[1] || !los) {
          dir = toP.clone().normalize();
          speed = C.walkSpeed;
        } else if (dist < C.keepRange[0] && this.slamCd > 0 && this.stompCd > 0) {
          dir = toP.clone().normalize().negate();
          speed = C.walkSpeed;
        } else if (C.strafe) {
          // In range with line of sight: circle the player (no standing idle), switching side now and then.
          if ((this.strafeT -= dt) <= 0) {
            const [a, b] = C.strafe.switchTime;
            this.strafeT = a + Math.random() * (b - a);
            this.strafeSign = Math.random() < 0.5 ? -1 : 1;
          }
          dir = new THREE.Vector3(toP.z, 0, -toP.x).normalize().multiplyScalar(this.strafeSign);
          speed = C.strafe.speed;
        }
        speed *= ph.speed;
        if (dir && dist > 0.1) {
          this._turnTo(Math.atan2(dir.x, dir.z), C.turnRate, dt);
          this._move(dir, speed, dt);
          const key = speed >= C.runSpeed * 0.95 ? 'run' : 'walk';
          this.anim.play(key, { fade: 0.3, rate: speed / this.anim.naturalSpeed(key) });
        } else {
          this._turnTo(yawToP, C.turnRate, dt);
          this.anim.play('idle', { fade: 0.3 });
        }
        aimTarget = this._chest(player);
        aimW = 0;
        if (this.moveT >= C.minMoveTime * ph.move && !ctx.passive) this._chooseAttack(player, dist, los);
        break;
      }
      case 'burstPrep': {
        const B = this._burstCfg();
        const lockAt = B.prep - B.lock;
        if (this.t < lockAt) {
          this.aimPoint.copy(this._chest(player));
          this._turnTo(yawToP, C.turnRate * 0.8, dt);
        } else if (!this.lockedDir) {
          this.lockedDir = this.aimPoint.clone().sub(this.anim.muzzle).normalize();
          this._emit('telegraph', { attack: 'burst', variant: this.attack.variant, phase: 'lock' });
        }
        this.anim.play('idle', { fade: 0.25 });
        aimTarget = this.aimPoint;
        aimW = 1;
        const dir = this.lockedDir ?? this.aimPoint.clone().sub(this.anim.muzzle).normalize();
        const end = this._traceShot(this.anim.muzzle, dir, player, B.range).point;
        this.fx.setLaser(this.lockedDir ? 'lock' : 'track', this.anim.muzzle, end);
        if (this.t >= B.prep) {
          this.fx.setLaser(null);
          this.attack.fired = 0;
          this.attack.next = 0;
          this._set('burst');
        }
        break;
      }
      case 'burst': {
        const B = this._burstCfg();
        aimTarget = this.aimPoint;
        aimW = 1;
        const a = this.attack;
        const CH = C.chase;
        if (CH && this.lockedDir && ctx.player) {
          // Chasing fire: rotate the locked aim toward the player at a limited rate.
          const want = this._chest(player).sub(this.anim.muzzle).normalize();
          const ang = this.lockedDir.angleTo(want);
          const maxA = THREE.MathUtils.degToRad(CH.trackDeg) * dt;
          if (ang > 1e-4) this.lockedDir.lerp(want, Math.min(1, maxA / ang)).normalize();
          this.aimPoint.copy(this.anim.muzzle).addScaledVector(this.lockedDir, 10);
          this._turnTo(Math.atan2(this.lockedDir.x, this.lockedDir.z), C.turnRate * 0.5, dt);
          if (dist > C.keepRange[0]) {
            this._move(toP.clone().normalize(), CH.walk, dt);
            this.anim.play('walk', { fade: 0.3, rate: CH.walk / this.anim.naturalSpeed('walk') });
          } else this.anim.play('idle', { fade: 0.3 });
        }
        while (a.fired < B.shots && this.t >= a.next) {
          this._fire(player, ctx.health);
          a.fired++;
          a.next += B.interval;
        }
        this.anim.flinch = Math.max(this.anim.flinch, 0.03); // recoil
        if (a.fired >= B.shots && this.t >= a.next) this._recover(B.recovery * this.phase.recovery);
        break;
      }
      case 'roarPrep': {
        const R = C.roar;
        const k = Math.min(1, this.t / R.prep);
        this._turnTo(yawToP, C.turnRate * 0.6, dt);
        if (this.anim.current === 'standToCrouch' && this.anim.progress() >= 1 && this.anim.has('crouchIdle')) this.anim.play('crouchIdle', { fade: 0.3 });
        this.anim.flinch = Math.max(this.anim.flinch, 0.05 + 0.12 * k * (0.5 + 0.5 * Math.sin(this.t * 30))); // shaking charge
        this._glow = k;
        this.fx.setRing(this.position, R.radius, k);
        carry = 0.5;
        if (this.t >= R.prep) {
          this.fx.setRing(null);
          this.fx.shockwave(this.position, R.radius);
          this._glow = 0;
          const pd = player.position.clone().sub(this.position).setY(0).length();
          const dy = player.position.y - this.floorY;
          const los = this.hasLOS(player);
          const hit = pd <= R.radius + player.body.radius && dy < R.maxHeight && dy > -0.5 && los;
          if (hit && ctx.health.damage(R.damage, this.attack.id, { source: 'roar' }) > 0) this.stats.playerHits++;
          this._emit('roar', { hit, blocked: pd <= R.radius && !los, dist: +pd.toFixed(2) });
          this.anim.play('crouchToStand', { fade: 0.08, rate: 2.0, restart: true }) || this.anim.play('idle');
          this._set('roar');
        }
        break;
      }
      case 'roar':
        carry = 0.5;
        if (this.t >= 0.6) this._recover(C.roar.recovery);
        break;
      case 'slamPrep': {
        if (this.anim.current === 'standToCrouch' && this.anim.progress() >= 1 && this.anim.has('crouchIdle')) this.anim.play('crouchIdle', { fade: 0.2 });
        const S = this._slamCfg();
        this.fx.setRing(this.position, S.radius, Math.min(1, this.t / S.prep));
        carry = 0.6;
        if (this.t >= S.prep) {
          this.fx.setRing(null);
          this.fx.shockwave(this.position, S.radius);
          const pd = player.position.clone().sub(this.position).setY(0).length();
          const dy = player.position.y - this.floorY;
          const hit = pd <= S.radius + player.body.radius && dy < C.slam.maxHeight && dy > -0.5;
          if (hit && ctx.health.damage(S.damage, this.attack.id, { source: this.attack.variant }) > 0) this.stats.playerHits++;
          this._emit('slam', { hit, variant: this.attack.variant });
          this.anim.play('crouchToStand', { fade: 0.08, rate: 1.7, restart: true }) || this.anim.play('idle');
          this._set('slam');
        }
        break;
      }
      case 'slam':
        carry = 0.6;
        if (this.t >= 0.5) this._recover(this._slamCfg().recovery * this.phase.recovery);
        break;
      case 'recovery':
        this._turnTo(yawToP, C.turnRate * 0.5, dt);
        if (this.anim.current !== 'idle' && (this.anim.current !== 'crouchToStand' || this.anim.progress() >= 1)) this.anim.play('idle', { fade: 0.3, rate: 0.85 });
        if (this.t >= this.recoveryTime && !ctx.passive) {
          this.moveT = 0;
          this._set('approach');
        }
        break;
      case 'stagger':
        carry = 0.7;
        if (this.t >= C.stagger.time) {
          this.anim.play('idle', { fade: 0.3 });
          this.moveT = 0;
          this._set('approach');
        }
        break;
      case 'defeat': {
        carry = 0;
        if (this.anim.current === 'standToCrouch' && this.anim.progress() >= 1 && this.anim.has('crouchIdle')) this.anim.play('crouchIdle', { fade: 0.25 });
        const f = THREE.MathUtils.clamp((this.t - 0.7) / 1.1, 0, 1);
        this.anim.topple = f * f * (3 - 2 * f);
        if (this.t >= 2.2) this._set('dead');
        break;
      }
      case 'dead':
        carry = 0;
        this.anim.topple = 1;
        break;
    }

    this._pushPlayer(player);
    this.anim.update(dt, { aimTarget, aimW, carry });
    this.fx.update(dt);
    this._applyFlash(dt);
    this._updateHitboxes();
  }

  /** Pressure phase from the health fraction (cfg.phases), with its index. */
  get phase() {
    const f = this.hp / this.cfg.health;
    const ps = this.cfg.phases ?? [{ below: 1, speed: 1, move: 1, recovery: 1 }];
    let i = 0;
    ps.forEach((p, k) => {
      if (f <= p.below) i = k;
    });
    return { ...ps[i], index: i };
  }

  _burstCfg() {
    const B = this.cfg.burst;
    const v = this.attack?.variant;
    const base = { lock: B.lock, interval: B.interval, damage: B.damage, recovery: B.recovery, range: B.range };
    if (v === 'snap' || v === 'heavy') return { ...base, ...B[v] };
    return this.enraged ? { ...base, prep: B.enrage.prep, shots: B.enrage.shots } : { ...base, prep: B.prep, shots: B.shots };
  }

  _slamCfg() {
    const S = this.cfg.slam;
    return this.attack?.variant === 'stomp' ? { ...S, ...S.stomp } : S;
  }

  /** Weighted random choice among the attacks valid right now (never three of a kind in a row). */
  _chooseAttack(player, dist, los) {
    const C = this.cfg;
    const W = C.weights;
    const pi = this.phase.index;
    const grounded = Math.abs(player.position.y - this.floorY) < C.slam.maxHeight;
    const opts = [];
    const add = (v, ok) => {
      const w = W ? (W[v]?.[Math.min(pi, W[v].length - 1)] ?? 0) : v === 'burst' || v === 'slam' ? 1 : 0;
      const h = this.history;
      if (ok && w > 0 && !(h.length >= 2 && h[h.length - 1] === v && h[h.length - 2] === v)) opts.push([v, w]);
    };
    const B = C.burst;
    add('stomp', C.slam.stomp && dist <= C.slam.stomp.range && this.stompCd <= 0 && grounded);
    add('slam', dist <= C.slam.range && this.slamCd <= 0 && grounded);
    add('roar', C.roar && dist <= C.roar.range && this.roarCd <= 0);
    const shoot = los && dist > 1.5;
    add('burst', shoot && dist <= B.range);
    add('snap', B.snap && shoot && dist <= B.snap.range);
    add('heavy', B.heavy && shoot && dist <= B.heavy.range);
    if (!opts.length) return;
    let r = Math.random() * opts.reduce((a, [, w]) => a + w, 0);
    let pick = opts[0][0];
    for (const [v, w] of opts) if ((r -= w) <= 0) { pick = v; break; }
    this.history.push(pick);
    if (this.history.length > 6) this.history.shift();
    this.stats.variants = this.stats.variants ?? {};
    this.stats.variants[pick] = (this.stats.variants[pick] ?? 0) + 1;
    if (pick === 'roar') this._startRoar();
    else if (pick === 'slam' || pick === 'stomp') this._startSlam(pick);
    else this._startBurst(player, pick);
  }

  _startBurst(player, variant = 'burst') {
    this.attack = { id: ATTACK_ID++, kind: 'burst', variant };
    this.lockedDir = null;
    this.aimPoint.copy(this._chest(player));
    this.stats.attacks.burst++;
    this._set('burstPrep');
    this._emit('telegraph', { attack: 'burst', variant, phase: 'track' });
  }

  _startSlam(variant = 'slam') {
    this.attack = { id: ATTACK_ID++, kind: 'slam', variant };
    const S = this._slamCfg();
    if (variant === 'stomp') this.stompCd = S.cooldown;
    else this.slamCd = S.cooldown;
    this.stats.attacks.slam++;
    // Stomp: same crouch wind-up, played faster to match its shorter prep.
    this.anim.play('standToCrouch', { fade: 0.15, rate: variant === 'stomp' ? 1.5 : 1.0, restart: true }) || this.anim.play('idle');
    this._set('slamPrep');
    this._emit('telegraph', { attack: 'slam', variant });
  }

  _startRoar() {
    this.attack = { id: ATTACK_ID++, kind: 'roar', variant: 'roar' };
    this.roarCd = this.cfg.roar.cooldown;
    this.stats.attacks.roar = (this.stats.attacks.roar ?? 0) + 1;
    this.anim.play('standToCrouch', { fade: 0.2, rate: 0.6, restart: true }) || this.anim.play('idle');
    this._set('roarPrep');
    this._emit('telegraph', { attack: 'roar', variant: 'roar', time: this.cfg.roar.prep });
  }

  _recover(time) {
    this._glow = 0;
    this.recoveryTime = time;
    this.attack = null;
    this.lockedDir = null;
    this._set('recovery');
  }

  /** First thing a boss shot along dir hits: { point, player: bool }. */
  _traceShot(from, dir, player, range) {
    const wall = rayBoxes(this.collision.colliders, from, dir, range);
    const pb = rayBoxes([this._playerBox(player)], from, dir, wall ? wall.t : range);
    if (pb) return { point: pb.point, player: true };
    return { point: wall ? wall.point : from.clone().addScaledVector(dir, range), player: false };
  }

  _fire(player, health) {
    const B = { spreadDeg: this.cfg.burst.spreadDeg, ...this._burstCfg() };
    const dir = this.lockedDir.clone();
    const s = (B.spreadDeg * Math.PI) / 180;
    dir.x += (Math.random() * 2 - 1) * s;
    dir.y += (Math.random() * 2 - 1) * s;
    dir.z += (Math.random() * 2 - 1) * s;
    dir.normalize();
    const from = this.anim.muzzle.clone();
    const res = this._traceShot(from, dir, player, B.range);
    this.fx.shot(from, res.point);
    this.stats.shotsFired++;
    const seg = this.cfg.chase?.rehit ? Math.floor(this.t / this.cfg.chase.rehit) : 0;
    if (res.player && health.damage(B.damage, `${this.attack.id}:${seg}`, { source: this.attack.variant ?? 'burst' }) > 0) this.stats.playerHits++;
    this._emit('shot', { hitPlayer: res.player, variant: this.attack.variant });
  }

  /** Keep the player out of the boss's body (horizontal push, walls respected). */
  _pushPlayer(player) {
    if (this.state === 'dead' || this.state === 'defeat') return;
    const p = player.position;
    if (p.y > this.floorY + this.cfg.height || p.y + player.body.height < this.floorY) return;
    const d = _v.copy(p).sub(this.position).setY(0);
    const min = this.body.radius + player.body.radius;
    const len = d.length();
    if (len >= min) return;
    const n = len > 1e-4 ? d.divideScalar(len) : new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    this.collision.moveBody(player.body, n.clone().multiplyScalar(min - len), { canStep: false });
  }

  _applyFlash(dt) {
    const f = Math.max(0, (this._flash ?? 0) - dt);
    this._flash = f;
    if (!this._mats) {
      this._mats = [];
      this.model.model?.traverse((o) => {
        if (!o.isMesh) return;
        o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.emissive) this._mats.push({ m, e0: m.emissive.clone() });
      });
    }
    for (const { m, e0 } of this._mats) {
      if (f > 0) m.emissive.setRGB(0.9, 0.15, 0.1);
      else if (this._glow > 0) m.emissive.copy(e0).lerp(_GLOW, this._glow * (0.75 + 0.25 * Math.sin(this._clock * 18)));
      else m.emissive.copy(e0);
    }
  }

  info() {
    return { state: this.state, hp: Math.max(0, Math.round(this.hp)), max: this.cfg.health, enraged: this.enraged, pos: this.position.toArray().map((v) => +v.toFixed(2)), stats: this.stats };
  }
}
