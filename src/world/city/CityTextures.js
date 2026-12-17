import * as THREE from 'three';

// Procedural canvas textures for the Phase 7 graffiti city (no image files, no real
// brands or logos: every word and motif is invented). Colours follow the reference
// direction: pink / purple / blue accents, yellow highlights, black ink outlines.
// All textures are generated once at load time.

export const INK = '#1b1530';
const PINK = ['#ff4fb8', '#ff7ad1', '#e0218a'];
const PURPLE = ['#9b5cff', '#7a3cf0', '#c39bff'];
const BLUE = ['#3fa8ff', '#5fd4ff', '#2f6bff'];
const YELLOW = ['#ffd23f', '#ffe680'];
const ACCENTS = [PINK, PURPLE, BLUE, ['#40e0c0', '#7fffe0'], ['#ff8a3d', '#ffc07a']];

/** Small deterministic RNG so the city looks the same on every load. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, { repeat = true, srgb = true, aniso = 1 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

function noise(ctx, w, h, r, amount, alpha = 0.08, dark = true) {
  for (let i = 0; i < amount; i++) {
    const v = r();
    ctx.fillStyle = dark ? `rgba(30,20,40,${alpha * v})` : `rgba(255,255,255,${alpha * v})`;
    const s = 1 + r() * 3;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

function stains(ctx, w, h, r, n, color = '40,30,60', a = 0.06) {
  for (let i = 0; i < n; i++) {
    const x = r() * w;
    const y = r() * h;
    const rad = 20 + r() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${color},${a})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

// ---------------------------------------------------------------------------------
// Surfaces (tinted by vertex colour: base colours are light / near white)
// ---------------------------------------------------------------------------------

function concrete(seed, { seams = 2, base = '#e9e6ee', skate = false } = {}) {
  const S = 512;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  stains(ctx, S, S, r, skate ? 8 : 18, '60,50,80', skate ? 0.04 : 0.07);
  noise(ctx, S, S, r, skate ? 1500 : 4000, skate ? 0.12 : 0.2);
  noise(ctx, S, S, r, 1200, 0.15, false);
  // panel seams / form-tie holes
  ctx.strokeStyle = 'rgba(40,30,60,0.28)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= seams; i++) {
    const t = (i / seams) * S;
    ctx.beginPath(); ctx.moveTo(t, 0); ctx.lineTo(t, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, t); ctx.lineTo(S, t); ctx.stroke();
  }
  if (!skate) {
    ctx.fillStyle = 'rgba(40,30,60,0.35)';
    for (let i = 0; i < seams; i++) for (let j = 0; j < seams; j++) {
      for (const [u, v] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        ctx.beginPath();
        ctx.arc(((i + u) / seams) * S, ((j + v) / seams) * S, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // skate scuffs
    ctx.strokeStyle = 'rgba(30,25,40,0.12)';
    for (let i = 0; i < 40; i++) {
      ctx.lineWidth = 1 + r() * 2;
      const x = r() * S, y = r() * S, a = r() * Math.PI;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60); ctx.stroke();
    }
  }
  return c;
}

function asphalt(seed) {
  const S = 512;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = '#5a5866';
  ctx.fillRect(0, 0, S, S);
  noise(ctx, S, S, r, 9000, 0.35);
  noise(ctx, S, S, r, 4000, 0.18, false);
  stains(ctx, S, S, r, 10, '20,15,30', 0.12);
  // cracks
  ctx.strokeStyle = 'rgba(20,15,30,0.4)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 6; i++) {
    let x = r() * S, y = r() * S;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  return c;
}

function tiles(seed) {
  const S = 512;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = '#ece8f0';
  ctx.fillRect(0, 0, S, S);
  const n = 4;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const v = 225 + Math.floor(r() * 25);
    ctx.fillStyle = `rgb(${v},${v - 4},${v + 4})`;
    ctx.fillRect((i * S) / n + 3, (j * S) / n + 3, S / n - 6, S / n - 6);
  }
  noise(ctx, S, S, r, 2500, 0.12);
  stains(ctx, S, S, r, 8, '60,50,80', 0.05);
  return c;
}

function brick(seed) {
  const S = 512;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = '#9a8f99'; // mortar
  ctx.fillRect(0, 0, S, S);
  const rows = 16;
  const bh = S / rows;
  const bw = bh * 2.1;
  for (let y = 0; y < rows; y++) {
    const off = y % 2 ? bw / 2 : 0;
    for (let x = -1; x < S / bw + 1; x++) {
      const v = 0.82 + r() * 0.18;
      const g = Math.floor(240 * v);
      ctx.fillStyle = `rgb(${g},${Math.floor(g * 0.93)},${Math.floor(g * 0.95)})`;
      ctx.fillRect(x * bw + off + 2, y * bh + 2, bw - 4, bh - 4);
    }
  }
  noise(ctx, S, S, r, 3000, 0.15);
  stains(ctx, S, S, r, 10, '40,30,50', 0.08);
  return c;
}

/**
 * Facade atlas: 4 x 4 window bays (each 3 m x 3 m in the world), with variations so a
 * wall does not repeat every bay. Base wall colour is near white (tinted per building).
 */
