import { CHUNK, STEP, noise, random } from './route.js';

// Contenu d'un tronçon de 240 m : plantes, maisons, habitants, bêtes, panneaux. Données pures, sans rendu.
// Flore : [espèce, nombre par tronçon, distance mini et maxi au bord, taille mini et maxi, rayon solide].
export const FLORA = {
  ville: [['ash', 7, 7, 26, 0.5, 0.8, 0.3], ['palm', 4, 5, 20, 0.7, 1, 0.25]], bourg: [['oak', 9, 14, 60, 0.6, 1, 0.3], ['banane', 12, 9, 40, 0.8, 1.2, 0], ['bush', 26, 5, 40, 0.5, 1, 0]],
  hauts: [['ash', 10, 12, 110, 0.6, 1.1, 0.3], ['pine', 7, 16, 120, 0.7, 1.1, 0.3], ['rock', 14, 7, 80, 0.4, 1.8, 0.9], ['bush', 40, 4, 60, 0.4, 0.9, 0]], riziere: [['banane', 9, 6, 40, 0.8, 1.2, 0], ['ash', 7, 14, 100, 0.6, 1, 0.3], ['bush', 22, 4, 30, 0.4, 0.8, 0]],
  pins: [['pine', 150, 5, 110, 0.7, 1.35, 0.3], ['bush', 34, 4, 40, 0.5, 1, 0], ['rock', 6, 6, 50, 0.4, 1.2, 0.9]], foret: [['oak', 74, 5, 100, 0.85, 1.6, 0.35], ['ash', 34, 5, 80, 0.8, 1.5, 0.3], ['palm', 18, 5, 60, 0.8, 1.2, 0.25], ['ravinala', 16, 5, 60, 0.8, 1.2, 0.3], ['bush', 90, 3.6, 40, 0.7, 1.4, 0]],
  foretseche: [['ash', 80, 6, 100, 0.6, 1.1, 0.3], ['baobab', 4, 12, 90, 0.6, 1, 1.2], ['bush', 80, 4, 50, 0.6, 1.1, 0]], savane: [['ash', 7, 14, 150, 0.6, 1, 0.3], ['palm', 9, 10, 130, 0.8, 1.2, 0.25], ['rock', 5, 8, 90, 0.4, 1.4, 0.9], ['bush', 40, 4, 80, 0.5, 1, 0]],
  baobab: [['baobab', 15, 5.5, 110, 0.85, 1.25, 1.4], ['palm', 4, 14, 100, 0.8, 1.1, 0.25], ['bush', 36, 4, 70, 0.5, 1, 0]], cote: [['palm', 66, 5, 75, 0.8, 1.25, 0.25], ['bush', 34, 4, 40, 0.6, 1.1, 0], ['ravinala', 5, 8, 60, 0.8, 1.1, 0.3]],
  canyon: [['rock', 60, 5.5, 110, 0.6, 4.6, 0.95], ['ash', 5, 10, 90, 0.5, 0.9, 0.3], ['bush', 34, 4, 50, 0.4, 0.8, 0]], epineux: [['pieuvre', 46, 6, 100, 0.7, 1.3, 0.35], ['cactus', 12, 6, 70, 0.6, 1, 0.35], ['baobab', 3, 12, 80, 0.5, 0.8, 1.1], ['bush', 60, 4, 60, 0.5, 1, 0]],
  plantation: [['ravinala', 14, 6, 60, 0.8, 1.2, 0.3], ['banane', 52, 5, 60, 0.9, 1.4, 0], ['oak', 20, 7, 90, 0.7, 1.2, 0.35], ['palm', 14, 6, 80, 0.8, 1.2, 0.25], ['bush', 50, 4, 40, 0.6, 1.1, 0]],
};
const TUFTS = { ville: 40, bourg: 260, hauts: 1100, riziere: 700, pins: 380, foret: 420, foretseche: 520, savane: 1700, baobab: 1300, cote: 320, canyon: 420, epineux: 520, plantation: 560 };
// Emprise des maisons : [demi-largeur sur rue, demi-profondeur].
export const FOOT = { merina: [3.6, 3], ouest: [2.6, 2.1], est: [2.8, 2.2], immeuble: [5.4, 5], boutique: [3.6, 3.2], eglise: [4.4, 8] };

