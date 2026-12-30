import * as THREE from 'three';
import { mulberry32 } from './track.js';

// Toutes les textures sont dessinées ici : aucun fichier image à charger.
export function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d', { willReadFrequently: true }), w, h);
  return c;
}

export function toTexture(c, { repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Texture découpée : on remplit la couleur des pixels transparents pour éviter les liserés noirs.
function toCutout(c, [r, g, b]) {
  const { width: w, height: h } = c;
  const src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (y * w + x) * 4, d = ((h - 1 - y) * w + x) * 4;
    const clear = src[s + 3] < 20;
    out[d] = clear ? r : src[s]; out[d + 1] = clear ? g : src[s + 1]; out[d + 2] = clear ? b : src[s + 2];
    out[d + 3] = src[s + 3];
  }
  const t = new THREE.DataTexture(out, w, h);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Tache raccordable : redessinée sur les bords opposés.
function wrapDot(g, w, h, x, y, rx, ry, rot = 0) {
  for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
    if (x + ox < -rx * 2 || x + ox > w + rx * 2 || y + oy < -ry * 2 || y + oy > h + ry * 2) continue;
    g.beginPath(); g.ellipse(x + ox, y + oy, rx, ry, rot, 0, 7); g.fill();
  }
}

export function chevronTexture() {
  return toTexture(canvas(256, 128, (g) => {
    g.fillStyle = '#c9141b'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#f5f5f2';
    for (const x of [18, 98, 178]) { g.beginPath(); for (const [a, b] of [[0, 14], [28, 14], [58, 64], [28, 114], [0, 114], [30, 64]]) g.lineTo(x + a, b); g.fill(); }
  }));
}

// Piste : photo PBR répétée et teintée, puis ornières, marquage et bords fondus dans le terrain.
export function roadTexture(o, set) {
  const rnd = mulberry32(3), size = 2048;
  const c = canvas(size, size, (g) => {
    const w = 1024, h = 1024, k = size / 4, a = set.average, to = new THREE.Color(o.base);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) g.drawImage(set.map.image, x * k, y * k, k, k);
    const photo = g.getImageData(0, 0, size, size), q = photo.data;
    const f = [[to.r, a.r], [to.g, a.g], [to.b, a.b]].map(([t, v]) => (Math.min(5, t / Math.max(v, 0.01))) ** (1 / 2.2));
    for (let i = 0; i < q.length; i += 4) { q[i] *= f[0]; q[i + 1] *= f[1]; q[i + 2] *= f[2]; }
    g.putImageData(photo, 0, 0);
    g.scale(2, 2);
    for (let i = 0; i < 500; i++) {
      const l = rnd();
      g.fillStyle = l > 0.5 ? `rgba(${o.light},${0.08 + rnd() * 0.12})` : `rgba(${o.dark},${0.05 + rnd() * 0.1})`;
      wrapDot(g, w, h, rnd() * w, rnd() * h, 15 + rnd() * 60, 30 + rnd() * 130);
    }
    // Ornières laissées par les passages.
    for (const [x, a] of [[300, 1], [400, 0.8], [600, 0.8], [705, 1]]) for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(${o.rut},${a * o.rutAlpha * (0.3 + rnd() * 0.5)})`;
      wrapDot(g, w, h, x + (rnd() - 0.5) * 34, rnd() * h, 8 + rnd() * 14, 90 + rnd() * 160);
    }
    if (o.lines) {
      // Marquage usé : deux lignes de rive et un axe discontinu.
      const wear = (x, y0, y1, lw) => {
        for (let y = y0; y < y1; y += 2) for (let k = 0; k < lw; k += 2) {
          if (rnd() < 0.86) { g.fillStyle = `rgba(232,228,214,${0.55 + rnd() * 0.35})`; g.fillRect(x + k, y, 2, 2); }
        }
      };
      wear(112, 0, h, 12); wear(w - 124, 0, h, 12); wear(w / 2 - 6, h * 0.1, h * 0.52, 12);
    }
    // Bords irréguliers qui se fondent dans l'herbe.
    const img = g.getImageData(0, 0, size, size), d = img.data;
    for (let y = 0; y < size; y++) {
      const t = (y / size) * Math.PI * 2;
      const e = [0, 2.4].map((p) => 124 + (o.lines ? 0.25 : 1) * (40 * Math.sin(t * 3 + p) + 26 * Math.sin(t * 8 + p * 2) + 14 * Math.sin(t * 21 + p)));
      for (let x = 0; x < size; x++) {
        const edge = x < size / 2 ? x - e[0] : size - x - e[1], i = (y * size + x) * 4;
        if (edge > o.soft * 3) continue;
        // Les cailloux clairs de la photo dépassent en premier : la transition suit la matière.
        const lum = (q[i] + q[i + 1] + q[i + 2]) / 765 - 0.45;
        d[i + 3] = Math.min(1, Math.max(0, (edge + (lum * 2.2 + (rnd() - 0.5) * 0.4) * o.soft * 2) / (o.soft * 1.2))) * 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
  const t = toTexture(c);
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

const mid = ([r, dr, g, dg, b, db]) => [r + dr * 0.45, g + dg * 0.45, b + db * 0.45];
const shade = ([r, dr, g, dg, b, db], l) => `rgb(${r + l * dr},${g + l * dg},${b + l * db})`;

export function leafTexture(pal) {
  const rnd = mulberry32(11);
  return toCutout(canvas(256, 256, (g, w) => {
    for (let i = 0; i < 640; i++) {
      const a = rnd() * 6.28, r = Math.pow(rnd(), 0.62) * w * (0.36 + 0.09 * Math.sin(a * 5));
      const l = (i / 640) * 0.65 + rnd() * 0.35;
      g.fillStyle = shade(pal, l);
      g.beginPath();
      g.ellipse(w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r, 5 + rnd() * 5, 2.5 + rnd() * 2.5, rnd() * 6.28, 0, 7);
      g.fill();
    }
  }), mid(pal));
}

// Branche de conifère, vue de dessus ; `snow` blanchit le cœur des rameaux.
export function pineTexture(snow) {
  const rnd = mulberry32(19), pal = snow ? [64, 60, 86, 62, 84, 60] : [30, 52, 58, 62, 26, 30];
  return toCutout(canvas(128, 256, (g, w, h) => {
    g.lineCap = 'round';
    for (let i = 0; i < 620; i++) {
      const t = rnd(), y = h * (0.02 + t * 0.96), reach = w * 0.46 * Math.min(1, t * 1.7 + 0.12) * (0.55 + rnd() * 0.45), s = rnd() < 0.5 ? -1 : 1;
      const from = rnd() * 0.6;
      g.strokeStyle = shade(pal, rnd()); g.lineWidth = 1.6 + rnd() * 1.8;
      g.beginPath(); g.moveTo(w / 2 + s * reach * from, y + reach * 0.35 * from); g.lineTo(w / 2 + s * reach, y - reach * 0.55 + 14); g.stroke();
    }
    if (snow) for (let i = 0; i < 300; i++) {
      const t = rnd(), a = (rnd() - 0.5) * w * 0.66 * Math.min(1, t * 1.6 + 0.1);
      g.fillStyle = `rgba(${228 + rnd() * 26},${236 + rnd() * 18},248,.92)`;
      g.beginPath(); g.ellipse(w / 2 + a, h * (0.05 + t * 0.9) - Math.abs(a) * 0.4, 3 + rnd() * 6, 2 + rnd() * 4, rnd(), 0, 7); g.fill();
    }
  }), snow ? [150, 168, 172] : [44, 80, 36]);
}

export function tuftTexture(pal) {
  const rnd = mulberry32(13);
  return toCutout(canvas(128, 128, (g, w, h) => {
    for (let i = 0; i < 70; i++) {
      const x = w * (0.12 + rnd() * 0.76), l = rnd(), top = h * (0.1 + rnd() * 0.55), lean = (rnd() - 0.5) * 40;
      g.fillStyle = shade(pal, l);
      g.beginPath(); g.moveTo(x - 2.6, h); g.quadraticCurveTo(x, h * 0.6, x + lean, top);
      g.quadraticCurveTo(x + 3, h * 0.6, x + 2.6, h); g.fill();
    }
  }), mid(pal));
}

// Touffe de graminées : brins fins en gerbe, plus larges et clairsemés vers le haut.
export function clumpTexture() {
  const rnd = mulberry32(29), pal = [120, 110, 118, 100, 62, 50];
  return toCutout(canvas(256, 256, (g, w, h) => {
    for (let i = 0; i < 95; i++) {
      const a = (rnd() - 0.5) * 1.5, len = h * (0.45 + rnd() * 0.5) * (1 - Math.abs(a) * 0.35), x = w / 2 + (rnd() - 0.5) * w * 0.3, X = x + Math.sin(a) * len * 0.62, y = h - Math.cos(a) * len, t = 1.6 + rnd() * 1.7;
      const f = g.createLinearGradient(0, h, 0, y); f.addColorStop(0, shade(pal, rnd() * 0.25)); f.addColorStop(1, shade(pal, 0.5 + rnd() * 0.5)); g.fillStyle = f;
      g.beginPath(); g.moveTo(x - t, h); g.quadraticCurveTo(x + (X - x) * 0.25, h - len * 0.6, X, y); g.quadraticCurveTo(x + (X - x) * 0.25 + t * 1.6, h - len * 0.6, x + t, h); g.fill();
    }
  }), mid(pal));
}

// Chaînes de reliefs lointaines, dessinées sur un anneau transparent devant le ciel HDRI.
export function rangeTexture(o, horizon) {
  const t = toTexture(canvas(4096, 256, (g, w, h) => {
    o.range.forEach((color, layer) => {
      const c = new THREE.Color(color).lerp(horizon, layer ? 0.35 : 0.6);
      const f = g.createLinearGradient(0, 0, 0, h);
      f.addColorStop(0, `#${c.getHexString()}`); f.addColorStop(1, `#${c.clone().lerp(horizon, 0.7).getHexString()}`);
      g.fillStyle = f; g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w + 3; x += 3) {
        const a = (x / w) * Math.PI * 2, p = layer * 2.1;
        let e = 0.5 + 0.28 * Math.sin(a * 5 + p) + 0.22 * Math.sin(a * 11 + p * 3) + 0.13 * Math.sin(a * 23 + p) + 0.06 * Math.sin(a * 61 + p) + 0.03 * Math.sin(a * 143 + p);
        if (o.flat) e = Math.round(e * 3) / 3 + 0.04 * Math.sin(a * 40);
        if (o.snow) e += 0.12 * Math.abs(Math.sin(a * 37 + p));
        g.lineTo(x, h * (0.94 - Math.max(0, e) * Math.min(1, o.peaks * (layer ? 0.34 : 0.52))));
      }
      g.lineTo(w, h); g.fill();
    });
  }));
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export function bannerTexture() {
  return toTexture(canvas(1024, 128, (g, w, h) => {
    g.fillStyle = '#15307f'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < 8; x++) for (let y = 0; y < 4; y++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#fff';
      g.fillRect(x * 32, y * 32, 32, 32); g.fillRect(w - 256 + x * 32, y * 32, 32, 32);
    }
    g.fillStyle = '#fff'; g.font = 'italic 900 92px Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RALLYE', w / 2, h / 2 + 6);
  }));
}

