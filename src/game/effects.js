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
      uniforms: { uScale: { value: 500 }, uColor: { value: new THREE.Color(color) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color('#fff') } },
      vertexShader: `attribute vec2 info; uniform float uScale; varying float vA; varying float vSeed;
        void main(){ vSeed = float(gl_VertexID); vec4 mv = modelViewMatrix*vec4(position,1.); vA = info.y * smoothstep(1.,4.,-mv.z);
        gl_Position = projectionMatrix*mv;
        // Avance la profondeur : le nuage n'est plus coupé net par le sol.
        vec4 near = projectionMatrix*(mv+vec4(0.,0.,min(info.x*1.4,-mv.z*.5),0.)); gl_Position.z = near.z/near.w*gl_Position.w;
        gl_PointSize = min(info.x*uScale/max(-mv.z,.5), 420.); }`,
      // Volume simulé : chaque bouffée est éclairée comme une boule bosselée.
      fragmentShader: `uniform vec3 uColor, uSun, uSunColor; varying float vA; varying float vSeed;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y); }
        void main(){ vec2 p = (gl_PointCoord-.5)*vec2(2.,-2.); float r = dot(p,p); if(r>1.||vA<.004) discard;
        vec2 q = p*1.7+vSeed*7.31; float k = n(q)*.6+n(q*2.3)*.4;
        float a = vA*smoothstep(1.,.15,r)*smoothstep(.12,.68,k+.32*(1.-r)); if(a<.004) discard;
        vec3 nor = normalize(vec3(p+(k-.5)*.9, sqrt(1.-r)+.15));
        float l = .5+.5*dot(nor,uSun);
        gl_FragColor = vec4(uColor*(.3+.62*l*uSunColor), a); }`,
    });
    this.mesh = new THREE.Points(g, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }

  emit(x, y, z, vx, vz, power) {
    const p = this.data[this.next]; this.next = (this.next + 1) % this.max;
    const r = Math.random;
    Object.assign(p, {
      life: 1, dur: 0.7 + r() * 1.1, x: x + (r() - 0.5) * 0.5, y: y + 0.12, z: z + (r() - 0.5) * 0.5,
      vx: vx + (r() - 0.5) * 2, vy: 0.4 + r() * 1.3, vz: vz + (r() - 0.5) * 2, size: 0.5 + r() * 0.6, a: 0.12 + power * 0.3,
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
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -1;
  }

  lift(w) { this.last[w] = null; }

  add(w, x, z, alpha) {
    const l = this.last[w];
    if (!l) { this.last[w] = { x, z, alpha: 0 }; return; }
    const dx = x - l.x, dz = z - l.z, d = Math.hypot(dx, dz);
    if (d < 0.45) return;
    const nx = (dz / d) * 0.12, nz = (-dx / d) * 0.12, i = this.next * 4;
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
