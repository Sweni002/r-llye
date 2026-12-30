// Pilotage des adversaires. Ils utilisent la même physique que les joueurs : tout vient des décisions.
export const AI = {
  lateral: 24, // accélération latérale visée en virage (m/s², sur gravier)
  braking: 10.7, // décélération prise en compte pour freiner tard
  look: 0.73, // anticipation, en secondes
  gain: 3.4, // fermeté de correction de trajectoire
  feed: 0.09, // part de braquage donnée d'avance par la courbure du virage
  drift: 0.27, // poids de la trajectoire réelle (par rapport au nez de la voiture)
};
// Niveaux : part de l'adhérence et du freinage exploitée, puissance, usage de la NOS, défense de position.
export const LEVELS = {
  facile: { name: 'Facile', lateral: 0.6, braking: 0.7, power: 0.72, nitro: 0, defend: false },
  normal: { name: 'Normal', lateral: 0.8, braking: 0.85, power: 0.88, nitro: 0.4, defend: false },
  difficile: { name: 'Difficile', lateral: 1, braking: 1, power: 1, nitro: 0.8, defend: true },
  expert: { name: 'Expert', lateral: 1.22, braking: 1.1, power: 1, nitro: 1, defend: true },
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Trajectoire idéale : la courbe la plus tendue possible dans la largeur de la piste (extérieur → corde → extérieur).
export function racingLine(track) {
  const { n, px, pz, tx, tz, halfWidth } = track, m = Math.round(n / 5), max = halfWidth - 1.5;
  const at = Array.from({ length: m }, (_, k) => Math.round((k * n) / m) % n), e = new Float32Array(m);
  const X = (k) => px[at[k]] + tz[at[k]] * e[k], Z = (k) => pz[at[k]] - tx[at[k]] * e[k];
  const open = !!track.open;
  // Épreuve en ligne : extrémités fixes, et convergence locale donc moins de passes.
  for (let it = 0; it < (open ? 420 : 1500); it++) for (let k = open ? 2 : 0; k < (open ? m - 2 : m); k++) {
    const a = (k + m - 2) % m, b = (k + m - 1) % m, c = (k + 1) % m, d = (k + 2) % m, i = at[k];
    const x = (4 * (X(b) + X(c)) - X(a) - X(d)) / 6, z = (4 * (Z(b) + Z(c)) - Z(a) - Z(d)) / 6;
    const want = (x - px[i]) * tz[i] - (z - pz[i]) * tx[i];
    e[k] = clamp(e[k] + (want - e[k]) * 1.3, -max, max);
  }
  const offset = new Float32Array(n), curvature = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const f = (i * m) / n, k = Math.floor(f), t = f - k;
    const [a, b, c, d] = [-1, 0, 1, 2].map((o) => e[open ? clamp(k + o, 0, m - 1) : (k + o + m) % m]);
    offset[i] = clamp(b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))), -max, max);
  }
  const P = (i) => { const j = open ? clamp(i, 0, n - 1) : (i + n) % n; return [px[j] + tz[j] * offset[j], pz[j] - tx[j] * offset[j]]; };
  for (let i = 0; i < n; i++) {
    const [ax, az] = P(i - 4), [bx, bz] = P(i), [cx, cz] = P(i + 4);
    const ux = bx - ax, uz = bz - az, vx = cx - bx, vz = cz - bz;
    curvature[i] = wrap(Math.atan2(vx, vz) - Math.atan2(ux, uz)) / ((Math.hypot(ux, uz) + Math.hypot(vx, vz)) / 2);
  }
  return { offset, curvature };
}

