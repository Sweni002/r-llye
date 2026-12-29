import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, tube } from './hardsurface.js';

// Maisons modélisées pièce par pièce (tuiles, planches, volets, gouttières). Chaque style renvoie { matière: géométrie }.
// UV par projection sur la face dominante : les photos PBR gardent la même échelle partout (en mètres).
function project(list, scale = 0.5) {
  const g = mergeGeometries(list.flat(Infinity).map((q) => { const n = q.index ? q.toNonIndexed() : q; for (const k of Object.keys(n.attributes)) if (!['position', 'normal'].includes(k)) n.deleteAttribute(k); n.clearGroups(); return n; }));
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
    const [u, v] = y > x && y > z ? [p.getX(i), p.getZ(i)] : x > z ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  return g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
const SIDES = [[0, 1, 0], [0, -1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]];
const onWall = (g, W, D, side, along) => { const [x, z, a] = SIDES[side]; return g.rotateY(a).translate(x * W / 2 + (x ? 0 : along * (z || 1)), 0, z * D / 2 + (z ? 0 : -along * x)); };

function opening(out, W, D, side, along, y, w, h, { shutters = true, door = false } = {}) {
  const put = (k, g) => out[k].push(onWall(g, W, D, side, along)), t = 0.09;
  put(door ? 'wood' : 'glass', box(w, h, 0.05, 0, y + h / 2, 0.0, 0.006));
  for (const s of [-1, 1]) put('trim', box(t, h + t * 2, 0.16, s * (w / 2 + t / 2), y + h / 2, 0.02, 0.012));
  put('trim', box(w + t * 2, t, 0.18, 0, y + h + t / 2, 0.02, 0.012));
  put('trim', box(w + 0.3, 0.07, door ? 0.5 : 0.24, 0, y - 0.035, 0.07, 0.012));
  if (door) {
    for (const [a, b] of [[-0.22, 0.3], [0.22, 0.3], [-0.22, 0.68], [0.22, 0.68]]) put('wood', box(w * 0.34, h * 0.28, 0.03, a * w, y + b * h + h * 0.02, 0.035, 0.01));
    put('metal', box(0.04, 0.16, 0.06, w * 0.36, y + h * 0.48, 0.05, 0.01));
  } else {
    put('trim', box(0.045, h, 0.08, 0, y + h / 2, 0.02, 0.006)); put('trim', box(w, 0.04, 0.08, 0, y + h * 0.55, 0.02, 0.006));
    if (shutters) for (const s of [-1, 1]) {
      const x = s * (w * 0.75 + t + 0.03);
      put('wood', box(w * 0.48, h + 0.06, 0.045, x, y + h / 2, 0.05, 0.01));
      for (let i = 0; i < 6; i++) put('wood', box(w * 0.4, 0.035, 0.03, x, y + h * (0.12 + i * 0.152), 0.08, 0.008));
    }
  }
}

// Toit à deux pans : rangées de tuiles (ou bardeaux) qui se chevauchent, faîtière, rives et gouttières.
function gable(out, W, D, eave, rise, { over = 0.55, rows = 9, cols = 14, thick = 0.07, key = 'roof' } = {}) {
  const run = D / 2 + over, slope = Math.hypot(run, rise * (run / (D / 2))), pitch = Math.atan2(rise, D / 2), L = W + over * 2, top = eave + rise;
  for (const s of [-1, 1]) {
    const lay = (g) => g.rotateX(s * pitch).translate(0, top, 0);
    // Un plan sous les tuiles, puis chaque rangée légèrement relevée.
    out.wood.push(lay(box(L, 0.08, slope, 0, -0.05, s * slope / 2, 0.01)));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const w = L / cols, d = slope / rows, j = Math.sin(r * 12.9 + c * 78.2) * 0.5;
      const tile = new THREE.CylinderGeometry(w * 0.56, w * 0.56, d * 1.16, 5, 1, true, -1.05, 2.1).rotateX(Math.PI / 2).scale(1, 0.55, 1);
      out[key].push(lay(tile.rotateX(s * 0.05).translate(-L / 2 + (c + 0.5) * w, thick * 0.3 - w * 0.03 + j * 0.012, s * (r + 0.5) * d)));
    }
    out.metal.push(tube([-L / 2, eave - (over * rise) / (D / 2) - 0.02, s * (run + 0.05)], [L / 2, eave - (over * rise) / (D / 2) - 0.02, s * (run + 0.05)], 0.06, 7), tube([L / 2 - over, 0.1, s * (D / 2 + 0.07)], [L / 2 - over, eave - 0.1, s * (D / 2 + 0.07)], 0.04, 6));
    for (const e of [-1, 1]) out.trim.push(lay(box(0.09, 0.2, slope, e * (L / 2), -0.03, s * slope / 2, 0.012)));
  }
  out[key].push(new THREE.CylinderGeometry(0.13, 0.13, L + 0.06, 8).rotateZ(Math.PI / 2).translate(0, top + 0.03, 0));
  // Pignons.
  for (const e of [-1, 1]) {
    const t = new THREE.Shape(); t.moveTo(-D / 2, 0); t.lineTo(D / 2, 0); t.lineTo(0, rise); t.closePath();
    out.wall.push(new THREE.ExtrudeGeometry(t, { depth: 0.2, bevelEnabled: false }).translate(0, 0, -0.1).rotateY(Math.PI / 2).translate(e * (W / 2 - 0.1), eave - 0.01, 0));
  }
}
const chimney = (out, x, z, base, h) => { out.stone.push(box(0.62, h, 0.52, x, base + h / 2, z, 0.02), box(0.78, 0.12, 0.68, x, base + h, z, 0.02)); for (const s of [-0.14, 0.14]) out.roof.push(new THREE.CylinderGeometry(0.09, 0.11, 0.3, 8).translate(x + s, base + h + 0.2, z)); };
const fresh = () => ({ wall: [], roof: [], wood: [], trim: [], glass: [], stone: [], metal: [] });
const steps = (out, W, D, side, along) => { for (let i = 0; i < 3; i++) out.stone.push(onWall(box(1.5, 0.16, 0.34 * (3 - i), 0, 0.08 + i * 0.16, 0.17 * (3 - i), 0.02), W, D, side, along)); };

