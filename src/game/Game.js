import * as THREE from 'three';
import { createTrack } from './track.js';
import { getMap } from './maps.js';
import { LAPS, Race } from './race.js';
import { LEVELS } from './ai.js';
import { LIVERIES } from './carModel.js';
import { CARS, DEFAULT_CARS, SLOTS, buildCar, drawRivals } from './garage.js';
import { buildWorld, createBottles, createCones, createRepair, uTime } from './world.js';
import { loadAssets } from './assets.js';
import { Debris, Dust, Tracks, Wreckage, createRain, createSnowfall, createStreaks } from './effects.js';
import { Post } from './post.js';
import { Sound } from './audio.js';

// code clavier (position physique, donc ZQSD = KeyW/A/S/D) → [joueur, commande]
const P1 = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', Space: 'hand', KeyR: 'reset', KeyE: 'nitro' };
const P2 = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'hand', NumpadEnter: 'hand', ControlRight: 'nitro', Numpad0: 'nitro', Backspace: 'reset' };
// Par niveau : résolution interne (fraction de l'écran), anticrénelage, occlusion ambiante, ombres des phares.
// « auto » ajuste la résolution à la machine.
export const QUALITY = { auto: [null, 2, 0.9, false], performance: [0.55, 0, 0, false], equilibre: [0.75, 2, 0.9, true], qualite: [1, 4, 1, true] };
const lerp = (a, b, t) => a + (b - a) * t;
const newInput = () => ({ up: false, down: false, left: false, right: false, hand: false, nitro: false });

// phase : menu → countdown → race → finished ; `paused` et `loading` se superposent.
export class Game {
  constructor(container, onState, mapId, onError = console.error) {
    this.onError = onError;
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
    // Modèles choisis par les joueurs, puis voitures par défaut pour les adversaires.
    this.level = 'difficile';
    try { const l = localStorage.getItem('rallye-niveau'); if (LEVELS[l]) this.level = l; } catch { /* niveau par défaut */ }
    this.garage = [...DEFAULT_CARS];
    try { JSON.parse(localStorage.getItem('rallye-voitures'))?.slice(0, 2).forEach((id, i) => { if (CARS.some((c) => c.id === id)) this.garage[i] = id; }); } catch { /* choix par défaut */ }
    this.garage.splice(2, 3, ...drawRivals(this.garage.slice(0, 2)));
    this.models = [];
    this.wreckage = new Wreckage(); this.smoke = new Dust('#4a4a4e', 160);
    this.ready = Promise.all(this.garage.map(buildCar)).then((m) => { this.models = m; this.tagSlots(); });
    this.views = [0, 1].map((i) => ({ car: i, cam: new THREE.PerspectiveCamera(60, 1, 0.4, 1000), y: 0, dir: 0, snap: true, shake: 0, blur: 0 }));

    this.post = new Post(this.renderer);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.scale = 1; this.lite = 0;
    try { this.quality = localStorage.getItem('rallye-graphismes'); } catch { /* stockage indisponible */ }
    if (!QUALITY[this.quality]) this.quality = 'auto';
    this.scale = QUALITY[this.quality][0] ?? 1; this.lite = this.quality === 'performance' ? 2 : 0;
    this.clock = 0; this.frameAvg = 1 / 60; this.adaptIn = 3; this.hudIn = 0;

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
    this.loadMap(mapId);
  }

