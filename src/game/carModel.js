import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvas, toTexture } from './textures.js';
import * as H from './hardsurface.js';
import { weather } from './surface.js';

export const LIVERIES = [
  { car: 'subaru', base: '#0a2fb0', a: '#f2c21a', b: '#f2f4f8', rim: '#c9973a', num: '7' },
  { car: 'bmw_m4', base: '#eef0f2', a: '#1a1a1c', b: '#1f62c8', rim: '#3a3c40', num: '12' },
  { car: 'supra', base: '#c01218', a: '#ffffff', b: '#1a1a1c', rim: '#c9973a', num: '3' },
  { car: 'subaru', base: '#e2590b', a: '#15171a', b: '#ffffff', rim: '#e4e6e9', num: '21' },
  { car: 'supra', base: '#f0b400', a: '#15171a', b: '#ffffff', rim: '#3a3c40', num: '34' },
];
// Proportions de la Subaru Impreza WRX STI. Lignes relevées par le projet « Blobeye » d'Ethan Bwibo (licence MIT,
// github.com/EthanBwibo/blobeye), en centièmes de la longueur ; converties ici en mètres.
const K = 0.0442, m = (pts) => pts.map(([z, v]) => [z * K, v * K]);
const FRONT = 28.8 * K, REAR = -28.2 * K, RADIUS = 0.33, ARCH = 0.402;
const { smoothstep, clamp } = THREE.MathUtils;

