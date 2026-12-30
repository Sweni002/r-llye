import { racingLine } from '../ai.js';
import { SURFACES } from './catalog.js';
import { scatter } from './scatter.js';

// Tracé d'une épreuve en ligne : généré à partir d'une graine, toujours identique d'une partie à l'autre.
// Aucun rendu ici : la simulation et les tests s'en servent sans carte graphique.
export const STEP = 2, CHUNK = 120; // un tronçon = 120 points = 240 m
const LEAD = 200, TAIL = 320, CELL = 40;

export function random(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const hash = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, z) { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b); }

// Caractère de la route par paysage : part de virages serrés, longueur des lignes droites, épingles.
const STYLE = {
  ville: { straight: [50, 190], radius: [17, 34], turn: [0.7, 1.5], hair: 0, width: 5 }, bourg: { straight: [60, 200], radius: [34, 90], turn: [0.3, 0.9], hair: 0, width: 5 }, hauts: { straight: [30, 190], radius: [28, 120], turn: [0.4, 1.4], hair: 0.13, width: 5 },
  riziere: { straight: [60, 260], radius: [38, 140], turn: [0.3, 1], hair: 0, width: 4.7 }, pins: { straight: [30, 160], radius: [26, 90], turn: [0.4, 1.3], hair: 0.12, width: 4.7 }, foret: { straight: [30, 150], radius: [24, 85], turn: [0.4, 1.4], hair: 0.12, width: 4.7 },
  foretseche: { straight: [80, 360], radius: [50, 180], turn: [0.25, 0.8], hair: 0, width: 5 }, savane: { straight: [140, 640], radius: [90, 380], turn: [0.15, 0.7], hair: 0, width: 5.6 }, baobab: { straight: [160, 620], radius: [100, 380], turn: [0.12, 0.5], hair: 0, width: 5.6 },
  cote: { straight: [70, 300], radius: [48, 200], turn: [0.25, 0.8], hair: 0, width: 5 }, canyon: { straight: [40, 220], radius: [24, 100], turn: [0.4, 1.4], hair: 0.14, width: 5 }, epineux: { straight: [110, 480], radius: [70, 280], turn: [0.2, 0.7], hair: 0, width: 5.2 }, plantation: { straight: [50, 220], radius: [34, 120], turn: [0.3, 1], hair: 0.03, width: 4.8 },
};
// Relief : grandes ondulations, crêtes, pente maximale de la route.
const RELIEF = { plat: [7, 0, 0.03], doux: [26, 6, 0.055], collines: [58, 30, 0.085], montagne: [120, 95, 0.115] };

// Découpe du parcours en paysages ; un village tous les 4 à 7 km sur les longues étapes.
function sections(def, n, rnd) {
  const biome = new Array(n), list = [], start = LEAD / STEP, len = (def.km * 1000) / STEP;
  for (let i = 0; i < n; i++) biome[i] = def.flow[clamp(Math.floor(((i - start) / len) * def.flow.length), 0, def.flow.length - 1)];
  const add = (from, to, kind, name) => { for (let i = Math.max(0, from); i < Math.min(n, to); i++) biome[i] = kind; list.push({ from, to, kind, name }); };
  // Agglomérations : réparties de façon à finir dans la dernière citée.
  const T = def.towns, built = (i) => ['ville', 'bourg'].includes(biome[clamp(i, 0, n - 1)]); let from = -1;
  for (let i = 0; i <= n; i++) { const b = i < n && built(i); if (b && from < 0) from = i; if (!b && from >= 0) { list.push({ from, to: i, kind: biome[from] }); from = -1; } }
  // Un « bourg » ne dépasse pas 900 m : au-delà, la campagne reprend.
  for (const s of list) if (s.kind === 'bourg' && s.to - s.from > 450) { const last = s.to > n - 260, a = last ? s.to - 450 : s.from, b = a + 450, near = biome[clamp(last ? s.from - 1 : s.to, 0, n - 1)]; for (let i = s.from; i < s.to; i++) if (i < a || i >= b) biome[i] = built(clamp(last ? s.from - 1 : s.to, 0, n - 1)) ? 'riziere' : near; s.from = a; s.to = b; }
  list.forEach((s, k) => { s.name = T[Math.min(T.length - 1, Math.round((k / Math.max(1, list.length - 1)) * (T.length - 1)))]; });
  for (let i = start + 1400 + Math.floor(rnd() * 900); i < start + len - 1500; i += 2000 + Math.floor(rnd() * 1500)) { const m = 120 + Math.floor(rnd() * 130); let free = true; for (let k = -500; k < m + 500; k += 50) if (built(i + k)) free = false; if (free) add(i, i + m, 'bourg'); }
  return { biome, towns: list.sort((a, b) => a.from - b.from) };
}

