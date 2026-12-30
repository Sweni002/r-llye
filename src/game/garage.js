import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { LIVERIES, contactShadow, createSubaru, spunTexture } from './carModel.js';
import { loadParts } from './models.js';
import { HITS, newWear, weather } from './surface.js';
import credits from '../assets/cars/credits.json';

const FILES = Object.keys(import.meta.glob('../assets/cars/*.glb')).map((f) => f.match(/([^/]+)\.glb$/)[1]);
// Voitures au choix : la Subaru modélisée pour le jeu, puis chaque modèle importé (voir voitures/LISEZMOI.md).
export const CARS = [{ id: 'subaru', name: 'Subaru Impreza WRX STI' }, ...FILES.map((id) => ({ id, name: credits[id]?.nom ?? id, credit: credits[id] }))];
export const DEFAULT_CARS = LIVERIES.map((l) => (CARS.some((c) => c.id === l.car) ? l.car : 'subaru'));
// Voiture de chaque place (0 et 1 = joueurs) : couleur et nom, lus par l'interface.
export const SLOTS = LIVERIES.map((l) => ({ color: l.base, name: '' }));
// Adversaires tirés au sort, tous différents entre eux et des voitures des joueurs.
export function drawRivals(taken, count = 3) {
  const pool = CARS.map((c) => c.id).filter((id) => !taken.includes(id));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, count);
}

const files = new Map();
const parts = (id) => { if (!files.has(id)) files.set(id, loadParts(`cars/${id}.glb`)); return files.get(id); };

// Rugosité et métal par famille de matériau : seuls les vrais métaux sont métalliques.
function material(family, map, l, look) {
  const P = (o) => new THREE.MeshPhysicalMaterial({ vertexColors: true, map, ...o }), S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, map, ...o });
  switch (family) {
    case 'paint': return P({ color: map ? '#fff' : l.base, vertexColors: !!map, roughness: 0.42, metalness: map ? 0.1 : 0.4, clearcoat: 1, clearcoatRoughness: 0.045, envMapIntensity: 1.15 });
    case 'glass': return P({ color: '#0c1216', vertexColors: false, map: null, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.74, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 });
    case 'gloss': return P({ roughness: 0.3, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.09 });
    case 'chrome': return S({ color: map ? '#fff' : '#d4d8dc', vertexColors: !!map, roughness: 0.17, metalness: 1 });
    case 'rim': return S({ roughness: 0.32, metalness: 0.92, side: THREE.DoubleSide });
    case 'disc': return S({ color: '#8f9499', vertexColors: false, map: null, roughness: 0.46, metalness: 1 });
    case 'caliper': return S({ roughness: 0.42, metalness: 0.15 });
    case 'tire': return S({ color: '#171615', vertexColors: false, map: null, roughness: 0.94, metalness: 0 });
    case 'head': return S({ roughness: 0.2, metalness: 0.35, emissive: '#e9f1ff', emissiveIntensity: 0.9 });
    case 'tail': return P({ color: map ? '#fff' : '#d8151a', vertexColors: !!map, roughness: 0.16, clearcoat: 1, emissive: '#ff1a0c', emissiveIntensity: 0.4 });
    case 'interior': return S({ roughness: 0.86, metalness: 0 });
    case 'logo': return S({ roughness: 0.34, metalness: 0.5, alphaTest: 0.3 });
    // Aspect d'origine : rugosité, métal et transparence du modèle.
    case 'brut': { const [r, m, a, cut] = look ?? [0.7, 0, 1, 0]; return S({ roughness: r, metalness: m, ...(a < 0.98 && { transparent: true, opacity: Math.max(a, 0.35), depthWrite: false }), ...(cut && { alphaTest: 0.4 }) }); }
    default: return S({ roughness: 0.7, metalness: 0 });
  }
}

