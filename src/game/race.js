import { think } from './ai.js';

export const LAPS = 3;
export const CONE_GOAL = 20;
// NOS : réservoir de 1, vidé en 1/USE secondes ; rechargé par les bouteilles posées sur la piste et par la dérive.
export const NITRO = { use: 0.42, push: 13, bottle: 0.5, drift: 0.006, respawn: 14 };
const GEARS = [0, 11, 19, 28, 37, 46, 66];
const NO_INPUT = { throttle: 0, brake: 0, steer: 0, hand: false, nitro: false };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Simulation pure (aucun rendu) : voitures, IA, collisions, cônes, classement.
export class Race {
  // humans : nombre de voitures pilotées par des joueurs (les premières de la liste).
  constructor(track, humans = 1, level = 'difficile') {
    this.level = level;
    this.track = track;
    this.humans = humans;
    this.grip = track.map.grip;
    this.treeGrid = new Map(); this.known = new Set();
    // Épreuve en ligne : un seul passage, obstacles ajoutés tronçon par tronçon.
    this.laps = track.open ? 1 : LAPS; this.goal = track.open ? track.finish - track.start : track.n * LAPS;
    if (!track.open) for (const t of [...track.trees, ...track.structures.filter((s) => !s.open).map((s) => ({ ...s, d: 0 }))]) {
      if (t.d > 45) continue;
      const k = `${Math.floor(t.x / 10)},${Math.floor(t.z / 10)}`;
      if (!this.treeGrid.has(k)) this.treeGrid.set(k, []);
      this.treeGrid.get(k).push(t);
    }
    this.reset();
  }

  reset() {
    // Toujours trois adversaires, seul ou à deux. skill : part de l'adhérence qu'ils osent exploiter.
    // La forme du jour et la place sur la grille sont tirées au sort : ce n'est pas toujours le même qui gagne.
    const form = [1, 0.985, 0.97].map((skill) => ({ skill, order: Math.random() })).sort((a, b) => a.order - b.order);
    const grid = [...Array(this.humans).fill({ skill: 0.97 }), ...form.map(({ skill }) => ({ skill }))];
    // Rangs de départ : seul, on part 3e ; à deux, côte à côte derrière les adversaires.
    const free = (this.humans === 2 ? [0, 1, 2] : [0, 1, 3]).map((slot) => ({ slot, order: Math.random() })).sort((a, b) => a.order - b.order);
    const slots = [...(this.humans === 2 ? [2, 3] : [2]), ...free.map((f) => f.slot)];
    this.cars = grid.map((g, i) => {
      const slot = slots[i], player = i < this.humans;
      const idx = (this.track.open ? this.track.start : this.track.n) - 4 - (this.humans === 2 && player ? 13 : slot * 4);
      const p = this.track.at(idx, slot % 2 ? -2.2 : 2.2);
      return {
        ...g, player, x: p.x, z: p.z, heading: p.heading, vx: 0, vz: 0,
        yaw: 0, steer: 0, idx, lap: this.track.open ? 0 : -1, splits: [], lat: 0, vf: 0, vl: 0, speed: 0, slip: 0, gear: 1, rpm: 0,
        braking: false, offroad: false, finish: null, stuck: 0, hit: 0, spin: 0, damage: 0, pull: 0, impacts: [], nitro: 0.6, boosting: false, picked: 0,
        cones: 0, topSpeed: 0, drift: 0, driftTotal: 0, driftHold: 0,
      };
    });
    this.players = this.cars.slice(0, this.humans);
    this.cones = this.track.cones.map((c) => ({ ...c, y: 0, vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, spin: 0, hit: false, lap: 0 }));
    this.bottles = this.track.bottles.map((b) => ({ ...b, wait: 0 }));
    this.repair = { ...this.track.repair, wait: 0 };
    this.time = 0;
    this.running = false;
  }

  gripAt(i) { return this.track.gripAt ? this.grip * this.track.gripAt[i] : this.grip; }

  // Part du parcours accomplie, de 0 à 1.
  fraction(c) { return clamp((this.progress(c) - (this.track.start ?? 0)) / this.goal, 0, 1); }