// Courbe lisse et sans dépassement passant par des points [z, valeur].
function profile(keys) {
  const n = keys.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
  for (let i = 0; i < n; i++) {
    const a = d[i - 1], b = d[i];
    m.push(a === undefined ? b : b === undefined ? a : a * b <= 0 ? 0 : (2 * a * b) / (a + b));
  }
  return (z) => {
    if (z <= keys[0][0]) return keys[0][1];
    if (z >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (z > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], t = (z - keys[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * keys[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * keys[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

// ---- Caisse : sections transversales empilées le long de la voiture.
const TOP = profile(m([
  [-50, 13.8], [-49.1, 14.6], [-48.1, 15.1], [-47.7, 17.1], [-47.2, 20.3], [-46.8, 22.6], [-46.2, 23.1], [-42.1, 23.4], [-37.2, 23.6], [-27.2, 22.4], [-7, 21.6], [12.2, 21.4], [21.1, 22.2],
  [25, 21.8], [28.8, 21.3], [32.6, 20.8], [36, 20.3], [39.5, 19.7], [42.9, 18.8], [45.2, 18], [46.9, 17.1], [48.2, 16.3], [48.8, 14.4], [49.7, 13.2], [49.9, 12.1],
]));
const SILL = profile(m([[-50, 10.9], [-49.6, 10], [-48.5, 9.2], [-47, 7.9], [-43.6, 7.1], [-40.6, 6.3], [-35.7, 6], [-20.2, 4.8], [20.7, 4.8], [36.5, 5.2], [48.9, 5.4], [49.9, 7.3]]));
const WIDTH = profile(m([
  [-50, 9], [-49.3, 13.4], [-47.5, 16.4], [-45.7, 17.3], [-43.9, 17.8], [-42.1, 18.2], [-38.5, 19], [-33.1, 19.7], [-24.2, 19.7], [-17, 19.2], [-11.6, 18.5], [0, 18.4], [19, 18.5],
  [22.6, 19.6], [33.4, 19.7], [38.8, 19.3], [42.4, 18.6], [44.2, 18.1], [46, 17], [47.8, 14.6], [48.7, 12.6], [49.1, 11.2], [49.6, 9.4], [49.9, 7.4],
]));
const shoulder = (z) => TOP(z) - 0.105 * smoothstep(TOP(z), 0.55, 0.85) - 0.015;

function sideX(z, y) {
  const v = (y - 0.58) / 0.42;
  let x = WIDTH(z) * (1 - 0.055 * v * v);
  // Arête de caractère sous les vitres et creux dans les portes.
  x += 0.012 * Math.exp(-(((y - 0.76) / 0.035) ** 2)) - 0.016 * Math.exp(-(((y - 0.47) / 0.1) ** 2)) * smoothstep(0.95 - Math.abs(z), 0, 0.3);
  // Ailes gonflées autour des roues.
  for (const w of [FRONT, REAR]) x += 0.05 * (1 - smoothstep(Math.hypot(z - w, (y - RADIUS) * 0.95), 0.42, 0.66));
  return x;
}

function lowerEdge(z) {
  let y = SILL(z);
  for (const w of [FRONT, REAR]) if (Math.abs(z - w) <= ARCH) y = Math.max(y, RADIUS + Math.sqrt(ARCH * ARCH - (z - w) ** 2));
  return y;
}

function stations(from, to, step, extra = []) {
  const z = [...extra];
  for (let v = from; v < to; v += step) z.push(v);
  z.push(to);
  z.sort((a, b) => a - b);
  return z.filter((v, i) => i === 0 || v - z[i - 1] > 0.0015);
}

// Grille (sections × points) → trois géométries (gauche, dessus, droite) aux normales continues.
function skin(zs, half, sideCount, uvSide, uvTop) {
  const rows = zs.map((z) => {
    const h = half(z);
    return [...h.map(([x, y]) => [x, y, z]), ...h.slice(0, -1).reverse().map(([x, y]) => [-x, y, z])];
  });
  const k = rows[0].length, index = [];
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < k - 1; j++) {
    const a = i * k + j, b = a + k;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  full.setIndex(index);
  full.computeVertexNormals();
  const n = full.attributes.normal.array;
  const part = (j0, j1, uv) => {
    const pos = [], nor = [], tex = [], idx = [], w = j1 - j0 + 1;
    rows.forEach((r, i) => {
      for (let j = j0; j <= j1; j++) {
        pos.push(...r[j]); tex.push(...uv(...r[j]));
        const o = (i * k + j) * 3; nor.push(n[o], n[o + 1], n[o + 2]);
        if (i < rows.length - 1 && j < j1) { const a = i * w + j - j0, b = a + w; idx.push(a, a + 1, b, b, a + 1, b + 1); }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
    g.setIndex(idx);
    return g;
  };
  return { rows, left: part(0, sideCount, uvSide), top: part(sideCount, k - 1 - sideCount, uvTop), right: part(k - 1 - sideCount, k - 1, uvSide) };
}

// Point d'une demi-section : flanc puis dessus arrondi (super-ellipse).
function halfSection(low, ys, top, xAt, sideN, topN, power) {
  const pts = [];
  for (let i = 0; i <= sideN; i++) { const y = low + ((ys - low) * i) / sideN; pts.push([xAt(y), y]); }
  const xs = pts[sideN][0];
  for (let i = 1; i <= topN; i++) {
    const a = (i / topN) * (Math.PI / 2);
    pts.push([i === topN ? 0 : xs * Math.cos(a) ** (2 / power), ys + (top - ys) * Math.sin(a) ** (2 / power)]);
  }
  return pts;
}

const BODY_UV = (x, y, z) => [(z + 2.25) / 4.5, y / 1.1];
const BODY_TOP_UV = (x, y, z) => [x / 1.9 + 0.5, (z + 2.25) / 4.5];
const CAB = { z0: -1.72, z1: 1.08, y0: 0.86, y1: 1.48 };
const CAB_UV = (x, y, z) => [(z - CAB.z0) / (CAB.z1 - CAB.z0), (y - CAB.y0) / (CAB.y1 - CAB.y0)];
const CAB_TOP_UV = (x, y, z) => [x / 1.6 + 0.5, (z - CAB.z0) / (CAB.z1 - CAB.z0)];

// Densité du maillage : bandes sur le flanc et sur le dessus.
const SIDE = 24, DECK = 22;
function bodyShell() {
  const extra = [-50, -49.7, -49.3, -49.1, -48.6, -48.1, -47.9, -47.7, -47.45, -47.2, -47, -46.8, -46.5, -46.2, 46.9, 47.6, 48.2, 48.5, 48.8, 49.2, 49.5, 49.7, 49.9].map((v) => v * K);
  for (const w of [FRONT, REAR]) for (let i = 0; i <= 30; i++) extra.push(w + Math.cos((i / 30) * Math.PI) * ARCH);
  for (const w of [FRONT, REAR]) extra.push(w - ARCH - 0.004, w + ARCH + 0.004);
  const s = skin(stations(-50 * K, 49.9 * K, 0.028, extra), (z) => {
    const low = lowerEdge(z), ys = Math.max(shoulder(z), low + 0.02);
    return halfSection(low, ys, Math.max(TOP(z), ys + 0.01), (y) => sideX(z, y), SIDE, DECK, 4.4);
  }, SIDE, BODY_UV, BODY_TOP_UV);
  // Bouchons avant et arrière.
  const cap = (row, dir) => {
    const pos = [], uv = [], idx = [], cy = (row[0][1] + row[SIDE + DECK][1]) / 2, z = row[0][2];
    pos.push(0, cy, z); uv.push(0.5, 0.02);
    for (const p of row) { pos.push(...p); uv.push(0.5, 0.02); }
    for (let i = 1; i <= row.length; i++) { const a = i, b = (i % row.length) + 1; idx.push(0, ...(dir < 0 ? [b, a] : [a, b])); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? dir : 0)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  s.top = mergeGeometries([s.top, cap(s.rows[0], -1), cap(s.rows.at(-1), 1)]);
  return s;
}

const ROOF = profile(m([
  [-38.5, 21], [-37.2, 22.8], [-34.2, 24.2], [-30.8, 25.3], [-27.2, 27.1], [-23.8, 29.3], [-20.6, 31.4], [-18, 32.2], [-13.4, 32.6], [-1, 32.6], [4.8, 32.2], [7.8, 31.4], [11.9, 29.1], [16.6, 25.7], [21.1, 22.2], [22.6, 20.8],
]));
const CAB_W = profile(m([[-38.5, 15.4], [-34, 16.6], [-25, 17.3], [10, 17.4], [18, 17], [22.6, 16.2]]));
function cabinShell() {
  return skin(stations(-38.5 * K, 22.6 * K, 0.026), (z) => {
    const top = ROOF(z), low = 0.88, ys = Math.max(low + 0.01, top - 0.085);
    return halfSection(low, ys, top, (y) => CAB_W(z) - 0.2 * clamp((y - low) / 0.56, 0, 1) ** 1.2, 14, 22, 4);
  }, 14, CAB_UV, CAB_TOP_UV);
}

// ---- Dessins : peinture, joints de tôle (relief) et vitrages.
const X = (w, z) => ((z + 2.25) / 4.5) * w, Y = (h, y) => (1 - y / 1.1) * h;
function sideArt(l, mirror) {
  return toTexture(canvas(2048, 512, (g, w, h) => {
    g.fillStyle = l.base; g.fillRect(0, 0, w, h);
    const band = (color, pts) => {
      g.fillStyle = color; g.beginPath(); g.moveTo(...pts[0].map((v, i) => (i ? Y(h, v) : X(w, v))));
      for (const [z1, y1, z2, y2] of pts.slice(1)) {
        if (z2 === undefined) g.lineTo(X(w, z1), Y(h, y1)); else g.quadraticCurveTo(X(w, z1), Y(h, y1), X(w, z2), Y(h, y2));
      }
      g.fill();
    };
    band(l.b, [[-2.25, 0.78], [-0.9, 0.72, -0.1, 0.42], [0.5, 0.26, 2.25, 0.36], [2.25, 0.28], [0.4, 0.17, -0.2, 0.32], [-1, 0.56, -2.25, 0.6]]);
    band(l.a, [[-2.25, 0.57], [-1, 0.53, -0.25, 0.28], [0, 0.2, 0.3, 0.17], [-2.25, 0.17]]);
    // Textes : inversés d'un côté, pour rester lisibles sur les deux flancs.
    const text = (s, z, y, size, color, weight = 900) => {
      g.save(); g.translate(X(w, z), Y(h, y)); if (mirror) g.scale(-1, 1);
      g.fillStyle = color; g.font = `italic ${weight} ${size}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(s, 0, 0); g.restore();
    };
    g.fillStyle = '#fff'; g.beginPath(); g.arc(X(w, 0.2), Y(h, 0.63), 82, 0, 7); g.fill();
    g.strokeStyle = '#15161a'; g.lineWidth = 6; g.stroke();
    text(l.num, 0.19, 0.615, 116, '#111');
    text('RALLYE', -0.52, 0.72, 44, l.b);
    // Projections de boue sur le bas de caisse et derrière les roues.
    const d = g.createLinearGradient(0, Y(h, 0.5), 0, Y(h, 0.18));
    d.addColorStop(0, 'rgba(168,150,122,0)'); d.addColorStop(1, 'rgba(168,150,122,.6)');
    g.fillStyle = d; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const wheel = i % 2 ? 0.85 : -1.75, r = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, q = Math.abs(Math.sin(i * 78.233) * 12543.123) % 1;
      g.fillStyle = `rgba(150,130,102,${0.12 + 0.3 * r})`;
      g.beginPath(); g.ellipse(X(w, wheel - q * q * 0.7 + 0.15), Y(h, 0.2 + r * r * 0.4), 0.8 + q * 2.2, 0.7 + r * 1.4, 0, 0, 7); g.fill();
    }
  }));
}

function bump(w, h, draw) {
  const t = new THREE.CanvasTexture(canvas(w, h, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.strokeStyle = '#000'; g.lineJoin = 'round'; draw(g); }));
  t.anisotropy = 8;
  return t;
}
const poly = (g, pts, close = true) => { g.beginPath(); pts.forEach((p) => g.lineTo(...p)); if (close) g.closePath(); };

const sideBump = () => bump(2048, 512, (g) => {
  const p = (z, y) => [X(2048, z), Y(512, y)];
  g.lineWidth = 5;
  poly(g, [p(0.82, 0.95), p(0.84, 0.6), p(0.8, 0.27), p(-0.34, 0.27), p(-0.34, 0.98)], false); g.stroke();
  poly(g, [p(-0.34, 0.27), p(-0.76, 0.28), p(-0.8, 0.5), p(-1.0, 0.8), p(-1.02, 0.98)], false); g.stroke();
  poly(g, [p(-1.95, 0.98), p(-1.93, 0.66), p(-2.2, 0.64)], false); g.stroke();
  poly(g, [p(1.98, 0.76), p(1.74, 0.6), p(1.7, 0.2)], false); g.stroke();
  g.beginPath(); g.arc(...p(-1.58, 0.82), 26, 0, 7); g.stroke();
  // Poignées encastrées et sortie d'air derrière la roue avant.
  g.fillStyle = '#444'; for (const z of [-0.2, -0.88]) g.fillRect(X(2048, z) - 34, Y(512, 0.8) - 9, 68, 18);
  g.fillStyle = '#000'; for (let i = 0; i < 3; i++) g.fillRect(X(2048, 0.87) + i * 6 - 6, Y(512, 0.62) + i * 24, 34, 9);
});

function topArt(l) {
  return toTexture(canvas(512, 1024, (g, w, h) => {
    const y = (z) => (1 - (z + 2.25) / 4.5) * h, x = (v) => (v / 1.9 + 0.5) * w;
    g.fillStyle = l.base; g.fillRect(0, 0, w, h);
    g.fillStyle = l.b; g.fillRect(x(-0.42), y(2.1), x(-0.2) - x(-0.42), y(0.7) - y(2.1));
    g.fillStyle = l.a; g.fillRect(x(-0.18), y(2.1), x(0.12) - x(-0.18), y(0.7) - y(2.1));
    // Grilles d'extraction du capot.
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { g.fillStyle = '#0a0b0d'; g.fillRect(x(s * 0.45) - 32, y(1.42) + i * 11, 64, 7); }
    g.fillStyle = '#0a0b0d'; g.fillRect(x(-0.66), y(1.0), x(0.66) - x(-0.66), 14);
  }));
}
const topBump = () => bump(512, 1024, (g) => {
  const y = (z) => (1 - (z + 2.25) / 4.5) * 1024, x = (v) => (v / 1.9 + 0.5) * 512;
  g.lineWidth = 4;
  poly(g, [[x(-0.74), y(0.97)], [x(-0.72), y(1.7)], [x(-0.5), y(1.97)], [x(0.5), y(1.97)], [x(0.72), y(1.7)], [x(0.74), y(0.97)]]); g.stroke();
  poly(g, [[x(-0.66), y(-1.62)], [x(-0.68), y(-2.1)], [x(0.68), y(-2.1)], [x(0.66), y(-1.62)]]); g.stroke();
  g.lineWidth = 9; g.strokeStyle = '#999';
  for (const s of [-1, 1]) { poly(g, [[x(s * 0.3), y(1.0)], [x(s * 0.2), y(1.95)]], false); g.stroke(); }
});

// Vitres : `paint` dessine soit la couleur, soit la carte rugosité (vert) / métal (bleu).
function cabinArt(kind, l) {
  const glass = l ? null : '#001a99', body = l ? l.base : '#005a14', seal = l ? '#0b0c0e' : '#00b000';
  const tex = canvas(1024, kind === 'side' ? 512 : 1024, (g, w, h) => {
    g.fillStyle = body; g.fillRect(0, 0, w, h);
    const zf = (z) => (z - CAB.z0) / (CAB.z1 - CAB.z0);
    const pane = (pts) => {
      g.lineJoin = 'round'; poly(g, pts); g.strokeStyle = seal; g.lineWidth = 20; g.stroke();
      if (l) {
        const f = g.createLinearGradient(0, 0, w * 0.5, h); f.addColorStop(0, '#2b3a46'); f.addColorStop(1, '#0d1318'); g.fillStyle = f;
      } else g.fillStyle = glass;
      g.fill();
    };
    if (kind === 'side') {
      const p = (z, y) => [zf(z) * w, (1 - (y - CAB.y0) / (CAB.y1 - CAB.y0)) * h];
      pane([p(0.74, 0.965), p(0.3, 1.3), p(0.22, 1.335), p(-0.29, 1.345), p(-0.29, 0.965)]);
      pane([p(-0.39, 0.965), p(-0.39, 1.345), p(-0.76, 1.33), p(-0.93, 1.25), p(-1.0, 1.2), p(-1.0, 0.985)]);
      pane([p(-1.07, 0.99), p(-1.07, 1.16), p(-1.27, 1.03), p(-1.25, 0.995)]);
    } else {
      const p = (x, z) => [(x / 1.6 + 0.5) * w, (1 - zf(z)) * h];
      pane([p(-0.64, 0.9), p(0.64, 0.9), p(0.5, 0.3), p(-0.5, 0.3)]);
      pane([p(-0.6, -1.52), p(0.6, -1.52), p(0.49, -0.88), p(-0.49, -0.88)]);
      if (l) {
        g.fillStyle = l.a; g.fillRect(...p(-0.5, 0.37), 1 * w / 1.6, 26);
        g.fillStyle = '#fff'; g.font = 'italic 900 26px Arial, sans-serif'; g.textAlign = 'center'; g.save(); g.translate(...p(0, 0.33)); g.scale(-1, -1); g.fillText('RALLYE', 0, 6); g.restore();
        g.strokeStyle = 'rgba(190,120,60,.35)'; g.lineWidth = 2;
        for (let i = 0; i < 8; i++) { poly(g, [p(-0.48, -1.42 + i * 0.066), p(0.48, -1.42 + i * 0.066)], false); g.stroke(); }
        g.fillStyle = l.b; g.fillRect(...p(-0.42, 0.1), 0.18 * w / 1.6, h * 0.3);
        g.fillStyle = l.a; g.fillRect(...p(-0.2, 0.1), 0.26 * w / 1.6, h * 0.3);
      }
    }
  });
  if (l) return toTexture(tex);
  const t = new THREE.CanvasTexture(tex); t.anisotropy = 8;
  return t;
}

// ---- Accessoires
const rbox = (w, h, d, x, y, z, r = 0.02, rx = 0, ry = 0, rz = 0) => {
  const g = new RoundedBoxGeometry(w, h, d, r > 0.03 ? 3 : 1, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
  if (rz) g.rotateZ(rz); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
};
const disc = (r1, r2, len, x, y, z, seg = 24) => new THREE.CylinderGeometry(r1, r2, len, seg).rotateX(Math.PI / 2).translate(x, y, z).toNonIndexed();
const both = (f) => [-1, 1].flatMap((s) => f(s));
const merge = (list) => mergeGeometries(list.flat(Infinity).map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; }));

// Contours des optiques vus de face / de dos (mêmes plans), plaqués sur la carrosserie.
const HEADLAMP = [[17.04, 13.23], [17.13, 14.18], [17.08, 15.24], [16.98, 16.2], [16.72, 16.89], [16.3, 17.23], [15.77, 17.34], [14.92, 17.34], [14.08, 17.27], [13.34, 17.08], [12.6, 16.75], [11.86, 16.39], [11.11, 16], [10.48, 15.62], [9.95, 15.24], [9.74, 14.71], [9.89, 14.08], [10.27, 13.44], [10.9, 13], [11.75, 12.85], [12.81, 13.08], [14.5, 13.17], [15.77, 13.19]];
const TAILLAMP = [[17.36, 15.71], [17.55, 16.51], [17.57, 17.57], [17.57, 18.84], [17.55, 19.9], [17.42, 20.58], [17.13, 20.89], [16.62, 21], [15.56, 21], [14.5, 21], [13.65, 20.96], [12.91, 20.81], [12.24, 20.56], [11.64, 20.24], [11.18, 19.94], [10.82, 19.52], [10.61, 18.95], [10.39, 18.25], [10.1, 17.53], [9.78, 16.94], [9.51, 16.3], [9.38, 15.75], [11.11, 15.69], [13.02, 15.69], [14.92, 15.69], [16.41, 15.69]];
// Position z de la peau à l'aplomb de (x, y), à l'avant (dir = 1) ou à l'arrière (dir = -1).
function faceZ(dir, x, y) {
  let a = 1.5 * dir, b = 2.206 * dir;
  for (let i = 0; i < 22; i++) { const c = (a + b) / 2; if (sideX(c, y) >= x && TOP(c) >= y) a = c; else b = c; }
  return a;
}
function patch(outline, dir, lift, shrink = 1) {
  const pts = outline.map(([x, y]) => [x * K, y * K]), n = pts.length, rings = 6;
  const cx = pts.reduce((t, p) => t + p[0], 0) / n, cy = pts.reduce((t, p) => t + p[1], 0) / n;
  return both((s) => {
    const pos = [], idx = [];
    for (let k = 0; k <= rings; k++) for (const [px, py] of pts) {
      const f = shrink * (1 - k / rings), x = cx + (px - cx) * f, y = cy + (py - cy) * f;
      pos.push(s * (x + lift * 0.35), y, faceZ(dir, x, y) + dir * lift);
    }
    for (let k = 0; k < rings; k++) for (let i = 0; i < n; i++) {
      const a = k * n + i, b = k * n + ((i + 1) % n), c = a + n, d = b + n;
      idx.push(...(s * dir > 0 ? [a, b, c, c, b, d] : [a, c, b, b, c, d]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return [g];
  });
}
// Bague ou disque tourné vers l'extérieur, posé sur la peau.
const onFace = (g, dir, x, y, lift, turn) => { if (dir < 0) g.rotateY(Math.PI); return g.rotateY(turn).translate(x, y, faceZ(dir, Math.abs(x), y) + dir * lift); };

function wellGeometry() {
  // Passages de roue : voûte et fond sombres.
  const pos = [];
  for (const w of [FRONT, REAR]) for (const s of [-1, 1]) for (let i = 0; i < 36; i++) {
    const p = (k, x) => { const a = -0.25 + ((Math.PI + 0.5) * k) / 36; return [s * x, RADIUS + Math.sin(a) * (ARCH + 0.012), w + Math.cos(a) * (ARCH + 0.012)]; };
    const a = p(i, 0.9), b = p(i + 1, 0.9), c = p(i, 0.52), d = p(i + 1, 0.52), o = [s * 0.52, 0.2, w];
    pos.push(...a, ...b, ...c, ...c, ...b, ...d, ...c, ...d, ...o);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function archLips() {
  return [FRONT, REAR].flatMap((w) => both((s) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const a = -0.18 + ((Math.PI + 0.36) * i) / 24, z = w + Math.cos(a) * ARCH, y = RADIUS + Math.sin(a) * ARCH;
      pts.push(new THREE.Vector3(s * (sideX(z, y) + 0.004), y, z));
    }
    return [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.024, 8)];
  }));
}

// Détails mécaniques : boulons, charnières, attaches rapides, tirants, volets.
function fasteners() {
  const g = [];
  for (const s of [-1, 1]) {
    for (const w of [FRONT, REAR]) for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI, y = RADIUS + Math.sin(a) * (ARCH + 0.045), z = w + Math.cos(a) * (ARCH + 0.045);
      if (y > 0.3) g.push(H.bolt(s * (sideX(z, y) + 0.006), y, z, 0.011, 'x'));
    }
    // Attaches de capot et de coffre, avec leur platine.
    for (const [z, x] of [[1.78, 0.5], [-1.98, 0.52]]) g.push(H.box(0.07, 0.008, 0.07, s * x, TOP(z) - 0.004, z, 0.003), H.bolt(s * x, TOP(z) + 0.012, z, 0.017, 'y'));
    // Charnières et serrure de porte, points de levage.
    for (const y of [0.4, 0.72]) g.push(H.box(0.02, 0.05, 0.07, s * sideX(0.8, y), y, 0.8, 0.006));
    g.push(H.box(0.03, 0.05, 0.09, s * 0.89, 0.235, 0.62, 0.006), H.box(0.03, 0.05, 0.09, s * 0.89, 0.235, -0.6, 0.006));
    // Tirants de la lame avant et haubans d'aileron.
    g.push(H.tube([s * 0.42, 0.2, 2.2], [s * 0.36, 0.44, 2.17], 0.007, 6), H.tube([s * 0.42, 1.44, -1.99], [s * 0.7, 1.29, -2.01], 0.006, 6));
    for (const z of [-1.8, -2]) g.push(H.bolt(s * 0.772, 1.48, z - 0.06, 0.012, 'x'), H.bolt(s * 0.772, 1.32, z - 0.06, 0.012, 'x'));
  }
  // Trappe à carburant et visserie du bouclier.
  g.push(new THREE.TorusGeometry(0.052, 0.007, 8, 24).rotateY(Math.PI / 2).translate(-sideX(-1.58, 0.8) - 0.012, 0.8, -1.58));
  for (const x of [-0.55, -0.3, 0.3, 0.55]) g.push(H.bolt(x, 0.56, faceZ(-1, Math.abs(x), 0.56) - 0.004, 0.011));
  return g;
}
function plastics() {
  const g = [];
  for (const s of [-1, 1]) {
    // Moustaches avant, écopes de frein, volets d'aile.
    g.push(H.box(0.17, 0.012, 0.2, s * 0.76, 0.42, 1.99, 0.004), H.box(0.15, 0.012, 0.18, s * 0.77, 0.53, 1.93, 0.004), H.box(0.012, 0.06, 0.2, s * 0.845, 0.44, 1.99, 0.004));
    for (let i = 0; i < 4; i++) g.push(H.box(0.02, 0.014, 0.16, s * (sideX(0.9, 0.62) - 0.002), 0.6 + i * 0.035, 0.66, 0.004));
    g.push(H.box(0.2, 0.02, 0.1, s * 0.5, TOP(1.35) + 0.004, 1.35, 0.008));
  }
  // Ailettes de l'échangeur, essuie-glace, aérateurs de toit.
  for (let i = -9; i <= 9; i++) g.push(H.box(0.008, 0.13, 0.02, i * 0.043, 0.335, 2.21, 0.002));
  for (const y of [0.29, 0.335, 0.38]) g.push(H.box(0.82, 0.008, 0.022, 0, y, 2.212, 0.002));
  g.push(H.tube([0.1, 0.995, 0.95], [-0.42, 1.15, 0.72], 0.009, 6), H.tube([0.1, 0.99, 0.96], [-0.16, 1.07, 0.84], 0.013, 6));
  for (let i = 0; i < 3; i++) g.push(H.box(0.3, 0.012, 0.05, 0, 1.452, -0.42 - i * 0.075, 0.004));
  return g;
}

// Prise d'air de capot : gueule ouverte vers l'avant, dos fondu dans le capot.
function scoop() {
  const pos = [], idx = [], n = 14, len = 12;
  for (let i = 0; i <= len; i++) {
    const t = i / len, z = 1.516 - t * 0.36, w = 0.205 - 0.03 * t, h = 0.085 * (1 - t) ** 0.8 * smoothstep(t + 0.35, 0, 0.5) + 0.002;
    for (let j = 0; j <= n; j++) { const a = (j / n) * Math.PI, c = Math.cos(a), q = Math.sin(a); pos.push(Math.sign(c) * Math.abs(c) ** 0.55 * w, TOP(z) - 0.012 + q ** 0.5 * (h + 0.01), z); }
  }
  for (let i = 0; i < len; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, b = a + n + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function wing() {
  // Profil d'aile bombé, extrudé sur la largeur.
  const foil = (chord, thick) => {
    const s = new THREE.Shape(), up = [], dn = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, camber = -0.05 * chord * Math.sin(Math.PI * t) * 2, th = thick * 2.6 * (Math.sqrt(t) * 0.6 - t * 0.35 - t * t * 0.25) + 0.004;
      up.push([t * chord, camber + th]); dn.push([t * chord, camber - th]);
    }
    [...up, ...dn.reverse()].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    return s;
  };
  const make = (chord, width, y, z, pitch) => new THREE.ExtrudeGeometry(foil(chord, 0.05), { depth: width, bevelEnabled: false })
    .translate(0, 0, -width / 2).rotateY(Math.PI / 2).rotateX(pitch).translate(0, y, z);
  const plate = new THREE.Shape();
  plate.moveTo(-0.2, -0.17); plate.lineTo(0.12, -0.2); plate.quadraticCurveTo(0.22, -0.19, 0.22, -0.08);
  plate.lineTo(0.17, 0.1); plate.quadraticCurveTo(0.14, 0.15, 0.06, 0.15); plate.lineTo(-0.22, 0.17); plate.quadraticCurveTo(-0.26, 0.17, -0.26, 0.12); plate.closePath();
  return [
    make(0.36, 1.5, 1.42, -1.8, 0.16), make(0.22, 1.5, 1.22, -1.86, 0.08),
    ...both((s) => [new THREE.ExtrudeGeometry(plate, { depth: 0.016, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }).translate(0, 0, -0.008).rotateY(-Math.PI / 2).translate(s * 0.755, 1.34, -1.97)]),
  ];
}

function wheelParts() {
  const lathe = (pts, seg = 72) => new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
  const tire = lathe([[0.222, -0.105], [0.245, -0.122], [0.29, -0.128], [0.322, -0.12], [0.337, -0.1], [0.34, -0.07], [0.34, 0.07], [0.337, 0.1], [0.322, 0.12], [0.29, 0.128], [0.245, 0.122], [0.222, 0.105]]);
  const spokes = [];
  for (let i = 0; i < 5; i++) for (const o of [-0.17, 0.17]) {
    const g = new RoundedBoxGeometry(0.03, 0.185, 0.034, 2, 0.008), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const t = p.getY(k) / 0.185 + 0.5; p.setX(k, p.getX(k) + 0.075 + 0.035 * t * t - 0.02 * t); }
    spokes.push(g.translate(0, 0.127, 0).rotateX(o * 0.55).rotateX((i / 5) * Math.PI * 2 + o * 0.6));
  }
  const bolts = [];
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283 + 0.6; bolts.push(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 6).rotateZ(Math.PI / 2).translate(0.102, Math.cos(a) * 0.034, Math.sin(a) * 0.034)); }
  return {
    tire,
    rim: merge([lathe([[0.226, 0.108], [0.232, 0.12], [0.222, 0.124], [0.212, 0.112], [0.2, 0.06], [0.195, -0.1]]), ...spokes,
      new THREE.CylinderGeometry(0.056, 0.06, 0.05, 24).rotateZ(Math.PI / 2).translate(0.075, 0, 0)]),
    bolts: merge([...bolts, new THREE.CylinderGeometry(0.165, 0.165, 0.022, 32).rotateZ(Math.PI / 2).translate(0.01, 0, 0), new THREE.CylinderGeometry(0.02, 0.022, 0.03, 16).rotateZ(Math.PI / 2).translate(0.105, 0, 0)]),
    spun: new THREE.CircleGeometry(0.222, 40).rotateY(Math.PI / 2).translate(0.106, 0, 0),
    caliper: rbox(0.07, 0.15, 0.075, 0.015, 0.03, -0.14, 0.015),
  };
}

let shared;
function parts() {
  if (shared) return shared;
  shared = {
    body: bodyShell(), cabin: cabinShell(), well: wellGeometry(), wheel: wheelParts(),
    paint: merge([
      wing().map((g) => g.translate(0, 0.085, -0.06)),
      // Prise d'air de toit et rétroviseurs.
      rbox(0.34, 0.075, 0.34, 0, 1.462, -0.12, 0.03, 0.04),
      // Prise d'air de capot.
      scoop(),
      both((s) => [new THREE.SphereGeometry(1, 20, 14).scale(0.105, 0.068, 0.062).translate(s * 0.93, 1.01, 0.6)]),
      both((s) => [rbox(0.05, 0.024, 0.13, s * 0.803, 0.85, -0.2, 0.01), rbox(0.05, 0.024, 0.13, s * 0.812, 0.86, -0.88, 0.01)]),
    ]),
    trim: merge([
      plastics(),
      archLips(),
      rbox(1.02, 0.5, 3.5, 0, 0.47, 0, 0.02), rbox(1.6, 0.05, 1.7, 0, 0.225, 0.03, 0.02),
      both((s) => [rbox(0.09, 0.1, 1.68, s * 0.845, 0.225, 0.035, 0.04)]),
      // Avant : calandre, prise d'air, antibrouillards, lame.
      rbox(0.74, 0.095, 0.06, 0, 0.63, faceZ(1, 0.2, 0.63) - 0.012, 0.03), rbox(0.9, 0.15, 0.08, 0, 0.35, 2.165, 0.03),
      both((s) => [onFace(new THREE.CylinderGeometry(0.095, 0.095, 0.03, 28).rotateX(Math.PI / 2), 1, s * 0.64, 0.375, -0.004, s * 0.62)]),
      rbox(1.42, 0.022, 0.26, 0, 0.19, 2.08, 0.01), rbox(0.32, 0.05, 0.02, 0, 0.965, 1.525, 0.012),
      // Arrière : diffuseur, supports d'aileron, bavettes.
      rbox(1.2, 0.15, 0.1, 0, 0.4, -2.15, 0.03),
      [-0.4, -0.2, 0, 0.2, 0.4].map((x) => rbox(0.014, 0.13, 0.26, x, 0.31, -2.1, 0.005)),
      both((s) => [rbox(0.03, 0.42, 0.13, s * 0.42, 1.245, -1.92, 0.012, 0.2)]),
      rbox(0.28, 0.05, 0.03, 0, 1.465, 0.055, 0.012),
      both((s) => [rbox(0.11, 0.022, 0.03, s * 0.84, 0.985, 0.62, 0.008)]),
      new THREE.CylinderGeometry(0.004, 0.006, 0.55, 6).rotateX(-0.35).translate(0.22, 1.69, -0.7),
      patch(HEADLAMP, 1, 0.004),
    ]),
    flaps: merge([both((s) => [rbox(0.25, 0.27, 0.014, s * 0.76, 0.19, REAR - 0.46, 0.005, 0.12), rbox(0.23, 0.22, 0.014, s * 0.76, 0.19, FRONT - 0.46, 0.005, 0.12)])]),
    chrome: merge([
      fasteners(),
      both((s) => [[14.75, 15.5, 1.5], [11.55, 14.45, 1.3]].map(([x, y, q]) => onFace(new THREE.TorusGeometry(q * K, 0.011, 10, 32), 1, s * x * K, y * K, 0.012, s * (x > 13 ? 0.5 : 0.25)))),
      new THREE.TorusGeometry(0.056, 0.011, 10, 28).translate(-0.36, 0.3, -2.27), disc(0.056, 0.056, 0.2, -0.36, 0.3, -2.17),
      [0, 1].map((i) => rbox(0.7, 0.009, 0.02, 0, 0.612 + i * 0.036, faceZ(1, 0.2, 0.63) + 0.022, 0.004)),
    ]),
    bore: merge([disc(0.048, 0.048, 0.01, -0.36, 0.3, -2.272)]),
    lampsOn: merge([
      both((s) => [[14.75, 15.5, 1.15], [11.55, 14.45, 0.8]].map(([x, y, q]) => onFace(new THREE.SphereGeometry(q * K, 20, 12).scale(1, 1, 0.35), 1, s * x * K, y * K, 0.008, s * (x > 13 ? 0.5 : 0.25)))),
      both((s) => [onFace(new THREE.SphereGeometry(0.06, 20, 10).scale(1, 1, 0.3), 1, s * 0.64, 0.375, 0.012, s * 0.62)]),
    ]),
    lens: merge([patch(HEADLAMP, 1, 0.026, 0.985)]),
    tail: merge([patch(TAILLAMP, -1, 0.012)]),
    tailRings: merge([
      both((s) => [onFace(new THREE.TorusGeometry(0.036, 0.013, 8, 28), -1, s * 11.9 * K, 17.3 * K, 0.02, s * -0.1), onFace(new THREE.TorusGeometry(0.05, 0.014, 8, 28), -1, s * 15.2 * K, 17.7 * K, 0.022, s * -0.35)]),
    ]),
    plate: rbox(0.48, 0.12, 0.02, 0, 0.8, -2.095, 0.005),
    hook: merge([new THREE.TorusGeometry(0.035, 0.01, 8, 20).rotateY(Math.PI / 2).translate(0.42, 0.44, -2.22), new THREE.TorusGeometry(0.035, 0.01, 8, 20).rotateY(Math.PI / 2).translate(-0.34, 0.27, 2.23)]),
  };
  const tread = bump(1024, 256, (g) => {
    g.lineWidth = 7;
    for (let i = 0; i < 64; i++) for (const s of [0, 1]) { const x = i * 16 + s * 8; poly(g, [[x, s ? 128 : 92], [x + 10, s ? 172 : 128]], false); g.stroke(); }
    g.fillRect(0, 124, 1024, 7);
    g.fillStyle = '#ccc'; g.font = '900 20px Arial'; for (let i = 0; i < 4; i++) g.fillText('RALLYE', i * 256 + 40, 214);
  });
  shared.maps = { side: sideBump(), top: topBump(), cabSide: cabinArt('side'), cabTop: cabinArt('top'), tread };
  shared.spun = toTexture(canvas(256, 256, (c) => {
    for (let r = 127; r > 0; r--) {
      const t = r / 127, a = t > 0.9 ? 1 : t < 0.26 ? 1 : 0.34 + 0.12 * t, v = t > 0.9 ? 235 : 165 + 14 * Math.sin(t * 23);
      c.strokeStyle = `rgba(${v},${v},${v},${a})`; c.lineWidth = 1.6; c.beginPath(); c.arc(128, 128, r, 0, 7); c.stroke();
    }
  }));
  shared.shadow = toTexture(canvas(128, 256, (g) => {
    // Ombre de contact douce sous la voiture.
    g.filter = 'blur(14px)'; g.fillStyle = '#000'; g.beginPath(); g.roundRect(26, 26, 76, 204, 22); g.fill();
  }));
  return shared;
}

function plateArt(l) {
  return toTexture(canvas(256, 64, (g) => {
    g.fillStyle = '#f3f3ee'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#1f49a8'; g.fillRect(0, 0, 24, 64); g.fillRect(232, 0, 24, 64);
    g.fillStyle = '#111'; g.font = '900 42px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(`RL-${l.num.padStart(3, '0')}`, 128, 35);
  }));
}

export const spunTexture = () => parts().spun;
// Ombre de contact sous la voiture.
export function contactShadow() {
  const ao = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 5.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: parts().shadow, transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  ao.position.y = 0.02; ao.renderOrder = -1;
  return ao;
}

export function createSubaru(index, wear) {
  const l = LIVERIES[index], g = parts(), M = g.maps;
  // Pièces fines : masquées quand la voiture est loin de la caméra.
  const details = [];
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const paint = (o) => weather(new THREE.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.045, envMapIntensity: 1.15, ...o }), wear, { bare: 1 });
  const std = (o) => new THREE.MeshStandardMaterial(o);
  // Pièces de caisse non peintes : même usure, sans métal nu.
  const part = (o, k) => weather(std(o), wear, k);
  const add = (parent, geo, mat, shadow = false) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow; m.receiveShadow = true;
    if (!shadow) details.push(m);
    parent.add(m);
    return m;
  };
  const sideMat = (mirror) => paint({ map: sideArt(l, mirror), bumpMap: M.side, bumpScale: 3 });
  add(body, g.body.left, sideMat(true), true); add(body, g.body.right, sideMat(false), true);
  add(body, g.body.top, paint({ map: topArt(l), bumpMap: M.top, bumpScale: 3 }), true);
  const cab = (kind, orm) => paint({ map: cabinArt(kind, l), roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, envMapIntensity: 1.5 });
  const cabSide = cab('side', M.cabSide);
  add(body, g.cabin.left, cabSide).userData.keep = true; add(body, g.cabin.right, cabSide).userData.keep = true; add(body, g.cabin.top, cab('top', M.cabTop), true);
  add(body, g.paint, paint({ color: l.base }), true);
  const trim = part({ color: '#131417', roughness: 0.68, metalness: 0 });
  add(body, g.trim, trim).userData.keep = true;
  add(root, g.well, std({ color: '#08090a', roughness: 1, side: THREE.DoubleSide, envMapIntensity: 0.2 }));
  add(body, g.flaps, part({ color: l.a, roughness: 0.78 }));
  const chrome = part({ color: '#d5d9de', metalness: 1, roughness: 0.18 }, { bare: 1 });
  add(body, g.chrome, chrome); add(body, g.bore, std({ color: '#050505', roughness: 1 }));
  add(body, g.lampsOn, part({ color: '#fff', emissive: '#fff3da', emissiveIntensity: 1.3 }));
  add(body, g.lens, weather(new THREE.MeshPhysicalMaterial({ color: '#dfe8ee', transparent: true, opacity: 0.22, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.6, depthWrite: false }), wear, { glass: 1 }));
  add(body, g.tail, weather(new THREE.MeshPhysicalMaterial({ color: '#7d060a', roughness: 0.14, clearcoat: 1, emissive: '#ff1208', emissiveIntensity: 0.12, envMapIntensity: 1.3 }), wear)).userData.keep = true;
  const lamps = part({ color: '#ff2a1c', emissive: '#ff1a0c', emissiveIntensity: 0.8, roughness: 0.3 });
  add(body, g.tailRings, lamps).userData.keep = true;
  add(body, g.hook, std({ color: '#d92a1c', roughness: 0.5 }));
  add(body, g.plate, trim);
  const plate = add(body, new THREE.PlaneGeometry(0.44, 0.1), std({ map: plateArt(l), roughness: 0.4 }));
  plate.position.set(0, 0.8, -2.1065); plate.rotation.y = Math.PI;

  root.add(contactShadow());

  const rim = std({ color: l.rim, metalness: 0.9, roughness: 0.34, side: THREE.DoubleSide });
  const tire = std({ color: '#1b1a19', roughness: 0.95, bumpMap: M.tread, bumpScale: 6 });
  const steel = std({ color: '#8d9298', metalness: 1, roughness: 0.46 }), red = std({ color: '#c3151b', roughness: 0.4 });
  // À haute vitesse, les rayons laissent place à un disque filé.
  const spun = std({ map: g.spun, color: l.rim, transparent: true, metalness: 0.6, roughness: 0.4, opacity: 0, depthWrite: false });
  const wheels = [[0.765, FRONT], [-0.765, FRONT], [0.765, REAR], [-0.765, REAR]].map(([x, z]) => {
    const pivot = new THREE.Group(), spin = new THREE.Group(), face = new THREE.Group();
    pivot.position.set(x, RADIUS, z); face.scale.x = Math.sign(x);
    pivot.add(spin); spin.add(face); root.add(pivot);
    add(face, g.wheel.tire, tire, true); const spokes = add(face, g.wheel.rim, rim); spokes.userData.keep = true;
    const disc = add(face, g.wheel.spun, spun); disc.userData.keep = true; disc.visible = false; add(face, g.wheel.bolts, steel);
    const cal = add(pivot, g.wheel.caliper, red); cal.scale.x = Math.sign(x);
    return { pivot, spin, spokes, disc, front: z > 0 };
  });
  return { root, body, wheels, spun, lamps, details: details.filter((m) => !m.userData.keep), radius: RADIUS, lights: { head: [0.6, 0.665, 2.12], tail: [0.62, 0.78, -2.08] } };
}
