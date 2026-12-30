import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uTime } from '../world.js';

// Maisons, habitants, bêtes et véhicules de Madagascar, en géométries légères : une seule matière pour tout.
// Chaque facette porte sa couleur, son type de matière (motif calculé) et sa part de teinte propre à l'exemplaire.
export const M = { enduit: 0, brique: 1, tuile: 2, tole: 3, chaume: 4, bois: 5, verre: 6, peau: 7, lampe: 8 };
const C = new THREE.Color();
function part(g, mat, color, dye = 0) {
  const n = g.index ? g.toNonIndexed() : g, p = n.attributes.position, q = n.attributes.normal, uv = new Float32Array(p.count * 2), c = new Float32Array(p.count * 3), k = new Float32Array(p.count * 2); C.set(color);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(q.getX(i)), y = Math.abs(q.getY(i)), z = Math.abs(q.getZ(i)), roof = y > 0.35 && y < 0.98;
    // Coordonnées en mètres ; sur un toit, v suit la pente.
    uv[i * 2] = roof ? (x > z ? p.getZ(i) : p.getX(i)) : y > 0.7 ? p.getX(i) : x > z ? p.getZ(i) : p.getX(i); uv[i * 2 + 1] = roof ? (x > z ? p.getX(i) : p.getZ(i)) * 1.35 : y > 0.7 ? p.getZ(i) : p.getY(i);
    C.toArray(c, i * 3); k[i * 2] = mat; k[i * 2 + 1] = dye;
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', p); o.setAttribute('normal', q); o.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); o.setAttribute('color', new THREE.BufferAttribute(c, 3)); o.setAttribute('aKind', new THREE.BufferAttribute(k, 2)); return o;
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), rod = (r, h, x, y, z, s = 7) => new THREE.CylinderGeometry(r, r, h, s).translate(x, y, z), done = (l) => mergeGeometries(l.flat(Infinity));
const flat = (pts) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3)); g.computeVertexNormals(); return g; };
// Toit à deux pans, avec épaisseur, et ses pignons. Faîtage selon x.
function gable(W, D, eave, rise, over, mat, color, wall, wallColor) {
  const a = Math.atan2(rise, D / 2), L = (D / 2 + over) / Math.cos(a), out = [];
  for (const s of [-1, 1]) out.push(part(new THREE.BoxGeometry(W + over * 2, 0.12, L).translate(0, 0.02, (s * L) / 2).rotateX(s * a).translate(0, eave + rise, 0), mat, color));
  for (const e of [-1, 1]) { const x = (e * W) / 2; out.push(part(flat(e > 0 ? [[x, eave, D / 2], [x, eave, -D / 2], [x, eave + rise, 0]] : [[x, eave, -D / 2], [x, eave, D / 2], [x, eave + rise, 0]]), wall, wallColor, 1)); }
  return out;
}
// Quatre pans, pour les cases en feuilles.
function hip(W, D, eave, rise, over, mat, color) { const w = W / 2 + over, d = D / 2 + over, r = Math.max(0.2, w - d), y = eave - over * 0.5, t = eave + rise, A = [-w, y, d], B = [w, y, d], E = [w, y, -d], F = [-w, y, -d], P = [-r, t, 0], Q = [r, t, 0]; return [part(flat([A, B, Q, A, Q, P, E, F, P, E, P, Q, B, E, Q, F, A, P]), mat, color), part(flat([B, A, Q, Q, A, P, F, E, P, P, E, Q, E, B, Q, A, F, P]), mat, '#3b2c1c')]; }
// Fenêtre à volets sur la face avant (z>0) ou arrière.
function window_(x, y, z, w, h, frame, shutter, side = 1) { const o = [part(box(w, h, 0.06, x, y, z), M.verre, '#1c252b'), part(box(w + 0.16, 0.09, 0.14, x, y + h / 2 + 0.04, z), M.bois, frame), part(box(w + 0.24, 0.08, 0.2, x, y - h / 2 - 0.04, z + side * 0.03), M.bois, frame), part(box(0.05, h, 0.1, x, y, z), M.bois, frame), part(box(w, 0.04, 0.1, x, y + h * 0.12, z), M.bois, frame)]; if (shutter) for (const s of [-1, 1]) o.push(part(box(w * 0.5, h + 0.04, 0.05, x + s * w * 0.77, y, z + side * 0.05), M.bois, shutter)); return o; }
const door = (x, z, w, h, color) => [part(box(w, h, 0.08, x, h / 2 + 0.1, z), M.bois, color), part(box(w + 0.2, 0.1, 0.16, x, h + 0.15, z), M.bois, '#d8cfbd')];