  // Obstacles des tronçons voisins de la voiture.
  reveal(c) {
    const size = 120, k = Math.floor(c.idx / size);
    for (let q = Math.max(0, k - 1); q <= Math.min(this.track.chunks - 1, k + 1); q++) {
      if (this.known.has(q)) continue; this.known.add(q);
      for (const t of this.track.chunk(q).solids) { const key = `${Math.floor(t.x / 10)},${Math.floor(t.z / 10)}`; if (!this.treeGrid.has(key)) this.treeGrid.set(key, []); this.treeGrid.get(key).push(t); }
    }
  }

  progress(c) { return c.lap * this.track.n + c.idx; }

  // Joueur le mieux placé : référence de l'IA et de la remise en place des cônes.
  leader() { return this.players.reduce((a, b) => (this.progress(b) > this.progress(a) ? b : a)); }

  ranking() {
    return [...this.cars].sort((a, b) => {
      if (a.finish !== null || b.finish !== null) return (a.finish ?? Infinity) - (b.finish ?? Infinity);
      return this.progress(b) - this.progress(a);
    });
  }

  // Classement complet : les voitures encore en piste terminent leur course dans une copie de la simulation.
  finalResults() {
    const copy = Object.assign(Object.create(Race.prototype), this, { cars: this.cars.map((c) => ({ ...c, impacts: [] })), cones: this.cones.map((k) => ({ ...k })), bottles: this.bottles.map((b) => ({ ...b })), repair: { ...this.repair } });
    copy.players = copy.cars.slice(0, this.humans);
    // Longue épreuve : temps des retardataires estimé à partir de leur moyenne, au lieu de simuler plusieurs minutes.
    if (this.track.open) return this.ranking().map((c) => ({ id: this.cars.indexOf(c), time: c.finish ?? this.time / Math.max(0.05, this.fraction(c)) })).sort((a, b) => a.time - b.time);
    const end = this.time + 150;
    while (copy.time < end && copy.cars.some((c) => c.finish === null)) copy.update(1 / 60, [], true);
    return copy.ranking().map((c) => ({ id: copy.cars.indexOf(c), time: c.finish }));
  }

  update(dt, inputs, autopilot = false) {
    const steps = Math.max(1, Math.ceil(dt * 120));
    for (let s = 0; s < steps; s++) this.step(dt / steps, inputs, autopilot);
  }

  step(dt, inputs, autopilot) {
    this.dt = dt;
    if (this.running) this.time += dt;
    this.cars.forEach((c, i) => {
      let inp = NO_INPUT;
      if (this.running) inp = c.player && !autopilot && c.finish === null ? inputs[i] : think(this, c);
      this.drive(c, inp, dt);
      this.collideWorld(c, dt);
    });
    this.collideCars();
    this.updateCones(dt);
    this.updateBottles(dt);
    this.score(dt);
  }

  drive(c, inp, dt) {
    let fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    c.speed = Math.hypot(c.vx, c.vz);
    c.offroad = Math.abs(c.lat) > this.track.halfWidth + 0.6;
    c.steer += (inp.steer - c.steer) * Math.min(1, dt * 7);
    let yawMax = Math.min(c.speed / 6, (25 * Math.sqrt(this.gripAt(c.idx))) / Math.max(c.speed, 1) + 0.12);
    if (inp.hand) yawMax *= 1.45;
    // Train avant faussé : la voiture tire d'un côté, d'autant plus qu'elle est abîmée.
    const yawTarget = clamp(c.steer + c.pull, -1, 1) * yawMax * (c.vf < -0.5 ? -1 : 1);
    c.yaw += (yawTarget - c.yaw) * Math.min(1, dt * (inp.hand ? 5 : 8));
    c.heading += (c.yaw + c.spin) * dt;
    c.spin *= Math.exp(-dt * 2.6);
    fx = Math.sin(c.heading); fz = Math.cos(c.heading);
    let vf = c.vx * fx + c.vz * fz;
    let vl = c.vx * fz - c.vz * fx;

    // Le goudron des zones habitées accroche davantage que la terre.
    const local = this.gripAt(c.idx), grip = local * (!this.track.open && this.track.paved[c.idx] && !c.offroad ? 1.15 : 1) * (1 - 0.12 * c.damage) * (inp.hand ? 1.3 : c.offroad ? 3 : 4.2);
    const lost = vl * (1 - Math.exp(-grip * dt));
    vl -= lost;
    if (vf > 0) vf += Math.abs(lost) * Math.min(1, Math.abs(vl) / (c.speed + 1)) * 0.45;

    c.boosting = !!inp.nitro && c.nitro > 0 && vf > 2 && !inp.brake;
    if (c.boosting) {
      vf += NITRO.push * Math.max(0, 1 - vf / 88) * dt;
      c.nitro = Math.max(0, c.nitro - NITRO.use * dt);
    }
    if (inp.throttle) vf += inp.throttle * 14.5 * (1 - 0.22 * c.damage) * Math.max(0, 1 - Math.max(vf, 0) / 76) * dt;
    if (inp.brake) {
      if (vf > 0.5) vf = Math.max(0, vf - inp.brake * 24 * Math.min(1, this.gripAt(c.idx) + 0.1) * dt);
      else vf = Math.max(-9, vf - inp.brake * 7 * dt);
    }
    if (inp.hand) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 5 * dt);
    vf -= (vf * Math.abs(vf) * 0.001 + vf * 0.02) * dt;
    if (!inp.throttle && !inp.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 1.8 * dt);
    if (c.offroad && Math.abs(vf) > 9) vf -= Math.sign(vf) * (Math.abs(vf) - 9) * 0.55 * dt;

