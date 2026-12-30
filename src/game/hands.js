import * as THREE from 'three';

// Main gantée modelée comme une seule peau : os → champ de distance → maillage → squelette.
// Repère : la jante passe par l'origine le long de y ; pilote côté -z ; main gauche (extérieur = +x).
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const WRIST = V(0.047, -0.05, -0.088);
const FINGERS = [
  { y: 0.037, r: 0.0108, k: 1 }, { y: 0.0125, r: 0.0112, k: 1.06 }, { y: -0.0115, r: 0.0107, k: 1 }, { y: -0.0335, r: 0.0096, k: 0.86 },
].map(({ y, r, k }, i) => ({
  r, joints: [V(0.047 - Math.abs(i - 1) * 0.0018, y, -0.012 - i * 0.003), V(0.0345 * k + 0.001, y - 0.002, 0.0265 * k), V(-0.001, y - 0.004, 0.0335 * k), V(-0.0235 * k, y - 0.005, 0.0175)],
}));
const THUMB = { r: 0.0122, joints: [V(0.03, -0.026, -0.066), V(0.0115, 0.004, -0.044), V(-0.005, 0.03, -0.0325), V(-0.0125, 0.053, -0.0265)] };

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
function cone(x, y, z, a, b, ra, rb) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, px = x - a.x, py = y - a.y, pz = z - a.z, t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - ra - (rb - ra) * t;
}
function field(x, y, z) {
  // Paume : métacarpiens fondus, éminence du pouce et talon de la main.
  let d = 1;
  for (const f of FINGERS) d = smin(d, cone(x, y, z, V0.copy(WRIST).lerp(f.joints[0], 0.12), f.joints[0], 0.0185, 0.0128), 0.012);
  d = smin(d, cone(x, y, z, WRIST, THUMB.joints[0], 0.019, 0.0165), 0.014); d = smin(d, cone(x, y, z, THUMB.joints[0], THUMB.joints[1], 0.0168, 0.0132), 0.012);
  // Poignet et manchette serrée.
  d = smin(d, cone(x, y, z, WRIST, CUFF, 0.0235, 0.0285), 0.016);
  // Doigts : séparés entre eux, fondus seulement à la base ; articulations légèrement renflées.
  let e = 1;
  for (const f of FINGERS) { const [a, b, c, t] = f.joints, r = f.r; let q = smin(cone(x, y, z, a, b, r * 1.12, r * 1.02), cone(x, y, z, b, c, r * 1.03, r * 0.95), 0.004); q = smin(q, cone(x, y, z, c, t, r * 0.96, r * 0.86), 0.004); q = smin(q, Math.hypot(x - a.x - 0.002, y - a.y, z - a.z) - r * 1.22, 0.006); e = smin(e, q, 0.0022); }
  d = smin(d, e, 0.007);
  const [, b, c, t] = THUMB.joints, r = THUMB.r; d = smin(d, smin(cone(x, y, z, b, c, r * 1.05, r), cone(x, y, z, c, t, r * 1.02, r * 0.88), 0.004), 0.008);
  // Plis du tissu aux articulations et au poignet.
  for (const f of FINGERS) { const j = f.joints[1], s = Math.hypot(x - j.x, y - j.y, z - j.z); if (s < 0.018) d += 0.0005 * Math.sin((z - j.z) * 1500 + (x - j.x) * 700) * (1 - s / 0.018); }
  const w = Math.hypot(x - WRIST.x, y - WRIST.y, z - WRIST.z); if (w < 0.04) d += 0.0009 * Math.sin((y - WRIST.y) * 420 + (z - WRIST.z) * 560 + Math.sin(x * 260) * 0.9) * (1 - w / 0.04);
  return d;
}
const V0 = new THREE.Vector3(), CUFF = V(0.05, -0.083, -0.128);