async function importedCar(id, l, wear) {
  const { parts: list, info } = await parts(id);
  const root = new THREE.Group(), body = new THREE.Group(), details = [], cache = {};
  root.add(body, contactShadow());
  const look = (key) => info.looks?.[+(key.split('~')[1] ?? -1)], kind = (key) => key.split('~')[0];
  const mat = (key, map) => (cache[key + (map?.uuid ?? '')] ??= weather(material(kind(key), map, l, look(key)), wear, { bare: ['paint', 'chrome'].includes(kind(key)) ? 1 : 0, glass: kind(key) === 'glass' ? 1 : 0 }));
  const mesh = (parent, p, family, still) => {
    const m = new THREE.Mesh(p.geometry, still ?? mat(family, p.map));
    m.castShadow = ['paint', 'gloss', 'tire', 'glass', 'brut'].includes(kind(family)); m.receiveShadow = true;
    if (['interior', 'logo', 'caliper', 'disc'].includes(family)) details.push(m);
    parent.add(m);
    return m;
  };
  for (const p of list) { const [zone, family] = p.name.split(':'); if (zone === 'body') mesh(body, p, family); }
  const spun = new THREE.MeshStandardMaterial({ map: spunTexture(), color: '#a9adb2', transparent: true, metalness: 0.7, roughness: 0.4, opacity: 0, depthWrite: false });
  const plain = {};
  const wheels = [['F', 1], ['F', -1], ['B', 1], ['B', -1]].map(([zone, side]) => {
    const w = info.wheels[zone], pivot = new THREE.Group(), spin = new THREE.Group(), face = new THREE.Group(), spokes = new THREE.Group();
    pivot.position.set(side * w.x, w.r, w.z); face.scale.x = side;
    root.add(pivot); pivot.add(spin); spin.add(face); face.add(spokes);
    for (const p of list) {
      const [z, family] = p.name.split(':');
      // Les roues ne reçoivent pas les rayures de caisse : matériau simple.
      if (z === zone) mesh(family === 'tire' ? face : spokes, p, family, (plain[p.name] ??= material(kind(family), p.map, l, look(family))));
    }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(w.r * 0.7, 40).rotateY(Math.PI / 2).translate(w.w * 0.36, 0, 0), spun);
    disc.visible = false; face.add(disc);
    return { pivot, spin, spokes, disc, front: zone === 'F' };
  });
  // Centre des optiques, mesuré sur le modèle.
  const center = (family, dir) => {
    const b = [0, 0, 0, 0], v = new THREE.Vector3();
    for (const p of list) if (p.name.startsWith(`body:${family}`)) { const a = p.geometry.attributes.position; for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); if (v.x > 0.35 && v.z * dir > 1.4) { b[0] += v.x; b[1] += v.y; b[2] += v.z; b[3]++; } } }
    return b[3] ? [b[0] / b[3], b[1] / b[3], b[2] / b[3] + dir * 0.08] : [0.65, 0.68, dir * 2.05];
  };
  return { root, body, wheels, spun, details, lights: { head: center('head', 1), tail: center('tail', -1) },
    exhausts: (credits[id]?.echappements ?? [[0.4, 0.3], [-0.4, 0.3]]).map(([x, y]) => [x, y, info.min[2] + 0.06]), lamps: cache.tail ?? Object.entries(cache).find(([k]) => k.startsWith('tail'))?.[1] ?? { emissiveIntensity: 0 }, radius: info.wheels.F.r };
}

export async function buildCar(id, index) {
  const own = credits[id]?.couleur, l = own ? { ...LIVERIES[index], base: own } : LIVERIES[index], wear = newWear();
  let model;
  // Un modèle importé illisible ne doit jamais bloquer le jeu : la Subaru prend sa place.
  try { model = id === 'subaru' || !FILES.includes(id) ? createSubaru(index, wear) : await importedCar(id, l, wear); } catch (e) { console.error(`Voiture « ${id} » illisible`, e); model = createSubaru(index, wear); }
  model.glow = glows(model);
  model.flame = flames(model);
  model.color = l.base; model.name = CARS.find((c) => c.id === id)?.name ?? id;
  await MeshoptSimplifier.ready;
  model.far = lighter(model);
  return Object.assign(model, { id, wear, spin: 0, pitch: 0, roll: 0, ...bodywork(model, wear) });
}

