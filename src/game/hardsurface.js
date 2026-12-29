import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Pièces mécaniques : arêtes chanfreinées, tubes, boulons, treillis.
const clean = (g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal'].includes(k)) n.deleteAttribute(k); n.clearGroups(); return n; };
export const merge = (...list) => mergeGeometries(list.flat(Infinity).map(clean));
export const box = (w, h, d, x = 0, y = 0, z = 0, bevel = 0.012) => new RoundedBoxGeometry(w, h, d, 1, Math.min(bevel, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);
export function tube(a, b, r, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
  g.lookAt(B.clone().sub(A));
  return g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}
export const bolt = (x, y, z, r = 0.018, axis = 'z') => {
  const g = new THREE.CylinderGeometry(r, r * 1.08, r * 0.9, 6);
  if (axis === 'z') g.rotateX(Math.PI / 2); if (axis === 'x') g.rotateZ(Math.PI / 2);
  return g.translate(x, y, z);
};

// Poutre treillis carrée entre deux points de l'axe Y, ou couchée avec `flat`.
export function truss(height, w = 0.42, flat = false) {
  const h = w / 2, parts = [], n = Math.max(1, Math.round(height / (w * 1.25))), s = height / n;
  for (const x of [-h, h]) for (const z of [-h, h]) parts.push(tube([x, 0, z], [x, height, z], 0.032));
  for (let i = 0; i < n; i++) {
    const a = i * s, b = a + s, up = i % 2 ? [b, a] : [a, b];
    for (const k of [-h, h]) {
      parts.push(tube([-h, up[0], k], [h, up[1], k], 0.014, 6), tube([k, up[0], -h], [k, up[1], h], 0.014, 6));
      parts.push(tube([-h, a, k], [h, a, k], 0.014, 6), tube([k, a, -h], [k, a, h], 0.014, 6));
    }
  }
  const g = merge(parts);
  return flat ? g.rotateZ(-Math.PI / 2) : g;
}

export function gantryParts(half) {
  const x = half + 1.7, top = 6.1, wide = x * 2;
  const steel = [], dark = [], lamps = [];
  for (const s of [-1, 1]) {
    steel.push(truss(top + 0.9, 0.46).translate(s * x, -0.4, 0), box(1.05, 0.06, 1.05, s * x, 0.05, 0));
    for (const a of [-0.42, 0.42]) for (const b of [-0.42, 0.42]) steel.push(bolt(s * x + a, 0.1, b, 0.035, 'y'));
    dark.push(box(0.72, 0.5, 0.72, s * x, 0.32, 0.9, 0.04), box(0.72, 0.5, 0.72, s * x, 0.32, -0.9, 0.04));
    // Haubans et coffret électrique.
    steel.push(tube([s * x, top, 0.2], [s * (x + 1.7), 0, 1.9], 0.012, 5), tube([s * x, top, -0.2], [s * (x + 1.7), 0, -1.9], 0.012, 5));
    dark.push(box(0.36, 0.5, 0.2, s * x, 1.45, -0.34, 0.02)); steel.push(box(0.05, 0.1, 0.03, s * x + 0.1, 1.45, -0.455, 0.008));
  }
  steel.push(truss(wide, 0.46, true).translate(-x, top, 0));
  // Cadre du panneau et barrettes de fixation.
  for (const y of [-0.79, 0.79]) steel.push(box(half * 2 + 3.1, 0.07, 0.16, 0, 5.05 + y, -0.02), box(half * 2 + 3.1, 0.03, 0.2, 0, 5.05 + y * 1.03, -0.02));
  for (let i = -3; i <= 3; i++) { const px = (i / 3) * (half + 1.4); steel.push(box(0.06, 1.6, 0.05, px, 5.05, 0), tube([px, 5.8, 0], [px, 6.1, 0], 0.02)); }
  // Projecteurs et rampe de feux de départ.
  for (let i = -2; i <= 2; i++) {
    const px = i * half * 0.42;
    dark.push(box(0.42, 0.3, 0.2, px, 6.62, -0.36, 0.03), box(0.03, 0.22, 0.03, px - 0.2, 6.48, -0.3), box(0.03, 0.22, 0.03, px + 0.2, 6.48, -0.3));
    for (let k = 0; k < 4; k++) dark.push(box(0.38, 0.012, 0.09, px, 6.52 + k * 0.066, -0.22, 0.004));
    lamps.push(box(0.36, 0.24, 0.02, px, 6.62, -0.47, 0.01));
  }
  return { steel: merge(steel), dark: merge(dark), lamps: merge(lamps) };
}

// Support de glissière : profil en H, entretoise, boulons et catadioptre.
export function railPost() {
  return {
    steel: merge(box(0.012, 0.95, 0.12, -0.04, 0.36, 0, 0.003), box(0.012, 0.95, 0.12, 0.04, 0.36, 0, 0.003), box(0.08, 0.95, 0.01, 0, 0.36, 0, 0.003),
      box(0.13, 0.26, 0.1, 0, 0.6, 0, 0.01), bolt(0, 0.68, 0.055, 0.016), bolt(0, 0.52, 0.055, 0.016), box(0.16, 0.015, 0.16, 0, 0.845, 0, 0.004)),
    reflector: merge(box(0.05, 0.09, 0.02, 0, 0.92, -0.05, 0.006)),
  };
}

export function jersey(length = 3) {
  const s = new THREE.Shape();
  [[-0.3, 0], [-0.3, 0.09], [-0.19, 0.28], [-0.1, 0.78], [-0.07, 0.81], [0.07, 0.81], [0.1, 0.78], [0.19, 0.28], [0.3, 0.09], [0.3, 0]].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: length - 0.1, bevelSize: 0.012, bevelThickness: 0.03, bevelSegments: 1 }).translate(0, 0.012, -length / 2 + 0.05);
  return {
    concrete: g,
    steel: merge([-1, 1].map((e) => [tube([0, 0.25, e * length / 2], [0, 0.65, e * length / 2], 0.02), box(0.05, 0.03, 0.12, 0, 0.3, e * (length / 2 - 0.02), 0.004), box(0.05, 0.03, 0.12, 0, 0.6, e * (length / 2 - 0.02), 0.004)]),
      [-0.8, 0.8].map((z) => new THREE.TorusGeometry(0.05, 0.012, 6, 12).rotateY(Math.PI / 2).translate(0, 0.83, z))),
  };
}

