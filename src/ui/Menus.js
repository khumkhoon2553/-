import { QUALITY } from './Settings.js';

// Menu screens (DOM overlay): main menu, level select, settings, credits, pause, and the
// victory / defeat summary. Pure presentation: every button has a data-action handled by
// one delegated click listener that forwards to onAction(action, arg); the game flow
// decides what happens. While `busy` (a transition is running) clicks are ignored, so
// repeated clicks can't start two transitions.


const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class Menus {
  constructor(container, { onAction, sections, settings }) {
    this.onAction = onAction;
    this.sections = sections; // [{ id, letter, title, desc, start, checkpoints: [names] }]
    this.settings = settings;
    this.busy = false;
    this.screen = null;
    this.root = document.createElement('div');
    this.root.className = 'menus';
    this.root.innerHTML = this._html();
    container.appendChild(this.root);
    this.el = {};
    this.root.querySelectorAll('[data-el]').forEach((n) => (this.el[n.dataset.el] = n));
    this.screens = {};
    this.root.querySelectorAll('[data-screen]').forEach((n) => (this.screens[n.dataset.screen] = n));

    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-action]');
      if (!b || !this.root.contains(b)) return;
      e.stopPropagation();
      if (this.busy || b.disabled) return;
      this.onAction(b.dataset.action, b.dataset.arg ?? null);
    });
    // Settings controls (input events, one listener).
    this.root.addEventListener('input', (e) => {
      const k = e.target.dataset?.setting;
      if (!k) return;
      const v = e.target.type === 'range' ? Number(e.target.value) : e.target.value;
      this.settings.set(k, v);
      this._syncSettings();
    });
    this._syncSettings();
  }

  _html() {
    // Five level cards: only Level 1 (Graffiti City) exists; 2-5 are locked placeholders
    // (no content, no action: their buttons are disabled and carry no data-action).
    const lock = '<svg class="lv-lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3h1.5A1.5 1.5 0 0 1 20 11.5v9A1.5 1.5 0 0 1 18.5 22h-13A1.5 1.5 0 0 1 4 20.5v-9A1.5 1.5 0 0 1 5.5 10H7zm2 0h6V7a3 3 0 0 0-6 0v3z"/></svg>';
    const cards = [1, 2, 3, 4, 5]
      .map((n) =>
        n === 1
          ? `<div class="lv5-card open" data-level="1">
              <div class="lv-num">1</div>
              <div class="lv-letter">LEVEL 1</div>
              <div class="lv-title">Graffiti City</div>
              <div class="lv-desc">3 zones · final boss</div>
              <button class="btn" data-action="level1">SELECT</button>
            </div>`
          : `<div class="lv5-card locked" data-level="${n}" aria-disabled="true">
              <div class="lv-num">${n}</div>
              <div class="lv-letter">LEVEL ${n}</div>
              ${lock}
              <div class="lv-title">Locked</div>
              <div class="lv-desc">Not available</div>
              <button class="btn" disabled tabindex="-1">LOCKED</button>
            </div>`,
      )
      .join('');
    const zones = this.sections
      .map(
        (s, i) => `
        <div class="zone-card" data-zone="${i + 1}">
          <div class="zone-num">ZONE ${i + 1}</div>
          <div class="lv-title">${esc(s.title)}</div>
          <div class="lv-desc">${esc(s.desc)}</div>
          <div class="zone-status" data-el="zoneStatus${i + 1}"></div>
        </div>${i < this.sections.length - 1 ? '<div class="zone-arrow">▶</div>' : ''}`,
      )
      .join('');
    const q = Object.entries(QUALITY)
      .map(([k, v]) => `<option value="${k}">${v.label}</option>`)
      .join('');
    const slider = (k, label, min, max, step) =>
      `<label class="set-row"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" data-setting="${k}"><b data-val="${k}"></b></label>`;
    return `
      <div class="fade" data-el="fade"></div>
      <div class="screen main hidden" data-screen="main">
        <div class="stage">
          <div class="main-bg"></div>
          <div class="main-panel">
            <button class="gbtn" data-action="play">PLAY</button>
            <button class="gbtn" data-action="levels">LEVEL SELECT</button>
            <button class="gbtn" data-action="settings">SETTINGS</button>
            <button class="gbtn" data-action="credits">CREDITS</button>
            <div class="main-note">Click PLAY to start · audio starts on the first click</div>
          </div>
        </div>
      </div>

      <div class="screen dim levels hidden" data-screen="levels">
        <div class="mtitle">SELECT LEVEL</div>
        <div class="lv5-cards">${cards}</div>
        <div class="row"><button class="btn ghost" data-action="back">BACK</button></div>
      </div>

      <div class="screen dim zones hidden" data-screen="zones">
        <div class="mtitle">LEVEL 1 · GRAFFITI CITY</div>
        <div class="zone-sub">Zones are played in order: Zone 1 → Zone 2 → Zone 3 → Boss. They can't be selected individually.</div>
        <div class="zone-row">${zones}</div>
        <div class="row"><button class="btn" data-action="startLevel1">START LEVEL 1</button><button class="btn ghost" data-action="back">BACK</button></div>
      </div>

      <div class="screen dim settings hidden" data-screen="settings">
        <div class="mtitle">SETTINGS</div>
        <div class="set-panel">
          <div class="set-head">AUDIO</div>
          ${slider('master', 'Master volume', 0, 100, 1)}
          ${slider('music', 'Music volume', 0, 100, 1)}
          ${slider('sfx', 'SFX volume', 0, 100, 1)}
          <div class="set-head">CONTROLS</div>
          ${slider('sensitivity', 'Mouse sensitivity', 0.25, 3, 0.05)}
          <div class="set-head">GRAPHICS</div>
          <label class="set-row"><span>Quality</span><select data-setting="quality">${q}</select><b data-val="quality"></b></label>
          <div class="set-note">Low: 0.75x resolution, no shadows · Medium: 1x, 1024 shadows · High: up to 2x, 2048 shadows</div>
        </div>
        <div class="row"><button class="btn ghost" data-action="resetSettings">DEFAULTS</button><button class="btn" data-action="back">BACK</button></div>
      </div>

      <div class="screen dim credits hidden" data-screen="credits">
        <div class="mtitle">CREDITS</div>
        <div class="cr-panel">
          <p><b>GRAFFITI RUSH</b> — a third-person parkour prototype.</p>
          <p>Menu, HUD and end-screen artwork, music (SONGLOOP, SONGBOSSLOOP): the project's own assets.</p>
          <p>Character, boss and weapon models: generated with Tripo. Character animations: Mixamo.</p>
          <p>Built with three.js and Vite. City, cover, parkour, weapon and boss systems: built for this project.</p>
          <p class="muted">Sound effects are short synthesized placeholders (no SFX files in the project).</p>
        </div>
        <div class="row"><button class="btn" data-action="back">BACK</button></div>
      </div>

      <div class="screen dim pause hidden" data-screen="pause">
        <div class="mtitle">PAUSED</div>
        <div class="col">
          <button class="gbtn" data-action="resume">RESUME</button>
          <button class="gbtn" data-action="settings">SETTINGS</button>
          <button class="gbtn" data-action="restart">RESTART</button>
          <button class="gbtn" data-action="menu">MAIN MENU</button>
        </div>
        <div class="pause-help">
          <b>WASD</b> move · <b>Shift</b> sprint · <b>C</b> crouch · <b>Shift+C</b> slide · <b>hold Space</b> vault / mantle / climb / swing ·
          <b>F</b> cover · <b>RMB</b> aim · <b>LMB</b> fire · <b>R</b> reload · <b>Backspace</b> checkpoint · <b>Esc</b> pause
        </div>
        <div class="pause-sub" data-el="pauseSub"></div>
      </div>

      <div class="screen summary hidden" data-screen="summary">
        <div class="sum-bg" data-el="sumBg"></div>
        <div class="sum-panel">
          <div class="sum-title" data-el="sumTitle"></div>
          <div class="sum-msg" data-el="sumMsg"></div>
          <div class="sum-stats" data-el="sumStats"></div>
          <div class="row">
            <button class="btn" data-action="restart" data-el="sumRestart">RESTART</button>
            <button class="btn ghost" data-action="levels">LEVEL SELECT</button>
            <button class="btn ghost" data-action="menu">MAIN MENU</button>
          </div>
        </div>
      </div>
    `;
  }

  _syncSettings() {
    const v = this.settings.values;
    this.root.querySelectorAll('[data-setting]').forEach((n) => {
      const k = n.dataset.setting;
      if (String(n.value) !== String(v[k])) n.value = v[k];
    });
    this.root.querySelectorAll('[data-val]').forEach((n) => {
      const k = n.dataset.val;
      n.textContent = k === 'sensitivity' ? `${Number(v[k]).toFixed(2)}x` : k === 'quality' ? '' : `${v[k]}`;
    });
  }

  /** Show one screen (null hides all). */
  show(name) {
    this.screen = name;
    for (const [k, n] of Object.entries(this.screens)) n.classList.toggle('hidden', k !== name);
    this.root.classList.toggle('open', !!name);
    if (name === 'settings') this._syncSettings();
  }

  /** Zone progression display: statuses[i] in 'done' | 'next' | 'locked' (read-only). */
  setZoneStatus(statuses) {
    const label = { done: 'COMPLETED', next: 'START HERE', current: 'IN PROGRESS', locked: 'LOCKED' };
    statuses.forEach((st, i) => {
      const n = this.el[`zoneStatus${i + 1}`];
      n.textContent = label[st];
      n.parentElement.className = `zone-card ${st}`;
    });
  }

  setPauseInfo(text) {
    this.el.pauseSub.textContent = text ?? '';
  }

  /** Victory / defeat screen. stats: [[label, value], ...] (only real values). */
  showSummary({ victory, title, message, stats, restartLabel = 'RESTART' }) {
    const s = this.screens.summary;
    s.classList.toggle('victory', victory);
    s.classList.toggle('defeat', !victory);
    this.el.sumTitle.textContent = title;
    this.el.sumMsg.textContent = message;
    this.el.sumRestart.textContent = restartLabel;
    this.el.sumStats.innerHTML = stats.map(([k, v]) => `<div class="st"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
    this.show('summary');
  }

  /** Fade to black, run fn (may be async), fade back. Clicks are ignored meanwhile. */
  async transition(fn, time = 0.35) {
    if (this.busy) return false;
    this.busy = true;
    this.onTransition?.();
    const f = this.el.fade;
    f.style.transitionDuration = `${time}s`;
    f.classList.add('on');
    await new Promise((r) => setTimeout(r, time * 1000));
    try {
      await fn();
    } finally {
      f.classList.remove('on');
      await new Promise((r) => setTimeout(r, time * 1000));
      this.busy = false;
    }
    return true;
  }
}
