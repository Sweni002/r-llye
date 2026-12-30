import { CatmullRomCurve3, Vector3 } from 'three';
import { racingLine } from './ai.js';
import { placeBuildings } from './city.js';
import { placeDecor } from './decor.js';
import { placeCliffs, ridges } from './winter.js';

export function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Relief lointain, absent au bord de la piste.
const HILLS = {
  plat: () => 0,
  collines: (x, z) => 9 + 9 * Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.018) + 4 * Math.sin(x * 0.05 + z * 0.037),
  // Plateaux à flancs raides.
  mesas: (x, z) => {
    const v = Math.sin(x * 0.019 + 0.8) * Math.cos(z * 0.022 + 0.5) + 0.35 * Math.sin(x * 0.051 - z * 0.043);
    return 2 + 26 * smooth(0.02, 0.22, v) + 20 * smooth(0.42, 0.58, v) + 1.5 * Math.sin(x * 0.09) * Math.cos(z * 0.08);
  },
  // Massif alpin : crêtes fractales ; la partie haute est ajoutée au loin par height().
  massif: (x, z) => 5 + 34 * ridges(x * 0.0085 + 3.7, z * 0.0085 + 1.9),
  montagnes: (x, z) => {
    const v = Math.abs(Math.sin(x * 0.013 + 0.4) * Math.cos(z * 0.015 + 1)) + 0.4 * Math.abs(Math.sin(x * 0.037 + z * 0.029)) + 0.12 * Math.sin(x * 0.11 - z * 0.09);
    return 6 + 46 * v;
  },
};

// Allonge un tracé : agrandi autour de son centre, puis enrichi de virages entre ses points d'origine.
// L'amplitude baisse jusqu'à ce que tout soit prenable et qu'aucune portion n'en frôle une autre.
const longer = new Map();
function expand(map) {
  if (longer.has(map.id)) return longer.get(map.id);
  const k = map.city ? 1.4 : 1.5, big = map.points.map(([x, z]) => [x * k, (z + 40) * k - 40]), n = big.length;
  let best = big;
  if (!map.city) for (const amp of [24, 19, 15, 11, 7]) {
    const rnd = mulberry32(map.seed * 3 + 1), pts = [];
    big.forEach(([x, z], i) => {
      const [u, v] = big[(i + 1) % n], l = Math.hypot(u - x, v - z), side = (i % 2 ? 1 : -1) * (0.55 + rnd() * 0.45);
      pts.push([x, z]);
      // Ligne de départ laissée droite.
      if (i > 1 && i < n - 2 && l > 70) pts.push([(x + u) / 2 + ((v - z) / l) * amp * side, (z + v) / 2 - ((u - x) / l) * amp * side]);
    });
    if (drivable(pts)) { best = pts; break; }
  }
  longer.set(map.id, best);
  return best;
}

function drivable(pts) {
  const c = new CatmullRomCurve3(pts.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal'), n = Math.round(c.getLength() / 5), P = c.getSpacedPoints(n).slice(0, n);
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 2) % n], p = P[i], b = P[(i + 2) % n], ux = p.x - a.x, uz = p.z - a.z, vx = b.x - p.x, vz = b.z - p.z;
    if (Math.abs(Math.atan2(vx * uz - vz * ux, vx * ux + vz * uz)) / 10 > 1 / 23) return false;
    for (let j = i + 24; j < n - 24 + Math.min(0, i - 24) + 24 && j - i < n - 24; j += 2) if (Math.hypot(P[i].x - P[j].x, P[i].z - P[j].z) < 66) return false;
  }
  return true;
}

const makeCurve = (map) => new CatmullRomCurve3(expand(map).map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal');

// Aperçu léger pour le menu : longueur, tracé et cadre.
export function outline(map) {
  const curve = makeCurve(map), pts = curve.getPoints(140);
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z), m = 26;
  const x0 = Math.min(...xs) - m, z0 = Math.min(...zs) - m;
  return {
    km: curve.getLength() / 1000,
    path: `M${pts.map((p) => `${p.x.toFixed(0)},${p.z.toFixed(0)}`).join('L')}Z`,
    box: `${x0} ${z0} ${Math.max(...xs) + m - x0} ${Math.max(...zs) + m - z0}`,
  };
}