function merina(v) {
  // Maison des Hautes Terres : étage, murs de brique ou d'enduit ocre, toit très pentu, varangue à piliers.
  const W = 7, D = 5.2, H = 5.2, wall = v === 2 ? M.enduit : M.brique, tone = ['#b06a48', '#c0805a', '#d9b98a'][v], wood = ['#4f6f63', '#7a3f2c', '#3f5f7c'][v], o = [part(box(W, H + 0.5, D, 0, H / 2 - 0.25, 0), wall, tone, 1), part(box(W + 0.3, 0.5, D + 0.3, 0, 0.05, 0), M.enduit, '#8c8074')];
  o.push(gable(W, D, H, 3.3, 0.7, v === 1 ? M.tole : M.tuile, v === 1 ? '#8d5a44' : '#8f4a33', wall, tone));
  for (const x of [-2.3, 0, 2.3]) o.push(window_(x, 3.95, D / 2 + 0.02, 0.85, 1.35, '#e4dac6', wood)); for (const x of [-2.3, 2.3]) o.push(window_(x, 1.55, D / 2 + 0.02, 0.85, 1.35, '#e4dac6', wood), window_(x, 3.9, -D / 2 - 0.02, 0.8, 1.2, '#e4dac6', null, -1)); o.push(door(0, D / 2 + 0.02, 1, 2.15, wood));
  // Varangue et balcon.
  o.push(part(box(W, 0.14, 1.5, 0, 2.75, D / 2 + 0.75), M.bois, '#7b5a40'), part(box(W, 0.24, 1.6, 0, 0.1, D / 2 + 0.8), M.enduit, '#9b8c7a')); for (const x of [-3.35, -1.15, 1.15, 3.35]) o.push(part(box(0.2, 2.7, 0.2, x, 1.4, D / 2 + 1.35), v ? M.enduit : M.brique, '#d8c4a4'), part(box(0.1, 2.45, 0.1, x, 4.05, D / 2 + 1.4), M.bois, wood)); o.push(part(box(W, 0.08, 0.08, 0, 3.7, D / 2 + 1.42), M.bois, wood)); for (let i = 0; i < 22; i++) o.push(part(box(0.04, 0.85, 0.04, -3.35 + i * 0.319, 3.25, D / 2 + 1.42), M.bois, wood));
  o.push(part(box(W + 0.5, 0.09, 1.8, 0, 5.32, D / 2 + 0.85).rotateX(0), v === 1 ? M.tole : M.tuile, '#85452f'), part(box(0.7, 1.7, 0.7, -2.3, H + 2.7, -0.7), M.brique, '#a5664a'));
  return done(o);
}
function ouest(v) {
  // Petite case en terre ou en planches du Sud et de l'Ouest.
  const W = 4.8, D = 3.7, H = 2.35, o = [part(box(W, H + 0.4, D, 0, H / 2 - 0.2, 0), v === 1 ? M.bois : M.enduit, ['#b8764c', '#8f6b46', '#c99a68'][v], 1), v === 2 ? gable(W, D, H, 0.9, 0.5, M.tole, '#a9a49a', M.enduit, '#c99a68') : hip(W, D, H, 1.75, 0.6, M.chaume, '#a58a5c')];
  o.push(door(-0.5, D / 2 + 0.02, 0.9, 1.85, ['#5b7f86', '#6b4a30', '#7d4433'][v]), window_(1.35, 1.35, D / 2 + 0.02, 0.6, 0.7, '#7b5c3e', '#6b7f56')); for (const x of [-2.2, 2.2]) o.push(part(rod(0.07, 2.3, x, 1.1, D / 2 + 0.75), M.bois, '#6e5538'));
  return done(o);
}
function est(v) {
  // Case betsimisaraka : panneaux de falafa sur courts pilotis, toit de ravinala.
  const W = 5.2, D = 4, H = 2.9, o = [part(box(W, 2.2, D, 0, 1.75, 0), v === 2 ? M.bois : M.chaume, ['#b9975f', '#a98a5a', '#8fa79a'][v], 1), part(box(W + 0.3, 0.12, D + 1.6, 0, 0.62, 0.6), M.bois, '#7d6446'), v === 2 ? gable(W, D, H, 1.2, 0.6, M.tole, '#a35a42', M.bois, '#8fa79a') : hip(W, D, H, 2, 0.75, M.chaume, '#8f7a52')];
  for (const x of [-2.4, 0, 2.4]) for (const z of [-1.8, 1.9]) o.push(part(rod(0.09, 0.9, x, 0.3, z), M.bois, '#5f4a34')); for (const x of [-2.45, 2.45]) o.push(part(rod(0.06, 2.2, x, 1.7, 2.65), M.bois, '#6b553a')); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) o.push(part(box(W * 0.0 + 0.05, 2.1, 0.05, s * (0.9 + i * 0.5), 1.75, D / 2 + 0.03), M.bois, '#7a6242'));
  o.push(part(box(0.9, 1.8, 0.07, 0, 1.6, D / 2 + 0.04), M.bois, '#4d6b5c'), part(box(1.2, 0.2, 0.5, 0, 0.35, D / 2 + 1.65), M.bois, '#6d563a')); return done(o);
}
function boutique(v) {
  // Épicerie : auvent de tôle, volets ouverts, façade peinte.
  const W = 6.8, D = 6, H = 3.4, tone = ['#d8a13c', '#4f94a3', '#c65b45'][v], o = [part(box(W, H + 0.4, D, 0, H / 2 - 0.2, 0), M.enduit, tone, 0.5), part(box(W + 0.02, 0.8, D + 0.02, 0, 0.35, 0), M.enduit, '#7c5a48'), part(box(W + 0.7, 0.1, D + 0.8, 0, H + 0.25, 0).rotateX(0.05), M.tole, '#9d968c'), part(box(W, 0.75, 0.12, 0, H + 0.15, D / 2 + 0.06), M.enduit, ['#a3231f', '#f0e6cf', '#24506b'][v])];
  o.push(part(box(W, 0.06, 1.9, 0, 0, 0.95).rotateX(0.2).translate(0, H - 0.35, D / 2), M.tole, ['#4f7d6b', '#b04a36', '#a8a29a'][v])); for (const x of [-3.2, 3.2]) o.push(part(rod(0.05, 2.7, x, 1.35, D / 2 + 1.75), M.bois, '#54483c'));
  o.push(part(box(2.6, 1.5, 0.1, -1.6, 1.8, D / 2 + 0.01), M.verre, '#20262a'), part(box(2.7, 0.1, 0.5, -1.6, 1, D / 2 + 0.2), M.bois, '#7a5a3c'), door(1.7, D / 2 + 0.02, 1.2, 2.2, '#3f5140')); for (let i = 0; i < 9; i++) o.push(part(box(0.2, 0.24, 0.2, -2.7 + i * 0.27, 1.17, D / 2 + 0.25), M.enduit, ['#d8402f', '#e9c33b', '#3a7d44', '#ece5d5'][i % 4])); return done(o);
}
// Immeuble de la capitale : un étage de 3,1 m, empilé selon la hauteur voulue.
function immeuble(v, floors = 3) {
  const W = 10.4, D = 9.4, F = 3.1, tone = ['#d9cdb4', '#c98f6a', '#a9b7b4'][v], o = [part(box(W, floors * F + 0.8, D, 0, (floors * F) / 2 - 0.4, 0), M.enduit, tone, 1), part(box(W + 0.4, 0.35, D + 0.4, 0, floors * F + 0.1, 0), M.enduit, '#cbbfa8'), part(box(W - 0.1, 0.5, D + 0.06, 0, 3.05, 0), M.enduit, '#8c7d6c')];
  for (const x of [-3.4, 0, 3.4]) o.push(part(box(2.7, 2.3, 0.1, x, 1.25, D / 2 + 0.02), x ? M.tole : M.verre, x ? ['#567a83', '#7b7f86', '#a2503c'][v] : '#20282c')); o.push(part(box(W, 0.08, 1.4, 0, 2.8, D / 2 + 0.7), M.tole, '#9a8f80'));
  for (let f = 1; f < floors; f++) { const y = f * F; for (const x of [-3.6, -1.2, 1.2, 3.6]) o.push(window_(x, y + 1.5, D / 2 + 0.02, 1, 1.45, '#ede4d2', v === 1 ? '#54705f' : null), window_(x, y + 1.5, -D / 2 - 0.02, 0.9, 1.2, '#ddd3bf', null, -1)); for (const z of [-2.6, 0.4, 3]) for (const s of [-1, 1]) o.push(part(box(0.06, 1.3, 0.95, s * (W / 2 + 0.01), y + 1.5, z), M.verre, '#1f282e')); if (v !== 1) { o.push(part(box(W * 0.6, 0.12, 1, 0, y, D / 2 + 0.5), M.enduit, '#b9ad98'), part(box(W * 0.6, 0.07, 0.07, 0, y + 0.95, D / 2 + 0.96), M.bois, '#4b4f52')); for (let i = 0; i <= 14; i++) o.push(part(box(0.03, 0.9, 0.03, -W * 0.3 + (i * W * 0.6) / 14, y + 0.5, D / 2 + 0.96), M.bois, '#4b4f52')); } }
  o.push(part(rod(0.6, 1.3, 3, floors * F + 0.9, -2, 12), M.enduit, '#23262a'), part(box(2.4, 1.9, 2.4, -2.6, floors * F + 1.1, -2), M.enduit, tone)); return done(o);
}
function eglise() {
  const W = 7.6, D = 14, H = 5.6, t = '#dcc7a0', o = [part(box(W, H + 0.5, D, 0, H / 2 - 0.25, -1), M.brique, '#b67552', 1), gable(D, W, H, 3.6, 0.5, M.tole, '#8b4b39', M.brique, '#b67552').map((g) => { g.rotateY(Math.PI / 2).translate(0, 0, -1); return g; }), part(box(3.2, 11, 3.2, 0, 5.3, D / 2 - 0.4), M.brique, '#b67552', 1), part(new THREE.ConeGeometry(2.5, 4.6, 4).rotateY(Math.PI / 4).translate(0, 13.1, D / 2 - 0.4), M.tole, '#7e4636'), part(box(0.1, 1.5, 0.1, 0, 16, D / 2 - 0.4), M.bois, '#e8e2d2'), part(box(0.8, 0.1, 0.1, 0, 16.2, D / 2 - 0.4), M.bois, '#e8e2d2'), part(box(3.4, 0.3, 3.4, 0, 10.6, D / 2 - 0.4), M.enduit, t), door(0, D / 2 + 1.22, 1.6, 2.9, '#5a3b28')];
  o.push(part(box(1, 1.8, 0.1, 0, 8.9, D / 2 + 1.21), M.verre, '#1d2226')); for (const z of [-5, -2.4, 0.2, 2.8]) for (const s of [-1, 1]) o.push(part(box(0.1, 2.6, 0.9, s * (W / 2 + 0.01), 3, z), M.verre, '#25323a'), part(box(0.35, 4.4, 0.4, s * (W / 2 + 0.12), 2.2, z + 1.3), M.brique, '#a9674a')); return done(o);
}
const builders = { merina, ouest, est, boutique, immeuble, eglise }, made = new Map();
export const house = (style, v, floors) => { const k = `${style}${v}${floors}`; if (!made.has(k)) made.set(k, builders[style](v, floors)); return made.get(k); };

