import * as THREE from 'three';
import { SSR, ssr } from './reflect.js';

export const HITS = 6;
// Uniformes propres à une voiture : chocs reçus (position + force) et saleté.
export const newWear = () => ({ uHits: { value: Array.from({ length: HITS }, () => new THREE.Vector4(0, 0, 0, 0)) }, uDirt: { value: 0 }, uMud: { value: new THREE.Color('#a08a68') }, uSnowCap: { value: 0 } });

const NOISE = `
uniform vec4 uHits[${HITS}]; uniform float uDirt; uniform vec3 uMud; uniform float uSnowCap; varying vec3 vBodyN; varying vec3 vBodyW; float wearSnow = 0.; uniform float uGlass, uBare; varying vec3 vBody;
float wearHash(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float wearNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(wearHash(i),wearHash(i+vec3(1,0,0)),f.x),mix(wearHash(i+vec3(0,1,0)),wearHash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(wearHash(i+vec3(0,0,1)),wearHash(i+vec3(1,0,1)),f.x),mix(wearHash(i+vec3(0,1,1)),wearHash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float wearHit = 0., wearScratch = 0., wearMud = 0., wearMicro = .5;
`;
// Usure commune à toute la voiture. Rugosité : micro-variations (traces, polissage), boue mate, métal nu brossé sous les rayures.
const COLOR = `#include <color_fragment>
wearMicro = wearNoise(vBody*41.)*.6+wearNoise(vBody*127.)*.4;
for(int i=0;i<${HITS};i++){ float r = .3+.62*uHits[i].w; vec3 q = (vBody-uHits[i].xyz)*vec3(1.,.8,1.); wearHit = max(wearHit, uHits[i].w*(1.-smoothstep(r*.15, r, length(q)))); }
float wearStreak = wearNoise(vBody*vec3(7.,85.,7.))*.55+wearNoise(vBody*vec3(23.,140.,23.))*.45;
wearScratch = smoothstep(.72,.9, wearHit*.95+wearStreak*.7-.12)*step(.04,wearHit);
wearMud = clamp(uDirt*smoothstep(.95,.12,vBody.y)*(wearNoise(vBody*9.)*.7+wearNoise(vBody*33.)*.8), 0., .85);
if(uGlass>.5){
  // Verre étoilé autour de l'impact.
  vec3 g = vBody*13.; float d1 = 9., d2 = 9.;
  if(wearHit>.12){ vec3 c = floor(g); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){ vec3 o = c+vec3(x,y,z); vec3 k = o+vec3(wearHash(o),wearHash(o+7.),wearHash(o+13.)); float d = distance(g,k); if(d<d1){ d2 = d1; d1 = d; } else if(d<d2) d2 = d; } }
  float crack = (1.-smoothstep(.02,.09,d2-d1))*smoothstep(.12,.45,wearHit);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8,.86,.9), crack); diffuseColor.a = mix(diffuseColor.a, 1., crack*.8); wearScratch = 0.;
} else {
  vec3 bare = mix(vec3(.05,.05,.055), vec3(.36,.37,.39), uBare)*(.6+.7*wearStreak);
  diffuseColor.rgb = mix(diffuseColor.rgb*(1.-.45*wearHit*wearMicro), bare, wearScratch*.9);
}
diffuseColor.rgb = mix(diffuseColor.rgb, uMud*(.75+.4*wearMicro), wearMud);
// Neige collée : dessus peu pentus, bas de caisse et arrière.
if(uSnowCap>0.){ float up_ = smoothstep(.72,.95,vBodyN.y)*.55*smoothstep(.55,.8,wearNoise(vBody*6.)*.6+wearNoise(vBody*21.)*.4+.12), low_ = smoothstep(.62,.18,vBody.y+.25*wearNoise(vBody*8.))*.9+smoothstep(-1.5,-2.2,vBody.z)*.5*wearNoise(vBody*11.); wearSnow = clamp(uSnowCap*max(up_,low_*smoothstep(.35,.7,wearNoise(vBody*17.)*.6+wearNoise(vBody*47.)*.5)),0.,uGlass>.5?.45:.92); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8,.85,.91), wearSnow); if(uGlass>.5) diffuseColor.a = max(diffuseColor.a,wearSnow); wearMud = max(wearMud,wearSnow); }`;

// bare : 1 = tôle (métal nu sous la peinture), 0 = plastique. glass : fissures au lieu de rayures.
export function weather(mat, wear, { bare = 0, glass = 0, flakes = 0 } = {}) {
  mat.onBeforeCompile = (s) => {
    const shiny = bare > 0;
    Object.assign(s.uniforms, shiny ? ssr : {}, wear, { uBare: { value: bare }, uGlass: { value: glass } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBody; varying vec3 vBodyN; varying vec3 vBodyW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = position; vBodyN = normal; vBodyW = (modelMatrix*vec4(position,1.)).xyz;');
    if (shiny) s.fragmentShader = s.fragmentShader
      // Paillettes métalliques : facettes de 1,5 mm sous le vernis, visibles de près seulement.
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float fd = 1.-smoothstep(3.,11.,length(vViewPosition)); if(fd>0. && uBare>.5){ vec3 fc = floor(vBody*620.); vec3 fr = vec3(wearHash(fc),wearHash(fc+11.),wearHash(fc+23.))-.5; normal = normalize(normal+fr*.05*fd*(1.-wearMud)); } }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #ifdef USE_CLEARCOAT
        if(uCarSSR>.5 && wearMud<.6){ vec3 wn = normalize(clearcoatNormal*mat3(viewMatrix)), wv = normalize(vBodyW-cameraPosition), rd = reflect(wv,wn); vec4 hit = traceScene(vBodyW+wn*.12, rd, .12, ssrNoise()); clearcoatSpecularIndirect = mix(clearcoatSpecularIndirect, hit.rgb*(.04+.96*pow(1.-clamp(dot(wn,-wv),0.,1.),5.)), hit.a); }
        #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}${shiny ? SSR : ''}`)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor*(.8+.42*wearMicro), .045, 1.); roughnessFactor = mix(roughnessFactor, .38+.3*wearMicro, wearScratch); roughnessFactor = mix(roughnessFactor, .94, wearMud);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .85*uBare, wearScratch)*(1.-wearMud);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.-smoothstep(.2,.45,wearHit);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= (1.-wearScratch)*(1.-wearMud)*(1.-.5*wearHit); material.clearcoatRoughness = clamp(material.clearcoatRoughness+.05*wearMicro+.35*wearHit, .03, 1.);\n#endif');
  };
  // Le code dépend des options : chaque variante a son propre programme.
  mat.customProgramCacheKey = () => `usure-${bare > 0}`;
  return mat;
}