export function createTrack(map) {
  const { halfWidth, relief } = map;
  // Relief doux commun à la route et au terrain : la route colle toujours au sol.
  const base = (x, z) => relief * (5 * Math.sin(x * 0.012 + 0.6) + 4 * Math.cos(z * 0.014) + 1.5 * Math.sin((x + z) * 0.021));
  const hills = HILLS[map.hills];
  const curve = makeCurve(map);
  curve.arcLengthDivisions = 2000;
  const length = curve.getLength();
  const n = Math.round(length / 2);
  const step = length / n;
  const px = new Float32Array(n), pz = new Float32Array(n);
  const tx = new Float32Array(n), tz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = curve.getPointAt(i / n);
    px[i] = p.x; pz[i] = p.z;
  }
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, b = (i + 1) % n;
    const dx = px[b] - px[a], dz = pz[b] - pz[a], l = Math.hypot(dx, dz);
    tx[i] = dx / l; tz[i] = dz / l;
  }
  // Courbure signée (positive = virage à gauche), lissée sur ~14 m.
  const raw = new Float32Array(n), curvature = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const b = (i + 1) % n;
    raw[i] = (tx[b] * tz[i] - tz[b] * tx[i]) / step;
  }
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = -3; k <= 3; k++) s += raw[(i + k + n) % n];
    curvature[i] = s / 7;
  }
  // Rails à l'extérieur des virages : rail[côté][i], 0 = gauche, 1 = droite.
  const rail = [new Uint8Array(n), new Uint8Array(n)];
  for (let i = 0; i < n; i++) {
    if (Math.abs(curvature[i]) < 0.011) continue;
    const side = curvature[i] > 0 ? 1 : 0;
    for (let k = -9; k <= 9; k++) rail[side][(i + k + n) % n] = 1;
  }
  // En ville, des murets bordent toute la rue.
  if (map.city) rail.forEach((r) => r.fill(1));

  const track = {
    map, halfWidth, railOffset: halfWidth + 2, base,
    n, step, length, px, pz, tx, tz, curvature, rail,
    // Point à la position i (réel), décalé de `lat` mètres vers la gauche.
    at(i, lat = 0, out = {}) {
      const f = ((i % n) + n) % n, a = Math.floor(f) % n, b = (a + 1) % n, t = f - Math.floor(f);
      const dx = tx[a] + (tx[b] - tx[a]) * t, dz = tz[a] + (tz[b] - tz[a]) * t;
      out.x = px[a] + (px[b] - px[a]) * t + dz * lat;
      out.z = pz[a] + (pz[b] - pz[a]) * t - dx * lat;
      out.heading = Math.atan2(dx, dz);
      return out;
    },
    // Recherche locale autour de l'index connu : empêche de « sauter » un bout de piste.
    locate(x, z, hint, range = 12) {
      let best = hint, bd = Infinity;
      for (let k = -range; k <= range; k++) {
        const i = (hint + k + n) % n;
        const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    },
    lateral(x, z, i) {
      return (x - px[i]) * tz[i] - (z - pz[i]) * tx[i];
    },
    distance(x, z) {
      // Balayage grossier puis affiné : ~8 fois moins de calculs qu'un parcours complet.
      let bd = Infinity, best = 0;
      const test = (i) => {
        const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
        if (d < bd) { bd = d; best = i; }
      };
      for (let i = 0; i < n; i += 9) test(i);
      for (let k = -8, c = best; k <= 8; k++) test((c + k + n) % n);
      track.last = best;
      return Math.sqrt(bd);
    },
    height(x, z, dist) {
      let rise = smooth(halfWidth + 9, 95, dist);
      // Les rues adjacentes entaillent le relief : elles restent à niveau.
      if (rise > 0) for (const j of track.junctions) {
        const dx = x - j.x, dz = z - j.z, along = dx * j.ux + dz * j.uz, across = Math.abs(dx * j.uz - dz * j.ux);
        if (along > -5 && along < j.length + 25 && across < 22) rise *= Math.max(smooth(6.5, 22, across), smooth(j.length - 4, j.length + 25, along));
      }
      // Hauts sommets en retrait, pour une vraie profondeur de paysage.
      const summit = map.hills === 'massif' ? 175 * ridges(x * 0.0031 + 8.3, z * 0.0031 - 4.1) * smooth(70, 330, dist) : 0;
      return base(x, z) + hills(x, z) * rise + summit;
    },
  };
  track.line = racingLine(track);
  // Zones successives le long du tour : chaque circuit a son propre enchaînement de paysages.
  const order = map.city ? ['ville'] : ZONES[map.decor ?? 'campagne'], turn = map.seed % order.length, cut = (i) => Math.floor((((i % n) + n) % n) / n * order.length);
  track.zone = (i) => order[(cut(i) + turn) % order.length];
  // Portions goudronnées dans les zones habitées et industrielles des circuits en terre.
  track.paved = Uint8Array.from({ length: n }, (_, i) => (!map.city && !map.road.lines && !map.snow && !map.wet && ['industriel', 'hameau'].includes(track.zone(i)) ? 1 : 0));
  track.junctions = [];
  track.junctions = placeJunctions(track);
  // Couloirs des rues adjacentes, réservés avant de placer le reste ; la barrière est solide.
  track.lamps = [];
  track.cliffs = map.hills === 'massif' ? placeCliffs(track) : [];
  const lanes = [...track.cliffs.flatMap((c) => Array.from({ length: Math.ceil((c.to - c.from) / 3) }, (_, k) => { const p = track.at(c.from + k * 3, c.side * (halfWidth + 10.5)); return { kind: 'paroi', x: p.x, z: p.z, r: 6 }; })), ...track.junctions.flatMap((j) => [
    ...Array.from({ length: Math.ceil(j.length / 8) }, (_, k) => ({ kind: 'voie', open: true, x: j.x + j.ux * (4 + k * 8), z: j.z + j.uz * (4 + k * 8), r: 5.2 })),
    ...[-4.4, -2.2, 0, 2.2, 4.4].map((a) => ({ kind: 'barriere', x: j.x + j.ux * 2.4 + j.uz * a, z: j.z + j.uz * 2.4 - j.ux * a, r: 0.75 })),
  ])];
  track.structures = lanes;
  track.buildings = map.city ? placeBuildings(track) : [];
  if (!map.city) track.structures = [...lanes, ...placeStructures(track)];
  // Décor des abords : chaque objet est aussi un obstacle solide, contourné par les arbres.
  track.decor = map.city ? { list: [], bridges: [] } : placeDecor(track, track.structures);
  track.structures.push(...track.decor.list);
  // La galerie est bordée de glissières.
  const gallery = track.decor.gallery;
  if (gallery) for (let i = gallery.from; i <= gallery.to; i++) { rail[0][i] = 1; rail[1][i] = 1; }
  track.trees = plantTrees(track);
  track.notes = paceNotes(track);
  track.cones = placeCones(track);
  track.bottles = placeBottles(track);
  // Une seule bouteille de réparation par circuit, à l'opposé du départ.
  const kit = Math.round(n * 0.53), spot = track.at(kit, track.curvature[kit] > 0 ? 2.4 : -2.4);
  track.repair = { i: kit, x: spot.x, z: spot.z };
  return track;
}

