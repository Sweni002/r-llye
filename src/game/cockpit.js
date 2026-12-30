import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, tube } from './hardsurface.js';
import { HUB, RIM, TILT, cabinLight, cabinMaterials, labels } from './cabin.js';
import { createHand } from './hands.js';
import { createWindscreen, sideGlass } from './windscreen.js';

// Habitacle de rallye, repère de la caisse : x vers la gauche, y vers le haut, z vers l'avant. Pilote à gauche.
export const EYE = new THREE.Vector3(0.36, 1.13, -0.1);
const V = (...a) => new THREE.Vector3(...a), PI = Math.PI;

// UV en mètres : selon la face dominante, ou ceux de la forme d'origine remis à l'échelle (keep).
function metres(g) {
  const k = g.userData.keep, n = g.index ? g.toNonIndexed() : g, p = n.attributes.position, q = n.attributes.normal, uv = new Float32Array(p.count * 2), o = n.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    if (k) { uv[i * 2] = o.getX(i) * k[0]; uv[i * 2 + 1] = o.getY(i) * k[1]; continue; }
    const x = Math.abs(q.getX(i)), y = Math.abs(q.getY(i)), z = Math.abs(q.getZ(i));
    uv[i * 2] = x > y && x > z ? p.getZ(i) : p.getX(i); uv[i * 2 + 1] = y > x && y > z ? p.getZ(i) : p.getY(i);
  }
  n.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const a of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(a)) n.deleteAttribute(a);
  n.clearGroups(); return n;
}
const keep = (g, u, v) => { g.userData.keep = [u, v]; return g; };
const outline = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y, cx, cy], i) => (i ? (cx === undefined ? s.lineTo(x, y) : s.quadraticCurveTo(cx, cy, x, y)) : s.moveTo(x, y))); return s; };
const extrude = (s, depth, bevel) => new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 16 }).translate(0, 0, bevel);
// Volume extrudé d'un profil (z, y) sur la largeur, arêtes arrondies.
const slab = (profile, x0, x1, bevel = 0.012) => new THREE.ExtrudeGeometry(outline(profile), { depth: x1 - x0 - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 18 }).rotateY(-PI / 2).translate(x1 - bevel, 0, 0);
const pipe = (pts, r, seg = 30) => { const c = new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), false, 'catmullrom', 0.25); return keep(new THREE.TubeGeometry(c, seg, r, 16), c.getLength(), 2 * PI * r); };
const rounded = (w, h, r) => outline([[-w / 2 + r, -h / 2], [w / 2 - r, -h / 2], [w / 2, -h / 2 + r, w / 2, -h / 2], [w / 2, h / 2 - r], [w / 2 - r, h / 2, w / 2, h / 2], [-w / 2 + r, h / 2], [-w / 2, h / 2 - r, -w / 2, h / 2], [-w / 2, -h / 2 + r], [-w / 2 + r, -h / 2, -w / 2, -h / 2]]);
// Pièces tournées vers le pilote (face avant en -z).
const cyl = (r0, r1, d, x, y, z, seg = 24) => new THREE.CylinderGeometry(r1, r0, d, seg).rotateX(-PI / 2).translate(x, y, z);
const ring = (r, t, x, y, z) => new THREE.TorusGeometry(r, t, 8, 30).translate(x, y, z);
// Vis à tête bombée, empreinte six pans creuse.
const screw = (x, y, z, r = 0.005) => [new THREE.LatheGeometry([[0.45, -0.12], [0.5, -0.34], [0.85, -0.3], [1, 0]].map(([a, b]) => new THREE.Vector2(a * r, b * r * 1.6)), 18).rotateX(PI / 2).translate(x, y, z), new THREE.CircleGeometry(r * 0.46, 6).rotateY(PI).translate(x, y, z - r * 0.1)];
// Molette crantée avec repère.
function knob(r, d, x, y, z) { const s = new THREE.Shape(); for (let i = 0; i <= 72; i++) { const a = (i / 72) * PI * 2, q = r * (i % 3 === 0 ? 0.93 : 1); s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } return extrude(s, d, r * 0.09).translate(x, y, z - d); }

function drawScreen(g, s) {
  g.fillStyle = '#04070a'; g.fillRect(0, 0, 512, 256);
  // Bande de régime, chiffres du bas, grand rapport au centre.
  for (let i = 0; i < 40; i++) { const on = i / 40 < s.rpm; g.fillStyle = on ? (i > 34 ? '#ff2a1c' : i > 27 ? '#ffb020' : '#35e07a') : '#142027'; g.fillRect(12 + i * 12.3, 12, 9.5, 30 + (i > 27 ? 6 : 0)); }
  g.fillStyle = '#7d92a0'; g.font = '600 13px Arial'; g.textAlign = 'left'; for (let i = 0; i < 9; i++) g.fillText(i, 12 + i * 60, 66);
  g.textAlign = 'center'; g.fillStyle = s.rpm > 0.93 ? '#ff4030' : '#f4f8fa'; g.font = '800 140px Arial'; g.fillText(s.gear, 256, 196);
  const cell = (x, y, name, value, color = '#e8eef2') => { g.textAlign = 'left'; g.fillStyle = '#6f8592'; g.font = '600 15px Arial'; g.fillText(name, x, y); g.fillStyle = color; g.font = '700 33px Arial'; g.fillText(value, x, y + 32); };
  cell(16, 96, 'KM/H', s.speed); cell(16, 156, 'EAU °C', s.water, s.water > 104 ? '#ff5a3c' : undefined); cell(380, 96, 'TOUR', s.lap); cell(380, 156, 'HUILE BAR', s.oil);
  g.fillStyle = '#16222a'; g.fillRect(16, 214, 480, 26); g.fillStyle = '#2f9bff'; g.fillRect(16, 214, 480 * s.nitro, 26); g.fillStyle = '#eaf4ff'; g.font = '700 16px Arial'; g.fillText('NOS', 24, 233); g.textAlign = 'right'; g.fillText(s.time, 488, 233);
  if (s.alert) { g.fillStyle = '#d61f16'; g.fillRect(176, 206, 160, 38); g.fillStyle = '#fff'; g.font = '800 22px Arial'; g.textAlign = 'center'; g.fillText(s.alert, 256, 233); }
}

