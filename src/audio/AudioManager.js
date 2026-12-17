// Web Audio: master / music / sfx buses, looping background music with crossfades.
//
// The AudioContext is created lazily on the first user gesture (browsers block audio
// before one). Music files are fetched + decoded once and cached; only one music source
// plays at a time (a crossfade briefly overlaps the outgoing source, which is then
// stopped and disconnected), so tracks never stack.
//
// There are no sound-effect files in the project, so sfx() synthesizes them (see SFX).

// Sound-effect recipes. Layer: noise (filter type) or oscillator (type); f -> f2 sweep
// over t seconds; v = peak gain; delay = offset. max = simultaneous voices, gap = minimum
// retrigger interval (s).
const tone = (f, f2, t, v, type = 'sine', delay = 0) => ({ f, f2, t, v, type, delay });
const noise = (filter, f, f2, t, v, delay = 0, q = 1) => ({ noise: filter, f, f2, t, v, delay, q });
const SFX = {
  // UI
  click: { max: 2, gap: 0.03, layers: [tone(660, 880, 0.06, 0.16, 'triangle')] },
  confirm: { max: 2, gap: 0.05, layers: [tone(520, 1040, 0.14, 0.2, 'triangle'), tone(780, 1560, 0.12, 0.08, 'triangle', 0.05)] },
  back: { max: 2, gap: 0.03, layers: [tone(520, 330, 0.1, 0.16, 'triangle')] },
  whoosh: { max: 1, gap: 0.2, layers: [noise('bandpass', 300, 2400, 0.32, 0.18, 0, 1.5)] },
  // UZI (shot sound paced by the weapon's own 'shot' events = its real fire rate)
  uzi: { max: 4, gap: 0.035, layers: [noise('bandpass', 2200, 900, 0.05, 0.32, 0, 0.9), tone(190, 55, 0.05, 0.14, 'square'), noise('highpass', 5000, 0, 0.018, 0.12)] },
  empty: { max: 1, gap: 0.12, layers: [tone(1900, 1500, 0.012, 0.12, 'square'), tone(1200, 1000, 0.015, 0.08, 'square', 0.035)] },
  reloadOut: { max: 1, gap: 0.2, layers: [noise('bandpass', 1300, 700, 0.06, 0.16, 0, 3), tone(900, 600, 0.03, 0.06, 'square', 0.02)] },
  reloadIn: { max: 1, gap: 0.2, layers: [tone(2100, 1700, 0.02, 0.12, 'square'), noise('bandpass', 1800, 1200, 0.04, 0.12, 0.05, 4), tone(1500, 1300, 0.02, 0.1, 'square', 0.12)] },
  aimIn: { max: 1, gap: 0.15, layers: [noise('lowpass', 900, 1800, 0.12, 0.06)] },
  aimOut: { max: 1, gap: 0.15, layers: [noise('lowpass', 1500, 700, 0.1, 0.04)] },
  // Player movement
  step: { max: 2, gap: 0.12, layers: [noise('lowpass', 520, 260, 0.06, 0.13), tone(110, 70, 0.04, 0.04)] },
  land: { max: 1, gap: 0.2, layers: [noise('lowpass', 420, 120, 0.16, 0.32), tone(95, 40, 0.14, 0.18)] },
  vault: { max: 1, gap: 0.3, layers: [noise('bandpass', 500, 1600, 0.22, 0.12, 0, 1.2), noise('lowpass', 700, 300, 0.05, 0.16, 0.18)] },
  mantle: { max: 1, gap: 0.3, layers: [noise('lowpass', 600, 300, 0.05, 0.18), noise('bandpass', 400, 1100, 0.3, 0.1, 0.1, 1.2)] },
  climb: { max: 1, gap: 0.3, layers: [noise('lowpass', 650, 300, 0.05, 0.16), noise('lowpass', 650, 300, 0.05, 0.14, 0.22), noise('lowpass', 650, 300, 0.05, 0.12, 0.44)] },
  swing: { max: 1, gap: 0.4, layers: [tone(320, 260, 0.25, 0.06, 'triangle'), noise('bandpass', 400, 1800, 0.45, 0.1, 0.05, 1)] },
  slide: { max: 1, gap: 0.4, layers: [noise('bandpass', 1400, 600, 0.55, 0.12, 0, 0.8)] },
  hurt: { max: 1, gap: 0.15, layers: [tone(170, 60, 0.22, 0.18, 'sawtooth'), noise('lowpass', 900, 300, 0.12, 0.14)] },
  // Boss
  hit: { max: 3, gap: 0.03, layers: [tone(1350, 900, 0.04, 0.06, 'square'), noise('highpass', 3000, 0, 0.03, 0.05)] },
  warnTrack: { max: 1, gap: 0.3, layers: [tone(880, 880, 0.09, 0.12, 'square')] },
  warnLock: { max: 1, gap: 0.2, layers: [tone(1320, 1320, 0.06, 0.13, 'square'), tone(1320, 1320, 0.06, 0.13, 'square', 0.12), tone(1320, 1320, 0.06, 0.13, 'square', 0.24)] },
  warnSlam: { max: 1, gap: 0.3, layers: [tone(55, 110, 0.9, 0.22, 'sawtooth'), noise('lowpass', 150, 400, 0.9, 0.12)] },
  bossShot: { max: 4, gap: 0.05, layers: [noise('bandpass', 1100, 450, 0.08, 0.3, 0, 0.8), tone(120, 45, 0.08, 0.16, 'sawtooth')] },
  slamImpact: { max: 1, gap: 0.3, layers: [noise('lowpass', 300, 60, 0.45, 0.5), tone(70, 28, 0.45, 0.35)] },
  roarCharge: { max: 1, gap: 1, layers: [tone(60, 180, 2.3, 0.2, 'sawtooth'), noise('lowpass', 200, 1400, 2.3, 0.16, 0, 0.7), tone(90, 270, 2.3, 0.08, 'square')] },
  roarBlast: { max: 1, gap: 0.5, layers: [noise('lowpass', 900, 80, 0.9, 0.55), tone(140, 35, 0.8, 0.4, 'sawtooth')] },
  bossDefeat: { max: 1, gap: 1, layers: [tone(320, 50, 1.3, 0.22, 'sawtooth'), noise('lowpass', 500, 80, 1.4, 0.3, 0.1)] },
  // Screens
  victory: { max: 1, gap: 1, layers: [523, 659, 784, 1046].map((f, i) => tone(f, f, 0.22, 0.14, 'triangle', i * 0.13)) },
  defeat: { max: 1, gap: 1, layers: [440, 370, 311, 247].map((f, i) => tone(f, f * 0.98, 0.3, 0.13, 'triangle', i * 0.18)) },
};