// Cabine de chronométrage : conteneur nervuré, porte, baie vitrée, climatiseur, échelle, antenne.
export function booth() {
  const L = 5.2, W = 2.3, H = 2.5, shell = [], frame = [], glass = [], dark = [];
  shell.push(box(L - 0.12, H - 0.16, W - 0.12, 0, H / 2 + 0.15, 0, 0.01));
  for (let i = 0; i < 25; i++) {
    const x = -L / 2 + 0.2 + i * 0.2;
    shell.push(box(0.1, H - 0.34, 0.05, x, H / 2 + 0.15, -W / 2 + 0.05, 0.02));
    if (Math.abs(x + 0.55) > 1.15 && Math.abs(x - 1.75) > 0.55) shell.push(box(0.1, H - 0.34, 0.05, x, H / 2 + 0.15, W / 2 - 0.05, 0.02));
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    frame.push(box(0.13, H, 0.13, x * (L / 2 - 0.06), H / 2 + 0.15, z * (W / 2 - 0.06)));
    for (const y of [0.2, H + 0.1]) frame.push(box(0.19, 0.13, 0.17, x * (L / 2 - 0.08), y, z * (W / 2 - 0.07), 0.015));
  }
  for (const y of [0.18, H + 0.12]) { for (const z of [-1, 1]) frame.push(box(L, 0.12, 0.11, 0, y, z * (W / 2 - 0.05))); for (const x of [-1, 1]) frame.push(box(0.11, 0.12, W, x * (L / 2 - 0.05), y, 0)); }
  const f = W / 2;
  glass.push(box(1.9, 0.95, 0.03, -0.55, 1.75, f, 0.005));
  frame.push(box(2.06, 0.08, 0.1, -0.55, 2.26, f + 0.01), box(2.06, 0.08, 0.14, -0.55, 1.24, f + 0.02), box(0.08, 1.02, 0.1, -1.54, 1.75, f + 0.01), box(0.08, 1.02, 0.1, 0.44, 1.75, f + 0.01), box(0.05, 0.95, 0.07, -0.55, 1.75, f + 0.01));
  frame.push(box(0.95, 2.06, 0.05, 1.75, 1.25, f, 0.02)); dark.push(box(0.8, 0.02, 0.06, 1.75, 0.98, f + 0.01, 0.004), box(0.04, 0.2, 0.07, 1.4, 1.2, f + 0.04), box(0.6, 0.5, 0.02, 1.75, 1.85, f + 0.026, 0.01));
  for (const y of [0.5, 1.25, 2]) frame.push(box(0.05, 0.12, 0.05, 2.2, y, f + 0.03, 0.008));
  for (const y of [0.1, 0.3]) dark.push(box(1, 0.05, 0.3, 1.75, y - 0.02, f + 0.4 - y * 0.6, 0.01));
  // Auvent, climatiseur et toiture équipée.
  frame.push(box(2.2, 0.03, 0.8, -0.55, 2.52, f + 0.36, 0.008), tube([-1.5, 2.3, f], [-1.5, 2.5, f + 0.7], 0.015), tube([0.4, 2.3, f], [0.4, 2.5, f + 0.7], 0.015));
  frame.push(box(0.36, 0.62, 0.85, L / 2 + 0.17, 1.7, 0, 0.03)); dark.push(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 20).rotateZ(Math.PI / 2).translate(L / 2 + 0.36, 1.7, 0));
  for (let i = -3; i <= 3; i++) frame.push(box(0.012, 0.5, 0.014, L / 2 + 0.38, 1.7, i * 0.065, 0.003));
  for (const z of [-0.9, 0.9]) frame.push(tube([-2.4, 3.15, z], [2.4, 3.15, z], 0.018), ...[-2.4, 0, 2.4].map((x) => tube([x, 2.65, z], [x, 3.15, z], 0.018)));
  frame.push(tube([-1.9, 2.6, 0], [-1.9, 5.4, 0], 0.03), tube([-2.3, 4.8, 0], [-1.5, 4.8, 0], 0.012), tube([-2.2, 5.1, 0], [-1.6, 5.1, 0], 0.012));
  dark.push(new THREE.SphereGeometry(0.4, 20, 8, 0, 6.3, 0, 0.9).rotateX(1.1).translate(1.3, 3, 0));
  for (const z of [0.55, 0.85]) frame.push(tube([-L / 2 - 0.08, 0.2, z], [-L / 2 - 0.08, 2.75, z], 0.016));
  for (let i = 0; i < 8; i++) frame.push(tube([-L / 2 - 0.08, 0.4 + i * 0.3, 0.55], [-L / 2 - 0.08, 0.4 + i * 0.3, 0.85], 0.012));
  return { shell: merge(shell), frame: merge(frame), glass: merge(glass), dark: merge(dark) };
}

