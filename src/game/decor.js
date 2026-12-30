import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvas, tint, toTexture } from './textures.js';
import { mulberry32 } from './track.js';

// Décor dense des abords : friches industrielles, stations-service, ponts, panneaux, conteneurs, engins…
// Chaque objet est une liste [matière, géométrie, couleur] ; tout est fusionné par secteur et par matière.
const B = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const C = (r1, r2, h, x = 0, y = 0, z = 0, n = 18) => new THREE.CylinderGeometry(r1, r2, h, n).translate(x, y, z);
const bar = (a, b, r = 0.06, n = 6) => { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), g = new THREE.CylinderGeometry(r, r, D.length(), n).rotateX(Math.PI / 2); g.lookAt(D); return g.translate(a[0] + D.x / 2, a[1] + D.y / 2, a[2] + D.z / 2); };
const ribs = (o, w, h, d, y, color, step = 0.6) => { for (let x = -w / 2 + step / 2; x < w / 2; x += step) for (const s of [-1, 1]) o.push(['tole', B(step * 0.5, h, 0.12, x, y + h / 2, s * d / 2), color]); for (let z = -d / 2 + step / 2; z < d / 2; z += step) for (const s of [-1, 1]) o.push(['tole', B(0.12, h, step * 0.5, s * w / 2, y + h / 2, z), color]); };
const legs = (o, r, h, t = 0.12) => { for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { o.push(['acier', bar([a * r * 1.35, 0, b * r * 1.35], [a * r, h, b * r], t)]); } for (let k = 0; k < 3; k++) { const y0 = (k * h) / 3, y1 = ((k + 1) * h) / 3, f = (y) => r * (1.35 - (0.35 * y) / h); for (let i = 0; i < 4; i++) { const p = [[-1, -1], [1, -1], [1, 1], [-1, 1]], [a, b] = p[i], [c, d] = p[(i + 1) % 4]; o.push(['acier', bar([a * f(y0), y0, b * f(y0)], [c * f(y1), y1, d * f(y1)], 0.035, 5)], ['acier', bar([a * f(y1), y1, b * f(y1)], [c * f(y1), y1, d * f(y1)], 0.045, 5)]); } } };
const pick = (rnd, l) => l[Math.floor(rnd() * l.length)];
const PAINTS = ['#a63a2a', '#2d5a86', '#c78f2b', '#4f6f4a', '#8b8f93', '#7a3f2b', '#d8d4c8'];

const wheels = (o, xs, w, r = 0.5) => { for (const x of xs) for (const s of [-1, 1]) { o.push(['noir', new THREE.CylinderGeometry(r, r, 0.34, 18).rotateX(Math.PI / 2).translate(x, r, s * (w / 2 - 0.17))], ['acier', new THREE.CylinderGeometry(r * 0.52, r * 0.52, 0.36, 12).rotateX(Math.PI / 2).translate(x, r, s * (w / 2 - 0.16))]); } };
const container = (o, x, y, z, color) => { o.push(['tole', B(6, 2.5, 2.4, x, y + 1.25, z), color]); for (let k = -9; k <= 9; k++) for (const s of [-1, 1]) o.push(['tole', B(0.16, 2.2, 0.08, x + k * 0.31, y + 1.25, z + s * 1.21), color]); for (const a of [-1, 1]) for (const b of [-1, 1]) o.push(['tole', B(0.16, 2.6, 0.16, x + a * 2.95, y + 1.3, z + b * 1.17), color]); for (const s of [-0.6, -0.2, 0.2, 0.6]) o.push(['acier', bar([x + 3.04, y + 0.15, z + s], [x + 3.04, y + 2.35, z + s], 0.025, 5)]); };