const ramp = (param, value, ctx, time) => {
  const now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(value, now + Math.max(0.001, time));
};

export class AudioManager {
  constructor({ tracks = {}, samples = {} } = {}) {
    this.tracks = tracks; // name -> url
    this.samples = samples; // name -> url (sound-effect recordings, e.g. gun shots)
    this.sampleData = new Map(); // name -> { buf, onsets, peak, i } once decoded
    this.ctx = null;
    this.buffers = new Map(); // name -> Promise<AudioBuffer|null>
    this.current = null; // { name, src, gain }
    this.wanted = null; // track requested before unlock / decode
    this.volumes = { master: 0.8, music: 0.7, sfx: 0.8 };
    this.duck = 1; // music level multiplier (pause / summary screens)
    this.errors = [];
    this._unlock = () => this.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, this._unlock, { capture: true });
  }

  get unlocked() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** First user gesture: create / resume the context, start the requested track. */
  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.musicBus.connect(this.master);
      // SFX bus -> gentle compressor -> master: rapid fire can't clip the output.
      this.sfxComp = this.ctx.createDynamicsCompressor();
      this.sfxComp.threshold.value = -14;
      this.sfxComp.knee.value = 10;
      this.sfxComp.ratio.value = 4;
      this.sfxComp.attack.value = 0.002;
      this.sfxComp.release.value = 0.12;
      this.sfxBus.connect(this.sfxComp).connect(this.master);
      this.master.connect(this.ctx.destination);
      this._applyVolumes(0);
      for (const name of Object.keys(this.tracks)) this._load(name);
      for (const name of Object.keys(this.samples)) this._loadSample(name);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (this.ctx.state !== 'closed') {
      for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(ev, this._unlock, { capture: true });
    }
    if (this.wanted && this.current?.name !== this.wanted) this.playMusic(this.wanted);
  }

  /** Decode a sample and find its shot onsets (RMS envelope rise with hysteresis). */
  _loadSample(name) {
    const url = this.samples[name];
    return fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((d) => this.ctx.decodeAudioData(d))
      .then((buf) => {
        const ch = buf.getChannelData(0);
        const win = Math.round(buf.sampleRate * 0.004);
        const env = [];
        let peak = 0;
        for (let i = 0; i < ch.length; i += win) {
          let e = 0;
          for (let j = i; j < Math.min(ch.length, i + win); j++) {
            e += ch[j] * ch[j];
            peak = Math.max(peak, Math.abs(ch[j]));
          }
          env.push(Math.sqrt(e / win));
        }
        const max = Math.max(...env, 1e-6);
        const onsets = [];
        let armed = true;
        for (let k = 0; k < env.length; k++) {
          const v = env[k] / max;
          if (armed && v > 0.35) {
            const t = (k * win) / buf.sampleRate;
            if (!onsets.length || t - onsets[onsets.length - 1] > 0.04) onsets.push(Math.max(0, t - 0.002));
            armed = false;
          } else if (v < 0.15) armed = true;
        }
        if (!onsets.length) onsets.push(0);
        this.sampleData.set(name, { buf, onsets, peak: peak || 1, i: 0 });
        console.info(`[Audio] sample ${name}: ${url} (${buf.duration.toFixed(2)} s, ${onsets.length} onset(s), peak ${peak.toFixed(2)})`);
      })
      .catch((err) => {
        console.warn(`[Audio] sample ${name} failed to load (${url}):`, err?.message ?? err);
        this.errors.push(`${name}: ${err?.message ?? err}`);
      });
  }

  /**
   * One shot from a recorded sample: the next onset's slice (cycling through the clip's
   * shots for variation), at most `slice` seconds with a short fade-out, peak-normalised.
   * Voice-limited like sfx(). Returns false if the sample isn't decoded (caller falls back).
   */
  playSample(name, { gain = 1, slice = 0.16, max = 3, gap = 0.03, rate = 1 } = {}) {
    if (!this.unlocked) return false;
    const S = this.sampleData.get(name);
    if (!S) return false;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const st = ((this._voices ??= {})[name] ??= { n: 0, last: -1 });
    if (st.n >= max || now - st.last < gap) return true; // limited (not a failure)
    st.last = now;
    st.n++;
    const off = S.onsets[S.i % S.onsets.length];
    const next = S.onsets[(S.i % S.onsets.length) + 1];
    S.i++;
    const dur = Math.max(0.05, Math.min(slice, (next ?? S.buf.duration) - off));
    const src = ctx.createBufferSource();
    src.buffer = S.buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const v = (0.8 / S.peak) * gain;
    g.gain.setValueAtTime(v, now);
    g.gain.setValueAtTime(v, now + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, now + dur);
    src.connect(g).connect(this.sfxBus);
    src.start(now, off, dur + 0.01);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
      st.n--;
    };
    this.sfxCount = (this.sfxCount ?? 0) + 1;
    (this.sfxLog ??= {})[name] = (this.sfxLog[name] ?? 0) + 1;
    return true;
  }

  _load(name) {
    if (!this.buffers.has(name)) {
      const url = this.tracks[name];
      const p = fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((data) => this.ctx.decodeAudioData(data))
        .then((buf) => {
          console.info(`[Audio] ${name}: ${url} (${buf.duration.toFixed(1)} s, ${buf.numberOfChannels} ch)`);
          return buf;
        })
        .catch((err) => {
          console.warn(`[Audio] ${name} failed to load (${url}):`, err?.message ?? err);
          this.errors.push(`${name}: ${err?.message ?? err}`);
          return null;
        });
      this.buffers.set(name, p);
    }
    return this.buffers.get(name);
  }

  /** Crossfade to a looping track (no-op if it is already playing). */
  playMusic(name, fade = 1.2) {
    this.wanted = name;
    if (!this.ctx) return; // starts on unlock
    if (this.current?.name === name) return;
    const token = (this._token = (this._token ?? 0) + 1);
    this._load(name).then((buf) => {
      if (!buf || token !== this._token || this.wanted !== name) return; // superseded meanwhile
      const ctx = this.ctx;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.musicBus);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(gain);
      src.start();
      this.liveSources = (this.liveSources ?? 0) + 1;
      ramp(gain.gain, 1, ctx, fade);
      this._fadeOut(this.current, fade);
      this.current = { name, src, gain };
    });
  }

  stopMusic(fade = 0.8) {
    this.wanted = null;
    this._token = (this._token ?? 0) + 1;
    this._fadeOut(this.current, fade);
    this.current = null;
  }

  _fadeOut(track, fade) {
    if (!track || !this.ctx) return;
    ramp(track.gain.gain, 0, this.ctx, fade);
    try {
      track.src.stop(this.ctx.currentTime + fade + 0.05);
    } catch {
      /* already stopped */
    }
    track.src.onended = () => {
      this.liveSources--;
      track.src.disconnect();
      track.gain.disconnect();
    };
  }

  /** Volumes 0..1 (from Settings). */
  setVolumes({ master, music, sfx }) {
    if (master !== undefined) this.volumes.master = master;
    if (music !== undefined) this.volumes.music = music;
    if (sfx !== undefined) this.volumes.sfx = sfx;
    this._applyVolumes(0.15);
  }

  /** Lower the music (pause / summary screens): 1 = full. */
  setDuck(k, time = 0.4) {
    this.duck = k;
    if (this.ctx) ramp(this.musicBus.gain, this.volumes.music * this.duck, this.ctx, time);
  }

  _applyVolumes(time) {
    if (!this.ctx) return;
    // Perceptual curve: slider^2.
    ramp(this.master.gain, this.volumes.master ** 2, this.ctx, time);
    ramp(this.musicBus.gain, this.volumes.music ** 2 * this.duck, this.ctx, time);
    ramp(this.sfxBus.gain, this.volumes.sfx ** 2, this.ctx, time);
  }

  /**
   * Synthesized sound effects (the project has no SFX files). Each sound is a few layers
   * of filtered noise and/or an oscillator sweep, played on the SFX bus. Voice limiting:
   * each kind has a maximum number of simultaneous voices and a minimum retrigger
   * interval, so automatic fire or footsteps never pile up into loud overlapping stacks.
   * All nodes disconnect themselves when done.
   */
  sfx(kind, { gain = 1, pitch = 1 } = {}) {
    if (!this.unlocked) return false;
    const P = SFX[kind];
    if (!P) return false;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const v = (this._voices ??= {});
    const st = (v[kind] ??= { n: 0, last: -1 });
    if (st.n >= (P.max ?? 3) || now - st.last < (P.gap ?? 0.02)) return false;
    st.last = now;
    let pending = P.layers.length;
    st.n++;
    const done = () => {
      if (--pending === 0) st.n--;
    };
    for (const L of P.layers) this._layer(L, now + (L.delay ?? 0), gain * (P.gain ?? 1), pitch, done);
    this.sfxCount = (this.sfxCount ?? 0) + 1;
    (this.sfxLog ??= {})[kind] = (this.sfxLog[kind] ?? 0) + 1;
    return true;
  }

  _noiseBuffer() {
    if (!this._noise) {
      const len = this.ctx.sampleRate;
      const b = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this._noise = b;
    }
    return this._noise;
  }

  _layer(L, t0, gain, pitch, done) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const peak = Math.max(0.0002, L.v * gain);
    const atk = L.atk ?? 0.003;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + L.t);
    let src;
    if (L.noise) {
      src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer();
      src.playbackRate.value = pitch;
      const f = ctx.createBiquadFilter();
      f.type = L.noise;
      f.frequency.setValueAtTime(L.f * pitch, t0);
      if (L.f2) f.frequency.exponentialRampToValueAtTime(L.f2 * pitch, t0 + atk + L.t);
      f.Q.value = L.q ?? 1;
      src.connect(f).connect(g);
      src.start(t0, Math.random() * 0.5);
    } else {
      src = ctx.createOscillator();
      src.type = L.type ?? 'sine';
      src.frequency.setValueAtTime(L.f * pitch, t0);
      if (L.f2) src.frequency.exponentialRampToValueAtTime(L.f2 * pitch, t0 + atk + L.t);
      src.connect(g);
      src.start(t0);
    }
    g.connect(this.sfxBus);
    src.stop(t0 + atk + L.t + 0.03);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
      done();
    };
  }

  info() {
    return {
      state: this.ctx?.state ?? 'locked',
      current: this.current?.name ?? null,
      wanted: this.wanted,
      volumes: { ...this.volumes },
      duck: this.duck,
      liveSources: this.liveSources ?? 0,
      sfxCount: this.sfxCount ?? 0,
      samples: Object.fromEntries([...this.sampleData].map(([k, v]) => [k, { dur: +v.buf.duration.toFixed(2), onsets: v.onsets.length, first: v.onsets.slice(0, 6).map((t) => +t.toFixed(3)) }])),
      sfxLog: { ...(this.sfxLog ?? {}) },
      sfxVoices: Object.fromEntries(Object.entries(this._voices ?? {}).map(([k, v]) => [k, v.n])),
      gains: this.ctx ? { master: +this.master.gain.value.toFixed(3), music: +this.musicBus.gain.value.toFixed(3), sfx: +this.sfxBus.gain.value.toFixed(3) } : null,
      errors: [...this.errors],
    };
  }
}