function centreline(def, biome, n, rnd) {
  const k = new Float32Array(n), cap = (-def.cap * Math.PI) / 180, f1 = rnd() * 6, f2 = rnd() * 6; let i = Math.round((LEAD + 120) / STEP), h = 0, side = rnd() < 0.5 ? 1 : -1;
  const bearing = (j) => 0.55 * Math.sin((j * STEP) / 3300 + f1) - 0.55 * Math.sin(f1) + 0.3 * Math.sin((j * STEP) / 1370 + f2) - 0.3 * Math.sin(f2), pick = ([a, b]) => a + rnd() * (b - a), end = n - Math.round((TAIL + 90) / STEP);
  const arc = (to, r) => { const d = to - h, m = Math.max(4, Math.round((Math.abs(d) * r) / STEP)); if (i + m > end) { i = n; return; } for (let q = 0; q < m; q++) k[i + q] = d / (m * STEP); i += m; h = to; };
  while (i < end) {
    const s = STYLE[biome[i]], B = bearing(i);
    if (s.hair && rnd() < s.hair && def.relief !== 'plat') {
      // Lacets : traverses à flanc reliées par des épingles.
      const turns = 3 + Math.floor(rnd() * 4); arc(B + side * 1.36, 26 + rnd() * 16);
      for (let q = 0; q < turns && i < end; q++) { i += Math.round((50 + rnd() * 90) / STEP); side = -side; arc(B + side * (1.3 + rnd() * 0.1), 16.5 + rnd() * 4); }
      i += Math.round((30 + rnd() * 40) / STEP); arc(B + side * 0.3, 40 + rnd() * 30); continue;
    }
    i += Math.round(pick(s.straight) * (rnd() < 0.2 ? 1.6 : 1) / STEP);
    if (i >= end) break;
    side = Math.abs(h - B) > 0.9 ? -Math.sign(h - B) : rnd() < 0.62 ? -side : side;
    // Enchaînement en S une fois sur trois.
    const to = clamp(h + side * pick(s.turn), B - 1.25, B + 1.25); arc(to, pick(s.radius) * (rnd() < 0.25 ? 1.7 : 1));
    if (rnd() < 0.33 && i < end) { side = -side; arc(clamp(h + side * pick(s.turn) * 0.8, B - 1.25, B + 1.25), pick(s.radius)); }
  }
  // Transitions progressives (clothoïdes) : deux moyennes glissantes de 14 m.
  for (let pass = 0; pass < 2; pass++) { const c = Float32Array.from(k); let sum = 0; for (let j = -3; j <= 3; j++) sum += c[Math.max(0, j)]; for (let j = 0; j < n; j++) { k[j] = sum / 7; sum += c[Math.min(n - 1, j + 4)] - c[Math.max(0, j - 3)]; } }
  const px = new Float64Array(n), pz = new Float64Array(n), tx = new Float32Array(n), tz = new Float32Array(n); let a = cap, x = 0, z = 0;
  for (let j = 0; j < n; j++) { px[j] = x; pz[j] = z; tx[j] = Math.sin(a); tz[j] = Math.cos(a); const m = a + (k[j] * STEP) / 2; x += Math.sin(m) * STEP; z += Math.cos(m) * STEP; a += k[j] * STEP; }
  // Origine au milieu du parcours : coordonnées plus petites, donc plus précises à l'affichage.
  const ox = Math.round((px[0] + px[n - 1]) / 2), oz = Math.round((pz[0] + pz[n - 1]) / 2); for (let j = 0; j < n; j++) { px[j] -= ox; pz[j] -= oz; }
  return { px, pz, tx, tz, curvature: k };
}

