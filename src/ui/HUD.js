// DOM overlay: loading screen, click-to-play prompt, controls help, debug readout.
export class HUD {
  constructor(container) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="loading" data-el="loading">
        <div class="loading-title">LOADING</div>
        <div class="bar"><div class="bar-fill" data-el="bar"></div></div>
        <div class="loading-text" data-el="loadingText">Character model…</div>
      </div>
      <div class="capture hidden" data-el="start"><span>Click to capture the mouse</span></div>
      <div class="game-hud" data-el="gameHud">
      <div class="objective" data-el="objective"><small>OBJECTIVE</small><span data-el="objText"></span></div>
      <div class="panel help dev hidden">
        <div><b>WASD</b> move</div>
        <div><b>Shift</b> sprint</div>
        <div><b>C</b> crouch (toggle)</div>
        <div><b>Shift+C</b> slide (while sprinting)</div>
        <div><b>Hold Space</b> while running: vault · mantle · wall climb · swing bars</div>
        <div><b>F</b> cover · <b>A/D</b> along · <b>W</b> at edge: next cover / corner · <b>S</b>/<b>F</b> leave</div>
        <div><b>RMB</b> aim · <b>LMB</b> fire (hold: auto) · <b>R</b> reload</div>
        <div><b>Mouse</b> look · <b>Wheel</b> zoom</div>
        <div><b>Backspace</b> back to checkpoint</div>
      </div>
      <div class="panel stats dev hidden">
        <div class="speed"><span data-el="speed">0.0</span><small> m/s</small></div>
        <div class="speedbar"><div data-el="speedFill"></div></div>
        <div class="state" data-el="state">idle</div>
      </div>
      <div class="panel animdebug dev hidden" data-el="animDebug">
        <div class="ad-title">ANIMATION DEBUG <span class="muted">(\` to hide)</span></div>
        <div class="ad-row"><span>state</span><b data-el="adState">—</b></div>
        <div class="ad-row"><span>move</span><b data-el="adMove">—</b></div>
        <div class="ad-row"><span>posture</span><b data-el="adPosture">—</b></div>
        <div class="ad-row"><span>speed</span><b data-el="adSpeed">—</b></div>
        <div class="ad-row"><span>rate</span><b data-el="adRate">—</b></div>
        <div class="ad-row"><span>transition</span><b data-el="adTransition">—</b></div>
        <div class="ad-row"><span>parkour</span><b data-el="adParkour">—</b></div>
        <div class="ad-row"><span>last</span><b data-el="adParkourLast">—</b></div>
        <div class="ad-row"><span>cover</span><b data-el="adCover">—</b></div>
        <div class="ad-row"><span>cover last</span><b data-el="adCoverLast">—</b></div>
        <div class="ad-row"><span>weapon</span><b data-el="adWeapon">—</b></div>
        <div class="ad-row"><span>weapon last</span><b data-el="adWeaponLast">—</b></div>
        <div class="ad-clips" data-el="adClips"></div>
      </div>
      <div class="crosshair hidden" data-el="crosshair"><i></i><i></i><i></i><i></i><b></b></div>
      <div class="panel weapon hidden" data-el="weapon">
        <div class="ammo"><span data-el="mag">0</span><small> / <span data-el="reserve">0</span></small></div>
        <div class="speedbar reloadbar"><div data-el="reloadFill"></div></div>
        <div class="state" data-el="weaponState">UZI</div>
      </div>
      <div class="location" data-el="location"><b data-el="locSection"></b><span data-el="locName"></span></div>
      <div class="banner hidden" data-el="banner"><div class="banner-title" data-el="bannerTitle"></div><div class="banner-sub" data-el="bannerSub"></div></div>
      <div class="toast hidden" data-el="toast"></div>
      <div class="warning hidden" data-el="warning"></div>
      <div class="prompt hidden" data-el="prompt"></div>
      <div class="bossbar hidden" data-el="bossBar">
        <div class="boss-portrait"></div>
        <div class="bossbar-body">
          <div class="bossbar-name"><span data-el="bossName"></span><em data-el="bossTag"></em></div>
          <div class="bossbar-track"><div class="chip" data-el="bossChip"></div><div class="fill" data-el="bossFill"></div><div class="segs"></div></div>
          <div class="bossbar-hp" data-el="bossHp"></div>
        </div>
      </div>
      <div class="hpbar hidden" data-el="hpBar">
        <div class="hp-portrait"></div>
        <div class="hp-body">
          <div class="hp-label">HP <b data-el="hpText"></b></div>
          <div class="hpbar-track"><div class="chip" data-el="hpChip"></div><div class="fill" data-el="hpFill"></div><div class="segs"></div></div>
        </div>
      </div>
      <div class="lowhp" data-el="lowHp"></div>
      <div class="hurt" data-el="hurt"></div>
      </div>
    `;
    container.appendChild(this.root);
    this.el = {};
    this.root.querySelectorAll('[data-el]').forEach((n) => (this.el[n.dataset.el] = n));
    this._t = 0;
  }