const SWITCHES = ['PHARES', 'POMPE', 'ANTI-LAG', 'VENTIL', 'RAMPE', 'DÉSEMB.', 'RADIO', 'CARTE'];
function panelTexture() {
  return labels(1024, 768, (g) => {
    g.fillStyle = '#1b1d20'; g.fillRect(0, 0, 1024, 768); for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},.05)`; g.fillRect(Math.random() * 1024, Math.random() * 768, 2, 2); }
    g.textAlign = 'center'; g.fillStyle = '#dfe3e6'; g.font = '700 27px Arial'; SWITCHES.forEach((t, i) => g.fillText(t, 128 + (i % 4) * 256, 226 + (i > 3 ? 262 : 0)));
    g.strokeStyle = 'rgba(220,226,230,.35)'; g.lineWidth = 3; for (let i = 0; i < 8; i++) g.strokeRect(20 + (i % 4) * 256, 22 + (i > 3 ? 262 : 0), 216, 218);
    g.fillText('CONTACT', 150, 740); g.fillText('DÉMARRER', 420, 740); g.fillText('DIFF', 660, 740); g.fillText('CARTO', 890, 740);
    for (const x of [660, 890]) for (let i = 0; i < 9; i++) { const a = -2.4 + i * 0.6; g.beginPath(); g.moveTo(x + Math.sin(a) * 66, 634 - Math.cos(a) * 66); g.lineTo(x + Math.sin(a) * 80, 634 - Math.cos(a) * 80); g.stroke(); }
  });
}
const faced = (tex, w, h, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateY(PI).translate(x, y, z), mat); m.material.map = tex; return m; };

export function createCockpit(accent = '#2f9bd8') {
  const root = new THREE.Group(), light = cabinLight(), mats = cabinMaterials(light, accent), extra = [];
  const add = (parent, mat, ...g) => { const m = new THREE.Mesh(mergeGeometries(g.flat(Infinity).map(metres)), mats[mat]); m.receiveShadow = true; parent.add(m); return m; };
  const lit = (o) => { const m = light.patch(new THREE.MeshStandardMaterial(o)); extra.push(m); return m; }, glow = (o) => { const m = new THREE.MeshBasicMaterial(o); extra.push(m); return m; };

  // ——— Planche de bord : coque floquée antireflet, bourrelet cousu, bandeau en carbone.
  add(root, 'flock', slab([[1.02, 0.895], [0.72, 0.934], [0.575, 0.94], [0.525, 0.918, 0.532, 0.94], [0.535, 0.888], [1.02, 0.85]], -0.77, 0.77, 0.012), slab([[0.74, 0.95], [0.56, 0.982], [0.492, 0.974, 0.51, 0.984], [0.5, 0.958], [0.56, 0.945], [0.74, 0.92]], 0.232, 0.488, 0.009));
  add(root, 'carbon', slab([[0.98, 0.885], [0.556, 0.885], [0.55, 0.8], [0.575, 0.745], [0.98, 0.74]], -0.76, 0.76, 0.006));
  add(root, 'plastic', slab([[0.98, 0.752], [0.572, 0.752], [0.585, 0.72], [0.66, 0.66], [0.98, 0.64]], -0.76, 0.76, 0.01), box(1.54, 0.72, 0.03, 0, 0.55, 0.93, 0.006), box(0.12, 0.52, 0.5, 0.7, 0.5, 0.74, 0.03), box(0.12, 0.52, 0.5, -0.7, 0.5, 0.74, 0.03));
  // Joints creux entre les panneaux, piqûres le long du bourrelet.
  add(root, 'rubber', slab([[0.99, 0.892], [0.545, 0.892], [0.545, 0.884], [0.99, 0.884]], -0.765, 0.765, 0.002), [-0.42, 0.13, 0.6].map((x) => box(0.003, 0.135, 0.03, x, 0.815, 0.561, 0.001)));
  { const l = []; for (let x = -0.745; x < 0.75; x += 0.0095) for (const [y, z] of [[0.9398, 0.572], [0.937, 0.557]]) if (x < 0.226 || x > 0.494) l.push(new THREE.CapsuleGeometry(0.00075, 0.0046, 2, 5).rotateZ(PI / 2 + 0.16).translate(x, y + 0.0006, z)); add(root, 'stitch', l); }
  add(root, 'steel', [-0.72, -0.45, -0.39, 0.1, 0.16, 0.57, 0.63, 0.73].flatMap((x) => [0.866, 0.77].flatMap((y) => screw(x, y, 0.5465 + (y < 0.8 ? 0.004 : 0), 0.005))));
  // Buses de désembuage : cadre, lamelles, fond noir.
  for (const [x, z, a] of [[0.6, 0.7, 0.22], [-0.55, 0.7, -0.22], [-0.02, 0.76, 0]]) {
    const put = (g) => g.rotateX(0.08).rotateY(a).translate(x, 0.94, z);
    add(root, 'smooth', put(new THREE.TorusGeometry(0.052, 0.0055, 10, 44).rotateX(PI / 2).scale(1.25, 1, 0.62)), [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => put(box(0.0024, 0.011, 0.062 * Math.sqrt(1 - (k / 4.7) ** 2), 0, 0, 0, 0.0008).rotateZ(0.5).translate(k * 0.013, 0.001, 0)))); add(root, 'rubber', put(new THREE.CylinderGeometry(0.05, 0.05, 0.004, 32).scale(1.25, 1, 0.62)));
  }
  // Écran numérique dans son cadre, sous la casquette.
  const pod = new THREE.Group(); pod.position.set(0.36, 0.892, 0.503); pod.rotation.x = 0.36; root.add(pod);
  const frame = rounded(0.215, 0.118, 0.012); frame.holes.push(rounded(0.187, 0.0915, 0.005)); add(pod, 'smooth', extrude(frame, 0.018, 0.002).translate(0, 0, -0.006)); add(pod, 'plastic', box(0.205, 0.108, 0.05, 0, 0, 0.036, 0.008)); add(pod, 'steel', [1, -1].flatMap((a) => [1, -1].flatMap((b) => screw(a * 0.1005, b * 0.052, -0.006, 0.0034))));
  let ctx; const display = labels(512, 256, (g) => { ctx = g; g.fillRect(0, 0, 512, 256); }), face = faced(display, 0.189, 0.0945, 0, 0, 0.001, glow({ color: 0xffffff })); pod.add(face);
  const cover = new THREE.Mesh(new THREE.PlaneGeometry(0.189, 0.0945).rotateY(PI).translate(0, 0, -0.001), light.patch(new THREE.MeshPhysicalMaterial({ color: '#000000', roughness: 0.12, transparent: true, opacity: 0.12, depthWrite: false }))); extra.push(cover.material); pod.add(cover);

  // ——— Pupitre central : interrupteurs à levier, sécurité, molettes, voyants actifs.
  const unit = new THREE.Group(); unit.position.set(0.0, 0.79, 0.515); unit.rotation.set(0.32, 0.2, 0, 'YXZ'); root.add(unit);
  add(unit, 'black', box(0.268, 0.206, 0.045, 0, 0, 0.024, 0.006)); const plateTex = panelTexture(), plate = faced(plateTex, 0.256, 0.192, 0, 0, 0.0004, lit({ roughness: 0.55 })); plate.receiveShadow = true; unit.add(plate); add(unit, 'steel', [1, -1].flatMap((a) => [1, -1].flatMap((b) => screw(a * 0.1295, b * 0.0985, 0.001, 0.0035))));
  const lamps = [], px = (u) => (0.5 - u / 1024) * 0.256, py = (v) => (0.5 - v / 768) * 0.192, lever = [], collar = [];
  for (let i = 0; i < 8; i++) { const x = px(128 + (i % 4) * 256), y = py(118 + (i > 3 ? 262 : 0)), up = i % 3 ? 1 : -1; collar.push(cyl(0.0072, 0.0066, 0.004, x, y, -0.002, 6), cyl(0.0046, 0.0042, 0.006, x, y, -0.006)); lever.push(new THREE.LatheGeometry([[0.0014, 0], [0.0017, 0.01], [0.003, 0.02], [0.0031, 0.0235], [0.0018, 0.026], [0, 0.0265]].map(([a, b]) => new THREE.Vector2(a, b)), 14).rotateX(-PI / 2 + up * 0.48).translate(x, y, -0.007)); const m = glow({ color: 0 }), l = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 12, 8).scale(1, 1, 0.5), m); l.position.set(x - 0.02, y + 0.019, -0.0005); unit.add(l); lamps.push(m); collar.push(ring(0.0031, 0.0006, x - 0.02, y + 0.019, -0.0004)); }
  add(unit, 'steel', collar, lever); { const y = py(634); add(unit, 'red', cyl(0.0125, 0.0115, 0.011, px(420), y, -0.006), slab([[-0.001, -0.015], [-0.004, 0.004], [-0.02, 0.019], [-0.026, 0.018], [-0.012, -0.004], [-0.005, -0.015]], px(150) - 0.008, px(150) + 0.008, 0.001).translate(0, y, 0)); add(unit, 'alu', ring(0.0145, 0.002, px(420), y, -0.001), ring(0.0135, 0.0012, px(660), y, -0.001), ring(0.0135, 0.0012, px(890), y, -0.001)); add(unit, 'smooth', knob(0.0118, 0.015, px(660), y, 0), knob(0.0118, 0.015, px(890), y, 0)); add(unit, 'white', box(0.0014, 0.008, 0.001, px(660), y + 0.006, -0.0153, 0.0003), box(0.0014, 0.008, 0.001, px(890) - 0.004, y + 0.004, -0.0153, 0.0003).rotateZ(0)); }
  // Carnet du copilote : écran de navigation, coupe-circuit et tirette d'extincteur.
  const navTex = labels(256, 160, (g) => { g.fillStyle = '#060b0f'; g.fillRect(0, 0, 256, 160); g.fillStyle = '#ffcf33'; g.font = '800 58px Arial'; g.fillText('TRIP', 18, 62); g.fillStyle = '#e9f1f5'; g.font = '700 44px Arial'; g.fillText('04.82', 18, 124); g.strokeStyle = '#2c4250'; g.strokeRect(6, 6, 244, 148); });
  const nav = new THREE.Group(); nav.position.set(-0.3, 0.825, 0.53); nav.rotation.set(0.25, -0.15, 0, 'YXZ'); root.add(nav); add(nav, 'smooth', box(0.13, 0.088, 0.03, 0, 0, 0.017, 0.006)); nav.add(faced(navTex, 0.112, 0.07, 0, 0, 0.0014, glow({ color: new THREE.Color(0.8, 0.8, 0.8) }))); add(nav, 'steel', [1, -1].flatMap((a) => [1, -1].flatMap((b) => screw(a * 0.06, b * 0.039, 0.002, 0.003))));
  add(root, 'red', ring(0.016, 0.003, -0.17, 0.83, 0.535), cyl(0.006, 0.005, 0.03, -0.17, 0.846, 0.548), cyl(0.014, 0.013, 0.02, -0.52, 0.82, 0.545)); add(root, 'yellow', new THREE.CircleGeometry(0.02, 3).rotateY(PI).translate(-0.17, 0.79, 0.5465));

  // ——— Bas de caisse : tablier, plancher en tôle, tunnel, pédalier.
  add(root, 'alu', box(1.54, 0.02, 1.9, 0, 0.23, 0.0, 0.004), slab([[0.92, 0.5], [0.74, 0.29], [0.72, 0.25], [0.92, 0.25]], 0.12, 0.64, 0.004), slab([[0.92, 0.5], [0.72, 0.3], [0.7, 0.25], [0.92, 0.25]], -0.64, -0.18, 0.004)); add(root, 'plastic', slab([[0.9, 0.47], [0.2, 0.43], [-0.7, 0.42], [-0.7, 0.24], [0.9, 0.24]], -0.16, 0.05, 0.03));
  for (const x of [0.46, 0.35, 0.24]) { const holes = rounded(0.05, 0.085, 0.008); for (const a of [-0.012, 0.012]) for (const b of [-0.024, 0, 0.024]) { const h = new THREE.Path(); h.absarc(a, b, 0.0055, 0, PI * 2); holes.holes.push(h); } add(root, 'alu', extrude(holes, 0.006, 0.001).rotateX(0.45).translate(x, 0.4, 0.68)); add(root, 'black', tube([x, 0.43, 0.7], [x, 0.66, 0.82], 0.008, 10)); }
  // Leviers et faisceaux gainés.
  const shifter = new THREE.Group(); shifter.position.set(0.0, 0.43, 0.38); root.add(shifter); add(shifter, 'alu', tube([0, 0, 0], [0.05, 0.29, -0.05], 0.0095, 18)); add(shifter, 'alcantara', keep(new THREE.LatheGeometry([[0.001, -0.05], [0.013, -0.048], [0.0165, -0.02], [0.0175, 0.012], [0.021, 0.036], [0.018, 0.05], [0.001, 0.054]].map(([a, b]) => new THREE.Vector2(a, b)), 28), 0.11, 0.11).rotateX(-0.17).translate(0.054, 0.325, -0.056)); add(shifter, 'stitch', ring(0.0178, 0.0008, 0, 0, 0).rotateX(PI / 2 - 0.17).translate(0.054, 0.337, -0.058));
  const brake = new THREE.Group(); brake.position.set(-0.09, 0.43, 0.34); root.add(brake); add(brake, 'black', tube([0, 0, 0], [0.02, 0.25, -0.07], 0.01, 18)); add(brake, 'rubber', new THREE.CapsuleGeometry(0.0165, 0.1, 6, 20).rotateX(-0.28).translate(0.024, 0.285, -0.082), [-3, -2, -1, 0, 1, 2, 3].map((k) => ring(0.0168, 0.0016, 0, 0, 0).rotateX(PI / 2 - 0.28).translate(0.024, 0.285 + k * 0.014, -0.082 - k * 0.004)));
  add(root, 'rubber', pipe([[0.12, 0.74, 0.58], [0.1, 0.64, 0.52], [0.02, 0.56, 0.55], [-0.05, 0.48, 0.64]], 0.0075), pipe([[-0.2, 0.74, 0.58], [-0.22, 0.66, 0.54], [-0.3, 0.6, 0.57], [-0.34, 0.5, 0.64]], 0.008)); add(root, 'red', pipe([[0.09, 0.74, 0.575], [0.07, 0.65, 0.52], [0.0, 0.58, 0.55], [-0.06, 0.49, 0.65]], 0.0035)); add(root, 'yellow', pipe([[0.1, 0.74, 0.58], [0.09, 0.66, 0.525], [0.02, 0.59, 0.56], [-0.04, 0.5, 0.66]], 0.003));

  // ——— Arceau soudé, goussets ajourés, mousses gainées, portes.
  for (const s of [1, -1]) {
    const a = s > 0 ? [0.755, 0.785] : [-0.785, -0.755], b = s > 0 ? [0.7, 0.757] : [-0.757, -0.7];
    add(root, 'cage', pipe([[s * 0.7, 0.2, 0.5], [s * 0.705, 0.86, 0.56], [s * 0.69, 1.02, 0.47], [s * 0.63, 1.335, 0.06], [s * 0.62, 1.36, -0.5]], 0.021, 60), tube([s * 0.7, 0.88, 0.53], [s * 0.72, 0.4, -0.42], 0.0185, 20), tube([s * 0.72, 0.44, 0.5], [s * 0.7, 0.96, -0.6], 0.0185, 20), [[0.7, 0.86, 0.545, 0.021], [0.655, 1.2, 0.235, 0.024], [0.632, 1.33, 0.075, 0.024]].map(([x, y, z, r]) => new THREE.TorusGeometry(r, 0.0035, 8, 34).rotateX(0.9).translate(s * x, y, z)));
    // Gousset triangulaire percé, entre montant et traverse.
    { const t = outline([[0, 0], [0.2, 0.0], [0.012, -0.2]]), h = new THREE.Path(); h.absarc(0.055, -0.05, 0.026, 0, PI * 2); t.holes.push(h); const h2 = new THREE.Path(); h2.absarc(0.115, -0.026, 0.015, 0, PI * 2); t.holes.push(h2); const g = extrude(t, 0.004, 0.001); g.applyMatrix4(new THREE.Matrix4().makeBasis(V(-s, 0.02, 0).normalize(), V(-s * 0.12, 0.62, -0.78).normalize(), V(0, 0.78, 0.62).multiplyScalar(s)).setPosition(s * 0.63, 1.332, 0.066)); add(root, 'cage', g); }
    add(root, 'pad', pipe([[s * 0.692, 1.0, 0.48], [s * 0.668, 1.14, 0.3], [s * 0.642, 1.285, 0.125]], 0.03)); add(root, 'white', [0.18, 0.5, 0.82].map((t) => new THREE.TorusGeometry(0.0305, 0.0014, 6, 30).rotateX(0.92).translate(s * (0.692 - 0.05 * t), 1 + 0.285 * t, 0.48 - 0.355 * t)));
    add(root, 'smooth', slab([[0.97, 0.9], [0.99, 0.935], [0.2, 1.36], [0.12, 1.36]], s > 0 ? 0.715 : -0.765, s > 0 ? 0.765 : -0.715, 0.006), tube([s * 0.765, 0.91, -0.62], [s * 0.68, 1.35, -0.6], 0.02, 12), slab([[0.55, 0.9], [0.55, 0.925], [-0.9, 0.93], [-0.9, 0.9]], s > 0 ? 0.735 : -0.79, s > 0 ? 0.79 : -0.735, 0.008));
    add(root, 'carbon', slab([[0.7, 0.3], [0.7, 0.9], [-0.9, 0.9], [-0.9, 0.3]], ...a, 0.004)); add(root, 'alcantara', slab([[0.42, 0.44], [0.45, 0.78, 0.48, 0.6], [0.4, 0.83, 0.45, 0.82], [-0.6, 0.84], [-0.6, 0.42]], ...b, 0.016));
    add(root, 'belt', box(0.004, 0.028, 0.15, s * 0.697, 0.77, 0.22, 0.0015)); add(root, 'steel', [0.15, 0.29].flatMap((z) => screw(0, 0, 0, 0.007).map((g) => g.rotateY(s * PI / 2).translate(s * 0.694, 0.77, z))));
    { const l = []; for (let z = -0.55; z < 0.4; z += 0.0105) l.push(new THREE.CapsuleGeometry(0.0008, 0.005, 2, 5).rotateX(PI / 2 - 0.2).translate(s * 0.7, 0.815, z)); add(root, 'stitch', l); }
  }
  add(root, 'cage', tube([0.63, 1.335, 0.06], [-0.63, 1.335, 0.06], 0.021, 20), tube([0.62, 1.36, -0.5], [-0.62, 1.36, -0.5], 0.021, 20), tube([0.62, 1.36, -0.48], [0.02, 1.335, 0.05], 0.017, 18), tube([-0.62, 1.36, -0.48], [-0.02, 1.335, 0.05], 0.017, 18));
  // Pavillon floqué, bandeau de pare-soleil, joint du pare-brise.
  add(root, 'flock', box(1.5, 0.02, 1.4, 0, 1.392, -0.5, 0.006), slab([[0.215, 1.375], [0.292, 1.302], [0.284, 1.296], [0.1, 1.366]], -0.7, 0.7, 0.004)); add(root, 'rubber', slab([[0.34, 1.29], [0.352, 1.278], [0.3, 1.285], [0.285, 1.315]], -0.735, 0.735, 0.003), box(1.5, 0.02, 0.03, 0, 0.926, 0.985, 0.006));
  // Dossiers : remplissent le bas du champ et les reflets.
  add(root, 'flock', slab([[-0.5, 0.35], [-0.62, 1.15], [-0.72, 1.15], [-0.62, 0.35]], 0.12, 0.6, 0.04), slab([[-0.5, 0.35], [-0.62, 1.15], [-0.72, 1.15], [-0.62, 0.35]], -0.6, -0.12, 0.04));

  // ——— Volant : alcantara cousu, branches ajourées, façade en carbone à boutons rétroéclairés.
  const column = new THREE.Group(), wheel = new THREE.Group(); column.position.copy(HUB); column.rotation.x = TILT; column.add(wheel); root.add(column);
  { const g = new THREE.TorusGeometry(RIM, 0.0172, 24, 160), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), a = Math.atan2(y, Math.abs(x)), c = Math.hypot(x, y), grip = Math.exp(-(((a - 0.18) / 0.34) ** 2)) * 0.09; p.setXYZ(i, x + (x / c) * (c - RIM) * grip, y + (y / c) * (c - RIM) * grip, p.getZ(i) * (1.12 + grip)); } g.computeVertexNormals(); add(wheel, 'alcantara', keep(g, 2 * PI * RIM, 0.108)); }
  { const l = [], q = 0.0178; for (let i = 0; i < 176; i++) { const a = (i / 176) * PI * 2, m = 2.5; for (const s of [1, -1]) { const g = new THREE.CapsuleGeometry(0.0006, 0.0052, 2, 5).rotateZ(s * 0.62).rotateX(0).rotateY(0); g.translate(0, 0, -q).rotateY(m - PI / 2 - 0.62).translate(RIM, 0, 0).rotateZ(a); l.push(g); } } add(wheel, 'thread', l); }
  add(wheel, 'stitch', keep(new THREE.TorusGeometry(RIM, 0.01795, 20, 10, 0.11).rotateZ(PI / 2 - 0.055).scale(1, 1, 1.12), 0.02, 0.1));
  for (const a of [0, PI, -PI / 2]) { const w = a === -PI / 2 ? 0.03 : 0.022, s = outline([[0.03, -w], [0.07, -w * 0.9], [0.156, -w * 0.72, 0.12, -w * 0.5], [0.156, w * 0.72], [0.07, w * 0.9, 0.12, w * 0.5], [0.03, w]]); for (const [x, r] of [[0.098, w * 0.33], [0.122, w * 0.27]]) { const h = new THREE.Path(); h.absarc(x, 0, r, 0, PI * 2); s.holes.push(h); } add(wheel, 'black', extrude(s, 0.0055, 0.0012).rotateZ(a).translate(0, 0, 0.002)); add(wheel, 'steel', [w * 0.45, -w * 0.45].flatMap((y) => screw(0.142, y, 0.0018, 0.0032).map((g) => g.rotateZ(a)))); }
  add(wheel, 'carbon', extrude(rounded(0.158, 0.082, 0.022), 0.012, 0.003).translate(0, 0.004, -0.011)); add(wheel, 'black', cyl(0.05, 0.05, 0.03, 0, 0, 0.014, 40));
  const wheelTex = labels(1024, 532, (g) => { g.clearRect(0, 0, 1024, 532); g.textAlign = 'center'; g.fillStyle = '#e4e8ea'; g.font = '700 27px Arial'; for (const [t, x, y] of [['NOS', 130, 218], ['RADIO', 130, 372], ['PHARES', 894, 218], ['FREIN', 894, 372], ['DÉPART', 318, 218], ['LIMIT', 706, 218], ['CARTO', 330, 470], ['DIFF', 694, 470]]) g.fillText(t, x, y); g.font = '800 40px Arial'; g.fillText('RALLYE', 512, 300); g.fillStyle = accent; g.fillRect(432, 316, 160, 6); });
  { const m = faced(wheelTex, 0.158, 0.082, 0, 0.004, -0.0114, lit({ transparent: true, roughness: 0.5, depthWrite: false })); wheel.add(m); }
  const wx = (u) => (0.5 - u / 1024) * 0.158, wy = (v) => (0.5 - v / 532) * 0.082 + 0.004, buttons = {}, bezels = [];
  for (const [name, x, y, color] of [['nos', 130, 150, 'blue'], ['radio', 130, 306, 'green'], ['lamp', 894, 150, 'yellow'], ['brake', 894, 306, 'red'], ['launch', 318, 150, 'red'], ['limit', 706, 150, 'white']]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0056, 0.0062, 0.005, 26).rotateX(-PI / 2), mats[color].clone()); m.material.onBeforeCompile = mats[color].onBeforeCompile; m.material.emissive = mats[color].color.clone(); m.material.emissiveIntensity = 0; m.position.set(wx(x), wy(y), -0.0135); m.userData.z = -0.0135; wheel.add(m); extra.push(m.material); buttons[name] = m; bezels.push(ring(0.0074, 0.0011, wx(x), wy(y), -0.0118)); }
  add(wheel, 'alu', bezels, ring(0.0098, 0.001, wx(330), wy(396), -0.0116), ring(0.0098, 0.001, wx(694), wy(396), -0.0116)); add(wheel, 'smooth', knob(0.0085, 0.012, wx(330), wy(396), -0.0112), knob(0.0085, 0.012, wx(694), wy(396), -0.0112)); add(wheel, 'white', box(0.0012, 0.006, 0.001, wx(330), wy(396) + 0.004, -0.0236, 0.0003), box(0.0012, 0.006, 0.001, wx(694), wy(396) + 0.004, -0.0236, 0.0003)); add(wheel, 'steel', [1, -1].flatMap((a) => [1, -1].flatMap((b) => screw(a * 0.071, 0.004 + b * 0.034, -0.0112, 0.003))));
  const leds = Array.from({ length: 9 }, (_, i) => { const m = glow({ color: 0 }), l = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 10, 8), m); l.position.set((4 - i) * 0.0088, 0.039, -0.0108); wheel.add(l); return m; });
  add(column, 'plastic', new THREE.CylinderGeometry(0.034, 0.046, 0.19, 28).rotateX(PI / 2).translate(0, 0, 0.13)); add(column, 'black', cyl(0.036, 0.036, 0.02, 0, 0, 0.038, 32));
  const paddles = [1, -1].map((s) => { const g = new THREE.Group(); g.position.set(s * 0.05, 0.012, 0.034); wheel.add(g); const o = outline([[0, -0.012], [0.05, -0.034], [0.074, -0.03, 0.07, -0.036], [0.078, 0.034], [0.06, 0.046, 0.076, 0.046], [0, 0.014]]); const e = extrude(o, 0.0035, 0.001); if (s < 0) e.rotateY(PI).translate(0, 0, 0.0035); add(g, 'carbon', e); return g; });

  // ——— Pilote : mains gantées, manches de combinaison plissées.
  const arms = [1, -1].map((s) => {
    const hand = createHand(s, mats.glove), a = s > 0 ? 0.16 : PI - 0.16; hand.root.position.set(Math.cos(a) * RIM, Math.sin(a) * RIM, 0); hand.root.rotation.z = s > 0 ? a : a - PI; wheel.add(hand.root);
    const sleeve = (from, to, lift, mat) => {
      const R = 64, H = Math.max(4, Math.round((to - from) * 150)), g = new THREE.CylinderGeometry(1, 1, 1, R, H, true), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const v = from + (to - from) * (p.getY(i) + 0.5), t = Math.atan2(p.getZ(i), p.getX(i)), bulge = 0.033 + 0.021 * THREE.MathUtils.smoothstep(v, 0.02, 0.3), amp = Math.min(1, v * 9) * (0.55 + 0.45 * Math.sin(v * 9 + 1));
        // Plis en biais qui se croisent et s'écrasent vers le poignet.
        const f = Math.sin(v * 78 + Math.sin(t + s) * 2.6 + Math.sin(t * 2 + v * 14) * 1.1), k = Math.sin(v * 131 - Math.sin(t * 2 - s) * 1.9 + 2), fold = (1 - Math.abs(f)) ** 1.6 * 0.0052 + (1 - Math.abs(k)) ** 2 * 0.0026;
        const r = bulge + lift + (fold - 0.002) * amp + (v < 0.024 ? 0.0022 : 0); p.setXYZ(i, Math.cos(t) * r * 1.05, v, Math.sin(t) * r * 0.95);
      }
      g.computeVertexNormals(); const n = g.attributes.normal; for (let j = 0; j <= H; j++) { const x = j * (R + 1), y = x + R, m = V(n.getX(x) + n.getX(y), n.getY(x) + n.getY(y), n.getZ(x) + n.getZ(y)).normalize(); n.setXYZ(x, m.x, m.y, m.z); n.setXYZ(y, m.x, m.y, m.z); }
      return [mat, keep(g, 0.3, to - from)];
    };
    const arm = new THREE.Group(); for (const [m, g] of [sleeve(0, 0.42, 0, 'suit'), sleeve(0.125, 0.15, 0.0012, 'trim'), sleeve(0.158, 0.164, 0.0012, 'trim')]) add(arm, m, g);
    root.add(arm); return { s, hand, arm, elbow: V(EYE.x + s * 0.3, 0.66, 0.0) };
  });

  // ——— Rétroviseur extérieur : coque et miroir (image en direct ou reflet du décor).
  const mirror = new THREE.Group(); mirror.position.set(0.965, 0.985, 0.56); mirror.rotation.y = 0.34; root.add(mirror);
  { const g = new THREE.SphereGeometry(0.1, 44, 28), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const q = V().fromBufferAttribute(p, i).multiplyScalar(10), e = (v, k) => Math.sign(v) * Math.abs(v) ** k; p.setXYZ(i, e(q.x, 0.62) * 0.112, e(q.y, 0.62) * 0.066, q.z < 0 ? -0.022 : q.z * 0.075 - 0.0); } g.computeVertexNormals(); add(mirror, 'carbon', g, tube([-0.05, -0.05, 0.02], [-0.19, -0.13, 0.02], 0.014, 14)); }
  { const f = rounded(0.204, 0.118, 0.022); f.holes.push(rounded(0.186, 0.1, 0.016)); add(mirror, 'smooth', extrude(f, 0.016, 0.002).translate(0, 0, -0.036)); }
  const glassMat = new THREE.MeshStandardMaterial({ color: '#dfe6ea', metalness: 1, roughness: 0.05, envMapIntensity: 1 }), mg = new THREE.ShapeGeometry(rounded(0.188, 0.102, 0.017), 10).rotateY(PI), glass = new THREE.Mesh(mg, glassMat);
  { const p = mg.attributes.position, u = mg.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, 0.5 + p.getX(i) / 0.188, 0.5 + p.getY(i) / 0.102); } glass.position.z = -0.028; mirror.add(glass);
  const live = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 1.07, 1.1) });

  // ——— Vitres et essuie-glaces.
  const windscreen = createWindscreen(), holder = new THREE.Group(); holder.add(windscreen); holder.visible = false; root.add(holder); // dessiné à part, jamais avec la scène
  const side = sideGlass(); for (const s of [1, -1]) { const g = new THREE.PlaneGeometry(1, 1), p = g.attributes.position; [[0.69, 1.345, 0.05], [0.68, 1.35, -0.6], [0.765, 0.91, 0.52], [0.765, 0.91, -0.62]].forEach(([x, y, z], i) => p.setXYZ(i, x * s, y, z)); g.computeVertexNormals(); const m = new THREE.Mesh(g, side); m.renderOrder = 7; root.add(m); }
  const wipers = [0.26, -0.3].map((x) => { const g = new THREE.Group(); g.position.set(x, 0.945, 1.0); g.rotation.x = -1.07; root.add(g); add(g, 'black', tube([0, 0, 0.006], [0, 0.3, 0.02], 0.0052, 12), tube([0, 0.29, 0.02], [0, 0.45, 0.012], 0.0036, 10), cyl(0.012, 0.012, 0.02, 0, 0, 0.01)); add(g, 'rubber', box(0.007, 0.358, 0.008, 0, 0.42, 0.009, 0.003), box(0.0022, 0.358, 0.008, 0, 0.42, 0.003, 0.0008), box(0.012, 0.03, 0.01, 0, 0.42, 0.014, 0.003)); return g; });

  root.traverse((o) => { o.castShadow = false; }); root.visible = false;
  const up = V(0, 1, 0), v = V(), w = V(), dir = V(), q = new THREE.Quaternion(), M = new THREE.Matrix4(), inv = new THREE.Matrix4(), red = new THREE.Color();
  let sweep = 0, gear = 1, knock = 0, clock = 1, grip = 0.6, flow = 0, water = 82, lift = 0;
  const L = { on: [0.25, 2.4, 0.55], amber: [2.6, 1.1, 0.12], red: [3, 0.18, 0.1], blue: [0.2, 0.8, 3.2], off: [0.02, 0.022, 0.024] };
  return {
    root, mirrorGlass: glass, live, glassMat, glass: windscreen, veil: new THREE.Color(), gleam: new THREE.Color(),
    dispose() { root.traverse((o) => { o.geometry?.dispose(); }); for (const m of [...Object.values(mats), ...extra, windscreen.material, side, live, glassMat]) { for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k] && m !== live) m[k].dispose(); m.dispose(); } for (const a of arms) a.hand.dispose(); },
    update(dt, car, wear, env) {
      const angle = -car.steer * 1.85, shift = typeof car.gear === 'number' && car.gear !== gear; wheel.rotation.z = angle;
      if (shift) { knock = car.gear > gear ? 1 : -1; gear = car.gear; lift = 1; }
      knock *= Math.exp(-dt * 9); lift *= Math.exp(-dt * 7); shifter.rotation.x = -knock * 0.13;
      paddles.forEach((p, i) => { p.rotation.y = (i ? 1 : -1) * (i ? knock > 0 : knock < 0) * Math.abs(knock) * -0.11; });
      brake.rotation.x += ((car.braking && Math.abs(car.steer) > 0.3 ? -0.2 : 0) - brake.rotation.x) * Math.min(1, dt * 12);
      // Mains : elles serrent davantage en virage, au freinage et dans les chocs ; le poignet suit l'avant-bras.
      grip += (Math.min(1, 0.45 + Math.abs(car.steer) * 0.5 + (car.braking ? 0.25 : 0) + Math.min(0.3, Math.abs(car.yaw) * 0.2)) - grip) * Math.min(1, dt * 7); root.updateWorldMatrix(true, false); inv.copy(root.matrixWorld).invert();
      arms.forEach((h, i) => {
        const r = h.hand.root; r.updateWorldMatrix(true, false); M.multiplyMatrices(inv, r.matrixWorld); v.copy(h.hand.wrist).applyMatrix4(M); w.copy(h.elbow); w.y += (v.y - HUB.y) * 0.4; w.x += (v.x - HUB.x - h.s * RIM) * 0.35;
        dir.copy(w).sub(v).normalize(); q.setFromRotationMatrix(M).invert(); dir.applyQuaternion(q); h.hand.pose(grip, (i ? knock > 0 : knock < 0) ? lift : 0, dir);
        h.hand.end(v).applyMatrix4(M); dir.copy(w).sub(v); h.arm.position.copy(v); h.arm.quaternion.setFromUnitVectors(up, w.copy(dir).normalize());
        light.u.uArm.value[i * 2].set(v.x, v.y, v.z, 0); v.addScaledVector(w, 0.4); light.u.uArm.value[i * 2 + 1].set(v.x, v.y, v.z, 0);
      });
      // Lumière : soleil ramené dans le repère de la caisse.
      const u = light.u; u.uCab.value.copy(inv); u.uSunW.value.copy(env.sun).normalize(); u.uSunL.value.copy(u.uSunW.value).transformDirection(inv); u.uGain.value = env.night ? 2.6 : 5.2; u.uBounce.value = env.night ? 0.1 : 0.2; u.uGlow.value.setRGB(0.5, 0.62, 0.75).multiplyScalar(env.night ? 0.55 : 0.05);
      // Essuie-glaces.
      const on = env.rain || env.snow; if (on) sweep = (sweep + dt * (env.rain ? 6.2 : 3.4)) % (PI * 2); const s = on ? 0.5 - 0.5 * Math.cos(sweep) : 0; for (const g of wipers) g.rotation.z = -1.42 + s * 1.75;
      flow += dt * Math.max(0, car.speed - 7) * 0.012; const g = windscreen.material.uniforms, dirt = 0.4 + 0.6 * Math.min(1, wear.uDirt.value);
      g.uTime.value = env.time; g.uFlow.value = flow; g.uSpeed.value = car.speed; g.uWet.value = env.rain ? 1 : 0; g.uSnow.value = env.snow ? 1 : 0; g.uDirt.value = dirt; g.uPhase.value = sweep; g.uOn.value = on ? 1 : 0; g.uCrack.value = car.damage > 0.25 ? Math.min(1, car.damage * 1.2) : 0; g.uEye.value.copy(EYE); g.uSunL.value.copy(u.uSunL.value).multiplyScalar(env.night ? 0 : 1);
      const dusk = env.night ? 0.05 : 1; this.veil.set(env.snow ? '#dfe7f0' : env.rain ? '#b9c3ca' : env.dust).lerp(red.set('#e4e8ea'), env.snow ? 0 : 0.45).multiplyScalar(dusk * (env.snow ? 0.95 : 0.8)); this.gleam.set(env.sunColor).multiplyScalar(env.night ? 0.12 : 1.5);
      side.uniforms.uSky.value.copy(this.veil); side.uniforms.uDirt.value = dirt; side.uniforms.uSnow.value = env.snow ? 1 : 0;
      // Voyants, diodes de passage de rapport et boutons : reflètent l'état réel de la voiture.
      const rpm = Math.min(1, car.rpm ?? 0), blink = Math.sin(env.time * 38) > 0, hurt = car.damage > 0.5, set = (m, k) => m.color.setRGB(...L[k]);
      leds.forEach((m, i) => set(m, rpm > 0.95 ? (blink ? 'blue' : 'off') : rpm > 0.5 + i * 0.05 ? (i < 4 ? 'on' : i < 7 ? 'amber' : 'red') : 'off'));
      [env.night || env.snow || env.rain, true, rpm > 0.8, car.damage > 0.3, env.night, on, false, env.phase === 'race'].forEach((k, i) => set(lamps[i], k ? (i === 3 || i === 2 ? 'amber' : 'on') : 'off')); if (hurt && blink) set(lamps[1], 'red');
      const press = (k, active) => { const b = buttons[k]; b.material.emissiveIntensity = active ? 1.6 : env.night ? 0.25 : 0; b.position.z = b.userData.z + (active ? 0.0018 : 0); }; press('nos', car.boosting); press('brake', car.braking); press('lamp', env.night); press('limit', rpm > 0.97); press('launch', env.phase === 'countdown'); press('radio', false);
      water += (82 + rpm * 10 + car.damage * 26 - water) * Math.min(1, dt * 0.2);
      if ((clock += dt) > 0.07) { clock = 0; const t = Math.max(0, env.race?.time ?? 0); drawScreen(ctx, { rpm, gear: car.gear === 'R' ? 'R' : env.phase === 'countdown' ? 'N' : car.gear, speed: Math.round(car.speed * 3.6), water: Math.round(water), oil: (2.1 + rpm * 2.9 - car.damage).toFixed(1), lap: `${Math.min(env.laps, Math.max(1, car.lap + 1))}/${env.laps}`, nitro: Math.min(1, car.nitro), time: `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`, alert: hurt ? 'MOTEUR' : car.boosting ? 'BOOST' : '' }); display.needsUpdate = true; }
    },
  };
}
