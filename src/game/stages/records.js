// Records des épreuves longues, gardés dans le navigateur : meilleur temps et voiture utilisée.
const KEY = 'rallye-records';
export function all() { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } }
export function save(id, players, garage) {
  const list = all(), old = list[id]?.time ?? null, times = players.map((p, i) => ({ time: p.finish, car: garage[i], splits: p.splits })).filter((p) => p.time !== null).sort((a, b) => a.time - b.time), best = times[0];
  if (!best) return null; const beaten = old === null || best.time < old; if (beaten) { list[id] = best; try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* stockage indisponible */ } }
  return { old, time: best.time, beaten };
}
