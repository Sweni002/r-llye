import * as THREE from 'three';
import { toTexture, canvas } from './textures.js';

// Lumière et matières de l'habitacle. Repère de la caisse : x vers la gauche, y vers le haut, z vers l'avant.
export const HUB = new THREE.Vector3(0.36, 0.83, 0.37), TILT = 0.42, RIM = 0.168;

const glsl = `
  uniform mat4 uCab; uniform vec3 uSunL, uSunW, uGlow; uniform vec4 uArm[4]; uniform float uGain, uBounce;
  const vec3 GN = vec3(0.,.8799,.4752);
  // Part du ciel vue par un point à travers une vitre (facteur de forme exact d'un polygone).
  float side_(vec3 a, vec3 b, vec3 n){ vec3 c = cross(a,b); return acos(clamp(dot(a,b),-.9999,.9999))*dot(c,n)/max(length(c),1e-5); }
  float pane(vec3 p, vec3 n, vec3 a, vec3 b, vec3 c, vec3 d){ a = normalize(a-p); b = normalize(b-p); c = normalize(c-p); d = normalize(d-p); return max(0.,(side_(a,b,n)+side_(b,c,n)+side_(c,d,n)+side_(d,a,n))*.15915); }
  float sky_(vec3 p, vec3 n){
    float e = pane(p,n,vec3(.72,1.3,.3),vec3(-.72,1.3,.3),vec3(-.73,.93,.985),vec3(.73,.93,.985));
    e += pane(p,n,vec3(.76,.91,.5),vec3(.76,.91,-.6),vec3(.69,1.34,-.55),vec3(.69,1.33,.06));
    e += pane(p,n,vec3(-.76,.91,-.6),vec3(-.76,.91,.5),vec3(-.69,1.33,.06),vec3(-.69,1.34,-.55));
    return e; }
  float win(float x, float lo, float hi, float s){ return smoothstep(lo-s,lo+s,x)*(1.-smoothstep(hi-s,hi+s,x)); }
  // Un rayon parti de p sort-il par une ouverture ? s : flou du bord.
  float open_(vec3 p, vec3 d, float s){
    float o = 0., k = dot(d,GN);
    if(k>.001){ float t = dot(vec3(0.,1.3,.3)-p,GN)/k; vec3 q = p+d*t; if(t>0.) o = win(q.x,-.69,.69,s*t+.004)*win(q.y,.94,1.285,s*t+.004); }
    if(abs(d.x)>.001){ float w = sign(d.x), t = (w*.735-p.x)/d.x; vec3 q = p+d*t; if(t>0.) o = max(o, win(q.y,.925,1.325,s*t+.004)*win(q.z,-.56,.5-(q.y-.91)*1.02,s*t+.004)); }
    return o; }
  float bar(vec3 p, vec3 d, vec3 a, vec3 b, float r){ vec3 ba = b-a, oa = p-a; float bb = dot(ba,ba), bd = dot(ba,d), oaba = dot(oa,ba), oad = dot(oa,d), den = max(bb-bd*bd,1e-4), h = clamp((oaba-bd*oad)/den,0.,1.), t = dot(a+ba*h-p,d); if(t<.03) return 1.; vec3 q = p+d*t; h = clamp(dot(q-a,ba)/bb,0.,1.); return smoothstep(r-.004-t*.02, r+.004+t*.03, length(q-a-ba*h)); }
  const vec3 HB = vec3(.36,.83,.37), HN = vec3(0.,-.4078,.9131);
  float sunIn(vec3 p, vec3 d){
    float s = open_(p,d,.012); if(s<.004) return 0.;
    #ifndef CABIN_ARM
    s *= bar(p,d,uArm[0].xyz,uArm[1].xyz,.045)*bar(p,d,uArm[2].xyz,uArm[3].xyz,.045);
    #endif
    float t = dot(HB-p,HN)/(abs(dot(d,HN))<.001?.001:dot(d,HN)); if(t>.035){ float r = length(p+d*t-HB); s *= smoothstep(.013,.024+t*.02,abs(r-.168))*smoothstep(.05,.064+t*.02,r); }
    for(int i=0;i<2;i++){ float w = i==0?1.:-1.; s *= bar(p,d,vec3(w*.69,1.02,.47),vec3(w*.63,1.335,.06),.028); }
    return s; }`;