const STYLES = {
  // Maison de campagne : crépi, soubassement en pierre, toit de tuiles.
  campagne(v) {
    const o = fresh(), W = v ? 9.4 : 7.6, D = v ? 6.4 : 6, two = !v, eave = two ? 5.1 : 3.1;
    o.wall.push(box(W, eave, D, 0, eave / 2, 0, 0.03)); o.stone.push(box(W + 0.14, 1.9, D + 0.14, 0, -0.45, 0, 0.03));
    for (const x of [-1, 1]) for (const z of [-1, 1]) for (let i = 0; i < Math.floor(eave / 0.42); i++) o.stone.push(box(i % 2 ? 0.5 : 0.34, 0.36, i % 2 ? 0.34 : 0.5, x * (W / 2 - 0.12), 0.72 + i * 0.42, z * (D / 2 - 0.12), 0.03));
    gable(o, W, D, eave, 2.1);
    opening(o, W, D, 0, v ? -2.4 : 0, 0.5, 1.05, 2.1, { door: true }); steps(o, W, D, 0, v ? -2.4 : 0);
    for (const x of v ? [0.2, 2.9] : [-2.3, 2.3]) opening(o, W, D, 0, x, 1.1, 1, 1.25);
    for (const x of [-2.4, 0, 2.4]) opening(o, W, D, 1, x, 1.1, 0.95, 1.2);
    for (const s of [2, 3]) opening(o, W, D, s, 0, 1.1, 0.95, 1.2);
    if (two) for (const s of [0, 1]) for (const x of [-2.3, 0, 2.3]) opening(o, W, D, s, x, 3.35, 0.9, 1.15);
    // Marquise au-dessus de la porte.
    const p = v ? -2.4 : 0; o.wood.push(box(1.9, 0.07, 1, p, 2.92, D / 2 + 0.5, 0.012)); for (const s of [-1, 1]) o.wood.push(tube([p + s * 0.8, 2.3, D / 2], [p + s * 0.8, 2.88, D / 2 + 0.8], 0.04, 6));
    chimney(o, W * 0.28, -0.9, eave + 1.1, 1.6);
    if (v) { o.wall.push(box(3.2, 2.5, 4.4, -W / 2 - 1.5, 1.25, -0.4, 0.03)); o.wood.push(box(3.7, 0.12, 5, -W / 2 - 1.55, 2.62, -0.4, 0.02), box(2.3, 2, 0.08, -W / 2 - 1.5, 1.05, 1.82, 0.01)); for (let i = 0; i < 9; i++) o.wood.push(box(0.2, 1.9, 0.05, -W / 2 - 2.5 + i * 0.25, 1.03, 1.88, 0.01)); }
    return o;
  },
  // Chalet : rondins, balcon, grand toit.
  chalet(v) {
    const o = fresh(), W = v ? 8.6 : 7.4, D = v ? 7.2 : 6.6, eave = v ? 4.4 : 3.2;
    o.stone.push(box(W + 0.1, 2.6, D + 0.1, 0, -0.1, 0, 0.03)); o.wall.push(box(W - 0.2, eave - 1, D - 0.2, 0, eave / 2 + 0.6, 0, 0.02));
    for (let i = 0; i < Math.floor((eave - 1.2) / 0.27); i++) { const y = 1.36 + i * 0.27; for (const z of [-1, 1]) o.wood.push(tube([-W / 2 - 0.28, y, z * D / 2], [W / 2 + 0.28, y, z * D / 2], 0.15, 8)); for (const x of [-1, 1]) o.wood.push(tube([x * W / 2, y + 0.13, -D / 2 - 0.28], [x * W / 2, y + 0.13, D / 2 + 0.28], 0.15, 8)); }
    gable(o, W, D, eave, 2.7, { over: 1, rows: 10, cols: 16 });
    opening(o, W + 0.24, D + 0.24, 2, -1.6, 0.1, 1.05, 2.05, { door: true }); opening(o, W + 0.24, D + 0.24, 2, 1.2, 1.5, 1.3, 1.1); opening(o, W + 0.24, D + 0.24, 3, 0, 1.6, 1.2, 1.1);
    for (const x of [-2, 2]) { opening(o, W, D + 0.3, 0, x, 1.6, 1, 1.1); opening(o, W, D + 0.3, 1, x, 1.6, 1, 1.1); }
    // Balcon en bois sur le pignon.
    const y = eave - 0.35, bx = W / 2; o.wood.push(box(1.3, 0.1, D - 0.6, bx + 0.7, y, 0, 0.015), box(0.09, 0.09, D - 0.6, bx + 1.3, y + 0.95, 0, 0.015));
    for (let i = 0; i <= 16; i++) o.wood.push(box(0.05, 0.9, 0.1, bx + 1.3, y + 0.48, -(D - 0.7) / 2 + (i * (D - 0.7)) / 16, 0.01)); for (const z of [-1, 0, 1]) o.wood.push(tube([bx + 0.05, y - 0.8, z * (D / 2 - 0.5)], [bx + 1.2, y - 0.05, z * (D / 2 - 0.5)], 0.07, 6));
    chimney(o, -W * 0.22, 1, eave + 1.2, 2.1);
    return o;
  },
  // Maison en terre du désert : toit-terrasse, poutres apparentes, auvent.
  adobe(v) {
    const o = fresh(), W = v ? 8.8 : 7, D = 6, H = 3.3;
    o.wall.push(box(W, H + 1.6, D, 0, H / 2 - 0.4, 0, 0.16), box(W * 0.46, 2.3, D * 0.7, W * 0.2, H + 1, -0.5, 0.14));
    for (const [w, d, y, x, z] of [[W, D, H + 0.42, 0, 0], [W * 0.46, D * 0.7, H + 2.2, W * 0.2, -0.5]]) for (const s of [-1, 1]) o.wall.push(box(w, 0.5, 0.26, x, y, z + s * (d / 2 - 0.13), 0.1), box(0.26, 0.5, d, x + s * (w / 2 - 0.13), y, z, 0.1));
    for (let i = 0; i < 9; i++) o.wood.push(tube([-W / 2 + 0.5 + i * ((W - 1) / 8), H - 0.25, -D / 2 - 0.45], [-W / 2 + 0.5 + i * ((W - 1) / 8), H - 0.25, D / 2 + 0.45], 0.085, 7));
    opening(o, W, D, 0, -1.4, 0.05, 1.1, 2.15, { door: true, shutters: false }); for (const x of [0.6, 2.4]) opening(o, W, D, 0, x, 1.2, 0.8, 0.95, { shutters: false });
    for (const s of [1, 2, 3]) opening(o, W, D, s, 0.4, 1.3, 0.8, 0.9, { shutters: false });
    for (const x of [-3, 0.2]) o.wood.push(tube([x, 0, D / 2 + 2.2], [x, 2.6, D / 2 + 2.2], 0.09, 8)); o.wood.push(tube([-3.4, 2.62, D / 2 + 2.2], [0.6, 2.62, D / 2 + 2.2], 0.1, 7)); for (let i = 0; i < 15; i++) o.wood.push(tube([-3.3 + i * 0.27, 2.75, D / 2], [-3.3 + i * 0.27, 2.68, D / 2 + 2.5], 0.035, 5));
    o.roof.push(new THREE.CylinderGeometry(0.26, 0.2, 0.6, 14).translate(-W / 2 + 0.2, 0.3, D / 2 + 0.6), new THREE.CylinderGeometry(0.2, 0.15, 0.45, 14).translate(-W / 2 + 0.8, 0.22, D / 2 + 0.75));
    return o;
  },
  // Case : pilotis, planches, toit de chaume à quatre pans.
  case(v) {
    const o = fresh(), W = v ? 7 : 5.6, D = 5, base = 0.9, H = 2.6;
    for (const x of [-1, 0, 1]) for (const z of [-1, 0, 1]) o.wood.push(tube([x * (W / 2 - 0.2), -1, z * (D / 2 - 0.2)], [x * (W / 2 - 0.2), base, z * (D / 2 - 0.2)], 0.12, 8));
    o.wood.push(box(W + 1.8, 0.14, D + 2, 0, base, 0.4, 0.02)); o.wall.push(box(W - 0.1, H, D - 0.1, 0, base + H / 2, 0, 0.02));
    const n = 20; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { o.wood.push(box(W / n - 0.03, H, 0.05, -W / 2 + ((i + 0.5) * W) / n, base + H / 2, s * D / 2, 0.01)); o.wood.push(box(0.05, H, D / n - 0.03, s * W / 2, base + H / 2, -D / 2 + ((i + 0.5) * D) / n, 0.01)); }
    for (let k = 0; k < 6; k++) { const t = k / 6, r = 1 - t * 0.86; o.roof.push(new THREE.CylinderGeometry(0.71 * r * 0.86, 0.71 * r * 1.06, 0.55, 28, 1).rotateY(Math.PI / 4).scale(W + 2.2, 1, D + 2.4).translate(0, base + H + 0.18 + k * 0.42, 0.1)); }
    opening(o, W, D, 0, 0, base + 0.1, 1, 2, { door: true }); for (const x of [-1.9, 1.9]) opening(o, W, D, 0, x, base + 0.9, 0.8, 0.9); for (const s of [1, 2, 3]) opening(o, W, D, s, 0, base + 0.9, 0.9, 0.9);
    for (let i = 0; i < 4; i++) o.wood.push(box(1.3, 0.06, 0.3, 0, base - 0.2 - i * 0.22, D / 2 + 1.55 + i * 0.28, 0.01));
    for (const x of [-1, 1]) { o.wood.push(tube([x * (W / 2 + 0.7), base, D / 2 + 1.2], [x * (W / 2 + 0.7), base + H, D / 2 + 1.2], 0.07, 7), tube([x * 0.8, base + 0.9, D / 2 + 1.25], [x * (W / 2 + 0.7), base + 0.9, D / 2 + 1.25], 0.045, 6)); for (let i = 0; i < 6; i++) { const a = x * (0.8 + (i * (W / 2 - 0.1)) / 5); o.wood.push(tube([a, base, D / 2 + 1.25], [a, base + 0.9, D / 2 + 1.25], 0.03, 5)); } }
    return o;
  },
};

