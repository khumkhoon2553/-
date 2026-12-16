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
      <div class="start hidden" data-el="start">
        <div class="start-panel">
          <div class="start-title">PARKOUR PROTOTYPE</div>
          <div class="start-sub">Phase 2 · Crouch &amp; slide</div>
          <div class="start-cta">Click to play</div>
          <div class="start-hint">Mouse look · Esc releases the mouse</div>
        </div>
      </div>
      <div class="panel help">
        <div><b>WASD</b> move</div>
        <div><b>Shift</b> sprint</div>
        <div><b>Space</b> jump (hold = higher)</div>
        <div><b>C</b> crouch (toggle)</div>
        <div><b>Shift+C</b> slide (while sprinting)</div>
        <div><b>Mouse</b> look · <b>Wheel</b> zoom</div>
        <div><b>R</b> respawn</div>
        <div class="muted">F cover · LMB fire — later phases</div>
      </div>
      <div class="panel stats">
        <div class="speed"><span data-el="speed">0.0</span><small> m/s</small></div>
        <div class="speedbar"><div data-el="speedFill"></div></div>
        <div class="state" data-el="state">idle</div>
      </div>
      <div class="panel animdebug" data-el="animDebug">
        <div class="ad-title">ANIMATION DEBUG <span class="muted">(\` to hide)</span></div>
        <div class="ad-row"><span>state</span><b data-el="adState">—</b></div>
        <div class="ad-row"><span>move</span><b data-el="adMove">—</b></div>
        <div class="ad-row"><span>posture</span><b data-el="adPosture">—</b></div>
        <div class="ad-row"><span>speed</span><b data-el="adSpeed">—</b></div>
        <div class="ad-row"><span>rate</span><b data-el="adRate">—</b></div>
        <div class="ad-row"><span>transition</span><b data-el="adTransition">—</b></div>
        <div class="ad-clips" data-el="adClips"></div>
      </div>
      <div class="warning hidden" data-el="warning"></div>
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

  toggleDebug() {
    this.el.animDebug.classList.toggle('hidden');
  }

  /** Development overlay: active clips + weights, state, speed, transition. */
  updateAnimDebug(info, moveState, player = null) {
    if (this._t !== 0 || this.el.animDebug.classList.contains('hidden')) return; // same 80 ms throttle as update()
    this.el.adMove.textContent = moveState;
    if (player) {
      const flags = [];
      if (player.standBlocked) flags.push('stand blocked');
      if (player.standQueued) flags.push('stand queued');
      if (player.slideForced) flags.push('forced');
      this.el.adPosture.textContent = `${player.posture} h=${player.body.height.toFixed(2)}${flags.length ? ' · ' + flags.join(', ') : ''}`;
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

  onStartClick(fn) {
    this.el.start.addEventListener('click', fn);
  }

  setPointerLocked(locked) {
    this.el.start.classList.toggle('hidden', locked);
  }

  warn(msg) {
    this.el.warning.textContent = msg;
    this.el.warning.classList.remove('hidden');
  }

  update(dt, player, maxSpeed) {
    this._t += dt;
    if (this._t < 0.08) return;
    this._t = 0;
    const s = player.horizontalSpeed;
    this.el.speed.textContent = s.toFixed(1);
    this.el.speedFill.style.width = `${Math.min(100, (s / maxSpeed) * 100)}%`;
    this.el.state.textContent = player.state;
  }
}
