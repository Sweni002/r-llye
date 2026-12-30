import * as THREE from 'three';

// Pare-brise : gouttes, neige, givre et saleté sont écrits dans une image à part (décalage xy, voile, reflet) ;
// la passe finale s'en sert pour déformer réellement l'image vue à travers le verre.
export function createWindscreen() {
  const material = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NoBlending,
    uniforms: { tDepth: { value: null }, uClip: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2() }, uTime: { value: 0 }, uSpeed: { value: 0 }, uFlow: { value: 0 }, uWet: { value: 0 }, uSnow: { value: 0 }, uDirt: { value: 0.3 }, uPhase: { value: 0 }, uOn: { value: 0 }, uCrack: { value: 0 }, uSunL: { value: new THREE.Vector3() }, uEye: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec2 vUv; varying vec3 vP; varying float vZ; void main(){ vUv = uv; vP = position; vec4 m = modelViewMatrix*vec4(position,1.); vZ = -m.z; gl_Position = projectionMatrix*m; }',
    fragmentShader: `uniform sampler2D tDepth; uniform vec2 uClip,uSize; uniform float uTime,uSpeed,uFlow,uWet,uSnow,uDirt,uPhase,uOn,uCrack; uniform vec3 uSunL,uEye; varying vec2 vUv; varying vec3 vP; varying float vZ;
      float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y); }
      // Temps écoulé (0 à 1 cycle) depuis le dernier passage du balai en ce point ; 1 hors de la zone balayée.
      float since(vec2 m, float px, out float zone){ vec2 d = m-vec2(px,.01); float r = length(d), q = (atan(-d.x,d.y)+1.42)/1.75; zone = smoothstep(.235,.243,r)*(1.-smoothstep(.592,.6,r))*smoothstep(-.012,.0,q)*(1.-smoothstep(1.,1.012,q)); float a = acos(clamp(1.-2.*q,-1.,1.)); return min(mod(uPhase-a,6.2832),mod(uPhase+a,6.2832))/6.2832; }
      vec3 drops(vec2 m, float size, float seed, float age, float run){
        m.y -= run; vec2 q = m/size, id = floor(q); float r = h(id+seed); if(r>.62) return vec3(0.);
        vec2 o = fract(q)-.5-(vec2(h(id+3.1+seed),h(id+8.7+seed))-.5)*.5; o.x += (n(q*2.7)-.5)*.12; float born = r/.62, R = (.1+.24*h(id+5.3))*smoothstep(born*.75,born*.75+.12,age); if(R<.02) return vec3(0.);
        float l = length(o*vec2(1.,.86)); float k = smoothstep(R,R*.8,l); return vec3(o/R, k); }
      void main(){
        float z = texture2D(tDepth,gl_FragCoord.xy/uSize).r; if(uClip.x*uClip.y/(uClip.y-(uClip.y-uClip.x)*z) < vZ-.012) discard;
        vec2 m = vec2(vP.x,(1.3-vP.y)/.37); m.y = (1.-m.y)*.778; float z1, z2, a1 = since(m,.26,z1), a2 = since(m,-.3,z2), swept = max(z1,z2), age = mix(1., min(z1>.5?a1:1., z2>.5?a2:1.), uOn*step(.5,swept));
        vec2 off = vec2(0.); float veil = 0., add = 0.;
        float edge = min(min(.725-abs(m.x), m.y), .778-m.y), film = n(m*vec2(4.,6.))*.5+n(m*vec2(27.,31.))*.3+n(m*190.)*.2;
        // Poussière : film irrégulier, plus épais là où les balais ne passent pas, traces d'arc au bord.
        float dust = uDirt*(.015+.1*film*film)*(1.-swept*.72); dust += uDirt*.1*(1.-smoothstep(0.,.1,edge))*film; float arcs = n(vec2(length(m-vec2(.26,.01))*170.,1.)); dust += swept*uDirt*.018*smoothstep(.55,.95,arcs); dust += step(.9885,h(floor(m*230.)))*.2*uDirt*(1.-swept*.75);
        veil = dust;
        if(uWet>0.){ float run = uFlow; vec3 d = drops(m,.021,1.,age,0.); off += d.xy*d.z*.022; float hi = d.z*smoothstep(.55,.0,length(d.xy-vec2(-.35,.4)));
          vec3 e = drops(m,.0105,7.,age,0.); if(d.z<.1){ off += e.xy*e.z*.013; hi += e.z*.5*smoothstep(.5,0.,length(e.xy-vec2(-.3,.4))); } vec3 f = drops(m*vec2(1.,.42),.034,13.,1.,run*.42); f.z *= 1.-swept*uOn*.85; off += f.xy*f.z*.03; hi += f.z*.4*smoothstep(.5,0.,length(f.xy-vec2(-.3,.4)));
          // Filets d'eau remontés par le vent, et film laissé juste derrière le balai.
          float tr = smoothstep(.72,.9,n(vec2(m.x*46.+n(m*9.)*1.6, m.y*3.-run*3.)))*(1.-swept*uOn*.8); off.x += (n(m*vec2(60.,8.))-.5)*tr*.02; float wet = swept*uOn*(1.-smoothstep(0.,.1,age)); off += (vec2(n(m*vec2(90.,24.)),n(m*vec2(24.,90.)))-.5)*wet*.007; add += hi*.16*uWet; veil += (d.z+f.z)*.02; }
        if(uSnow>0.){
          // Neige accumulée au bas et sur les côtés, bourrelets au bord de la zone balayée, flocons frais entre deux passages.
          float g = n(m*vec2(17.,21.))*.55+n(m*64.)*.3+n(m*210.)*.15; float bank = 1.-smoothstep(.0,.06+.05*g,m.y+(g-.5)*.05); bank = max(bank, (1.-smoothstep(.0,.05+.06*g,.725-abs(m.x)+(g-.5)*.05))*.95); bank = max(bank, 1.-smoothstep(.0,.02+.03*g,.778-m.y));
          float out_ = (1.-swept)*smoothstep(.5,.78,g+.16*(1.-smoothstep(0.,.3,edge))); vec3 s = drops(m,.0085,21.,age,0.); vec3 s2 = drops(m,.019,29.,age,0.); float fl = max(s.z*(.55+.45*n(m*500.)), s2.z*smoothstep(1.1,.2,length(s2.xy)+n(m*330.)*.5)*.9);
          float frost = (1.-smoothstep(0.,.15,edge))*smoothstep(.42,.8,n(m*vec2(48.,44.)+n(m*21.)*3.))*.5;
          float w = max(max(bank*(1.-.85*swept*uOn), out_*.85), max(fl*.75, frost*(1.-swept*.6))); veil = max(veil, w*uSnow); off += (vec2(n(m*140.),n(m*140.+9.))-.5)*.012*max(frost,fl)*uSnow; }
        if(uCrack>0.){ vec2 q = m-vec2(-.22,.36); float t = atan(q.y,q.x), r = length(q), ray = smoothstep(.0016,0.,abs(sin(t*5.5+n(q*24.)*1.3+n(vec2(t*3.,2.))*2.))*r*.18-.0002), ring = smoothstep(.0014,0.,abs(fract(r*11.+n(q*26.)*.5)-.5)/11.)*step(.45,n(q*17.)), k = max(ray,ring*.8)*smoothstep(uCrack*.5,uCrack*.2,r); veil = max(veil,k*.6); off += normalize(q+1e-4)*(n(vec2(t*4.,floor(r*11.)))-.5)*.014*smoothstep(uCrack*.4,0.,r); }
        // Reflet de la planche de bord dans le verre (loi de Fresnel), et poussière éclairée à contre-jour.
        vec3 N = vec3(0.,.8799,.4752), v = normalize(vP-uEye); float c = abs(dot(v,N)), F = .04+.96*pow(1.-c,5.); vec3 r = reflect(v,N); float t = (vP.y-.94)/max(.05,-r.y); vec2 q = (vP+r*t).xz; float lit = .55+.25*smoothstep(1.,.55,q.y); for(int i=0;i<3;i++){ vec2 o = vec2(i==0?.6:i==1?-.55:-.02, i==2?.76:.7); float e = length((q-o)*vec2(.8,1.6)); lit *= .35+.65*smoothstep(.058,.066,e); lit += .5*smoothstep(.005,0.,abs(e-.066)); } lit *= .82+.18*step(.008,abs(q.y-.62)); lit *= smoothstep(1.05,.97,q.y);
        add += F*lit*.11; float back = max(0.,dot(v,uSunL)); add += (pow(back,14.)*.16+pow(back,90.)*.4)*(.25+uDirt*film);
        gl_FragColor = vec4(off, clamp(veil,0.,.96), add); }`,
  });
  const g = new THREE.PlaneGeometry(1.44, 1, 1, 1), q = g.attributes.position; [[-0.72, 1.3, 0.3], [0.72, 1.3, 0.3], [-0.73, 0.93, 0.985], [0.73, 0.93, 0.985]].forEach((v, i) => q.setXYZ(i, ...v));
  const m = new THREE.Mesh(g, material); m.frustumCulled = false; m.visible = true;
  return m;
}

