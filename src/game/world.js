import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './track.js';
import * as T from './textures.js';
import { tint } from './textures.js';
import * as H from './hardsurface.js';
import { bale, fence, house, pole } from './houses.js';
import { buildCity, cityWalls } from './city.js';
import { buildDecor } from './decor.js';
import { roadShader } from './reflect.js';
import { buildWinter, snowy } from './winter.js';
import { Stream } from './stages/stream.js';

const DUMMY = new THREE.Object3D();
const COLOR = new THREE.Color();

// Temps partagé par les effets animés du décor (vent, nuages).
export const uTime = { value: 0 };

// Matériau PBR complet : couleur, relief, occlusion, rugosité et métal issus de la même photo.
export function pbr(set, o = {}) {
  return new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normal, aoMap: set.arm, roughnessMap: set.arm, metalnessMap: set.arm, metalness: 0, roughness: 1, ...o });
}

// Objets répétés, groupés par zones de 90 m : les zones hors champ (caméra ou ombres) ne sont pas dessinées.
// `range` : distance au-delà de laquelle une zone est masquée (voir Game.prepareView).
function instances(geo, mat, items, place, { range, cell = 90, from, to, ...opts } = {}) {
  const cells = new Map(), group = new THREE.Group();
  for (const it of items) {
    const k = `${Math.floor(it.x / cell)},${Math.floor(it.z / cell)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  for (const list of cells.values()) {
    const m = batch(geo, mat, list, place, opts);
    if (range) m.userData.range = range;
    // Niveau de détail : visible seulement entre deux distances.
    if (from !== undefined || to !== undefined) m.userData.lod = [from ?? -1, to ?? Infinity];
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
  if (mat.userData?.depth) m.customDepthMaterial = mat.userData.depth;
  m.computeBoundingSphere();
  return m;
}

// Feuillage : normales de la photo, normales en boule pour le volume, et lumière qui traverse les feuilles.
const TRANSLUCENT = `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{ // Diffusion sous la surface : éclat à contre-jour + lumière enroulée autour de la feuille (l'ombre reçue compte).
  vec3 sunDir = directionalLights[0].direction;
  float through = pow(saturate(dot(-geometryViewDir, normalize(sunDir + normal*.35))), 3.)*1.5;
  float around = saturate(dot(-normal, sunDir)*.55+.45)*.42;
  vec3 leafy = diffuseColor.rgb*vec3(1.25,1.2,.55);
  reflectedLight.directDiffuse += directLight.color*leafy*RECIPROCAL_PI*(through+around)*uTranslucency;
}
#endif`;
export function softNormals(mat, translucency = 1) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTranslucency = { value: translucency };
    s.fragmentShader = `uniform float uTranslucency;\n${s.fragmentShader}`
      .replace('#include <normal_fragment_begin>', `float faceDirection = 1.; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;
        #ifdef USE_NORMALMAP_TANGENTSPACE
          mat3 tbn = getTangentFrame( - vViewPosition, normal, vNormalMapUv );
        #endif`)
      .replace('#include <lights_fragment_end>', TRANSLUCENT);
  };
  return mat;
}

// Ombres de nuages qui glissent lentement sur le sol.
const CLOUDS = `{ vec2 q = vW.xz*.011+vec2(uTime*.035, uTime*.021);
  float n = sin(q.x*1.7+sin(q.y*2.3))*sin(q.y*1.9+cos(q.x*1.3))+.4*sin(q.x*4.1-q.y*3.3);
  diffuseColor.rgb *= mix(.66, 1., smoothstep(-.75,.05,n)); }`;

// Vent : le feuillage ondule, et son ombre avec lui.
const SWAY = `#include <begin_vertex>
#ifdef USE_INSTANCING
  { float ph = instanceMatrix[3].x*.23+instanceMatrix[3].z*.19, h = max(position.y-1.,0.)*.016;
    transformed.x += (sin(uTime*1.3+ph)+.5*sin(uTime*3.1+ph*2.+position.z*1.7))*h;
    transformed.z += (cos(uTime*1.1+ph)+.5*sin(uTime*2.7+ph+position.x*1.9))*h; }
#endif`;
const sway = (s) => {
  s.uniforms.uTime = uTime;
  s.vertexShader = `uniform float uTime;\n${s.vertexShader}`.replace('#include <begin_vertex>', SWAY);
};
export function foliage(mat, translucency) {
  softNormals(mat, translucency);
  const soft = mat.onBeforeCompile;
  mat.onBeforeCompile = (s) => { soft(s); sway(s); };
  mat.userData.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: 0.4 });
  mat.userData.depth.onBeforeCompile = sway;
  return mat;
}

const ZONE_TINT = { bois: new THREE.Color(0.82, 0.86, 0.78), nature: new THREE.Color(1, 1, 1), hameau: new THREE.Color(1.04, 1.02, 0.95), plaine: new THREE.Color(1.3, 1.1, 0.68), eolien: new THREE.Color(1.12, 1.08, 0.82), rochers: new THREE.Color(0.95, 0.92, 0.88), public: new THREE.Color(1, 1.02, 0.92), industriel: new THREE.Color(0.98, 0.88, 0.86) };

