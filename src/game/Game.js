import * as THREE from 'three';
import { createTrack } from './track.js';
import { getMap } from './maps.js';
import { LAPS, Race } from './race.js';
import { LEVELS } from './ai.js';
import { LIVERIES } from './carModel.js';
import { CARS, DEFAULT_CARS, SLOTS, buildCar, drawRivals } from './garage.js';
import { buildWorld, createBottles, createCones, createRepair, uTime } from './world.js';
import { loadAssets } from './assets.js';
import { Debris, Dust, Tracks, Wreckage, createRain, createStreaks } from './effects.js';
import { Post } from './post.js';
import { EYE, createCockpit } from './cockpit.js';
import { Sound } from './audio.js';
import { HALOGEN, LED, NightLights, beamPattern } from './lights.js';
import { createFlakes } from './winter.js';
import { createStage } from './stages/route.js';
import { SURFACES } from './stages/catalog.js';
import * as Records from './stages/records.js';

// code clavier (position physique, donc ZQSD = KeyW/A/S/D) → [joueur, commande]
const P1 = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', Space: 'hand', KeyR: 'reset', KeyE: 'nitro' };
const P2 = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'hand', NumpadEnter: 'hand', ControlRight: 'nitro', Numpad0: 'nitro', Backspace: 'reset' };
// Par niveau : résolution interne (fraction de l'écran), anticrénelage, occlusion ambiante, ombres des phares.
// « auto » ajuste la résolution à la machine.
// far : portée des arbres détaillés et de l'herbe ; shadow : finesse de la carte d'ombres ; mirror : 1 image sur n (0 = fixe).
export const QUALITY = {
  auto: { scale: null, samples: 2, ao: 0.9, beams: false, far: 1, shadow: 2048, mirror: 2, lights: [3, 1, 2], reflect: 1 },
  low: { scale: 0.55, samples: 0, ao: 0, beams: false, far: 0.6, shadow: 1024, mirror: 0, lights: [2, 0, 1], reflect: 0 },
  medium: { scale: 0.75, samples: 2, ao: 0.9, beams: true, far: 1, shadow: 2048, mirror: 2, lights: [3, 1, 2], reflect: 1 },
  high: { scale: 1, samples: 4, ao: 1, beams: true, far: 1.35, shadow: 3072, mirror: 2, lights: [5, 2, 3], reflect: 2 },
  ultra: { scale: 1.25, samples: 4, ao: 1, beams: true, far: 1.9, shadow: 4096, mirror: 1, lights: [8, 3, 4], reflect: 2 },
};
const RENAMED = { performance: 'low', equilibre: 'medium', qualite: 'high' };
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
    this.camera = 'exterieure';
    try { if (localStorage.getItem('rallye-camera') === 'cockpit') this.camera = 'cockpit'; } catch { /* vue par défaut */ }
    this.mirror = { target: new THREE.WebGLRenderTarget(384, 208, { type: THREE.HalfFloatType }), cam: new THREE.PerspectiveCamera(26, 1.85, 0.6, 1000), turn: 0 };
    this.wreckage = new Wreckage(); this.smoke = new Dust('#4a4a4e', 160);
    this.ready = Promise.all(this.garage.map(buildCar)).then((m) => { this.models = m; this.tagSlots(); });
    this.views = [0, 1].map((i) => ({ car: i, cam: new THREE.PerspectiveCamera(60, 1, 0.4, 1000), y: 0, dir: 0, snap: true, shake: 0, blur: 0 }));

    this.post = new Post(this.renderer);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.scale = 1; this.lite = 0;
    try { this.quality = localStorage.getItem('rallye-graphismes'); } catch { /* stockage indisponible */ }
    this.quality = RENAMED[this.quality] ?? this.quality;
    if (!QUALITY[this.quality]) this.quality = 'auto';
    this.scale = QUALITY[this.quality].scale ?? 1; this.lite = this.quality === 'low' ? 2 : 0;
    this.eye = new THREE.Vector3();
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
    this.track = map.stage ? createStage(map) : createTrack(map);
    this.scene = new THREE.Scene();
    this.world = buildWorld(this.scene, this.renderer, this.track, assets);
    this.coneMesh = createCones(Math.max(1, this.track.cones.length));
    this.bottleMesh = createBottles(this.track.bottles.length);
    this.repairMesh = createRepair();
    this.scene.add(this.bottleMesh, this.repairMesh);
    this.dust = new Dust(map.dust); this.dust.fine = !!map.wet;
    this.debris = map.road.lines ? null : new Debris(map.stone ?? map.road.base);
    if (this.debris) this.scene.add(this.debris.mesh);
    this.skids = new Tracks(this.track);
    this.weather = map.snowfall ? createFlakes() : map.rain ? createRain() : null;
    this.streaks = createStreaks(map.night ? '#5a6a90' : new THREE.Color(map.dust).lerp(new THREE.Color('#fff'), 0.4));
    this.scene.add(this.streaks);
    this.models.forEach((m) => this.scene.add(m.root));
    this.scene.add(this.wreckage.mesh, this.wreckage.lines, this.smoke.mesh);
    this.models.forEach((m) => m.wear.uMud.value.set(map.dust).multiplyScalar(0.75));
    this.scene.add(this.coneMesh, this.dust.mesh, this.skids.mesh);
    if (this.weather) this.scene.add(this.weather);
    // Épreuve longue : seuls les environs du départ sont construits, la suite arrive en roulant.
    if (this.world.stream) { const p = this.track.at(this.track.start, 0); await this.world.stream.fillNow([this.track.start], [{ x: p.x, z: p.z }], () => ticket === this.ticket); if (ticket !== this.ticket) return false; }
    this.coneMesh.visible = this.track.cones.length > 0;
    this.addHeadlights(); this.addLights();
    this.beams.forEach((l, i) => { l.visible = i === 0; l.castShadow = i === 0 && QUALITY[this.quality].beams; });
    // Programmes graphiques préparés pendant l'écran de chargement, et non en pleine course.
    this.renderer.setRenderTarget(this.post.scene);
    await this.renderer.compileAsync(this.scene, this.views[0].cam).catch(() => {});
    this.renderer.setRenderTarget(null);
    if (ticket !== this.ticket) return false;
    if (this.world.stream) this.world.stream.warm.visible = false;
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
    if (this.beams?.length) this.aimBeam(this.active?.[0]?.car ?? 0);
  }

  // De nuit, un seul projecteur détaillé : il passe sur la voiture de la vue en cours de rendu. Les phares de l'autre
  // joueur viennent du groupe commun (NightLights). Le nombre de lumières ne dépend donc jamais du nombre de joueurs :
  // le changer obligerait à recompiler tous les programmes graphiques.
  addHeadlights() {
    this.beams = this.map.night ? [0].map((i) => {
      const l = new THREE.SpotLight(this.garage[i] === 'subaru' ? HALOGEN : LED, 170, 150, 0.62, 0.6, 0.9);
      l.position.set(0, 0.95, 2.3); l.target.position.set(0, 0.5, 19); l.map = beamPattern();
      this.models[i].root.add(l, l.target);
      // Les arbres et les voitures projettent leur ombre dans le faisceau.
      l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.002; l.shadow.camera.near = 1;
      return l;
    }) : [];
  }

  // Lampadaires, phares des rivaux et feux arrière : vraies lumières, en nombre fixé par le niveau graphique.
  addLights() { const [lamps, heads, tails] = QUALITY[this.quality].lights; this.lights?.dispose(); this.lights = new NightLights(this.scene, this.track, !!this.map.night, { lamps, heads, tails }); }

  // Feux de route automatiques : croisement dès qu'une voiture est proche devant.
  dipBeams(i, dt) {
    const c = this.race.cars[i]; if (!c) return;
    const s = Math.sin(c.heading), k = Math.cos(c.heading), busy = this.race.cars.some((q) => { if (q === c) return false; const x = q.x - c.x, z = q.z - c.z, f = x * s + z * k; return f > 0 && f < 48 && Math.abs(x * k - z * s) < 9; });
    const high = (this.highBeam ??= [0, 0]); high[i] = lerp(high[i], busy ? 0 : 1, Math.min(1, dt * 5));
  }

  // Place le projecteur sur la voiture suivie par cette vue.
  aimBeam(i) {
    const l = this.beams[0], root = this.models[i]?.root; if (!l || !root) return;
    if (l.parent !== root) { root.add(l, l.target); l.color.set(this.garage[i] === 'subaru' ? HALOGEN : LED); }
    const shadow = QUALITY[this.quality].beams, high = this.highBeam?.[i] ?? 0; l.castShadow = shadow; l.intensity = (shadow ? 1900 : 420) * (1 + high * 0.45); l.target.position.y = shadow ? 0.45 + high * 1.7 : -0.3 + high * 0.4;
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
    this.phase = 'countdown'; this.paused = false; this.count = 3.6; this.record = null; this.lastBeep = 4;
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

  // Vue extérieure ou cockpit ; l'habitacle n'est construit qu'à la première utilisation.
  setCamera(mode) {
    this.camera = mode;
    try { localStorage.setItem('rallye-camera', mode); } catch { /* stockage indisponible */ }
    for (const v of this.views) v.snap = true;
    if (this.paused && this.race) this.tick(0.0001);
    this.emit();
  }

  inCockpit(v) { return this.camera === 'cockpit' && ['race', 'countdown'].includes(this.phase) && this.race.cars[v.car].finish === null; }

  toggleMute() { this.sound.muted = !this.sound.muted; this.emit(); }

  setQuality(q) {
    q = RENAMED[q] ?? q;
    this.quality = q;
    this.scale = QUALITY[q].scale ?? 1; this.lite = q === 'low' ? 2 : 0; this.adaptIn = 2; this.frameAvg = 1 / 60;
    try { localStorage.setItem('rallye-graphismes', q); } catch { /* stockage indisponible */ }
    this.resize(); this.emit();
    if (this.world && this.map.night) { this.addLights(); this.recompile(); }
  }

  // Le niveau graphique change le nombre de lumières de nuit : programmes refaits sans figer la page.
  async recompile() {
    if (this.loading) return;
    const ticket = this.ticket; this.loading = true; this.aimBeam(this.active[0].car); this.emit();
    this.renderer.setRenderTarget(this.post.scene); const wait = this.renderer.compileAsync(this.scene, this.views[0].cam).catch(() => {}); this.renderer.setRenderTarget(null); await wait;
    if (ticket !== this.ticket) return; this.loading = false; this.last = performance.now(); this.emit();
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
    else if (e.code === 'KeyC') this.setCamera(this.camera === 'cockpit' ? 'exterieure' : 'cockpit');
  }

  // À deux, joueur 1 à gauche et joueur 2 à droite (l'un sous l'autre si la fenêtre est en hauteur).
  resize() {
    if (!this.world) return;
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1, n = this.active.length;
    const cols = n === 2 && w >= h ? 2 : 1, vw = w / cols, vh = (h * cols) / n;
    this.size = { h, cols, vw, vh };
    this.renderer.setSize(w, h);
    const px = this.renderer.getPixelRatio() * this.scale;
    this.post.setSize(vw * px, vh * px, (n === 2 || this.lite) && this.quality === 'auto' ? 0 : QUALITY[this.quality].samples, n);
    for (const v of this.active) { v.cam.aspect = vw / vh; v.cam.updateProjectionMatrix(); }
    // Deux rendus par image : ombres moins fines pour tenir la cadence.
    const shadow = this.world.sun.shadow, res = n === 2 || this.lite > 1 ? Math.min(QUALITY[this.quality].shadow, this.quality === 'auto' || this.quality === 'low' ? 1024 : 2048) : QUALITY[this.quality].shadow;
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
      const inside = this.inCockpit(v) && !!v.cockpit, Q = QUALITY[this.quality], { night, rain, snowfall, wet, city } = this.map, misty = night || rain || snowfall;
      this.lights.update(v.cam, this.models, this.race.cars, v.car, night ? (wet ? 0.3 : 0.24) : rain ? 0.2 : 0.14);
      if (inside) this.renderMirror(v);
      this.post.render(this.scene, v.cam, {
        blur: v.blur, exposure: this.map.exposure, sunDir: this.world.sunVec, sunColor: this.map.sun[0], rays: this.map.rays ?? 0.7, ao: this.lite ? 0 : QUALITY[this.quality].ao, inside, glass: v.cockpit?.glass, veil: v.cockpit?.veil, gleam: v.cockpit?.gleam, view: i,
        reflect: Q.reflect > 0 && this.lite < 2 && !!(wet || this.map.snow), carReflect: Q.reflect > 1 && this.lite < 1, beams: misty && this.lite < 2 ? this.lights.volume : null, flare: night ? 1 : 0.35, bloom: night ? 0.34 : 0.26,
      }, () => { r.setScissorTest(true); r.setViewport(x, y, vw, vh); r.setScissor(x, y, vw, vh); });
    });
  }

  // Rétroviseur : la scène est rendue vers l'arrière, une image sur deux. Trop coûteux en mode allégé ou à deux.
  renderMirror(v) {
    const { target, cam } = this.mirror, pit = v.cockpit, every = QUALITY[this.quality].mirror, on = every > 0 && this.active.length === 1 && this.lite < 2;
    if (pit.mirrorGlass.material !== (on ? pit.live : pit.glassMat)) { pit.live.map = target.texture; pit.live.needsUpdate = true; pit.mirrorGlass.material = on ? pit.live : pit.glassMat; }
    if (!on || (this.mirror.turn = (this.mirror.turn + 1) % every)) return;
    const m = this.models[v.car].root, r = this.renderer, shadow = this.world.sun.shadow, auto = shadow.autoUpdate;
    cam.position.set(1.02, 1.02, 0.4).applyMatrix4(m.matrixWorld); this.eye.set(2.1, 0.75, -14).applyMatrix4(m.matrixWorld); cam.lookAt(this.eye);
    pit.root.visible = false; shadow.autoUpdate = false;
    // L'inversion gauche-droite est faite par les coordonnées du miroir.
    r.setRenderTarget(target);
    r.render(this.scene, cam); r.setRenderTarget(null);
    pit.root.visible = true; shadow.autoUpdate = auto;
  }

  // Ciel, ombres et taille des particules dépendent de la caméra qui va être rendue.
  prepareView(v) {
    uTime.value = this.clock;
    for (const o of this.world.spinners) o.rotation.z = o.userData.phase + this.clock * o.userData.spin;
    if (this.world.stream) this.world.stream.view(v.cam.position, (this.active.length === 2 ? 0.75 : 1) * (this.lite > 1 ? 0.55 : QUALITY[this.quality].far));
    const { sky, sun } = this.world, c = v.cam, d = this.world.sunDir, g = 4;
    sky.position.set(c.position.x, c.position.y - 2, c.position.z);
    this.streaks.material.uniforms.uVel.value.set(v.vx, 0, v.vz);
    this.streaks.material.uniforms.uAmount.value = v.rush * 0.5;
    this.aimBeam(v.car);
    const far = (this.active.length === 2 ? 0.6 : 1) * (this.lite > 1 ? 1 : QUALITY[this.quality].far) * (this.lite > 1 ? 0.65 : 1);
    this.models.forEach((m, i) => { const q = this.race.cars[i]; m.glow(c, q?.braking, this.map.night, !q || this.phase === 'menu' ? 0 : q.finish !== null || q.damage > 0.75 || (q.stuck > 1 && q.speed < 4) ? 2 : 0, this.clock); m.wear.uSnowCap.value = this.map.snow ? 0.55 + 0.45 * Math.min(1, m.wear.uDirt.value * 1.5) : 0; m.flame(this.race.cars[i]?.boosting, this.clock); });
    for (const m of this.models) {
      const d = m.root.position.distanceTo(c.position);
      for (const p of m.details) p.visible = d < 14 * (1 + far);
      m.far(d < (this.lite > 1 ? 10 : 17) * (1 + far));
    }
    // Vue intérieure : sa propre caisse disparaît (son ombre reste), l'habitacle apparaît.
    const inside = this.inCockpit(v) && !!v.cockpit;
    for (const q of this.views) if (q.cockpit) q.cockpit.root.visible = q === v && inside;
    if (inside) { const m = this.models[v.car]; m.far('cockpit'); for (const p of m.details) p.visible = false; m.glowOff?.(); }
    for (const o of this.world.ranged) {
      const s = o.boundingSphere;
      o.visible = s.center.distanceTo(c.position) - s.radius < o.userData.range * far;
    }
    // Arbres : version détaillée près de la caméra, allégée au loin.
    const detail = this.active.length === 2 ? 0.7 : this.lite > 1 ? 0.6 : QUALITY[this.quality].far;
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
    // Embruns et poussière éclairés par les feux de la voiture suivie.
    { const m = this.models[v.car], q = this.race.cars[v.car], t = m.lights.tail, h = m.lights.head, set = (u, p, w) => { this.eye.set(0, p[1], p[2]).applyMatrix4(m.root.matrixWorld).applyMatrix4(c.matrixWorldInverse); u.value.set(this.eye.x, this.eye.y, this.eye.z, w); }; set(du.uTail, t, this.map.night ? (q.braking ? 2.6 : 0.8) : q.braking ? 0.4 : 0); set(du.uHead, [0, h[1], h[2] + 5], this.map.night ? 1.4 : 0); }
    if (this.weather) { this.weather.material.uniforms.uScale.value = scale; this.weather.material.uniforms.uTime.value = this.clock; this.weather.material.uniforms.uVel?.value.set(v.vx, 0, v.vz); }
    if (this.world.winter) this.world.winter.userData.time.value = this.clock;
    // Joueurs proches : la carte d'ombres de la première vue sert aussi à la seconde.
    const first = this.active[0], shadow = sun.shadow;
    shadow.autoUpdate = v === first || Math.hypot(v.x - first.x, v.z - first.z) > 14;
    if (!shadow.autoUpdate) return;
    // La zone d'ombre avance par pas entiers pour ne pas scintiller.
    const x = Math.round((v.x + Math.sin(v.a) * 26) / g) * g, z = Math.round((v.z + Math.cos(v.a) * 26) / g) * g;
    const y = this.track.open ? Math.round(this.models[v.car].root.position.y / g) * g : 0;
    sun.target.position.set(x, y, z);
    sun.position.set(x + d.x, y + d.y, z + d.z);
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
    if (this.phase === 'race' && race.players.every((c) => c.finish !== null)) { this.phase = 'finished'; this.results = race.finalResults(); if (this.track.open) this.record = Records.save(this.map.id, race.players, this.garage); this.releaseAll(); this.emit(); }
    if (this.phase === 'menu' && race.cars.every((c) => (this.track.open ? c.finish !== null : c.lap >= LAPS))) this.enterMenu();

    this.applyImpacts(dt);
    this.poseCars(dt);
    this.poseCones();
    this.poseBottles();
    this.emitDust(dt);
    for (const v of this.active) this.moveCamera(v, dt);
    this.world.stream?.update(race.players.map((c) => c.idx), this.active.map((v) => v.cam.position), this.phase === 'countdown' ? 8 : 3.5);
    this.dust.update(dt);
    if (this.beams.length) this.active.forEach((v) => this.dipBeams(v.car, dt));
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
      m.wear.uDirt.value = Math.min(1.1, m.wear.uDirt.value + dt * Math.min(1, c.speed / 25) * (c.offroad ? 0.03 : this.tarred(c) ? 0.001 : 0.009));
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
      const rough = (c.offroad ? 0.05 : this.track.surface ? SURFACES[this.track.surface[c.idx]].bump : this.map.road.lines ? 0.007 : 0.022) * Math.min(1, c.speed / 14);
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

  tarred(c) { return this.track.surface ? !!this.track.paved[c.idx] : !!this.map.road.lines; }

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
    // La poussière prend la couleur du revêtement sous la voiture suivie.
    if (this.track.surface) { const s = SURFACES[this.track.surface[this.race.cars[this.active[0].car].idx]], w = (this.dustTone ??= new THREE.Color()); w.set(this.map.wet && s.tar ? '#9aa3aa' : s.dust ?? '#cdbfae'); this.dust.material.uniforms.uColor.value.lerp(w, Math.min(1, dt * 2)); }
    this.race.cars.forEach((c, ci) => {
      const amount = this.map.dustPower * (this.track.surface && this.track.paved[c.idx] && !c.offroad && !this.map.wet ? 0.18 : 1);
      const s = Math.sin(c.heading), k = Math.cos(c.heading);
      const spin = c.throttle && c.vf < 9 ? 0.5 : 0;
      const power = Math.min(1, (c.slip * 2.2 + spin + c.speed * (this.map.wet ? 0.016 : 0.004)) * amount);
      const near = this.active.some((v) => Math.hypot(c.x - v.cam.position.x, c.z - v.cam.position.z) < 130);
      if (near && c.speed > 2.5) {
        c.dustAcc = (c.dustAcc ?? 0) + dt * (12 * amount + power * 85);
        while (c.dustAcc > 1) {
          c.dustAcc--;
          const side = Math.random() < 0.5 ? 0.78 : -0.78;
          this.dust.emit(c.x - s * 1.4 + k * side, this.models[ci].root.position.y, c.z - k * 1.4 - s * side,
            c.vx * 0.25, c.vz * 0.25, c.offroad ? power * 0.4 : power);
          if (this.debris && !(this.track.surface && this.track.paved[c.idx]) && Math.random() < 0.1 + power * 0.5) this.debris.emit(c.x - s * 1.5 + k * side, this.models[ci].root.position.y, c.z - k * 1.5 - s * side, c.vx * 0.45 - s * 2, c.vz * 0.45 - k * 2);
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
    if (this.inCockpit(view)) { this.moveHead(view, dt); return; }
    if (cam.near !== 0.4) { cam.near = 0.4; cam.updateProjectionMatrix(); }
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

  // Tête du pilote : portée par la caisse, avec sa propre inertie (accélération, freinage, virage, bosses).
  moveHead(view, dt) {
    const c = this.race.cars[view.car], m = this.models[view.car], cam = view.cam, v = Math.min(1, c.speed / 55), t = this.clock;
    const pit = (view.cockpit ??= createCockpit(view.car ? '#e2a21e' : '#2f9bd8'));
    if (pit.root.parent !== m.body) m.body.add(pit.root);
    m.root.updateMatrixWorld(true);
    pit.update(dt, c, m.wear, { rain: !!this.map.rain, snow: !!this.map.snowfall, night: !!this.map.night, dust: this.map.dust, time: t, sun: this.world.sunVec, sunColor: this.map.sun[0], race: this.race, phase: this.phase, laps: this.race.laps });
    const spring = (name, target, stiff, damp) => { const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; for (let i = 0; i < n; i++) { view[name + 'V'] = (view[name + 'V'] ?? 0) + ((target - (view[name] ?? 0)) * stiff - (view[name + 'V'] ?? 0) * damp) * h; view[name] = (view[name] ?? 0) + view[name + 'V'] * h; } };
    const acc = m.acc ?? 0, C = THREE.MathUtils.clamp;
    if (c.shift) { view.headV = (view.headV ?? 0) + 0.32; c.shift = 0; }
    spring('head', C(-acc * 0.0034, -0.05, 0.075), 85, 13); spring('lean', C(c.yaw * c.speed * 0.0021, -0.055, 0.055), 60, 11); spring('bob', C(-(m.heave ?? 0) * 0.55, -0.03, 0.03), 210, 19); spring('look', C(c.steer * 0.17 + (c.vf > 6 ? Math.atan2(c.vl, c.vf) * 0.5 : 0), -0.42, 0.42), 26, 9);
    view.shake = Math.max(0, view.shake - dt * 3);
    const rough = (this.map.road.lines || this.track.paved[c.idx] ? 0.0011 : 0.0024) * v + (c.offroad ? 0.0055 * v : 0) + view.shake * 0.013, q = view.car * 5;
    const n1 = Math.sin(t * 61 + q) * 0.6 + Math.sin(t * 97.3) * 0.4, n2 = Math.sin(t * 73.7 + q) * 0.6 + Math.sin(t * 43.1) * 0.5;
    cam.position.set(EYE.x + view.lean + n1 * rough, EYE.y + view.bob + n2 * rough, EYE.z + view.head).applyMatrix4(m.body.matrixWorld);
    // Le regard stabilise une partie du roulis et anticipe le virage.
    this.eye.set(EYE.x + Math.sin(view.look) * 10, EYE.y - 1.32 + n1 * rough * 8 + view.head * 4, EYE.z + Math.cos(view.look) * 10).applyMatrix4(m.root.matrixWorld);
    cam.up.set(0, 1, 0).applyQuaternion(m.root.quaternion).lerp(new THREE.Vector3(0, 1, 0).applyQuaternion(m.body.getWorldQuaternion(new THREE.Quaternion())), 0.6).normalize();
    cam.lookAt(this.eye); cam.up.set(0, 1, 0);
    const fov = (cam.aspect < 1.2 ? 74 : 60) + v * 5 + (view.rushing = lerp(view.rushing ?? 0, c.boosting ? 1 : 0, Math.min(1, dt * 5))) * 6;
    cam.near = 0.09; cam.fov = view.snap ? fov : lerp(cam.fov, fov, Math.min(1, dt * 4)); cam.updateProjectionMatrix(); view.snap = false;
    Object.assign(view, { x: m.root.position.x, z: m.root.position.z, a: c.heading, dir: c.heading, blur: Math.max(0, v - 0.2) * 0.16 + view.rushing * 0.06, vx: c.vx, vz: c.vz, rush: THREE.MathUtils.smoothstep(v, 0.3, 0.95) * 0.7 });
  }

  // Deux prochains virages, avec la distance restante.
  notes(c) {
    const { notes, n, step, open } = this.track;
    // Longue épreuve : seules les notes proches sont examinées.
    if (open) { const out = []; let k = c.noteAt ?? 0; while (k > 0 && notes[k - 1]?.end > c.idx) k--; while (k < notes.length && notes[k].end <= c.idx) k++; c.noteAt = k; for (; k < notes.length && out.length < 2; k++) { const d = Math.max(0, (notes[k].i - c.idx) * step); if (d > 300) break; out.push({ ...notes[k], d: Math.round(d / 10) * 10 }); } return out; }
    return notes.map((q) => ({ ...q, d: ((q.i - c.idx + n) % n) * step, inside: (c.idx - q.i + n) % n < q.end - q.i })).map((q) => (q.inside ? { ...q, d: 0 } : q)).filter((q) => q.d < 260).sort((a, b) => a.d - b.d).slice(0, 2).map(({ dir, grade, long, d }) => ({ dir, grade, long, d: Math.round(d / 10) * 10 }));
  }

  // Avancement dans une épreuve : distance réelle, contrôles, écart au dernier contrôle, revêtement.
  progress(p) {
    const { track, race } = this, k = p.splits.length, last = k - 1; let gap = null;
    if (last >= 0 && race.time - p.splits[last] < 6) { const others = race.cars.filter((c) => c !== p).map((c) => c.splits[last]).filter((t) => t !== undefined); const lead = others.length ? Math.min(...others) : null; gap = { cp: last + 1, time: p.splits[last], delta: lead === null ? null : p.splits[last] - lead }; }
    const next = track.checkpoints[Math.min(k, track.checkpoints.length - 1)], town = track.towns.find((t) => t.name && p.idx >= t.from && p.idx < t.to);
    return { km: Math.max(0, Math.min(track.length, (p.idx - track.start) * track.step)) / 1000, total: track.length / 1000, cp: k, cps: track.checkpoints.length, next: Math.max(0, (next - p.idx) * track.step) / 1000, gap, surface: SURFACES[track.surface[p.idx]].name, town: town?.name ?? null, slope: Math.round(track.slope[p.idx] * 100) };
  }

  emit() {
    if (!this.race) { this.onState({ phase: 'boot', loading: true }); return; }
    const { race } = this, order = race.ranking();
    this.onState({
      phase: this.phase, paused: this.paused, muted: this.sound.muted, loading: !!this.loading, quality: this.quality, garage: this.garage.slice(0, 2),
      map: this.map, track: this.track, humans: race.humans, camera: this.camera, level: this.level,
      count: this.phase === 'countdown' ? Math.max(1, Math.min(3, Math.ceil(this.count))) : this.phase === 'race' && this.clock < this.goUntil ? 'GO' : null,
      total: race.cars.length,
      dots: race.cars.map((c) => [c.x, c.z]), kit: race.repair.wait <= 0 ? [race.repair.x, race.repair.z] : null,
      players: race.players.map((p) => ({
        time: p.finish ?? race.time, done: p.finish !== null, lap: Math.min(race.laps, Math.max(1, p.lap + 1)), stage: this.track.open ? this.progress(p) : null,
        position: order.indexOf(p) + 1, speed: Math.abs(p.vf) * 3.6, rpm: p.rpm, gear: p.gear,
        damage: p.damage, repair: race.repair.wait <= 0, notes: this.camera === 'cockpit' ? this.notes(p) : null, done01: race.fraction(p), gap01: race.cars.map((q) => race.fraction(q)), nitro: p.nitro, boosting: p.boosting, drift: p.driftHold > 0 ? p.drift : 0, driftTotal: p.driftTotal, cones: p.cones, topSpeed: p.topSpeed,
      })),
      results: this.phase === 'finished' ? this.results : null, record: this.phase === 'finished' ? this.record : null,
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
    for (const v of this.views) v.cockpit?.dispose();
    this.mirror.target.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