// r : rayon de collision ; zone : distance mini au bord de la route.
const KINDS = {
  entrepot: { r: 9, build(rnd) {
    const o = [], w = 18, d = 11, h = 5.4, c = pick(rnd, PAINTS);
    o.push(['beton', B(w + 0.4, 1.6, d + 0.4, 0, -0.2, 0)], ['tole', B(w - 0.1, h, d - 0.1, 0, h / 2, 0), c]); ribs(o, w, h - 0.6, d, 0.6, c, 0.75);
    for (const s of [-1, 1]) o.push(['tole', B(w + 1, 0.16, d / 2 + 0.9).rotateX(s * 0.2).translate(0, h + 0.62, s * d / 4), '#6d6f70']);
    for (const x of [-5, 0, 5]) { o.push(['acier', B(3.4, 3.7, 0.1, x, 1.95, d / 2 + 0.09)]); for (let k = 0; k < 9; k++) o.push(['noir', B(3.3, 0.04, 0.05, x, 0.4 + k * 0.4, d / 2 + 0.15)]); o.push(['beton', B(4, 0.9, 1.6, x, 0.1, d / 2 + 0.9)], ['lampe', B(0.5, 0.16, 0.2, x, 4.3, d / 2 + 0.25)]); }
    for (let k = -3; k <= 3; k++) o.push(['verre', B(1.7, 0.8, 0.08, k * 2.4, h - 0.65, d / 2 + 0.08)], ['verre', B(1.7, 0.8, 0.08, k * 2.4, h - 0.65, -d / 2 - 0.08)]);
    for (const x of [-6, -1, 4]) o.push(['acier', C(0.45, 0.45, 0.9, x, h + 1.6, 0.6)], ['acier', C(0.6, 0.6, 0.12, x, h + 2.1, 0.6)]); return o; } },
  cheminee: { r: 4, build(rnd) {
    const o = [], h = 24 + rnd() * 9; o.push(['brique', C(1.1, 1.9, h, 0, h / 2, 0, 22), '#8d4e3c'], ['beton', B(5, 1.4, 5, 0, 0.2, 0)]);
    for (let k = 0; k < 4; k++) o.push(['tole', C(1.2 + k * 0.05, 1.23 + k * 0.05, 1.5, 0, h - 1 - k * 3, 0, 22), k % 2 ? '#e6e2da' : '#b3322a']); for (let k = 0; k < h / 5; k++) o.push(['acier', C(1.95 - (k * 5 * 0.8) / h, 1.95 - (k * 5 * 0.8) / h, 0.12, 0, k * 5 + 1.5, 0, 22)]);
    o.push(['rouge', new THREE.SphereGeometry(0.22, 10, 8).translate(1.1, h + 0.1, 0)]); for (const s of [-0.25, 0.25]) o.push(['acier', bar([2, 1, s], [1.25, h, s], 0.03, 5)]); return o; } },
  chateauEau: { r: 3.6, build(rnd) {
    const o = [], h = 11, c = pick(rnd, ['#b9bdb8', '#8c4a34', '#5f7f8f']); legs(o, 2, h, 0.14); o.push(['tole', C(2.7, 2.7, 3.6, 0, h + 1.9, 0, 26), c], ['tole', new THREE.ConeGeometry(2.95, 1.3, 26).translate(0, h + 4.3, 0), '#6b6f70'], ['tole', new THREE.ConeGeometry(2.7, 1, 26).rotateX(Math.PI).translate(0, h - 0.4, 0), c], ['acier', C(0.22, 0.22, h, 0, h / 2, 0, 10)]);
    for (const y of [0.9, 1.9, 2.9]) o.push(['acier', C(2.75, 2.75, 0.09, 0, h + y, 0, 26)]); for (let k = 0; k < 20; k++) { const a = (k / 20) * 6.283; o.push(['acier', bar([Math.cos(a) * 3.3, h, Math.sin(a) * 3.3], [Math.cos(a) * 3.3, h + 1, Math.sin(a) * 3.3], 0.025, 4)]); } o.push(['acier', new THREE.TorusGeometry(3.3, 0.035, 5, 30).rotateX(Math.PI / 2).translate(0, h + 1, 0)], ['acier', C(3.4, 3.4, 0.1, 0, h, 0, 26)]); return o; } },
  silos: { r: 6, build(rnd) {
    const o = []; for (const [x, z, h] of [[-3.4, 0, 9], [0.4, 0.6, 11], [4, -0.2, 8]]) { o.push(['beton', C(1.95, 1.95, 1.4, x, 0, z, 22)], ['tole', C(1.75, 1.75, h, x, h / 2 + 0.5, z, 24), '#c3c7c8'], ['tole', new THREE.ConeGeometry(1.9, 1.2, 24).translate(x, h + 1.1, z), '#8e9394']); for (let y = 1.4; y < h; y += 0.9) o.push(['acier', C(1.8, 1.8, 0.07, x, y, z, 24)]); for (const s of [-0.2, 0.2]) o.push(['acier', bar([x + s, 0.5, z + 1.85], [x + s, h + 0.6, z + 1.85], 0.025, 4)]); }
    o.push(['tole', bar([-3.4, 10.7, 0], [0.4, 12.6, 0.6], 0.22, 8), '#b9853a'], ['tole', bar([4, 9.7, 0], [0.4, 12.5, 0.6], 0.22, 8), '#b9853a']); return o; } },
  conteneurs: { r: 5.4, build(rnd) { const o = []; for (const [x, y, z] of [[0, 0, -1.4], [0.6, 0, 1.4], [-0.4, 2.6, -1.4], ...(rnd() > 0.5 ? [[0.3, 2.6, 1.3], [0, 5.2, -1.2]] : [])]) container(o, x, y, z, pick(rnd, PAINTS)); return o; } },
  citerne: { r: 5.6, build(rnd) { const o = []; for (const s of [-1, 1]) { const x = s * 2.7; o.push(['tole', new THREE.CapsuleGeometry(1.25, 4, 8, 22).rotateX(Math.PI / 2).translate(x, 2.2, 0), '#d4d2ca'], ['beton', B(2.2, 1.3, 0.5, x, 0.5, -1.6)], ['beton', B(2.2, 1.3, 0.5, x, 0.5, 1.6)], ['acier', C(0.3, 0.3, 0.5, x, 3.6, 0, 12)]); for (const z of [-1.5, 1.5]) o.push(['acier', new THREE.TorusGeometry(1.27, 0.05, 6, 26).translate(x, 2.2, z)]); } o.push(['tole', bar([-2.7, 3.8, 0], [2.7, 3.8, 0], 0.1, 8), '#c23a2a'], ['tole', bar([2.7, 3.8, 0], [4.8, 3.8, 0], 0.1, 8), '#c23a2a'], ['tole', bar([4.8, 3.8, 0], [4.8, 0, 0], 0.1, 8), '#c23a2a']); return o; } },
  station: { r: 8, build() {
    const o = [], c = '#c9332b'; o.push(['beton', B(15, 0.7, 11, 0, -0.1, 0)], ['tole', B(11, 0.75, 7, 0, 4.9, 1.6), '#eceae4'], ['tole', B(11.1, 0.34, 7.1, 0, 4.75, 1.6), c]);
    for (const x of [-3.8, 3.8]) for (const z of [0, 3.4]) o.push(['acier', C(0.16, 0.16, 4.6, x, 2.5, z, 12)]); for (const x of [-3, 0, 3]) for (const z of [0.4, 2.8]) o.push(['lampe', B(1.3, 0.05, 0.7, x, 4.5, z)]);
    for (const x of [-2.6, 2.6]) { o.push(['beton', B(1.3, 0.3, 3.2, x, 0.4, 1.6)]); for (const z of [0.7, 2.5]) o.push(['tole', B(0.75, 1.7, 0.5, x, 1.35, z), c], ['verre', B(0.77, 0.42, 0.36, x, 1.85, z)], ['noir', bar([x + 0.4, 1.7, z], [x + 0.5, 0.8, z + 0.2], 0.03, 5)]); }
    o.push(['tole', B(9, 3.2, 4, -1, 1.8, -3.4), '#e9e5da'], ['tole', B(9.4, 0.5, 4.4, -1, 3.6, -3.4), c], ['vitrine', B(6, 1.9, 0.1, -1.6, 1.6, -1.36)], ['noir', B(1.2, 2.3, 0.12, 2.6, 1.4, -1.35)]);
    o.push(['acier', C(0.15, 0.15, 7.5, 6.6, 3.7, 4.6, 10)], ['tole', B(2.4, 3.2, 0.35, 6.6, 6.2, 4.6), '#1d2a44'], ['lampe', B(1.9, 0.5, 0.4, 6.6, 7.1, 4.6)], ['lampe', B(1.9, 0.35, 0.4, 6.6, 6.2, 4.6)], ['lampe', B(1.9, 0.35, 0.4, 6.6, 5.5, 4.6)]); return o; } },
  panneau: { r: 2.2, near: true, build(rnd) { const o = [], ad = Math.floor(rnd() * 6); for (const x of [-2.8, 2.8]) o.push(['acier', C(0.16, 0.2, 8, x, 3.4, -0.36, 10)], ['acier', bar([x, 0, -1.9], [x, 5, -0.1], 0.07)]); o.push(['acier', B(9.2, 0.14, 0.9, 0, 3.6, 0.35)], ['noir', B(9, 4.1, 0.2, 0, 5.9, 0)], [`pub${ad}`, new THREE.PlaneGeometry(8.7, 3.8).translate(0, 5.9, 0.12)]); for (const y of [4.4, 5.9, 7.4]) o.push(['acier', B(9, 0.12, 0.16, 0, y, -0.18)]); for (const x of [-3, 0, 3]) o.push(['acier', bar([x, 3.6, 0.7], [x, 3.75, 1.5], 0.03, 5)], ['lampe', B(0.5, 0.12, 0.2, x, 3.8, 1.5)]); return o; } },
  camion: { r: 4.6, build(rnd) { const o = [], c = pick(rnd, PAINTS), t = pick(rnd, ['#e8e6df', '#d9d6cc', '#36506e']); o.push(['tole', B(2, 2.3, 2.4, 4.4, 2.05, 0), c], ['tole', B(0.9, 1.1, 2.3, 5.7, 1.3, 0), c], ['verre', B(0.08, 0.9, 2, 5.42, 2.6, 0)], ['verre', B(1, 0.7, 2.44, 4.8, 2.6, 0)], ['acier', B(0.12, 0.8, 1.7, 6.18, 1.25, 0)], ['noir', B(11, 0.3, 1.1, 0.3, 0.85, 0)], ['tole', B(8.4, 2.7, 2.5, -1.2, 2.5, 0), t], ['lampe', B(0.05, 0.2, 0.35, 6.17, 0.95, 0.85)], ['lampe', B(0.05, 0.2, 0.35, 6.17, 0.95, -0.85)], ['acier', C(0.09, 0.09, 2.6, 3.3, 2.7, 1.1, 8)]); for (let k = 0; k < 10; k++) for (const s of [-1, 1]) o.push(['acier', B(0.05, 2.6, 0.04, -5.2 + k * 0.9, 2.5, s * 1.27)]); wheels(o, [5.2, 3, 2, -3.2, -4.3], 2.5); return o; } },
  grumes: { r: 3.6, build(rnd) { const o = []; for (let r = 0; r < 4; r++) for (let k = 0; k < 6 - r; k++) { const q = 0.27 + rnd() * 0.09; o.push(['bois', C(q, q * 1.08, 6, 0, 0, 0, 11).rotateZ(Math.PI / 2).translate((rnd() - 0.5) * 0.5, 0.35 + r * 0.56, -1.6 + k * 0.64 + r * 0.32)]); } for (const s of [-1, 1]) for (const z of [-2, 2]) o.push(['bois', C(0.1, 0.1, 2.6, s * 2.1, 1.1, z, 8)]); return o; } },
  pompe: { r: 4.4, build() { const o = []; o.push(['beton', B(7.5, 0.8, 2.6, 0, 0, 0)]); for (const s of [-1, 1]) o.push(['tole', bar([-0.9, 0.3, s * 0.7], [0.1, 4.2, 0.2 * s], 0.13), '#b3392a'], ['tole', bar([1.1, 0.3, s * 0.7], [0.1, 4.2, 0.2 * s], 0.13), '#b3392a']); o.push(['tole', B(6.4, 0.5, 0.4).rotateZ(0.2).translate(0.2, 4.4, 0), '#c98f2a'], ['tole', new THREE.CylinderGeometry(1, 1, 0.5, 16, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(-1.35).translate(3.4, 4.8, 0), '#c98f2a'], ['acier', bar([3.9, 4.6, 0], [3.9, 0.3, 0], 0.035, 5)], ['tole', C(0.9, 0.9, 0.5, 0, 0, 0, 18).rotateX(Math.PI / 2).translate(-2.7, 1.5, 0), '#4b5054'], ['tole', B(1.5, 1.2, 1.4, -2.6, 0.9, 0), '#3f5f48'], ['acier', bar([-2.7, 1.5, 0.5], [-2.7, 3.9, 0.4], 0.07)]); return o; } },
  pylone: { r: 2.4, build() { const o = [], h = 21; legs(o, 1.1, h * 0.62, 0.09); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.push(['acier', bar([a * 1.1, h * 0.62, b * 1.1], [a * 0.2, h, b * 0.2], 0.07)]); for (const y of [0.66, 0.78, 0.9]) { o.push(['acier', B(7.5 - y * 3, 0.16, 0.16, 0, h * y, 0)]); for (const s of [-1, 1]) { const x = s * (3.7 - y * 1.5); o.push(['acier', bar([x, h * y, 0], [s * 0.5, h * (y + 0.06), 0], 0.035, 5)], ['tole', C(0.09, 0.13, 0.9, x, h * y - 0.5, 0, 8), '#7f9aa0']); } } return o; } },
  grue: { r: 3.4, build() { const o = [], h = 19; legs(o, 0.85, h, 0.1); o.push(['tole', B(1.6, 1.9, 1.7, 0.9, h + 1, 0), '#d9a01f'], ['verre', B(0.1, 0.9, 1.4, 1.72, h + 1.2, 0)], ['beton', B(3, 0.9, 3, 0, 0.3, 0)], ['beton', B(1.8, 1.5, 1.3, -5.3, h + 1.2, 0)]); for (const z of [-0.5, 0.5]) o.push(['tole', bar([-6, h + 2, z], [15, h + 2, z], 0.07), '#d9a01f']); o.push(['tole', bar([-1, h + 3.2, 0], [15, h + 2.7, 0], 0.07), '#d9a01f']); for (let x = -5; x < 15; x += 1.3) for (const s of [-1, 1]) o.push(['tole', bar([x, h + 2, s * 0.5], [x + 0.65, h + 2.95, 0], 0.03, 4), '#d9a01f']); o.push(['acier', bar([10, h + 2, 0], [10, h - 6, 0], 0.03, 4)], ['tole', B(0.5, 0.7, 0.5, 10, h - 6.2, 0), '#c23a2a']); return o; } },
  rocher: { r: 4.6, build(rnd) { const o = []; for (const [x, z, k] of [[0, 0, 1], [3.1, 1.4, 0.55], [-2.8, 1.8, 0.62], [1.2, -2.9, 0.48]]) { const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, a = rnd() * 9, v = new THREE.Vector3(), tall = 2.2 + rnd() * 3.4; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const f = 1 + 0.2 * Math.sin(v.x * 3.1 + a) * Math.cos(v.z * 2.7 - a) + 0.1 * Math.sin(v.y * 7 + a * 2) + 0.05 * Math.sin(v.x * 13 + v.z * 11); p.setXYZ(i, x + v.x * f * 2.6 * k, Math.max(-0.6, v.y * f * tall * k + tall * k * 0.45), z + v.z * f * 2.4 * k); } g.computeVertexNormals(); o.push(['roc', g]); } return o; } },
  eolienne: { r: 3, build() { const o = []; o.push(['beton', C(2.4, 2.8, 0.9, 0, 0, 0, 24)], ['tole', C(0.62, 1.15, 34, 0, 17, 0, 24), '#eef0ee'], ['tole', B(1.7, 1.8, 4.4, 0, 34.8, -0.5), '#e6e8e6'], ['rouge', new THREE.SphereGeometry(0.2, 10, 8).translate(0, 36, -1.4)], ['noir', B(0.9, 2, 0.1, 0, 1.4, 1.13)]); return o; } },
  tribune: { r: 6.4, near: true, build(rnd) { const o = [], W = 11; for (let r = 0; r < 6; r++) { o.push(['acier', B(W, 0.1, 0.95, 0, 0.7 + r * 0.55, 1.8 - r * 0.92)], ['tole', B(W, 0.42, 0.06, 0, 0.45 + r * 0.55, 2.26 - r * 0.92), r % 2 ? '#d5d8da' : '#2a4f8f']); for (let k = 0; k < 17; k++) { if (rnd() < 0.16) continue; const x = -W / 2 + 0.55 + k * 0.62 + (rnd() - 0.5) * 0.12, y = 0.75 + r * 0.55, z = 1.75 - r * 0.92, c = pick(rnd, ['#c4392f', '#2f63b5', '#e2b12e', '#e9e7e1', '#3b7a4a', '#23262b', '#8b3f8f', '#d9763a']), up = rnd() < 0.4; o.push(['toile', B(0.4, up ? 0.72 : 0.56, 0.26, x, y + (up ? 0.86 : 0.55), z), c], ['toile', new THREE.SphereGeometry(0.125, 8, 6).translate(x, y + (up ? 1.36 : 0.98), z), pick(rnd, ['#e2b48f', '#a9714a', '#6b4530', '#f0cba8'])], ['toile', B(0.34, up ? 0.5 : 0.2, up ? 0.24 : 0.5, x, y + (up ? 0.26 : 0.2), z + (up ? 0 : 0.15)), '#2b3648']); if (up && rnd() < 0.7) for (const s of [-1, 1]) o.push(['toile', bar([x + s * 0.2, y + 1.15, z], [x + s * 0.32, y + 1.72, z + 0.05], 0.055, 5), c]); } } for (const x of [-W / 2, -W / 6, W / 6, W / 2]) { o.push(['acier', bar([x, 0, 2.2], [x, 3.4, -2.9], 0.07)], ['acier', bar([x, 0, -3.1], [x, 6.6, -3.1], 0.09, 8)], ['acier', bar([x, 6.6, -3.1], [x, 6.1, 2.4], 0.07)]); } for (let k = 0; k < 11; k++) o.push(['toile', B(1, 0.05, 5.8).rotateX(0.09).translate(-5 + k, 6.45, -0.35), k % 2 ? '#f1efe8' : '#c5342b']); for (const s of [-1, 1]) o.push(['acier', C(0.05, 0.05, 3.6, s * (W / 2 + 0.4), 8, -3, 8)], ['toile', B(1.5, 0.9, 0.04, s * (W / 2 + 0.4) + 0.78, 9.2, -3), s > 0 ? '#e2b12e' : '#2f63b5']); return o; } },
  etal: { r: 3, build(rnd) { const o = []; for (const s of [-1, 1]) { const x = s * 1.9, c = pick(rnd, ['#c2402f', '#2f7f6d', '#d79b2c', '#3b6ea8']); for (const a of [-1.4, 1.4]) for (const z of [-1, 1]) o.push(['bois', C(0.05, 0.05, 2.6, x + a, 1.2, z, 6)]); for (let k = 0; k < 6; k++) o.push(['toile', B(0.5, 0.05, 2.7).rotateX(0.18).translate(x - 1.25 + k * 0.5, 2.55, 0), k % 2 ? '#efe9db' : c]); o.push(['bois', B(2.9, 0.1, 1.2, x, 0.95, 0.4)], ['bois', B(2.9, 0.9, 0.08, x, 0.5, 0.95)]); for (let k = 0; k < 14; k++) o.push(['toile', new THREE.SphereGeometry(0.11, 7, 5).translate(x - 1.2 + (k % 7) * 0.4, 1.1, 0.1 + Math.floor(k / 7) * 0.4), ['#d9622b', '#c93434', '#e0b93a', '#5f9440'][k % 4]]); } return o; } },
};