export function cabinLight() {
  const u = { uCab: { value: new THREE.Matrix4() }, uSunL: { value: new THREE.Vector3(0, 1, 0) }, uSunW: { value: new THREE.Vector3(0, 1, 0) }, uGlow: { value: new THREE.Color(0) }, uArm: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -5, 0, 0)) }, uGain: { value: 2.1 }, uBounce: { value: 0.07 } };
  const lights = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= cabSun;')
    // Phares et lampadaires n'entrent, eux aussi, que par les vitres.
    .replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', 'getSpotLightInfo( spotLight, geometryPosition, directLight ); if(cabOut<.5) directLight.color *= open_(vCab,mat3(uCab)*(directLight.direction*mat3(viewMatrix)),.05);')
    .replace('getPointLightInfo( pointLight, geometryPosition, directLight );', 'getPointLightInfo( pointLight, geometryPosition, directLight ); if(cabOut<.5) directLight.color *= open_(vCab,mat3(uCab)*(directLight.direction*mat3(viewMatrix)),.05);');
  return {
    u,
    // extra : code GLSL ajouté à la couleur ou à la rugosité (gants, tissu).
    patch(mat, { arm = false, head = '', attribs = '', uniforms = {}, vertex = '', color = '', rough = '' } = {}) {
      if (arm) mat.defines = { ...mat.defines, CABIN_ARM: '' };
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, u, uniforms);
        s.vertexShader = `uniform mat4 uCab; uniform vec3 uSunW; varying vec3 vCab; ${head}\n${attribs}\n${s.vertexShader}`
          .replace('#include <skinning_vertex>', `#include <skinning_vertex>\nvCab = (uCab*modelMatrix*vec4(transformed,1.)).xyz; ${vertex}`)
          // L'ombre est lue au-dessus du toit : la caisse ne s'assombrit plus elle-même, les arbres si.
          .replace('#include <shadowmap_vertex>', 'worldPosition.xyz += uSunW*2.6;\n#include <shadowmap_vertex>');
        s.fragmentShader = `varying vec3 vCab; ${head}\n${glsl}\n${s.fragmentShader}`
          .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
          .replace('#include <lights_fragment_begin>', `vec3 cabN = mat3(uCab)*(normal*mat3(viewMatrix)), cabV = mat3(uCab)*(normalize(vViewPosition)*mat3(viewMatrix));
            float cabOut = max(step(.8,abs(vCab.x)), step(.004,dot(vCab-vec3(0.,1.3,.3),GN))), cabSun = cabOut>.5 ? 1. : sunIn(vCab+cabN*.003,uSunL);\n${lights}`)
          .replace('#include <aomap_fragment>', `#include <aomap_fragment>
            if(cabOut<.5){ float e = sky_(vCab,cabN); reflectedLight.indirectDiffuse *= e*uGain+uBounce;
              float g = open_(vCab,reflect(-cabV,cabN),.05+roughnessFactor*.55); g = mix(.05,1.,g*(1.-roughnessFactor*.45)); reflectedLight.indirectSpecular *= g;
              #ifdef USE_CLEARCOAT
                clearcoatSpecularIndirect *= mix(.03,1.,open_(vCab,reflect(-cabV,cabN),.04));
              #endif
              vec3 l = vec3(.36,.9,.47)-vCab; float l2 = dot(l,l); reflectedLight.directDiffuse += diffuseColor.rgb*uGlow*max(0.,dot(cabN,l)/sqrt(l2)*.8+.2)/(1.+l2*60.); }`);
      };
      mat.customProgramCacheKey = () => `cabine-${arm}-${head.length}-${color.length}`;
      return mat;
    },
  };
}