export function lightTower() {
  const steel = [truss(8, 0.36), box(1.5, 0.12, 1.5, 0, 0.06, 0, 0.02), box(2.1, 0.08, 0.1, 0, 8.05, 0)], dark = [box(0.85, 0.7, 0.6, 0, 0.47, 0.75, 0.04)], lamps = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) steel.push(tube([a * 0.18, 1.7, b * 0.18], [a * 1.1, 0.05, b * 1.1], 0.025), box(0.24, 0.03, 0.24, a * 1.1, 0.03, b * 1.1, 0.006));
  for (let i = 0; i < 4; i++) {
    const x = -0.78 + i * 0.52;
    dark.push(box(0.44, 0.36, 0.14, x, 8.32, 0, 0.03));
    for (let k = -3; k <= 3; k++) dark.push(box(0.012, 0.32, 0.09, x + k * 0.055, 8.32, 0.1, 0.003));
    steel.push(box(0.03, 0.3, 0.05, x - 0.24, 8.2, 0), box(0.03, 0.3, 0.05, x + 0.24, 8.2, 0));
    lamps.push(box(0.38, 0.3, 0.02, x, 8.32, -0.075, 0.008));
  }
  for (let i = 0; i < 5; i++) dark.push(box(0.5, 0.025, 0.02, 0, 0.3 + i * 0.07, 1.06, 0.004));
  return { steel: merge(steel), dark: merge(dark), lamps: merge(lamps) };
}