// Halo lumineux devant chaque optique : visible seulement quand on la regarde de face, comme un vrai phare.
let halo;
function glows(model) {
  halo ??= (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(0.12, 'rgba(255,255,255,.55)'); f.addColorStop(0.4, 'rgba(255,255,255,.12)'); f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const { head, tail } = model.lights, list = [];
  for (const [dir, [x, y, z], color, size] of [[1, head, '#e8f0ff', 0.62], [-1, tail, '#ff1c0a', 0.55]]) for (const s of [-1, 1]) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    sprite.position.set(s * x, y, z + dir * 0.1); sprite.scale.setScalar(size); sprite.renderOrder = 4;
    model.body.add(sprite);
    list.push({ sprite, dir, base: new THREE.Color(color), x: s * x });
  }
  const amber = [];
  for (const [dir, [x, y, z]] of [[1, head], [-1, tail]]) for (const s of [-1, 1]) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: '#ff8a10', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })); m.position.set(s * (x + 0.12), y - 0.02, z + dir * 0.08); m.scale.setScalar(0.34); m.renderOrder = 4; m.visible = false; model.body.add(m); amber.push({ m, dir, s }); }
  const v = new THREE.Vector3();
  // signal : -1 droite, 1 gauche, 2 détresse, 0 éteint.
  return (camera, braking, night, signal = 0, t = 0) => {
    const on = signal && (t * 1.5) % 1 < 0.55;
    model.root.worldToLocal(v.copy(camera.position)).normalize();
    for (const q of amber) { const f = Math.max(0, v.z * q.dir) ** 1.5; q.m.visible = on && (signal === 2 || signal === q.s) && f > 0.05; q.m.material.color.set('#ff8a10').multiplyScalar(f * 5); }
    for (const g of list) {
      // Une optique brisée ne brille plus.
      const broken = model.wear?.uHits.value.some((h) => h.w > 0.35 && Math.hypot(h.x - g.x, h.z - g.sprite.position.z) < 0.6);
      const facing = Math.max(0, v.z * g.dir) ** 2.5, power = broken ? 0 : g.dir > 0 ? (night ? 5 : 2.6) : braking ? 3.2 : night ? 1.2 : 0.5;
      g.sprite.visible = facing * power > 0.02;
      g.sprite.material.color.copy(g.base).multiplyScalar(facing * power);
    }
  };
}

// Flammes bleues à l'échappement pendant la NOS.
function flames(model) {
  const group = new THREE.Group(), cones = [];
  for (const [x, y, z] of model.exhausts ?? [[-0.36, 0.3, -2.28]]) for (const [r, l, c, k] of [[0.075, 0.95, '#1f5bff', 2.6], [0.045, 0.55, '#bfe4ff', 7]]) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, l, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -l / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    m.position.set(x, y, z); m.renderOrder = 6; cones.push(m); group.add(m);
  }
  group.visible = false; model.body.add(group);
  return (on, t) => { group.visible = !!on; if (on) cones.forEach((m, i) => { const f = 0.8 + 0.25 * Math.sin(t * 71 + i * 2) + 0.18 * Math.sin(t * 113 + i); m.scale.set(0.9 + f * 0.15, 0.9 + f * 0.15, f); }); };
}

// Double allégé de la caisse (~10 % des facettes) : affiché au loin, et seul à projeter l'ombre de près.
const GHOST = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const light = new Map();
function lighter(model) {
  const group = new THREE.Group(), sources = [];
  model.body.traverse((m) => { if (m.isMesh && m.geometry.type !== 'ConeGeometry' && !model.details.includes(m)) sources.push(m); });
  for (const m of sources) {
    const count = (m.geometry.index ?? m.geometry.attributes.position).count;
    if (!light.has(m.geometry)) {
      const g = m.geometry.index ? m.geometry : mergeVertices(m.geometry, 1e-3), pos = g.attributes.position.array, idx = new Uint32Array(g.index.array);
      const want = Math.min(idx.length, Math.max(36, Math.floor((count * 0.1) / 3) * 3)), low = new THREE.BufferGeometry();
      let [out] = idx.length <= 60 ? [idx] : MeshoptSimplifier.simplify(idx, pos, 3, want, 0.05, ['Prune']);
      if (out.length > want * 2.5) [out] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, want, 0.06);
      // Seuls les sommets utilisés sont gardés.
      const map = new Map(), index = Array.from(out, (i) => { if (!map.has(i)) map.set(i, map.size); return map.get(i); });
      for (const [name, a] of Object.entries(g.attributes)) {
        const v = new Float32Array(map.size * a.itemSize);
        for (const [from, to] of map) for (let k = 0; k < a.itemSize; k++) v[to * a.itemSize + k] = a.getComponent(from, k);
        low.setAttribute(name, new THREE.BufferAttribute(v, a.itemSize));
      }
      low.setIndex(index);
      light.set(m.geometry, low);
    }
    if (!light.get(m.geometry).index.count) continue;
    const copy = new THREE.Mesh(light.get(m.geometry), m.material);
    copy.position.copy(m.position); copy.rotation.copy(m.rotation);
    copy.userData.solid = m.material; copy.castShadow = !m.material.transparent; copy.receiveShadow = true;
    m.castShadow = false;
    group.add(copy);
  }
  model.body.add(group);
  const wheelParts = [];
  for (const w of model.wheels) w.pivot.traverse((o) => { if (o.isMesh && o !== w.disc) wheelParts.push(o); });
  let state = null;
  // near = vrai : caisse détaillée + ombre du double ; faux : double seul ; 'cockpit' : ombre seule.
  return (near) => {
    if (near === state) return;
    state = near;
    const inside = near === 'cockpit';
    for (const w of model.wheels) w.pivot.visible = !inside;
    if (inside) { for (const m of sources) m.visible = false; for (const c of group.children) c.material = GHOST; return; }
    for (const m of sources) m.visible = near;
    for (const c of group.children) c.material = near ? GHOST : c.userData.solid;
  };
}