  setLoadingProgress(f, label = 'Character model…') {
    this.el.bar.style.width = `${Math.round(f * 100)}%`;
    this.el.loadingText.textContent = `${label} ${Math.round(f * 100)}%`;
  }

  setLoadingText(label) {
    this.el.bar.style.width = '0%';
    this.el.loadingText.textContent = label;
  }

  /** Backquote: developer panels (controls help, speed, animation debug). */
  toggleDebug() {
    this.devOn = !this.devOn;
    this.root.querySelectorAll('.dev').forEach((n) => n.classList.toggle('hidden', !this.devOn));
  }

  /** Whole gameplay HUD (hidden in menus / cutscenes). */
  setGameplayVisible(on) {
    this.el.gameHud.classList.toggle('hidden', !on);
    if (!on) {
      this.el.banner.classList.add('hidden');
      this.el.toast.classList.add('hidden');
    }
  }

  /** Clear transient messages (new run). */
  clearMessages() {
    this._bannerT = this._toastT = 0;
    this._hurt = 0;
    this.el.hurt.style.opacity = '0';
    this.el.banner.classList.add('hidden');
    this.el.toast.classList.add('hidden');
    this.setPrompt(null);
  }

  setObjective(text) {
    if (text === this._obj) return;
    this._obj = text;
    this.el.objText.textContent = text ?? '';
    this.el.objective.classList.toggle('hidden', !text);
    if (text) {
      this.el.objective.classList.remove('flash');
      void this.el.objective.offsetWidth; // restart the CSS animation
      this.el.objective.classList.add('flash');
    }
  }

  /** Development overlay: active clips + weights, state, speed, transition. */
  updateAnimDebug(info, moveState, player = null, parkour = null, cover = null, weapon = null) {
    if (!this.devOn || this._t !== 0) return; // same 80 ms throttle as update()
    this.el.adMove.textContent = moveState;
    if (player) {
      const flags = [];
      if (player.standBlocked) flags.push('stand blocked');
      if (player.standQueued) flags.push('stand queued');
      if (player.slideForced) flags.push('forced');
      this.el.adPosture.textContent = `${player.posture} h=${player.body.height.toFixed(2)}${flags.length ? ' · ' + flags.join(', ') : ''}`;
    }
    if (parkour) {
      this.el.adParkour.textContent = parkour.action === '—' ? '—' : `${parkour.action} · ${parkour.clip}`;
      this.el.adParkourLast.textContent = parkour.last ?? '—';
    }
    if (cover) {
      this.el.adCover.textContent = cover.state;
      this.el.adCoverLast.textContent = cover.last ?? '—';
    }
    if (weapon) {
      this.el.adWeapon.textContent = weapon.state;
      this.el.adWeaponLast.textContent = weapon.last ?? '—';
    }
    if (!info) {
      this.el.adState.textContent = 'procedural fallback';
      return;
    }
    this.el.adState.textContent = info.state;
    this.el.adSpeed.textContent = `${info.speed.toFixed(2)} m/s`;
    this.el.adRate.textContent = info.playbackRate > 0 ? `${info.playbackRate.toFixed(2)}x  phase ${info.phase.toFixed(2)}` : '—';
    this.el.adTransition.textContent = info.transition;
    this.el.adClips.innerHTML = info.clips
      .map(([k, w]) => `<div class="ad-clip"><span>${k}</span><div class="ad-bar"><div style="width:${Math.round(w * 100)}%"></div></div><em>${Math.round(w * 100)}%</em></div>`)
      .join('');
  }

  hideLoading() {
    this.el.loading.classList.add('hidden');
  }

  /** Small "click to capture the mouse" hint (gameplay without pointer lock). */
  setCaptureHint(show) {
    this.el.start.classList.toggle('hidden', !show);
  }

  setPointerLocked(locked) {
    this.setCaptureHint(!locked);
  }

  warn(msg) {
    this.el.warning.textContent = msg;
    this.el.warning.classList.remove('hidden');
  }

  /** Phase 7: current section + checkpoint (top centre). */
  setLocation(section, name) {
    this.el.locSection.textContent = section ?? '';
    this.el.locName.textContent = name ? ` · ${name}` : '';
  }

  /** Short message (checkpoint, out of bounds), fades after `time` s. */
  toast(text, time = 2.2) {
    this.el.toast.textContent = text;
    this.el.toast.classList.remove('hidden');
    this._toastT = time;
  }

  /** Big centre banner (new section, END). */
  banner(title, sub = '', time = 3) {
    this.el.bannerTitle.textContent = title;
    this.el.bannerSub.textContent = sub;
    this.el.banner.classList.remove('hidden');
    this._bannerT = time;
  }

