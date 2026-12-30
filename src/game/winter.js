import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tint } from './textures.js';
import { mulberry32 } from './track.js';

// Bruit de valeur lissé, puis fractale « à crêtes » pour les massifs.
const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
}
export function ridges(x, z) {
  let sum = 0, amp = 0.55, f = 1, weight = 1;
  for (let o = 0; o < 5; o++) { const r = (1 - Math.abs(noise(x * f + o * 17.3, z * f - o * 9.1) * 2 - 1)) ** 2 * weight; weight = Math.min(1, r * 1.9); sum += r * amp; amp *= 0.5; f *= 2.07; }
  return sum;
}

// Neige déposée sur tout ce qui regarde vers le ciel, avec un bord irrégulier.
export function snowy(mat, amount = 1) {
  const before = mat.onBeforeCompile, key = `neige-${amount}-${before?.toString().length}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (s, r) => {
    before?.call(mat, s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSnowN; varying vec3 vSnowP;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 n0 = normal; vec4 p0 = vec4(position,1.);
      #ifdef USE_INSTANCING
        n0 = mat3(instanceMatrix)*n0; p0 = instanceMatrix*p0;
      #endif
      vSnowN = normalize(mat3(modelMatrix)*n0); vSnowP = (modelMatrix*p0).xyz; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vSnowN; varying vec3 vSnowP; float snowCover = 0.;
      float sh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }
      float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(sh(i),sh(i+vec2(1.,0.)),f.x),mix(sh(i+vec2(0.,1.)),sh(i+vec2(1.,1.)),f.x),f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float g = sn(vSnowP.xz*2.3)*.6+sn(vSnowP.xz*9.)*.4; snowCover = smoothstep(.42,.68, vSnowN.y+(g-.5)*.5)*${amount.toFixed(2)}; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8,.85,.92)*(.88+.12*g), snowCover); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .86, snowCover);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.-snowCover;');
  };
  return mat;
}

// Parois rocheuses longeant la route : tronçons choisis avant le reste du décor.
export function placeCliffs(track) {
  const rnd = mulberry32(track.map.seed + 61), list = [];
  for (let t = 0; t < 160 && list.length < 5; t++) {
    const from = Math.floor(40 + rnd() * (track.n - 110)), to = from + 24 + Math.floor(rnd() * 22), side = rnd() < 0.5 ? 1 : -1;
    if (list.some((c) => from < c.to + 25 && to > c.from - 25) || track.junctions.some((j) => j.i > from - 8 && j.i < to + 8)) continue;
    let ok = true;
    for (let i = from; i <= to && ok; i += 4) { const p = track.at(i, side * (track.halfWidth + 20)); if (track.distance(p.x, p.z) < track.halfWidth + 15 || track.curvature[i] * side > 0.02) ok = false; }
    if (ok) list.push({ from, to, side, height: 9 + rnd() * 9 });
  }
  return list;
}

export function buildWinter(track, assets) {
  const group = new THREE.Group(), { map, halfWidth: hw } = track, rnd = mulberry32(17);
  const snowMat = new THREE.MeshStandardMaterial({ map: assets.ground.map, normalMap: assets.ground.normal, aoMap: assets.ground.arm, color: tint(assets.ground, '#eef2f6'), roughness: 0.88, normalScale: new THREE.Vector2(1.3, 1.3), envMapIntensity: 0.5, side: THREE.DoubleSide });

  // Congères : bourrelets laissés par le chasse-neige, hauteur et mottes irrégulières.
  for (const side of [1, -1]) {
    const pos = [], uv = [], idx = [], p = {}, rows = 9, sub = 2, N = track.n * sub;
    for (let i = 0; i <= N; i++) for (let k = 0; k < rows; k++) {
      const s = (i / sub) % track.n, t = k / (rows - 1), gap = track.junctions.reduce((m, j) => Math.min(m, j.side === side ? Math.abs(j.i - s) * track.step : 99), 99), open = Math.min(1, Math.max(0, (gap - 5.5) / 4));
      const big = noise(s * 0.33 + side * 40, 3.1), lump = noise(s * 1.7, k * 0.9 + side * 7), h = (0.35 + 0.75 * big) * open * Math.sin(Math.PI * Math.min(1, t * 1.12)) ** 0.8 + (lump - 0.5) * 0.26 * open * Math.sin(Math.PI * t);
      const lat = hw + 0.75 + t * (2.4 + 1.5 * big) + (lump - 0.5) * 0.3;
      track.at(s, side * lat, p); pos.push(p.x, track.base(p.x, p.z) - 0.06 + Math.max(0, h), p.z); uv.push(t * 1.3, (i / sub) * track.step * 0.36);
      if (i < N && k < rows - 1) { const a = i * rows + k, b = a + rows; idx.push(...(side > 0 ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1])); }
    }
    const P = new THREE.Float32BufferAttribute(pos, 3), U = new THREE.Float32BufferAttribute(uv, 2), all = new THREE.BufferGeometry(); all.setAttribute('position', P); all.setAttribute('uv', U); all.setIndex(idx); all.computeVertexNormals();
    // Tronçons de 60 m environ, pour ne dessiner que ceux qui sont visibles.
    const part = 60 * (rows - 1) * 6; for (let q = 0; q < idx.length; q += part) { const g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('uv', U); g.setAttribute('normal', all.attributes.normal); const cut = idx.slice(q, q + part); g.setIndex(cut); const box = new THREE.Box3(), v = new THREE.Vector3(); for (const i of cut) box.expandByPoint(v.fromBufferAttribute(P, i)); g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); const m = new THREE.Mesh(g, snowMat); m.receiveShadow = true; group.add(m); }
  }

  // Parois : strates et blocs, neige accrochée aux replats, glace dans les creux.
  const rock = snowy(new THREE.MeshStandardMaterial({ map: assets.rock.map, normalMap: assets.rock.normal, aoMap: assets.rock.arm, color: tint(assets.rock, '#6d7076'), roughness: 0.9, normalScale: new THREE.Vector2(1.6, 1.6), envMapIntensity: 0.6, side: THREE.DoubleSide }));
  for (const c of track.cliffs) {
    const pos = [], uv = [], idx = [], p = {}, rows = 15, sub = 2, N = (c.to - c.from) * sub;
    for (let i = 0; i <= N; i++) {
      const s = c.from + i / sub, ends = Math.sin(Math.PI * Math.min(1, Math.max(0, i / N))) ** 0.35, H = c.height * ends * (0.75 + 0.5 * noise(s * 0.16, 9)); let y = -0.4, lat = hw + 4.6;
      for (let k = 0; k < rows; k++) {
        const t = k / (rows - 1), ledge = noise(s * 0.21, k * 0.62 + 5) > 0.6 ? 1.15 : 0.18, jut = (ridges(s * 0.13, k * 0.24) - 0.4) * 2.1 + (noise(s * 0.9, k * 1.3) - 0.5) * 0.7;
        if (k) { y = H * t ** 0.92; lat += ledge * (H / 13); }
        track.at(s, c.side * (lat - jut * Math.min(1, k * 0.4)), p); pos.push(p.x, track.base(p.x, p.z) + y + (noise(s * 0.7, k + 30) - 0.5) * 0.7 * Math.min(1, k), p.z); uv.push(s * track.step * 0.2, y * 0.2 + lat * 0.05);
        if (i < N && k < rows - 1) { const a = i * rows + k, b = a + rows; idx.push(...(c.side > 0 ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1])); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, rock); m.castShadow = m.receiveShadow = true; group.add(m);
  }

  // Jalons à neige rouges et noirs plantés dans les congères.
  const poles = [], red = [], p = {};
  for (let i = 6; i < track.n; i += 12) for (const side of [1, -1]) { track.at(i, side * (hw + 2.1), p); const y = track.base(p.x, p.z), a = (rnd() - 0.5) * 0.12, put = (l, h, y0) => l.push(new THREE.CylinderGeometry(0.032, 0.032, h, 8).translate(0, y0 + h / 2, 0).rotateZ(a).translate(p.x, y, p.z)); for (let k = 0; k < 4; k++) put(k % 2 ? red : poles, 0.6, k * 0.6); }
  for (const [l, color] of [[poles, '#1b1c1e'], [red, '#c5201c']]) { const m = new THREE.Mesh(mergeGeometries(l), new THREE.MeshStandardMaterial({ color, roughness: 0.6 })); m.castShadow = true; group.add(m); }

  // Neige soufflée au ras de la route : voiles qui glissent avec le vent.
  const pos = [], uv = [], idx = [], W = hw + 3;
  for (let i = 0; i <= track.n; i++) for (let k = 0; k <= 4; k++) { track.at(i, W - (2 * W * k) / 4, p); pos.push(p.x, track.base(p.x, p.z) + 0.07, p.z); uv.push(p.x, p.z); if (i < track.n && k < 4) { const a = i * 5 + k, b = a + 5; idx.push(a, a + 1, b, b, a + 1, b + 1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const drift = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: group.userData.time = { value: 0 } },
    vertexShader: 'varying vec2 vP; varying float vZ; void main(){ vP = uv; vec4 m = modelViewMatrix*vec4(position,1.); vZ = -m.z; gl_Position = projectionMatrix*m; }',
    fragmentShader: `uniform float uTime; varying vec2 vP; varying float vZ;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y); }
      void main(){ vec2 w = vec2(.86,.5), q = vec2(dot(vP,w), dot(vP,vec2(-w.y,w.x))); q.y += n(vP*.12+uTime*.2)*2.2;
        float s = n(vec2(q.x*.16-uTime*1.9, q.y*1.5))*.6+n(vec2(q.x*.42-uTime*3.6, q.y*4.2))*.4, gust = smoothstep(.3,.75,n(vec2(q.x*.03-uTime*.35, q.y*.05)));
        float a = smoothstep(.5,.86,s)*(.12+.5*gust)*smoothstep(1.5,5.,vZ)*(1.-smoothstep(70.,130.,vZ)); gl_FragColor = vec4(vec3(.86,.9,.95), a); }` });
  const veil = new THREE.Mesh(g, drift); veil.frustumCulled = false; veil.renderOrder = 3; group.add(veil);
  return group;
}

// Chute de neige : trois tailles de flocons, rafales, et traînée proportionnelle à la vitesse de la caméra.
export function createFlakes(count = 5200) {
  const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(count * 4);
  g.index = quad.index; g.setAttribute('position', quad.attributes.position); for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = count;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uVel: { value: new THREE.Vector3() } },
    vertexShader: `attribute vec4 seed; uniform float uTime; uniform vec3 uVel; varying vec2 vQ; varying float vA;
      void main(){ float big = step(.9,seed.w), mid = step(.55,seed.w)-big; vec3 box = mix(vec3(52.,26.,52.), vec3(16.,10.,16.), big);
        float gust = .6+.4*sin(uTime*.31)+.3*sin(uTime*.83+1.); vec3 wind = vec3(2.6*gust+.6, -(1.7+seed.x*1.5+mid*.5), 1.3*gust);
        vec3 w = seed.xyz*box+wind*uTime+vec3(sin(uTime*1.7+seed.y*40.), sin(uTime*2.3+seed.z*31.)*.4, cos(uTime*1.3+seed.x*37.))*.35;
        w = mod(w-cameraPosition, box)-box*.5+cameraPosition;
        vec3 rel = (wind-uVel)*.016; vec4 a = viewMatrix*vec4(w,1.), b = viewMatrix*vec4(w-rel,1.);
        float size = big>.5 ? .02+.016*seed.x : mid>.5 ? .017 : .011; vec3 d = b.xyz-a.xyz; vec2 dir = length(d.xy)>1e-4 ? normalize(d.xy) : vec2(0.,1.), side = vec2(-dir.y,dir.x);
        vec3 c = mix(a.xyz, b.xyz, position.y+.5); c.xy += side*position.x*size*2.+dir*(position.y)*size*2.; gl_Position = projectionMatrix*vec4(c,1.);
        vQ = position.xy*2.; float z = -a.z; vA = (big>.5?.5:.85)*smoothstep(1.3,2.6,z)*(1.-smoothstep(box.x*.32,box.x*.5,z))/(1.+length(d)*3.5); }`,
    fragmentShader: 'varying vec2 vQ; varying float vA; void main(){ float r = length(vec2(vQ.x, vQ.y*vQ.y*vQ.y)); float d = 1.-smoothstep(.25,1.,r); if(d*vA<.01) discard; gl_FragColor = vec4(vec3(.93,.95,.98), d*vA); }' }));
  m.frustumCulled = false; m.renderOrder = 6;
  return m;
}