// ——— Matières : hauteur calculée → carte de normales, à l'échelle réelle.
const N = 512, wrap = (v) => (v + N) % N;
function noiseMap(cells, seed) {
  const g = new Float32Array(cells * cells), out = new Float32Array(N * N); let s = seed; for (let i = 0; i < g.length; i++) { s = (s * 16807) % 2147483647; g[i] = s / 2147483647; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = (x / N) * cells, v = (y / N) * cells, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b), i1 = (i + 1) % cells, j1 = (j + 1) % cells; out[y * N + x] = (g[j * cells + i] * (1 - p) + g[j * cells + i1] * p) * (1 - q) + (g[j1 * cells + i] * (1 - p) + g[j1 * cells + i1] * p) * q; }
  return out;
}
const blend = (...l) => { const o = new Float32Array(N * N); for (const [m, k] of l) for (let i = 0; i < o.length; i++) o[i] += m[i] * k; return o; };
function data(fill, srgb = false) {
  const d = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { const [r, g, b] = fill(i, i % N, (i / N) | 0); d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
const normals = (h, k) => data((i, x, y) => { const dx = (h[y * N + wrap(x - 1)] - h[y * N + wrap(x + 1)]) * k, dy = (h[wrap(y - 1) * N + x] - h[wrap(y + 1) * N + x]) * k, l = 127 / Math.hypot(dx, dy, 1); return [128 + dx * l, 128 + dy * l, 128 + l]; });

let shared = null;
export function fabrics() {
  if (shared) return shared;
  const n8 = noiseMap(8, 11), n32 = noiseMap(32, 23), n128 = noiseMap(128, 37), n256 = noiseMap(256, 51);
  // Grain de plastique moulé : cellules irrégulières séparées par de fins sillons.
  const pts = []; let s = 99; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, C = 36; for (let i = 0; i < C * C; i++) pts.push(rnd(), rnd());
  const cell = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = (x / N) * C, v = (y / N) * C, i = Math.floor(u), j = Math.floor(v); let a = 9, b = 9; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const k = ((j + q + C) % C) * C + ((i + p + C) % C), dx = i + p + pts[k * 2] - u, dy = j + q + pts[k * 2 + 1] - v, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; } else if (d < b) b = d; } cell[y * N + x] = Math.min(1, (Math.sqrt(b) - Math.sqrt(a)) * 2.6); }
  // Sergé 2×2 : les mèches de carbone passent deux par-dessus, deux par-dessous.
  const T = 32, twill = new Float32Array(N * N), warp = new Uint8Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = Math.floor(x / T), j = Math.floor(y / T), up = (i + j) % 4 < 2, a = (up ? x : y) % T / T, b = ((up ? y : x) % (T * 2)) / (T * 2); twill[y * N + x] = Math.sin(Math.PI * a) ** 0.6 * 0.7 + Math.sin(Math.PI * b) * 0.3; warp[y * N + x] = up ? 1 : 0; }
  // Tissu ignifugé : armure serrée et fil de renfort en grille.
  const W = 8, weave = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = (Math.floor(x / W) + Math.floor(y / W)) % 2, a = x % W / W, b = y % W / W; weave[y * N + x] = (v ? Math.sin(Math.PI * a) : Math.sin(Math.PI * b)) * 0.7 + (x % 64 < 5 || y % 64 < 5 ? 0.35 : 0) + n32[y * N + x] * 0.4; }
  const brushed = new Float32Array(N * N); { let r = 0; for (let y = 0; y < N; y++) { r = rnd(); for (let x = 0; x < N; x++) { if (rnd() < 0.012) r = rnd(); brushed[y * N + x] = r * 0.6 + n128[y * N + x] * 0.4; } } }
  const suede = blend([n256, 0.6], [n128, 0.35], [n32, 0.5], [n8, 0.3]);
  const g = (v) => [v, v, v], wear = blend([n8, 0.5], [n32, 0.3], [n128, 0.2]);
  return (shared = {
    suedeN: normals(suede, 2.2), suedeC: data((i) => g(168 + 62 * (n8[i] * 0.45 + n32[i] * 0.35 + n256[i] * 0.45 - 0.2)), true), grainN: normals(cell, 1.5), grainR: data((i) => g(150 + 80 * wear[i] + 22 * (1 - cell[i]))),
    twillN: normals(twill, 1.6), twillC: data((i) => { const v = (warp[i] ? 66 : 40) * (0.55 + 0.45 * twill[i]) + n256[i] * 10; return [v, v * 1.02, v * 1.05]; }, true), weaveN: normals(weave, 1.5), weaveC: data((i) => g(150 + 75 * Math.min(1, weave[i] * 0.7) + 24 * n8[i]), true), brushR: data((i) => g(70 + 105 * brushed[i])), brushN: normals(brushed, 0.35),
  });
}
const at = (t, metres, sx = 1) => { const c = t.clone(); c.repeat.set(sx / metres, 1 / metres); c.needsUpdate = true; return c; };