const MIX = {
  industriel: ['entrepot', 'cheminee', 'chateauEau', 'silos', 'conteneurs', 'citerne', 'panneau', 'camion', 'conteneurs', 'entrepot', 'pylone', 'panneau', 'grue'],
  campagne: ['silos', 'grumes', 'panneau', 'chateauEau', 'camion', 'entrepot', 'grumes', 'pylone', 'panneau', 'citerne'],
  desert: ['pompe', 'citerne', 'panneau', 'chateauEau', 'conteneurs', 'camion', 'pompe', 'pylone', 'panneau', 'silos'],
  nord: ['grumes', 'pylone', 'conteneurs', 'camion', 'grumes', 'citerne', 'panneau', 'entrepot', 'chateauEau'],
  tropiques: ['etal', 'chateauEau', 'etal', 'camion', 'conteneurs', 'panneau', 'grumes', 'etal', 'citerne'],
  mine: ['conteneurs', 'grue', 'silos', 'cheminee', 'citerne', 'camion', 'entrepot', 'pylone', 'conteneurs'],
};

// Choix des emplacements (avant les arbres, qui les contournent) : bande proche, bande lointaine, une station, des ponts.
// Objets et cadence selon la zone traversée.
const BY_ZONE = { bois: [['grumes', 'grumes', 'panneau'], 0.16], nature: [['pylone', 'panneau', 'citerne'], 0.22], plaine: [['silos', 'pylone', 'chateauEau', 'panneau', 'camion'], 0.42], hameau: [['camion', 'panneau', 'grumes', 'chateauEau', 'etal'], 0.55], industriel: [null, 0.95], eolien: [['eolienne', 'panneau', 'eolienne', 'pylone'], 0.36], rochers: [['rocher', 'rocher', 'rocher', 'grumes', 'rocher'], 0.8], public: [['tribune', 'panneau', 'tribune', 'camion', 'etal'], 0.75] };