function facade(seed) {
  const S = 1024;
  const B = S / 4;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = '#f2eef6';
  ctx.fillRect(0, 0, S, S);
  noise(ctx, S, S, r, 5000, 0.12);
  stains(ctx, S, S, r, 20, '50,40,70', 0.06);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x0 = i * B;
    const y0 = j * B;
    // floor band
    ctx.fillStyle = 'rgba(40,30,60,0.10)';
    ctx.fillRect(x0, y0 + B - 14, B, 14);
    const kind = r();
    const wx = x0 + B * 0.18;
    const wy = y0 + B * 0.16;
    const ww = B * 0.64;
    const wh = B * 0.58;
    // frame
    ctx.fillStyle = '#3a3050';
    ctx.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
    // glass: sky reflection gradient
    const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
    const lit = kind > 0.82;
    g.addColorStop(0, lit ? '#ffe9a8' : '#9fd8ff');
    g.addColorStop(0.55, lit ? '#ffc86b' : '#5a8fe0');
    g.addColorStop(1, lit ? '#ff9d5c' : '#3b4fa8');
    ctx.fillStyle = g;
    ctx.fillRect(wx, wy, ww, wh);
    // reflection streak
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(wx + ww * 0.15, wy + wh);
    ctx.lineTo(wx + ww * 0.45, wy);
    ctx.lineTo(wx + ww * 0.58, wy);
    ctx.lineTo(wx + ww * 0.28, wy + wh);
    ctx.fill();
    // mullion
    ctx.fillStyle = '#3a3050';
    ctx.fillRect(wx + ww / 2 - 3, wy, 6, wh);
    if (kind < 0.3) {
      // curtains / blinds
      ctx.fillStyle = ['#ff7ad1', '#c39bff', '#fff3c4', '#7fd6ff'][Math.floor(r() * 4)];
      ctx.globalAlpha = 0.85;
      ctx.fillRect(wx, wy, ww * (0.3 + r() * 0.2), wh);
      ctx.globalAlpha = 1;
    } else if (kind < 0.45) {
      // blinds
      ctx.fillStyle = 'rgba(240,235,250,0.85)';
      for (let k = 0; k < 9; k++) ctx.fillRect(wx, wy + (k * wh) / 9, ww, wh / 18);
    }
    // sill
    ctx.fillStyle = '#d9d2e4';
    ctx.fillRect(wx - 10, wy + wh + 6, ww + 20, 9);
    ctx.fillStyle = INK;
    ctx.fillRect(wx - 10, wy + wh + 15, ww + 20, 2);
  }
  return c;
}