function terrain(track, assets) {
  const { map, halfWidth } = track;
  const size = 1500, seg = 300;
  const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i) - 40;
    const d = track.distance(x, z);
    p.setXYZ(i, x, track.height(x, z, d) - 0.05, z);
    uv.setXY(i, x / 3.2, z / 3.2);
    const v = 0.88 + 0.16 * Math.sin(x * 0.05) * Math.cos(z * 0.043);
    COLOR.setRGB(v * map.tone[0], v * map.tone[1], v * map.tone[2]);
    // Teinte selon la zone : champs dorés, sol gris des friches, sous-bois sombre.
    if (!map.snow && !map.city) COLOR.multiply(ZONE_TINT[track.zone(track.last)]);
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
  const k = tint(assets.ground, map.ground.base), rockTint = tint(assets.rock, map.ground.base);
  const mat = pbr(assets.ground, { color: k, vertexColors: true, envMapIntensity: 0.28, normalScale: new THREE.Vector2(1.2, 1.2) });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime, uRock: { value: assets.rock.map }, uRockTint: { value: new THREE.Vector3(rockTint.r / k.r, rockTint.g / k.g, rockTint.b / k.b) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying float vSteep;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vSteep = 1.-normal.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uRock; uniform vec3 uRockTint; uniform float uTime; varying vec3 vW; varying float vSteep;`)
      .replace('#include <map_fragment>', `
        // Deux échelles mélangées : la répétition de la photo ne se voit plus de loin.
        vec3 near = texture2D(map, vMapUv).rgb, wide = texture2D(map, vMapUv*.137+.31).rgb;
        vec3 base = mix(near, wide, .25+.35*smoothstep(20., 90., vViewPosition.z));
        ${map.cliff ? 'float cliff = smoothstep(.05,.2,vSteep); if(cliff>0.) base = mix(base, texture2D(uRock, vec2((vW.x+vW.z)*.11, vW.y*.14)).rgb*uRockTint, cliff);' : ''}
        diffuseColor.rgb *= base;
        ${map.overcast || map.night ? '' : CLOUDS}`);
  };
  if (map.snow) {
    // Neige : roche à nu selon la pente et un bruit, grains brillants, ombres bleutées.
    const base = mat.onBeforeCompile;
    mat.onBeforeCompile = (s) => {
      base(s);
      s.fragmentShader = s.fragmentShader.replace('float cliff = smoothstep(.05,.2,vSteep);', `float grain = texture2D(uRock, vW.xz*.021).g, patchy = texture2D(uRock, vW.xz*.0047+.4).r; float cliff = smoothstep(.17,.36,vSteep+(grain-.4)*.42+(patchy-.4)*.35);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(max(roughnessFactor,.72), .9, cliffMask);`)
        .replace('#include <opaque_fragment>', `{ vec3 cell = floor(vW*95.); float spark = fract(sin(dot(cell,vec3(12.98,78.23,37.7)))*43758.5); float tw = step(.9965,spark)*pow(max(0.,dot(normalize(vViewPosition),normal)),.5)*(1.-smoothstep(6.,26.,vViewPosition.z)); outgoingLight += tw*.55*(1.-cliffMask); float shade = 1.-smoothstep(.12,.6,dot(outgoingLight,vec3(.33))); outgoingLight *= mix(vec3(1.),vec3(.93,.98,1.08),shade*(1.-cliffMask)); }\n#include <opaque_fragment>`)
        .replace('diffuseColor.rgb *= base;', 'cliffMask = cliff; diffuseColor.rgb *= base;').replace('#include <common>', '#include <common>\nfloat cliffMask = 0.;');
    };
  }
  const m = new THREE.Mesh(g, mat);
  return chunks(m, seg, size);
}

