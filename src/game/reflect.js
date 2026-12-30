import * as THREE from 'three';

// Reflets de la scène réelle : le rayon réfléchi est suivi dans l'image précédente (couleur + profondeur).
export const ssr = { tPrev: { value: null }, tPrevDepth: { value: null }, uPrevVP: { value: new THREE.Matrix4() }, uPrevClip: { value: new THREE.Vector2(0.1, 1000) }, uSSR: { value: 0 }, uCarSSR: { value: 0 }, uInside: { value: 0 } };

export const SSR = `
uniform sampler2D tPrev, tPrevDepth; uniform mat4 uPrevVP; uniform vec2 uPrevClip; uniform float uSSR, uCarSSR, uInside;
float prevZ(vec2 u){ float d = textureLod(tPrevDepth,u,0.).r; return uPrevClip.x*uPrevClip.y/(uPrevClip.y-(uPrevClip.y-uPrevClip.x)*d); }
// Renvoie la couleur vue par le rayon et sa fiabilité (0 : hors de l'image, on garde le ciel).
vec4 traceScene(vec3 p, vec3 d, float rough, float jitter){
  float t = .25+.12*jitter, last = 0.; 
  for(int i=0;i<18;i++){
    vec4 c = uPrevVP*vec4(p+d*t,1.); if(c.w<.1) return vec4(0.); vec2 u = c.xy/c.w*.5+.5;
    if(u.x<0.||u.x>1.||u.y<0.||u.y>1.) return vec4(0.);
    float z = prevZ(u);
    if(c.w>z+.02 && c.w-z<.5+(t-last)*1.3 && !(uInside>.5 && z<1.7)){
      float a = last, b = t; for(int k=0;k<4;k++){ float m = (a+b)*.5; vec4 q = uPrevVP*vec4(p+d*m,1.); vec2 v = q.xy/q.w*.5+.5; if(q.w>prevZ(v)){ b = m; u = v; } else a = m; }
      // Traînée verticale d'une surface humide : le flou grandit avec la rugosité et la distance.
      float s = rough*min(.12,b*.012+.015); vec3 o = vec3(0.); for(int k=-2;k<=2;k++) o += min(textureLod(tPrev,clamp(u+vec2(0.,(float(k)+jitter-.5)*s),.001,.999),0.).rgb,vec3(9.));
      vec2 e = smoothstep(vec2(0.),vec2(.08),u)*smoothstep(vec2(0.),vec2(.08),1.-u); return vec4(o/5., e.x*e.y*(1.-smoothstep(55.,95.,b)));
    }
    last = t; t = t*1.33+.12;
  }
  return vec4(0.); }
float ssrNoise(){ return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); }`;