export function placeDecor(track, structures) {
  const { map } = track, rnd = mulberry32(map.seed + 77), list = [], heavy = [...MIX[map.decor ?? 'campagne'], ...(['campagne', 'nord', 'tropiques'].includes(map.decor ?? 'campagne') ? MIX.industriel : [])], hw = track.halfWidth;
  const free = (x, z, r, gap) => track.distance(x, z) > hw + gap + r && !structures.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + r + 1.5) && !list.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + r + 1.2);
  const put = (kind, i, side, extra) => { const K = KINDS[kind], p = track.at(i, side * (hw + (K.near ? 7 : 8.5) + K.r + extra)); if (!free(p.x, p.z, K.r, K.near ? 6.5 : 7.5)) return false; list.push({ kind, x: p.x, z: p.z, heading: p.heading, side, r: K.r, seed: rnd() }); return true; };
  for (let t = 0; t < 30 && !list.length; t++) put('station', 30 + rnd() * (track.n - 60), rnd() < 0.5 ? -1 : 1, 0.5);
  let n = Math.floor(rnd() * heavy.length);
  for (const [step, near, spread] of [[9, 0.3, 5], [15, 20, 26]]) for (let i = 18; i < track.n - 14; i += step) for (const side of [1, -1]) {
    const [kinds, rate] = BY_ZONE[track.zone(i)], mix = kinds ?? heavy;
    if (rnd() < rate && put(mix[n % mix.length], i + rnd() * 4, side, near + rnd() * spread)) n++;
  }
  // Ponts routiers : sur les portions droites, loin du départ et des autres branches du circuit.
  const bridges = [];
  for (let i = 60; i < track.n - 40 && bridges.length < 3; i += 7) {
    let bend = 0; for (let k = -8; k <= 8; k++) bend = Math.max(bend, Math.abs(track.curvature[(i + k + track.n) % track.n]));
    if (bend > 0.009 || track.junctions.some((j) => Math.abs(j.i - i) < 11) || bridges.some((b) => Math.abs(b.i - i) < track.n / 4.5)) continue;
    const p = track.at(i, 0), ends = [-46, -30, 30, 46].map((l) => track.at(i, l));
    if (ends.some((e) => track.distance(e.x, e.z) < 27)) continue;
    bridges.push({ i, ...p });
    for (let k = list.length - 1; k >= 0; k--) { const q = list[k], dx = q.x - p.x, dz = q.z - p.z; if (Math.abs(dx * Math.sin(p.heading) + dz * Math.cos(p.heading)) < q.r + 6.5 && Math.hypot(dx, dz) < 60) list.splice(k, 1); }
    for (const l of [-1, 1]) for (const f of [-3, 3]) { const q = track.at(i + f / track.step, l * (hw + 4)); list.push({ kind: 'pile', x: q.x, z: q.z, heading: q.heading, side: l, r: 0.8, hidden: true }); }
  }
  // Galerie couverte : une longue portion abritée, à l'écart des ponts et des intersections.
  let gallery = null;
  for (let i = 90; i < track.n - 90 && !gallery; i += 9) {
    let ok = !bridges.some((b) => b.i > i - 16 && b.i < i + 60) && !track.junctions.some((j) => j.i > i - 8 && j.i < i + 50) && track.zone(i) !== 'hameau';
    for (let k = 0; k < 42 && ok; k++) if (Math.abs(track.curvature[i + k]) > 0.02) ok = false;
    if (ok && rnd() < 0.5) gallery = { from: i, to: i + 40 };
  }
  return { list, bridges, gallery };
}