// Tôle déformable : chaque choc enfonce les sommets proches du point d'impact, puis la rayure apparaît dans la matière.
function bodywork(model, wear) {
  const originals = new Map(), homes = model.wheels.map((w) => w.pivot.position.clone());
  let next = 0;
  const jitter = (x, y, z, k) => Math.sin(x * 17.3 + y * 11.7 * k + z * 5.1) * Math.cos(z * 19.7 - x * 7.3 * k + y * 3.9);
  return {
    dent({ x, z, nx, nz, power, kind }) {
      const force = Math.min(1, Math.max(0, (power - 1.5) / 17)), y = kind === 'rail' ? 0.58 : 0.55;
      const hits = wear.uHits.value, near = hits.find((h) => h.w > 0 && Math.hypot(h.x - x, h.z - z) < 0.45), hit = near ?? hits[next++ % HITS];
      if (near) near.w = Math.min(1, near.w + force * 0.5 + 0.06); else hit.set(x, y, z, Math.min(1, 0.22 + force));
      if (force < 0.06) return;
      const depth = 0.05 + 0.3 * force, R = 0.5 + 0.62 * force;
      model.body.traverse((m) => {
        if (!m.isMesh || !m.geometry.attributes.position) return;
        if (!originals.has(m)) { originals.set(m, m.geometry); m.geometry = m.geometry.clone(); }
        const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, o = originals.get(m).attributes.position, q = m.position;
        let touched = false;
        for (let i = 0; i < p.count; i++) {
          const ax = p.getX(i) + q.x, ay = p.getY(i) + q.y, az = p.getZ(i) + q.z, d2 = ((ax - x) ** 2 + ((ay - y) * 0.7) ** 2 + (az - z) ** 2) / (R * R);
          if (d2 >= 1) continue;
          const f = (1 - d2) ** 2, j = jitter(ax, ay, az, 1), push = depth * f * (0.72 + 0.5 * j);
          let dx = p.getX(i) + nx * push - o.getX(i), dy = p.getY(i) + jitter(ax, ay, az, 2) * push * 0.4 - o.getY(i), dz = p.getZ(i) + nz * push - o.getZ(i);
          const l = Math.hypot(dx, dy, dz), max = 0.46;
          if (l > max) { dx *= max / l; dy *= max / l; dz *= max / l; }
          p.setXYZ(i, o.getX(i) + dx, o.getY(i) + dy, o.getZ(i) + dz);
          // Froissage : la normale suit les plis de la tôle.
          const c = f * Math.min(1, 0.35 + force) * 0.75, a = n.getX(i) + jitter(ax * 1.7, ay * 1.7, az * 1.7, 1) * c, b = n.getY(i) + jitter(ay * 1.9, az * 1.9, ax * 1.9, 2) * c, e = n.getZ(i) + jitter(az * 1.6, ax * 1.6, ay * 1.6, 3) * c, w = Math.hypot(a, b, e) || 1;
          n.setXYZ(i, a / w, b / w, e / w);
          touched = true;
        }
        if (touched) { p.needsUpdate = true; n.needsUpdate = true; }
      });
      // Une roue touchée se désaxe.
      model.wheels.forEach((w) => {
        const d = Math.hypot(w.pivot.position.x - x, w.pivot.position.z - z);
        if (d > 0.95 || force < 0.25) return;
        const k = force * (1 - d / 0.95);
        w.pivot.position.x += nx * 0.07 * k; w.pivot.position.z += nz * 0.09 * k;
        w.camber = Math.max(-0.2, Math.min(0.2, (w.camber ?? 0) + Math.sign(w.pivot.position.x) * 0.2 * k));
      });
    },
    repair() {
      for (const [m, g] of originals) { m.geometry.dispose(); m.geometry = g; }
      originals.clear();
      for (const h of wear.uHits.value) h.set(0, 0, 0, 0);
      wear.uDirt.value = 0; next = 0;
      model.wheels.forEach((w, i) => { w.pivot.position.copy(homes[i]); w.camber = 0; });
    },
  };
}
