import * as THREE from 'three';
import { createTrack } from './track.js';
import { getMap } from './maps.js';
import { LAPS, Race } from './race.js';
import { LIVERIES, createCar } from './carModel.js';
import { buildWorld, createCones } from './world.js';
import { Debris, Dust, Tracks, createRain, createSnowfall } from './effects.js';
import { Post } from './post.js';
import { Sound } from './audio.js';

// code clavier (position physique, donc ZQSD = KeyW/A/S/D) → [joueur, commande]
const P1 = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', Space: 'hand', KeyR: 'reset' };
const P2 = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'hand', NumpadEnter: 'hand', ControlRight: 'hand', Backspace: 'reset' };
// Résolution interne (fraction de l'écran) et lissage ; « auto » ajuste la résolution à la machine.
export const QUALITY = { auto: [null, 2], performance: [0.55, 0], equilibre: [0.75, 2], qualite: [1, 4] };
const lerp = (a, b, t) => a + (b - a) * t;
const newInput = () => ({ up: false, down: false, left: false, right: false, hand: false });

// phase : menu → countdown → race → finished ; `paused` et `loading` se superposent.
export class Game {
  constructor(container, onState, mapId) {
    this.container = container;
    this.onState = onState;
    this.phase = 'menu';
    this.paused = false;
    this.humans = 1;
    this.inputs = [newInput(), newInput()];
    this.held = new Set();
    this.sound = new Sound();

    this.renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', antialias: false });
    this.renderer.shadowMap.enabled = true;
    container.appendChild(this.renderer.domElement);
    this.models = LIVERIES.map((_, i) => createCar(i));
    this.views = [0, 1].map((i) => ({ car: i, cam: new THREE.PerspectiveCamera(60, 1, 0.4, 1000), y: 0, dir: 0, snap: true, shake: 0, blur: 0 }));

    this.post = new Post(this.renderer);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.scale = 1;
    try { this.quality = localStorage.getItem('rallye-graphismes'); } catch { /* stockage indisponible */ }
    if (!QUALITY[this.quality]) this.quality = 'auto';
    this.scale = QUALITY[this.quality][0] ?? 1;
    this.clock = 0; this.frameAvg = 1 / 60; this.adaptIn = 3; this.hudIn = 0;
    this.loadMap(mapId);

    this.resize = this.resize.bind(this);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(container);
    this.onKeyDown = (e) => this.key(e, true);
    this.onKeyUp = (e) => this.key(e, false);
    this.onBlur = () => { this.releaseAll(); this.setPaused(true); };
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  loadMap(id) {
    if (this.world) {
      for (const l of this.beams) { l.removeFromParent(); l.target.removeFromParent(); l.dispose(); }
      this.models.forEach((m) => m.root.removeFromParent());
      this.world.dispose();
    }
    const map = getMap(id);
    this.map = map;
    this.track = createTrack(map);
    this.scene = new THREE.Scene();
    this.world = buildWorld(this.scene, this.renderer, this.track);
    this.coneMesh = createCones(this.track.cones.length);
    this.dust = new Dust(map.dust);
    this.debris = map.road.lines ? null : new Debris(map.stone ?? map.road.base);
    if (this.debris) this.scene.add(this.debris.mesh);
    this.skids = new Tracks(this.track);
    this.weather = map.snowfall ? createSnowfall() : map.rain ? createRain() : null;
    this.models.forEach((m) => this.scene.add(m.root));
    this.scene.add(this.coneMesh, this.dust.mesh, this.skids.mesh);
    if (this.weather) this.scene.add(this.weather);
    this.addHeadlights();
    this.enterMenu();
  }

  // De nuit, chaque joueur éclaire la piste avec ses phares.
  addHeadlights() {
    this.beams = this.map.night ? [0, 1].map((i) => {
      const l = new THREE.SpotLight('#fff0d2', 70, 130, 0.6, 0.85, 0.9);
      l.position.set(0, 0.95, 2.3); l.target.position.set(0, -0.3, 19);
      this.models[i].root.add(l, l.target);
      return l;
    }) : [];
  }

  // Charge un circuit puis lance aussitôt la course (enchaînement du championnat).
  startOn(id, humans) {
    clearTimeout(this.loadTimer);
    this.sound.start();
    this.loading = true; this.emit();
    this.loadTimer = setTimeout(() => {
      this.loading = false;
      if (id !== this.map.id) this.loadMap(id);
      this.last = performance.now();
      this.start(humans);
    }, 60);
  }

  // Laisse d'abord l'écran de chargement s'afficher : la construction bloque un court instant.
  selectMap(id) {
    if (id === this.map.id && !this.loading) return;
    clearTimeout(this.loadTimer);
    this.loading = true; this.emit();
    this.loadTimer = setTimeout(() => { this.loading = false; this.loadMap(id); this.last = performance.now(); }, 60);
  }

  // Démonstration derrière le menu : l'IA conduit toutes les voitures.
  enterMenu() {
    this.phase = 'menu'; this.paused = false;
    this.newRace(1);
    this.race.running = true;
    this.emit();
  }

  start(humans = this.humans) {
    if (this.loading) return;
    this.humans = humans;
    this.sound.start();
    this.phase = 'countdown'; this.paused = false; this.count = 3.6; this.lastBeep = 4;
    this.newRace(humans);
    this.emit();
  }

  newRace(humans) {
    this.race = new Race(this.track, humans);
    this.active = this.views.slice(0, humans);
    this.releaseAll();
    for (const v of this.views) { v.snap = true; v.shake = 0; }
    this.models.forEach((m, i) => { m.pv = undefined; m.root.visible = i < this.race.cars.length; });
    this.results = null;
    this.dust.clear(); this.skids.clear(); this.debris?.clear();
    this.resize();
  }

  setPaused(p) {
    if (this.phase !== 'race' && this.phase !== 'countdown') return;
    this.paused = p; this.releaseAll(); this.emit();
  }

  toggleMute() { this.sound.muted = !this.sound.muted; this.emit(); }

  setQuality(q) {
    this.quality = q;
    this.scale = QUALITY[q][0] ?? 1; this.adaptIn = 2; this.frameAvg = 1 / 60;
    try { localStorage.setItem('rallye-graphismes', q); } catch { /* stockage indisponible */ }
    this.resize(); this.emit();
  }

  releaseAll() { for (const i of this.inputs) Object.assign(i, newInput()); }

  key(e, down) {
    const duo = this.race.humans === 2;
    let cmd = P1[e.code], player = 0;
    if (!cmd && P2[e.code]) { cmd = P2[e.code]; player = duo ? 1 : 0; }
    // Seul, Entrée et Retour arrière ne servent pas à conduire.
    if (!duo && ['Enter', 'NumpadEnter', 'Backspace'].includes(e.code)) cmd = undefined;
    // Une touche de conduite encore enfoncée à l'arrivée ne doit pas activer un bouton.
    if (cmd && this.held.has(e.code) && (e.repeat || !down)) e.preventDefault();
    if (!down) this.held.delete(e.code);
    const playing = this.phase === 'race' || this.phase === 'countdown';
    if (cmd && playing && !this.paused) {
      e.preventDefault();
      if (down) this.held.add(e.code);
      if (cmd !== 'reset') this.inputs[player][cmd] = down;
      else if (down && !e.repeat && this.phase === 'race' && this.race.cars[player].finish === null) {
        this.race.respawn(this.race.cars[player]); this.views[player].snap = true;
      }
      return;
    }
    if (!down || e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyP') this.setPaused(!this.paused);
    else if (e.key === 'm' || e.key === 'M') this.toggleMute();
  }

  // À deux, joueur 1 à gauche et joueur 2 à droite (l'un sous l'autre si la fenêtre est en hauteur).
  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1, n = this.active.length;
    const cols = n === 2 && w >= h ? 2 : 1, vw = w / cols, vh = (h * cols) / n;
    this.size = { h, cols, vw, vh };
    this.renderer.setSize(w, h);
    const px = this.renderer.getPixelRatio() * this.scale;
    this.post.setSize(vw * px, vh * px, n === 2 && this.quality === 'auto' ? 0 : QUALITY[this.quality][1]);
    for (const v of this.active) { v.cam.aspect = vw / vh; v.cam.updateProjectionMatrix(); }
    // Deux rendus par image : ombres moins fines pour tenir la cadence.
    const shadow = this.world.sun.shadow, res = n === 2 ? 1024 : 2048;
    const reach = n === 2 ? 42 : 55;
    Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    shadow.camera.updateProjectionMatrix();
    if (shadow.mapSize.x !== res) { shadow.mapSize.set(res, res); shadow.map?.dispose(); shadow.map = null; }
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    if (this.loading) return;
    const real = (now - this.last) / 1000;
    this.last = now;
    this.adapt(real);
    if (!this.paused) this.tick(Math.min(0.05, Math.max(0.0001, real)));
    this.sound.update(this.race.players, !this.paused && this.phase !== 'menu');
    this.render();
  }

  render() {
    const { h, cols, vw, vh } = this.size, r = this.renderer;
    this.active.forEach((v, i) => {
      const x = cols === 2 ? vw * i : 0, y = cols === 2 ? 0 : h - vh * (i + 1);
      this.prepareView(v);
      this.post.render(this.scene, v.cam, {
        blur: v.blur, exposure: this.map.exposure, sunDir: this.world.sunVec, sunColor: this.map.sun[0], rays: this.map.rays ?? 0.7,
      }, () => { r.setScissorTest(true); r.setViewport(x, y, vw, vh); r.setScissor(x, y, vw, vh); });
    });
  }

  // Ciel, ombres et taille des particules dépendent de la caméra qui va être rendue.
  prepareView(v) {
    const { sky, sun } = this.world, c = v.cam, d = this.map.sun[2], g = 4;
    sky.position.set(c.position.x, c.position.y - 2, c.position.z);
    // Un faisceau coûte cher : celui de l'autre joueur n'est calculé que s'il est proche.
    this.beams.forEach((l, i) => {
      l.visible = i === v.car || (i < this.active.length && this.models[i].root.position.distanceTo(c.position) < 45);
    });
    const far = this.active.length === 2 ? 0.6 : 1;
    for (const m of this.models) {
      const near = m.root.position.distanceTo(c.position) < 16 * (1 + far);
      for (const d of m.details) d.visible = near;
    }
    for (const o of this.world.ranged) {
      const s = o.boundingSphere;
      o.visible = s.center.distanceTo(c.position) - s.radius < o.userData.range * far;
    }
    const scale = this.post.scene.height / (2 * Math.tan((c.fov * Math.PI) / 360));
    const du = this.dust.material.uniforms;
    du.uScale.value = scale;
    c.updateMatrixWorld();
    du.uSun.value.copy(this.world.sunVec).transformDirection(c.matrixWorldInverse);
    du.uSunColor.value.set(this.map.sun[0]).multiplyScalar(this.map.snow ? 0.95 : this.map.night ? 0.4 : 1.15);
    if (this.weather) { this.weather.material.uniforms.uScale.value = scale; this.weather.material.uniforms.uTime.value = this.clock; }
    // Joueurs proches : la carte d'ombres de la première vue sert aussi à la seconde.
    const first = this.active[0], shadow = sun.shadow;
    shadow.autoUpdate = v === first || Math.hypot(v.x - first.x, v.z - first.z) > 14;
    if (!shadow.autoUpdate) return;
    // La zone d'ombre avance par pas entiers pour ne pas scintiller.
    const x = Math.round((v.x + Math.sin(v.a) * 26) / g) * g, z = Math.round((v.z + Math.cos(v.a) * 26) / g) * g;
    sun.target.position.set(x, 0, z);
    sun.position.set(x + d[0], d[1], z + d[2]);
  }

  // Baisse la résolution si la machine ne suit pas (≈ < 45 images/s).
  adapt(real) {
    if (real > 0.25 || this.quality !== 'auto') return;
    this.frameAvg = lerp(this.frameAvg, real, 0.05);
    this.adaptIn -= real;
    if (this.adaptIn > 0 || this.frameAvg < 1 / 45 || this.scale <= 0.5) return;
    this.scale = Math.max(0.5, this.scale * 0.85);
    this.adaptIn = 2;
    this.resize();
  }

  tick(dt) {
    const { race } = this;
    this.clock += dt;
    if (this.phase === 'countdown') {
      this.count -= dt;
      const n = Math.ceil(this.count);
      if (n !== this.lastBeep && n <= 3) { this.lastBeep = n; this.sound.beep(n > 0 ? 440 : 880, n > 0 ? 0.15 : 0.45); }
      if (this.count <= 0) { this.phase = 'race'; race.running = true; this.goUntil = this.clock + 1; }
    }
    const before = race.players.map((c) => [c.hit, c.cones]);
    race.update(dt, this.inputs.map((i) => ({
      throttle: i.up ? 1 : 0, brake: i.down ? 1 : 0, steer: (i.left ? 1 : 0) - (i.right ? 1 : 0), hand: i.hand,
    })), this.phase === 'menu');
    race.players.forEach((c, i) => {
      if (c.hit === 1 && before[i][0] < 0.5) { this.views[i].shake = 1; if (this.phase !== 'menu') this.sound.thump(); }
      if (c.cones > before[i][1] && this.phase !== 'menu') this.sound.thump(0.5);
    });
    if (this.phase === 'race' && race.players.every((c) => c.finish !== null)) { this.phase = 'finished'; this.results = race.finalResults(); this.releaseAll(); this.emit(); }
    if (this.phase === 'menu' && race.cars.every((c) => c.lap >= LAPS)) this.enterMenu();

    this.poseCars(dt);
    this.poseCones();
    this.emitDust(dt);
    for (const v of this.active) this.moveCamera(v, dt);
    this.dust.update(dt);
    this.debris?.update(dt);
    this.hudIn -= dt;
    if (this.hudIn <= 0) { this.hudIn = 0.05; this.emit(); }
  }

  poseCars(dt) {
    this.race.cars.forEach((c, i) => {
      const m = this.models[i], s = Math.sin(c.heading), k = Math.cos(c.heading);
      // Hors de la zone plate, le terrain monte : distance latérale approchée.
      const h = (f, l) => this.track.height(c.x + s * f + k * l, c.z + k * f - s * l, Math.abs(c.lat));
      const front = h(1.3, 0), back = h(-1.3, 0), left = h(0, 0.8), right = h(0, -0.8);
      const bump = Math.min(1, c.speed / 20) * (c.offroad ? 0.035 : this.map.road.lines ? 0.004 : 0.012);
      m.root.position.set(c.x, (front + back) / 2, c.z);
      m.root.rotation.set(Math.atan2(back - front, 2.6), c.heading, Math.atan2(left - right, 1.6), 'YXZ');
      const acc = (c.vf - (m.pv ?? c.vf)) / dt; m.pv = c.vf;
      m.pitch = lerp(m.pitch, THREE.MathUtils.clamp(-acc * 0.0025, -0.04, 0.05), Math.min(1, dt * 6));
      m.roll = lerp(m.roll, THREE.MathUtils.clamp(-c.yaw * c.speed * 0.0032, -0.085, 0.085), Math.min(1, dt * 6));
      m.body.rotation.set(m.pitch, 0, m.roll);
      m.body.position.y = (Math.sin(this.clock * 47 + i) + Math.sin(this.clock * 29)) * bump * 0.5;
      m.spin += (c.vf / 0.34) * dt;
      for (const w of m.wheels) {
        w.spin.rotation.x = m.spin;
        // En dérive, les roues avant contre-braquent vers la trajectoire réelle.
        if (w.front) w.pivot.rotation.y = THREE.MathUtils.clamp(c.steer * 0.42 + (c.vf > 4 ? Math.atan2(c.vl, c.vf) * 0.9 : 0), -0.6, 0.6);
      }
      m.lamps.emissiveIntensity = c.braking ? 7 : 0.8;
    });
  }

  poseCones() {
    const o = (this.dummy ??= new THREE.Object3D());
    this.race.cones.forEach((k, i) => {
      o.position.set(k.x, this.track.base(k.x, k.z) + k.y + (k.hit ? 0.15 : 0), k.z);
      o.rotation.set(k.rx, 0, k.rz);
      o.updateMatrix(); this.coneMesh.setMatrixAt(i, o.matrix);
    });
    this.coneMesh.instanceMatrix.needsUpdate = true;
  }

  emitDust(dt) {
    const amount = this.map.dustPower;
    this.race.cars.forEach((c, ci) => {
      const s = Math.sin(c.heading), k = Math.cos(c.heading);
      const spin = c.throttle && c.vf < 9 ? 0.5 : 0;
      const power = Math.min(1, (c.slip * 2.2 + spin + c.speed * 0.004) * amount);
      const near = this.active.some((v) => Math.hypot(c.x - v.cam.position.x, c.z - v.cam.position.z) < 130);
      if (near && c.speed > 2.5) {
        c.dustAcc = (c.dustAcc ?? 0) + dt * (12 * amount + power * 85);
        while (c.dustAcc > 1) {
          c.dustAcc--;
          const side = Math.random() < 0.5 ? 0.78 : -0.78;
          this.dust.emit(c.x - s * 1.4 + k * side, this.models[ci].root.position.y, c.z - k * 1.4 - s * side,
            c.vx * 0.25, c.vz * 0.25, c.offroad ? power * 0.4 : power);
          if (this.debris && Math.random() < 0.1 + power * 0.5) this.debris.emit(c.x - s * 1.5 + k * side, this.models[ci].root.position.y, c.z - k * 1.5 - s * side, c.vx * 0.45 - s * 2, c.vz * 0.45 - k * 2);
        }
      }
      if (c.player) for (const w of [0, 1]) {
        const side = w ? -0.78 : 0.78, id = ci * 2 + w;
        if (c.speed > 3 && Math.abs(c.lat) < 14 && (c.slip > 0.12 || spin || c.braking || c.offroad)) {
          this.skids.add(id, c.x - s * 1.25 + k * side, c.z - k * 1.25 - s * side, Math.min(0.5, 0.14 + c.slip * 0.8));
        } else this.skids.lift(id);
      }
    });
  }

  moveCamera(view, dt) {
    const c = this.race.cars[view.car], m = this.models[view.car].root.position, cam = view.cam;
    // La caméra suit la trajectoire plus que le nez : la dérive se voit de côté.
    let dir = c.heading;
    if (c.speed > 4 && c.vf > 0) {
      const d = Math.atan2(c.vx, c.vz) - c.heading;
      dir += Math.atan2(Math.sin(d), Math.cos(d)) * 1.05;
    }
    if (view.snap) view.dir = dir;
    const dd = dir - view.dir;
    view.dir += Math.atan2(Math.sin(dd), Math.cos(dd)) * (1 - Math.exp(-dt * 5.5));
    const orbit = this.phase === 'menu' ? Math.sin(this.clock * 0.22) * 1.1 : this.phase === 'finished' ? this.clock * 0.35 : 0;
    const a = view.dir + orbit, v = Math.min(1, c.speed / 55);
    const dist = (this.phase === 'menu' ? 6.6 : 5.3) + v * 0.9;
    const x = m.x - Math.sin(a) * dist, z = m.z - Math.cos(a) * dist;
    const y = Math.max(m.y + 1.95, this.track.height(x, z, Math.abs(c.lat)) + 1.1);
    view.y = view.snap ? y : lerp(view.y, y, 1 - Math.exp(-dt * 9));
    view.snap = false;
    view.shake = Math.max(0, view.shake - dt * 3);
    const j = view.shake * 0.14 + v * v * 0.012 + (c.offroad ? v * 0.05 : 0), r = () => (Math.random() - 0.5) * j;
    cam.position.set(x + r(), view.y + r(), z + r());
    cam.lookAt(m.x + Math.sin(a) * 3, m.y + 1.05, m.z + Math.cos(a) * 3);
    // Le champ vertical s'adapte à la forme de la vue : ouvert si elle est étroite, resserré si elle est très large.
    const fov = (58 + v * 17) * (cam.aspect > 2.6 ? 0.72 : cam.aspect < 1.2 ? 1.14 : 1);
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov = lerp(cam.fov, fov, Math.min(1, dt * 4)); cam.updateProjectionMatrix(); }
    Object.assign(view, { x: m.x, z: m.z, a, blur: this.phase === 'race' || this.phase === 'menu' ? Math.max(0, v - 0.18) * 0.2 : 0 });
  }

  emit() {
    const { race } = this, order = race.ranking();
    this.onState({
      phase: this.phase, paused: this.paused, muted: this.sound.muted, loading: !!this.loading, quality: this.quality,
      map: this.map, track: this.track, humans: race.humans,
      count: this.phase === 'countdown' ? Math.max(1, Math.min(3, Math.ceil(this.count))) : this.phase === 'race' && this.clock < this.goUntil ? 'GO' : null,
      total: race.cars.length,
      dots: race.cars.map((c) => [c.x, c.z]),
      players: race.players.map((p) => ({
        time: p.finish ?? race.time, done: p.finish !== null, lap: Math.min(LAPS, Math.max(1, p.lap + 1)),
        position: order.indexOf(p) + 1, speed: Math.abs(p.vf) * 3.6, rpm: p.rpm, gear: p.gear,
        drift: p.driftHold > 0 ? p.drift : 0, driftTotal: p.driftTotal, cones: p.cones, topSpeed: p.topSpeed,
      })),
      results: this.phase === 'finished' ? this.results : null,
    });
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.loadTimer);
    this.observer.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.sound.dispose();
    this.world.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