const cellKey = (x, z, c) => (Math.floor(x / c) + 40000) * 80000 + Math.floor(z / c) + 40000;
function index(px, pz, n, every, cell) { const g = new Map(); for (let i = 0; i < n; i += every) { const k = cellKey(px[i], pz[i], cell); let l = g.get(k); if (!l) g.set(k, (l = [])); l.push(i); } return g; }

function crosses({ px, pz }, n, grid) {
  for (let i = 0; i < n; i += 4) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get(cellKey(px[i] + a * CELL, pz[i] + b * CELL, CELL)) ?? []) if (j - i > 26 && (px[i] - px[j]) ** 2 + (pz[i] - pz[j]) ** 2 < 25 * 25) return true;
  return false;
}

const plans = new Map();
// Géométrie seule (carte du menu) : tracé validé, sans croisement.
export function plan(def) {
  if (plans.has(def.id)) return plans.get(def.id);
  const n = Math.round((def.km * 1000 + LEAD + TAIL) / STEP) + 1; let out;
  for (let t = 0; t < 60; t++) { const rnd = random(def.seed + t * 101), { biome, towns } = sections(def, n, rnd), line = centreline(def, biome, n, rnd), grid = index(line.px, line.pz, n, 2, CELL); out = { ...line, biome, towns, grid, n, tries: t }; if (!crosses(line, n, grid)) break; }
  if (plans.size > 6) plans.delete(plans.keys().next().value);
  plans.set(def.id, out); return out;
}

export function stageOutline(def) {
  const p = plan(def), pts = [], every = Math.max(1, Math.round(p.n / 420)); for (let i = LEAD / STEP; i < p.n - TAIL / STEP; i += every) pts.push([p.px[i], p.pz[i]]);
  const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs), m = Math.max(w, h) * 0.06;
  return { km: def.km, start: pts[0], end: pts.at(-1), size: Math.max(w, h), path: `M${pts.map((q) => q.map((v) => v.toFixed(0)).join(',')).join('L')}`, box: `${Math.min(...xs) - m} ${Math.min(...zs) - m} ${w + 2 * m} ${h + 2 * m}` };
}

