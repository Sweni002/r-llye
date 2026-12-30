import * as THREE from 'three';

// Poussière : particules additionnées par toutes les voitures.
export class Dust {
  constructor(color, max = 800) {
    this.max = max; this.next = 0;
    this.data = Array.from({ length: max }, () => ({ life: 0, x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, size: 1, dur: 1, a: 0 }));
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.info = new THREE.BufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('info', this.info);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 500 }, uColor: { value: new THREE.Color(color) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color('#fff') }, uTail: { value: new THREE.Vector4() }, uHead: { value: new THREE.Vector4() } },
      vertexShader: `attribute vec2 info; uniform float uScale; varying vec3 vV; varying float vA; varying float vSeed;
        void main(){ vSeed = float(gl_VertexID); vec4 mv = modelViewMatrix*vec4(position,1.); vV = mv.xyz; vA = info.y * smoothstep(1.,4.,-mv.z);
        gl_Position = projectionMatrix*mv;
        // Avance la profondeur : le nuage n'est plus coupé net par le sol.
        vec4 near = projectionMatrix*(mv+vec4(0.,0.,min(info.x*1.4,-mv.z*.5),0.)); gl_Position.z = near.z/near.w*gl_Position.w;
        gl_PointSize = min(info.x*uScale/max(-mv.z,.5), 420.); }`,
      // Volume simulé : chaque bouffée est éclairée comme une boule bosselée.
      fragmentShader: `uniform vec3 uColor, uSun, uSunColor; uniform vec4 uTail, uHead; varying vec3 vV; varying float vA; varying float vSeed;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y); }
        void main(){ vec2 p = (gl_PointCoord-.5)*vec2(2.,-2.); float r = dot(p,p); if(r>1.||vA<.004) discard;
        vec2 q = p*1.7+vSeed*7.31; float k = n(q)*.6+n(q*2.3)*.4;
        float a = vA*smoothstep(1.,.15,r)*smoothstep(.12,.68,k+.32*(1.-r)); if(a<.004) discard;
        vec3 nor = normalize(vec3(p+(k-.5)*.9, sqrt(1.-r)+.15));
        float l = .5+.5*dot(nor,uSun);
        vec3 t = vV-uTail.xyz, h2 = vV-uHead.xyz; gl_FragColor = vec4(uColor*(.3+.62*l*uSunColor+vec3(1.,.07,.02)*uTail.w/(1.+dot(t,t)*.7)+vec3(.9,.95,1.)*uHead.w/(1.+dot(h2,h2)*.12)), a); }`,
    });
    this.mesh = new THREE.Points(g, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }

  emit(x, y, z, vx, vz, power) {
    const p = this.data[this.next]; this.next = (this.next + 1) % this.max;
    const r = Math.random;
    Object.assign(p, {
      life: 1, dur: 0.7 + r() * 1.1, x: x + (r() - 0.5) * 0.5, y: y + 0.12, z: z + (r() - 0.5) * 0.5,
      vx: vx + (r() - 0.5) * 2, vy: 0.4 + r() * 1.3, vz: vz + (r() - 0.5) * 2, size: (0.5 + r() * 0.6) * (this.fine ? 0.6 : 1), a: (0.12 + power * 0.3) * (this.fine ? 0.42 : 1),
    });
  }

  clear() { for (const p of this.data) { p.life = 0; p.y = -99; } }

  update(dt) {
    this.data.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt / p.dur;
        const k = Math.exp(-dt * 1.8);
        p.vx *= k; p.vz *= k; p.vy *= k;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += dt * 2.4;
      }
      this.pos.setXYZ(i, p.x, p.y, p.z);
      this.info.setXY(i, p.size, p.life > 0 ? p.a * Math.min(1, p.life * 1.4) : 0);
    });
    this.pos.needsUpdate = this.info.needsUpdate = true;
  }
}

