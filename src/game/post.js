import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ssr } from './reflect.js';
import { BEAMS } from './lights.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (uniforms, fragmentShader) => new THREE.ShaderMaterial({
  uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
  vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
});
const BLUR = `uniform sampler2D tMap; uniform vec2 uDir; varying vec2 vUv;
  void main(){ vec3 c = texture2D(tMap,vUv).rgb*.227;
  c += (texture2D(tMap,vUv+uDir*1.385).rgb+texture2D(tMap,vUv-uDir*1.385).rgb)*.316;
  c += (texture2D(tMap,vUv+uDir*3.231).rgb+texture2D(tMap,vUv-uDir*3.231).rgb)*.0703; gl_FragColor = vec4(c,1.); }`;

// Chaîne d'effets : scène HDR réduite → halo → étalonnage → agrandissement net à la taille de l'écran.
const DOWN = `uniform sampler2D tMap; uniform vec2 uTexel; uniform float uFirst; varying vec2 vUv;
  vec3 S(float x, float y){ vec3 c = min(textureLod(tMap,vUv+vec2(x,y)*uTexel,0.).rgb,vec3(30.)); if(uFirst>.5){ float l = max(c.r,max(c.g,c.b)), k = clamp(l-.75,0.,.9); k = k*k/1.8; c *= max(k,l-1.2)/max(l,1e-4); } return c; }
  vec3 K(vec3 c){ return uFirst>.5 ? c/(1.+max(c.r,max(c.g,c.b))*.35) : c; }
  void main(){ vec3 e = S(0.,0.), a = S(-2.,2.), b = S(0.,2.), c = S(2.,2.), d = S(-2.,0.), f = S(2.,0.), g = S(-2.,-2.), h = S(0.,-2.), i = S(2.,-2.), j = S(-1.,1.), k = S(1.,1.), l = S(-1.,-1.), m = S(1.,-1.);
    vec3 o = K((j+k+l+m)*.25)*.5+(K((a+b+d+e)*.25)+K((b+c+e+f)*.25)+K((d+e+g+h)*.25)+K((e+f+h+i)*.25))*.125; gl_FragColor = vec4(max(o,0.),1.); }`;
const UP = `uniform sampler2D tMap, tBase; uniform vec2 uTexel; uniform float uMix; varying vec2 vUv;
  void main(){ vec2 t = uTexel; vec3 o = texture2D(tMap,vUv).rgb*4.; o += (texture2D(tMap,vUv+vec2(t.x,0.)).rgb+texture2D(tMap,vUv-vec2(t.x,0.)).rgb+texture2D(tMap,vUv+vec2(0.,t.y)).rgb+texture2D(tMap,vUv-vec2(0.,t.y)).rgb)*2.; o += texture2D(tMap,vUv+t).rgb+texture2D(tMap,vUv-t).rgb+texture2D(tMap,vUv+vec2(t.x,-t.y)).rgb+texture2D(tMap,vUv+vec2(-t.x,t.y)).rgb; gl_FragColor = vec4(texture2D(tBase,vUv).rgb+o/16.*uMix,1.); }`;