// Petits éléments : habitants, zébus, véhicules, étals.
const capsule = (r, h, x, y, z, rx = 0, rz = 0) => new THREE.CapsuleGeometry(r, h, 3, 8).rotateX(rx).rotateZ(rz).translate(x, y, z), ball = (r, x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, 10, 7).scale(sx, sy, sz).translate(x, y, z);
function person(v) {
  const skin = '#6d4630', o = [part(ball(0.115, 0, 1.6, 0, 0.92, 1.12, 1), M.peau, skin), part(ball(0.122, 0, 1.64, -0.025, 0.96, 1, 1), M.peau, '#15100d'), part(capsule(0.05, 0.08, 0, 1.45, 0), M.peau, skin)];
  if (v === 0) o.push(part(capsule(0.17, 0.36, 0, 1.18, 0), M.peau, '#ffffff', 1), [-1, 1].map((s) => [part(capsule(0.075, 0.62, s * 0.09, 0.45, 0), M.peau, '#3a4354'), part(box(0.1, 0.07, 0.24, s * 0.09, 0.04, 0.04), M.peau, '#1d1a18')]), part(capsule(0.05, 0.42, 0.29, 1.5, 0.02, 0, -2.5), M.peau, skin), part(capsule(0.05, 0.42, -0.25, 1.1, 0.02, 0, -0.2), M.peau, skin));
  // Femme en lamba, et homme au chapeau de paille.
  if (v === 1) o.push(part(new THREE.CylinderGeometry(0.16, 0.26, 0.95, 10).translate(0, 0.52, 0), M.peau, '#ffffff', 1), part(capsule(0.16, 0.32, 0, 1.2, 0), M.peau, '#e9dcc4', 0.35), [-1, 1].map((s) => part(capsule(0.045, 0.4, s * 0.23, 1.12, 0.04, 0.2, s * 0.16), M.peau, skin)), part(new THREE.CylinderGeometry(0.22, 0.14, 0.17, 12).translate(0, 1.84, 0), M.chaume, '#b58e54'));
  if (v === 2) o.push(part(capsule(0.17, 0.36, 0, 1.18, 0), M.peau, '#ffffff', 1), [-1, 1].map((s) => [part(capsule(0.07, 0.6, s * 0.09, 0.45, 0), M.peau, '#6b5a45'), part(capsule(0.05, 0.44, s * 0.32, 1.52, 0.04, 0, -s * 2.45), M.peau, skin)]), part(new THREE.CylinderGeometry(0.27, 0.28, 0.02, 14).translate(0, 1.72, 0), M.chaume, '#d9bd84'), part(new THREE.CylinderGeometry(0.11, 0.13, 0.12, 12).translate(0, 1.78, 0), M.chaume, '#d9bd84'));
  return done(o);
}
function zebu() {
  const o = [part(new THREE.CapsuleGeometry(0.36, 1.05, 5, 12).rotateX(Math.PI / 2).scale(0.86, 1, 1).translate(0, 1.02, 0), M.peau, '#ffffff', 1), part(ball(0.25, 0, 1.45, 0.42, 0.7, 1.05, 1), M.peau, '#ffffff', 1), part(capsule(0.17, 0.35, 0, 1.18, 0.92, 0.95), M.peau, '#ffffff', 1), part(new THREE.CapsuleGeometry(0.12, 0.3, 4, 9).rotateX(1.9).translate(0, 1.3, 1.24), M.peau, '#f4ece2', 1), part(ball(0.1, 0, 1.18, 1.44), M.peau, '#3a2b24'), part(box(0.05, 0.75, 0.05, 0, 0.95, -0.95), M.peau, '#3b2c22')];
  for (const s of [-1, 1]) { for (const z of [0.5, -0.55]) o.push(part(capsule(0.075, 0.62, s * 0.2, 0.42, z), M.peau, '#e9ded0', 1)); o.push(part(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(s * 0.08, 1.42, 1.12), new THREE.Vector3(s * 0.42, 1.5, 1.12), new THREE.Vector3(s * 0.36, 1.95, 1.05)), 6, 0.032, 6), M.peau, '#d8cdb4'), part(box(0.2, 0.09, 0.04, s * 0.2, 1.34, 1.12), M.peau, '#d8c4b0', 1)); }
  return done(o);
}
const wheels = (r, w, x, zs) => zs.flatMap((z) => [-1, 1].map((s) => [part(new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2).translate(s * x, r, z), M.peau, '#17181a'), part(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 12).rotateZ(Math.PI / 2).translate(s * x, r, z), M.tole, '#a7aaab')]));
const shape = (pts, w) => { const s = new THREE.Shape(); pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y))); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 }).rotateY(-Math.PI / 2).translate(w / 2, 0, 0); };
function taxi() {
  // Taxi-brousse : minibus à galerie chargée de ballots.
  const o = [part(shape([[-2.4, 0.42], [2.25, 0.42], [2.4, 0.95], [2.05, 1.2], [1.6, 2.02], [-2.38, 2.05]], 1.66), M.peau, '#ffffff', 1), part(box(1.8, 0.24, 4.7, 0, 0.62, 0), M.peau, '#ece6d8'), part(box(1.79, 0.55, 3.3, 0, 1.6, -0.5), M.verre, '#182026'), part(box(1.5, 0.62, 0.06, 0, 1.6, 1.92).rotateX(0), M.verre, '#182026'), part(box(1.5, 0.55, 0.06, 0, 1.6, -2.44), M.verre, '#182026'), part(box(1.8, 0.2, 0.14, 0, 0.5, 2.42), M.peau, '#202224'), wheels(0.34, 0.2, 0.8, [1.5, -1.5])];
  for (const s of [-1, 1]) { o.push(part(ball(0.12, s * 0.62, 0.86, 2.4, 1, 1, 0.5), M.lampe, '#f7f0da'), part(box(0.05, 0.05, 4, s * 0.75, 2.3, -0.3), M.tole, '#55585a')); for (const z of [-2, -0.7, 0.6, 1.5]) o.push(part(box(0.04, 0.24, 0.04, s * 0.75, 2.2, z), M.tole, '#55585a')); }
  [[0.4, -1.6, '#3f6f9a'], [-0.35, -1.5, '#b2472f'], [0, -0.7, '#c9a64a'], [0.3, 0.2, '#5d7a45'], [-0.4, 0.3, '#8a6a48'], [0, 1, '#a88b63']].forEach(([x, z, c], i) => o.push(part(ball(0.4, x, 2.36 + (i % 2) * 0.05, z, 1, 0.62, 0.95), M.peau, c))); return done(o);
}
function berline() {
  const o = [part(shape([[-1.75, 0.35], [1.8, 0.35], [1.88, 0.72], [1.7, 0.92], [0.75, 1], [0.2, 1.5], [-1.25, 1.52], [-1.78, 0.98]], 1.38), M.peau, '#ffffff', 1), part(box(1.49, 0.36, 1.35, 0, 1.23, -0.45), M.verre, '#161d22'), part(new THREE.BoxGeometry(1.25, 0.5, 0.05).rotateX(-0.75).translate(0, 1.25, 0.56), M.verre, '#161d22'), part(box(1.25, 0.34, 0.06, 0, 1.24, -1.56).rotateX(0), M.verre, '#161d22'), part(box(1.52, 0.13, 0.12, 0, 0.45, 1.9), M.tole, '#c9ccce'), part(box(1.52, 0.13, 0.12, 0, 0.45, -1.82), M.tole, '#c9ccce'), wheels(0.29, 0.16, 0.68, [1.16, -1.16])];
  for (const s of [-1, 1]) o.push(part(ball(0.12, s * 0.5, 0.75, 1.88, 1, 1, 0.5), M.lampe, '#f7f0da'), part(box(0.16, 0.12, 0.05, s * 0.58, 0.78, -1.82), M.peau, '#a31812')); return done(o);
}
function stall() { const o = [part(box(1.9, 0.07, 0.95, 0, 0.8, 0), M.bois, '#8a6a46'), part(new THREE.BoxGeometry(2.3, 0.04, 1.7).rotateX(0.14).translate(0, 2.05, 0.1), M.peau, '#ffffff', 1)]; for (const x of [-0.95, 0.95]) for (const z of [-0.55, 0.65]) o.push(part(rod(0.03, 2.05, x, 1.02, z, 5), M.bois, '#6a5138')); const f = ['#d4542b', '#e6b32e', '#5a8f3a', '#b3262a', '#e8d9b0', '#8a4b8f']; for (let i = 0; i < 6; i++) for (let k = 0; k < 3; k++) o.push(part(ball(0.12, -0.76 + i * 0.3 + (k === 1 ? 0.07 : 0), 0.9 + (k === 1 ? 0.1 : 0), -0.2 + k * 0.2, 1, 0.8, 1), M.peau, f[i])); return done(o); }
const pole = () => done([part(new THREE.CylinderGeometry(0.1, 0.15, 7.6, 8).translate(0, 3.6, 0), M.bois, '#7a6a56'), part(box(2, 0.1, 0.12, 0, 7, 0), M.bois, '#6a5a48'), [-0.9, 0, 0.9].map((x) => part(rod(0.05, 0.2, x, 7.15, 0, 6), M.enduit, '#d8d8d2'))]);
const lamp = () => done([part(new THREE.CylinderGeometry(0.06, 0.09, 6.4, 8).translate(0, 3.2, 0), M.tole, '#6d7478'), part(new THREE.CylinderGeometry(0.04, 0.04, 1.7, 6).rotateZ(Math.PI / 2 - 0.15).translate(-0.8, 6.5, 0), M.tole, '#6d7478'), part(box(0.55, 0.1, 0.24, -1.6, 6.58, 0), M.tole, '#5b6165'), part(box(0.45, 0.03, 0.18, -1.6, 6.51, 0), M.lampe, '#fff2d0')]);
const stone = () => done([part(box(0.34, 0.62, 0.2, 0, 0.25, 0), M.enduit, '#efece2'), part(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 14, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateY(0).translate(0, 0.56, 0), M.enduit, '#b3231f')]);
export const PROPS = { person0: () => person(0), person1: () => person(1), person2: () => person(2), zebu, taxi, berline, stall, pole, lamp, stone };
export const prop = (k) => { if (!made.has(k)) made.set(k, PROPS[k]()); return made.get(k); };