export function createStage(map) {
  const def = map.def, p = plan(def), { px, pz, tx, tz, curvature, biome, grid, n } = p, rnd = random(def.seed + 5), [A, R, grade] = RELIEF[def.relief], sx = def.seed * 13.7, sz = def.seed * 7.1;
  const start = LEAD / STEP, finish = start + Math.round((def.km * 1000) / STEP), halfWidth = 5, coast = !!def.sea;
  const ridge = (x, z) => { const v = 1 - Math.abs(noise(x, z) * 2 - 1); return v * v; };
  // Terrain naturel, avant l'influence de la route.
  const natural = (x, z) => { const u = x + sx, v = z + sz; let y = 6 + A * (noise(u / 1500, v / 1500) + 0.5 * noise(u / 610 + 9, v / 610) - 0.35) + 5 * noise(u / 120, v / 120); if (R) y += R * (ridge(u / 830 + 3, v / 830) * 0.65 + 0.35 * ridge(u / 330, v / 330 + 5)) * noise(u / 2300 + 2, v / 2300); return coast ? Math.max(y * 0.8, 3.2 + noise(u / 90, v / 90) * 2) : y; };
  // Profil en long : le terrain adouci, puis pente bornée dans les deux sens.
  const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = natural(px[i], pz[i]);
  const average = (r) => { const s = new Float64Array(n + 1); for (let i = 0; i < n; i++) s[i + 1] = s[i] + y[i]; for (let i = 0; i < n; i++) { const a = Math.max(0, i - r), b = Math.min(n, i + r + 1); y[i] = (s[b] - s[a]) / (b - a); } };
  average(24); average(24); const g = grade * STEP, F = Float32Array.from(y), G = Float32Array.from(y);
  for (let i = 1; i < n; i++) F[i] = clamp(y[i], F[i - 1] - g, F[i - 1] + g); for (let i = n - 2; i >= 0; i--) G[i] = clamp(y[i], G[i + 1] - g, G[i + 1] + g); for (let i = 0; i < n; i++) y[i] = (F[i] + G[i]) / 2;
  average(8); average(8);
  const slope = new Float32Array(n); for (let i = 0; i < n; i++) slope[i] = (y[Math.min(n - 1, i + 2)] - y[Math.max(0, i - 2)]) / (4 * STEP);
  // Revêtements : bandes de 600 à 2 500 m ; la ville garde le premier revêtement.
  const surface = new Array(n), S = def.surfaces, cut = []; for (let i = 0, q = 0; i < n; q++) { const m = 300 + Math.floor(rnd() * (S.length > 1 ? 950 : 5000)), part = clamp(((i - start) / (finish - start)) * S.length + (rnd() - 0.5) * 1.1, 0, S.length - 0.01), s = q ? S[Math.floor(part)] : S[0]; for (let j = i; j < Math.min(n, i + m); j++) surface[j] = s; if (q && s !== surface[i - 1]) cut.push(i); i += m; }
  const gripAt = Float32Array.from(surface, (s) => SURFACES[s].grip * (map.wet ? 0.93 : 1)), paved = Uint8Array.from(surface, (s) => (SURFACES[s].tar ? 1 : 0));
  // Mer : d'un côté de la route sur les portions littorales, montée progressive.
  const sea = new Float32Array(n); if (coast) { for (let i = 0; i < n; i++) sea[i] = biome[i] === 'cote' ? 1 : 0; const s = new Float64Array(n + 1); for (let i = 0; i < n; i++) s[i + 1] = s[i] + sea[i]; for (let i = 0; i < n; i++) { const a = Math.max(0, i - 90), b = Math.min(n, i + 91); sea[i] = (s[b] - s[a]) / (b - a); } }
  // Rivières et ponts, sur des portions presque droites.
  const rivers = [], gap = ['foret', 'riziere', 'cote', 'plantation'].some((b) => def.flow.includes(b)) ? 1300 : 2600;
  for (let i = start + 260; i < finish - 200; i += 40) { if (rivers.length && i - rivers.at(-1).i < gap * (0.6 + rivers.length % 3 * 0.35)) continue; let ok = !['ville', 'bourg', 'baobab'].includes(biome[i]) && sea[i] < 0.05; for (let k = -34; k <= 34 && ok; k += 2) if (Math.abs(curvature[i + k]) > 0.004) ok = false; if (!ok) continue; const width = 14 + rnd() * 26, a = (rnd() - 0.5) * 0.5, c = Math.cos(a), s = Math.sin(a); rivers.push({ i, x: px[i], z: pz[i], tx: tx[i] * c - tz[i] * s, tz: tz[i] * c + tx[i] * s, width, level: coast ? Math.max(0.2, y[i] - 5.2) : y[i] - 5.2, half: Math.ceil((width / 2 + 13) / STEP), phase: rnd() * 6 }); }
  const bridge = new Uint8Array(n); for (const r of rivers) for (let k = -r.half; k <= r.half; k++) bridge[r.i + k] = 1;

  const wrapI = (i) => clamp(i, 0, n - 1), wide = index(px, pz, n, 32, 600), hit = { i: 0, d: 0, lat: 0, y: 0, far: false };
  // Point de route le plus proche, et hauteur de route pondérée par la distance (douce entre deux lacets).
  function nearest(x, z, soft = false) {
    let bd = Infinity, best = -1, W = 0, H = 0; const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), r = soft ? 2 : 1;
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const l = grid.get((cx + a + 40000) * 80000 + cz + b + 40000); if (l) for (const i of l) { const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2; if (d < bd) { bd = d; best = i; } if (soft) { const w = 1 / ((d + 4) * (d + 4)); W += w; H += w * y[i]; } } }
    hit.far = best < 0;
    if (best < 0) { const u = Math.floor(x / 600), v = Math.floor(z / 600); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of wide.get((u + a + 40000) * 80000 + v + b + 40000) ?? []) { const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2; if (d < bd) { bd = d; best = i; } } if (best >= 0) for (const w of [16, 8, 4, 2]) for (const i of [best - w, best + w]) if (i >= 0 && i < n) { const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2; if (d < bd) { bd = d; best = i; } } }
    else for (const i of [best - 1, best + 1]) if (i >= 0 && i < n) { const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2; if (d < bd) { bd = d; best = i; } }
    hit.i = best; hit.d = Math.sqrt(bd); hit.lat = best < 0 ? 0 : (x - px[best]) * tz[best] - (z - pz[best]) * tx[best]; hit.y = W ? H / W : 0; return hit;
  }
  const roadY = (x, z, i) => { const along = clamp(((x - px[i]) * tx[i] + (z - pz[i]) * tz[i]) / STEP, -1, 1), j = wrapI(i + (along < 0 ? -1 : 1)); return y[i] + (y[j] - y[i]) * Math.abs(along); };
  // Terrain fini : remblais et déblais, terrasses des rizières, lit des rivières, mer. Laisse le point proche dans track.hit.
  // pad : marge en mètres pour les dalles lointaines, dont la maille est plus large que la route.
  function ground(x, z, pad = 0) {
    const q = nearest(x, z, true); let h = natural(x, z);
    if (q.i >= 0) {
      const { i, d } = q, b = biome[i];
      if (!q.far) { if (b === 'riziere') { const s = 1.5, t = h / s, f = Math.floor(t); h = mix(h, s * (f + smooth(0.82, 1, t - f)), 1 - smooth(60, 78, d)); } const away = Math.max(0, d - halfWidth - 4.5 - pad), W = Math.min(clamp(12 + Math.abs(h - q.y) * 1.6, 14, 62), 70 - pad); h = mix(q.y, h, smooth(0, W, away)); h -= (0.32 + pad * 0.03) * (1 - smooth(halfWidth + 2.2 + pad, halfWidth + 6.5 + pad, d)); }
      if (sea[i] > 0) { const out = q.lat * def.sea; h = mix(h, -7, sea[i] * smooth(24, 85 + 2.4 * Math.max(0, h), out)); }
    }
    for (const r of rivers) { const dx = x - r.x, dz = z - r.z, along = dx * r.tz - dz * r.tx; if (Math.abs(along) > 430) continue; const across = Math.abs(dx * r.tx + dz * r.tz - 16 * (Math.sin(along / 47 + r.phase) - Math.sin(r.phase))); const bank = r.width / 2 + 13, low = r.level + 0.7; if (h < low) h = mix(h, low, (1 - smooth(bank, bank + 60, across)) * (1 - smooth(330, 430, Math.abs(along)))); if (across > bank) continue; const bed = r.level - 1.6, k = (1 - smooth(r.width / 2 - 2, r.width / 2 + 13, across)) * (1 - smooth(300, 430, Math.abs(along))); if (h > bed) h = mix(h, bed, k); }
    return h;
  }

  const rail = [new Uint8Array(n), new Uint8Array(n)];
  for (let i = 12; i < n - 12; i++) { const k = curvature[i], b = biome[i]; if (Math.abs(k) > 0.02 && !['ville', 'savane', 'riziere', 'baobab'].includes(b) && (grade > 0.06)) { const s = k > 0 ? 1 : 0; for (let q = -6; q <= 6; q++) rail[s][i + q] = 1; } if (bridge[i]) rail[0][i] = rail[1][i] = 1; }
  const track = {
    map, def, open: true, halfWidth, railOffset: halfWidth + 2, n, step: STEP, length: def.km * 1000, start, finish, px, pz, tx, tz, y, slope, curvature, rail, biome, surface, gripAt, paved, sea, rivers, bridge, towns: p.towns, hit, nearest, ground, natural,
    at(i, lat = 0, out = {}) { const f = clamp(i, 0, n - 1.001), a = Math.floor(f), b = a + 1, t = f - a, dx = mix(tx[a], tx[b], t), dz = mix(tz[a], tz[b], t); out.x = mix(px[a], px[b], t) + dz * lat; out.z = mix(pz[a], pz[b], t) - dx * lat; out.heading = Math.atan2(dx, dz); return out; },
    locate(x, z, hint, range = 12) { let best = hint, bd = Infinity; for (let i = Math.max(0, hint - range); i <= Math.min(n - 1, hint + range); i++) { const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2; if (d < bd) { bd = d; best = i; } } return best; },
    lateral: (x, z, i) => (x - px[i]) * tz[i] - (z - pz[i]) * tx[i],
    distance(x, z) { const q = nearest(x, z); track.last = Math.max(0, q.i); return q.i < 0 ? 1e4 : q.d; },
    base(x, z) { const q = nearest(x, z); return q.i < 0 ? natural(x, z) : roadY(x, z, q.i); },
    height(x, z) { const q = nearest(x, z), i = q.i, d = q.d; if (i < 0) return natural(x, z); const r = roadY(x, z, i); if (d < halfWidth + 1.2 || bridge[i]) return r; return mix(r, ground(x, z), smooth(halfWidth + 1.2, halfWidth + 4.5, d)); },
    zone: () => 'nature', junctions: [], structures: [], trees: [], buildings: [], lamps: [], cliffs: [], decor: { list: [], bridges: [] }, cones: [],
  };
  track.line = racingLine(track);
  // Contrôles de passage tous les 2,5 à 4 km, à l'écart des ponts.
  const parts = Math.max(3, Math.round(def.km / 3.4)), marks = []; for (let k = 1; k < parts; k++) { let i = start + Math.round(((finish - start) * k) / parts); while (bridge[i] || bridge[i + 6] || bridge[i - 6]) i += 6; marks.push(i); } track.checkpoints = [...marks, finish];
  const items = (every, from, lat) => { const l = []; for (let i = from; i < finish - 60; i += every) { const o = lat(l.length), q = track.at(i, o); l.push({ i, x: q.x, z: q.z, y: y[i] }); } return l; };
  track.bottles = items(clamp(Math.round((finish - start) / 90), 260, 480), start + 170, (k) => [2, -2, 0.4, -2.4, 2.4][k % 5]); track.repairs = items(Math.round((finish - start) / Math.max(1, Math.round(def.km / 9)) / 1), start + Math.round((finish - start) / Math.max(1, Math.round(def.km / 9)) * 0.55), (k) => (k % 2 ? 2 : -2)); track.repair = track.repairs[0];
  track.notes = notes(track); track.chunks = Math.ceil(n / CHUNK); const cache = new Map();
  // Décor d'un tronçon : calculé à la demande, identique pour la physique et l'affichage.
  track.chunk = (k) => { if (!cache.has(k)) cache.set(k, scatter(track, k)); return cache.get(k); };
  return track;
}

function notes({ n, curvature: k }) {
  const out = [], on = (i) => i >= 0 && i < n && Math.abs(k[i]) > 1 / 170;
  for (let i = 0; i < n; i++) { if (!on(i) || (on(i - 1) && Math.sign(k[i - 1]) === Math.sign(k[i]))) continue; let j = i, tight = 0; while (on(j) && Math.sign(k[j]) === Math.sign(k[i])) { tight = Math.max(tight, Math.abs(k[j])); j++; } if ((j - i) * STEP < 9) continue; const r = 1 / tight; out.push({ i, end: j, dir: k[i] > 0 ? 'L' : 'R', grade: r < 24 ? 1 : r < 33 ? 2 : r < 44 ? 3 : r < 60 ? 4 : r < 88 ? 5 : 6, long: (j - i) * STEP > 60 }); }
  return out;
}