function roof(seed) {
  const S = 512;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = '#b8b2c2';
  ctx.fillRect(0, 0, S, S);
  noise(ctx, S, S, r, 12000, 0.25);
  noise(ctx, S, S, r, 5000, 0.2, false);
  stains(ctx, S, S, r, 14, '40,30,60', 0.1);
  ctx.strokeStyle = 'rgba(40,30,60,0.2)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo((i * S) / 2, 0); ctx.lineTo((i * S) / 2, S); ctx.stroke();
  }
  return c;
}

function metal(seed) {
  const S = 256;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = '#f0eef4';
  ctx.fillRect(0, 0, S, S);
  noise(ctx, S, S, r, 1500, 0.12);
  ctx.strokeStyle = 'rgba(40,30,60,0.12)';
  for (let i = 0; i < 30; i++) {
    const x = r() * S, y = r() * S;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * 30, y + (r() - 0.5) * 6); ctx.stroke();
  }
  stains(ctx, S, S, r, 4, '150,70,40', 0.12); // rust
  return c;
}

function corrugated(seed) {
  const S = 512;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = '#f2f0f6';
  ctx.fillRect(0, 0, S, S);
  const ribs = 16;
  for (let i = 0; i < ribs; i++) {
    const x = (i * S) / ribs;
    const g = ctx.createLinearGradient(x, 0, x + S / ribs, 0);
    g.addColorStop(0, 'rgba(40,30,60,0.25)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.25)');
    g.addColorStop(0.7, 'rgba(40,30,60,0.05)');
    g.addColorStop(1, 'rgba(40,30,60,0.3)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, S / ribs, S);
  }
  stains(ctx, S, S, r, 10, '160,80,40', 0.15);
  noise(ctx, S, S, r, 2000, 0.12);
  // stencil code (invented)
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = 'bold 34px "Arial Black", Impact, sans-serif';
  ctx.fillText('KXC 470-2', 40, 90);
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('MAX GR 30480 KG', 40, 120);
  return c;
}

function wood(seed) {
  const S = 256;
  const [c, ctx] = canvas(S);
  const r = rng(seed);
  ctx.fillStyle = '#e2c79a';
  ctx.fillRect(0, 0, S, S);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const y = (i * S) / n;
    ctx.fillStyle = `rgba(120,80,40,${0.1 + r() * 0.15})`;
    ctx.fillRect(0, y, S, S / n);
    ctx.strokeStyle = 'rgba(80,50,20,0.25)';
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      const yy = y + r() * (S / n);
      ctx.moveTo(0, yy);
      ctx.bezierCurveTo(S * 0.3, yy + (r() - 0.5) * 10, S * 0.6, yy + (r() - 0.5) * 10, S, yy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(60,40,20,0.6)';
    ctx.fillRect(0, y, S, 3);
  }
  return c;
}

function chainLink() {
  const S = 128;
  const [c, ctx] = canvas(S);
  ctx.clearRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(70,70,90,0.95)';
  ctx.lineWidth = 3;
  const n = 4;
  for (let i = -n; i <= n * 2; i++) {
    const x = (i * S) / n;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + S, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + S, 0); ctx.lineTo(x, S); ctx.stroke();
  }
  return c;
}

function hazard() {
  const S = 256;
  const [c, ctx] = canvas(S);
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = INK;
  for (let i = -4; i < 8; i++) {
    ctx.beginPath();
    const x = (i * S) / 4;
    ctx.moveTo(x, S); ctx.lineTo(x + S / 8, S); ctx.lineTo(x + S / 8 + S, 0); ctx.lineTo(x + S, 0);
    ctx.fill();
  }
  return c;
}

// ---------------------------------------------------------------------------------
// Graffiti atlas (4 x 4 tiles, transparent)
// ---------------------------------------------------------------------------------

const TAGS = ['DASH', 'KRWN', 'NEON', 'RUSH', 'FLOW', 'VOLT', 'MEOW', 'ZOOM', 'PRKR', 'GLOW', 'WAVE', 'ROOF'];