// Flore propre à l'île, modelée : baobab, ravinala, bananier, arbre pieuvre.
const V = (x, y, z) => new THREE.Vector3(x, y, z);
// Feuille large pliée le long de la nervure.
function blade(len, w, bend, seg = 5) { const p = [], ix = []; for (let i = 0; i <= seg; i++) { const t = i / seg, h = Math.sin(Math.min(1, t * 1.06) * Math.PI) ** 0.55 * w * 0.5 + 0.02, y = len * (t - bend * t * t * 0.35), z = bend * len * t * t * 0.75; p.push(-h, y - h * 0.18, z + h * 0.35, 0, y, z, h, y - h * 0.18, z + h * 0.35); if (i < seg) { const a = i * 3; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; }
function baobab() {
  const prof = [[1.62, -0.6], [1.5, 0], [1.34, 0.8], [1.28, 2.5], [1.33, 5], [1.2, 7.5], [1.02, 9.6], [0.8, 10.8], [0.35, 11.3], [0, 11.4]].map(([r, y]) => new THREE.Vector2(r, y)), g = new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(16), 18), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), y = p.getY(i), k = 1 + 0.05 * Math.sin(a * 5 + y * 0.3) + 0.035 * Math.sin(a * 9 - y * 0.8); p.setX(i, p.getX(i) * k + 0.12 * Math.sin(y * 0.35)); p.setZ(i, p.getZ(i) * k); } g.computeVertexNormals();
  const o = [part(g, M.bois, '#a48b78', 0)];
  for (let i = 0; i < 9; i++) { const a = i * 0.698 + (i % 2) * 0.3, L = 2.6 + (i % 3) * 0.7, u = 0.35 + (i % 4) * 0.2, e = V(Math.cos(a) * L, 10.6 + L * u, Math.sin(a) * L), c = new THREE.QuadraticBezierCurve3(V(Math.cos(a) * 0.5, 10.2, Math.sin(a) * 0.5), V(Math.cos(a) * L * 0.6, 10.7, Math.sin(a) * L * 0.6), e); o.push(part(new THREE.TubeGeometry(c, 5, 0.17, 6), M.bois, '#97806d')); for (let k = 0; k < 3; k++) { const b = a + (k - 1) * 0.6, q = V(e.x + Math.cos(b) * 0.8, e.y + 0.35 + k * 0.1, e.z + Math.sin(b) * 0.8); o.push(part(new THREE.TubeGeometry(new THREE.LineCurve3(e, q), 1, 0.06, 5), M.bois, '#8d7765'), part(ball(0.62, q.x, q.y + 0.1, q.z, 1.25, 0.42, 1.25), M.chaume, '#5f7534', 1), part(ball(0.45, q.x + 0.5 * Math.cos(b + 1), q.y + 0.2, q.z + 0.5 * Math.sin(b + 1), 1.2, 0.4, 1.2), M.chaume, '#6d833c', 1)); } }
  return done(o);
}
function ravinala() { const o = [part(new THREE.CylinderGeometry(0.17, 0.24, 3.4, 9).translate(0, 1.6, 0), M.bois, '#7d6e54')]; for (let i = 0; i < 15; i++) { const a = -1.38 + (i / 14) * 2.76, s = Math.sin(a), k = Math.cos(a), L = 2.1; o.push(part(new THREE.CylinderGeometry(0.035, 0.07, L, 5).translate(0, L / 2, 0).rotateZ(-a).translate(0, 3.1, (i % 2) * 0.05), M.bois, '#8fa04c')); o.push(part(blade(2.5, 0.72, 0.28 + Math.abs(a) * 0.2).rotateY(i % 2 ? 0.5 : -0.5).rotateZ(-a).translate(s * L, 3.1 + k * L, 0), M.chaume, i % 3 ? '#5f8c35' : '#6f9a3d', 0.6)); } return done(o); }
function banane() { const o = [part(new THREE.CylinderGeometry(0.11, 0.16, 1.7, 8).translate(0, 0.8, 0), M.bois, '#8d9450')]; for (let i = 0; i < 9; i++) o.push(part(blade(1.9 + (i % 3) * 0.25, 0.52, 0.75 + (i % 3) * 0.28).rotateX(0.35 + (i % 2) * 0.2).rotateY(i * 2.4).translate(0, 1.6, 0), M.chaume, i % 2 ? '#5f9a35' : '#7bab42', 0.5)); return done(o); }
function pieuvre() { const o = []; for (let i = 0; i < 11; i++) { const a = i * 2.4, r = 0.4 + (i % 4) * 0.42, h = 4.2 + (i % 3) * 1.1; o.push(part(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V(0, 0.2, 0), V(Math.cos(a) * r * 0.9, h * 0.35, Math.sin(a) * r * 0.9), V(Math.cos(a) * r * 1.9, h, Math.sin(a) * r * 1.9)), 7, 0.09, 6), M.chaume, i % 2 ? '#77805a' : '#868a62', 0.5)); } o.push(part(new THREE.CylinderGeometry(0.2, 0.28, 0.9, 8).translate(0, 0.3, 0), M.bois, '#7d6f5c')); return done(o); }
const FLORA = { baobab, ravinala, banane, pieuvre };
export const plant = (k) => { if (!made.has(k)) made.set(k, FLORA[k]()); return made.get(k); };