  /**
   * Bar fill + trailing "chip" (shows the damage just taken, then catches up). Healing /
   * resets jump the chip up instantly.
   */
  _bar(fill, chip, f, key) {
    const prev = this[key];
    if (prev === f) return;
    this[key] = f;
    const w = `${(100 * Math.max(0, f)).toFixed(2)}%`;
    fill.style.width = w;
    chip.style.transition = prev === undefined || f > prev ? 'none' : '';
    chip.style.width = w;
  }

  /** Boss health bar (top centre); name null hides it. */
  setBossHealth(name, hp, max, tag = '') {
    this.el.bossBar.classList.toggle('hidden', !name);
    if (!name) return;
    if (this.el.bossName.textContent !== name) this.el.bossName.textContent = name;
    if (this.el.bossTag.textContent !== tag) this.el.bossTag.textContent = tag;
    this._bar(this.el.bossFill, this.el.bossChip, hp / max, '_bossF');
    const txt = hp <= 0 ? 'DEFEATED' : `${Math.ceil(hp)} / ${max} HP`;
    if (this.el.bossHp.textContent !== txt) this.el.bossHp.textContent = txt;
    this.el.bossBar.classList.toggle('defeated', hp <= 0);
  }

  /** Player health (bottom left); hp null hides it. Low health (<= 30%) pulses. */
  setPlayerHealth(hp, max) {
    this.el.hpBar.classList.toggle('hidden', hp === null);
    if (hp === null) {
      this.el.lowHp.classList.remove('on');
      return;
    }
    this._bar(this.el.hpFill, this.el.hpChip, hp / max, '_hpF');
    const txt = `${Math.max(0, Math.ceil(hp))} / ${max}`;
    if (this.el.hpText.textContent !== txt) this.el.hpText.textContent = txt;
    const low = hp > 0 && hp <= max * 0.3;
    this.el.hpBar.classList.toggle('low', low);
    this.el.lowHp.classList.toggle('on', low);
  }

  /** Damage feedback: red screen-edge flash. */
  hurt() {
    this._hurt = 1;
    this.el.hpBar.classList.remove('hit');
    void this.el.hpBar.offsetWidth;
    this.el.hpBar.classList.add('hit');
  }

  tick(dt) {
    if (this._hurt > 0) {
      this._hurt = Math.max(0, this._hurt - dt * 2.2);
      this.el.hurt.style.opacity = this._hurt.toFixed(3);
    }
    if (this._toastT > 0 && (this._toastT -= dt) <= 0) this.el.toast.classList.add('hidden');
    if (this._bannerT > 0 && (this._bannerT -= dt) <= 0) this.el.banner.classList.add('hidden');
  }

  /** Context prompt (cover / swing hints), bottom centre. null hides it. */
  setPrompt(text) {
    if (text === this._prompt) return;
    this._prompt = text;
    this.el.prompt.textContent = text ?? '';
    this.el.prompt.classList.toggle('hidden', !text);
  }

  /** Weapon HUD: crosshair (aim / hip fire), magazine / reserve, reload bar, status. */
  updateWeapon(w) {
    const el = this.el;
    if (!w) {
      el.weapon.classList.add('hidden');
      el.crosshair.classList.add('hidden');
      return;
    }
    el.weapon.classList.remove('hidden');
    el.crosshair.classList.toggle('hidden', !w.crosshair);
    if (w.crosshair) {
      const gap = 5 + w.spread * 4 + (1 - w.aimW) * 4;
      el.crosshair.style.setProperty('--gap', `${gap.toFixed(1)}px`);
      el.crosshair.classList.toggle('blocked', !!w.blocked);
      el.crosshair.classList.toggle('aiming', w.aimW > 0.5);
    }
    const key = `${w.mag}|${w.reserve}|${w.status}|${w.reload === null ? '' : w.reload.toFixed(2)}`;
    if (key === this._wkey) return;
    this._wkey = key;
    el.mag.textContent = w.mag;
    el.reserve.textContent = w.reserve;
    el.weapon.classList.toggle('low', w.mag <= Math.ceil(w.magazine * 0.2));
    el.reloadFill.style.width = w.reload === null ? `${(100 * w.mag) / w.magazine}%` : `${Math.round(w.reload * 100)}%`;
    el.weapon.classList.toggle('reloading', w.reload !== null);
    const label = { reloading: 'Reloading…', empty: w.reserve > 0 ? 'Empty — R reload' : 'Out of ammo', blocked: `Blocked — ${w.blocked ?? ''}`, aiming: 'UZI · aiming', 'hip fire': 'UZI · hip fire', lowered: 'UZI · lowered', ready: 'UZI' };
    el.weaponState.textContent = label[w.status] ?? 'UZI';
  }

  update(dt, player, maxSpeed) {
    if (!this.devOn) return;
    this._t += dt;
    if (this._t < 0.08) return;
    this._t = 0;
    const s = player.horizontalSpeed;
    this.el.speed.textContent = s.toFixed(1);
    this.el.speedFill.style.width = `${Math.min(100, (s / maxSpeed) * 100)}%`;
    this.el.state.textContent = player.state;
  }
}
