import { CatmullRomCurve3, Vector3 } from 'three';
import { racingLine } from './ai.js';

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
  collines: (x, z) => 9 + 9 * Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.018) + 4 * Math.sin(x * 0.05 + z * 0.037),
  // Plateaux à flancs raides.
  mesas: (x, z) => {
    const v = Math.sin(x * 0.019 + 0.8) * Math.cos(z * 0.022 + 0.5) + 0.35 * Math.sin(x * 0.051 - z * 0.043);
    return 2 + 26 * smooth(0.02, 0.22, v) + 20 * smooth(0.42, 0.58, v) + 1.5 * Math.sin(x * 0.09) * Math.cos(z * 0.08);
  },
  montagnes: (x, z) => {
    const v = Math.abs(Math.sin(x * 0.013 + 0.4) * Math.cos(z * 0.015 + 1)) + 0.4 * Math.abs(Math.sin(x * 0.037 + z * 0.029)) + 0.12 * Math.sin(x * 0.11 - z * 0.09);
    return 6 + 46 * v;
  },
};

const makeCurve = (map) => new CatmullRomCurve3(map.points.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal');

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
      return Math.sqrt(bd);
    },
    height(x, z, dist) {
      return base(x, z) + hills(x, z) * smooth(halfWidth + 9, 95, dist);
    },
  };
  track.line = racingLine(track);
  track.trees = plantTrees(track);
  track.cones = placeCones(track);
  return track;
}

function plantTrees(track) {
  const { density, seed } = track.map, HALF_WIDTH = track.halfWidth;
  const rnd = mulberry32(seed), trees = [];
  const add = (x, z, min) => {
    const d = track.distance(x, z);
    if (d < min) return;
    trees.push({ x, z, d, y: track.height(x, z, d), scale: 0.75 + rnd() * 0.7, rot: rnd() * 6.28, kind: Math.floor(rnd() * 3), tint: rnd() });
  };
  const p = {};
  for (let i = 0; i < track.n; i += 3) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.62 * density) {
        track.at(i + rnd() * 3, side * (HALF_WIDTH + 5 + rnd() * 6), p);
        add(p.x, p.z, HALF_WIDTH + 4.5);
      }
      if (rnd() < 0.75 * density) {
        track.at(i + rnd() * 3, side * (HALF_WIDTH + 13 + rnd() * 45), p);
        add(p.x, p.z, HALF_WIDTH + 10);
      }
    }
  }
  return trees;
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