    // Montées et descentes : la pesanteur freine ou entraîne la voiture.
    if (this.track.slope) vf -= 9.8 * 0.55 * this.track.slope[c.idx] * Math.cos(c.heading - Math.atan2(this.track.tx[c.idx], this.track.tz[c.idx])) * dt * (Math.abs(vf) > 1 ? 1 : 0);

    c.vx = fx * vf + fz * vl;
    c.vz = fz * vf - fx * vl;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    c.vf = vf; c.vl = vl;
    c.speed = Math.hypot(vf, vl);
    c.slip = c.speed > 5 && vf > 0 ? Math.atan2(Math.abs(vl), vf) : 0;
    c.braking = inp.brake > 0.1 && vf > 0.5;
    c.throttle = inp.throttle;
    c.stuck = inp.throttle > 0.3 && c.speed < 2 ? c.stuck + dt : 0;

    let g = 1;
    while (g < 6 && vf > GEARS[g]) g++;
    c.gear = vf < -0.5 ? 'R' : g;
    const rpm = vf < 0 ? -vf / 12 : 0.25 + 0.75 * ((vf - GEARS[g - 1] * 0.6) / (GEARS[g] - GEARS[g - 1] * 0.6));
    c.rpm += (clamp(rpm, 0.12, 1) - c.rpm) * Math.min(1, dt * 10);
  }

  collideWorld(c, dt) {
    const { track } = this;
    const prev = c.idx;
    c.idx = track.locate(c.x, c.z, prev);
    if (track.open) {
      this.reveal(c);
      if (c.finish === null) while (c.splits.length < track.checkpoints.length && c.idx >= track.checkpoints[c.splits.length]) c.splits.push(this.time);
      if (c.idx >= track.finish && c.finish === null) c.finish = this.time;
    } else if (prev - c.idx > track.n / 2) {
      c.lap++;
      if (c.lap >= LAPS && c.finish === null) c.finish = this.time;
    } else if (c.idx - prev > track.n / 2) c.lap--;
    c.lat = track.lateral(c.x, c.z, c.idx);
    c.hit = Math.max(0, c.hit - dt * 3);

    const side = c.lat > 0 ? 0 : 1, sign = side ? -1 : 1;
    const skew = Math.abs(Math.sin(c.heading - Math.atan2(track.tx[c.idx], track.tz[c.idx])));
    const limit = track.railOffset - 1 - skew * 1.2, over = Math.abs(c.lat) - limit;
    // Au-delà de 2 m on est passé derrière le rail : on ne téléporte pas.
    if (over > 0 && over < 2 && track.rail[side][c.idx]) {
      const nx = -track.tz[c.idx] * sign, nz = track.tx[c.idx] * sign;
      c.x += nx * over; c.z += nz * over;
      const s = Math.sin(c.heading), k = Math.cos(c.heading);
      // Coin de la caisse le plus enfoncé dans la glissière.
      const f = nx * s + nz * k > 0 ? -2.05 : 2.05, l = nx * k - nz * s > 0 ? -0.86 : 0.86;
      const hit = this.impact(c, nx, nz, c.x + s * f + k * l, c.z + k * f - s * l, 0.22, 0.3, 'rail');
      if (hit > 0) {
        // Le rail redresse la voiture dans le sens de la piste.
        const d = wrapAngle(Math.atan2(track.tx[c.idx], track.tz[c.idx]) - c.heading);
        if (Math.abs(d) < 1.3) c.heading += d * Math.min(0.25, hit * 0.03);
      }
    }

    // Arbres, mâts et cabine : trois cercles couvrent la longueur de la voiture.
    const gx = Math.floor(c.x / 10), gz = Math.floor(c.z / 10);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const t of this.treeGrid.get(`${gx + i},${gz + j}`) ?? []) {
        const tr = t.r ?? 0.3 * t.scale;
        if (Math.hypot(c.x - t.x, c.z - t.z) > tr + 3.2) continue;
        for (const o of [1.3, 0, -1.3]) {
          const ox = c.x + Math.sin(c.heading) * o, oz = c.z + Math.cos(c.heading) * o;
          const dx = ox - t.x, dz = oz - t.z, d = Math.hypot(dx, dz), rr = tr + 0.88;
          if (d >= rr || d < 1e-4) continue;
          const nx = dx / d, nz = dz / d;
          c.x += nx * (rr - d); c.z += nz * (rr - d);
          this.impact(c, nx, nz, t.x + nx * tr, t.z + nz * tr, 0.12, 0.35, t.r ? 'steel' : 'tree');
        }
      }
    }
    if (Math.abs(c.lat) > 38) this.respawn(c);
  }

  // Choc contre un obstacle fixe. (nx, nz) : direction qui repousse la voiture ; (px, pz) : point de contact.
  // bounce : restitution (faible, la tôle absorbe) ; friction : frottement le long de la surface.
  impact(c, nx, nz, px, pz, bounce, friction, kind) {
    const rx = px - c.x, rz = pz - c.z;
    // Vitesse du point de contact, rotation comprise.
    const w = c.yaw + c.spin, ux = c.vx + w * rz, uz = c.vz - w * rx, vn = -(ux * nx + uz * nz);
    if (vn <= 0) return 0;
    const lever = rz * nx - rx * nz, INERTIA = 2.4;
    const jn = ((1 + bounce) * vn) / (1 + (lever * lever) / INERTIA);
    const tx = -nz, tz = nx, vt = ux * tx + uz * tz, jt = clamp(-vt, -friction * jn, friction * jn);
    c.vx += nx * jn + tx * jt; c.vz += nz * jn + tz * jt;
    c.spin = clamp(c.spin + ((rz * (nx * jn + tx * jt) - rx * (nz * jn + tz * jt)) / INERTIA) * 0.55, -3.2, 3.2);
    this.record(c, nx, nz, px, pz, vn, Math.abs(vt), kind);
    return vn;
  }

  // Mémorise le choc (repère de la voiture) pour la tôle, les étincelles et le son ; accumule les dégâts.
  record(c, nx, nz, px, pz, power, slide, kind) {
    if (power > 2) c.hit = 1;
    if (power < 1.2 && slide < 6) return;
    const s = Math.sin(c.heading), k = Math.cos(c.heading), rx = px - c.x, rz = pz - c.z;
    const e = { x: rx * k - rz * s, z: rx * s + rz * k, nx: nx * k - nz * s, nz: nx * s + nz * k, px, pz, power, slide, kind };
    // Contact prolongé : un seul événement par image et par zone, le plus fort.
    const same = c.impacts.find((q) => q.kind === kind && Math.hypot(q.x - e.x, q.z - e.z) < 1);
    if (same) { if (power > same.power) Object.assign(same, e); } else if (c.impacts.length < 6) c.impacts.push(e);
    if (power > 4) {
      const add = Math.min(0.3, ((power - 4) / 24) ** 1.35 * 0.55);
      c.damage = Math.min(1, c.damage + add);
      if (e.z > 0.6) c.pull = clamp(c.pull + Math.sign(e.x || 1) * add * 0.16, -0.09, 0.09);
    }
  }

  respawn(c) {
    const p = this.track.at(c.idx, clamp(this.track.line.offset[c.idx], -2, 2));
    Object.assign(c, { x: p.x, z: p.z, heading: p.heading, vx: 0, vz: 0, vf: 0, vl: 0, yaw: 0, spin: 0, stuck: 0, lat: 0 });
  }

  collideCars() {
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      if (Math.hypot(a.x - b.x, a.z - b.z) > 5) continue;
      // Deux cercles par voiture (avant / arrière).
      for (const oa of [1.05, -1.05]) for (const ob of [1.05, -1.05]) {
        const dx = b.x + Math.sin(b.heading) * ob - a.x - Math.sin(a.heading) * oa;
        const dz = b.z + Math.cos(b.heading) * ob - a.z - Math.cos(a.heading) * oa;
        const d = Math.hypot(dx, dz);
        if (d >= 1.9 || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d, push = (1.9 - d) / 2;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rel < 0) {
          const imp = rel * 0.6, px = a.x + Math.sin(a.heading) * oa + nx * 0.95, pz = a.z + Math.cos(a.heading) * oa + nz * 0.95;
          a.vx += nx * imp; a.vz += nz * imp; b.vx -= nx * imp; b.vz -= nz * imp;
          // Mise en travers selon le point touché.
          a.spin = clamp(a.spin + ((pz - a.z) * nx - (px - a.x) * nz) * imp * 0.12, -2, 2);
          b.spin = clamp(b.spin - ((pz - b.z) * nx - (px - b.x) * nz) * imp * 0.12, -2, 2);
          this.record(a, -nx, -nz, px, pz, -rel * 0.6, 0, 'car'); this.record(b, nx, nz, px, pz, -rel * 0.6, 0, 'car');
        }
      }
    }
  }

  updateBottles(dt) {
    // Réparation : prise seulement par une voiture abîmée, revient après un tour environ.
    const kit = this.repair;
    // Épreuve en ligne : la bouteille suivante remplace celle que le joueur de tête a dépassée.
    if (this.track.repairs && kit.i < this.leader().idx - 25) { const next = this.track.repairs.find((r) => r.i > this.leader().idx); if (next) Object.assign(kit, next, { wait: 0 }); }
    if (kit.wait > 0) kit.wait -= dt;
    else if (this.running) {
      const c = this.cars.find((q) => q.damage > 0.03 && Math.hypot(q.x - kit.x, q.z - kit.z) < 2.2);
      if (c) { kit.wait = 45; c.damage = 0; c.pull = 0; c.repaired = true; }
    }
    for (const b of this.bottles) {
      if (b.wait > 0) { b.wait -= dt; continue; }
      const c = this.cars.find((q) => Math.hypot(q.x - b.x, q.z - b.z) < 2.1);
      if (!c || !this.running) continue;
      b.wait = NITRO.respawn; c.nitro = Math.min(1, c.nitro + NITRO.bottle); c.picked++;
    }
  }

  updateCones(dt) {
    for (const k of this.cones) {
      if (!k.hit) {
        for (const c of this.cars) {
          const dx = k.x - c.x, dz = k.z - c.z;
          if (dx * dx + dz * dz > 9) continue;
          const s = Math.sin(c.heading), co = Math.cos(c.heading);
          if (Math.abs(dx * s + dz * co) > 2.4 || Math.abs(dx * co - dz * s) > 1.15) continue;
          k.hit = true; k.lap = this.leader().lap; k.age = 0;
          k.vx = c.vx * 0.9 + dx * 2; k.vz = c.vz * 0.9 + dz * 2;
          k.vy = 2.5 + c.speed * 0.13; k.spin = 5 + c.speed * 0.3;
          if (c.player && this.running && c.finish === null) c.cones++;
          break;
        }
        continue;
      }
      k.age += dt;
      if (k.age < 5) {
        k.vy -= 14 * dt; k.y += k.vy * dt;
        if (k.y < 0) { k.y = 0; k.vy *= -0.4; k.vx *= 0.6; k.vz *= 0.6; k.spin *= 0.6; }
        k.x += k.vx * dt; k.z += k.vz * dt; k.rx += k.spin * dt; k.rz += k.spin * 0.6 * dt;
      } else if (this.leader().lap > k.lap) {
        // Remis en place au tour suivant.
        const o = this.track.cones[this.cones.indexOf(k)];
        Object.assign(k, { x: o.x, z: o.z, y: 0, rx: 0, rz: 0, hit: false });
      }
    }
  }

  score(dt) {
    if (!this.running) return;
    for (const p of this.players) {
      if (p.finish !== null) continue;
      p.topSpeed = Math.max(p.topSpeed, p.vf * 3.6);
      if (p.slip > 0.24 && p.speed > 9) {
        if (p.driftHold <= 0) p.drift = 0;
        p.drift += p.speed * dt;
        p.driftTotal += p.speed * dt;
        p.driftHold = 1.5;
        p.nitro = Math.min(1, p.nitro + p.speed * dt * NITRO.drift);
      } else p.driftHold -= dt;
    }
  }
}
