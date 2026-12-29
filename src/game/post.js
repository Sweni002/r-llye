import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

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
export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    const rt = (type, samples = 0) => new THREE.WebGLRenderTarget(4, 4, { type, samples, depthBuffer: samples > 0 });
    const half = THREE.HalfFloatType;
    this.scene = rt(half, 2);
    this.scene.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.ao = [rt(half), rt(half)];
    this.near = [rt(half), rt(half)];
    this.wide = [rt(half), rt(half)];
    this.vast = [rt(half), rt(half)];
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
        float R = .85, px = clamp(R*uPixels/z, 3., 70.), a = 6.283*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), s = 0.;
        for(int i=0;i<10;i++){ float k = (float(i)+.5)/10., g = a+float(i)*2.399963;
          vec3 v = P(vUv+vec2(cos(g),sin(g))*sqrt(k)*px*uTexel)-c; float d2 = dot(v,v);
          s += max(0.,dot(v,n)-.02-z*.0022)/(d2+.06)*max(0.,1.-d2/(R*R)); }
        gl_FragColor = vec4(clamp(1.-s*.105*1.7,0.,1.), z, 0., 1.); }`);
    this.aoBlur = pass({ tMap: null, uDir: new THREE.Vector2() }, `uniform sampler2D tMap; uniform vec2 uDir; varying vec2 vUv;
      void main(){ vec2 c = texture2D(tMap,vUv).rg; float s = c.r, w = 1.;
        for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 q = textureLod(tMap,vUv+uDir*float(i),0.).rg; float k = exp(-abs(q.g-c.g)*3.)*(1.-abs(float(i))*.18); s += q.r*k; w += k; }
        gl_FragColor = vec4(s/w, c.g, 0., 1.); }`);
    this.bright = pass({ tMap: null, uTexel: new THREE.Vector2() }, `uniform sampler2D tMap; uniform vec2 uTexel; varying vec2 vUv;
      vec3 f(vec2 o){ vec3 c = min(texture2D(tMap,vUv+o*uTexel).rgb, vec3(14.)); float l = max(c.r,max(c.g,c.b)); return c*smoothstep(.95,1.8,l)/(1.+l*.12); }
      void main(){ gl_FragColor = vec4((f(vec2(1.,1.))+f(vec2(-1.,1.))+f(vec2(1.,-1.))+f(vec2(-1.,-1.)))*.25,1.); }`);
    this.blur = pass({ tMap: null, uDir: new THREE.Vector2() }, BLUR);
    this.grade = pass({
      tMap: null, tNear: null, tWide: null, tVast: null, tAO: null, uAO: 0, uBlur: 0, uExposure: 1, uSun: new THREE.Vector3(), uSunColor: new THREE.Color(),
    }, `uniform sampler2D tMap, tNear, tWide, tVast, tAO; uniform float uAO, uBlur, uExposure; uniform vec3 uSun, uSunColor; varying vec2 vUv;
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
        for(int i=0;i<8;i++){ vec2 p = vUv-dir*s*(float(i)+j)/8.; vec3 t = texture2D(tMap,p).rgb; if(i==0) t.r = texture2D(tMap,p+ca).r; if(i==1) t.b = texture2D(tMap,p-ca).b; c += t; }
        c /= 8.;
        if(uAO>0.){ vec2 o = texture2D(tAO,vUv).rg; float k = mix(1.,o.r,uAO*(1.-smoothstep(45.,90.,o.g))); c *= mix(vec3(k), vec3(1.), .12*(1.-k)*c); }
        c += texture2D(tNear,vUv).rgb*.62+texture2D(tWide,vUv).rgb*.42+texture2D(tVast,vUv).rgb*.3;
        // Rayons du soleil : le halo est étiré vers le soleil, les arbres le découpent.
        if(uSun.z>0.){ vec2 q = (uSun.xy-vUv)/12.; vec3 r = vec3(0.); float w = 1.;
          for(int i=0;i<12;i++){ r += texture2D(tWide,vUv+q*float(i)).rgb*w; w *= .93; }
          c += r/12.*uSunColor*uSun.z; }
        c = aces(c);
        c = pow(c,vec3(1./2.2));
        // Contraste doux, ombres froides, lumières chaudes.
        float l = dot(c,vec3(.3,.59,.11));
        c = mix(c, c*c*(3.-2.*c), .42);
        c = mix(vec3(l), c, 1.06)+mix(vec3(-.008,0.,.014), vec3(.012,.004,-.012), smoothstep(.15,.85,l));
        c *= 1.-.26*smoothstep(.42,.95,d);
        c += (j-.5)/255.;
        gl_FragColor = vec4(c,1.);
      }`);
    // Agrandissement bicubique puis netteté adaptative au contraste, bornée par le voisinage (pas de liserés).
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
  setSize(w, h, samples) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    if (this.scene.samples !== samples) { this.scene.samples = samples; this.scene.dispose(); }
    this.scene.setSize(w, h); this.ldr.setSize(w, h);
    for (const t of this.ao) t.setSize(w >> 1 || 1, h >> 1 || 1);
    for (const t of this.near) t.setSize(w >> 2 || 1, h >> 2 || 1);
    for (const t of this.vast) t.setSize(w >> 6 || 1, h >> 6 || 1);
    for (const t of this.wide) t.setSize(w >> 4 || 1, h >> 4 || 1);
    this.upscale.uniforms.uSize.value.set(w, h);
    this.bright.uniforms.uTexel.value.set(1 / w, 1 / h);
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
  render(scene, camera, { blur, exposure, sunDir, sunColor, rays, ao }, screen) {
    const r = this.renderer, g = this.grade.uniforms;
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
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
    g.uAO.value = ao;
    this.bright.uniforms.tMap.value = this.scene.texture;
    this.draw(this.bright, this.near[1]);
    this.blurInto(this.near[1], this.near, 1);
    this.blurInto(this.near[1], this.wide, 1.3);
    this.blurInto(this.wide[1], this.vast, 1.3);
    g.tVast.value = this.vast[1].texture;
    const s = this.v3.copy(sunDir).multiplyScalar(500).add(camera.position).project(camera);
    const inView = s.z < 1 ? 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(s.x), Math.abs(s.y)), 0.9, 1.7) : 0;
    g.uSun.value.set(s.x / 2 + 0.5, s.y / 2 + 0.5, inView * rays);
    g.uSunColor.value.set(sunColor);
    g.tMap.value = this.scene.texture; g.tNear.value = this.near[1].texture; g.tWide.value = this.wide[1].texture;
    g.uBlur.value = blur; g.uExposure.value = exposure;
    this.draw(this.grade, this.ldr);
    r.setRenderTarget(null);
    screen();
    this.upscale.uniforms.tMap.value = this.ldr.texture;
    this.draw(this.upscale, null);
  }

  dispose() {
    for (const t of [this.scene, this.ldr, ...this.ao, ...this.near, ...this.wide, ...this.vast]) t.dispose();
    for (const m of [this.occlusion, this.aoBlur, this.bright, this.blur, this.grade, this.upscale]) m.dispose();
    this.quad.dispose();
  }
}
