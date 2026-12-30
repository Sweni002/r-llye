import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cactusGeometry, foliage, leafMaterial, palmGeometry, palmTrunk, rockGeometry, softNormals, uTime } from '../world.js';
import { roadShader } from '../reflect.js';
import * as T from '../textures.js';
import { CHUNK, STEP } from './route.js';
import { SURFACES } from './catalog.js';
import { M, fabric, house, plant, prop } from './architecture.js';

// Décor d'une épreuve longue, construit devant les voitures et libéré derrière elles, par petites tranches de temps.
//  - la route et ce qui la borde : tronçons de 240 m ;
//  - le terrain : dalles emboîtées (4 m de maille près de la caméra, 64 m à l'horizon).
const BEHIND = 1, AHEAD = 4, NEAR = 46, tint = T.tint, D = new THREE.Object3D(), C = new THREE.Color(), W2 = 5.9;
const uEyePos = { value: new THREE.Vector3() }, uNear = { value: NEAR };
const lin = (c) => new THREE.Color(c);

// Couleurs par paysage : herbe, sol nu, part de sol nu, rizière, ton des feuillages [sombre, clair].
const LAND = {
  ville: ['#6f7a40', '#96604a', 0.85, 0, '#35591f', '#7a9a42'], bourg: ['#7d8442', '#a5583a', 0.55, 0, '#3a6322', '#86a344'], hauts: ['#a09450', '#a8502f', 0.28, 0, '#47632a', '#93a04a'], riziere: ['#7f9a40', '#a35a3a', 0.2, 1, '#3c6a24', '#8fae48'], pins: ['#75783c', '#8f4f33', 0.35, 0, '#3f5a28', '#7a8d42'],
  foret: ['#466c2c', '#8a4a30', 0.2, 0, '#1f4a1a', '#5f8d34'], foretseche: ['#978a4a', '#ab6440', 0.42, 0, '#5f6a30', '#a39a50'], savane: ['#bda258', '#b56440', 0.34, 0, '#66702f', '#aba350'], baobab: ['#bb9f5c', '#b96a42', 0.5, 0, '#5d7030', '#9aa04a'], cote: ['#8fa552', '#e0ca9e', 0.52, 0, '#3f7426', '#93b04a'],
  canyon: ['#b09a5a', '#bb6a42', 0.55, 0, '#66702f', '#a59f50'], epineux: ['#a49762', '#c58a5c', 0.62, 0, '#6a7346', '#a3a06a'], plantation: ['#5c8534', '#94502f', 0.24, 0, '#28581c', '#74a03c'],
};

