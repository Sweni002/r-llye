import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvas, toTexture } from './textures.js';

export const LIVERIES = [
  { base: '#1233c4', a: '#d8212b', b: '#f2f4f8', rim: '#c3c7ce', num: '7' },
  { base: '#f0ac00', a: '#1a1a1c', b: '#ffffff', rim: '#3a3c40', num: '12' },
  { base: '#c4161c', a: '#ffffff', b: '#1a1a1c', rim: '#d9ae3c', num: '3' },
  { base: '#e6e9ec', a: '#12813f', b: '#1a1a1c', rim: '#3a3c40', num: '21' },
  { base: '#0b8f9c', a: '#f0ac00', b: '#ffffff', rim: '#c3c7ce', num: '34' },
];
const FRONT = 1.32, REAR = -1.25, RADIUS = 0.34, ARCH = 0.425;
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
const TOP = profile([[-2.17, 0.85], [-2.15, 0.9], [-2.1, 0.945], [-2, 0.975], [-1.5, 1], [-0.5, 0.98], [0.9, 0.955], [1.4, 0.905], [1.8, 0.81], [2, 0.735], [2.1, 0.67], [2.16, 0.59], [2.18, 0.52]]);
const SILL = profile([[-2.17, 0.36], [-2.05, 0.28], [-1.7, 0.23], [1.7, 0.2], [2.05, 0.21], [2.18, 0.27]]);
const WIDTH = profile([[-2.17, 0.735], [-2.15, 0.78], [-2.08, 0.82], [-1.9, 0.845], [-1.2, 0.86], [0, 0.85], [1.3, 0.86], [1.7, 0.83], [1.95, 0.76], [2.1, 0.67], [2.16, 0.59], [2.18, 0.53]]);
const shoulder = (z) => TOP(z) - 0.17 * smoothstep(TOP(z), 0.45, 0.85) - 0.02;