// Équipements de la zone de départ : cabine de chronométrage et mâts d'éclairage.
// Enchaînements de paysages, du plus boisé au plus construit.
const ZONES = {
  campagne: ['bois', 'hameau', 'plaine', 'eolien', 'industriel', 'rochers', 'bois', 'public', 'nature'],
  industriel: ['industriel', 'bois', 'hameau', 'eolien', 'industriel', 'public', 'plaine', 'rochers', 'bois'],
  desert: ['rochers', 'industriel', 'plaine', 'hameau', 'eolien', 'nature', 'industriel', 'public', 'rochers'],
  nord: ['bois', 'hameau', 'rochers', 'industriel', 'eolien', 'bois', 'public', 'nature', 'hameau'],
  tropiques: ['bois', 'hameau', 'public', 'plaine', 'rochers', 'bois', 'industriel', 'hameau', 'eolien'],
  mine: ['rochers', 'industriel', 'nature', 'hameau', 'industriel', 'rochers', 'public', 'plaine', 'eolien'],
};

// Intersections : rues adjacentes barrées, réparties sur le tour, côté dégagé.
function placeJunctions(track) {
  const rnd = mulberry32(track.map.seed + 31), list = [], want = track.map.city ? 9 : 7;
  for (let t = 0; t < 400 && list.length < want; t++) {
    const i = Math.floor(24 + rnd() * (track.n - 48)), side = rnd() < 0.5 ? -1 : 1, length = track.map.city ? 60 : 52;
    let bend = 0; for (let k = -5; k <= 5; k++) bend = Math.max(bend, Math.abs(track.curvature[(i + k + track.n) % track.n]));
    if (bend > 0.012 || list.some((j) => Math.min(Math.abs(j.i - i), track.n - Math.abs(j.i - i)) < track.n / (want + 3))) continue;
    const p = track.at(i, side * track.halfWidth), ux = Math.cos(p.heading) * side, uz = -Math.sin(p.heading) * side;
    let clear = true;
    for (let d = 14; d <= length + 8 && clear; d += 6) if (track.distance(p.x + ux * d, p.z + uz * d) < track.halfWidth + Math.min(d - 1, 13)) clear = false;
    if (!clear) continue;
    if (!track.map.city) for (let k = -4; k <= 4; k++) track.rail[side > 0 ? 0 : 1][(i + k + track.n) % track.n] = 0;
    list.push({ i, side, x: p.x, z: p.z, ux, uz, heading: p.heading, length, half: track.map.city ? 5.5 : 4.6 });
  }
  return list;
}