export function think(race, c) {
  const level = c.player ? LEVELS.difficile : LEVELS[race.level];
  const { track } = race, { n, step, halfWidth, line, open } = track, grip = race.gripAt(c.idx), at = (i) => (open ? Math.min(n - 1, i) : i % n);
  const v = Math.max(c.speed, 1), room = halfWidth - 1.1;

  // Coincé : marche arrière en braquant à l'opposé, puis remise en piste si cela ne suffit pas.
  if (c.stuck > 0.9 && !c.reverse) { c.reverse = 1.1; c.fails = (c.fails ?? 0) + 1; }
  if (c.speed > 9) c.fails = 0;
  if (c.fails > 2) { c.fails = 0; c.reverse = 0; race.respawn(c); }

  // Circulation : dépasser, laisser la place, défendre.
  let want = 0, limit = Infinity;
  const base = line.offset[c.idx];
  for (const o of race.cars) {
    if (o === c) continue;
    let gap = o.idx - c.idx;
    if (!open) { if (gap > n / 2) gap -= n; else if (gap < -n / 2) gap += n; }
    gap *= step;
    const closing = c.vf - o.vf, side = o.lat - c.lat;
    if (gap > 1 && gap < 9 + Math.max(0, closing) * 1.3 && closing > -3) {
      const ahead = line.offset[at(c.idx + Math.round(gap / step))];
      if (Math.abs(o.lat - (ahead + (c.dodge ?? 0))) < 2.5) {
        // Choisit le côté libre qui éloigne le moins de la trajectoire idéale.
        const options = [o.lat + 2.7, o.lat - 2.7].filter((l) => Math.abs(l) < room
          && !race.cars.some((q) => q !== c && q !== o && Math.abs(q.lat - l) < 2.2 && Math.abs(((q.idx - o.idx) * step)) < 7));
        if (options.length) {
          const score = (l) => Math.abs(l - ahead) + 0.5 * Math.abs(l - c.lat);
          want = options.reduce((a, b) => (score(b) < score(a) ? b : a)) - ahead;
        }
        if (Math.abs(side) < 2 && gap < 5.5 + Math.max(0, closing) * 0.35) limit = Math.min(limit, o.vf + 1);
      }
    } else if (Math.abs(gap) <= 4.6 && Math.abs(side) < 2.5) {
      want = clamp(c.lat - Math.sign(side || 1) * 0.9, -room, room) - base;
    } else if (level.defend && o.player && !c.player && gap < -4.6 && gap > -16 && closing < 2.5 && Math.abs(track.curvature[c.idx]) < 0.012 && !want) {
      // Ligne droite : ferme en partie la porte au joueur qui revient.
      want = clamp((o.lat - base) * 0.6, -2.4, 2.4);
    }
  }
  // Bouteille de NOS proche de la trajectoire : petit détour si le réservoir est entamé.
  if (!want && level.nitro > 0.5 && !c.player && c.nitro < 0.55) for (const b of race.bottles) {
    const ahead = (b.i - c.idx + n) % n;
    if (b.wait > 0 || ahead < 4 || ahead > 32) continue;
    const lat = track.lateral(b.x, b.z, b.i), off = lat - line.offset[b.i];
    if (Math.abs(off) < 3.6 && Math.abs(track.curvature[b.i]) < 0.02) want = off;
  }
  c.dodge = (c.dodge ?? 0) + (want - (c.dodge ?? 0)) * race.dt * (want ? 3.2 : 1.3);

  // Vitesse maximale compatible avec chacun des virages à venir.
  let vmax = 90;
  const lateral = (grip < 0.8 ? Math.min(1.03, level.lateral) : level.lateral) * AI.lateral * grip ** 0.75 * c.skill, braking = level.braking * AI.braking * Math.min(1, grip + 0.1);
  const reach = Math.min(70, Math.ceil((v * v) / (2 * braking) / step) + 8);
  for (let k = 0; k < reach; k += 2) {
    const i = at(c.idx + k), tight = Math.abs(line.curvature[i]) + Math.abs(c.dodge) * 0.0012;
    vmax = Math.min(vmax, Math.sqrt(lateral / Math.max(tight, 0.002) + 2 * braking * k * step));
  }
  vmax = Math.min(vmax, limit) * (c.finish !== null ? 0.6 : 1);
  // Après l'arrivée d'une épreuve en ligne : décélération jusqu'à l'arrêt au bout de la route.
  if (open && c.finish !== null) vmax = Math.min(vmax, Math.sqrt(Math.max(0, n - 30 - c.idx) * step * 6));

  // Direction : courbure de la trajectoire + correction vers un point visé devant la voiture.
  const far = (6 + v * AI.look) / step, i = at(c.idx + Math.round(far));
  const p = track.at(c.idx + far, clamp(line.offset[i] + c.dodge, -room, room));
  const travel = Math.atan2(Math.sin(c.heading) * 6 + c.vx * AI.drift, Math.cos(c.heading) * 6 + c.vz * AI.drift);
  const diff = wrap(Math.atan2(p.x - c.x, p.z - c.z) - travel);
  const yawMax = Math.min(v / 6, (25 * Math.sqrt(grip)) / v + 0.12);
  const steer = clamp((AI.feed * line.curvature[at(c.idx + Math.round((v * 0.15) / step))] * v) / yawMax + diff * AI.gain, -1, 1);

  if (c.reverse > 0) {
    c.reverse -= race.dt; c.stuck = 0;
    if (c.reverse <= 0) c.reverse = 0;
    return { throttle: 0, brake: 1, steer: -Math.sign(diff || 1), hand: false };
  }
  const dv = vmax - c.vf;
  // NOS : gardée pour les lignes droites, sans circulation juste devant.
  const straight = dv > 9 && c.slip < 0.12 && Math.abs(c.steer) < 0.35 && limit > 200;
  const nitro = level.nitro > 0 && straight && (c.boosting ? c.nitro > 0.02 : c.nitro > 1.15 - level.nitro);
  // En forte glisse, on dose l'accélérateur au lieu d'insister.
  const slide = clamp(1.5 - c.slip * 1.6, 0.35, 1);
  return { throttle: clamp(dv * 0.7, 0, 1) * slide * level.power, nitro, brake: clamp(-dv * 0.35 - 0.15, 0, 1), steer, hand: false };
}
