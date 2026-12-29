// Championnat : 12 courses d'affilée, points cumulés par voiture (0 et 1 = joueurs, puis adversaires).
export const RACES = 12;
export const POINTS = [10, 7, 5, 3, 1];
const KEY = 'rallye-championnat';

export function drawCalendar(ids, random = Math.random) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, RACES);
}

// history[course] = identifiants des voitures dans l'ordre d'arrivée.
export const createChampionship = (humans, calendar) => ({ humans, calendar, history: [] });
export const recordRace = (ch, order) => ({ ...ch, history: [...ch.history, order] });
export const isOver = (ch) => ch.history.length >= ch.calendar.length;

// Total des points ; à égalité, on compare le nombre de victoires, puis de 2es places, etc., puis la dernière course.
export function standings(ch) {
  const cars = ch.humans + 3;
  const rows = Array.from({ length: cars }, (_, id) => {
    const places = ch.history.map((order) => order.indexOf(id));
    return { id, races: places.map((p) => POINTS[p]), points: places.reduce((s, p) => s + POINTS[p], 0), counts: POINTS.map((_, k) => places.filter((p) => p === k).length), last: places.at(-1) ?? id };
  });
  return rows.sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points;
    for (let k = 0; k < cars; k++) if (a.counts[k] !== b.counts[k]) return b.counts[k] - a.counts[k];
    return a.last - b.last;
  });
}

// Sauvegarde locale : on peut fermer la page entre deux courses et reprendre.
export function load(valid) {
  try {
    const ch = JSON.parse(localStorage.getItem(KEY));
    const ok = ch && [1, 2].includes(ch.humans) && ch.calendar?.length === RACES && ch.calendar.every(valid)
      && Array.isArray(ch.history) && ch.history.every((o) => Array.isArray(o) && o.length === ch.humans + 3);
    return ok && !isOver(ch) ? ch : null;
  } catch { return null; }
}
export function save(ch) {
  try { if (ch && !isOver(ch)) localStorage.setItem(KEY, JSON.stringify(ch)); else localStorage.removeItem(KEY); } catch { /* stockage indisponible */ }
}