const cache = new Map();
export function house(style, variant) {
  const id = style + variant;
  if (!cache.has(id)) { const o = STYLES[style](variant), g = {}; for (const k in o) if (o[k].length) g[k] = project(o[k], k === 'wood' ? 0.7 : 0.45); cache.set(id, g); }
  return cache.get(id);
}

// Clôture en bois, meule de foin et poteau électrique.
export const fence = () => project([[-1.2, 1.2].map((x) => box(0.12, 1.25, 0.12, x, 0.5, 0, 0.02)), [0.4, 0.8].map((y) => box(2.5, 0.12, 0.045, 0, y, 0.07, 0.012))], 0.7);
export const bale = () => { const g = new THREE.CylinderGeometry(0.75, 0.75, 1.25, 26, 5), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + Math.sin(i * 7.3) * 0.02; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } return project([g.rotateX(Math.PI / 2).translate(0, 0.7, 0)], 0.6); };
export const pole = () => project([tube([0, -0.5, 0], [0, 7.6, 0], 0.13, 9), box(2.1, 0.14, 0.12, 0, 7, 0.1, 0.02), tube([-0.7, 6.3, 0.05], [-0.1, 6.95, 0.08], 0.03, 5), tube([0.7, 6.3, 0.05], [0.1, 6.95, 0.08], 0.03, 5), [-0.9, 0, 0.9].map((x) => new THREE.CylinderGeometry(0.05, 0.07, 0.18, 8).translate(x, 7.16, 0.1))], 0.7);