function placeStructures(track) {
  const list = [], add = (kind, i, side, off, r) => {
    const p = track.at((i + track.n) % track.n, side * (track.halfWidth + off));
    list.push({ kind, side, x: p.x, z: p.z, heading: p.heading, r });
  };
  // Hameaux : deux à quatre maisons groupées, en retrait de la piste, là où le terrain le permet.
  const rnd = mulberry32(track.map.seed + 500), { houses = 20 } = track.map;
  let built = 0;
  for (let tries = 0; tries < 140 && built < houses; tries++) {
    const i = 25 + rnd() * (track.n - 60), side = rnd() < 0.5 ? -1 : 1, group = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < group && built < houses; k++) {
      const p = track.at(i + k * (7.5 + rnd() * 2), side * (track.halfWidth + 12.5 + rnd() * 5 + (k % 2) * 6));
      if (track.distance(p.x, p.z) < track.halfWidth + 11.5 || [...list, ...track.structures].some((s) => Math.hypot(s.x - p.x, s.z - p.z) < s.r + 9.2)) continue;
      if (tries < 60 && track.zone(i) !== 'hameau') break;
      list.push({ kind: 'house', side, x: p.x, z: p.z, heading: p.heading + (rnd() - 0.5) * 0.5, r: 4.3, variant: Math.floor(rnd() * 2), tint: rnd() });
      built++;
    }
  }
  add('booth', 7, 1, 7.4, 3.1);
  add('tower', 16, -1, 5.6, 1.5); add('tower', -12, 1, 5.6, 1.5); add('tower', -14, -1, 5.6, 1.5);
  return list;
}