// « Surface nets » : un sommet lissé par cellule traversée, deux triangles par arête.
function mesh(cell = 0.003) {
  const lo = [-0.045, -0.122, -0.165], hi = [0.086, 0.076, 0.058], n = lo.map((v, i) => Math.ceil((hi[i] - v) / cell) + 1), [nx, ny, nz] = n, at = (i, j, k) => i + nx * (j + ny * k), F = new Float32Array(nx * ny * nz);
  // Grille grossière d'abord : le champ n'est évalué finement que près de la surface.
  const S = 4; for (let k = 0; k < nz; k += S) for (let j = 0; j < ny; j += S) for (let i = 0; i < nx; i += S) {
    const d = field(lo[0] + (i + 1.5) * cell, lo[1] + (j + 1.5) * cell, lo[2] + (k + 1.5) * cell), near = Math.abs(d) < cell * S * 1.25;
    for (let c = k; c < Math.min(nz, k + S); c++) for (let b = j; b < Math.min(ny, j + S); b++) for (let a = i; a < Math.min(nx, i + S); a++) F[at(a, b, c)] = near ? field(lo[0] + a * cell, lo[1] + b * cell, lo[2] + c * cell) : d;
  }
  const id = new Int32Array(F.length).fill(-1), pos = [], idx = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let x = 0, y = 0, z = 0, c = 0;
    const edge = (a, b, p, q) => { const u = F[a], v = F[b]; if ((u < 0) === (v < 0)) return; const t = u / (u - v); x += p[0] + (q[0] - p[0]) * t; y += p[1] + (q[1] - p[1]) * t; z += p[2] + (q[2] - p[2]) * t; c++; };
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) { edge(at(i, j + a, k + b), at(i + 1, j + a, k + b), [0, a, b], [1, a, b]); edge(at(i + a, j, k + b), at(i + a, j + 1, k + b), [a, 0, b], [a, 1, b]); edge(at(i + a, j + b, k), at(i + a, j + b, k + 1), [a, b, 0], [a, b, 1]); }
    if (c) { id[at(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + x / c) * cell, lo[1] + (j + y / c) * cell, lo[2] + (k + z / c) * cell); }
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; idx.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d])); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = F[at(i, j, k)] < 0;
    if (s !== F[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== F[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== F[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  return { pos, idx };
}

let cache = null;
function build() {
  if (cache) return cache;
  const { pos, idx } = mesh(), n = pos.length / 3, normal = new Float32Array(n * 3), uv = new Float32Array(n * 2), zone = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), h = 0.0007;
  // Os : 0 paume, 1 manchette, puis deux par doigt (racine et milieu), pouce compris.
  const bones = [WRIST.clone(), WRIST.clone(), ...[...FINGERS, THUMB].flatMap((f) => [f.joints[f === THUMB ? 1 : 0].clone(), f.joints[f === THUMB ? 2 : 1].clone()])];
  const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, along = V0.clone().copy(CUFF).sub(WRIST).normalize();
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], g = V(field(x + h, y, z) - field(x - h, y, z), field(x, y + h, z) - field(x, y - h, z), field(x, y, z + h) - field(x, y, z - h)).normalize();
    normal.set([g.x, g.y, g.z], i * 3);
    const ax = Math.abs(g.x), ay = Math.abs(g.y), az = Math.abs(g.z); uv.set(ax > ay && ax > az ? [z, y] : ay > az ? [x, z] : [x, y], i * 2);
    // Zones de matière : r = paume en suédine, g = renforts en silicone, b = couture.
    const w = V(x, y, z).sub(WRIST).dot(along), rim = Math.hypot(x, z * 0.9), back = g.x;
    let pad = 0, seam = 0;
    for (const f of FINGERS) { const [a, b, c] = f.joints; for (const [p, q, wide] of [[a, b, 0.0062], [b, c, 0.0052]]) { const m = V(x, y, z).sub(p), dir = q.clone().sub(p), t = m.dot(dir) / dir.lengthSq(), l = Math.abs(y - p.y - (q.y - p.y) * t); if (t > 0.2 && t < 0.8 && rim > 0.036) pad = Math.max(pad, (1 - step(wide - 0.0009, wide, l)) * step(0.2, 0.26, t) * (1 - step(0.74, 0.8, t))); if (t > -0.1 && t < 1.1) seam = Math.max(seam, 1 - step(0.0004, 0.0013, Math.abs(l - 0.0088))); } }
    // Protection moulée sur les jointures.
    const kn = Math.abs(z + 0.021) < 0.0085 && back > 0.45 && y > -0.04 && y < 0.045; if (kn) pad = Math.max(pad, 1);
    zone.set([1 - step(0.3, 0.55, back + (rim > 0.036 ? 0.3 : 0)), pad, Math.max(seam * (back > 0.1 ? 1 : 0), 1 - step(0.0005, 0.0016, Math.abs(w - 0.012)))], i * 3);
    // Poids : doigt le plus proche, transitions douces autour de chaque articulation.
    let best = 1, who = -1; [...FINGERS, THUMB].forEach((f, k) => { const j = f.joints; for (let q = f === THUMB ? 1 : 0; q < 3; q++) { const d = cone(x, y, z, j[q], j[q + 1], f.r, f.r); if (d < best) { best = d; who = k; } } });
    const f = [...FINGERS, THUMB][who], o = f === THUMB ? 1 : 0, u = f.joints[o + 1].clone().sub(f.joints[o]).normalize(), u2 = f.joints[o + 2 > 3 ? 3 : o + 2].clone().sub(f.joints[o + 1]).normalize(), p = V(x, y, z);
    const root = step(-0.006, 0.01, p.clone().sub(f.joints[o]).dot(u)) * (1 - step(0.002, 0.012, best)), mid = root * step(-0.006, 0.006, p.clone().sub(f.joints[o + 1]).dot(u2.add(u).normalize())), cuff = step(-0.012, 0.022, w) * (1 - root);
    si.set([0, 1, 2 + who * 2, 3 + who * 2], i * 4); sw.set([1 - cuff - root, cuff, root - mid, mid], i * 4);
  }
  return (cache = { pos, idx, normal, uv, zone, si, sw, bones });
}