// Barrage d'intersection : séparateurs remplis d'eau, panneau à flèches, cônes, barrières rayées et feux à éclats.
// Repère local : x le long de la piste, z vers la rue barrée ; `dir` = sens de la course sur x.
function barricade(o, half, dir) {
  const w = half + 1.6;
  for (let k = 0, x = -w; x < w - 0.5; k++, x += 1.62) { const c = k % 2 ? '#f1efe9' : '#d8391f'; o.push(['toile', B(1.5, 0.34, 0.62, x + 0.8, 0.17, 0), c], ['toile', B(1.4, 0.55, 0.4, x + 0.8, 0.58, 0), c], ['toile', B(1.32, 0.14, 0.3, x + 0.8, 0.9, 0), c], ['noir', C(0.07, 0.07, 0.08, x + 0.8, 1, 0, 8)]); }
  // Trois grands panneaux fléchés dans le sens de la course, tournés vers les pilotes.
  for (const x of [-3.1, 0, 3.1]) { o.push([dir > 0 ? 'chevronD' : 'chevronG', new THREE.PlaneGeometry(2.7, 1.25).rotateY(Math.PI).translate(x, 2.15, 0.68)], ['acier', B(2.8, 1.35, 0.05, x, 2.15, 0.73)]); for (const s of [-1, 1]) o.push(['acier', bar([x + s, 0, 0.8], [x + s, 2.8, 0.8], 0.04, 6)], ['acier', bar([x + s, 1.7, 0.8], [x + s, 0, 1.7], 0.03, 5)]); }
  for (const x of [-w + 0.4, -1.55, 1.55, w - 0.4]) o.push(['noir', B(0.18, 0.22, 0.14, x, 3, 0.75)], ['orange', new THREE.SphereGeometry(0.13, 12, 8).translate(x, 3.05, 0.64)]);
  // Barrières rayées et cônes en quinconce devant et derrière.
  for (const z of [3.4, 6]) for (const y of [0.55, 0.95]) for (let k = -6; k < 6; k++) o.push(['toile', B(0.68, 0.24, 0.05, k * 0.68 + 0.34, y, z), k % 2 ? '#f4f2ec' : '#d8391f']);
  for (const z of [3.4, 6]) for (const x of [-3.7, 0, 3.7]) o.push(['acier', bar([x, 0, z - 0.5], [x, 1.15, z + 0.04], 0.03, 5)], ['acier', bar([x, 0, z + 0.55], [x, 1.15, z + 0.04], 0.03, 5)]);
  for (let k = -3; k <= 3; k++) { const x = k * (w / 3.2), z = -0.95; o.push(['toile', C(0.03, 0.17, 0.62, x, 0.34, z, 12), '#f0541a'], ['toile', C(0.085, 0.115, 0.14, x, 0.4, z, 12), '#ffffff'], ['noir', B(0.42, 0.05, 0.42, x, 0.03, z)]); }
  o.push(['tole', B(2.2, 0.6, 0.06, 0, 1.45, 6), '#f0b429'], ['noir', B(1.9, 0.09, 0.03, 0, 1.55, 5.95)], ['noir', B(1.5, 0.09, 0.03, 0, 1.38, 5.95)]);
}