// Découpe le terrain en dalles qui partagent les mêmes sommets : celles hors champ ne sont pas dessinées.
function chunks(mesh, seg, size) {
  const group = new THREE.Group(), { geometry: g, material } = mesh, n = 12, w = seg / n, all = g.index.array;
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

// Les rues adjacentes sont goudronnées dès que le circuit possède du goudron.
const map0 = (track) => track.map.road.lines || !track.paved.some(Boolean);

function road(track, assets) {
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
  const { road: look, wet, overcast, night } = track.map, tile = (t) => { const c = t.clone(); c.repeat.set(4, 4); return c; };
  const normalMap = tile(assets.road.normal), arm = tile(assets.road.arm);
  const mat = new THREE.MeshStandardMaterial({
    map: T.roadTexture(look, assets.road), normalMap, aoMap: arm, roughnessMap: arm, roughness: look.lines ? 0.85 : 1, metalness: 0,
    normalScale: new THREE.Vector2(1.15, 1.15), envMapIntensity: wet ? 1 : 0.45,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const clouds = overcast || night ? '' : CLOUDS, common = { width: 2 * w, wet: !!wet, rain: !!track.map.rain, time: uTime, before: clouds };
  roadShader(mat, { ...common, tar: !!look.lines, snow: !!track.map.snow });
  // Portions goudronnées : second revêtement sur les mêmes sommets, par groupes de facettes.
  let second = mat;
  if (track.paved.some(Boolean)) {
    const tarN = tile(assets.tar.normal), tarA = tile(assets.tar.arm);
    second = new THREE.MeshStandardMaterial({ map: T.roadTexture({ base: '#5a5957', light: '104,103,106', dark: '48,48,52', rut: '34,34,38', rutAlpha: 0.2, soft: 14, lines: true }, assets.tar), normalMap: tarN, aoMap: tarA, roughnessMap: tarA, roughness: 0.92, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.45, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    if (wet) { second.roughness = 0.6; second.envMapIntensity = 1; }
    roadShader(second, { ...common, tar: true, snow: !!track.map.snow });
    for (let i = 0, from = 0; i < track.n; i++) if (i === track.n - 1 || track.paved[i + 1] !== track.paved[from]) { g.addGroup(from * across * 6, (i + 1 - from) * across * 6, track.paved[from]); from = i + 1; }
  }
  const m = new THREE.Mesh(g, second === mat ? mat : [mat, second]);
  m.receiveShadow = true;
  m.renderOrder = -2;
  m.userData.side = map0(track) ? mat : second;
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
  const metal = new THREE.MeshStandardMaterial({ color: '#b9bdbe', metalness: 0.85, roughness: 0.38, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(flat, metal);
  mesh.castShadow = mesh.receiveShadow = true;
  const post = H.railPost(), at = (q, o) => { o.position.set(q.x, track.base(q.x, q.z), q.z); o.rotation.y = q.heading; };
  group.add(mesh, instances(post.steel, new THREE.MeshStandardMaterial({ color: '#8b8f90', metalness: 0.7, roughness: 0.5 }), posts, at),
    instances(post.reflector, new THREE.MeshStandardMaterial({ color: '#ff7a1a', emissive: '#ff5a08', emissiveIntensity: 0.5, roughness: 0.3 }), posts.filter((_, i) => i % 3 === 0), at, { cast: false, range: 90 }));
  return group;
}

// Palmier : tronc courbé et palmes retombantes en plusieurs segments.
const PALM = new THREE.CatmullRomCurve3([[0, -0.2, 0], [0.12, 2.2, 0], [0.5, 4.6, 0], [1.15, 6.6, 0]].map((v) => new THREE.Vector3(...v)));
export const palmTrunk = () => new THREE.TubeGeometry(PALM, 10, 0.15, 8);
export function palmGeometry() {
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

export function cactusGeometry() {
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

export function rockGeometry(detail = 3) {
  // Sommets soudés : relief continu, la photo apporte le grain.
  const g = mergeVertices(new THREE.IcosahedronGeometry(1.25, detail), 1e-3), p = g.attributes.position, c = new Float32Array(p.count * 3), v = new THREE.Vector3();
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

// Feuilles photographiées, recolorées selon la saison ; `snow` les couvre de neige par le dessus.
export function leafMaterial(set, { recolor, snow = 0, translucency = 1 }) {
  const mat = foliage(new THREE.MeshLambertMaterial({ map: set.map, normalMap: set.normal, alphaTest: 0.38, side: THREE.DoubleSide, vertexColors: true }), translucency);
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (s) => {
    before(s);
    Object.assign(s.uniforms, { uAverage: { value: set.average }, uRecolor: { value: recolor }, uSnow: { value: snow } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <begin_vertex>', 'vUp = normal.y;\n#include <begin_vertex>');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uAverage; uniform float uRecolor, uSnow; varying float vUp;')
      .replace('#include <map_fragment>', `vec4 leaf = texture2D(map, vMapUv);
        const vec3 LUM = vec3(.3,.59,.11);
        float grey = dot(leaf.rgb, LUM)/dot(uAverage, LUM);
        // La couleur moyenne vient de l'instance ; la photo apporte nervures, ombres et nuances.
        diffuseColor = vec4(mix(leaf.rgb/uAverage, vec3(grey), uRecolor), leaf.a);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8,.86,.94)*(.75+.25*grey), uSnow*smoothstep(-.85,.5,vUp+(grey-1.)*.55));`);
  };
  return mat;
}

function vegetation(track, assets) {
  const { map, halfWidth } = track, group = new THREE.Group(), { shapes, leaves } = assets.trees;
  const place = (t, o) => { o.position.set(t.x, t.y - 0.12, t.z); o.rotation.y = t.rot; o.scale.setScalar(t.scale * 1.05); };
  const bark = new THREE.MeshLambertMaterial({ map: assets.bark.map, normalMap: assets.bark.normal, color: tint(assets.bark, map.id === 'automne' || map.theme === 'cerisiers' ? '#7d6e60' : '#6b5a48') });
  const materials = {};
  const material = (kind, o) => (materials[kind + JSON.stringify(o)] ??= leafMaterial(leaves[kind], o));
  // Palette du circuit : du ton sombre au ton clair, un tirage par arbre.
  const [r, dr, g, dg, b, db] = map.leaf, dark = new THREE.Color(`rgb(${r | 0},${g | 0},${b | 0})`), light = new THREE.Color(`rgb(${(r + dr) | 0},${(g + dg) | 0},${(b + db) | 0})`);
  const seasonal = map.recolor ?? 0.35, tone = (t, c) => c.copy(dark).lerp(light, 0.28 + t * 0.5);
  const species = (kind, k) => (kind === 'pine' ? ['pine1', 'pine2', 'pine1'] : map.species ?? ['oak1', 'ash', 'oak2'])[k];
  const NEAR = 48;
  const tree = (name, items, color, options) => {
    if (!items.length) return;
    const leaf = material(name.replace(/\d/, ''), options), cell = 45;
    for (const [part, mat, paint] of [['feuilles', leaf, color], ['tronc', bark, null]]) {
      const at = (t, o, c) => { place(t, o); paint?.(t, c); };
      // De près, l'ombre vient de la version légère : même silhouette, cinq fois moins de facettes.
      const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
      ghost.userData.depth = mat.userData.depth;
      group.add(instances(shapes[`${name}:${part}`], mat, items, at, { cell, to: NEAR, cast: false }), instances(shapes[`${name}:${part}:loin`], ghost, items, (t, o) => place(t, o), { cell, to: NEAR, receive: false }), instances(shapes[`${name}:${part}:loin`], mat, items, at, { cell, from: NEAR }));
    }
  };
  map.props.forEach((kind, k) => {
    const items = track.trees.filter((t) => t.kind === k);
    if (kind === 'tree') tree(species(kind, k), items, (t, c) => tone(t.tint, c), { recolor: seasonal });
    if (kind === 'pine') tree(species(kind, k), items, (t, c) => c.set('#3d5a26').multiplyScalar(0.8 + t.tint * 0.5), { recolor: 0.2, snow: map.snow ? 0.92 : 0, translucency: 0.6 });
    if (kind === 'palm') {
      const frond = foliage(new THREE.MeshLambertMaterial({ map: T.pineTexture(false), alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true }));
      group.add(instances(palmGeometry(), frond, items, (t, o, c) => { place(t, o); c.setRGB(1.1 + t.tint * 0.3, 1.25, 0.9); }), instances(palmTrunk(), bark, items, place));
    }
    if (kind === 'cactus') group.add(instances(cactusGeometry(), new THREE.MeshStandardMaterial({ color: '#66804a', roughness: 0.75, envMapIntensity: 0.5 }), items, (t, o, c) => { place(t, o); c.setScalar(0.8 + t.tint * 0.3); }));
    if (kind === 'rock') group.add(instances(rockGeometry(), pbr(assets.rock, { color: tint(assets.rock, map.rockColor ?? '#b0714c'), vertexColors: true, envMapIntensity: 0.6 }), items, (t, o, c) => {
      place(t, o); o.scale.set(t.scale * (0.9 + t.tint * 0.3), t.scale * (0.7 + t.tint * 0.9), t.scale); c.setScalar(0.8 + t.tint * 0.3);
    }));
  });

  // Buissons au pied des arbres.
  const rnd = mulberry32(77), bushes = [], p = {};
  for (let i = 0; i < map.bushes; i++) {
    track.at(rnd() * track.n, (rnd() < 0.5 ? -1 : 1) * (halfWidth + 4.2 + rnd() * 16), p);
    const d = track.distance(p.x, p.z);
    if (d < halfWidth + 3.6) continue;
    bushes.push({ x: p.x, z: p.z, y: track.height(p.x, p.z, d), s: 0.6 + rnd() * 0.65, r: rnd() * 6.28, t: rnd() });
  }
  const shrub = material('ash', { recolor: seasonal, snow: map.snow ? 0.9 : 0 });
  const at = (q, o, c) => { o.position.set(q.x, q.y - 0.12, q.z); o.rotation.y = q.r; o.scale.set(q.s * 1.15, q.s, q.s * 1.15); tone(q.t, c); };
  group.add(instances(shapes['bush:feuilles'], shrub, bushes, at, { cell: 45, to: 26 }), instances(shapes['bush:feuilles:loin'], shrub, bushes, at, { cell: 45, from: 26 }));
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
    // Hautes herbes serrées dans la plaine, rares sur les friches.
    const zone = track.zone(track.last), field = zone === 'plaine';
    if (zone === 'industriel' && rnd() < 0.7) continue;
    if (track.junctions.some((j) => { const dx = p.x - j.x, dz = p.z - j.z, a = dx * j.ux + dz * j.uz; return a > -3 && a < j.length && Math.abs(dx * j.uz - dz * j.ux) < j.half + 1; })) continue;
    items.push({ x: p.x, z: p.z, y: track.height(p.x, p.z, d), s: (0.5 + rnd() * 0.75) * (field ? 1.55 : 1), r: rnd() * 3.14, t: rnd(), field });
  }
  const a = new THREE.PlaneGeometry(0.95, 0.6).translate(0, 0.27, 0), g = mergeGeometries([a, a.clone().rotateY(1.57)]);
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  const mat = softNormals(new THREE.MeshLambertMaterial({ map: T.tuftTexture(map.tuft), alphaTest: 0.35, side: THREE.DoubleSide }), 0.8);
  return instances(g, mat, items, (t, o, c) => {
    o.position.set(t.x, t.y - 0.06, t.z); o.rotation.y = t.r; o.scale.setScalar(t.s);
    c.setHSL(h0 + t.t * h1, sat, lum);
    if (t.field && !map.snow) c.multiply(ZONE_TINT.plaine);
  }, { cast: false, range: 110 });
}

// Pierres en volume au bord de la piste.
function stones(track, assets) {
  const { map, halfWidth } = track, rnd = mulberry32(131), items = [], p = {};
  for (let i = 0; i < (map.road.lines ? 700 : 2600); i++) {
    const r = rnd();
    track.at(rnd() * track.n, (rnd() < 0.5 ? -1 : 1) * (halfWidth - 0.5 + r * 3.2), p);
    items.push({ x: p.x, z: p.z, s: 0.03 + rnd() ** 4 * 0.2, a: rnd() * 6, b: rnd() * 6, t: rnd() });
  }
  return instances(rockGeometry(1).translate(0, -0.45, 0).scale(0.8, 0.8, 0.8), pbr(assets.rock, { color: tint(assets.rock, map.stone ?? map.road.base, 0.9), vertexColors: true, envMapIntensity: 0.4 }), items, (q, o, c) => {
    o.position.set(q.x, track.base(q.x, q.z) + q.s * 0.25, q.z); o.rotation.set(q.a, q.b, 0); o.scale.set(q.s, q.s * 0.7, q.s * 1.2); c.setScalar(0.65 + q.t * 0.4);
  }, { range: 60 });
}

// Hameaux : maisons au style du pays, clôtures, meules de foin et ligne électrique.
function village(track, assets) {
  const { map } = track, group = new THREE.Group(), homes = track.structures.filter((s) => s.kind === 'house');
  const style = map.village ?? 'campagne', S = (o) => new THREE.MeshStandardMaterial(o), plaster = { normalMap: assets.rock.normal, normalScale: new THREE.Vector2(0.25, 0.25), aoMap: assets.rock.arm };
  const snow = map.snow, wood = { map: assets.bark.map, normalMap: assets.bark.normal };
  const looks = {
    wall: S({ ...plaster, roughness: 0.93, envMapIntensity: 0.5 }),
    roof: S({ color: snow ? '#e8eef4' : { campagne: '#9c4a30', chalet: '#4c3f38', adobe: '#b0603a', case: '#a8874e' }[style], normalMap: assets.rock.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: snow ? 0.75 : 0.86, side: THREE.DoubleSide, envMapIntensity: 0.5 }),
    wood: S({ ...wood, color: tint(assets.bark, style === 'chalet' ? '#7d5434' : style === 'campagne' ? '#5d4632' : '#7b6248'), roughness: 0.84, envMapIntensity: 0.4 }),
    trim: S({ color: style === 'chalet' ? '#e9e2d2' : '#ddd8cc', roughness: 0.7 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#141c24', roughness: 0.06, metalness: 0, clearcoat: 1, envMapIntensity: 1.6, emissive: '#ffb765', emissiveIntensity: map.night ? 2.4 : map.id === 'automne' || map.id === 'erables' ? 0.5 : 0 }),
    stone: pbr(assets.rock, { color: tint(assets.rock, '#8d857a'), envMapIntensity: 0.5 }),
    metal: S({ color: '#6d7276', roughness: 0.48, metalness: 0.9 }),
  };
  const palette = { campagne: ['#e6dcc3', '#d9c3a0', '#e2d3c8', '#c9cfc4'], chalet: ['#8a6242', '#7a5638'], adobe: ['#c98d5c', '#d6a272', '#b9784c'], case: ['#c9a46c', '#8fb5b0', '#d8b48a'] }[style];
  const at = (s, o) => {
    o.position.set(s.x, track.height(s.x, s.z, track.distance(s.x, s.z)) + 0.12, s.z);
    // Façade tournée vers la piste.
    o.rotation.y = s.heading - (s.side * Math.PI) / 2;
  };
  for (const v of [0, 1]) {
    const list = homes.filter((s) => s.variant === v);
    if (!list.length) continue;
    for (const [part, g] of Object.entries(house(style, v))) group.add(instances(g, looks[part], list, (s, o, c) => { at(s, o); if (part === 'wall') c.set(palette[Math.floor(s.tint * palette.length)]); }, { cell: 120, cast: ['wall', 'roof', 'wood', 'stone'].includes(part), ...(part === 'metal' && { range: 90 }) }));
  }
  // Clôture entre la maison et la route, foin autour des fermes.
  const rails = [], bales = [], poles = [], p = {};
  for (const s of homes) {
    const i = track.locate(s.x, s.z, 0, track.n >> 1), lat = Math.abs(track.lateral(s.x, s.z, i));
    for (let k = -2; k <= 2; k++) if (k !== 0) { track.at(i + (k * 2.5) / track.step, s.side * (lat - 5.6), p); if (track.distance(p.x, p.z) > track.halfWidth + 5) rails.push({ ...p }); }
    if (s.tint > 0.45 && ['campagne', 'adobe'].includes(style)) for (let k = 0; k < 3; k++) { track.at(i + (3.2 + k * 0.9) / track.step * 2, s.side * (lat + 1 + (k % 2) * 1.6), p); if (!homes.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 6)) bales.push({ ...p, r: k }); }
  }
  for (let i = 10; i < track.n; i += 19) { track.at(i, track.halfWidth + 10.5, p); if (track.distance(p.x, p.z) > track.halfWidth + 9 && !track.structures.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < s.r + 1.5)) poles.push({ ...p, i, y: track.height(p.x, p.z, track.halfWidth + 10.5) }); }
  const ground = (q, o) => { o.position.set(q.x, track.height(q.x, q.z, track.distance(q.x, q.z)), q.z); o.rotation.y = q.heading + Math.PI / 2; };
  if (rails.length) group.add(instances(fence(), looks.wood, rails, ground, { range: 110 }));
  if (bales.length) group.add(instances(bale(), S({ color: snow ? '#e6ebf0' : '#c9a552', normalMap: assets.bark.normal, roughness: 0.95 }), bales, (q, o) => { ground(q, o); o.rotation.y += q.r; }, { range: 130 }));
  if (map.power !== false && poles.length) {
    group.add(instances(pole(), looks.wood, poles, (q, o) => { o.position.set(q.x, q.y, q.z); o.rotation.y = q.heading; }));
    // Câbles détendus entre poteaux voisins.
    const line = [];
    poles.forEach((a, k) => { const b = poles[k + 1]; if (!b || b.i - a.i > 40) return; for (const w of [-0.9, 0, 0.9]) { let last = null; for (let j = 0; j <= 8; j++) { const t = j / 8, P = [a.x + Math.cos(a.heading) * w * (1 - t) + (b.x + Math.cos(b.heading) * w - a.x) * t, 0, 0]; P[0] = (a.x + Math.cos(a.heading) * w) * (1 - t) + (b.x + Math.cos(b.heading) * w) * t; P[2] = (a.z - Math.sin(a.heading) * w) * (1 - t) + (b.z - Math.sin(b.heading) * w) * t; P[1] = a.y * (1 - t) + b.y * t + 7.25 - 4 * t * (1 - t) * 0.9; if (last) line.push(...last, ...P); last = P; } } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#16181a' })));
  }
  return group;
}

// Bouteille de NOS posée sur la piste (corps bleu, collerette chromée, étiquette).
export function createRepair() {
  const part = (g, c) => { const n = g.index ? g.toNonIndexed() : g, k = new Float32Array(n.attributes.position.count * 3); COLOR.set(c); for (let i = 0; i < k.length; i += 3) COLOR.toArray(k, i); n.setAttribute('color', new THREE.BufferAttribute(k, 3)); n.deleteAttribute('uv'); return n; };
  // Bouteille verte à croix blanche sur les quatre faces.
  const cross = [0, 1, 2, 3].flatMap((q) => [[0.3, 0.1], [0.1, 0.3]].map(([w, h]) => part(new THREE.BoxGeometry(w, h, 0.03).translate(0, 0.6, 0.265).rotateY((q * Math.PI) / 2), '#ffffff')));
  const g = mergeGeometries([part(new THREE.CapsuleGeometry(0.26, 0.55, 8, 24).translate(0, 0.58, 0), '#12a150'), ...cross, part(new THREE.CylinderGeometry(0.08, 0.11, 0.16, 14).translate(0, 1.18, 0), '#d9dde2'), part(new THREE.TorusGeometry(0.42, 0.025, 8, 36).rotateX(Math.PI / 2).translate(0, 0.02, 0), '#7dffb0')]);
  const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.2, clearcoat: 1, emissive: '#0c8f45', emissiveIntensity: 0.9 }));
  m.castShadow = true;
  return m;
}

export function createBottles(count) {
  const paint = (g, c) => { const n = g.index ? g.toNonIndexed() : g, k = new Float32Array(n.attributes.position.count * 3); COLOR.set(c); for (let i = 0; i < k.length; i += 3) COLOR.toArray(k, i); n.setAttribute('color', new THREE.BufferAttribute(k, 3)); n.deleteAttribute('uv'); return n; };
  const g = mergeGeometries([paint(new THREE.CapsuleGeometry(0.2, 0.5, 8, 22).translate(0, 0.5, 0), '#0b52d8'), paint(new THREE.CylinderGeometry(0.205, 0.205, 0.17, 24, 1, true).translate(0, 0.52, 0), '#ffffff'), paint(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 24).translate(0, 0.68, 0), '#ff7a12'), paint(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 24).translate(0, 0.36, 0), '#ff7a12'), paint(new THREE.CylinderGeometry(0.065, 0.09, 0.14, 14).translate(0, 1, 0), '#d9dde2'), paint(new THREE.TorusGeometry(0.09, 0.022, 8, 18).rotateX(Math.PI / 2).translate(0, 1.1, 0), '#d8252c')]);
  const m = new THREE.InstancedMesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.4, clearcoat: 1, emissive: '#0a3fae', emissiveIntensity: 0.5 }), count);
  m.castShadow = true; m.frustumCulled = false;
  return m;
}

// Équipements de la zone de départ, et barrières en béton de part et d'autre.
function paddock(track, assets) {
  const { map } = track, group = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: '#b3b8bc', metalness: 0.8, roughness: 0.42 });
  const dark = new THREE.MeshStandardMaterial({ color: '#202327', metalness: 0.35, roughness: 0.55 });
  const paint = new THREE.MeshStandardMaterial({ color: '#c2262d', metalness: 0.25, roughness: 0.48 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#16202a', metalness: 0.5, roughness: 0.06, clearcoat: 1, emissive: '#ffd9a0', emissiveIntensity: map.night ? 0.9 : 0 });
  const glow = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#fff0d2', emissiveIntensity: map.night ? 9 : 0.5 });
  group.add(village(track, assets));
  const models = { booth: Object.entries(H.booth()), tower: Object.entries(H.lightTower()) };
  const look = { booth: { shell: paint, frame: steel, glass, dark }, tower: { steel, dark, lamps: glow } };
  for (const s of track.structures) {
    if (!['booth', 'tower'].includes(s.kind)) continue;
    const o = new THREE.Group();
    o.position.set(s.x, track.height(s.x, s.z, track.distance(s.x, s.z)) - 0.06, s.z);
    // La cabine présente sa baie à la piste ; les mâts éclairent la grille.
    o.rotation.y = s.kind === 'booth' ? s.heading - (s.side * Math.PI) / 2 : s.heading - s.side * 1.1;
    for (const [part, g] of models[s.kind]) { const m = new THREE.Mesh(g, look[s.kind][part]); m.castShadow = part !== 'lamps'; m.receiveShadow = true; o.add(m); }
    group.add(o);
  }
  const wall = H.jersey(), items = [];
  for (const side of [-1, 1]) for (let i = 0; i < 9; i++) items.push({ ...track.at(track.n - 3 - (i * 3.05) / track.step, side * (track.halfWidth + 1.75)), i });
  const at = (q, o, c) => { o.position.set(q.x, track.base(q.x, q.z) - 0.03, q.z); o.rotation.y = q.heading; c?.set(q.i % 2 ? '#d9d8d2' : '#b8443f'); };
  group.add(instances(wall.concrete, new THREE.MeshStandardMaterial({ roughness: 0.92 }), items, at), instances(wall.steel, steel, items, (q, o) => at(q, o)));
  return group;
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
  const steel = new THREE.MeshStandardMaterial({ color: '#c4c8cc', metalness: 0.85, roughness: 0.34 }), dark = new THREE.MeshStandardMaterial({ color: '#1b1d20', metalness: 0.3, roughness: 0.55 });
  const glow = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#fff1d6', emissiveIntensity: track.map.night ? 5 : 1.6 });
  const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; group.add(o); return o; };
  const parts = H.gantryParts(HALF_WIDTH);
  mesh(parts.steel, steel); mesh(parts.dark, dark); mesh(parts.lamps, glow).castShadow = false;
  const banner = new THREE.MeshStandardMaterial({ map: T.bannerTexture(), roughness: 0.7 });
  mesh(new THREE.BoxGeometry(HALF_WIDTH * 2 + 3, 1.5, 0.06).translate(0, 5.05, -0.06), [dark, dark, dark, dark, banner, banner]);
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

export function buildWorld(scene, renderer, track, assets) {
  const { map } = track, [sunColor, sunPower, dir] = map.sun, { info } = assets;
  // Le ciel est tourné pour que son soleil tombe dans la direction choisie pour le circuit ; la hauteur vient du HDRI.
  const visible = info.peak > 20 && !map.overcast && !map.night, azimuth = Math.atan2(dir[2], dir[0]);
  const height = visible ? THREE.MathUtils.degToRad(info.sun[1]) : Math.atan2(dir[1], Math.hypot(dir[0], dir[2]));
  const vector = (el) => new THREE.Vector3(Math.cos(el) * Math.cos(azimuth), Math.sin(el), Math.cos(el) * Math.sin(azimuth));
  const sunVec = vector(height), sunDir = vector(Math.max(height, 0.3)).multiplyScalar(112);
  const horizon = new THREE.Color(...info.horizon), sky = new THREE.Group();
  const skyMat = (tex) => new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 60, 40), skyMat(assets.sky));
  // Sphère : u = 0 vers -x ; on aligne la colonne du soleil sur l'azimut voulu.
  dome.rotation.y = visible ? -(azimuth - Math.atan2(Math.sin(info.sun[0] * Math.PI * 2), -Math.cos(info.sun[0] * Math.PI * 2))) : 0;
  dome.renderOrder = -10; dome.frustumCulled = false;
  if (map.skyTint) dome.material.color.set(map.skyTint).multiplyScalar(map.skyPower ?? 1); else dome.material.color.setScalar(map.skyPower ?? 1);
  horizon.multiply(dome.material.color);
  sky.add(dome);
  // Disque solaire très lumineux : il alimente le halo et les rayons.
  let disc = null;
  if (!map.overcast) {
    disc = new THREE.Mesh(new THREE.CircleGeometry(map.night ? 15 : 13, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(sunColor).multiplyScalar(map.discPower ?? 14), fog: false, depthWrite: false }));
    disc.position.copy(sunVec).multiplyScalar(860); disc.lookAt(0, 0, 0); disc.renderOrder = -9;
    sky.add(disc);
  }
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(840, 840, 150, 64, 1, true), new THREE.MeshBasicMaterial({ map: T.rangeTexture(map.sky, horizon), transparent: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  ring.position.y = 58; ring.renderOrder = -8;
  sky.add(ring);
  // La brume prend la couleur de l'horizon photographié.
  const fog = new THREE.Color(map.fog[0]).lerp(horizon, 0.7);
  scene.fog = new THREE.Fog(fog, map.fog[1], map.fog[2]);

  scene.add(sky);
  const stream = track.open ? new Stream(scene, track, assets) : null, street = stream ? null : road(track, assets);
  if (!stream) scene.add( terrain(track, assets), street, vegetation(track, assets), gantry(track));
  if (stream) { /* décor posé au fil de la route */ } else if (map.city) scene.add(buildCity(track, assets, instances), ...cityWalls(track, instances, H.jersey(), new THREE.MeshStandardMaterial({ roughness: 0.9, normalMap: assets.rock.normal, normalScale: new THREE.Vector2(0.2, 0.2) }), new THREE.MeshStandardMaterial({ color: '#8d9296', metalness: 0.9, roughness: 0.5 })));
  else scene.add(tufts(track), stones(track, assets), ...[rails(track), paddock(track, assets), buildDecor(track, assets, street.userData.side)].map((g) => { g.traverse((o) => { if (o.isMesh && o.material !== street.userData.side) o.userData.dress = true; }); return g; }), furniture(track));
  let winter = null;
  if (map.hills === 'massif') scene.add(winter = buildWinter(track, assets));
  // Tout ce qui est dehors porte sa couche de neige.
  if (map.snow) { const seen = new Set(); scene.traverse((o) => { for (const m of [o.material ?? []].flat()) if (m.isMeshStandardMaterial && o.userData.dress && !seen.has(m)) { seen.add(m); snowy(m, 0.95); } }); }
  if (map.city) scene.add(buildDecor(track, assets, street.userData.side));
  scene.add(new THREE.HemisphereLight(map.hemi[0], map.hemi[1], map.hemi[2] * 0.8));
  const sun = new THREE.DirectionalLight(sunColor, sunPower);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 10, far: 240 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // Éclairage par l'image : HDRI à pleine dynamique, sol et horizon simplifiés. Une scène à part évite de
  // compiler tous les matériaux du circuit une seconde fois, juste pour les reflets.
  const c = track.at(track.open ? track.start : track.n - 6), y = track.base(c.x, c.z);
  sun.target.position.set(c.x, 0, c.z); sun.position.copy(sunDir).add(sun.target.position);
  sky.position.set(c.x, y, c.z);
  const mini = new THREE.Scene(), power = map.night ? 0.05 : map.overcast ? 0.34 : 0.55, flat = (o) => new THREE.MeshBasicMaterial({ fog: false, side: THREE.DoubleSide, ...o });
  const hdr = skyMat(assets.light); hdr.color.copy(dome.material.color).multiplyScalar(info.scale);
  const vault = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), hdr); vault.rotation.copy(dome.rotation);
  const groundTone = new THREE.Color(map.ground.base), roadTone = new THREE.Color(map.road.base);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(700, 48).rotateX(-Math.PI / 2).translate(0, -1.3, 0), flat({ color: groundTone.multiplyScalar(power) }));
  const lane = new THREE.Mesh(new THREE.PlaneGeometry(track.halfWidth * 2, 240).rotateX(-Math.PI / 2).translate(0, -1.28, 0), flat({ color: roadTone.multiplyScalar(power) }));
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 16, 72, 1, true).translate(0, 5, 0), flat({ map: T.horizonTexture(map), transparent: true, alphaTest: 0.3 })); belt.material.color.setScalar(map.night && !map.city ? 0.06 : map.night ? 1.4 : map.overcast ? 0.6 : 0.9);
  mini.add(vault, floor, lane, belt);
  const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(mini, 0, 0.5, 1000, { size: 256 });
  scene.environment = env.texture;
  scene.environmentIntensity = 0.95;
  pmrem.dispose();
  for (const o of mini.children) { o.geometry.dispose(); if (o !== vault) o.material.map?.dispose(); o.material.dispose(); }

  const ranged = [], lods = [], spinners = [];
  scene.traverse((o) => { if (o.userData.spin) spinners.push(o); });
  scene.traverse((o) => { if (o.userData.range) ranged.push(o); if (o.userData.lod) lods.push(o); });
  const dispose = () => {
    scene.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh || o.isLight) o.dispose();
      for (const m of [o.material ?? []].flat()) {
        m.map?.dispose(); m.normalMap?.dispose(); m.roughnessMap?.dispose(); m.emissiveMap?.dispose(); m.aoMap?.dispose(); m.userData.depth?.dispose(); m.dispose(); }
    });
    stream?.dispose(); env.dispose(); assets.dispose();
  };
  return { sky, sun, sunVec, sunDir, ranged, lods, spinners, winter, stream, dispose };
}