  // Charge HDRI et textures puis construit le circuit. Renvoie faux si un autre chargement a pris la suite.
  async loadMap(id) {
    const ticket = (this.ticket = (this.ticket ?? 0) + 1);
    this.loading = true; this.emit();
    let assets;
    try { [assets] = await Promise.all([loadAssets(getMap(id)), this.ready]); } catch (e) {
      if (ticket !== this.ticket) return false;
      this.loading = false; this.onError(e);
      return false;
    }
    // Laisse l'écran de chargement s'afficher : la construction bloque un court instant.
    await new Promise((r) => setTimeout(r, 50));
    if (ticket !== this.ticket) { assets.dispose(); return false; }
    if (this.world) {
      for (const l of this.beams) { l.removeFromParent(); l.target.removeFromParent(); l.dispose(); }
      this.models.forEach((m) => m.root.removeFromParent());
      this.scene.remove(this.wreckage.mesh, this.wreckage.lines, this.smoke.mesh);
      this.world.dispose();
    }
    const map = getMap(id);
    this.map = map;
    this.track = createTrack(map);
    this.scene = new THREE.Scene();
    this.world = buildWorld(this.scene, this.renderer, this.track, assets);
    this.coneMesh = createCones(this.track.cones.length);
    this.bottleMesh = createBottles(this.track.bottles.length);
    this.repairMesh = createRepair();
    this.scene.add(this.bottleMesh, this.repairMesh);
    this.dust = new Dust(map.dust);
    this.debris = map.road.lines ? null : new Debris(map.stone ?? map.road.base);
    if (this.debris) this.scene.add(this.debris.mesh);
    this.skids = new Tracks(this.track);
    this.weather = map.snowfall ? createSnowfall() : map.rain ? createRain() : null;
    this.streaks = createStreaks(map.night ? '#5a6a90' : new THREE.Color(map.dust).lerp(new THREE.Color('#fff'), 0.4));
    this.scene.add(this.streaks);
    this.models.forEach((m) => this.scene.add(m.root));
    this.scene.add(this.wreckage.mesh, this.wreckage.lines, this.smoke.mesh);
    this.models.forEach((m) => m.wear.uMud.value.set(map.dust).multiplyScalar(0.75));
    this.scene.add(this.coneMesh, this.dust.mesh, this.skids.mesh);
    if (this.weather) this.scene.add(this.weather);
    this.addHeadlights();
    this.beams.forEach((l, i) => { l.visible = i === 0; l.castShadow = i === 0 && QUALITY[this.quality][3]; });
    // Programmes graphiques préparés pendant l'écran de chargement, et non en pleine course.
    this.renderer.setRenderTarget(this.post.scene);
    await this.renderer.compileAsync(this.scene, this.views[0].cam).catch(() => {});
    this.renderer.setRenderTarget(null);
    if (ticket !== this.ticket) return false;
    this.loading = false;
    this.last = performance.now();
    this.enterMenu();
    return true;
  }

  tagSlots() { this.models.forEach((m, i) => Object.assign(SLOTS[i], { color: m.color, name: m.name })); }

  // Nouveaux adversaires à chaque circuit choisi dans le menu (ils restent les mêmes pendant un championnat).
  async renewRivals() {
    await this.ready;
    const ids = drawRivals(this.garage.slice(0, 2));
    await Promise.all(ids.map((id, k) => this.setCar(k + 2, id)));
  }

  // Change la voiture d'une place ; le nouveau modèle remplace l'ancien dans la scène.
  async setCar(player, id) {
    this.garage[player] = id; this.emit();
    try { localStorage.setItem('rallye-voitures', JSON.stringify(this.garage.slice(0, 2))); } catch { /* stockage indisponible */ }
    await this.ready;
    const model = await buildCar(id, player);
    if (this.garage[player] !== id) return;
    const old = this.models[player];
    old.repair(); old.root.removeFromParent();
    this.models[player] = model; this.tagSlots();
    if (!this.scene) return;
    model.wear.uMud.value.set(this.map.dust).multiplyScalar(0.75);
    model.root.visible = old.root.visible;
    this.scene.add(model.root);
    const beam = this.beams?.[player];
    if (beam) model.root.add(beam, beam.target);
  }

  // De nuit, chaque joueur éclaire la piste avec ses phares.
  addHeadlights() {
    this.beams = this.map.night ? [0, 1].map((i) => {
      const l = new THREE.SpotLight('#fff0d2', 170, 130, 0.6, 0.85, 0.9);
      l.position.set(0, 0.95, 2.3); l.target.position.set(0, -0.3, 19);
      this.models[i].root.add(l, l.target);
      // Les arbres et les voitures projettent leur ombre dans le faisceau.
      l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.002; l.shadow.camera.near = 1;
      return l;
    }) : [];
  }

  // Charge un circuit puis lance aussitôt la course (enchaînement du championnat).
  async startOn(id, humans) {
    this.sound.start();
    if (id === this.map?.id && !this.loading) this.start(humans);
    else if (await this.loadMap(id)) this.start(humans);
  }