function sideX(z, y) {
  const v = (y - 0.58) / 0.42;
  let x = WIDTH(z) * (1 - 0.055 * v * v);
  // Arête de caractère sous les vitres et creux dans les portes.
  x += 0.012 * Math.exp(-(((y - 0.76) / 0.035) ** 2)) - 0.016 * Math.exp(-(((y - 0.47) / 0.1) ** 2)) * smoothstep(0.95 - Math.abs(z), 0, 0.3);
  // Ailes gonflées autour des roues.
  for (const w of [FRONT, REAR]) x += 0.085 * (1 - smoothstep(Math.hypot(z - w, (y - RADIUS) * 0.95), 0.44, 0.74));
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

function bodyShell() {
  const extra = [-2.165, -2.155, -2.14, -2.12, 2.175, 2.165, 2.14, 2.12];
  for (const w of [FRONT, REAR]) for (let i = 0; i <= 16; i++) extra.push(w + Math.cos((i / 16) * Math.PI) * ARCH);
  for (const w of [FRONT, REAR]) extra.push(w - ARCH - 0.004, w + ARCH + 0.004);
  const s = skin(stations(-2.17, 2.18, 0.055, extra), (z) => {
    const low = lowerEdge(z), ys = Math.max(shoulder(z), low + 0.02);
    return halfSection(low, ys, Math.max(TOP(z), ys + 0.01), (y) => sideX(z, y), 12, 14, 4.4);
  }, 12, BODY_UV, BODY_TOP_UV);
  // Bouchons avant et arrière.
  const cap = (row, dir) => {
    const pos = [], uv = [], idx = [], cy = (row[0][1] + row[26][1]) / 2, z = row[0][2];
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

const ROOF = profile([[-1.66, 0.89], [-1.46, 0.95], [-1.34, 1.02], [-0.98, 1.31], [-0.8, 1.39], [-0.35, 1.445], [0.05, 1.435], [0.27, 1.385], [0.62, 1.18], [1.02, 0.91]]);
const CAB_W = profile([[-1.66, 0.6], [-1.45, 0.7], [-1, 0.755], [0.4, 0.765], [0.8, 0.735], [1.02, 0.69]]);
function cabinShell() {
  return skin(stations(-1.66, 1.02, 0.05), (z) => {
    const top = ROOF(z), low = 0.88, ys = Math.max(low + 0.01, top - 0.085);
    return halfSection(low, ys, top, (y) => CAB_W(z) - 0.17 * clamp((y - low) / 0.56, 0, 1) ** 1.25, 8, 14, 3.4);
  }, 8, CAB_UV, CAB_TOP_UV);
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
  poly(g, [p(0.78, 0.95), p(0.84, 0.6), p(0.8, 0.27), p(-0.36, 0.27), p(-0.36, 0.98)], false); g.stroke();
  poly(g, [p(-0.36, 0.27), p(-0.78, 0.29), p(-0.84, 0.5), p(-1.1, 0.8), p(-1.12, 0.98)], false); g.stroke();
  poly(g, [p(-1.95, 0.94), p(-1.93, 0.6), p(-1.75, 0.54), p(-1.7, 0.2)], false); g.stroke();
  poly(g, [p(1.98, 0.7), p(1.8, 0.52), p(1.77, 0.2)], false); g.stroke();
  g.beginPath(); g.arc(...p(-1.58, 0.82), 26, 0, 7); g.stroke();
  // Poignées encastrées et sortie d'air derrière la roue avant.
  g.fillStyle = '#444'; for (const z of [-0.2, -0.95]) g.fillRect(X(2048, z) - 34, Y(512, 0.8) - 9, 68, 18);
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
  poly(g, [[x(-0.7), y(0.95)], [x(-0.62), y(1.95)], [x(0.62), y(1.95)], [x(0.7), y(0.95)]]); g.stroke();
  poly(g, [[x(-0.64), y(-1.55)], [x(-0.66), y(-2.13)], [x(0.66), y(-2.13)], [x(0.64), y(-1.55)]]); g.stroke();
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
      pane([p(0.62, 0.97), p(0.17, 1.27), p(-0.02, 1.315), p(-0.36, 1.325), p(-0.36, 0.97)]);
      pane([p(-0.46, 0.97), p(-0.46, 1.32), p(-0.76, 1.285), p(-0.88, 1.22), p(-1.13, 0.98)]);
    } else {
      const p = (x, z) => [(x / 1.6 + 0.5) * w, (1 - zf(z)) * h];
      pane([p(-0.62, 0.93), p(0.62, 0.93), p(0.475, 0.3), p(-0.475, 0.3)]);
      pane([p(-0.57, -1.36), p(0.57, -1.36), p(0.47, -0.92), p(-0.47, -0.92)]);
      if (l) {
        g.fillStyle = l.a; g.fillRect(...p(-0.5, 0.37), 1 * w / 1.6, 26);
        g.fillStyle = '#fff'; g.font = 'italic 900 26px Arial, sans-serif'; g.textAlign = 'center'; g.save(); g.translate(...p(0, 0.33)); g.scale(-1, -1); g.fillText('RALLYE', 0, 6); g.restore();
        g.strokeStyle = 'rgba(190,120,60,.35)'; g.lineWidth = 2;
        for (let i = 0; i < 8; i++) { poly(g, [p(-0.48, -1.31 + i * 0.048), p(0.48, -1.31 + i * 0.048)], false); g.stroke(); }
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

function wellGeometry() {
  // Passages de roue : voûte et fond sombres.
  const pos = [];
  for (const w of [FRONT, REAR]) for (const s of [-1, 1]) for (let i = 0; i < 20; i++) {
    const p = (k, x) => { const a = -0.25 + ((Math.PI + 0.5) * k) / 20; return [s * x, RADIUS + Math.sin(a) * (ARCH + 0.012), w + Math.cos(a) * (ARCH + 0.012)]; };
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
  const lathe = (pts, seg = 44) => new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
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
    caliper: rbox(0.07, 0.15, 0.075, 0.015, 0.03, -0.14, 0.015),
  };
}

let shared;
function parts() {
  if (shared) return shared;
  const headPos = (s) => [s * 0.53, 0.635, 2.02];
  shared = {
    body: bodyShell(), cabin: cabinShell(), well: wellGeometry(), wheel: wheelParts(),
    paint: merge([
      wing(),
      // Prise d'air de toit et rétroviseurs.
      rbox(0.36, 0.085, 0.34, 0, 1.465, -0.02, 0.035, 0.06),
      both((s) => [new THREE.SphereGeometry(1, 20, 14).scale(0.1, 0.066, 0.06).translate(s * 0.9, 1.04, 0.6)]),
      // Boucliers rapportés.
      rbox(1.64, 0.2, 0.2, 0, 0.47, -2.115, 0.09),
      rbox(0.98, 0.075, 0.1, 0, 0.475, 2.165, 0.035),
      both((s) => [rbox(0.05, 0.024, 0.13, s * 0.862, 0.805, -0.2, 0.01), rbox(0.05, 0.024, 0.13, s * 0.862, 0.81, -0.95, 0.01)]),
    ]),
    trim: merge([
      archLips(),
      rbox(1.02, 0.5, 3.5, 0, 0.47, 0, 0.02), rbox(1.6, 0.05, 1.7, 0, 0.225, 0.03, 0.02),
      both((s) => [rbox(0.09, 0.1, 1.68, s * 0.845, 0.225, 0.035, 0.04)]),
      // Avant : calandre, prise d'air, lame.
      rbox(0.78, 0.13, 0.08, 0, 0.585, 2.13, 0.03), rbox(0.86, 0.17, 0.08, 0, 0.335, 2.165, 0.03), both((s) => [rbox(0.2, 0.15, 0.08, s * 0.56, 0.35, 2.09, 0.03, 0, s * 0.4)]),
      rbox(1.34, 0.022, 0.26, 0, 0.19, 2.1, 0.01),
      // Arrière : bandeau, diffuseur, supports d'aileron, bavettes.
      rbox(0.8, 0.16, 0.05, 0, 0.745, -2.165, 0.03), rbox(1.36, 0.16, 0.12, 0, 0.31, -2.13, 0.03),
      [-0.4, -0.2, 0, 0.2, 0.4].map((x) => rbox(0.014, 0.13, 0.26, x, 0.24, -2.1, 0.005)),
      both((s) => [rbox(0.03, 0.42, 0.13, s * 0.42, 1.17, -1.86, 0.012, 0.2)]),
      rbox(0.3, 0.055, 0.03, 0, 1.468, 0.155, 0.015),
      both((s) => [rbox(0.09, 0.02, 0.03, s * 0.82, 1.01, 0.62, 0.008)]),
      new THREE.CylinderGeometry(0.004, 0.006, 0.55, 6).rotateX(-0.35).translate(0.25, 1.68, -0.75),
      // Boîtiers des phares.
      both((s) => [rbox(0.36, 0.15, 0.1, ...headPos(s), 0.04, -0.28, s * 0.42)]),
    ]),
    flaps: merge([both((s) => [rbox(0.27, 0.27, 0.014, s * 0.78, 0.19, -1.74, 0.005, 0.12), rbox(0.25, 0.22, 0.014, s * 0.79, 0.19, 0.83, 0.005, 0.12)])]),
    chrome: merge([
      both((s) => [-0.075, 0.075].map((o) => new THREE.SphereGeometry(0.056, 20, 12).scale(1, 1, 0.55).translate(s * 0.53 + o * 0.92, 0.638, 2.058 - s * o * 0.42))),
      new THREE.TorusGeometry(0.056, 0.011, 10, 28).translate(-0.52, 0.27, -2.27), disc(0.056, 0.056, 0.2, -0.52, 0.27, -2.17),
      [0, 1, 2].map((i) => rbox(0.72, 0.009, 0.02, 0, 0.55 + i * 0.034, 2.175, 0.004)),
    ]),
    bore: merge([disc(0.048, 0.048, 0.01, -0.52, 0.27, -2.272)]),
    lampsOn: merge([
      both((s) => [-0.075, 0.075].map((o) => new THREE.SphereGeometry(0.03, 14, 10).scale(1, 1, 0.6).translate(s * 0.53 + o * 0.92, 0.638, 2.084 - s * o * 0.42))),
      // Rampe de quatre projecteurs de rallye.
      [-0.33, -0.11, 0.11, 0.33].map((x) => disc(0.078, 0.078, 0.01, x, 0.83, 2.0)),
    ]),
    pods: merge([[-0.33, -0.11, 0.11, 0.33].map((x) => [
      new THREE.SphereGeometry(0.088, 20, 12, 0, 6.3, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 0.8).translate(x, 0.83, 1.99), rbox(0.02, 0.1, 0.02, x, 0.75, 1.95, 0.005)]), rbox(0.9, 0.018, 0.018, 0, 0.745, 1.98, 0.006)]),
    lens: merge([both((s) => [new THREE.SphereGeometry(1, 24, 14).scale(0.18, 0.072, 0.07).rotateX(-0.28).rotateY(s * 0.42).translate(s * 0.53, 0.638, 2.035)])]),
    tail: merge([both((s) => [rbox(0.33, 0.17, 0.09, s * 0.575, 0.745, -2.14, 0.045, 0, s * -0.12)])]),
    tailRings: merge([both((s) => [-0.075, 0.075].map((o) => new THREE.TorusGeometry(0.052, 0.012, 8, 28).translate(s * 0.575 + o, 0.745, -2.19 + s * o * 0.12)))]),
    plate: rbox(0.46, 0.11, 0.015, 0, 0.485, -2.215, 0.005),
    hook: merge([new THREE.TorusGeometry(0.035, 0.01, 8, 20).rotateY(Math.PI / 2).translate(0.42, 0.33, -2.22), new THREE.TorusGeometry(0.035, 0.01, 8, 20).rotateY(Math.PI / 2).translate(-0.34, 0.27, 2.23)]),
  };
  const tread = bump(1024, 256, (g) => {
    g.lineWidth = 7;
    for (let i = 0; i < 64; i++) for (const s of [0, 1]) { const x = i * 16 + s * 8; poly(g, [[x, s ? 128 : 92], [x + 10, s ? 172 : 128]], false); g.stroke(); }
    g.fillRect(0, 124, 1024, 7);
    g.fillStyle = '#ccc'; g.font = '900 20px Arial'; for (let i = 0; i < 4; i++) g.fillText('RALLYE', i * 256 + 40, 214);
  });
  shared.maps = { side: sideBump(), top: topBump(), cabSide: cabinArt('side'), cabTop: cabinArt('top'), tread };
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

export function createCar(index) {
  const l = LIVERIES[index], g = parts(), M = g.maps;
  // Pièces fines : masquées quand la voiture est loin de la caméra.
  const details = [];
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const paint = (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.36, metalness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.25, ...o });
  const std = (o) => new THREE.MeshStandardMaterial(o);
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
  const trim = std({ color: '#121316', roughness: 0.62 });
  add(body, g.trim, trim).userData.keep = true; add(body, g.pods, trim);
  add(root, g.well, std({ color: '#08090a', roughness: 1, side: THREE.DoubleSide, envMapIntensity: 0.2 }));
  add(body, g.flaps, std({ color: l.a, roughness: 0.7 }));
  const chrome = std({ color: '#d5d9de', metalness: 1, roughness: 0.16 });
  add(body, g.chrome, chrome); add(body, g.bore, std({ color: '#050505', roughness: 1 }));
  add(body, g.lampsOn, std({ color: '#fff', emissive: '#fff3da', emissiveIntensity: 1.3 }));
  add(body, g.lens, new THREE.MeshPhysicalMaterial({ color: '#dfe8ee', transparent: true, opacity: 0.22, roughness: 0.03, clearcoat: 1, envMapIntensity: 1.8, depthWrite: false }));
  add(body, g.tail, new THREE.MeshPhysicalMaterial({ color: '#7d060a', roughness: 0.12, clearcoat: 1, emissive: '#ff1208', emissiveIntensity: 0.12, envMapIntensity: 1.4 })).userData.keep = true;
  const lamps = std({ color: '#ff2a1c', emissive: '#ff1a0c', emissiveIntensity: 0.8, roughness: 0.3 });
  add(body, g.tailRings, lamps).userData.keep = true;
  add(body, g.hook, std({ color: '#d92a1c', roughness: 0.5 }));
  add(body, g.plate, trim);
  const plate = add(body, new THREE.PlaneGeometry(0.44, 0.1), std({ map: plateArt(l), roughness: 0.4 }));
  plate.position.set(0, 0.485, -2.2235); plate.rotation.y = Math.PI;

  const ao = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 5.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: g.shadow, transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  ao.position.y = 0.02; ao.renderOrder = -1;
  root.add(ao);

  const rim = std({ color: l.rim, metalness: 0.85, roughness: 0.24, side: THREE.DoubleSide });
  const tire = std({ color: '#1b1a19', roughness: 0.92, bumpMap: M.tread, bumpScale: 6 });
  const steel = std({ color: '#8d9298', metalness: 0.9, roughness: 0.38 }), red = std({ color: '#c3151b', roughness: 0.4 });
  const wheels = [[0.79, FRONT], [-0.79, FRONT], [0.79, REAR], [-0.79, REAR]].map(([x, z]) => {
    const pivot = new THREE.Group(), spin = new THREE.Group(), face = new THREE.Group();
    pivot.position.set(x, RADIUS, z); face.scale.x = Math.sign(x);
    pivot.add(spin); spin.add(face); root.add(pivot);
    add(face, g.wheel.tire, tire, true); add(face, g.wheel.rim, rim).userData.keep = true; add(face, g.wheel.bolts, steel);
    const cal = add(pivot, g.wheel.caliper, red); cal.scale.x = Math.sign(x);
    return { pivot, spin, front: z > 0 };
  });
  return { root, body, wheels, lamps, details: details.filter((m) => !m.userData.keep), spin: 0, pitch: 0, roll: 0 };
}