function bubbleText(ctx, text, cx, cy, size, fill, r) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((r() - 0.5) * 0.25);
  ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // 3D shadow
  ctx.fillStyle = INK;
  for (let k = 8; k > 0; k -= 2) ctx.fillText(text, k, k);
  ctx.lineWidth = size * 0.22;
  ctx.strokeStyle = INK;
  ctx.strokeText(text, 0, 0);
  ctx.lineWidth = size * 0.1;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(text, 0, 0);
  const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
  g.addColorStop(0, fill[1] ?? fill[0]);
  g.addColorStop(1, fill[0]);
  ctx.fillStyle = g;
  ctx.fillText(text, 0, 0);
  // highlights
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = `900 ${size * 0.18}px sans-serif`;
  for (let k = 0; k < 4; k++) ctx.fillText('✦', (r() - 0.5) * size * 2, (r() - 0.5) * size * 0.6);
  ctx.restore();
}

function drips(ctx, x0, x1, y, color, r, n = 6) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0);
    const len = 20 + r() * 70;
    ctx.fillRect(x, y, 5, len);
    ctx.beginPath(); ctx.arc(x + 2.5, y + len, 5, 0, Math.PI * 2); ctx.fill();
  }
}

/** Original mascot: round cat head with X eyes and a little crown. */
export function drawCat(ctx, cx, cy, s, { fill = '#2a2140', line = '#ffffff', crown = true } = {}) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineWidth = s * 0.06;
  ctx.strokeStyle = line;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(-s * 0.48, -s * 0.1);
  ctx.lineTo(-s * 0.42, -s * 0.52);
  ctx.lineTo(-s * 0.15, -s * 0.32);
  ctx.quadraticCurveTo(0, -s * 0.38, s * 0.15, -s * 0.32);
  ctx.lineTo(s * 0.42, -s * 0.52);
  ctx.lineTo(s * 0.48, -s * 0.1);
  ctx.quadraticCurveTo(s * 0.55, s * 0.4, 0, s * 0.42);
  ctx.quadraticCurveTo(-s * 0.55, s * 0.4, -s * 0.48, -s * 0.1);
  ctx.fill();
  ctx.stroke();
  // X eyes
  ctx.lineWidth = s * 0.07;
  ctx.lineCap = 'round';
  for (const ex of [-0.2, 0.2]) {
    const x = ex * s, y = -0.02 * s, e = 0.08 * s;
    ctx.beginPath(); ctx.moveTo(x - e, y - e); ctx.lineTo(x + e, y + e); ctx.moveTo(x + e, y - e); ctx.lineTo(x - e, y + e); ctx.stroke();
  }
  // mouth
  ctx.lineWidth = s * 0.04;
  ctx.beginPath();
  ctx.moveTo(-0.08 * s, 0.17 * s); ctx.quadraticCurveTo(-0.04 * s, 0.22 * s, 0, 0.17 * s); ctx.quadraticCurveTo(0.04 * s, 0.22 * s, 0.08 * s, 0.17 * s);
  ctx.stroke();
  if (crown) drawCrown(ctx, 0, -s * 0.62, s * 0.38);
  ctx.restore();
}

export function drawCrown(ctx, cx, cy, s, color = '#ffd23f') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = s * 0.1;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-s * 0.5, s * 0.3);
  ctx.lineTo(-s * 0.55, -s * 0.25);
  ctx.lineTo(-s * 0.25, s * 0.02);
  ctx.lineTo(0, -s * 0.4);
  ctx.lineTo(s * 0.25, s * 0.02);
  ctx.lineTo(s * 0.55, -s * 0.25);
  ctx.lineTo(s * 0.5, s * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function arrow(ctx, cx, cy, s, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-s * 0.6, -s * 0.18);
  ctx.lineTo(s * 0.1, -s * 0.18);
  ctx.lineTo(s * 0.1, -s * 0.42);
  ctx.lineTo(s * 0.62, 0);
  ctx.lineTo(s * 0.1, s * 0.42);
  ctx.lineTo(s * 0.1, s * 0.18);
  ctx.lineTo(-s * 0.6, s * 0.18);
  ctx.closePath();
  ctx.lineWidth = s * 0.12;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = s * 0.04;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.restore();
}

