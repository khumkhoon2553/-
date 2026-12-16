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
          <div class="start-sub">Phase 1 · Movement sandbox</div>
          <div class="start-cta">Click to play</div>
          <div class="start-hint">Mouse look · Esc releases the mouse</div>
        </div>
      </div>
      <div class="panel help">
        <div><b>WASD</b> move</div>
        <div><b>Shift</b> sprint</div>
        <div><b>Space</b> jump (hold = higher)</div>
        <div><b>Mouse</b> look · <b>Wheel</b> zoom</div>
        <div><b>R</b> respawn</div>
        <div class="muted">C crouch · Shift+C slide · F cover · LMB fire — later phases</div>
      </div>
      <div class="panel stats">
        <div class="speed"><span data-el="speed">0.0</span><small> m/s</small></div>
        <div class="speedbar"><div data-el="speedFill"></div></div>
        <div class="state" data-el="state">idle</div>
      </div>
      <div class="warning hidden" data-el="warning"></div>
    `;
    container.appendChild(this.root);
    this.el = {};
    this.root.querySelectorAll('[data-el]').forEach((n) => (this.el[n.dataset.el] = n));
    this._t = 0;
  }

  setLoadingProgress(f) {
    this.el.bar.style.width = `${Math.round(f * 100)}%`;
    this.el.loadingText.textContent = `Character model… ${Math.round(f * 100)}%`;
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