  selectMap(id) { if (id === this.map?.id && !this.loading) return; this.loadMap(id).then((ok) => ok && this.renewRivals()); }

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
    this.race = new Race(this.track, humans, this.level);
    this.active = this.views.slice(0, humans);
    this.releaseAll();
    for (const v of this.views) { Object.assign(v, { snap: true, shake: 0, pull: 0, pullV: 0, side: 0, sideV: 0, dip: 0, dipV: 0 }); }
    this.models.forEach((m, i) => { m.pv = undefined; m.repair(); m.root.visible = i < this.race.cars.length; });
    this.results = null;
    this.dust.clear(); this.skids.clear(); this.debris?.clear(); this.wreckage.clear(); this.smoke.clear();
    this.resize();
  }

  setPaused(p) {
    if (!this.race) return;
    if (this.phase !== 'race' && this.phase !== 'countdown') return;
    this.paused = p; this.releaseAll(); this.emit();
  }

  setLevel(level) {
    this.level = level;
    try { localStorage.setItem('rallye-niveau', level); } catch { /* stockage indisponible */ }
    if (this.phase === 'menu' && this.race) this.race.level = level;
    this.emit();
  }

  toggleMute() { this.sound.muted = !this.sound.muted; this.emit(); }

  setQuality(q) {
    this.quality = q;
    this.scale = QUALITY[q][0] ?? 1; this.lite = q === 'performance' ? 2 : 0; this.adaptIn = 2; this.frameAvg = 1 / 60;
    try { localStorage.setItem('rallye-graphismes', q); } catch { /* stockage indisponible */ }
    this.resize(); this.emit();
  }

  releaseAll() { for (const i of this.inputs) Object.assign(i, newInput()); }

  key(e, down) {
    if (!this.race) return;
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
    if (!this.world) return;
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1, n = this.active.length;
    const cols = n === 2 && w >= h ? 2 : 1, vw = w / cols, vh = (h * cols) / n;
    this.size = { h, cols, vw, vh };
    this.renderer.setSize(w, h);
    const px = this.renderer.getPixelRatio() * this.scale;
    this.post.setSize(vw * px, vh * px, (n === 2 || this.lite) && this.quality === 'auto' ? 0 : QUALITY[this.quality][1]);
    for (const v of this.active) { v.cam.aspect = vw / vh; v.cam.updateProjectionMatrix(); }
    // Deux rendus par image : ombres moins fines pour tenir la cadence.
    const shadow = this.world.sun.shadow, res = n === 2 || this.lite > 1 ? 1024 : 2048;
    const reach = this.lite > 1 ? 34 : n === 2 ? 42 : 55;
    Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    shadow.camera.updateProjectionMatrix();
    if (shadow.mapSize.x !== res) { shadow.mapSize.set(res, res); shadow.map?.dispose(); shadow.map = null; }
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    if (this.loading || !this.race) return;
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
        blur: v.blur, exposure: this.map.exposure, sunDir: this.world.sunVec, sunColor: this.map.sun[0], rays: this.map.rays ?? 0.7, ao: this.lite ? 0 : QUALITY[this.quality][2],
      }, () => { r.setScissorTest(true); r.setViewport(x, y, vw, vh); r.setScissor(x, y, vw, vh); });
    });
  }

  // Ciel, ombres et taille des particules dépendent de la caméra qui va être rendue.
  prepareView(v) {
    uTime.value = this.clock;
    for (const o of this.world.spinners) o.rotation.z = o.userData.phase + this.clock * o.userData.spin;
    const { sky, sun } = this.world, c = v.cam, d = this.world.sunDir, g = 4;
    sky.position.set(c.position.x, c.position.y - 2, c.position.z);
    this.streaks.material.uniforms.uVel.value.set(v.vx, 0, v.vz);
    this.streaks.material.uniforms.uAmount.value = v.rush * 0.5;
    this.beams.forEach((l, i) => {
      l.castShadow = i === v.car && QUALITY[this.quality][3];
      // Nombre de lumières constant : le changer obligerait la carte graphique à recompiler tous les matériaux.
      l.visible = i < this.active.length;
    });
    const far = (this.active.length === 2 ? 0.6 : 1) * (this.lite > 1 ? 0.65 : 1);
    this.models.forEach((m, i) => { m.glow(c, this.race.cars[i]?.braking, this.map.night); m.flame(this.race.cars[i]?.boosting, this.clock); });
    for (const m of this.models) {
      const d = m.root.position.distanceTo(c.position);
      for (const p of m.details) p.visible = d < 14 * (1 + far);
      m.far(d < (this.lite > 1 ? 10 : 17) * (1 + far));
    }
    for (const o of this.world.ranged) {
      const s = o.boundingSphere;
      o.visible = s.center.distanceTo(c.position) - s.radius < o.userData.range * far;
    }
    // Arbres : version détaillée près de la caméra, allégée au loin.
    const detail = this.active.length === 2 ? 0.7 : this.lite > 1 ? 0.6 : 1;
    for (const o of this.world.lods) {
      const s = o.boundingSphere, d = Math.max(0, Math.hypot(s.center.x - c.position.x, s.center.z - c.position.z) - 22), [from, to] = o.userData.lod;
      o.visible = d >= from * detail && d < to * detail;
    }
    const scale = this.post.scene.height / (2 * Math.tan((c.fov * Math.PI) / 360));
    const du = this.dust.material.uniforms;
    du.uScale.value = scale;
    c.updateMatrixWorld();
    du.uSun.value.copy(this.world.sunVec).transformDirection(c.matrixWorldInverse);
    const sm = this.smoke.material.uniforms; sm.uScale.value = scale; sm.uSun.value.copy(du.uSun.value);
    du.uSunColor.value.set(this.map.sun[0]).multiplyScalar(this.map.snow ? 0.95 : this.map.night ? 0.4 : 1.15);
    if (this.weather) { this.weather.material.uniforms.uScale.value = scale; this.weather.material.uniforms.uTime.value = this.clock; }
    // Joueurs proches : la carte d'ombres de la première vue sert aussi à la seconde.
    const first = this.active[0], shadow = sun.shadow;
    shadow.autoUpdate = v === first || Math.hypot(v.x - first.x, v.z - first.z) > 14;
    if (!shadow.autoUpdate) return;
    // La zone d'ombre avance par pas entiers pour ne pas scintiller.
    const x = Math.round((v.x + Math.sin(v.a) * 26) / g) * g, z = Math.round((v.z + Math.cos(v.a) * 26) / g) * g;
    sun.target.position.set(x, 0, z);
    sun.position.set(x + d.x, d.y, z + d.z);
  }

  // Mode automatique : si la machine ne suit pas (moins de 45 images/s), on baisse d'abord la résolution,
  // puis on coupe l'occlusion ambiante (lite 1), puis on réduit ombres et herbe lointaines (lite 2).
  adapt(real) {
    if (real > 0.25 || this.quality !== 'auto') return;
    this.frameAvg = lerp(this.frameAvg, real, Math.min(0.3, real * 3.5));
    this.adaptIn -= real;
    if (this.adaptIn > 0 || this.frameAvg < 1 / 45) return;
    if (this.scale > 0.6) this.scale = Math.max(0.6, this.scale * (this.frameAvg > 1 / 32 ? 0.75 : 0.87));
    else if (this.lite < 1) this.lite = 1;
    else if (this.scale > 0.5) this.scale = 0.5;
    else if (this.lite < 2) this.lite = 2;
    else return;
    this.adaptIn = this.frameAvg > 1 / 28 ? 0.7 : 1.4;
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
    const before = race.players.map((c) => [c.hit, c.cones, c.picked]);
    race.update(dt, this.inputs.map((i) => ({
      throttle: i.up ? 1 : 0, brake: i.down ? 1 : 0, steer: (i.left ? 1 : 0) - (i.right ? 1 : 0), hand: i.hand, nitro: i.nitro,
    })), this.phase === 'menu');
    race.players.forEach((c, i) => {
      if (c.hit === 1 && before[i][0] < 0.5) this.views[i].shake = 1;
      if (c.picked > before[i][2] && this.phase !== 'menu') { this.sound.beep(660, 0.1); this.sound.beep(990, 0.22); }
      if (c.cones > before[i][1] && this.phase !== 'menu') this.sound.thump(0.5);
    });
    if (this.phase === 'race' && race.players.every((c) => c.finish !== null)) { this.phase = 'finished'; this.results = race.finalResults(); this.releaseAll(); this.emit(); }
    if (this.phase === 'menu' && race.cars.every((c) => c.lap >= LAPS)) this.enterMenu();

    this.applyImpacts(dt);
    this.poseCars(dt);
    this.poseCones();
    this.poseBottles();
    this.emitDust(dt);
    for (const v of this.active) this.moveCamera(v, dt);
    this.dust.update(dt);
    this.debris?.update(dt); this.wreckage.update(dt); this.smoke.update(dt);
    this.hudIn -= dt;
    if (this.hudIn <= 0) { this.hudIn = 0.05; this.emit(); }
  }

  // Chocs de la physique → tôle, éclats, étincelles, son ; fumée quand le moteur est touché.
  applyImpacts(dt) {
    this.race.cars.forEach((c, i) => {
      const m = this.models[i], y = this.track.height(c.x, c.z, Math.abs(c.lat));
      if (c.repaired) {
        c.repaired = false; m.repair();
        if (c.player && this.phase !== 'menu') [523, 659, 784].forEach((f, n) => this.sound.beep(f, 0.12 + n * 0.1));
      }
      for (const e of c.impacts.splice(0)) {
        m.dent(e);
        const f = Math.min(1, e.power / 18), s = Math.sin(c.heading), k = Math.cos(c.heading), nx = e.nx * k + e.nz * s, nz = e.nz * k - e.nx * s;
        if (e.kind !== 'tree') this.wreckage.spark(e.px, y + 0.55, e.pz, c.vx, c.vz, nx, nz, Math.round(6 + f * 40 + Math.min(20, e.slide)));
        if (e.power > 4) {
          const glass = f > 0.35;
          this.wreckage.burst(e.px, y + 0.5, e.pz, c.vx, c.vz, nx, nz, Math.round(f * 26), [this.models[i].color, '#16181b', '#16181b', ...(glass ? ['#cfe2ea'] : []), ...(e.kind === 'tree' ? ['#6b4a2e', '#4c6b2a'] : [])]);
          for (let n = 0; n < 6 + f * 10; n++) this.dust.emit(e.px, y, e.pz, nx * 2, nz * 2, f);
          if (this.phase !== 'menu' && this.active.some((v) => Math.hypot(e.px - v.x, e.pz - v.z) < 40)) this.sound.crash(0.35 + f * 0.65, glass);
        } else if (c.player && this.phase !== 'menu' && e.power > 2) this.sound.thump(0.6);
      }
      m.wear.uDirt.value = Math.min(1.1, m.wear.uDirt.value + dt * Math.min(1, c.speed / 25) * (c.offroad ? 0.03 : this.map.road.lines ? 0.001 : 0.009));
      if (c.damage > 0.45 && Math.random() < dt * (c.damage * 34)) {
        const s = Math.sin(c.heading), k = Math.cos(c.heading);
        this.smoke.emit(c.x + s * 1.5, y + 0.85, c.z + k * 1.5, c.vx * 0.55, c.vz * 0.55, c.damage * 0.9);
      }
    });
  }

  poseCars(dt) {
    this.race.cars.forEach((c, i) => {
      const m = this.models[i], s = Math.sin(c.heading), k = Math.cos(c.heading);
      // Hors de la zone plate, le terrain monte : distance latérale approchée.
      const h = (f, l) => this.track.height(c.x + s * f + k * l, c.z + k * f - s * l, Math.abs(c.lat));
      const front = h(1.3, 0), back = h(-1.3, 0), left = h(0, 0.8), right = h(0, -0.8);
      m.root.position.set(c.x, (front + back) / 2, c.z);
      m.root.rotation.set(Math.atan2(back - front, 2.6), c.heading, Math.atan2(left - right, 1.6), 'YXZ');
      const acc = THREE.MathUtils.clamp((c.vf - (m.pv ?? c.vf)) / dt, -30, 18); m.pv = c.vf;
      m.acc = lerp(m.acc ?? 0, acc, Math.min(1, dt * 12));
      // Changement de rapport : coupure brève, la caisse pique puis se recabre.
      if (typeof c.gear === 'number' && c.gear > (m.gear ?? 1) && c.throttle) { m.pitchV = (m.pitchV ?? 0) + 0.45; c.shift = 1; }
      m.gear = typeof c.gear === 'number' ? c.gear : 1;
      // Suspension : ressorts amortis, avec les bosses de la piste lues sous chaque essieu.
      const rough = (c.offroad ? 0.05 : this.map.road.lines ? 0.007 : 0.022) * Math.min(1, c.speed / 14);
      const relief = (x, z) => Math.sin(x * 1.9 + z * 0.7) * Math.sin(z * 2.3 - x * 0.5) + 0.5 * Math.sin(x * 4.7 + z * 5.3);
      const bf = relief(c.x + s * 1.3, c.z + k * 1.3) * rough, br = relief(c.x - s * 1.3, c.z - k * 1.3) * rough, bs = relief(c.x + k, c.z - s) * rough;
      const spring = (name, target, stiff, damp) => {
        const v = name + 'V';
        m[v] = (m[v] ?? 0) + ((target - (m[name] ?? 0)) * stiff - (m[v] ?? 0) * damp) * dt;
        m[name] = (m[name] ?? 0) + m[v] * dt;
      };
      spring('pitch', THREE.MathUtils.clamp(-m.acc * 0.0058, -0.075, 0.095) + (br - bf) * 0.45, 130, 13);
      spring('roll', THREE.MathUtils.clamp(-c.yaw * c.speed * 0.0044, -0.125, 0.125) + bs * 0.4, 110, 12);
      spring('heave', (bf + br) * 0.5 - Math.abs(m.acc) * 0.0007, 170, 14);
      m.body.rotation.set(m.pitch, 0, m.roll);
      m.body.position.y = THREE.MathUtils.clamp(m.heave, -0.05, 0.07) + Math.sin(this.clock * 95 + i) * 0.0016;
      const fast = Math.abs(c.vf) > 17;
      m.spun.opacity = THREE.MathUtils.smoothstep(Math.abs(c.vf), 9, 17);
      m.spin += (c.vf / m.radius) * dt;
      for (const w of m.wheels) {
        w.pivot.rotation.z = w.camber ?? 0;
        w.spin.rotation.x = m.spin; w.spokes.visible = !fast; w.disc.visible = m.spun.opacity > 0.01;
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

  // Bouteilles de NOS : tournent et flottent ; absentes tant qu'elles ne sont pas revenues.
  poseBottles() {
    const o = this.dummy;
    this.race.bottles.forEach((b, i) => {
      o.position.set(b.x, this.track.base(b.x, b.z) + 0.35 + Math.sin(this.clock * 2.4 + i) * 0.1, b.z);
      o.rotation.set(0.22, this.clock * 1.8 + i, 0); o.scale.setScalar(b.wait > 0 ? 0 : 1.15);
      o.updateMatrix(); this.bottleMesh.setMatrixAt(i, o.matrix);
    });
    o.scale.setScalar(1);
    const kit = this.race.repair, r = this.repairMesh;
    r.visible = kit.wait <= 0;
    r.position.set(kit.x, this.track.base(kit.x, kit.z) + 0.4 + Math.sin(this.clock * 2.1) * 0.12, kit.z); r.rotation.y = this.clock * 1.5; r.scale.setScalar(1.35);
    this.bottleMesh.instanceMatrix.needsUpdate = true;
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
    // Inertie : la voiture prend de l'avance à l'accélération, revient au freinage, glisse de côté en virage.
    const model = this.models[view.car], spring = (name, target, stiff, damp) => {
      const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
      for (let i = 0; i < n; i++) { view[name + 'V'] += ((target - view[name]) * stiff - view[name + 'V'] * damp) * h; view[name] += view[name + 'V'] * h; }
    };
    if (c.shift) { view.pullV -= 2.6; view.dipV -= 0.5; c.shift = 0; }
    spring('pull', THREE.MathUtils.clamp((model.acc ?? 0) * (model.acc > 0 ? 0.15 : 0.05), -0.75, 1.9), 26, 6.5);
    spring('side', THREE.MathUtils.clamp(c.yaw * c.speed * 0.05, -1.5, 1.5), 30, 8);
    spring('dip', THREE.MathUtils.clamp((model.acc ?? 0) * 0.014, -0.12, 0.2), 40, 8);
    const dist = (this.phase === 'menu' ? 6.6 : 5.1) + v * 0.7 + view.pull;
    const x = m.x - Math.sin(a) * dist, z = m.z - Math.cos(a) * dist;
    const y = Math.max(m.y + 1.95 + view.dip * 0.6, this.track.height(x, z, Math.abs(c.lat)) + 1.1);
    view.y = view.snap ? y : lerp(view.y, y, 1 - Math.exp(-dt * 9));
    view.snap = false;
    view.shake = Math.max(0, view.shake - dt * 3);
    // Tremblement continu (bruit lissé, pas de saccades) qui monte avec la vitesse.
    const j = view.shake * 0.12 + v * v * 0.045 + (c.offroad ? v * 0.09 : 0), t = this.clock, q = view.car * 7;
    const n1 = Math.sin(t * 23 + q) * 0.5 + Math.sin(t * 41.3 + q) * 0.3 + Math.sin(t * 9.1) * 0.4, n2 = Math.sin(t * 27.7 + q) * 0.5 + Math.sin(t * 37.1) * 0.35 + Math.sin(t * 7.3 + q) * 0.4;
    const rx = Math.cos(a), rz = -Math.sin(a);
    cam.position.set(x + rx * n1 * j, view.y + n2 * j, z + rz * n1 * j);
    // La visée part vers l'intérieur du virage : la voiture se déporte à l'écran.
    const ahead = 3 + v * 2.5;
    cam.lookAt(m.x + Math.sin(a) * ahead + rx * (view.side + n2 * j * 0.6), m.y + 1.05 - view.dip + n1 * j * 0.5, m.z + Math.cos(a) * ahead + rz * (view.side + n2 * j * 0.6));
    cam.rotateZ(view.side * 0.028 + n2 * j * 0.06);
    // Le champ vertical s'adapte à la forme de la vue : ouvert si elle est étroite, resserré si elle est très large.
    const fov = (56 + v * 24 + Math.max(0, view.pull) * 3.2 + (view.rushing = lerp(view.rushing ?? 0, c.boosting ? 1 : 0, Math.min(1, dt * 5))) * 11) * (cam.aspect > 2.6 ? 0.72 : cam.aspect < 1.2 ? 1.14 : 1);
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov = lerp(cam.fov, fov, Math.min(1, dt * 4)); cam.updateProjectionMatrix(); }
    Object.assign(view, { x: m.x, z: m.z, a, blur: this.phase === 'race' || this.phase === 'menu' ? Math.max(0, v - 0.14) * 0.26 + view.rushing * 0.09 : 0, vx: c.vx, vz: c.vz, rush: THREE.MathUtils.smoothstep(v, 0.22, 0.85) });
  }

  emit() {
    if (!this.race) { this.onState({ phase: 'boot', loading: true }); return; }
    const { race } = this, order = race.ranking();
    this.onState({
      phase: this.phase, paused: this.paused, muted: this.sound.muted, loading: !!this.loading, quality: this.quality, garage: this.garage.slice(0, 2),
      map: this.map, track: this.track, humans: race.humans, level: this.level,
      count: this.phase === 'countdown' ? Math.max(1, Math.min(3, Math.ceil(this.count))) : this.phase === 'race' && this.clock < this.goUntil ? 'GO' : null,
      total: race.cars.length,
      dots: race.cars.map((c) => [c.x, c.z]), kit: race.repair.wait <= 0 ? [race.repair.x, race.repair.z] : null,
      players: race.players.map((p) => ({
        time: p.finish ?? race.time, done: p.finish !== null, lap: Math.min(LAPS, Math.max(1, p.lap + 1)),
        position: order.indexOf(p) + 1, speed: Math.abs(p.vf) * 3.6, rpm: p.rpm, gear: p.gear,
        damage: p.damage, repair: race.repair.wait <= 0, nitro: p.nitro, boosting: p.boosting, drift: p.driftHold > 0 ? p.drift : 0, driftTotal: p.driftTotal, cones: p.cones, topSpeed: p.topSpeed,
      })),
      results: this.phase === 'finished' ? this.results : null,
    });
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ticket = -1;
    this.observer.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.sound.dispose();
    this.world?.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