// Voie de la rue barrée, avec sa ligne d'arrêt.
function sideRoad(track, j, material, stripe) {
  const pos = [], uv = [], idx = [], rows = Math.ceil(j.length / 1.6), W = j.half;
  for (let r = 0; r <= rows; r++) for (let k = 0; k <= 4; k++) {
    // Évasement au raccord avec la piste.
    const d = -1.2 + (r / rows) * (j.length + 1.2), flare = W + 3.2 * Math.max(0, 1 - Math.max(0, d) / 5) ** 2, a = -flare + (2 * flare * k) / 4, x = j.x + j.ux * d + j.uz * a, z = j.z + j.uz * d - j.ux * a;
    pos.push(x, track.height(x, z, track.distance(x, z)) + 0.035, z); uv.push(0.12 + 0.76 * (k / 4), d / 14);
    if (r < rows && k < 4) { const q = r * 5 + k, e = q + 5; idx.push(q, e, q + 1, e, e + 1, q + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  if (g.attributes.normal.getY(12) < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; g.setIndex(idx); g.computeVertexNormals(); }
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.renderOrder = -3;
  const s = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 - 0.6, 0.45).rotateX(-Math.PI / 2), stripe), h = Math.atan2(j.ux, j.uz); s.position.set(j.x + j.ux * 1.1, track.base(j.x, j.z) + 0.05, j.z + j.uz * 1.1); s.rotation.y = h; s.renderOrder = -1;
  return [m, s];
}

// Galerie pare-pierres : dalle et mur en béton qui suivent la piste, colonnes côté ouvert, rampe lumineuse.
function galleryMesh(track, { from, to }, looks) {
  const group = new THREE.Group(), hw = track.halfWidth, wall = hw + 3.1, H = 6.2, section = [[-wall, -0.4], [-wall, H], [wall + 0.4, H + 0.5], [wall + 0.4, H + 1.3], [-wall - 0.7, H + 1], [-wall - 0.7, -0.4]], pos = [], uv = [], idx = [], p = {}, n = section.length;
  for (let i = from; i <= to; i++) section.forEach(([l, y], k) => { track.at(i, l, p); pos.push(p.x, track.base(p.x, p.z) + y, p.z); uv.push(k * 2.2, i * track.step * 0.4); if (i < to) { const a = (i - from) * n + k, b = (i - from) * n + ((k + 1) % n); idx.push(a, b, a + n, b, b + n, a + n); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); const f = g.toNonIndexed(); f.computeVertexNormals(); f.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(f.attributes.position.count * 3).fill(1), 3));
  const concrete = looks.beton.clone(); concrete.side = THREE.DoubleSide;
  const m = new THREE.Mesh(f, concrete); m.castShadow = m.receiveShadow = true; group.add(m);
  const posts = [], lamps = [], put = (l, geo, i, lat) => { track.at(i, lat, p); l.push(geo.rotateY(p.heading).translate(p.x, track.base(p.x, p.z), p.z)); };
  for (let i = from; i <= to; i += 3) { put(posts, B(0.7, H + 0.6, 0.9, 0, H / 2, 0), i, wall); put(posts, B(0.35, 0.5, 0.6, 0, H + 0.05, 0), i, 0); }
  for (let i = from + 1; i < to; i += 3) { put(lamps, B(0.35, 0.12, 1.8, 0, H - 0.05, 0), i, 0); if ((i - from) % 2) track.lamps.push({ x: p.x, y: track.base(p.x, p.z) + H - 0.25, z: p.z, cold: true }); }
  for (const [l, mat] of [[posts, concrete], [lamps, looks.lampe]]) { const q = mergeGeometries(l.map((x) => x.toNonIndexed())); q.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(q.attributes.position.count * 3).fill(1), 3)); const o = new THREE.Mesh(q, mat); o.castShadow = mat === concrete; o.receiveShadow = true; group.add(o); }
  return group;
}