export function cabinMaterials(light, accent) {
  const F = fabrics(), two = (k) => new THREE.Vector2(k, k), S = (o, p) => light.patch(new THREE.MeshStandardMaterial(o), p), P = (o, p) => light.patch(new THREE.MeshPhysicalMaterial(o), p);
  const suede = { map: at(F.suedeC, 0.16), normalMap: at(F.suedeN, 0.05), roughness: 1 }, grain = { normalMap: at(F.grainN, 0.055), roughnessMap: at(F.grainR, 0.3), roughness: 0.95 }, cloth = { map: at(F.weaveC, 0.07), normalMap: at(F.weaveN, 0.07), roughness: 0.96 };
  return {
    flock: S({ ...suede, color: '#55565b', normalScale: two(0.9) }), alcantara: S({ ...suede, map: at(F.suedeC, 0.1), normalMap: at(F.suedeN, 0.03), color: '#3f4046', normalScale: two(1.1) }), plastic: S({ ...grain, color: '#3e4044', normalScale: two(0.7) }), smooth: S({ color: '#1d1f22', roughness: 0.46, roughnessMap: null }), rubber: S({ ...grain, color: '#191a1c', normalScale: two(0.35) }),
    carbon: P({ map: at(F.twillC, 0.064), normalMap: at(F.twillN, 0.064), normalScale: two(0.35), roughness: 0.46, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 }),
    alu: S({ color: '#a2a7ac', metalness: 1, roughness: 1, roughnessMap: at(F.brushR, 0.12), normalMap: at(F.brushN, 0.12), normalScale: two(0.5) }), black: S({ color: '#33363a', metalness: 0.85, roughness: 0.9, roughnessMap: at(F.brushR, 0.1) }), steel: S({ color: '#c3c7ca', metalness: 1, roughness: 0.28 }),
    cage: S({ color: '#4a4f55', roughness: 0.42, normalMap: at(F.grainN, 0.03), normalScale: two(0.12) }), pad: S({ ...cloth, color: '#26282c', normalScale: two(0.8) }), stitch: S({ color: accent, roughness: 0.75 }), thread: S({ color: '#c9ccd0', roughness: 0.8 }),
    red: S({ color: '#b1151b', roughness: 0.36 }), yellow: S({ color: '#d9a514', roughness: 0.4 }), blue: S({ color: '#1a5fb4', roughness: 0.38 }), green: S({ color: '#1f8a3c', roughness: 0.38 }), white: S({ color: '#d8dbdd', roughness: 0.55 }), belt: S({ ...cloth, color: '#9c161b' }),
    suit: S({ ...cloth, color: '#2b3450', normalScale: two(0.9) }, { arm: true }), trim: S({ ...cloth, color: accent, normalScale: two(0.6) }, { arm: true }),
    glove: S({ ...cloth, map: at(F.weaveC, 0.045), normalMap: at(F.weaveN, 0.045), color: '#ffffff', normalScale: two(0.75) }, {
      arm: true, head: 'varying vec3 vZone; uniform vec3 uAccent;', attribs: 'attribute vec3 zone;', uniforms: { uAccent: { value: new THREE.Color(accent) } }, vertex: 'vZone = zone;',
      // Tissu bleu nuit, paume en suédine noire, renforts en silicone, coutures claires pointillées.
      color: `vec3 fab = diffuseColor.rgb, base = fab*vec3(.028,.036,.075); float weaveL = fab.g; base = mix(base, vec3(.017)*(.6+.6*weaveL), vZone.r); base = mix(base, uAccent*(.75+.1*weaveL), vZone.g); float dash_ = step(.42,fract((vMapUv.x+vMapUv.y)*16.)); base = mix(base, vec3(.42,.44,.47), vZone.b*dash_*.8*(1.-vZone.g)); base *= 1.-.45*vZone.b*(1.-dash_); diffuseColor.rgb = base;`,
      rough: 'roughnessFactor = mix(roughnessFactor,.4,vZone.g);',
    }),
  };
}

export function labels(w, h, draw) { const t = toTexture(canvas(w, h, draw)); t.anisotropy = 8; return t; }