const LEVELS = 6;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    const rt = (type, samples = 0) => new THREE.WebGLRenderTarget(4, 4, { type, samples, depthBuffer: samples > 0 });
    const half = THREE.HalfFloatType;
    // Deux images par vue : la précédente alimente les reflets de la suivante.
    this.pairs = [0, 1].map(() => [0, 1].map(() => { const t = rt(half, 2); t.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); return t; }));
    this.scene = this.pairs[0][0]; this.turn = [0, 0]; this.fresh = [0, 0];
    this.ao = [rt(half), rt(half)];
    this.down = Array.from({ length: LEVELS }, () => rt(half)); this.up = Array.from({ length: LEVELS - 1 }, () => rt(half));
    this.air = [rt(half), rt(half)];
    this.ldr = rt(THREE.UnsignedByteType);
    this.quad = new FullScreenQuad();
    this.v3 = new THREE.Vector3();

    // Occlusion ambiante à l'écran : la profondeur révèle creux, contacts et dessous de caisse.
    this.occlusion = pass({ tDepth: null, uTexel: new THREE.Vector2(), uTan: new THREE.Vector2(), uClip: new THREE.Vector2(), uPixels: 1 }, `uniform sampler2D tDepth; uniform vec2 uTexel, uTan, uClip; uniform float uPixels; varying vec2 vUv;
      float Z(vec2 u){ float d = textureLod(tDepth,u,0.).r; return uClip.x*uClip.y/(uClip.y-(uClip.y-uClip.x)*d); }
      vec3 P(vec2 u){ float z = Z(u); return vec3((u*2.-1.)*uTan*z, -z); }
      void main(){
        vec3 c = P(vUv); float z = -c.z; if(z>90.){ gl_FragColor = vec4(1.,z,0.,1.); return; }
        vec2 e = uTexel*1.5;
        vec3 r = P(vUv+vec2(e.x,0.))-c, l = c-P(vUv-vec2(e.x,0.)), t = P(vUv+vec2(0.,e.y))-c, b = c-P(vUv-vec2(0.,e.y));
        vec3 n = normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(t.z)<abs(b.z)?t:b));
        bool cab = z<1.5; float R = cab ? .13 : .85, px = clamp(R*uPixels/z, 3., 70.), a = 6.283*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), s = 0.;
        for(int i=0;i<10;i++){ float k = (float(i)+.5)/10., g = a+float(i)*2.399963;
          vec3 v = P(vUv+vec2(cos(g),sin(g))*sqrt(k)*px*uTexel)-c; float d2 = dot(v,v);
          s += max(0.,dot(v,n)-(cab ? .0025 : .02+z*.0022))/(d2+(cab ? .0014 : .06))*max(0.,1.-d2/(R*R)); }
        gl_FragColor = vec4(clamp(1.-s*(cab ? .017 : .1785),0.,1.), z, 0., 1.); }`);
    this.aoBlur = pass({ tMap: null, uDir: new THREE.Vector2() }, `uniform sampler2D tMap; uniform vec2 uDir; varying vec2 vUv;
      void main(){ vec2 c = texture2D(tMap,vUv).rg; float s = c.r, w = 1.;
        for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 q = textureLod(tMap,vUv+uDir*float(i),0.).rg; float k = exp(-abs(q.g-c.g)*(c.g<1.5?40.:3.))*(1.-abs(float(i))*.18); s += q.r*k; w += k; }
        gl_FragColor = vec4(s/w, c.g, 0., 1.); }`);
    this.downs = pass({ tMap: null, uTexel: new THREE.Vector2(), uFirst: 0 }, DOWN);
    this.ups = pass({ tMap: null, tBase: null, uTexel: new THREE.Vector2(), uMix: 1 }, UP);
    // Faisceaux dans l'air : lumière diffusée le long du regard, échantillonnée à angles égaux depuis chaque source.
    const list = (n) => Array.from({ length: n }, () => new THREE.Vector4());
    this.volume = pass({ tDepth: null, uTan: new THREE.Vector2(), uClip: new THREE.Vector2(), uPos: list(BEAMS), uDirs: list(BEAMS), uCol: list(BEAMS) }, `uniform sampler2D tDepth; uniform vec2 uTan, uClip; uniform vec4 uPos[${BEAMS}], uDirs[${BEAMS}], uCol[${BEAMS}]; varying vec2 vUv;
      void main(){ float d = textureLod(tDepth,vUv,0.).r, z = uClip.x*uClip.y/(uClip.y-(uClip.y-uClip.x)*d); vec3 v = vec3((vUv*2.-1.)*uTan,-1.); float len = length(v), far_ = min(z*len,140.); v /= len; vec3 sum = vec3(0.); float j = fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        for(int i=0;i<${BEAMS};i++){ float R = uPos[i].w; if(R<=0.) continue; vec3 p = uPos[i].xyz; float m = dot(p,v), D2 = dot(p,p)-m*m; if(D2>R*R) continue; float h = sqrt(R*R-D2), a = max(0.,m-h), b = min(far_,m+h); if(b<=a) continue; float D = sqrt(D2+.02), ta = atan((a-m)/D), tb = atan((b-m)/D), acc = 0.;
          for(int k=0;k<7;k++){ float t = m+D*tan(mix(ta,tb,(float(k)+j)/7.)); vec3 q = v*t-p; float r = length(q); vec3 l = q/max(r,1e-3); float c = dot(l,uDirs[i].xyz), cone = smoothstep(uDirs[i].w,mix(uDirs[i].w,1.,.55),c), ph = .35+1.9*pow(max(0.,-dot(l,v)),5.)+.35*pow(max(0.,dot(l,v)),3.); acc += cone*ph*pow(1.-min(1.,r/R),1.5); }
          sum += uCol[i].rgb*acc/7.*(tb-ta)/D; }
        gl_FragColor = vec4(min(sum,vec3(6.)),1.); }`);
    this.blur = pass({ tMap: null, uDir: new THREE.Vector2() }, BLUR);
    this.grade = pass({
      tMap: null, tBloom: null, tWide: null, tAir: null, uAir: 0, uFlare: 0, uBloom: 0.5, tDepth: null, tGlass: null, uVeil: new THREE.Color(), uGleam: new THREE.Color(), uNear: new THREE.Vector2(0.1, 1000), uInside: 0, tAO: null, uAO: 0, uBlur: 0, uExposure: 1, uSun: new THREE.Vector3(), uSunColor: new THREE.Color(),
    }, `uniform sampler2D tMap, tBloom, tWide, tAir, tAO, tDepth; uniform float uAir, uFlare, uBloom; uniform vec2 uNear; uniform float uInside; uniform sampler2D tGlass; uniform vec3 uVeil, uGleam;
      float dist(vec2 u){ float d = textureLod(tDepth,u,0.).r; return uNear.x*uNear.y/(uNear.y-(uNear.y-uNear.x)*d); } uniform float uAO, uBlur, uExposure; uniform vec3 uSun, uSunColor; varying vec2 vUv;
      vec3 aces(vec3 c){ c *= uExposure/.6;
        c = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c;
        vec3 a = c*(c+.0245786)-.000090537, b = c*(.983729*c+.432951)+.238081;
        return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.); }
      void main(){
        vec2 dir = vUv-vec2(.5,.45); float d = length(dir), s = uBlur*smoothstep(.16,.75,d);
        float j = fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        // Légère frange colorée au bord, comme un objectif.
        vec2 ca = dir*d*d*.006;
        vec3 c = vec3(0.);
        // En vue cockpit, l'habitacle reste net et ne bave pas sur la route ; il est à peine flou tout près de l'œil.
        if(uInside>.5){ float z = dist(vUv);
          if(z<1.7){ float b = (1.-smoothstep(.2,.46,z))*.0035; c = texture2D(tMap,vUv).rgb*2.; for(int i=0;i<6;i++){ float a = float(i)*1.047+j; c += texture2D(tMap,vUv+vec2(cos(a),sin(a)*1.6)*b).rgb; } c /= 8.; }
          else { vec4 g = texture2D(tGlass,vUv); vec2 lens = vUv+g.xy; if(dist(lens)<1.7) lens = vUv; float W = 0.; for(int i=0;i<8;i++){ vec2 p = lens-dir*s*(float(i)+j)/8.; float k = i==0?1.:step(1.7,dist(p)); c += texture2D(tMap,p).rgb*k; W += k; } c /= W; c = mix(c, uVeil, g.b)+uGleam*g.a; }
        } else {
        for(int i=0;i<8;i++){ vec2 p = vUv-dir*s*(float(i)+j)/8.; vec3 t = texture2D(tMap,p).rgb; if(i==0) t.r = texture2D(tMap,p+ca).r; if(i==1) t.b = texture2D(tMap,p-ca).b; c += t; }
        c /= 8.; }
        if(uAO>0.){ vec2 o = texture2D(tAO,vUv).rg; float k = mix(1.,o.r,uAO*(1.-smoothstep(45.,90.,o.g))); c *= mix(vec3(k), vec3(1.), .12*(1.-k)*c); }
        if(uAir>0.) c += texture2D(tAir,vUv).rgb*uAir;
        c += texture2D(tBloom,vUv).rgb*uBloom;
        // Reflets internes de l'objectif : fantômes discrets, opposés aux sources vives, et traînée horizontale fine.
        if(uFlare>0.){ vec2 q = vec2(.5)-vUv; vec3 f = vec3(0.); for(int i=0;i<3;i++){ float k = i==0?.55:i==1?1.35:1.9; vec2 p = vec2(.5)+q*k; float w = 1.-smoothstep(.2,.6,length(p-.5)); f += texture2D(tWide,p).rgb*w*(i==0?vec3(.5,.7,1.):i==1?vec3(1.,.75,.5):vec3(.55,1.,.8)); } vec3 an = vec3(0.); for(int i=-3;i<=3;i++) an += texture2D(tWide,vUv+vec2(float(i)*.035,0.)).rgb*(1.-abs(float(i))*.25); c += (f*.035+an*vec3(.018,.024,.036))*uFlare; }
        // Rayons du soleil : le halo est étiré vers le soleil, les arbres le découpent.
        if(uSun.z>0.){ vec2 q = (uSun.xy-vUv)/12.; vec3 r = vec3(0.); float w = 1.;
          for(int i=0;i<12;i++){ r += texture2D(tWide,vUv+q*float(i)).rgb*w; w *= .93; }
          c += r/12.*uSunColor*uSun.z; }
        c = aces(c);
        c = pow(c,vec3(1./2.2));
        // Contraste doux, ombres froides, lumières chaudes.
        float l = dot(c,vec3(.3,.59,.11));
        c = mix(c, c*c*(3.-2.*c), .42);
        // Verts ramenés vers l'olive et saturation contenue, comme une prise de vue réelle.
        float green = max(0., c.g-max(c.r,c.b)); c += green*vec3(.34,-.16,.05);
        c = mix(vec3(l), c, .93)+mix(vec3(-.008,0.,.014), vec3(.012,.004,-.012), smoothstep(.15,.85,l));
        c *= 1.-.26*smoothstep(.42,.95,d);
        c += (j-.5)/255.;
        gl_FragColor = vec4(c,1.);
      }`);
    // Agrandissement bicubique puis netteté adaptative au contraste, bornée par le voisinage (pas de liserés).
    this.glass = rt(half);
    this.upscale = pass({ tMap: null, uSize: new THREE.Vector2(), uSharp: 0.5 }, `uniform sampler2D tMap; uniform vec2 uSize; uniform float uSharp; varying vec2 vUv;
      vec3 cubic(vec2 uv){ vec2 p = uv*uSize, t1 = floor(p-.5)+.5, f = p-t1;
        vec2 w0 = f*(-.5+f*(1.-.5*f)), w1 = 1.+f*f*(-2.5+1.5*f), w2 = f*(.5+f*(2.-1.5*f)), w3 = f*f*(-.5+.5*f);
        vec2 w12 = w1+w2, a = (t1-1.)/uSize, b = (t1+w2/w12)/uSize, c = (t1+2.)/uSize;
        vec4 r = vec4(0.);
        r += vec4(texture2D(tMap,vec2(b.x,a.y)).rgb,1.)*w12.x*w0.y; r += vec4(texture2D(tMap,vec2(a.x,b.y)).rgb,1.)*w0.x*w12.y;
        r += vec4(texture2D(tMap,b).rgb,1.)*w12.x*w12.y; r += vec4(texture2D(tMap,vec2(c.x,b.y)).rgb,1.)*w3.x*w12.y;
        r += vec4(texture2D(tMap,vec2(b.x,c.y)).rgb,1.)*w12.x*w3.y; return r.rgb/r.a; }
      void main(){ vec2 t = 1./uSize; vec3 c = cubic(vUv);
        vec3 n = texture2D(tMap,vUv+vec2(0.,t.y)).rgb, s = texture2D(tMap,vUv-vec2(0.,t.y)).rgb, e = texture2D(tMap,vUv+vec2(t.x,0.)).rgb, w = texture2D(tMap,vUv-vec2(t.x,0.)).rgb;
        // Adoucit les contours crantés dans le sens de l'arête (façon FXAA).
        const vec3 L = vec3(.3,.59,.11); float ln = dot(n,L), ls = dot(s,L), le = dot(e,L), lw = dot(w,L);
        vec2 g = vec2(ln-ls, lw-le); float edge = length(g);
        if(edge>.06){ vec2 o = g/max(abs(g.x),abs(g.y)); o = vec2(o.x,o.y)*t;
          vec3 al = (texture2D(tMap,vUv+o*.5).rgb+texture2D(tMap,vUv-o*.5).rgb)*.35+(texture2D(tMap,vUv+o*1.4).rgb+texture2D(tMap,vUv-o*1.4).rgb)*.15;
          c = mix(c, al, smoothstep(.06,.25,edge)*.85); }
        vec3 lo = min(c,min(min(n,s),min(e,w))), hi = max(c,max(max(n,s),max(e,w)));
        vec3 amp = sqrt(clamp(min(lo,1.-hi)/max(hi,.001),0.,1.));
        vec3 k = -amp*mix(.08,.2,uSharp)*(1.-.8*smoothstep(.06,.25,edge));
        gl_FragColor = vec4(clamp((c+(n+s+e+w)*k)/(1.+4.*k), lo, hi),1.); }`);
  }

  // w, h : taille interne de rendu en pixels.
  setSize(w, h, samples, views = 1) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    for (const [v, pair] of this.pairs.entries()) for (const t of pair) { const [a, b] = v < views ? [w, h] : [4, 4]; if (t.samples !== samples) { t.samples = samples; t.dispose(); } t.setSize(a, b); }
    this.fresh = [0, 0]; this.ldr.setSize(w, h); this.wantGlass = [w, h];
    for (const t of this.ao) t.setSize(w >> 1 || 1, h >> 1 || 1);
    this.down.forEach((t, i) => t.setSize(w >> (i + 1) || 1, h >> (i + 1) || 1)); this.up.forEach((t, i) => t.setSize(w >> (i + 1) || 1, h >> (i + 1) || 1));
    for (const t of this.air) t.setSize(w >> 2 || 1, h >> 2 || 1);
    this.upscale.uniforms.uSize.value.set(w, h);
  }

  draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  blurInto(source, [a, b], spread) {
    const u = this.blur.uniforms;
    u.tMap.value = source.texture; u.uDir.value.set(spread / a.width, 0); this.draw(this.blur, a);
    u.tMap.value = a.texture; u.uDir.value.set(0, spread / a.height); this.draw(this.blur, b);
  }

  // `screen()` règle la zone de l'écran juste avant la dernière passe.
  render(scene, camera, { blur, exposure, sunDir, sunColor, rays, ao, inside, glass, veil, gleam, view = 0, reflect = false, carReflect = false, beams = null, flare = 0, bloom = 0.5 }, screen) {
    const r = this.renderer, g = this.grade.uniforms;
    const pair = this.pairs[view], past = pair[this.turn[view]]; this.turn[view] ^= 1; this.scene = pair[this.turn[view]];
    // Après un changement de taille, l'ancienne image n'existe pas encore : la lire créerait une texture au mauvais format.
    ssr.tPrev.value = this.fresh[view] === 2 ? past.texture : null; ssr.tPrevDepth.value = this.fresh[view] === 2 ? past.depthTexture : null; ssr.uSSR.value = reflect && this.fresh[view] === 2 ? 1 : 0; ssr.uCarSSR.value = carReflect && this.fresh[view] === 2 ? 1 : 0; ssr.uInside.value = inside ? 1 : 0; ssr.uPrevVP.value.copy((this.past ??= [new THREE.Matrix4(), new THREE.Matrix4()])[view]); ssr.uPrevClip.value.set(camera.near, camera.far);
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    this.past[view].multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.fresh[view] = Math.min(2, (this.fresh[view] || 0) + 1);
    if (ao) {
      const o = this.occlusion.uniforms, t = Math.tan((camera.fov * Math.PI) / 360), [a, b] = this.ao;
      o.tDepth.value = this.scene.depthTexture; o.uTexel.value.set(1 / a.width, 1 / a.height);
      o.uTan.value.set(t * camera.aspect, t); o.uClip.value.set(camera.near, camera.far); o.uPixels.value = a.height / (2 * t);
      this.draw(this.occlusion, a);
      const u = this.aoBlur.uniforms;
      u.tMap.value = a.texture; u.uDir.value.set(1 / a.width, 0); this.draw(this.aoBlur, b);
      u.tMap.value = b.texture; u.uDir.value.set(0, 1 / a.height); this.draw(this.aoBlur, a);
      g.tAO.value = a.texture;
    }
    g.uAO.value = ao; g.tDepth.value = this.scene.depthTexture; g.uNear.value.set(camera.near, camera.far); g.uInside.value = inside ? 1 : 0;
    if (inside && glass) {
      const u = glass.material.uniforms, [w, h] = this.wantGlass;
      if (this.glass.width !== w || this.glass.height !== h) this.glass.setSize(w, h);
      u.tDepth.value = this.scene.depthTexture; u.uClip.value.set(camera.near, camera.far); u.uSize.value.set(w, h);
      r.setRenderTarget(this.glass); r.setClearColor(0x000000, 0); r.clear(); const auto = r.autoClear; r.autoClear = false; r.render(glass, camera); r.autoClear = auto;
      g.tGlass.value = this.glass.texture; g.uVeil.value.copy(veil); g.uGleam.value.copy(gleam);
    }
    // Bloom : réductions successives puis remontée additive, halo continu de quelques pixels à tout l'écran.
    let from = this.scene;
    this.down.forEach((t, i) => { const u = this.downs.uniforms; u.tMap.value = from.texture; u.uTexel.value.set(1 / from.width, 1 / from.height); u.uFirst.value = i ? 0 : 1; this.draw(this.downs, t); from = t; });
    for (let i = LEVELS - 2; i >= 0; i--) { const u = this.ups.uniforms; u.tMap.value = from.texture; u.tBase.value = this.down[i].texture; u.uTexel.value.set(1 / from.width, 1 / from.height); u.uMix.value = 0.82; this.draw(this.ups, this.up[i]); from = this.up[i]; }
    g.tBloom.value = from.texture; g.tWide.value = this.up[2].texture; g.uBloom.value = bloom; g.uFlare.value = flare;
    g.uAir.value = beams ? 1 : 0;
    if (beams) {
      const u = this.volume.uniforms, t = Math.tan((camera.fov * Math.PI) / 360), v = this.v3;
      u.tDepth.value = this.scene.depthTexture; u.uTan.value.set(t * camera.aspect, t); u.uClip.value.set(camera.near, camera.far);
      beams.forEach((b, i) => { v.copy(b.p).applyMatrix4(camera.matrixWorldInverse); u.uPos.value[i].set(v.x, v.y, v.z, b.range); v.copy(b.d).transformDirection(camera.matrixWorldInverse); u.uDirs.value[i].set(v.x, v.y, v.z, b.cos); u.uCol.value[i].set(b.c.x, b.c.y, b.c.z, 0); });
      this.draw(this.volume, this.air[0]); this.blurInto(this.air[0], [this.air[1], this.air[0]], 1); g.tAir.value = this.air[0].texture;
    }
    const s = this.v3.copy(sunDir).multiplyScalar(500).add(camera.position).project(camera);
    const inView = s.z < 1 ? 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(s.x), Math.abs(s.y)), 0.9, 1.7) : 0;
    g.uSun.value.set(s.x / 2 + 0.5, s.y / 2 + 0.5, inView * rays);
    g.uSunColor.value.set(sunColor);
    g.tMap.value = this.scene.texture; 
    g.uBlur.value = blur; g.uExposure.value = exposure;
    this.draw(this.grade, this.ldr);
    r.setRenderTarget(null);
    screen();
    this.upscale.uniforms.tMap.value = this.ldr.texture;
    this.draw(this.upscale, null);
  }

  dispose() {
    for (const t of [this.scene, this.ldr, this.glass, ...this.pairs.flat(), ...this.ao, ...this.down, ...this.up, ...this.air]) t.dispose();
    for (const m of [this.occlusion, this.aoBlur, this.downs, this.ups, this.volume, this.blur, this.grade, this.upscale]) m.dispose();
    this.quad.dispose();
  }
}