function bridge(o, hw) {
  const L = 96, y = 6.6;
  o.push(['beton', B(L, 0.7, 9, 0, y, 0)], ['asphalte', B(L, 0.06, 7.4, 0, y + 0.39, 0)]);
  for (const s of [-1, 1]) { o.push(['beton', B(L, 0.95, 0.35, 0, y + 0.8, s * 4.3)], ['beton', B(L, 0.9, 0.5, 0, y - 0.7, s * 2.6)]); for (let x = -L / 2; x <= L / 2; x += 3) o.push(['acier', B(0.07, 0.6, 0.07, x, y + 1.55, s * 4.3)]); for (const h of [1.6, 1.85]) o.push(['acier', bar([-L / 2, y + h, s * 4.3], [L / 2, y + h, s * 4.3], 0.045, 6)]); for (let x = -36; x <= 36; x += 24) o.push(['acier', bar([x, y + 1, s * 4.4], [x, y + 7, s * 4.4], 0.08, 7)], ['acier', bar([x, y + 7, s * 4.4], [x, y + 7.3, s * 2.6], 0.05, 6)], ['lampe', B(0.3, 0.08, 0.7, x, y + 7.25, s * 2.6)]); }
  for (const x of [-(hw + 4), hw + 4, -30, 30]) { for (const z of [-3, 3]) o.push(['beton', C(0.55, 0.6, y + 1, x, (y - 1) / 2 - 0.4, z, 16)]); o.push(['beton', B(1.5, 0.9, 8.4, x, y - 1.35, 0)]); }
  for (const s of [-1, 1]) { o.push(['beton', B(13, y + 2, 9.4, s * (L / 2 + 5), (y - 1.4) / 2, 0)]); }
  // Portique de signalisation accroché au tablier, face aux pilotes.
  o.push(['tole', B(9, 1.7, 0.16, 0, y + 0.35, -4.75), '#14603f'], ['fleche', new THREE.PlaneGeometry(8.7, 1.5).rotateY(Math.PI).translate(0, y + 0.35, -4.85)]);
}

const ADS = [['#12264f', '#ffd23c', 'RALLYE TOUR', 'La saison continue'], ['#a81e22', '#ffffff', 'NITRO', 'Garage 24 h / 24'], ['#e9e3d2', '#1b1b1b', 'PNEUS', 'Neige, terre, asphalte'], ['#0f5b52', '#f6f1df', 'RADIO 98.7', 'Plein volume'], ['#2a1740', '#ff62c8', 'CINÉ PALACE', 'Ce soir 21 h'], ['#c9701a', '#201208', 'MOTEL', 'Prochaine sortie']];
const adTexture = () => toTexture(canvas(1024, 1344, (g) => ADS.forEach(([bg, fg, a, b], i) => {
  const y = i * 224; g.fillStyle = bg; g.fillRect(0, y, 1024, 224); g.fillStyle = fg; g.globalAlpha = 0.16; for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(560 + k * 80, y); g.lineTo(600 + k * 80, y); g.lineTo(480 + k * 80, y + 224); g.lineTo(440 + k * 80, y + 224); g.fill(); } g.globalAlpha = 1;
  g.font = 'italic 900 108px Arial, sans-serif'; g.textBaseline = 'middle'; g.fillText(a, 46, y + 92, 930); g.font = '700 42px Arial, sans-serif'; g.fillText(b, 52, y + 178);
  for (let k = 0; k < 500; k++) { g.fillStyle = `rgba(20,16,12,${Math.random() * 0.13})`; g.fillRect(Math.random() * 1024, y + Math.random() * 224, 2 + Math.random() * 26, 1 + Math.random() * 5); }
})));