// Teinte qui amène la couleur moyenne d'une photo vers celle voulue par le circuit.
export function tint(set, target, amount = 1) {
  const c = new THREE.Color(target), a = set.average, f = (t, v) => 1 + (Math.min(14, t / Math.max(v, 0.01)) - 1) * amount;
  return new THREE.Color(f(c.r, a.r), f(c.g, a.g), f(c.b, a.b));
}

// Bande d'horizon vue dans les reflets : lisière d'arbres, crêtes nues ou immeubles selon le circuit.
export function horizonTexture(map) {
  const rnd = mulberry32(map.seed + 3);
  const t = toTexture(canvas(1024, 128, (g, w, h) => {
    if (map.city) {
      for (let x = 0; x < w;) { const b = 22 + rnd() * 40, top = rnd() * 60; g.fillStyle = ['#8d8375', '#6d4438', '#3c4650', '#8f8d88'][Math.floor(rnd() * 4)]; g.fillRect(x, top, b, h); for (let y = top + 5; y < h; y += 9) for (let k = 3; k < b - 4; k += 7) { g.fillStyle = map.night && rnd() < 0.45 ? '#ffd08a' : '#1b242c'; g.fillRect(x + k, y, 4, 5); } x += b; }
      return;
    }
    const [r, dr, gr, dg, b, db] = map.leaf, thick = map.density ?? 1;
    for (let i = 0; i < 260 * thick; i++) { const k = rnd() * 0.7, x = rnd() * w, y = h * (0.42 + rnd() * 0.4), q = 6 + rnd() * 17; g.fillStyle = map.snow && rnd() < 0.5 ? '#c3ccd4' : `rgb(${(r + dr * k) * 0.7 | 0},${(gr + dg * k) * 0.7 | 0},${(b + db * k) * 0.7 | 0})`; for (const o of [-w, 0, w]) { g.beginPath(); g.ellipse(x + o, y, q, q * 1.2, 0, 0, 7); g.fill(); g.fillRect(x + o - 1.5, y, 3, h); } }
    g.fillStyle = map.ground.base; g.fillRect(0, h * 0.86, w, h);
  }));
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