// Revêtement calculé en mètres : aucune répétition visible. tar : goudron (fissures, reprises) ; wet : film d'eau et flaques.
export function roadShader(mat, { width, tar, wet, rain, snow, time, before = '', head = '', afterRough = '', paint = '', streamed = false }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, wet || snow ? ssr : {}, { uTime: time });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uTime; varying vec3 vW; ${head} ${wet || snow ? SSR : ''}
      float rh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float rn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(rh(i),rh(i+vec2(1.,0.)),f.x),mix(rh(i+vec2(0.,1.)),rh(i+vec2(1.,1.)),f.x),f.y); }
      float rf(vec2 p){ return rn(p)*.55+rn(p*2.13+7.)*.28+rn(p*4.7+3.)*.17; }
      float pud = 0., crackK = 0., sealK = 0., newer = 0., ice = 0.;
      float cellEdge(vec2 p){ vec2 n = floor(p), f = fract(p); float a = 9., b = 9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g = vec2(x,y), o = g+vec2(rh(n+g),rh(n+g+19.7))*.9-f; float d = dot(o,o); if(d<a){ b = a; a = d; } else if(d<b) b = d; } return sqrt(b)-sqrt(a); }
      ${rain ? `vec2 ripples(vec2 p){ vec2 o = vec2(0.); for(int k=0;k<2;k++){ vec2 q = p*(k==0?3.1:4.7)+float(k)*5.3, id = floor(q); float r = rh(id), t = fract(uTime*(1.1+r*.6)+r*9.); vec2 c = fract(q)-.5-(vec2(r,rh(id+3.))-.5)*.4; float l = length(c), w = sin((l-t*.5)*46.)*smoothstep(.09,0.,abs(l-t*.5))*(1.-t); o += c/max(l,.01)*w; } return o; }` : ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${before}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float far_ = length(vViewPosition), near_ = 1.-smoothstep(28.,60.,far_); vec2 rm = vec2(vMapUv.x*${width.toFixed(2)}, vMapUv.y*14.);
        float big = rf(vW.xz*.045), mid_ = rf(vW.xz*.34+11.); diffuseColor.rgb *= (.76+.46*big)*(.88+.24*mid_);
        float ax = abs(vMapUv.x-.5), rut = max(exp(-pow((ax-.195)/.03,2.)), exp(-pow((ax-.1)/.028,2.)));
        ${tar ? `// Reprises d'enrobé plus sombres, à bord scellé au bitume.
        vec2 pc = rm/vec2(2.9,7.3); pc.x += rh(vec2(floor(pc.y),4.))*.6; vec2 pid = floor(pc), pf = fract(pc)*vec2(2.9,7.3); if(rh(pid)>.86){ float e = min(min(pf.x,2.9-pf.x),min(pf.y,7.3-pf.y))+(rn(vW.xz*3.)-.5)*.07; newer = smoothstep(.0,.04,e); sealK = 1.-smoothstep(.025,.055,abs(e-.05)); }
        if(near_>0.){ vec2 cp = vW.xz*.62+(vec2(rn(vW.xz*1.7),rn(vW.xz*1.7+9.))-.5)*.4; float zone = smoothstep(.56,.74,rf(vW.xz*.075+31.)); crackK = (1.-smoothstep(.006,.03,cellEdge(cp)))*zone; vec2 fp = vW.xz*3.1+(vec2(rn(vW.xz*6.),rn(vW.xz*6.+5.))-.5)*.5; crackK = max(crackK, (1.-smoothstep(.02,.07,cellEdge(fp)))*smoothstep(.66,.78,rf(vW.xz*.11+3.))*.8); float joint = 1.-smoothstep(.012,.03,abs(rm.x-${(width / 2).toFixed(2)}-.32+(rn(vec2(rm.y*.7,2.))-.5)*.12)); crackK = max(crackK, joint*smoothstep(.4,.6,rn(vec2(rm.y*.06,8.)))); crackK *= near_*(1.-newer); }
        diffuseColor.rgb *= 1.-.32*newer; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012), max(crackK*.55,sealK*.6)); diffuseColor.rgb *= 1.-.16*rut; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*.62, smoothstep(.62,.85,rf(vec2(rm.x*1.3,rm.y*.12)+3.))*.55);
        float grit = rh(floor(vW.xz*120.)); diffuseColor.rgb *= 1.+(grit-.5)*.34*(1.-smoothstep(3.,12.,far_));` : ''}
        ${wet ? `pud = smoothstep(.5,.62, rf(vW.xz*.12+2.)*.86+rn(vW.xz*1.1)*.1+rut*.1+crackK*.05-.02); diffuseColor.rgb *= mix(${tar ? '.5' : '.62'},${tar ? '.22' : '.36'},pud);` : ''}
        ${snow ? 'vec2 q = vW.xz; ice = smoothstep(.56,.72,rf(q*.13+5.)*.8+rut*.17)*(.6+.4*rn(q*2.3)); diffuseColor.rgb *= mix(vec3(1.),vec3(.5,.62,.74),ice*.8); float pack = rut*(.6+.4*rn(q*1.9)); diffuseColor.rgb *= 1.-.17*pack; diffuseColor.rgb += .05*smoothstep(.55,.8,rn(q*7.))*(1.-pack)*(1.-ice);' : ''} }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        ${wet ? `roughnessFactor = mix(${tar ? '.13+.2*roughnessFactor' : '.3+.32*roughnessFactor'}, .035, pud);` : `roughnessFactor = max(roughnessFactor, ${tar ? '.55' : '.82'}); roughnessFactor = mix(roughnessFactor, .4, sealK*.8);`} ${snow ? 'roughnessFactor = mix(roughnessFactor,.16,ice*.9);' : ''} ${afterRough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${wet ? `normal = normalize(mix(normal, nonPerturbedNormal, max(max(pud*.98, ${tar ? '.6' : '.25'}), smoothstep(6.,38.,length(vViewPosition))*.96)));` : ''} ${rain ? 'if(length(vViewPosition)<26.){ vec2 rp = ripples(vW.xz)*(.05+.16*pud); normal = normalize(normal+mat3(viewMatrix)*vec3(rp.x,0.,rp.y)); }' : ''} ${snow ? 'normal = normalize(mix(normal, nonPerturbedNormal, ice*.8));' : ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        ${wet || snow ? `if(uSSR>.5${snow ? ' && ice>.12' : ''}){ vec3 wn = normalize(normal*mat3(viewMatrix)), wv = normalize(vW-cameraPosition), rd = reflect(wv,wn); rd.y = max(rd.y,.004); float nv = clamp(dot(wn,-wv),0.,1.), jit = ssrNoise(); vec4 hit = traceScene(vW+wn*.03, normalize(rd), clamp(roughnessFactor*2.6,.08,1.), jit);
          float f = (.02+.98*pow(1.-nv,5.))*(1.-roughnessFactor*.55)${snow ? '*ice' : ''}; f = min(.9,f*1.25+.015); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, hit.rgb*f, hit.a); reflectedLight.indirectDiffuse *= 1.-f*hit.a*.6; }` : ''}`);
    // Tronçons mobiles : position relative au tronçon, motifs repliés tous les 2 048 m pour garder la précision.
    if (streamed) {
      s.vertexShader = s.vertexShader.replace('varying vec3 vW;', 'varying vec3 vW; varying vec2 vN; attribute vec4 aSurf; varying vec4 vSurf;').replace('vW = position;', 'vW = (modelMatrix*vec4(position,1.)).xyz; vN = position.xz+mod(modelMatrix[3].xz,2048.); vSurf = aSurf;');
      s.fragmentShader = s.fragmentShader.replaceAll('vW.xz', 'vN').replace('varying vec3 vW;', 'varying vec3 vW; varying vec2 vN; varying vec4 vSurf;').replace('#include <roughnessmap_fragment>', `${paint}\n#include <roughnessmap_fragment>`);
    }
  };
  mat.customProgramCacheKey = () => `${streamed ? 'flux-' : ''}route-${width}-${tar}-${wet}-${rain}-${snow}-${before.length}`;
  return mat;
}