// Vitres latérales : teinte légère, reflet rasant et saleté au bord du joint.
export const sideGlass = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uSky: { value: new THREE.Color('#cfd8de') }, uDirt: { value: 0.3 }, uSnow: { value: 0 } },
  vertexShader: 'varying vec2 vUv; varying vec3 vV; varying vec3 vN; varying vec3 vP; void main(){ vUv = uv; vP = position; vec4 m = modelViewMatrix*vec4(position,1.); vV = -m.xyz; vN = normalMatrix*normal; gl_Position = projectionMatrix*m; }',
  fragmentShader: `uniform vec3 uSky; uniform float uDirt,uSnow; varying vec2 vUv; varying vec3 vV,vN,vP; float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y); }
    void main(){ float c = abs(dot(normalize(vV),normalize(vN))), F = .04+.96*pow(1.-c,5.), e = min(min(vUv.x,1.-vUv.x)*1.6,min(vUv.y,1.-vUv.y)); vec2 p = vP.zy; float f = n(p*22.)*.6+n(p*90.)*.4;
      float a = F*(.35+.3*smoothstep(.3,.7,n(p*vec2(3.,1.2)+4.)))+uDirt*.1*f+uDirt*.3*(1.-smoothstep(0.,.16,e))*f; vec3 col = uSky*.75; float s = uSnow*(1.-smoothstep(.02,.2,e+(f-.5)*.2)); col = mix(col, vec3(.8,.85,.92), s); a = max(a,s*.85); gl_FragColor = vec4(col, a); }`,
});