/** Graffiti tile index -> meaning (SectionA..C pick by name). */
export const GRAFFITI = {
  tag0: 0, tag1: 1, tag2: 2, tag3: 3, tag4: 4, tag5: 5,
  cat: 6, crown: 7, arrow: 8, catPink: 9, throwie: 10, stars: 11,
  wave: 12, chevrons: 13, tag6: 14, smile: 15,
};

function graffitiAtlas(seed) {
  const T = 512;
  const [c, ctx] = canvas(T * 4);
  const r = rng(seed);
  ctx.clearRect(0, 0, T * 4, T * 4);
  const cell = (i) => [(i % 4) * T, Math.floor(i / 4) * T];
  const clip = (i, fn) => {
    const [x, y] = cell(i);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, T, T); ctx.clip();
    ctx.translate(x, y);
    fn();
    ctx.restore();
  };
  // tags 0..5 + 14
  [0, 1, 2, 3, 4, 5, 14].forEach((i, k) => clip(i, () => {
    const pal = ACCENTS[k % ACCENTS.length];
    const word = TAGS[(k * 5 + 3) % TAGS.length];
    // backdrop blob
    if (k % 2 === 0) {
      ctx.fillStyle = PURPLE[k % 3] + '55';
      ctx.beginPath(); ctx.ellipse(T / 2, T / 2, T * 0.46, T * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    }
    drips(ctx, T * 0.15, T * 0.85, T * 0.6, pal[0], r, 7);
    bubbleText(ctx, word, T / 2, T / 2, T * 0.3, pal, r);
  }));
  clip(6, () => {
    ctx.fillStyle = '#9b5cff';
    ctx.beginPath(); ctx.arc(T / 2, T * 0.56, T * 0.42, 0, Math.PI * 2); ctx.fill();
    drawCat(ctx, T / 2, T * 0.6, T * 0.62);
  });
  clip(7, () => drawCrown(ctx, T / 2, T / 2, T * 0.75));
  clip(8, () => arrow(ctx, T / 2, T / 2, T * 0.85, '#ff4fb8'));
  clip(9, () => drawCat(ctx, T / 2, T * 0.6, T * 0.7, { fill: '#ff4fb8', line: INK }));
  clip(10, () => {
    // throw-up: two-colour round letters
    ctx.font = `900 ${T * 0.42}px "Arial Black", Impact, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = T * 0.08;
    ctx.strokeStyle = '#1b1530';
    ctx.strokeText('OK', T / 2, T / 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('OK', T / 2, T / 2);
    ctx.lineWidth = T * 0.025;
    ctx.strokeStyle = '#3fa8ff';
    ctx.strokeText('OK', T / 2, T / 2);
  });
  clip(11, () => {
    for (let k = 0; k < 14; k++) {
      ctx.fillStyle = [YELLOW[0], PINK[0], BLUE[1], '#ffffff'][k % 4];
      ctx.font = `${40 + r() * 90}px sans-serif`;
      ctx.fillText('★', r() * T * 0.8, T * 0.2 + r() * T * 0.7);
    }
  });
  clip(12, () => {
    for (let k = 0; k < 5; k++) {
      ctx.strokeStyle = [PINK[0], PURPLE[0], BLUE[0], YELLOW[0], '#ffffff'][k];
      ctx.lineWidth = 34;
      ctx.beginPath();
      for (let x = -20; x <= T + 20; x += 10) {
        const y = T * 0.25 + k * 50 + Math.sin(x / 50 + k) * 30;
        if (x === -20) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
  clip(13, () => {
    ctx.lineWidth = 46;
    ctx.lineJoin = 'miter';
    for (let k = 0; k < 3; k++) {
      ctx.strokeStyle = INK;
      ctx.beginPath(); ctx.moveTo(80 + k * 120, 120); ctx.lineTo(200 + k * 120, 256); ctx.lineTo(80 + k * 120, 392); ctx.stroke();
      ctx.strokeStyle = YELLOW[0];
      ctx.lineWidth = 30;
      ctx.beginPath(); ctx.moveTo(80 + k * 120, 120); ctx.lineTo(200 + k * 120, 256); ctx.lineTo(80 + k * 120, 392); ctx.stroke();
      ctx.lineWidth = 46;
    }
  });
  clip(15, () => {
    ctx.fillStyle = '#5fd4ff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(T * 0.2, T * 0.85);
    ctx.lineTo(T * 0.2, T * 0.45);
    ctx.arc(T / 2, T * 0.45, T * 0.3, Math.PI, 0);
    ctx.lineTo(T * 0.8, T * 0.85);
    for (let k = 0; k < 4; k++) ctx.lineTo(T * (0.8 - (k + 0.5) * 0.15), T * (k % 2 ? 0.85 : 0.75));
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.arc(T * 0.4, T * 0.45, 22, 0, Math.PI * 2); ctx.arc(T * 0.6, T * 0.45, 22, 0, Math.PI * 2); ctx.fill();
  });
  return c;
}

// ---------------------------------------------------------------------------------
// Posters (4 x 2) and neon signs (2 x 4)
// ---------------------------------------------------------------------------------

function posterAtlas(seed) {
  const W = 256;
  const H = 384;
  const [c, ctx] = canvas(W * 4, H * 2);
  const r = rng(seed);
  const titles = ['SKATE JAM', 'NIGHT MKT', 'BASS DROP', 'ROOF RUN', 'NEON FEST', 'CAT CAFE', 'LIVE 24H', 'SPRAY OFF'];
  for (let i = 0; i < 8; i++) {
    const x = (i % 4) * W;
    const y = Math.floor(i / 4) * H;
    const pal = ACCENTS[i % ACCENTS.length];
    const g = ctx.createLinearGradient(x, y, x, y + H);
    g.addColorStop(0, pal[0]);
    g.addColorStop(1, PURPLE[1]);
    ctx.fillStyle = g;
    ctx.fillRect(x + 4, y + 4, W - 8, H - 8);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    for (let k = 0; k < 6; k++) {
      ctx.beginPath(); ctx.arc(x + r() * W, y + r() * H, 10 + r() * 50, 0, Math.PI * 2); ctx.fill();
    }
    if (i % 3 === 0) drawCat(ctx, x + W / 2, y + H * 0.45, W * 0.55, { fill: INK, line: '#fff' });
    else if (i % 3 === 1) drawCrown(ctx, x + W / 2, y + H * 0.42, W * 0.5);
    else {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x + W / 2, y + H * 0.42, W * 0.28, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal[0];
      ctx.beginPath(); ctx.arc(x + W / 2, y + H * 0.42, W * 0.16, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.font = '900 40px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeText(titles[i], x + W / 2, y + H * 0.82);
    ctx.fillText(titles[i], x + W / 2, y + H * 0.82);
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('SAT · 9PM · DOCK 7', x + W / 2, y + H * 0.92);
    // torn corner
    ctx.clearRect(x + W - 30, y + 4, 26, 18);
  }
  return c;
}

export const NEON = { start: 0, skate: 1, end: 2, cat: 3, open: 4, arrow: 5, crown: 6, danger: 7 };

function neonAtlas() {
  const W = 512;
  const H = 256;
  const [c, ctx] = canvas(W * 2, H * 4);
  const glowText = (x, y, text, color, size = 120) => {
    ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = color;
    ctx.shadowBlur = 30;
    ctx.lineWidth = 12;
    ctx.strokeStyle = color;
    ctx.strokeText(text, x, y);
    ctx.shadowBlur = 0;
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeText(text, x, y);
  };
  const cells = [
    () => glowText(W / 2, H / 2, 'START', '#5fd4ff'),
    () => glowText(W / 2, H / 2, 'SKATE', '#ff4fb8', 130),
    () => glowText(W / 2, H / 2, 'END', '#ffd23f', 150),
    () => { ctx.shadowColor = '#ff4fb8'; ctx.shadowBlur = 25; drawCat(ctx, W / 2, H * 0.6, H * 0.7, { fill: 'rgba(0,0,0,0)', line: '#ff7ad1', crown: false }); ctx.shadowBlur = 0; },
    () => glowText(W / 2, H / 2, 'OPEN 24H', '#40e0c0', 90),
    () => { ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = 25; arrow(ctx, W / 2, H / 2, H * 0.9, 'rgba(255,210,63,0.9)'); ctx.shadowBlur = 0; },
    () => { ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = 25; drawCrown(ctx, W / 2, H / 2, H * 0.75); ctx.shadowBlur = 0; },
    () => glowText(W / 2, H / 2, 'DANGER', '#ff5a3d', 110),
  ];
  cells.forEach((fn, i) => {
    const x = (i % 2) * W;
    const y = Math.floor(i / 2) * H;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#1b1530';
    ctx.fillRect(6, 6, W - 12, H - 12);
    ctx.strokeStyle = '#3a3050';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, W - 12, H - 12);
    fn();
    ctx.restore();
  });
  return c;
}

/** Equirect sky: saturated blue gradient with soft cartoon clouds. */
function sky(seed) {
  const W = 2048;
  const H = 1024;
  const [c, ctx] = canvas(W, H);
  const r = rng(seed);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2f6bff');
  g.addColorStop(0.32, '#4f9bff');
  g.addColorStop(0.5, '#a9d4ff');
  g.addColorStop(0.56, '#dcd6ff');
  g.addColorStop(1, '#bfb4ea');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // clouds: clusters of circles with a flat bottom and a soft shadow
  for (let k = 0; k < 26; k++) {
    const cx = r() * W;
    const cy = H * (0.18 + r() * 0.3);
    const s = 30 + r() * 60;
    for (const [ox, col] of [[6, 'rgba(160,170,230,0.9)'], [0, '#ffffff']]) {
      ctx.fillStyle = col;
      for (let i = 0; i < 7; i++) {
        const x = cx + (i - 3) * s * 0.7 + ox;
        const y = cy - Math.sin((i / 6) * Math.PI) * s * 0.8 + ox;
        ctx.beginPath(); ctx.arc(x, y, s * (0.6 + r() * 0.5), 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillRect(cx - s * 2.4 + ox, cy - s * 0.2 + ox, s * 4.8, s * 0.6);
    }
  }
  return c;
}

/** All city textures (generated once). */
export function makeCityTextures(aniso = 1) {
  const A = { aniso };
  return {
    concrete: tex(concrete(11), A),
    concreteDark: tex(concrete(12, { base: '#d6d2de', seams: 1 }), A),
    skate: tex(concrete(13, { skate: true, base: '#efedf3', seams: 1 }), A),
    asphalt: tex(asphalt(14), A),
    tiles: tex(tiles(15), A),
    brick: tex(brick(16), A),
    facade: tex(facade(17), A),
    roof: tex(roof(18), A),
    metal: tex(metal(19), A),
    corrugated: tex(corrugated(20), A),
    wood: tex(wood(21), A),
    chain: tex(chainLink(), A),
    hazard: tex(hazard(), A),
    graffiti: tex(graffitiAtlas(22), { repeat: false, aniso }),
    posters: tex(posterAtlas(23), { repeat: false, aniso }),
    neon: tex(neonAtlas(), { repeat: false, aniso }),
    sky: (() => {
      const t = tex(sky(24), { repeat: false });
      t.mapping = THREE.EquirectangularReflectionMapping;
      return t;
    })(),
  };
}