// side : 1 main gauche, -1 main droite (symétrie en x).
export function createHand(side, material) {
  const d = build(), g = new THREE.BufferGeometry(), m = (a) => { const c = Float32Array.from(a); if (side < 0) for (let i = 0; i < c.length; i += 3) c[i] = -c[i]; return c; };
  const idx = side < 0 ? d.idx.map((_, i, a) => a[i - (i % 3) + [0, 2, 1][i % 3]]) : d.idx;
  g.setAttribute('position', new THREE.BufferAttribute(m(d.pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(m(d.normal), 3)); g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2)); g.setAttribute('zone', new THREE.BufferAttribute(d.zone, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(d.si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(d.sw, 4)); g.setIndex(idx);
  const root = new THREE.Group(), rest = d.bones.map((b) => V(b.x * side, b.y, b.z)), bones = rest.map((p) => { const b = new THREE.Bone(); b.position.copy(p); return b; });
  bones.forEach((b, i) => { if (i < 2) root.add(b); else if (i % 2) { bones[i - 1].add(b); b.position.sub(rest[i - 1]); } else root.add(b); });
  const skin = new THREE.SkinnedMesh(g, material); skin.frustumCulled = false; skin.receiveShadow = true; root.add(skin); root.updateMatrixWorld(true); skin.bind(new THREE.Skeleton(bones));
  const axis = CUFF.clone().sub(WRIST).normalize(); axis.x *= side;
  const q = new THREE.Quaternion(), one = new THREE.Quaternion();
  return {
    root, wrist: V(WRIST.x * side, WRIST.y, WRIST.z), dispose: () => { g.dispose(); skin.skeleton.dispose(); },
    // grip : serrage (0 à 1) ; lift : index tendu vers la palette ; forearm : direction du coude, repère de la main.
    pose(grip, lift, forearm) {
      for (let f = 0; f < 5; f++) { const open = f === 4 ? 0.09 * (1 - grip) : 0.1 * (1 - grip) + (f === 0 ? lift * 0.62 : lift * 0.05), a = bones[2 + f * 2], b = bones[3 + f * 2]; if (f === 4) { a.rotation.y = side * open; b.rotation.y = side * open * 0.5; } else { a.rotation.y = side * open; b.rotation.y = side * open * 1.1; } }
      q.setFromUnitVectors(axis, forearm); const over = 2 * Math.acos(Math.min(1, Math.abs(q.w))); if (over > 1.1) q.slerp(one, 1 - 1.1 / over); bones[1].quaternion.copy(q);
    },
    // Point d'attache de l'avant-bras, repère de la main.
    end(out) { return out.copy(CUFF).sub(WRIST).multiplyScalar(0.8).setX((CUFF.x - WRIST.x) * 0.8 * side).applyQuaternion(bones[1].quaternion).add(this.wrist); },
  };
}