function plantTrees(track) {
  // Arbres d'alignement sur les trottoirs.
  if (track.map.city) {
    const list = [], rnd = mulberry32(track.map.seed), p = {};
    for (let i = 10; i < track.n; i += 13) for (const side of [1, -1]) {
      if (rnd() < 0.35) continue;
      track.at(i, side * (track.halfWidth + 4.6), p);
      list.push({ x: p.x, z: p.z, d: track.halfWidth + 4.6, y: track.base(p.x, p.z) + 0.2, scale: 0.58 + rnd() * 0.2, rot: rnd() * 6.28, kind: Math.floor(rnd() * 3), tint: rnd() });
    }
    return list;
  }
  const { density, seed } = track.map, HALF_WIDTH = track.halfWidth;
  const rnd = mulberry32(seed), trees = [];
  const add = (x, z, min) => {
    const d = track.distance(x, z), g = track.decor.gallery;
    if (g && d < HALF_WIDTH + 11 && track.last > g.from - 5 && track.last < g.to + 5) return;
    if (d < min || track.structures.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 4.5)) return;
    trees.push({ x, z, d, y: track.height(x, z, d), scale: 0.75 + rnd() * 0.7, rot: rnd() * 6.28, kind: Math.floor(rnd() * 3), tint: rnd() });
  };
  const p = {};
  // Densité selon la zone : forêt serrée dans les bois, arbres isolés dans la plaine et la friche.
  const THICK = { bois: 1.55, nature: 0.95, hameau: 0.6, plaine: 0.16, industriel: 0.34, eolien: 0.12, rochers: 0.5, public: 0.42 };
  for (let i = 0; i < track.n; i += 3) {
    const thick = density * THICK[track.zone(i)];
    for (const side of [-1, 1]) {
      if (thick > 1 && rnd() < thick - 0.8) { track.at(i + rnd() * 3, side * (HALF_WIDTH + 9 + rnd() * 16), p); add(p.x, p.z, HALF_WIDTH + 7); }
      if (rnd() < 0.62 * thick) {
        track.at(i + rnd() * 3, side * (HALF_WIDTH + 5 + rnd() * 6), p);
        add(p.x, p.z, HALF_WIDTH + 4.5);
      }
      if (rnd() < 0.75 * thick) {
        track.at(i + rnd() * 3, side * (HALF_WIDTH + 13 + rnd() * 45), p);
        add(p.x, p.z, HALF_WIDTH + 10);
      }
    }
  }
  return trees;
}

// Bouteilles de NOS : sept par tour, tantôt à gauche, tantôt à droite, à l'écart des cônes.
function placeBottles(track) {
  return Array.from({ length: 9 }, (_, k) => {
    const i = Math.round(track.n * (0.08 + k / 9.7)), lat = [2.6, -2.6, 0.4, -3, 3, -0.6, 2, -2, 1][k], p = track.at(i, lat);
    return { i, x: p.x, z: p.z };
  });
}

// Notes de copilote : virages du tour, sens et chiffre (1 = épingle, 6 = très rapide) selon le rayon le plus serré.
function paceNotes(track) {
  const { n, curvature: k, step } = track, notes = [], turning = (i) => Math.abs(k[(i + n) % n]) > 1 / 150;
  for (let i = 0; i < n; i++) {
    if (!turning(i) || (turning(i - 1) && Math.sign(k[(i - 1 + n) % n]) === Math.sign(k[i]))) continue;
    let j = i, tight = 0;
    while (j - i < n / 2 && turning(j) && Math.sign(k[j % n]) === Math.sign(k[i])) { tight = Math.max(tight, Math.abs(k[j % n])); j++; }
    if ((j - i) * step < 9) continue;
    const r = 1 / tight;
    notes.push({ i, end: j, dir: k[i] > 0 ? 'L' : 'R', grade: r < 24 ? 1 : r < 33 ? 2 : r < 44 ? 3 : r < 60 ? 4 : r < 88 ? 5 : 6, long: (j - i) * step > 60 });
  }
  return notes;
}

function placeCones(track) {
  const cones = [], p = {};
  // Neuf groupes de cinq cônes : file en bord de piste ou petit slalom.
  for (let g = 0; g < 9; g++) {
    const start = Math.round(track.n * (0.06 + g / 9.6));
    for (let k = 0; k < 5; k++) {
      const lat = g % 3 === 2 ? (k % 2 ? 1.8 : -1.8) : (g % 2 ? 1 : -1) * 4.4;
      const i = start + k * (g % 3 === 2 ? 6 : 3);
      track.at(i, lat, p);
      cones.push({ i, x: p.x, z: p.z });
    }
  }
  return cones;
}