// Éloignement calculé sur la carte graphique : la version détaillée se replie au-delà de la limite, la version légère en deçà.
function banded(mat, far) {
  const before = mat.onBeforeCompile, key = mat.customProgramCacheKey?.() ?? '';
  mat.onBeforeCompile = (s, r) => { before?.call(mat, s, r); Object.assign(s.uniforms, { uEyePos, uNear }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uEyePos; uniform float uNear;').replace('#include <project_vertex>', `{ vec4 base = modelMatrix*vec4(instanceMatrix[3].xyz,1.); float gap = distance(base.xz,uEyePos.xz); if(gap ${far ? '<' : '>='} uNear) transformed = vec3(0.); }\n#include <project_vertex>`); };
  mat.customProgramCacheKey = () => `${key}-bande-${far}`; return mat;
}

function groundMaterial(track, assets) {
  const { map } = track, mat = new THREE.MeshStandardMaterial({ map: assets.ground.map, normalMap: assets.ground.normal, roughness: 1, envMapIntensity: map.wet ? 0.6 : 0.3, vertexColors: true, normalScale: new THREE.Vector2(1.1, 1.1) });
  const avg = (s) => new THREE.Vector3(s.average.r, s.average.g, s.average.b);
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime, uSoil: { value: assets.soil.map }, uRock: { value: assets.rock.map }, uA: { value: avg(assets.ground) }, uB: { value: avg(assets.soil) }, uR: { value: avg(assets.rock) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSoil, aMix; varying vec3 vSoil, vMix; varying vec2 vN; varying float vSteep, vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoil = aSoil; vMix = aMix; vSteep = 1.-normal.y; vH = position.y; vN = position.xz+mod(modelMatrix[3].xz,2048.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uSoil, uRock; uniform vec3 uA, uB, uR; uniform float uTime; varying vec3 vSoil, vMix; varying vec2 vN; varying float vSteep, vH; float water = 0.;
      float gh(vec2 p){ p = fract(p*vec2(.1031,.1130)); p += dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*7.31); } float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(gh(i),gh(i+vec2(1.,0.)),f.x),mix(gh(i+vec2(0.,1.)),gh(i+vec2(1.,1.)),f.x),f.y); }`)
      .replace('#include <map_fragment>', `
        float far_ = length(vViewPosition), blur_ = smoothstep(18.,110.,far_);
        vec3 grass = mix(texture2D(map,vN*.31).rgb, texture2D(map,vN*.043+.31).rgb, .22+.5*blur_)/uA, soil = mix(texture2D(uSoil,vN*.27).rgb, texture2D(uSoil,vN*.039+.2).rgb, .25+.45*blur_)/uB;
        float big = gn(vN*.021), mid_ = gn(vN*.13+7.), fine = gn(vN*.9), lum = dot(grass,vec3(.33));
        // Sol nu : par plaques, dans les creux de la photo, et sur les talus.
        float bare = smoothstep(.36,.64, vMix.x*.95+(big-.5)*.55+(mid_-.5)*.35+(fine-.5)*.22-(lum-1.)*.22); float cut = smoothstep(.1,.3,vSteep+(mid_-.5)*.1); bare = max(bare,cut);
        vec3 a = grass*vColor.rgb*vec3(.8,.78,.7)*(.72+.44*big)*(.86+.28*mid_), b = soil*vSoil*(.82+.34*mid_);
        a = mix(a, a*vec3(1.22,1.08,.72), smoothstep(.45,.8,gn(vN*.047+19.))*.6);
        b *= mix(1., .78+.4*gn(vec2(vH*1.7+big*3.,(vN.x+vN.y)*.06)), cut*.8);
        vec3 c = mix(a,b,bare);
        float cliff = smoothstep(.34,.52,vSteep+(mid_-.5)*.14)*vMix.z; if(cliff>0.){ vec3 r = texture2D(uRock,vec2((vN.x+vN.y)*.1,vH*.13)).rgb/uR; c = mix(c, r*vSoil*(.75+.35*sin(vH*1.25+big*4.)), cliff); }
        // Rizières : diguettes, jeunes pousses, parcelles en eau.
        float paddy = vMix.y*(1.-smoothstep(.02,.07,vSteep)); if(paddy>.02){ vec2 p = vN/vec2(19.,27.); p += (vec2(gn(vN*.03),gn(vN*.03+9.))-.5)*.9; p.x += .5*mod(floor(p.y),2.); vec2 id = floor(p), f = fract(p); float bund = min(min(f.x,1.-f.x)*19.,min(f.y,1.-f.y)*27.)+(fine-.5)*.5, k = smoothstep(.45,.95,bund)*smoothstep(.25,.6,paddy), type = gh(id+3.);
          float rows = .72+.4*smoothstep(.2,.8,abs(fract(vN.x*2.6+gn(vN)*.3)*2.-1.))*(1.-blur_)+.2*blur_; vec3 rice = mix(vec3(.13,.29,.035), vec3(.46,.40,.10), smoothstep(.72,.9,type))*rows*(.8+.4*fine); float wet = step(type,.34); water = k*wet*(.35+.65*smoothstep(.3,.7,gn(vN*1.7))); c = mix(c, mix(rice, vec3(.075,.06,.035), wet*.85), k); }
        // Plage : sable humide près de l'eau.
        ${track.def.sea ? 'float beach = 1.-smoothstep(1.2,3.2,vH+(mid_-.5)); c = mix(c, soil*vec3(.72,.6,.42), beach); float damp = 1.-smoothstep(.1,.9,vH); c *= 1.-.45*damp; water = max(water,damp*.6);' : ''}
        diffuseColor.rgb = c${map.wet ? '*.68' : ''};
        ${map.overcast || map.night ? '' : `{ vec2 q = vN*.0061; float n = gn(q+uTime*.012)*.65+gn(q*2.3-uTime*.01)*.35; diffuseColor.rgb *= mix(.66,1.,smoothstep(.3,.55,n)); }`}`)
      .replace('#include <color_fragment>', '').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor,.06,water);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal,nonPerturbedNormal,max(water,smoothstep(30.,140.,length(vViewPosition)))));');
  };
  mat.customProgramCacheKey = () => `mada-sol-${track.def.sea}-${map.wet}-${map.overcast || map.night}`;
  return mat;
}

function waterMaterial(map, sea) {
  const mat = new THREE.MeshStandardMaterial({ color: sea ? '#12616b' : map.wet ? '#5a3d2a' : '#7a4e33', roughness: 0.08, metalness: 0, envMapIntensity: 1.1, transparent: true, opacity: sea ? 0.94 : 0.92 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvN = position.xz+mod(modelMatrix[3].xz,2048.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vN; uniform float uTime; float wv(vec2 p){ vec2 q = p; float h = 0., a = 1.; for(int i=0;i<4;i++){ h += a*sin(q.x+uTime*(.9+.25*float(i))+1.7*sin(q.y*.7)); q = mat2(.8,.6,-.6,.8)*q*1.83; a *= .5; } return h; }')
      .replace('#include <normal_fragment_maps>', `{ float d = length(vViewPosition), k = ${sea ? '.09' : '.03'}/(1.+d*.02), e = .12; vec2 p = vN*${sea ? '.55' : '1.1'}; float h = wv(p); normal = normalize(normal+mat3(viewMatrix)*vec3(-(wv(p+vec2(e,0.))-h)/e*k,0.,-(wv(p+vec2(0.,e))-h)/e*k)); }`);
  };
  mat.customProgramCacheKey = () => `mada-eau-${sea}`; return mat;
}

function roadMaterials(track, assets) {
  const { map } = track, common = { width: 2 * W2, wet: !!map.wet, rain: !!map.rain, snow: false, time: uTime, streamed: true }, avg = (s) => new THREE.Vector3(s.average.r, s.average.g, s.average.b);
  const make = (set, tar) => {
    const n = set.normal.clone(); n.repeat.set(3, 3.6);
    const mat = new THREE.MeshStandardMaterial({ map: set.map, normalMap: n, roughness: tar ? 0.88 : 1, vertexColors: true, envMapIntensity: map.wet ? 1 : 0.42, normalScale: new THREE.Vector2(1, 1).multiplyScalar(tar ? 0.8 : 1.2) });
    roadShader(mat, {
      ...common, tar, head: 'uniform sampler2D uGrass; uniform vec3 uAvg, uGrassAvg; varying vec3 vGrass, vEarth; float edgeK = 0., mudK = 0.;',
      before: `diffuseColor.rgb = mix(texture2D(map,vN*.27).rgb, texture2D(map,vN*.063+.4).rgb, .3)/uAvg; diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb,vec3(.33))), diffuseColor.rgb, .6);`,
      paint: `{ float lat = abs(vMapUv.x-.5)*${(2 * W2).toFixed(2)}, n1 = rn(vN*.8), n2 = rn(vN*3.7), n3 = rn(vN*.17+5.); vec3 earth = vEarth*(.72+.5*n1)*(.85+.3*n2);
        ${tar ? `// vSurf : pavés, usure, terre apportée.
        if(vSurf.x>.5){ vec2 b = vN/vec2(.17,.17); b.x += .5*mod(floor(b.y),2.); vec2 f = fract(b)-.5; float r = rh(floor(b)), j = smoothstep(.5,.36,max(abs(f.x),abs(f.y))+.06*r), near2 = 1.-smoothstep(12.,34.,length(vViewPosition)); diffuseColor.rgb = vColor.rgb*mix(.86,(.62+.6*r)*(.35+.65*j),near2)*(.8+.35*n3); roughnessFactor_ = mix(.9,.55,j); }
        else { float along = fract(vMapUv.y*14./9.), wear = smoothstep(.25,.6,n2+.3*n1-vSurf.y*.35); float line = max((1.-smoothstep(.05,.07,lat))*step(along,.42), 1.-smoothstep(.05,.07,abs(lat-4.45))); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62,.6,.54), line*wear*.85*(1.-vSurf.z)); }
        float hole = vSurf.y*smoothstep(.6,.68,rf(vN*.42+3.)+.05*n2); mudK = max(hole, smoothstep(.35,.75,vSurf.z*1.15+(n1-.5)*.7+(n3-.5)*.4)); mudK = max(mudK, smoothstep(${'4.1,5.1'},lat+(n1-.5)*1.3+vSurf.y*.8)*.95); diffuseColor.rgb = mix(diffuseColor.rgb, earth*(1.-.3*hole), mudK);`
        : `// vSurf.x : boue. Ornières profondes et bandes de roulement plus lisses, gravillons rejetés sur les côtés.
        float ax2 = lat/${(2 * W2).toFixed(2)}, tr = max(exp(-pow((ax2-.195)/.045,2.)),exp(-pow((ax2-.085)/.035,2.))); diffuseColor.rgb *= (1.-.2*tr*(.5+.5*n1))*(.86+.3*n3); diffuseColor.rgb *= 1.+.28*(n2-.5)*(1.-tr); mudK = vSurf.x*smoothstep(.42,.6,rf(vN*.3)+tr*.16); diffuseColor.rgb *= 1.-.45*mudK;`}
        // Accotement : la terre puis l'herbe reprennent la place, sans bord net.
        float e = lat+(n1-.5)*1.7+(n2-.5)*.7; edgeK = smoothstep(4.7,5.6,e); diffuseColor.rgb = mix(diffuseColor.rgb, earth, edgeK); float green = smoothstep(6.,7.6,e+(n3-.5)*1.4); vec3 gr = texture2D(uGrass,vN*.31).rgb/uGrassAvg*vGrass*(.8+.4*n3); diffuseColor.rgb = mix(diffuseColor.rgb, gr, green*vSurf.w); edgeK = max(edgeK,mudK*${tar ? '1.' : '0.'}); }`.replace('roughnessFactor_ =', 'sealK ='),
      afterRough: tar ? 'roughnessFactor = mix(roughnessFactor,.96,edgeK);' : 'roughnessFactor = mix(roughnessFactor,.22,mudK*.8);',
    });
    const base = mat.onBeforeCompile; mat.onBeforeCompile = (s) => {
      base(s); Object.assign(s.uniforms, { uGrass: { value: assets.ground.map }, uAvg: { value: avg(set) }, uGrassAvg: { value: avg(assets.ground) } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aGrass, aEarth; varying vec3 vGrass, vEarth;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrass = aGrass; vEarth = aEarth;');
    };
    return mat;
  };
  return [make(assets.road, false), make(assets.tar, true)];
}

const SEG = 16, SIZES = [64, 128, 256, 512, 1024];
export class Stream {
  constructor(scene, track, assets) {
    this.track = track; this.assets = assets; this.scene = scene; this.root = new THREE.Group(); scene.add(this.root); this.chunks = new Map(); this.tiles = new Map(); this.jobs = []; this.frame = 0; this.stats = { chunks: 0, tiles: 0, worst: 0 };
    this.colours(); const { map } = track;
    this.mat = { ground: groundMaterial(track, assets), road: roadMaterials(track, assets), fabric: fabric({ night: !!map.night }), alive: fabric({ night: !!map.night, alive: true }), plants: fabric({ night: false, double: true }), water: waterMaterial(map, false), metal: new THREE.MeshStandardMaterial({ color: '#aeb3b4', metalness: 0.8, roughness: 0.42, side: THREE.DoubleSide }), wire: new THREE.LineBasicMaterial({ color: '#17191b' }) };
    this.mat.plants.customProgramCacheKey = () => 'mada-plantes';
    if (track.def.sea) { this.sea = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 24, 24).rotateX(-Math.PI / 2), waterMaterial(map, true)); this.sea.receiveShadow = true; this.sea.frustumCulled = false; scene.add(this.sea); }
    this.flora(); this.boards();
    // Un exemplaire de chaque matière, le temps de préparer les programmes graphiques avant le départ.
    this.warm = new THREE.Group(); const one = new Set(); const hold = (g, m, depth) => { const k = m.uuid + (depth ? 'd' : ''); if (one.has(k)) return; one.add(k); const o = new THREE.InstancedMesh(g, m, 1); o.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0)); o.setColorAt(0, C.set('#fff')); o.castShadow = o.receiveShadow = true; if (m.userData.depth) o.customDepthMaterial = m.userData.depth; o.frustumCulled = false; this.warm.add(o); };
    for (const l of Object.values(this.species)) for (const q of l) { hold(q.far, q.farMat, 1); } hold(this.tuft, this.mat.tuft); hold(prop('stone'), this.mat.fabric); hold(prop('person0'), this.mat.alive); scene.add(this.warm);
  }

  // Couleurs lissées le long du parcours : on passe d'un paysage à l'autre en 300 m environ.
  colours() {
    const { n, biome, surface } = this.track, N = 11, raw = new Float32Array(n * N), keys = Object.fromEntries(Object.entries(LAND).map(([k, [g, s, b, p]]) => [k, [...lin(g).toArray(), ...lin(s).toArray(), b, p, ['canyon', 'hauts', 'cote'].includes(k) ? 1 : 0.25, 0, 0]])), loose = { sable: lin('#dcc196'), boue: lin('#7d472f'), gravier: lin('#a98d6c') };
    for (let i = 0; i < n; i++) { const k = keys[biome[i]]; for (let q = 0; q < N; q++) raw[i * N + q] = k[q]; const l = loose[surface[i]]; if (l) { raw[i * N + 3] += (l.r - raw[i * N + 3]) * 0.55; raw[i * N + 4] += (l.g - raw[i * N + 4]) * 0.55; raw[i * N + 5] += (l.b - raw[i * N + 5]) * 0.55; } }
    this.N = N; this.land = new Float32Array(raw.length); const R = 75;
    for (let q = 0; q < N; q++) { let s = 0; for (let j = -R; j <= R; j++) s += raw[Math.min(n - 1, Math.max(0, j)) * N + q]; for (let i = 0; i < n; i++) { this.land[i * N + q] = s / (2 * R + 1); s += raw[Math.min(n - 1, i + R + 1) * N + q] - raw[Math.max(0, i - R) * N + q]; } }
  }

  flora() {
    const { assets, track } = this, { shapes, leaves } = assets.trees, bark = () => new THREE.MeshLambertMaterial({ map: assets.bark.map, normalMap: assets.bark.normal, color: tint(assets.bark, '#7b6a56') }), leaf = (k, o) => leafMaterial(leaves[k], o), S = (this.species = {}), dry = track.map.pbr.ground === 'sparse_grass';
    const tree = (kind, names, set, o) => { const near = banded(leaf(set, o), false), far = banded(leaf(set, o), true), bn = banded(bark(), false), bf = banded(bark(), true); S[kind] = names.map((n) => [[`${n}:feuilles`, near, far, 1], [`${n}:tronc`, bn, bf, 0]].map(([s, a, b, paint]) => ({ near: shapes[s], nearMat: a, far: shapes[`${s}:loin`], farMat: b, paint, detail: true }))).flat().map((q, i) => ({ ...q, form: i >> 1, forms: names.length })); };
    tree('oak', ['oak1', 'oak2'], 'oak', { recolor: 0.45 }); tree('ash', ['ash'], 'ash', { recolor: dry ? 0.6 : 0.4 }); tree('pine', ['pine1', 'pine2'], 'pine', { recolor: 0.25, translucency: 0.6 });
    const shrub = [banded(leaf('ash', { recolor: 0.5 }), false), banded(leaf('ash', { recolor: 0.5 }), true)]; S.bush = [{ near: shapes['bush:feuilles'], nearMat: shrub[0], far: shapes['bush:feuilles:loin'], farMat: shrub[1], paint: 1, detail: true, form: 0, forms: 1 }];
    const frond = foliage(new THREE.MeshLambertMaterial({ map: T.pineTexture(false), alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true })), rock = new THREE.MeshStandardMaterial({ map: assets.rock.map, normalMap: assets.rock.normal, color: tint(assets.rock, '#9a6a50'), vertexColors: true, roughness: 0.95, envMapIntensity: 0.5 });
    const whole = (g, m, paint) => ({ far: g, farMat: m, paint, form: 0, forms: 1 });
    S.palm = [whole(palmGeometry(), frond, 2), whole(palmTrunk(), bark(), 0)]; S.rock = [whole(rockGeometry(2), rock, 3)]; S.cactus = [whole(cactusGeometry(), new THREE.MeshStandardMaterial({ color: '#7a8a58', roughness: 0.8, envMapIntensity: 0.5 }), 3)];
    for (const k of ['baobab', 'ravinala', 'banane', 'pieuvre']) S[k] = [whole(plant(k), this.mat.plants, 3)];
    // Exemplaires détaillés autour de la caméra : remplis au fil du déplacement.
    this.close = Object.values(S).flat().filter((q) => q.detail).map((q) => { const m = new THREE.InstancedMesh(q.near, q.nearMat, q.nearMat === shrub[0] ? 260 : 130); m.setColorAt(0, C.set('#fff')); m.count = 0; m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m); return { q, m }; });
    const a = new THREE.PlaneGeometry(1.15, 0.85).translate(0, 0.4, 0); this.tuft = mergeGeometries([a, a.clone().rotateY(1.57)]); const nn = this.tuft.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    const mat = softNormals(new THREE.MeshLambertMaterial({ map: T.clumpTexture(), alphaTest: 0.3, side: THREE.DoubleSide }), 0.8), soft = mat.onBeforeCompile;
    mat.onBeforeCompile = (s) => { soft(s); s.uniforms.uEyePos = uEyePos; s.uniforms.uTime = uTime; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uEyePos; uniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec4 b = modelMatrix*vec4(instanceMatrix[3].xyz,1.); transformed *= 1.-smoothstep(70.,105.,distance(b.xz,uEyePos.xz)); transformed.x += sin(uTime*2.1+instanceMatrix[3].x*.7+instanceMatrix[3].z*.4)*.05*position.y; }'); };
    mat.customProgramCacheKey = () => 'mada-herbe'; this.mat.tuft = mat;
  }

  // Panneaux et arches : textures partagées, écrites une seule fois.
  boards() {
    const text = (label, bg, fg, w = 1024, h = 128) => new THREE.MeshStandardMaterial({ roughness: 0.6, map: T.toTexture(T.canvas(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.fillRect(0, h * 0.06, w, h * 0.04); g.fillRect(0, h * 0.9, w, h * 0.04); let s = h * 0.62; do { g.font = `800 ${s}px "Exo 2", Arial, sans-serif`; s -= 3; } while (g.measureText(label).width > w * 0.9); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, w / 2, h / 2 + h * 0.03); })) });
    this.text = text; this.towns = new Map(); this.chevron = new THREE.MeshLambertMaterial({ map: T.chevronTexture() }); this.gates = new Map();
    this.gates.set(this.track.start, text('DÉPART', '#0f6b3c', '#ffffff')); this.track.checkpoints.forEach((i, k) => this.gates.set(i, i === this.track.finish ? text('ARRIVÉE', '#b3171f', '#ffffff') : text(`CONTRÔLE ${k + 1}`, '#e6a817', '#16181a')));
  }
  town(name) { if (!this.towns.has(name)) this.towns.set(name, this.text(name.toUpperCase(), '#f4f2ea', '#16181a', 512, 128)); return this.towns.get(name); }

  // ───────── Terrain
  *buildTile(t) {
    const { track, land, N } = this, { size, x, z } = t, s = size / SEG, pad = s > 4 ? s * 0.92 : 0, w = SEG + 3, H = new Float32Array(w * w), I = new Int32Array(w * w), v = SEG + 1, count = v * v + 4 * v, pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3), soil = new Float32Array(count * 3), mix = new Float32Array(count * 3);
    for (let j = 0; j < w; j++) { for (let i = 0; i < w; i++) { H[j * w + i] = track.ground(x + (i - 1) * s, z + (j - 1) * s, pad); I[j * w + i] = track.hit.i; } if (j % 2) yield; }
    let lo = Infinity, hi = -Infinity;
    const put = (k, i, j, drop) => {
      const q = (j + 1) * w + i + 1, h = H[q], a = Math.max(0, I[q]) * N; pos.set([i * s, h - drop, j * s], k * 3); lo = Math.min(lo, h - drop); hi = Math.max(hi, h);
      const nx = H[q - 1] - H[q + 1], nz = H[q - w] - H[q + w], l = Math.hypot(nx, 2 * s, nz); nor.set([nx / l, (2 * s) / l, nz / l], k * 3);
      col.set([land[a], land[a + 1], land[a + 2]], k * 3); soil.set([land[a + 3], land[a + 4], land[a + 5]], k * 3); mix.set([land[a + 6], land[a + 7], land[a + 8]], k * 3);
    };
    for (let j = 0; j < v; j++) for (let i = 0; i < v; i++) put(j * v + i, i, j, 0);
    // Jupe : comble les jours entre dalles de finesses différentes.
    for (let i = 0; i < v; i++) { const d = s * 1.3; put(v * v + i, i, 0, d); put(v * v + v + i, i, SEG, d); put(v * v + 2 * v + i, 0, i, d); put(v * v + 3 * v + i, SEG, i, d); }
    const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', pos], ['normal', nor], ['color', col], ['aSoil', soil], ['aMix', mix]]) g.setAttribute(k, new THREE.BufferAttribute(a, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from({ length: count * 2 }, (_, k) => (((k % 2 ? z : x) % 2048) + pos[Math.floor(k / 2) * 3 + (k % 2) * 2]) * 0.31), 2)); g.setIndex(this.tileIndex());
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, (lo + hi) / 2, size / 2), Math.hypot(size * 0.7072, (hi - lo) / 2)); g.boundingBox = new THREE.Box3(new THREE.Vector3(0, lo, 0), new THREE.Vector3(size, hi, size));
    if (t.dead) return; const m = new THREE.Mesh(g, this.mat.ground); m.position.set(x, 0, z); m.receiveShadow = true; m.visible = false; m.matrixAutoUpdate = false; m.updateMatrix(); this.root.add(m); t.mesh = m; this.dirty = true;
  }
  tileIndex() {
    if (this.index) return this.index; const v = SEG + 1, ix = []; for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = j * v + i; ix.push(a, a + v, a + 1, a + 1, a + v, a + v + 1); }
    const e = v * v; for (let i = 0; i < SEG; i++) for (const [a, b, c, d] of [[i, i + 1, e + i, e + i + 1], [SEG * v + i, SEG * v + i + 1, e + v + i, e + v + i + 1], [i * v, (i + 1) * v, e + 2 * v + i, e + 2 * v + i + 1], [i * v + SEG, (i + 1) * v + SEG, e + 3 * v + i, e + 3 * v + i + 1]]) ix.push(a, b, c, b, d, c, a, c, b, b, c, d);
    return (this.index = new THREE.BufferAttribute(new Uint16Array(ix), 1));
  }
  tile(level, i, j) { const k = `${level}:${i}:${j}`; let t = this.tiles.get(k); if (!t) this.tiles.set(k, (t = { k, level, i, j, size: SIZES[level], x: i * SIZES[level], z: j * SIZES[level], mesh: null })); t.used = this.frame; return t; }
  terrain(eyes) {
    const top = SIZES.length - 1, S = SIZES[top], want = [], gap = (t) => Math.min(...eyes.map((e) => Math.hypot(Math.max(t.x - e.x, 0, e.x - t.x - t.size), Math.max(t.z - e.z, 0, e.z - t.z - t.size))));
    const visit = (t) => { const d = gap(t); t.split = t.level > 0 && d < t.size * 1.05; t.near = d; if (t.split) for (let q = 0; q < 4; q++) visit(this.tile(t.level - 1, t.i * 2 + (q & 1), t.j * 2 + (q >> 1))); else if (!t.mesh && !t.job) want.push(t); }, roots = new Set();
    for (const e of eyes) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const i = Math.floor(e.x / S) + a, j = Math.floor(e.z / S) + b; roots.add(`${i}:${j}`); }
    this.roots = [...roots].map((k) => { const [i, j] = k.split(':').map(Number); return this.tile(top, i, j); }).filter((t) => gap(t) < 980); this.roots.forEach(visit);
    for (const t of want) { t.job = { near: t.near - 30, run: this.buildTile(t), tile: t }; this.jobs.push(t.job); }
    this.dirty = true;
  }
  // Affiche la dalle voulue, ou à défaut la version déjà prête la plus proche.
  reveal() {
    for (const t of this.tiles.values()) if (t.mesh) t.mesh.visible = false;
    const kids = (t) => (t.level ? [0, 1, 2, 3].map((q) => this.tiles.get(`${t.level - 1}:${t.i * 2 + (q & 1)}:${t.j * 2 + (q >> 1)}`)) : []), ready = (t) => !!t && (t.split ? kids(t).every(ready) : !!t.mesh), any = (t) => !!t && (!!t.mesh || (t.level > 0 && kids(t).every(any)));
    const show = (t) => { if (!t) return; if (t.split) { if (ready(t) || !t.mesh) kids(t).forEach(show); else { t.mesh.visible = true; t.used = this.frame; } } else if (t.mesh) t.mesh.visible = true; else if (t.level && kids(t).every(any)) kids(t).forEach((k) => { k.used = this.frame; if (k.mesh) k.mesh.visible = true; else show(k); }); };
    this.roots?.forEach(show); this.dirty = false;
  }

  // ───────── Tronçons
  want(cars) { const s = new Map(); for (const i of cars) { const k = Math.floor(i / CHUNK); for (let q = k - BEHIND; q <= k + AHEAD; q++) if (q >= 0 && q < this.track.chunks) s.set(q, Math.min(s.get(q) ?? 9, Math.abs(q - k - 0.4))); } return s; }

  *buildChunk(c) {
    const { track } = this, k = c.k, mid = Math.min(track.n - 1, k * CHUNK + CHUNK / 2), ox = Math.round(track.px[mid]), oz = Math.round(track.pz[mid]), g = c.group; yield; const data = track.chunk(k); yield; g.position.set(ox, 0, oz); c.ox = ox; c.oz = oz; c.data = data;
    yield* this.road(c); yield* this.bridges(c); yield* this.things(c);
    // Végétation : hauteur du sol lue une fois, puis une grappe par espèce.
    const by = {}; let q = 0; for (const f of data.flora) { if (f.y === undefined) f.y = track.height(f.x, f.z); (by[f.sp] ??= []).push(f); if (++q % 14 === 0) yield; }
    for (const [sp, list] of Object.entries(by)) for (const part of this.species[sp]) { const l = part.forms > 1 ? list.filter((f) => (f.t * 97 | 0) % part.forms === part.form) : list; if (!l.length) continue; g.add(this.many(part.far, part.farMat, l, c, (f, o, col) => this.pose(f, o, col, part.paint), { sphere: 1 })); yield; }
    const p = {}, tufts = []; q = 0; for (const t of data.tufts) { track.at(t.i, t.lat, p); const i = Math.round(t.i); if (!track.bridge[i]) tufts.push({ x: p.x, z: p.z, y: track.height(p.x, p.z), s: t.s, r: t.r, t: t.t, i }); if (++q % 16 === 0) yield; }
    if (tufts.length) g.add(this.many(this.tuft, this.mat.tuft, tufts, c, (t, o, col) => { o.position.y -= 0.05; o.rotation.y = t.r; o.scale.setScalar(t.s); this.shade(t.i, col, 0.85 + t.t * 0.6); }, { cast: false }));
    if (c.dead) return; g.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); }); this.root.add(g); g.updateMatrixWorld(true); c.ready = true; this.moved = null;
  }
  shade(i, col, k) { const a = i * this.N, l = this.land; col.setRGB(l[a] * k * 1.5, l[a + 1] * k * 1.5, l[a + 2] * k * 1.5); }
  pose(f, o, col, paint) {
    const l = LAND[this.track.biome[Math.max(0, this.track.nearest(f.x, f.z).i)]]; o.position.y -= f.sp === 'rock' ? 0.25 * f.s : 0.12; o.rotation.y = f.rot; if (f.sp === 'rock') o.scale.set(f.s * (0.9 + f.t * 0.3), f.s * (0.75 + f.t * 0.7), f.s); else o.scale.setScalar(f.s);
    if (paint === 1) { if (f.sp === 'pine') col.set('#46622c').multiplyScalar(0.8 + f.t * 0.5); else col.copy(lin(l[4])).lerp(lin(l[5]), f.t * 0.8); } else if (paint === 2) col.setRGB(1 + f.t * 0.35, 1.2, 0.85); else if (paint === 3) col.setScalar(0.8 + f.t * 0.4);
  }
  many(geo, mat, list, c, place, { cast = true, sphere = 0 } = {}) {
    const m = new THREE.InstancedMesh(geo, mat, list.length), s = new THREE.Box3(), v = new THREE.Vector3();
    list.forEach((it, i) => { D.position.set(it.x - c.ox, it.y ?? 0, it.z - c.oz); D.rotation.set(0, it.heading ?? 0, 0); D.scale.setScalar(1); C.set('#fff'); place?.(it, D, C); D.updateMatrix(); m.setMatrixAt(i, D.matrix); m.setColorAt(i, C); s.expandByPoint(v.copy(D.position)); });
    m.castShadow = cast; m.receiveShadow = true; if (mat.userData?.depth) m.customDepthMaterial = mat.userData.depth; void sphere;
    m.boundingSphere = s.getBoundingSphere(new THREE.Sphere()); m.boundingSphere.radius += 14; return m;
  }

  *road(c) {
    const { track, land, N } = this, { from, to } = c.data, lats = [-9.2, -6.8, -5.4, -2.7, 0, 2.7, 5.4, 6.8, 9.2], w = lats.length, p = {}, groups = [[], []], base = (from * STEP / 14) % 64;
    for (let a = from; a < to;) { let b = a + 1; while (b < to && track.surface[b] === track.surface[a]) b++; groups[track.paved[a]].push([a, b, track.surface[a]]); a = b; }
    for (const tar of [0, 1]) {
      if (!groups[tar].length) continue; const A = { position: [], uv: [], color: [], aSurf: [], aGrass: [], aEarth: [] }, idx = [];
      for (const [a, b, name] of groups[tar]) {
        const S = SURFACES[name], tone = lin(S.color);
        for (let i = a; i <= b; i++) {
          const first = A.position.length / 3, L = i * N, deck = track.bridge[i]; let dust = 0; for (const e of [a, b]) if (e > 0 && e < track.n - 1 && track.paved[e - 1] !== track.paved[Math.min(track.n - 1, e)]) dust = Math.max(dust, 1 - Math.abs(i - e) / 16);
          for (const lat of lats) {
            const l = deck ? Math.max(-7.3, Math.min(7.3, lat)) : lat; track.at(i, l, p); const y = Math.abs(l) < 6 || deck ? track.y[i] - (Math.abs(l) > 5 ? 0.02 : 0) : Math.abs(l) < 7 ? track.y[i] - 0.06 : Math.min(track.y[i] - 0.1, track.ground(p.x, p.z)) - 0.22;
            A.position.push(p.x - c.ox, y, p.z - c.oz); A.uv.push(0.5 + l / (2 * W2), base + ((i - from) * STEP) / 14); A.color.push(tone.r, tone.g, tone.b); A.aSurf.push(tar ? (S.stone ?? 0) : (S.mud ?? 0), S.worn ?? 0, dust, deck || track.biome[i] === 'ville' ? 0 : 1); A.aGrass.push(land[L], land[L + 1], land[L + 2]); A.aEarth.push(land[L + 3], land[L + 4], land[L + 5]);
          }
          if (i < b) for (let q = 0; q < w - 1; q++) { const s = first + q, t = s + w; idx.push(s, t, s + 1, t, t + 1, s + 1); } if (i % 6 === 0) yield;
        }
      }
      const g = new THREE.BufferGeometry(); for (const [k, v] of Object.entries(A)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, { uv: 2, aSurf: 4 }[k] ?? 3)); g.setIndex(idx); g.computeVertexNormals(); const n = g.attributes.normal; if (n.getY(4) < 0) { for (let i = 0; i < n.array.length; i++) n.array[i] *= -1; const x = g.index.array; for (let i = 0; i < x.length; i += 3) [x[i], x[i + 1]] = [x[i + 1], x[i]]; }
      const m = new THREE.Mesh(g, this.mat.road[tar]); m.receiveShadow = true; m.userData.own = true; c.group.add(m); yield;
    }
    // Glissières.
    const prof = [[0, 0.42], [0.07, 0.51], [0, 0.6], [0.07, 0.69], [0, 0.78]], pos = [], ix = [];
    for (const side of [0, 1]) { const s = side ? -1 : 1; for (let i = from; i < to; i++) { if (!track.rail[side][i] || track.bridge[i]) continue; const b = pos.length / 3; for (const j of [i, i + 1]) for (const [o, y] of prof) { track.at(j, s * (track.railOffset - o), p); pos.push(p.x - c.ox, track.y[Math.min(track.n - 1, j)] + y, p.z - c.oz); } for (let q = 0; q < prof.length - 1; q++) { const a = b + q, d = a + prof.length; ix.push(a, d, a + 1, d, d + 1, a + 1); } if (i % 2 === 0) { track.at(i, s * (track.railOffset + 0.08), p); const v = pos.length / 3, X = p.x - c.ox, Z = p.z - c.oz, y = track.y[i]; for (const [dx, dz] of [[-0.05, 0], [0.05, 0], [0, -0.05], [0, 0.05]]) pos.push(X + dx, y - 0.5, Z + dz, X + dx, y + 0.74, Z + dz); ix.push(v, v + 1, v + 2, v + 1, v + 3, v + 2, v + 4, v + 5, v + 6, v + 5, v + 7, v + 6); } } }
    if (ix.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.mat.metal); m.castShadow = m.receiveShadow = true; m.userData.own = true; c.group.add(m); }
    yield;
  }

  // Pont : tablier, parapets, piles ; et la rivière dessous.
  *bridges(c) {
    const { track } = this, p = {}, q = {};
    for (const r of track.rivers) {
      if (r.i < c.data.from || r.i >= c.data.to) continue; const parts = [], beam = (i, lat, y, w, h, len) => { track.at(i, lat, p); parts.push(tag(new THREE.BoxGeometry(w, h, len).rotateY(p.heading).translate(p.x - c.ox, y, p.z - c.oz), M.enduit, '#b3aa9b')); };
      for (let i = r.i - r.half; i < r.i + r.half; i++) { const y = track.y[i]; beam(i + 0.5, 0, y - 0.62, 14.7, 1.05, STEP * 1.04); for (const s of [-1, 1]) { beam(i + 0.5, s * 7.2, y + 0.82, 0.24, 0.14, STEP * 1.04); if (i % 2 === 0) beam(i, s * 7.2, y + 0.35, 0.3, 0.95, 0.4); beam(i + 0.5, s * 7.2, y + 0.38, 0.12, 0.12, STEP * 1.04); } }
      const spans = Math.max(1, Math.round(r.width / 12)); for (let k = 0; k <= spans; k++) { const i = r.i + Math.round(((k / spans - 0.5) * r.width) / STEP); for (const s of [-4.6, 0, 4.6]) beam(i, s, track.y[i] - 4.6, 0.8, 7.4, 1); }
      const m = new THREE.Mesh(mergeGeometries(parts), this.mat.fabric); m.castShadow = m.receiveShadow = true; m.userData.own = true; c.group.add(m); yield;
      // Ruban d'eau qui suit le même méandre que le lit creusé.
      const pos = [], ix = [], half = r.width / 2 + 9; for (let a = -430, n = 0; a <= 430; a += 12, n++) { const bend = 16 * (Math.sin(a / 47 + r.phase) - Math.sin(r.phase)); for (const o of [-half, 0, half]) { const u = bend + o; pos.push(r.x + r.tz * a + r.tx * u - c.ox, r.level, r.z - r.tx * a + r.tz * u - c.oz); } if (a < 418) { const b = n * 3; ix.push(b, b + 1, b + 3, b + 1, b + 4, b + 3, b + 1, b + 2, b + 4, b + 2, b + 5, b + 4); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(ix); const w = new THREE.Mesh(g, this.riverMaterial()); w.receiveShadow = true; w.userData.own = true; c.group.add(w); void q; yield;
    }
  }
  riverMaterial() { this.mat.water.side = THREE.DoubleSide; return this.mat.water; }

  *things(c) {
    const { track, mat } = this, { data, group: g } = c, on = (l) => { for (const o of l) o.y ??= track.height(o.x, o.z); return l; }, sets = new Map();
    for (const h of data.houses) { const k = `${h.style}:${h.v}:${h.floors}`; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(h); }
    const walls = ['#ffffff', '#ffe9c8', '#f3cfae', '#e8f0ea', '#ffd9b8', '#dfe6ee'];
    for (const [k, l] of sets) { const [s, v, f] = k.split(':'); yield; const geo = house(s, +v, +f); yield; for (const h of l) if (h.y === undefined) { const a = track.height(h.x, h.z), b = track.nearest(h.x, h.z).i; h.y = Math.max(a, Math.min(a + 1.2, track.y[b] - 0.1)) + (s === 'est' ? 0 : 0.05); } g.add(this.many(geo, mat.fabric, l, c, (h, o, col) => col.set(walls[Math.floor(h.tint * walls.length)]))); }
    const cloth = ['#c8452f', '#e2b13c', '#3f7f9c', '#f0e8d8', '#5a8a4a', '#a84f86', '#d8743a', '#46518c'], paint = ['#e9e4d6', '#c9b23c', '#3d6f8f', '#b5473a', '#7a9a7c', '#d9d9d6'], pick = (l, t) => l[Math.floor(t * l.length) % l.length];
    for (const v of [0, 1, 2]) { const l = on(data.people.filter((p) => (p.t * 53 | 0) % 3 === v)); if (l.length) g.add(this.many(prop(`person${v}`), mat.alive, l, c, (p, o, col) => { o.scale.setScalar(p.h); col.set(pick(cloth, p.t)); })); } yield;
    if (data.cattle.length) g.add(this.many(prop('zebu'), mat.fabric, on(data.cattle), c, (p, o, col) => { o.scale.setScalar(p.s); col.set(pick(['#d9cfc0', '#8a5a3c', '#3d322c', '#b98a60', '#efe8dc'], p.t)); }));
    for (const v of [0, 1]) { const l = on(data.cars.filter((p) => p.v === v)); if (l.length) g.add(this.many(prop(v ? 'berline' : 'taxi'), mat.fabric, l, c, (p, o, col) => col.set(pick(paint, p.tint)))); }
    if (data.stalls.length) g.add(this.many(prop('stall'), mat.fabric, on(data.stalls), c, (p, o, col) => col.set(pick(cloth, p.tint)))); if (data.stones.length) g.add(this.many(prop('stone'), mat.fabric, on(data.stones), c, (p, o) => { o.rotation.y += Math.PI; })); yield;
    if (data.poles.length) { on(data.poles); g.add(this.many(prop('pole'), mat.fabric, data.poles, c)); const line = []; data.poles.forEach((a, n) => { const b = data.poles[n + 1]; if (!b || b.i - a.i > 40) return; for (const w of [-0.9, 0, 0.9]) { let last = null; for (let j = 0; j <= 6; j++) { const t = j / 6, P = [(a.x + Math.cos(a.heading) * w) * (1 - t) + (b.x + Math.cos(b.heading) * w) * t - c.ox, a.y * (1 - t) + b.y * t + 7.2 - 4 * t * (1 - t) * 0.8, (a.z - Math.sin(a.heading) * w) * (1 - t) + (b.z - Math.sin(b.heading) * w) * t - c.oz]; if (last) line.push(...last, ...P); last = P; } } }); if (line.length) { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(line, 3)); const m = new THREE.LineSegments(q, mat.wire); m.userData.own = true; g.add(m); } }
    if (data.lamps.length) { on(data.lamps); g.add(this.many(prop('lamp'), mat.fabric, data.lamps, c, (p, o) => { o.rotation.y = p.heading + (p.side > 0 ? 0 : Math.PI); })); for (const l of data.lamps) { const s = l.side * 1.6; c.lights.push({ x: l.x - Math.cos(l.heading) * s, z: l.z + Math.sin(l.heading) * s, y: l.y + 6.4 }); } }
    // Balises de virage et panneaux d'agglomération.
    const post = new THREE.BoxGeometry(0.07, 1.7, 0.07).translate(0, 0.5, 0.05), back = mat.metal;
    for (const left of [true, false]) { const l = on(data.signs.filter((s) => s.type === 'virage' && s.left === left)); if (!l.length) continue; const b = new THREE.BoxGeometry(1.2, 0.6, 0.05), uv = b.attributes.uv; if (left) for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); b.translate(0, 1.25, 0).rotateY(left ? 0.6 : -0.6); g.add(this.many(b, [back, back, back, back, back, this.chevron], l, c), this.many(post, back, l, c)); }
    for (const s of on(data.signs.filter((q) => q.type === 'ville'))) { const face = this.town(s.name), b = new THREE.BoxGeometry(2.6, 0.65, 0.06).translate(0, 2, 0); g.add(this.many(b, [back, back, back, back, back, face], [s], c), this.many(new THREE.BoxGeometry(0.08, 2.4, 0.08).translate(0.9, 0.7, 0.06), back, [s], c), this.many(new THREE.BoxGeometry(0.08, 2.4, 0.08).translate(-0.9, 0.7, 0.06), back, [s], c)); }
    yield;
    for (const [i, face] of this.gates) { if (i < data.from || i >= data.to) continue; const p = track.at(i, 0), a = new THREE.Group(), steel = this.gateSteel ??= new THREE.MeshStandardMaterial({ color: '#c4c8cc', metalness: 0.85, roughness: 0.34 }), dark = this.gateDark ??= new THREE.MeshStandardMaterial({ color: '#17191c', roughness: 0.6 }), W = 15.4, add = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; o.userData.own = true; a.add(o); }, tubes = [];
      for (const s of [-1, 1]) { for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) tubes.push(new THREE.CylinderGeometry(0.035, 0.035, 6.4, 8).translate((s * W) / 2 + dx, 3, dz)); for (let y = 0.3; y < 6; y += 0.55) for (const z of [-0.2, 0.2]) tubes.push(new THREE.CylinderGeometry(0.016, 0.016, 0.68, 5).rotateZ(((y / 0.55) | 0) % 2 ? 0.63 : -0.63).translate((s * W) / 2, y + 0.27, z)); tubes.push(new THREE.BoxGeometry(1.1, 0.4, 1.1).translate((s * W) / 2, -0.05, 0)); }
      for (const y of [4.7, 6.2]) for (const z of [-0.2, 0.2]) tubes.push(new THREE.CylinderGeometry(0.035, 0.035, W, 8).rotateZ(Math.PI / 2).translate(0, y, z)); add(mergeGeometries(tubes), steel); add(new THREE.BoxGeometry(W - 0.6, 1.35, 0.1).translate(0, 5.45, -0.3), [dark, dark, dark, dark, dark, face]);
      add(new THREE.BoxGeometry(W - 0.6, 1.35, 0.1).translate(0, 5.45, 0.3), [dark, dark, dark, dark, face, dark]); if (i === track.start || i === track.finish) { const line = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.4).rotateX(-Math.PI / 2).translate(0, 0.02, 0), (this.checker ??= new THREE.MeshLambertMaterial({ map: T.toTexture(T.canvas(256, 32, (q) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { q.fillStyle = (x + y) % 2 ? '#1c1c1c' : '#f4f4f4'; q.fillRect(x * 16, y * 16, 16, 16); } })), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))); line.receiveShadow = true; line.userData.own = true; a.add(line); }
      a.position.set(p.x - c.ox, track.y[i], p.z - c.oz); a.rotation.y = p.heading; g.add(a); }
    yield;
  }

  // Arbres détaillés autour des caméras.
  fill(eyes) {
    const lists = new Map(this.close.map((q) => [q, []])), R = (NEAR * 1.7 + 6) ** 2, ex = Math.round(eyes[0].x), ez = Math.round(eyes[0].z);
    for (const c of this.chunks.values()) if (c.ready) for (const f of c.data.flora) { if (!this.species[f.sp][0].detail) continue; const d = Math.min(...eyes.map((e) => (e.x - f.x) ** 2 + (e.z - f.z) ** 2)); if (d < R) for (const q of this.close) if (this.species[f.sp].includes(q.q) && (q.q.forms < 2 || (f.t * 97 | 0) % q.q.forms === q.q.form)) lists.get(q).push({ f, d }); }
    for (const [q, l] of lists) { const cap = q.m.instanceMatrix.count; if (l.length > cap) l.sort((a, b) => a.d - b.d); const n = Math.min(cap, l.length); q.m.position.set(ex, 0, ez); for (let i = 0; i < n; i++) { const { f } = l[i]; D.position.set(f.x - ex, f.y, f.z - ez); D.rotation.set(0, 0, 0); C.set('#fff'); this.pose(f, D, C, q.q.paint); D.updateMatrix(); q.m.setMatrixAt(i, D.matrix); q.m.setColorAt(i, C); } q.m.count = n; q.m.visible = n > 0; q.m.instanceMatrix.needsUpdate = true; q.m.instanceColor.needsUpdate = true; }
  }

  // À appeler à chaque image. cars : indices des joueurs sur le parcours ; eyes : caméras ; budget en millisecondes.
  update(cars, eyes, budget = 3.5) {
    this.frame++; const need = this.want(cars);
    for (const [k, near] of need) { const c = this.chunks.get(k); if (!c) { const q = { k, group: new THREE.Group(), lights: [], ready: false }; q.job = { near: near * 200, run: this.buildChunk(q), chunk: q }; this.chunks.set(k, q); this.jobs.push(q.job); } else if (c.job) c.job.near = near * 200; }
    for (const [k, c] of this.chunks) if (!need.has(k)) this.drop(k, c);
    const e0 = eyes[0], far = !this.at || Math.hypot(e0.x - this.at.x, e0.z - this.at.z) > 12 || eyes.length > 1 && this.frame % 12 === 0;
    if (far) { this.at = { x: e0.x, z: e0.z }; this.terrain(eyes); for (const [k, t] of this.tiles) if (this.frame - t.used > 400) { t.dead = true; t.mesh?.removeFromParent(); t.mesh?.geometry.dispose(); this.jobs = this.jobs.filter((j) => j !== t.job); this.tiles.delete(k); } }
    this.work(budget); if (this.dirty) this.reveal();
    if (!this.moved || Math.hypot(e0.x - this.moved.x, e0.z - this.moved.z) > 4) { this.moved = { x: e0.x, z: e0.z }; this.fill(eyes); this.track.lamps = [...this.chunks.values()].flatMap((c) => c.lights); }
    if (this.sea) this.sea.position.set(Math.round(e0.x / 100) * 100, 0, Math.round(e0.z / 100) * 100);
  }
  work(budget) {
    const end = performance.now() + budget; this.jobs.sort((a, b) => a.near - b.near);
    while (this.jobs.length) { const j = this.jobs[0], t = performance.now(), r = j.run.next(), d = performance.now() - t; if (d > this.stats.worst) { this.stats.worst = d; this.stats.what = j.chunk ? 'tronçon' : 'dalle'; } if (r.done) { this.jobs.shift(); if (j.chunk) { j.chunk.job = null; this.stats.chunks++; } else { j.tile.job = null; this.stats.tiles++; } } if (performance.now() > end) break; }
  }
  // Tout construire autour du départ, pendant l'écran de chargement.
  async fillNow(cars, eyes, alive = () => true) { this.update(cars, eyes, 25); while (this.jobs.length && alive()) { this.work(25); await new Promise((r) => setTimeout(r)); } this.reveal(); this.moved = null; this.update(cars, eyes, 25); }
  busy(cars) { return cars.some((i) => { const k = Math.floor(i / CHUNK); return !this.chunks.get(k)?.ready || (k + 1 < this.track.chunks && !this.chunks.get(k + 1)?.ready); }); }
  view(eye, far) { uEyePos.value.copy(eye); uNear.value = NEAR * Math.min(1.7, far); }
  drop(k, c) { c.dead = true; c.group.removeFromParent(); c.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.userData.own) o.geometry.dispose(); }); if (c.job) this.jobs = this.jobs.filter((j) => j !== c.job); this.chunks.delete(k); }
  dispose() { for (const [k, c] of [...this.chunks]) this.drop(k, c); for (const t of this.tiles.values()) t.mesh?.geometry.dispose(); this.tiles.clear(); this.jobs = []; const all = [...Object.values(this.mat).flat(), ...Object.values(this.species).flat().flatMap((q) => [q.nearMat, q.farMat]).filter(Boolean), ...this.gates.values(), ...this.towns.values(), this.chevron, this.gateSteel, this.gateDark, this.checker].filter(Boolean); for (const m of all) { m.normalMap?.dispose(); if (![this.assets.ground.map, this.assets.soil.map].includes(m.map)) m.map?.dispose(); m.userData.depth?.dispose(); m.dispose(); } }
}

// Boîte simple habillée pour la matière commune.
function tag(g, kind, color) { const n = g.toNonIndexed(), p = n.attributes.position, q = n.attributes.normal, k = new Float32Array(p.count * 2), c = new Float32Array(p.count * 3), uv = new Float32Array(p.count * 2); C.set(color); for (let i = 0; i < p.count; i++) { k[i * 2] = kind; C.toArray(c, i * 3); const y = Math.abs(q.getY(i)) > 0.7; uv[i * 2] = p.getX(i) + (y ? 0 : p.getZ(i)); uv[i * 2 + 1] = y ? p.getZ(i) : 1.5 + p.getY(i) % 4; } n.setAttribute('color', new THREE.BufferAttribute(c, 3)); n.setAttribute('aKind', new THREE.BufferAttribute(k, 2)); n.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return n; }