// Matière unique : les motifs (briques, tuiles, tôle, chaume, planches) sont calculés, sans texture.
export function fabric({ night, alive = false, double = false }) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.55, side: double ? THREE.DoubleSide : THREE.FrontSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aKind; varying float vKind; varying vec2 vM; varying float vSeed; uniform float uTime;')
      .replace('#include <color_vertex>', `vColor.rgb = color.rgb; vKind = aKind.x; vM = uv; vSeed = 0.;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.), instanceColor.rgb, aKind.y);
        #endif
        #ifdef USE_INSTANCING
          vSeed = fract(instanceMatrix[3].x*.137+instanceMatrix[3].z*.311);
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${alive ? '{ float ph = fract(instanceMatrix[3].x*.37+instanceMatrix[3].z*.71)*6.28, up = smoothstep(.9,1.7,position.y); transformed.y += abs(sin(uTime*4.2+ph))*.045; transformed.x += sin(uTime*2.1+ph)*.05*up; if(abs(position.x)>.26) transformed.y += sin(uTime*7.+ph)*.09*up; }' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vKind, vSeed; varying vec2 vM; float fh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); } float fn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(fh(i),fh(i+vec2(1.,0.)),f.x),mix(fh(i+vec2(0.,1.)),fh(i+vec2(1.,1.)),f.x),f.y); }
      float gloss = 0., lit = 0.;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { int k = int(vKind+.5); float far_ = length(vViewPosition), near_ = 1.-smoothstep(14.,45.,far_), dirt = fn(vM*.7+vSeed*20.); vec3 c = diffuseColor.rgb;
        if(k==0){ c *= .84+.24*dirt; c = mix(c, vec3(.36,.17,.09), .4*smoothstep(1.1,0.,vM.y)*(.4+.6*fn(vM*3.))); c *= 1.-.18*smoothstep(.55,.9,fn(vec2(vM.x*4.,vM.y*.5))); }
        if(k==1){ vec2 b = vM/vec2(.24,.085); b.x += .5*mod(floor(b.y),2.); vec2 f = fract(b); float j = min(min(f.x,1.-f.x)*.24,min(f.y,1.-f.y)*.085), m = 1.-smoothstep(.005,.013,j); c *= mix(1.,.72+.5*fh(floor(b)),near_); c = mix(c, vec3(.52,.42,.33), m*.75*near_); c *= .8+.3*dirt; c = mix(c, vec3(.33,.15,.08), .35*smoothstep(1.2,0.,vM.y)); }
        if(k==2){ vec2 b = vM/vec2(.2,.3); b.x += .5*mod(floor(b.y),2.); vec2 f = fract(b); c *= mix(.95,.7+.5*fh(floor(b)),near_)*(.72+.4*smoothstep(0.,.35,f.y)*smoothstep(0.,.2,min(f.x,1.-f.x))); c *= .75+.4*dirt; }
        if(k==3){ float w = sin(vM.x*62.); c *= mix(1.,.8+.24*w,near_); float rust = smoothstep(.48,.78,fn(vec2(vM.x*1.3,vM.y*.6)+vSeed*30.)); c = mix(c, vec3(.27,.11,.05), rust*.75); gloss = .4*(1.-rust); }
        if(k==4){ float t = fn(vec2(vM.x*26.,vM.y*3.)), r = fract(vM.y*2.1+fn(vM*5.)*.3); c *= mix(1.,(.68+.5*t)*(.8+.3*r),max(.35,near_)); c *= .85+.25*dirt; }
        if(k==5){ float g = fn(vec2(vM.x*9.,vM.y*1.2)+fn(vM*2.)*.6); c *= .74+.42*g; }
        if(k==6){ gloss = .93; ${night ? '{ vec2 w = fract(vM*vec2(.42,.33)); lit = step(.62,fract(vSeed*7.3+fh(floor(vM*vec2(.42,.33)))))*(.22+.3*smoothstep(0.,.5,w.y))*(.7+.5*fn(vM*3.)); }' : ''} }
        if(k==7) c *= .92+.12*fn(vM*9.);
        if(k==8) lit = ${night ? '3.5' : '0.'};
        diffuseColor.rgb = c; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor,.07,gloss);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lit*vec3(1.,.62,.27)*1.6;');
  };
  mat.customProgramCacheKey = () => `mada-${night}-${alive}`;
  return mat;
}
