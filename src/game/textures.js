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

// Carte de normales calculée depuis la luminosité d'une texture raccordable.
export function reliefOf(texture, strength, size = 512) {
  const src = canvas(size, size, (g) => { g.fillStyle = '#888'; g.fillRect(0, 0, size, size); g.drawImage(texture.image, 0, 0, size, size); });
  const d = src.getContext('2d').getImageData(0, 0, size, size).data;
  const H = (x, y) => { const i = (((y + size) % size) * size + ((x + size) % size)) * 4; return (d[i] + d[i + 1] + d[i + 2]) / 765; };
  const out = canvas(size, size, (g) => {
    const img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const nx = (H(x - 1, y) - H(x + 1, y)) * strength, ny = (H(x, y + 1) - H(x, y - 1)) * strength, l = Math.hypot(nx, ny, 1), i = (y * size + x) * 4;
      img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (0.5 / l + 0.5) * 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
  const t = new THREE.CanvasTexture(out);
  t.wrapS = texture.wrapS; t.wrapT = texture.wrapT; t.anisotropy = 4;
  return t;
}

export function chevronTexture() {
  return toTexture(canvas(256, 128, (g) => {
    g.fillStyle = '#c9141b'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#f5f5f2';
    for (const x of [18, 98, 178]) { g.beginPath(); for (const [a, b] of [[0, 14], [28, 14], [58, 64], [28, 114], [0, 114], [30, 64]]) g.lineTo(x + a, b); g.fill(); }
  }));
}

export function roadTexture(o) {
  const rnd = mulberry32(3);
  const c = canvas(1024, 1024, (g, w, h) => {
    g.fillStyle = o.base; g.fillRect(0, 0, w, h);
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
    for (let i = 0; i < o.specks; i++) {
      const v = o.speck[0] + rnd() * o.speck[1], s = (0.6 + rnd() * rnd() * 3) * (o.speckSize ?? 1);
      g.fillStyle = `rgba(${v},${v * o.speck[2]},${v * o.speck[3]},${0.3 + rnd() * 0.5})`;
      wrapDot(g, w, h, rnd() * w, rnd() * h, s, s * (0.7 + rnd() * 0.6), rnd() * 3);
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
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let y = 0; y < h; y++) {
      const t = (y / h) * Math.PI * 2;
      const e = [0, 2.4].map((p) => 62 + (o.lines ? 0.25 : 1) * (20 * Math.sin(t * 3 + p) + 13 * Math.sin(t * 8 + p * 2) + 7 * Math.sin(t * 21 + p)));
      for (let x = 0; x < w; x++) {
        const edge = x < w / 2 ? x - e[0] : w - x - e[1];
        const a = Math.min(1, Math.max(0, (edge + (rnd() - 0.5) * o.soft) / o.soft));
        d[(y * w + x) * 4 + 3] = a * 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
  const t = toTexture(c);
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function groundTexture(o) {
  const rnd = mulberry32(5);
  return toTexture(canvas(512, 512, (g, w, h) => {
    g.fillStyle = o.base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = o.spots[i % 3];
      wrapDot(g, w, h, rnd() * w, rnd() * h, 14 + rnd() * 50, 14 + rnd() * 50);
    }
    const [r, dr, gr, dg, b, db] = o.blade;
    for (let i = 0; i < 16000; i++) {
      const l = rnd();
      g.fillStyle = `rgba(${r + l * dr},${gr + l * dg},${b + l * db},.42)`;
      wrapDot(g, w, h, rnd() * w, rnd() * h, 0.8, 2 + rnd() * 4, rnd() * 3);
    }
  }), { repeat: true });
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

export function barkTexture() {
  const rnd = mulberry32(17);
  return toTexture(canvas(64, 128, (g, w, h) => {
    g.fillStyle = '#6b5a48'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = rnd() > 0.5 ? 'rgba(40,31,24,.35)' : 'rgba(150,134,112,.28)';
      wrapDot(g, w, h, rnd() * w, rnd() * h, 1 + rnd() * 2, 5 + rnd() * 16);
    }
  }), { repeat: true });
}

// `sun` : direction du soleil, pour placer son halo.
export function skyTexture(o, sun) {
  const rnd = mulberry32(23);
  return toTexture(canvas(2048, 1024, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h * 0.52);
    s.addColorStop(0, o.stops[0]); s.addColorStop(0.55, o.stops[1]); s.addColorStop(1, o.stops[2]);
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    for (let i = 0; i < (o.stars ?? 0); i++) {
      const m = rnd();
      g.fillStyle = `rgba(${215 + m * 40},${225 + m * 25},255,${0.25 + m * m * 0.75})`;
      g.beginPath(); g.arc(rnd() * w, Math.sqrt(rnd()) * h * 0.49, 0.35 + m * m * 0.7, 0, 7); g.fill();
    }
    if (o.glow) {
      const u = ((Math.atan2(sun[2], -sun[0]) / (Math.PI * 2) + 1) % 1) * w, v = (Math.acos(sun[1] / Math.hypot(...sun)) / Math.PI) * h;
      for (const [r, a] of [[520, 0.55], [170, 0.75], [34, 1]]) for (const k of [-w, 0, w]) {
        const f = g.createRadialGradient(u + k, v, 0, u + k, v, r);
        f.addColorStop(0, `rgba(${o.glow},${a})`); f.addColorStop(1, `rgba(${o.glow},0)`);
        g.fillStyle = f; g.fillRect(0, 0, w, h);
      }
    }
    for (let i = 0; i < o.clouds; i++) {
      const cx = rnd() * w, cy = h * (0.2 + rnd() * 0.24), size = 40 + rnd() * 120;
      for (let k = 0; k < 26; k++) {
        const x = cx + (rnd() - 0.5) * size * 3.4, y = cy + (rnd() - 0.6) * size * 0.5, r = size * (0.2 + rnd() * 0.45);
        for (const k2 of [-w, 0, w]) {
          const f = g.createRadialGradient(x + k2, y, 0, x + k2, y, r);
          f.addColorStop(0, `rgba(${o.cloud},.2)`); f.addColorStop(1, `rgba(${o.cloud},0)`);
          g.fillStyle = f; g.fillRect(x + k2 - r, y - r, r * 2, r * 2);
        }
      }
    }
    // Deux chaînes de reliefs à l'horizon (sommes de sinus périodiques, donc raccordables).
    o.range.forEach((color, layer) => {
      g.fillStyle = color; g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w + 3; x += 3) {
        const a = (x / w) * Math.PI * 2, p = layer * 2.1;
        let e = 0.5 + 0.28 * Math.sin(a * 5 + p) + 0.22 * Math.sin(a * 11 + p * 3) + 0.13 * Math.sin(a * 23 + p) + 0.06 * Math.sin(a * 61 + p);
        if (o.flat) e = Math.round(e * 3) / 3 + 0.04 * Math.sin(a * 40);
        if (o.snow) e += 0.12 * Math.abs(Math.sin(a * 37 + p));
        g.lineTo(x, h * (0.5 - Math.max(0, e) * o.peaks * (layer ? 0.035 : 0.055)));
      }
      g.lineTo(w, h); g.fill();
    });
    g.fillStyle = o.ground; g.fillRect(0, h * 0.515, w, h);
  }));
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
