import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './track.js';
import * as T from './textures.js';

const DUMMY = new THREE.Object3D();
const COLOR = new THREE.Color();

// Objets répétés, groupés par zones de 90 m : les zones hors champ (caméra ou ombres) ne sont pas dessinées.
// `range` : distance au-delà de laquelle une zone est masquée (voir Game.prepareView).
function instances(geo, mat, items, place, { range, ...opts } = {}) {
  const cells = new Map(), group = new THREE.Group();
  for (const it of items) {
    const k = `${Math.floor(it.x / 90)},${Math.floor(it.z / 90)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  for (const list of cells.values()) {
    const m = batch(geo, mat, list, place, opts);
    if (range) m.userData.range = range;
    group.add(m);
  }
  return group;
}

function batch(geo, mat, items, place, { cast = true, receive = true }) {
  const m = new THREE.InstancedMesh(geo, mat, items.length);
  items.forEach((it, i) => {
    DUMMY.position.set(0, 0, 0); DUMMY.rotation.set(0, 0, 0); DUMMY.scale.setScalar(1);
    COLOR.set('#fff');
    place(it, DUMMY, COLOR);
    DUMMY.updateMatrix();
    m.setMatrixAt(i, DUMMY.matrix);
    m.setColorAt(i, COLOR);
  });
  m.castShadow = cast; m.receiveShadow = receive;
  m.computeBoundingSphere();
  return m;
}

// Garde la normale « en boule » du feuillage, même sur la face arrière des cartes.
function softNormals(mat) {
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>',
      'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;');
  };
  return mat;
}

function terrain(track) {
  const { map, halfWidth } = track;
  const size = 1100, seg = 220;
  const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i) - 40;
    const d = track.distance(x, z);
    p.setXYZ(i, x, track.height(x, z, d) - 0.05, z);
    uv.setXY(i, x / 9, z / 9);
    const v = 0.88 + 0.16 * Math.sin(x * 0.05) * Math.cos(z * 0.043);
    COLOR.setRGB(v * map.tone[0], v * map.tone[1], v * map.tone[2]);
    // Accotement un peu plus sec le long de la piste.
    if (d < halfWidth + 7 && !map.snow) COLOR.multiply(new THREE.Color(1.12, 1.06, 0.98));
    COLOR.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  if (map.cliff) {
    // Roche nue sur les pentes, en strates horizontales.
    const [a, b] = map.cliff.map((c) => new THREE.Color(...c)), n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const steep = THREE.MathUtils.smoothstep(1 - n.getY(i), 0.06, 0.24);
      if (steep <= 0) continue;
      const band = 0.5 + 0.5 * Math.sin(p.getY(i) * 1.1 + Math.sin(p.getX(i) * 0.05));
      COLOR.copy(a).lerp(b, band);
      for (let k = 0; k < 3; k++) col[i * 3 + k] += (COLOR.toArray()[k] - col[i * 3 + k]) * steep;
    }
  }
  const tex = T.groundTexture(map.ground);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ normalMap: T.reliefOf(tex, map.snow ? 5 : 3), map: tex, vertexColors: true }));
  return chunks(m, seg, size);
}

// Découpe le terrain en dalles qui partagent les mêmes sommets : celles hors champ ne sont pas dessinées.
function chunks(mesh, seg, size) {
  const group = new THREE.Group(), { geometry: g, material } = mesh, n = 10, w = seg / n, all = g.index.array;
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    const idx = [];
    for (let y = cy * w; y < (cy + 1) * w; y++) for (let x = cx * w; x < (cx + 1) * w; x++) {
      for (let k = 0; k < 6; k++) idx.push(all[(y * seg + x) * 6 + k]);
    }
    const part = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'color']) part.setAttribute(name, g.attributes[name]);
    part.setIndex(idx);
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (const i of idx) box.expandByPoint(v.fromBufferAttribute(g.attributes.position, i));
    part.boundingBox = box; part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(part, material);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

function road(track) {
  const across = 6, pos = [], uv = [], idx = [], p = {}, w = track.halfWidth + 0.9;
  const reps = Math.round(track.length / 14);
  for (let i = 0; i <= track.n; i++) for (let k = 0; k <= across; k++) {
    track.at(i, w - (2 * w * k) / across, p);
    pos.push(p.x, track.base(p.x, p.z), p.z);
    uv.push(k / across, (i / track.n) * reps);
    if (i < track.n && k < across) {
      const a = i * (across + 1) + k, b = a + across + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const { road: look } = track.map, tex = T.roadTexture(look);
  // L'asphalte accroche la lumière rasante ; gravier et neige restent mats.
  const Material = look.lines || track.map.wet ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial;
  const m = new THREE.Mesh(g, new Material({
    ...(look.lines && { roughness: 0.62, envMapIntensity: 0.6 }), ...(track.map.wet && { roughness: 0.3, envMapIntensity: 0.85 }), normalMap: T.reliefOf(tex, look.lines ? 2.5 : 4.5, 1024),
    map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  m.receiveShadow = true;
  m.renderOrder = -2;
  return m;
}

function rails(track) {
  const RAIL_OFFSET = track.railOffset;
  const group = new THREE.Group();
  // Profil en W d'une glissière métallique : [saillie, hauteur].
  const prof = [[0, 0.42], [0.06, 0.48], [0.06, 0.54], [0, 0.6], [0.06, 0.66], [0.06, 0.72], [0, 0.78]];
  const pos = [], idx = [], posts = [], p = {};
  for (const side of [0, 1]) {
    const s = side ? -1 : 1;
    for (let i = 0; i < track.n; i++) {
      if (!track.rail[side][i]) continue;
      if (i % 2 === 0) { track.at(i, s * (RAIL_OFFSET + 0.1), p); posts.push({ ...p }); }
      if (!track.rail[side][(i + 1) % track.n]) continue;
      const base = pos.length / 3;
      for (const j of [i, i + 1]) for (const [o, y] of prof) {
        track.at(j, s * (RAIL_OFFSET - o), p);
        pos.push(p.x, track.base(p.x, p.z) + y, p.z);
      }
      for (let k = 0; k < prof.length - 1; k++) {
        const a = base + k, b = a + prof.length;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  const metal = new THREE.MeshStandardMaterial({ color: '#b4b8b8', metalness: 0.45, roughness: 0.5, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(flat, metal);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh, instances(new THREE.BoxGeometry(0.1, 0.85, 0.14).translate(0, 0.38, 0), new THREE.MeshLambertMaterial({ color: '#7d6f5d' }), posts, (q, o) => {
    o.position.set(q.x, track.base(q.x, q.z), q.z); o.rotation.y = q.heading;
  }));
  return group;
}

function crownGeometry(kind) {
  const rnd = mulberry32(40 + kind), cards = [];
  const [cy, ry, rx, count] = [[5.6, 3, 2.7, 34], [6.6, 4.2, 2.1, 36], [4.6, 2.5, 3, 34]][kind];
  const n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const u = rnd() * 2 - 1, a = rnd() * 6.283, r = 0.45 + 0.5 * Math.cbrt(rnd()), h = Math.sqrt(1 - u * u);
    const x = Math.cos(a) * h * r * rx, y = u * r * ry, z = Math.sin(a) * h * r * rx;
    const size = 2 + rnd() * 1.3;
    const g = new THREE.PlaneGeometry(size, size);
    g.rotateZ(rnd() * 6.28); g.rotateX((rnd() - 0.5) * 1.5); g.rotateY(rnd() * 6.28);
    g.translate(x, cy + y, z);
    const p = g.attributes.position, nn = g.attributes.normal, c = new Float32Array(12);
    for (let k = 0; k < 4; k++) {
      n.set(p.getX(k) / rx, (p.getY(k) - cy) / ry + 0.35, p.getZ(k) / rx).normalize();
      nn.setXYZ(k, n.x, n.y, n.z);
      const ao = 0.62 + 0.4 * r + 0.12 * u;
      c.set([ao, ao, ao], k * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    cards.push(g);
  }
  return mergeGeometries(cards);
}

function pineGeometry() {
  const rnd = mulberry32(61), cards = [], n = new THREE.Vector3();
  for (let tier = 0; tier < 14; tier++) {
    const t = tier / 13, len = 2.5 * (1 - t) + 0.5, y = 1.3 + t * 6.9, count = tier > 9 ? 5 : 7;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 6.283 + tier * 0.7 + rnd() * 0.3;
      const g = new THREE.PlaneGeometry(len * 0.85, len).translate(0, len / 2, 0);
      g.rotateX(Math.PI / 2 + 0.38 + rnd() * 0.22 - t * 0.5).rotateY(a).translate(0, y + 0.25, 0);
      const p = g.attributes.position, nn = g.attributes.normal, c = new Float32Array(12);
      for (let k = 0; k < 4; k++) {
        n.set(p.getX(k), 1.1, p.getZ(k)).normalize(); nn.setXYZ(k, n.x, n.y, n.z);
        const out = Math.hypot(p.getX(k), p.getZ(k)) / len, ao = 0.5 + 0.5 * Math.min(1, out);
        c.set([ao, ao, ao], k * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      cards.push(g);
    }
  }
  return mergeGeometries(cards);
}

// Palmier : tronc courbé et palmes retombantes en plusieurs segments.
const PALM = new THREE.CatmullRomCurve3([[0, -0.2, 0], [0.12, 2.2, 0], [0.5, 4.6, 0], [1.15, 6.6, 0]].map((v) => new THREE.Vector3(...v)));
const palmTrunk = () => new THREE.TubeGeometry(PALM, 10, 0.15, 8);
function palmGeometry() {
  const rnd = mulberry32(83), cards = [], n = new THREE.Vector3();
  for (let i = 0; i < 15; i++) {
    const len = 2.7 + rnd() * 0.8, rise = i < 9 ? 0.55 : 1.15, a = (i / (i < 9 ? 9 : 6)) * 6.283 + rnd() * 0.4;
    const g = new THREE.PlaneGeometry(1.15, len, 2, 6), p = g.attributes.position, nn = g.attributes.normal, c = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), t = p.getY(k) / len + 0.5;
      p.setXYZ(k, x, rise * Math.sin(t * 1.5) * 1.1 - t * t * (2.1 - rise * 0.6) - Math.abs(x) * 0.45, t * len * (1 - 0.18 * t));
      const l = 0.7 + 0.3 * t; c.set([l, l, l], k * 3);
    }
    g.rotateY(a).translate(1.15, 6.6, 0);
    for (let k = 0; k < p.count; k++) { n.set(p.getX(k) - 1.15, 2.2, p.getZ(k)).normalize(); nn.setXYZ(k, n.x, n.y, n.z); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    cards.push(g);
  }
  for (let i = 0; i < 4; i++) {
    const g = new THREE.SphereGeometry(0.13, 8, 6).translate(1.15 + Math.cos(i * 1.6) * 0.18, 6.45, Math.sin(i * 1.6) * 0.18), c = new Float32Array(g.attributes.position.count * 3).fill(0.35);
    const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.5, 0.45);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); cards.push(g);
  }
  return mergeGeometries(cards);
}

function cactusGeometry() {
  const tube = (r, len) => {
    const g = new THREE.CapsuleGeometry(r, len, 5, 22), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.09 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 11);
      p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
    }
    return g;
  };
  const g = mergeGeometries([
    tube(0.3, 4.4).translate(0, 2.2, 0),
    tube(0.2, 0.7).rotateZ(Math.PI / 2).translate(0.65, 2.3, 0), tube(0.2, 1.5).translate(1.05, 3.1, 0),
    tube(0.18, 0.6).rotateZ(Math.PI / 2).translate(-0.6, 1.7, 0), tube(0.18, 1).translate(-0.95, 2.3, 0),
  ]);
  g.computeVertexNormals();
  return g;
}

function rockGeometry() {
  const g = new THREE.IcosahedronGeometry(1.25, 3), p = g.attributes.position, c = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    // Facettes : on rabote la sphère par quelques plans.
    let r = 1.35;
    for (const [x, y, z, d] of [[1, 0.2, 0.3, 1], [-0.8, 0.3, 0.6, 1.05], [0.1, 1, 0.2, 0.85], [0.2, 0.4, -1, 0.95], [-0.7, 0.5, -0.6, 1.1], [0.5, 0.7, 0.7, 1.05]]) {
      const l = Math.hypot(x, y, z), dot = (v.x * x + v.y * y + v.z * z) / l;
      if (dot > 0.1) r = Math.min(r, d / dot);
    }
    r += 0.05 * Math.sin(v.x * 9 + v.y * 13) * Math.sin(v.z * 11);
    p.setXYZ(i, v.x * r, v.y * r * 0.95 + 0.45, v.z * r);
    const s = 0.86 + 0.14 * Math.sin(v.y * r * 9 + v.x * 2);
    c.set([s, s, s], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}

function vegetation(track) {
  const { map, halfWidth } = track, group = new THREE.Group();
  const [h0, h1, sat, lum] = map.leafTint;
  const card = (tex) => softNormals(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true }));
  const leafMat = card(T.leafTexture(map.leaf));
  const place = (t, o) => { o.position.set(t.x, t.y - 0.1, t.z); o.rotation.y = t.rot; o.scale.setScalar(t.scale * 1.15); };
  const bark = new THREE.MeshLambertMaterial({ map: T.barkTexture() });
  const plant = (kind, items, k) => {
    if (kind === 'tree') group.add(instances(crownGeometry(k), leafMat, items, (t, o, c) => { place(t, o); c.setHSL(h0 + t.tint * h1, sat, lum + t.tint * 0.17); }));
    if (kind === 'pine') group.add(instances(pineGeometry(), card(T.pineTexture(map.snow)), items, (t, o, c) => { place(t, o); c.setScalar(0.72 + t.tint * 0.28); }));
    if (kind === 'palm') {
      group.add(instances(palmGeometry(), card(T.pineTexture(false)), items, (t, o, c) => { place(t, o); c.setRGB(1.1 + t.tint * 0.3, 1.25, 0.9); }));
      group.add(instances(palmTrunk(), bark, items, place));
    }
    if (kind === 'cactus') group.add(instances(cactusGeometry(), new THREE.MeshLambertMaterial({ color: '#66804a' }), items, (t, o, c) => { place(t, o); c.setScalar(0.8 + t.tint * 0.3); }));
    if (kind === 'rock') group.add(instances(rockGeometry(), new THREE.MeshLambertMaterial({ color: map.rockColor ?? '#b0714c', vertexColors: true }), items, (t, o, c) => {
      place(t, o); o.scale.set(t.scale * (0.9 + t.tint * 0.3), t.scale * (0.7 + t.tint * 0.9), t.scale); c.setScalar(0.8 + t.tint * 0.3);
    }));
  };
  map.props.forEach((kind, k) => plant(kind, track.trees.filter((t) => t.kind === k), k));

  const of = (kind) => track.trees.filter((t) => map.props[t.kind] === kind);
  if (of('pine').length) group.add(instances(new THREE.CylinderGeometry(0.04, 0.22, 8, 7).translate(0, 3.8, 0), bark, of('pine'), place));
  if (of('tree').length) {
    const trunk = mergeGeometries([
      new THREE.CylinderGeometry(0.1, 0.24, 5.4, 7).translate(0, 2.5, 0),
      new THREE.CylinderGeometry(0.04, 0.09, 2.4, 5).rotateZ(0.7).translate(-0.7, 4.2, 0),
      new THREE.CylinderGeometry(0.04, 0.09, 2.2, 5).rotateX(0.7).translate(0, 4, 0.7),
    ]);
    group.add(instances(trunk, bark, of('tree'), place));
  }
  // Buissons au pied des arbres.
  const rnd = mulberry32(77), bushes = [], p = {};
  for (let i = 0; i < map.bushes; i++) {
    track.at(rnd() * track.n, (rnd() < 0.5 ? -1 : 1) * (halfWidth + 4.2 + rnd() * 16), p);
    const d = track.distance(p.x, p.z);
    if (d < halfWidth + 3.6) continue;
    bushes.push({ x: p.x, z: p.z, y: track.height(p.x, p.z, d), s: 0.24 + rnd() * 0.24, r: rnd() * 6.28, t: rnd() });
  }
  group.add(instances(crownGeometry(2).translate(0, -3.4, 0), leafMat, bushes, (b, o, c) => {
    o.position.set(b.x, b.y - 0.1, b.z); o.rotation.y = b.r; o.scale.set(b.s * 1.3, b.s, b.s * 1.3);
    c.setHSL(h0 + b.t * h1, sat, lum);
  }));
  return group;
}

function tufts(track) {
  const { map, halfWidth: HALF_WIDTH } = track, [h0, h1, sat, lum] = map.tuftTint;
  const rnd = mulberry32(99), items = [], p = {};
  for (let i = 0; i < map.tufts; i++) {
    const r = rnd();
    track.at(rnd() * track.n, (rnd() < 0.5 ? -1 : 1) * (HALF_WIDTH + 0.7 + r * r * 15), p);
    const d = track.distance(p.x, p.z);
    if (d < HALF_WIDTH + 0.4) continue;
    items.push({ x: p.x, z: p.z, y: track.height(p.x, p.z, d), s: 0.5 + rnd() * 0.75, r: rnd() * 3.14, t: rnd() });
  }
  const a = new THREE.PlaneGeometry(0.95, 0.6).translate(0, 0.27, 0), g = mergeGeometries([a, a.clone().rotateY(1.57)]);
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  const mat = softNormals(new THREE.MeshLambertMaterial({ map: T.tuftTexture(map.tuft), alphaTest: 0.35, side: THREE.DoubleSide }));
  return instances(g, mat, items, (t, o, c) => {
    o.position.set(t.x, t.y - 0.06, t.z); o.rotation.y = t.r; o.scale.setScalar(t.s);
    c.setHSL(h0 + t.t * h1, sat, lum);
  }, { cast: false, range: 110 });
}

// Pierres en volume au bord de la piste.
function stones(track) {
  const { map, halfWidth } = track, rnd = mulberry32(131), items = [], p = {};
  for (let i = 0; i < (map.road.lines ? 700 : 2600); i++) {
    const r = rnd();
    track.at(rnd() * track.n, (rnd() < 0.5 ? -1 : 1) * (halfWidth - 0.5 + r * 3.2), p);
    items.push({ x: p.x, z: p.z, s: 0.03 + rnd() ** 4 * 0.2, a: rnd() * 6, b: rnd() * 6, t: rnd() });
  }
  return instances(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: map.stone ?? map.road.base, flatShading: true }), items, (q, o, c) => {
    o.position.set(q.x, track.base(q.x, q.z) + q.s * 0.25, q.z); o.rotation.set(q.a, q.b, 0); o.scale.set(q.s, q.s * 0.7, q.s * 1.2); c.setScalar(0.65 + q.t * 0.4);
  }, { range: 60 });
}

// Panneaux de virage et piles de pneus.
function furniture(track) {
  const group = new THREE.Group(), signs = [], tires = [], p = {};
  for (const side of [0, 1]) for (let i = 0; i < track.n; i += 11) {
    const k = track.curvature[i];
    if (!track.rail[side][i] || Math.abs(k) < 0.017 || (k > 0 ? 1 : 0) !== side) continue;
    track.at(i, (side ? -1 : 1) * (track.railOffset + 1.1), p);
    signs.push({ ...p, side });
  }
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) {
    track.at(3 + k * 0.62, s * (track.halfWidth + 1.5), p);
    for (let y = 0; y < 3; y++) tires.push({ ...p, y, k });
  }
  const at = (q, o) => { o.position.set(q.x, track.base(q.x, q.z), q.z); o.rotation.y = q.heading; };
  const face = new THREE.MeshLambertMaterial({ map: T.chevronTexture() }), back = new THREE.MeshLambertMaterial({ color: '#8d9296' });
  for (const side of [0, 1]) {
    const list = signs.filter((q) => q.side === side);
    if (!list.length) continue;
    // La face imprimée regarde vers l'arrière de la piste, un peu tournée vers la route.
    const board = new THREE.BoxGeometry(1.5, 0.75, 0.06);
    if (side) { const uv = board.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
    board.translate(0, 1.55, 0).rotateY(side ? 0.7 : -0.7);
    group.add(instances(board, [back, back, back, back, back, face], list, at));
  }
  if (signs.length) group.add(instances(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 8).translate(0, 0.75, 0), back, signs, at));
  const tire = new THREE.TorusGeometry(0.21, 0.105, 10, 22).rotateX(Math.PI / 2).scale(1, 1.05, 1);
  group.add(instances(tire, new THREE.MeshStandardMaterial({ roughness: 0.85 }), tires, (q, o, c) => {
    o.position.set(q.x, track.base(q.x, q.z) + 0.11 + q.y * 0.21, q.z); c.set(q.y === 1 ? '#d8dadb' : q.k % 2 ? '#a5161c' : '#1c1c1e');
  }));
  return group;
}

function gantry(track) {
  const HALF_WIDTH = track.halfWidth;
  const group = new THREE.Group(), p = track.at(0, 0);
  group.position.set(p.x, track.base(p.x, p.z), p.z);
  group.rotation.y = p.heading;
  const steel = new THREE.MeshStandardMaterial({ color: '#c9ccd0', metalness: 0.5, roughness: 0.4 });
  const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; group.add(o); return o; };
  for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.14, 0.14, 7.5, 12).translate(s * (HALF_WIDTH + 1.6), 2.7, 0), steel);
  const banner = new THREE.MeshLambertMaterial({ map: T.bannerTexture() });
  const dark = new THREE.MeshLambertMaterial({ color: '#15307f' });
  mesh(new THREE.BoxGeometry(HALF_WIDTH * 2 + 3.4, 1.5, 0.2).translate(0, 5.8, 0), [dark, dark, dark, dark, banner, banner]);
  // Ligne à damier au sol.
  const check = T.toTexture(T.canvas(256, 32, (g) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#1c1c1c' : '#f4f4f4'; g.fillRect(x * 16, y * 16, 16, 16); }
  }));
  const line = new THREE.Mesh(new THREE.PlaneGeometry(HALF_WIDTH * 2 - 0.6, 1.4).rotateX(-Math.PI / 2).translate(0, 0.02, 0),
    new THREE.MeshLambertMaterial({ map: check, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  line.receiveShadow = true; line.renderOrder = -1;
  group.add(line);
  return group;
}

export function createCones(count) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const paint = (g, fn) => {
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) COLOR.set(fn(p.getY(i))).toArray(c, i * 3);
    return g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  };
  const seg = (r1, r2, y, h, color) => paint(new THREE.CylinderGeometry(r2, r1, h, 14, 1, true).translate(0, y + h / 2, 0), () => color);
  const g = mergeGeometries([
    paint(new THREE.BoxGeometry(0.5, 0.06, 0.5).translate(0, 0.03, 0), () => '#e8480c'),
    seg(0.19, 0.145, 0.06, 0.22, '#ff5a12'), seg(0.145, 0.1, 0.28, 0.2, '#ffffff'),
    seg(0.1, 0.075, 0.48, 0.12, '#ff5a12'), seg(0.075, 0.03, 0.6, 0.18, '#ff5a12'),
  ]);
  const m = new THREE.InstancedMesh(g, mat, count);
  m.castShadow = true; m.frustumCulled = false;
  return m;
}

export function buildWorld(scene, renderer, track) {
  const { map } = track, [sunColor, sunPower, sunDir] = map.sun;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), new THREE.MeshBasicMaterial({ map: T.skyTexture(map.sky, sunDir), side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -10;
  // Disque solaire très lumineux : il alimente le halo, les rayons et les reflets.
  const sunVec = new THREE.Vector3(...sunDir).normalize();
  if (!map.overcast) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(17, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(sunColor).multiplyScalar(map.discPower ?? 14), fog: false, depthWrite: false }));
    disc.position.copy(sunVec).multiplyScalar(860); disc.lookAt(0, 0, 0); disc.renderOrder = -9;
    sky.add(disc);
  }
  scene.fog = new THREE.Fog(...map.fog);

  scene.add(sky, terrain(track), road(track), rails(track), vegetation(track), tufts(track), stones(track), furniture(track), gantry(track));
  scene.add(new THREE.HemisphereLight(...map.hemi));
  const sun = new THREE.DirectionalLight(sunColor, sunPower);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 10, far: 240 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // Reflets : le décor réel (arbres, piste, ciel) est photographié depuis la ligne de départ.
  const c = track.at(track.n - 6), y = track.base(c.x, c.z);
  sun.target.position.set(c.x, 0, c.z); sun.position.set(c.x + sunDir[0], sunDir[1], c.z + sunDir[2]);
  sky.position.set(c.x, y, c.z);
  scene.updateMatrixWorld(true);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0, 0.5, 1000, { size: 256, position: new THREE.Vector3(c.x, y + 1.3, c.z) });
  scene.environment = env.texture;
  scene.environmentIntensity = 0.95;
  pmrem.dispose();

  const ranged = [];
  scene.traverse((o) => { if (o.userData.range) ranged.push(o); });
  const dispose = () => {
    scene.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh || o.isLight) o.dispose();
      for (const m of [o.material ?? []].flat()) { m.map?.dispose(); m.normalMap?.dispose(); m.dispose(); }
    });
    env.dispose();
  };
  return { sky, sun, sunVec, ranged, dispose };
}