export function scatter(track, k) {
  const { n, def, halfWidth: hw, biome, sea, bridge, start, finish } = track, from = k * CHUNK, to = Math.min(n - 1, from + CHUNK), rnd = random(def.seed * 7 + k * 7919), out = { k, from, to, flora: [], houses: [], people: [], cattle: [], cars: [], stalls: [], poles: [], signs: [], stones: [], solids: [], lamps: [], tufts: [] }, p = {};
  const kind = (i) => biome[Math.min(n - 1, Math.max(0, Math.round(i)))], busy = [], free = (x, z, r) => !busy.some((b) => (b.x - x) ** 2 + (b.z - z) ** 2 < (b.r + r) ** 2), gates = [start, ...track.checkpoints], gate = (i) => gates.some((g) => Math.abs(g - i) < 9);
  const solid = (x, z, r, what) => out.solids.push({ x, z, r, kind: what });
  const wet = (i, lat) => bridge[Math.round(i)] || (sea[Math.round(i)] > 0.1 && lat * def.sea > 30 / (0.4 + sea[Math.round(i)]));
  // Maisons sur rue : rangs serrés en ville, plus lâches au village, deuxième rang en retrait.
  for (const side of [1, -1]) for (let i = from + rnd() * 6; i < to - 2;) {
    const b = kind(i), town = b === 'ville'; if (b !== 'ville' && b !== 'bourg') { i += 6; continue; }
    const r = rnd(), style = town ? (r < 0.42 ? 'immeuble' : r < 0.72 ? 'boutique' : def.house === 'merina' ? 'merina' : 'boutique') : r < 0.07 ? 'eglise' : r < 0.24 ? 'boutique' : def.house, [w, d] = FOOT[style];
    i += w / STEP; const off = hw + (town ? 3.4 : 5 + rnd() * 3.5) + d; track.at(i, side * off, p);
    if (i < to && !gate(i) && !wet(i, side * off) && Math.abs(track.curvature[Math.round(i)]) < 0.045 && track.distance(p.x, p.z) > hw + d + 1.6 && free(p.x, p.z, Math.max(w, d) * 0.8)) { const h = { style, x: p.x, z: p.z, heading: p.heading - (side * Math.PI) / 2, side, i, tint: rnd(), floors: style === 'immeuble' ? 2 + Math.floor(rnd() * 3) : 1, v: Math.floor(rnd() * 3) }; out.houses.push(h); busy.push({ x: p.x, z: p.z, r: Math.hypot(w, d) }); const c = Math.sin(h.heading), s = Math.cos(h.heading), long = w >= d; for (const q of [-1, 0, 1]) solid(p.x + (long ? s : c) * q * Math.abs(w - d) * (q ? 1 : 0), p.z + (long ? -c : s) * q * Math.abs(w - d) * (q ? 1 : 0), Math.min(w, d), 'maison');
      if (rnd() < (town ? 0.75 : 0.45)) { track.at(i + rnd() * 24, side * (off + d + 9 + rnd() * 8), p); const st = def.house, f = FOOT[st]; if (track.distance(p.x, p.z) > hw + 9 && free(p.x, p.z, f[0]) && !wet(i, side * off)) { out.houses.push({ style: st, x: p.x, z: p.z, heading: p.heading - (side * Math.PI) / 2 + (rnd() - 0.5) * 0.6, side, i, tint: rnd(), floors: 1, v: Math.floor(rnd() * 3) }); busy.push({ x: p.x, z: p.z, r: 4.6 }); } } }
    i += (w + (town ? 0.5 + rnd() * 1.6 : 3 + rnd() * 9)) / STEP;
  }
  // Marchés, taxis-brousse à l'arrêt, habitants : au bord, jamais sur la chaussée.
  for (let i = from + 3; i < to - 3; i += 3) {
    const b = kind(i), lively = b === 'ville' ? 0.55 : b === 'bourg' ? 0.5 : 0, i0 = Math.round(i); if (bridge[i0]) continue;
    if (lively && rnd() < lively * 0.24 && !gate(i)) { const side = rnd() < 0.5 ? 1 : -1; track.at(i, side * (hw + 3.4), p); if (free(p.x, p.z, 1.3)) { out.stalls.push({ ...p, heading: p.heading - (side * Math.PI) / 2, tint: rnd() }); busy.push({ x: p.x, z: p.z, r: 1.5 }); solid(p.x, p.z, 1, 'etal'); } }
    else if (lively && rnd() < 0.07 && !gate(i)) { const side = rnd() < 0.5 ? 1 : -1; track.at(i, side * (hw + 2.9), p); if (free(p.x, p.z, 2.6)) { out.cars.push({ ...p, tint: rnd(), v: rnd() < 0.55 ? 0 : 1 }); busy.push({ x: p.x, z: p.z, r: 2.8 }); for (const q of [-1.4, 0, 1.4]) solid(p.x + Math.sin(p.heading) * q, p.z + Math.cos(p.heading) * q, 0.95, 'voiture'); } }
    const crowd = Math.min(...gates.map((g) => Math.abs(g - i))) < 22 ? 4 : lively && rnd() < 0.5 ? 1 + (rnd() < 0.4 ? 1 : 0) : Math.abs(track.curvature[i0]) > 0.035 && rnd() < 0.3 ? 2 : rnd() < 0.012 ? 1 : 0;
    for (let q = 0; q < crowd; q++) { const side = rnd() < 0.5 ? 1 : -1; track.at(i + rnd() * 3, side * (hw + 3.6 + rnd() * 3.2), p); if (free(p.x, p.z, 0.4) && !wet(i, 0)) out.people.push({ ...p, heading: p.heading - (side * Math.PI) / 2 + (rnd() - 0.5) * 1.2, t: rnd(), h: 0.9 + rnd() * 0.16 }); }
    if (['savane', 'hauts', 'riziere', 'baobab', 'epineux'].includes(b) && rnd() < 0.018) { const side = rnd() < 0.5 ? 1 : -1, d = 12 + rnd() * 34; for (let q = 0; q < 3 + rnd() * 6; q++) { track.at(i + (rnd() - 0.5) * 12, side * (hw + d + (rnd() - 0.5) * 14), p); if (track.distance(p.x, p.z) > hw + 7 && !wet(i, side * d)) out.cattle.push({ x: p.x, z: p.z, heading: rnd() * 6.28, t: rnd(), s: 0.85 + rnd() * 0.3 }); } }
  }
  // Flore, éclaircie par un bruit pour former bosquets et clairières.
  for (const b of new Set([kind(from), kind((from + to) / 2), kind(to)])) for (const [sp, count, dmin, dmax, s0, s1, r] of FLORA[b]) for (let q = 0; q < count; q++) {
    const i = from + rnd() * (to - from), side = rnd() < 0.5 ? 1 : -1, d = dmin + (dmax - dmin) * rnd() ** 1.7, t = rnd(), s = s0 + (s1 - s0) * (sp === 'rock' ? rnd() ** 2.2 : rnd()), rot = rnd() * 6.28; if (kind(i) !== b || wet(i, side * (hw + d))) continue;
    track.at(i, side * (hw + d), p); if (sp !== 'baobab' && b !== 'pins' && noise(p.x / 38, p.z / 38) < 0.3) continue;
    const size = r * s, near = track.nearest(p.x, p.z); if (near.i < 0 || near.d < hw + Math.max(dmin * 0.85, size + 2.4) || !free(p.x, p.z, 1 + size)) continue; if (track.rivers.some((v) => Math.abs((p.x - v.x) * v.tz - (p.z - v.z) * v.tx) < 430 && Math.abs((p.x - v.x) * v.tx + (p.z - v.z) * v.tz) < v.width / 2 + 28)) continue;
    out.flora.push({ sp, x: p.x, z: p.z, s, rot, t }); if (r && d < 34) solid(p.x, p.z, size, sp === 'rock' ? 'rocher' : 'arbre');
  }
  const grass = TUFTS[kind((from + to) / 2)]; for (let q = 0; q < grass; q++) { const i = from + rnd() * (to - from), side = rnd() < 0.5 ? 1 : -1, u = rnd(); out.tufts.push({ i, lat: side * (hw + 2.2 + u * u * 20), s: 0.5 + rnd() * 0.8, r: rnd() * 3.14, t: rnd() }); }
  // Bornes kilométriques, poteaux, balises de virage, entrées d'agglomération.
  for (let i = from; i < to; i++) {
    if (i >= start && (i - start) % 500 === 0) { track.at(i, hw + 1.9, p); if (!bridge[i]) out.stones.push({ ...p, km: (i - start) / 500 }); }
    if (i % 22 === 0 && !['foret', 'baobab', 'canyon', 'epineux'].includes(biome[i])) { track.at(i, -(hw + 8.4), p); if (track.distance(p.x, p.z) > hw + 7 && free(p.x, p.z, 0.4) && !bridge[i]) { out.poles.push({ ...p, i }); solid(p.x, p.z, 0.16, 'poteau'); } }
    if (biome[i] === 'ville' && i % 15 === 0 && !gate(i)) { const side = i % 30 ? 1 : -1; track.at(i, side * (hw + 2.7), p); out.lamps.push({ ...p, side }); solid(p.x, p.z, 0.12, 'poteau'); }
  }
  for (const q of track.notes) if (q.grade <= 3 && q.i >= from && q.i < to) { const left = q.dir === 'L', m = Math.round((q.i + q.end) / 2); for (let j = q.i; j < q.end; j += 5) if (!bridge[j]) { track.at(j, (left ? -1 : 1) * (hw + 3.1), p); if (free(p.x, p.z, 0.6)) out.signs.push({ ...p, type: 'virage', left }); } void m; }
  for (const t of track.towns) if (t.name && t.from + 6 >= from && t.from + 6 < to && t.from > start) { track.at(t.from + 6, -(hw + 2.6), p); out.signs.push({ ...p, type: 'ville', name: t.name }); }
  return out;
}