export function buildDecor(track, assets, roadMaterial) {
  const { map } = track, night = !!map.night, group = new THREE.Group(), S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const grain = { normalMap: assets.rock.normal, normalScale: new THREE.Vector2(0.22, 0.22), aoMap: assets.rock.arm };
  const ads = adTexture(), glowing = (k) => ({ emissive: '#fff', emissiveIntensity: night ? k : 0.05 });
  const sign = toTexture(canvas(1024, 180, (g) => { g.fillStyle = '#14603f'; g.fillRect(0, 0, 1024, 180); g.strokeStyle = g.fillStyle = '#f4f7f2'; g.lineWidth = 7; g.strokeRect(9, 9, 1006, 162); g.font = '700 74px Arial, sans-serif'; g.textBaseline = 'middle'; g.fillText('CENTRE', 60, 94); g.fillText('PORT', 660, 94); for (const x of [450, 930]) { g.beginPath(); g.moveTo(x, 40); g.lineTo(x + 34, 82); g.lineTo(x + 12, 82); g.lineTo(x + 12, 140); g.lineTo(x - 12, 140); g.lineTo(x - 12, 82); g.lineTo(x - 34, 82); g.fill(); } }));
  // Flèches jaunes sur fond noir, dessinées pour les deux sens.
  const arrows = (flip) => toTexture(canvas(512, 236, (g) => { g.fillStyle = '#111214'; g.fillRect(0, 0, 512, 236); g.fillStyle = '#ffc81e'; if (flip) { g.translate(512, 0); g.scale(-1, 1); } for (const x of [28, 188, 348]) { g.beginPath(); for (const [a, b] of [[0, 24], [62, 24], [136, 118], [62, 212], [0, 212], [74, 118]]) g.lineTo(x + a, b); g.fill(); } }));
  const [right, left] = [arrows(false), arrows(true)], bright = { roughness: 0.45, emissive: '#fff', emissiveIntensity: night ? 1.1 : 0.45 };
  const looks = {
    chevronD: S({ map: right, emissiveMap: right, ...bright }), chevronG: S({ map: left, emissiveMap: left, ...bright }), orange: S({ color: '#ff9a1a', emissive: '#ff8a10', emissiveIntensity: night ? 10 : 4 }),
    tole: S({ ...grain, roughness: 0.58, metalness: 0.35, envMapIntensity: 0.8 }), acier: S({ color: '#83888b', roughness: 0.5, metalness: 0.85 }), noir: S({ color: '#1a1b1d', roughness: 0.82 }),
    roc: S({ map: assets.rock.map, ...grain, normalScale: new THREE.Vector2(1.1, 1.1), color: tint(assets.rock, map.rockColor ?? (map.snow ? '#8b8f95' : map.cliff ? '#b0714c' : '#857d72')), roughness: 0.95 }), beton: S({ ...grain, color: '#a29e95', roughness: 0.92, envMapIntensity: 0.5 }), asphalte: S({ color: '#3c3c3f', roughness: 0.9 }), brique: S({ ...grain, roughness: 0.92 }),
    bois: S({ map: assets.bark.map, normalMap: assets.bark.normal, color: tint(assets.bark, '#7a5a3c'), roughness: 0.9 }), toile: S({ roughness: 0.95, side: THREE.DoubleSide }),
    verre: new THREE.MeshPhysicalMaterial({ color: '#1a2630', roughness: 0.08, clearcoat: 1, envMapIntensity: 1.4 }), vitrine: S({ color: '#6b5636', roughness: 0.2, emissive: '#ffcf8a', emissiveIntensity: night ? 2.2 : 0.35 }),
    lampe: S({ color: '#fff', emissive: '#fff0d0', emissiveIntensity: night ? 7 : 0.7 }), rouge: S({ color: '#f33', emissive: '#ff2010', emissiveIntensity: night ? 9 : 2 }),
    pub: S({ map: ads, emissiveMap: ads, roughness: 0.7, ...glowing(0.9) }), fleche: S({ map: sign, emissiveMap: sign, roughness: 0.5, ...glowing(0.7) }),
  };
  const sectors = new Map(), color = new THREE.Color();
  const place = (list, x, y, z, rot) => {
    for (const [mat, geo, paint] of list) {
      const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, uv = g.attributes.uv, n = g.attributes.normal, c = new Float32Array(p.count * 3), ad = mat.startsWith('pub') ? +mat[3] : -1, key = ad >= 0 ? 'pub' : mat;
      color.set(paint ?? '#fff');
      for (let i = 0; i < p.count; i++) {
        // Coulures et poussière : le bas des pièces est plus sombre.
        const k = key === 'pub' || key === 'fleche' || key.startsWith('chevron') ? 1 : 0.72 + 0.28 * Math.min(1, Math.max(0, p.getY(i)) / 2.2); c[i * 3] = color.r * k; c[i * 3 + 1] = color.g * k; c[i * 3 + 2] = color.b * k;
        if (ad >= 0) uv.setY(i, 1 - (ad + 1 - uv.getY(i)) / 6); else if (key !== 'fleche' && !key.startsWith('chevron')) { const a = Math.abs(n.getX(i)), b = Math.abs(n.getY(i)); uv.setXY(i, (b > 0.7 || a < 0.7 ? p.getX(i) : p.getZ(i)) * 0.4, (b > 0.7 ? p.getZ(i) : p.getY(i)) * 0.4); }
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.rotateY(rot).translate(x, y, z);
      const id = `${Math.floor(x / 130)},${Math.floor(z / 130)}|${key}`; if (!sectors.has(id)) sectors.set(id, []); sectors.get(id).push(g);
    }
  };
  for (const s of track.decor.list) if (!s.hidden) place(KINDS[s.kind].build(mulberry32(Math.floor(s.seed * 1e6))), s.x, track.height(s.x, s.z, track.distance(s.x, s.z)) - 0.05, s.z, s.kind === 'panneau' ? s.heading + Math.PI + s.side * 0.5 : ['camion', 'grumes', 'conteneurs'].includes(s.kind) ? s.heading + Math.PI / 2 + (s.seed - 0.5) * 0.6 : s.heading - (s.side * Math.PI) / 2);
  const stripe = new THREE.MeshStandardMaterial({ color: '#e9e6dc', roughness: 0.8, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  for (const j of track.junctions) {
    group.add(...sideRoad(track, j, roadMaterial, stripe));
    // Axe z local vers la rue barrée ; la piste défile alors vers -x ou +x selon le côté.
    const o = []; barricade(o, j.half, j.side > 0 ? 1 : -1);
    place(o, j.x + j.ux * 2.4, track.base(j.x, j.z), j.z + j.uz * 2.4, Math.atan2(j.ux, j.uz));
  }
  if (track.decor.gallery) group.add(galleryMesh(track, track.decor.gallery, looks));
  // Pales d'éoliennes : seules pièces mobiles du décor.
  const blade = [0, 1, 2].map((k) => { const g = new THREE.BoxGeometry(1, 14, 0.22, 1, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) / 14 + 0.5; p.setX(i, p.getX(i) * (1.25 - t) * (t < 0.1 ? 0.6 : 1) + 0.15); } return g.translate(0, 7.6, 0).rotateZ((k * Math.PI * 2) / 3).toNonIndexed(); });
  const rotor = mergeGeometries([...blade, new THREE.SphereGeometry(0.85, 16, 10).toNonIndexed()]), skin = new THREE.MeshStandardMaterial({ color: '#f0f2f0', roughness: 0.5 }); rotor.computeVertexNormals();
  track.decor.list.filter((s) => s.kind === 'eolienne').forEach((s, k) => { const axis = new THREE.Group(), m = new THREE.Mesh(rotor, skin), h = s.heading - (s.side * Math.PI) / 2; axis.position.set(s.x, track.height(s.x, s.z, track.distance(s.x, s.z)) + 34.8, s.z); axis.rotation.y = h; m.position.z = 2.1; m.castShadow = true; m.userData.spin = 0.9 + s.seed * 0.5; m.userData.phase = k; axis.add(m); group.add(axis); });
  for (const b of track.decor.bridges) { const o = []; bridge(o, track.halfWidth); place(o, b.x, track.base(b.x, b.z), b.z, b.heading); }
  for (const [id, l] of sectors) { const key = id.split('|')[1], m = new THREE.Mesh(mergeGeometries(l), looks[key]); m.castShadow = !['lampe', 'verre', 'fleche', 'rouge', 'vitrine', 'pub', 'orange'].includes(key); m.receiveShadow = true; group.add(m); }
  return group;
}