// Traces de pneus : ruban circulaire de quadrilatères posés sur la piste.
export class Tracks {
  constructor(track, max = 2000) {
    this.track = track; this.max = max; this.next = 0; this.last = [];
    const idx = [];
    for (let i = 0; i < max; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(max * 16), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('color', this.col); g.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), soft = !track.map.road.lines, snow = !!track.map.snow;
    // Sillon : fond tassé avec l'empreinte des pavés du pneu, bourrelets clairs rejetés sur les côtés.
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vS; varying vec3 vT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = mod(float(gl_VertexID),2.)*2.-1.; vT = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vS; varying vec3 vT; float th(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }').replace('#include <color_fragment>', `#include <color_fragment>
        { float e = abs(vS), n = th(floor(vT.xz*38.)), tread = step(.38,fract((vT.x+vT.z)*7.+e*.6))*step(.12,fract(e*2.6+.1)); float near_ = 1.-smoothstep(9.,26.,length(vT-cameraPosition));
          diffuseColor.rgb *= 1.-.3*tread*near_; diffuseColor.a *= .72+.4*n; ${soft ? `float rim = smoothstep(.62,.8,e)*(1.-smoothstep(.9,1.,e+n*.12)); diffuseColor.rgb = mix(diffuseColor.rgb, ${snow ? 'vec3(.78,.83,.9)' : 'diffuseColor.rgb*2.6'}, rim); float wall = smoothstep(.45,.6,e)*(1.-smoothstep(.6,.72,e)); diffuseColor.rgb *= 1.-.4*wall; diffuseColor.a *= 1.-smoothstep(.92,1.,e);` : 'diffuseColor.a *= 1.-smoothstep(.7,1.,e);'} }`);
    };
    mat.customProgramCacheKey = () => `traces-${soft}-${snow}`;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -1;
  }

  lift(w) { this.last[w] = null; }

  add(w, x, z, alpha) {
    const l = this.last[w];
    if (!l) { this.last[w] = { x, z, alpha: 0 }; return; }
    const dx = x - l.x, dz = z - l.z, d = Math.hypot(dx, dz);
    if (d < 0.45) return;
    const wide = this.track.map.snow ? 0.21 : this.track.map.road.lines ? 0.125 : 0.17, nx = (dz / d) * wide, nz = (-dx / d) * wide, i = this.next * 4;
    const from = l.nx === undefined ? { nx, nz } : l;
    const set = (k, px, pz, a) => {
      this.pos.setXYZ(i + k, px, this.track.base(px, pz) + 0.012, pz);
      this.col.setXYZW(i + k, ...(this.track.map.skid ?? [0.17, 0.145, 0.11]), a);
    };
    set(0, l.x + from.nx, l.z + from.nz, l.alpha); set(1, l.x - from.nx, l.z - from.nz, l.alpha);
    set(2, x + nx, z + nz, alpha); set(3, x - nx, z - nz, alpha);
    this.pos.needsUpdate = this.col.needsUpdate = true;
    this.next = (this.next + 1) % this.max;
    this.last[w] = { x, z, alpha, nx, nz };
  }

  clear() { this.col.array.fill(0); this.col.needsUpdate = true; this.last = []; }
}

// Chute de neige : un cube de flocons qui se replie autour de la caméra (calculé sur le GPU).
export function createSnowfall(count = 3500) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(count * 3);
  for (let i = 0; i < p.length; i++) p[i] = Math.random();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uScale: { value: 500 } },
    vertexShader: `uniform float uTime, uScale; varying float vA;
      void main(){ vec3 box = vec3(44.,24.,44.); vec3 w = position*box;
      w += vec3(sin(uTime*.7+position.y*20.)*.8+uTime*1.4, -uTime*(2.6+position.x*1.6), cos(uTime*.6+position.x*20.)*.8);
      w = mod(w-cameraPosition, box)-box*.5+cameraPosition;
      vec4 mv = viewMatrix*vec4(w,1.); gl_Position = projectionMatrix*mv;
      vA = .85*smoothstep(.6,2.5,-mv.z)*(1.-smoothstep(14.,22.,-mv.z));
      gl_PointSize = clamp((.035+.035*position.z)*uScale/max(-mv.z,.5), 1.2, 14.); }`,
    fragmentShader: 'varying float vA; void main(){ float d = 1.-smoothstep(.15,.5,length(gl_PointCoord-.5)); gl_FragColor = vec4(vec3(.97,.98,1.), d*vA); }',
  }));
  m.frustumCulled = false; m.renderOrder = 6;
  return m;
}

// Cailloux (ou mottes de neige) en volume, projetés par les roues.
export class Debris {
  constructor(color, max = 180) {
    this.max = max; this.next = 0;
    this.items = Array.from({ length: max }, () => ({ life: 0 }));
    const g = new THREE.DodecahedronGeometry(1, 0);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color, flatShading: true }), max);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.o = new THREE.Object3D();
  }

  emit(x, y, z, vx, vz) {
    const r = Math.random, p = this.items[this.next]; this.next = (this.next + 1) % this.max;
    Object.assign(p, { life: 1.3, x, y: y + 0.06, z, vx: vx + (r() - 0.5) * 3, vy: 1.5 + r() * 3.2, vz: vz + (r() - 0.5) * 3, s: 0.012 + r() * r() * 0.045, a: r() * 6, w: 6 + r() * 14, floor: y });
  }

  clear() { for (const p of this.items) p.life = 0; }

  update(dt) {
    const { o } = this;
    this.items.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt; p.vy -= 9.8 * dt; p.a += p.w * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.floor + p.s && p.vy < 0) { p.y = p.floor + p.s; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; p.w *= 0.5; }
        o.position.set(p.x, p.y, p.z); o.rotation.set(p.a, p.a * 0.7, 0); o.scale.setScalar(p.s * Math.min(1, p.life * 4));
      } else { o.position.set(0, -99, 0); o.scale.setScalar(0); }
      o.updateMatrix(); this.mesh.setMatrixAt(i, o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Pluie : traits inclinés qui se replient autour de la caméra, comme la neige.
export function createRain(count = 2600) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(count * 6), end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const v = [Math.random(), Math.random(), Math.random()];
    p.set([...v, ...v], i * 6); end[i * 2 + 1] = 1;
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  const m = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uScale: { value: 1 } },
    vertexShader: `attribute float end; uniform float uTime; varying float vA;
      void main(){ vec3 box = vec3(30.,18.,30.); vec3 w = position*box+vec3(uTime*3., -uTime*(19.+position.x*5.), uTime);
      w = mod(w-cameraPosition, box)-box*.5+cameraPosition; w += end*vec3(-.09,.62,-.03);
      vec4 mv = viewMatrix*vec4(w,1.); gl_Position = projectionMatrix*mv;
      vA = .42*smoothstep(.8,3.,-mv.z)*(1.-smoothstep(9.,15.,-mv.z))*(1.-.6*end); }`,
    fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(.78,.84,.9,vA); }',
  }));
  m.frustumCulled = false; m.renderOrder = 6;
  return m;
}

// Particules fixes dans l'air, étirées par la vitesse de la caméra : elles filent autour de la voiture.
export function createStreaks(color, count = 700) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(count * 6), end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const v = [Math.random(), Math.random(), Math.random()];
    p.set([...v, ...v], i * 6); end[i * 2 + 1] = 1;
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  const m = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uVel: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: `attribute float end; uniform vec3 uVel; uniform float uAmount; varying float vA;
      void main(){ vec3 box = vec3(36.,9.,36.); vec3 w = position*box;
      w = mod(w-cameraPosition+vec3(0.,2.,0.), box)-box*.5+cameraPosition+vec3(0.,2.,0.); w += end*uVel*.028;
      vec4 mv = viewMatrix*vec4(w,1.); gl_Position = projectionMatrix*mv;
      vA = uAmount*(.35+.65*position.x)*smoothstep(1.2,4.,-mv.z)*(1.-smoothstep(11.,18.,-mv.z))*(1.-end*.8); }`,
    fragmentShader: 'uniform vec3 uColor; varying float vA; void main(){ gl_FragColor = vec4(uColor, vA); }',
  }));
  m.frustumCulled = false; m.renderOrder = 6;
  return m;
}

// Épaves : éclats de carrosserie, de verre ou de bois, et gerbes d'étincelles.
export class Wreckage {
  constructor(maxShards = 160, maxSparks = 220) {
    this.shards = Array.from({ length: maxShards }, () => ({ life: 0 })); this.sparks = Array.from({ length: maxSparks }, () => ({ life: 0 }));
    this.ns = 0; this.nk = 0; this.o = new THREE.Object3D(); this.c = new THREE.Color();
    this.mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1).scale(1, 0.16, 0.7), new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.25, side: THREE.DoubleSide }), maxShards);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    for (let i = 0; i < maxShards; i++) this.mesh.setColorAt(i, this.c.set('#fff'));
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(maxSparks * 6), 3); this.col = new THREE.BufferAttribute(new Float32Array(maxSparks * 6), 3);
    g.setAttribute('position', this.pos); g.setAttribute('color', this.col);
    // Couleur au-delà de 1 : les étincelles déclenchent le halo lumineux.
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.lines.frustumCulled = false; this.lines.renderOrder = 7;
  }

  burst(x, y, z, vx, vz, nx, nz, count, colors, size = 0.07) {
    const r = Math.random;
    for (let i = 0; i < count; i++) {
      const p = this.shards[this.ns], k = this.ns; this.ns = (this.ns + 1) % this.shards.length;
      Object.assign(p, { life: 4 + r() * 3, x, y: y + r() * 0.5, z, vx: vx * (0.2 + r() * 0.5) + nx * r() * 4 + (r() - 0.5) * 4, vy: 1.5 + r() * 4.5, vz: vz * (0.2 + r() * 0.5) + nz * r() * 4 + (r() - 0.5) * 4, s: size * (0.3 + r() * r() * 1.6), a: r() * 6, b: r() * 6, w: 8 + r() * 14, floor: y - 0.5 });
      this.mesh.setColorAt(k, this.c.set(colors[Math.floor(r() * colors.length)]));
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  spark(x, y, z, vx, vz, nx, nz, count) {
    const r = Math.random;
    for (let i = 0; i < count; i++) {
      const p = this.sparks[this.nk]; this.nk = (this.nk + 1) % this.sparks.length;
      Object.assign(p, { life: 1, dur: 0.25 + r() * 0.5, x, y: y + (r() - 0.5) * 0.2, z, vx: vx * (0.3 + r() * 0.6) + nx * (1 + r() * 4) + (r() - 0.5) * 5, vy: r() * 4.5, vz: vz * (0.3 + r() * 0.6) + nz * (1 + r() * 4) + (r() - 0.5) * 5, floor: y - 0.55 });
    }
  }

  clear() { for (const p of [...this.shards, ...this.sparks]) p.life = 0; }

  update(dt) {
    const { o } = this;
    this.shards.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt; p.vy -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += p.w * dt;
        if (p.y < p.floor + 0.01 && p.vy < 0) { p.y = p.floor + 0.01; p.vy *= -0.3; p.vx *= 0.55; p.vz *= 0.55; p.w *= 0.4; }
        o.position.set(p.x, p.y, p.z); o.rotation.set(p.a, p.b, p.a * 0.6); o.scale.setScalar(p.s * Math.min(1, p.life));
      } else { o.position.set(0, -99, 0); o.scale.setScalar(0); }
      o.updateMatrix(); this.mesh.setMatrixAt(i, o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.sparks.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt / p.dur; p.vy -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.floor) { p.y = p.floor; p.vy *= -0.45; }
      }
      const e = Math.max(0, p.life ?? 0), t = 0.022;
      this.pos.setXYZ(i * 2, p.x ?? 0, e ? p.y : -99, p.z ?? 0); this.pos.setXYZ(i * 2 + 1, (p.x ?? 0) - (p.vx ?? 0) * t, e ? p.y - p.vy * t : -99, (p.z ?? 0) - (p.vz ?? 0) * t);
      this.col.setXYZ(i * 2, 9 * e, 4.6 * e * e, 1.4 * e * e); this.col.setXYZ(i * 2 + 1, 2.5 * e, 0.8 * e, 0.1 * e);
    });
    this.pos.needsUpdate = this.col.needsUpdate = true;
  }
}
