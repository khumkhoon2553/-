// Minimal player health for the boss encounter.
//
// damage(amount, attackId): each attack instance (id) can hurt the player once, and any
// hit gives a short invulnerability window, so a burst or a lingering shockwave never
// stacks damage. Listeners: onDamage(amount, info), onDefeat().
export class PlayerHealth {
  constructor({ max = 100, invulnerable = 0.4 } = {}) {
    this.max = max;
    this.invulnerableTime = invulnerable;
    this.reset();
    this.onDamage = null;
    this.onDefeat = null;
  }

  reset() {
    this.hp = this.max;
    this.alive = true;
    this.invuln = 0;
    this._attacks = new Set();
    this.stats = { hits: 0, damage: 0, blockedRepeat: 0 };
  }

  update(dt) {
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
  }

  /** Returns the damage applied (0 if ignored). */
  damage(amount, attackId, info = {}) {
    if (!this.alive || amount <= 0) return 0;
    if (attackId !== undefined && this._attacks.has(attackId)) {
      this.stats.blockedRepeat++;
      return 0;
    }
    if (this.invuln > 0) return 0;
    if (attackId !== undefined) this._attacks.add(attackId);
    const applied = Math.min(this.hp, amount);
    this.hp -= applied;
    this.invuln = this.invulnerableTime;
    this.stats.hits++;
    this.stats.damage += applied;
    this.onDamage?.(applied, info);
    if (this.hp <= 0) {
      this.alive = false;
      this.onDefeat?.();
    }
    return applied;
  }
}
