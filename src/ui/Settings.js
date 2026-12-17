// Player settings (localStorage): volumes, mouse sensitivity, graphics quality.
//
// apply() pushes them into the running game: AudioManager buses, the camera's mouse
// sensitivity (base value x multiplier) and the renderer (pixel ratio, shadows).

const KEY = 'graffiti-rush.settings.v1';

export const DEFAULT_SETTINGS = { master: 80, music: 70, sfx: 80, sensitivity: 1, quality: 'high' };

export const QUALITY = {
  low: { label: 'Low', pixelRatio: 0.75, shadows: false, shadowMap: 1024 },
  medium: { label: 'Medium', pixelRatio: 1, shadows: true, shadowMap: 1024 },
  high: { label: 'High', pixelRatio: 2, shadows: true, shadowMap: 2048 },
};

export class Settings {
  constructor({ audio, renderer, scene, sun, cameraCfg }) {
    this.audio = audio;
    this.renderer = renderer;
    this.scene = scene;
    this.sun = sun;
    this.cameraCfg = cameraCfg;
    this.baseSensitivity = cameraCfg.sensitivity;
    this.values = { ...DEFAULT_SETTINGS, ...this._read() };
    if (!QUALITY[this.values.quality]) this.values.quality = DEFAULT_SETTINGS.quality;
  }

  _read() {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  set(key, value) {
    this.values[key] = value;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.values));
    } catch {
      /* storage unavailable (private mode): settings still apply for this session */
    }
    this.apply(key);
  }

  reset() {
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) this.set(k, v);
  }

  apply(only = null) {
    const v = this.values;
    if (!only || ['master', 'music', 'sfx'].includes(only)) this.audio?.setVolumes({ master: v.master / 100, music: v.music / 100, sfx: v.sfx / 100 });
    if (!only || only === 'sensitivity') this.cameraCfg.sensitivity = this.baseSensitivity * v.sensitivity;
    if (!only || only === 'quality') this._applyQuality();
  }

  _applyQuality() {
    const q = QUALITY[this.values.quality];
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    r.setSize(window.innerWidth, window.innerHeight);
    const shadowsChanged = r.shadowMap.enabled !== q.shadows;
    r.shadowMap.enabled = q.shadows;
    if (this.sun && this.sun.shadow.mapSize.x !== q.shadowMap) {
      this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    if (shadowsChanged) {
      // Materials compile with or without shadow code: recompile them.
      this.scene.traverse((o) => {
        const m = o.material;
        if (!m) return;
        for (const mm of Array.isArray(m) ? m : [m]) mm.needsUpdate = true;
      });
    }
  }
}
